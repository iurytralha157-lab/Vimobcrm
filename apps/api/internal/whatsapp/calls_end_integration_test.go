package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestLocalCallEndPersistsInHistory(t *testing.T) {
	databaseURL := strings.TrimSpace(os.Getenv("WHATSAPP_CALL_TEST_DATABASE_URL"))
	if databaseURL == "" {
		t.Skip("WHATSAPP_CALL_TEST_DATABASE_URL is not set")
	}
	endpoint, err := url.Parse(databaseURL)
	if err != nil || endpoint == nil || !net.ParseIP(endpoint.Hostname()).IsLoopback() {
		t.Fatal("call test requires a disposable loopback database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 35*time.Second)
	defer cancel()
	postgres, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: databaseURL, HealthTimeout: 3 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(postgres.Close)
	pool := postgres.Pool()
	f := createSessionConversationLockFixture(t, ctx, pool, "call-end")
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		if _, err := pool.Exec(cleanupCtx, `
			delete from public.lead_timeline_events where organization_id=$1::uuid;
			delete from public.whatsapp_calls where organization_id=$1::uuid;
			delete from public.whatsapp_conversations where organization_id=$1::uuid;
			delete from public.whatsapp_sessions where organization_id=$1::uuid;
			delete from public.leads where organization_id=$1::uuid;
			delete from public.round_robins where organization_id=$1::uuid;
			delete from public.organization_members where organization_id=$1::uuid;
			delete from public.users where id=$2::uuid;
			delete from auth.users where id=$2::uuid;
			delete from public.organizations where id=$1::uuid
		`, f.organizationID, f.userID); err != nil {
			t.Errorf("cleanup synthetic call fixture: %v", err)
		}
	})
	if _, err := pool.Exec(ctx, `update public.whatsapp_sessions set advanced_settings =
		'{"token":"call-instance-secret","webhook_token":"call-webhook-secret","whatsapp_calls_enabled":true}'
		where id=$1::uuid`, f.sessionID); err != nil {
		t.Fatal(err)
	}
	insertCall := func(providerID string) string {
		t.Helper()
		var id string
		err := pool.QueryRow(ctx, `insert into public.whatsapp_calls
			(organization_id,session_id,conversation_id,lead_id,operator_user_id,provider_call_id,remote_jid,direction,state,source,last_event_at)
			values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,'outgoing','active','meowcaller',now()) returning id::text`,
			f.organizationID, f.sessionID, f.conversationID, f.leadID, f.userID, providerID, f.remoteJID).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	localID := insertCall("local-end")
	failedID := insertCall("failed-end")
	remoteID := insertCall("remote-end")
	endedAt := time.Now().UTC().Truncate(time.Millisecond)
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		var body struct {
			CallID string `json:"callId"`
		}
		if r.Method != http.MethodPost || r.URL.Path != "/call/end" || r.Header.Get("apikey") != "call-instance-secret" ||
			json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("unexpected provider termination request")
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if body.CallID != "local-end" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"callId": body.CallID, "state": "ended", "occurredAt": endedAt})
	}))
	t.Cleanup(provider.Close)
	repo := NewRepository(postgres, nil, StorageConfig{})
	repo.functions.evolutionGoAPIURL = provider.URL
	repo.functions.evolutionGoAPIKey = "not-the-instance-secret"
	repo.functions.callPilotSessionID = f.sessionID
	handler := NewHandler(repo)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /whatsapp/calls/{id}/end", handler.CallAction)
	end := func(id string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPost, "/whatsapp/calls/"+id+"/end", nil)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request.WithContext(tenant.ContextWithTenant(ctx, f.tenant)))
		return response
	}
	for range 2 {
		response := end(localID)
		var body Envelope[WhatsAppCall]
		if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &body) != nil ||
			body.Data.State != "ended" || body.Data.EndedAt == nil || !body.Data.EndedAt.Equal(endedAt) {
			t.Fatalf("confirmed local termination was not returned: %d %s", response.Code, response.Body.String())
		}
	}
	if calls.Load() != 1 {
		t.Fatal("retry issued another provider termination")
	}
	if response := end(failedID); response.Code < 400 {
		t.Fatal("definite signaling failure returned success")
	}
	failed, err := repo.ownedCall(ctx, f.tenant, failedID)
	if err != nil || failed.State != "active" || failed.EndedAt != nil {
		t.Fatalf("failed signaling closed a live call: %+v %v", failed, err)
	}
	webhook := func(providerID, state string, at time.Time) {
		t.Helper()
		payload, err := json.Marshal(map[string]any{
			"event": "CallState", "instanceId": f.suffix, "instanceToken": "call-instance-secret",
			"data": map[string]any{"version": 1, "callId": providerID, "instanceId": f.suffix,
				"peerJid": f.remoteJID, "direction": "outgoing", "state": state, "occurredAt": at},
		})
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(http.MethodPost, "/webhook?session_id="+f.sessionID+"&instance_id="+f.suffix, bytes.NewReader(payload))
		r.Header.Set("X-Webhook-Token", "call-webhook-secret")
		response := httptest.NewRecorder()
		handler.EvolutionGoWebhook(response, r.WithContext(ctx))
		if response.Code != http.StatusAccepted {
			t.Fatalf("terminal webhook response: %d %s", response.Code, response.Body.String())
		}
	}
	webhook("remote-end", "ended", endedAt)
	webhook("local-end", "end_pending", endedAt.Add(time.Second))
	for _, id := range []string{localID, remoteID} {
		var state, timelineState string
		var persisted time.Time
		if err := pool.QueryRow(ctx, `select c.state,c.ended_at,e.metadata->>'state' from public.whatsapp_calls c
			join public.lead_timeline_events e on e.organization_id=c.organization_id and e.metadata->>'whatsapp_call_id'=c.id::text
			where c.id=$1::uuid and c.organization_id=$2::uuid`, id, f.organizationID).Scan(&state, &persisted, &timelineState); err != nil {
			t.Fatal(err)
		}
		if state != "ended" || timelineState != "ended" || !persisted.Equal(endedAt) {
			t.Fatalf("call history changed after termination: %s %s %v", state, timelineState, persisted)
		}
	}
}
