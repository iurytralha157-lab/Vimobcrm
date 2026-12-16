package leads

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

const (
	feedbackImageID   = "a1000000-0000-4000-8000-000000000001"
	feedbackAudioID   = "a1000000-0000-4000-8000-000000000002"
	feedbackBrokerID  = "b1000000-0000-4000-8000-000000000001"
	feedbackManagerID = "b1000000-0000-4000-8000-000000000002"
	feedbackOutsider  = "b1000000-0000-4000-8000-000000000003"
)

// feedbackExtrasWorld is what exists around the feedback in these tests: the
// files of the lead, the people of the account and who opens the lead.
type feedbackExtrasWorld struct {
	attachments  map[string]leadFeedbackAttachment
	members      map[string]leadMentionMember
	readable     map[string]bool
	described    map[string]map[string]any
	notices      []feedbackExtrasNotice
	refuseNotice bool
}

type feedbackExtrasNotice struct{ userID, title, body, leadID, metadata string }

type feedbackExtrasTx struct {
	*feedbackFixtureTx
	world *feedbackExtrasWorld
}

type feedbackExtrasRows struct {
	pgx.Rows
	rows  [][]any
	index int
}

func (rows *feedbackExtrasRows) Next() bool { rows.index++; return rows.index <= len(rows.rows) }
func (rows *feedbackExtrasRows) Close()     {}
func (rows *feedbackExtrasRows) Err() error { return nil }
func (rows *feedbackExtrasRows) Scan(dest ...any) error {
	for index, value := range rows.rows[rows.index-1] {
		switch target := dest[index].(type) {
		case *string:
			*target = value.(string)
		case **string:
			*target = value.(*string)
		case **int64:
			*target = value.(*int64)
		default:
			panic("unexpected scan target in feedback extras rows")
		}
	}
	return nil
}

func (tx *feedbackExtrasTx) Query(_ context.Context, query string, args ...any) (pgx.Rows, error) {
	rows := &feedbackExtrasRows{}
	switch {
	case strings.Contains(query, "from public.lead_attachments"):
		for _, id := range args[2].([]string) {
			if attachment, ok := tx.world.attachments[id]; ok {
				rows.rows = append(rows.rows, []any{attachment.ID, attachment.FileName, attachment.FileType, attachment.FileSize})
			}
		}
	case strings.Contains(query, "from public.organization_members member"):
		for _, id := range args[1].([]string) {
			if member, ok := tx.world.members[id]; ok {
				rows.rows = append(rows.rows, []any{member.id, member.name, member.role, member.avatar})
			}
		}
	default:
		panic("unexpected feedback extras query")
	}
	return rows, nil
}

func (tx *feedbackExtrasTx) QueryRow(ctx context.Context, query string, args ...any) pgx.Row {
	switch {
	case strings.Contains(query, "select exists (") && strings.Contains(query, "from public.leads l"):
		return historyScopeRow{scan: func(dest ...any) error {
			*dest[0].(*bool) = tx.world.readable[args[2].(string)]
			return nil
		}}
	case strings.Contains(query, "from public.users where id"):
		return historyScopeRow{scan: func(dest ...any) error {
			*dest[0].(*string) = "Ana Gestora"
			return nil
		}}
	}
	return tx.feedbackFixtureTx.QueryRow(ctx, query, args...)
}

func (tx *feedbackExtrasTx) Exec(ctx context.Context, query string, args ...any) (pgconn.CommandTag, error) {
	if strings.Contains(query, "update public.activities set metadata") {
		var extras map[string]any
		if err := json.Unmarshal([]byte(args[2].(string)), &extras); err != nil {
			panic("feedback extras are not JSON")
		}
		tx.world.described[args[1].(string)] = extras
		return pgconn.NewCommandTag("UPDATE 1"), nil
	}
	return tx.feedbackFixtureTx.Exec(ctx, query, args...)
}

// Each warning is tried in its own nested transaction.
func (tx *feedbackExtrasTx) Begin(context.Context) (pgx.Tx, error) {
	return &feedbackNoticeTx{world: tx.world}, nil
}

type feedbackNoticeTx struct {
	pgx.Tx
	world   *feedbackExtrasWorld
	pending *feedbackExtrasNotice
}

func (tx *feedbackNoticeTx) QueryRow(_ context.Context, query string, args ...any) pgx.Row {
	return historyScopeRow{scan: func(dest ...any) error {
		if !strings.Contains(query, "insert into public.notifications") || !strings.Contains(query, "'lead_mention', 'in_app'") {
			panic("unexpected warning write")
		}
		if tx.world.refuseNotice {
			return errors.New("synthetic notification guard")
		}
		tx.pending = &feedbackExtrasNotice{userID: args[1].(string), title: args[2].(string), body: args[3].(string), leadID: args[4].(string), metadata: args[5].(string)}
		*dest[0].(*string) = "c1000000-0000-4000-8000-00000000000" + string(rune('1'+len(tx.world.notices)))
		return nil
	}}
}
func (tx *feedbackNoticeTx) Commit(context.Context) error {
	if tx.pending != nil {
		tx.world.notices = append(tx.world.notices, *tx.pending)
	}
	return nil
}
func (tx *feedbackNoticeTx) Rollback(context.Context) error { return nil }

type feedbackMentionResolver struct {
	contexts map[string]tenant.Context
	calls    []string
}

func (resolver *feedbackMentionResolver) ResolveInTx(_ context.Context, _ pgx.Tx, userID, organizationID string) (tenant.Context, error) {
	resolver.calls = append(resolver.calls, userID)
	resolved, ok := resolver.contexts[userID]
	if !ok {
		return tenant.Context{}, tenant.ErrOrganizationAccessDenied
	}
	resolved.OrganizationID, resolved.UserID = organizationID, userID
	return resolved, nil
}

func newFeedbackExtrasFixture() (*feedbackFixture, tenant.Context, *feedbackExtrasWorld, *feedbackMentionResolver) {
	f, actor := newFeedbackFixture()
	size := int64(2048)
	world := &feedbackExtrasWorld{
		attachments: map[string]leadFeedbackAttachment{
			feedbackImageID: {ID: feedbackImageID, FileName: "planta.png", FileType: "image", FileSize: &size},
			feedbackAudioID: {ID: feedbackAudioID, FileName: "audio-do-feedback.webm", FileType: "audio"},
		},
		members: map[string]leadMentionMember{
			feedbackBrokerID:  {id: feedbackBrokerID, name: "Bruno Corretor", role: "user"},
			feedbackManagerID: {id: feedbackManagerID, name: "Marta Admin", role: "admin"},
			feedbackOutsider:  {id: feedbackOutsider, name: "Olga de Outra Equipe", role: "user"},
			actor.UserID:      {id: actor.UserID, name: "Ana Gestora", role: "user"},
		},
		readable:  map[string]bool{feedbackBrokerID: true, feedbackManagerID: true},
		described: map[string]map[string]any{},
	}
	resolver := &feedbackMentionResolver{contexts: map[string]tenant.Context{
		feedbackBrokerID: {MemberRole: "user", Permissions: []string{permissions.LeadViewOwn}},
		feedbackOutsider: {MemberRole: "user", Permissions: []string{permissions.LeadViewOwn}},
	}}
	return f, actor, world, resolver
}

func submitFeedbackWithExtras(t *testing.T, f *feedbackFixture, actor tenant.Context, world *feedbackExtrasWorld, resolver transactionalTenantResolver, request LeadFeedbackRequest) (leadFeedbackResult, error) {
	t.Helper()
	input, err := request.Validate()
	if err != nil {
		t.Fatalf("synthetic feedback input invalid: %v", err)
	}
	input.mentionResolver = resolver
	begin := func(ctx context.Context) (pgx.Tx, error) {
		tx, err := f.begin(ctx)
		if err != nil {
			return nil, err
		}
		return &feedbackExtrasTx{feedbackFixtureTx: tx.(*feedbackFixtureTx), world: world}, nil
	}
	return (Repository{}).recordFeedbackWithBegin(context.Background(), actor, attachmentTestLead, input, begin)
}

func TestLeadFeedbackCarriesItsFilesAndWarnsTheMentionedColleagueOnce(t *testing.T) {
	f, actor, world, resolver := newFeedbackExtrasFixture()
	request := LeadFeedbackRequest{CommandID: attachmentTestKey, Content: "Cliente quer a planta. @Bruno Corretor pode enviar?",
		AttachmentIDs: []string{feedbackImageID, feedbackAudioID}, Mentions: []string{feedbackBrokerID, feedbackManagerID}}
	result, err := submitFeedbackWithExtras(t, f, actor, world, resolver, request)
	if err != nil {
		t.Fatalf("feedback with files and mentions was refused: %v", err)
	}
	if len(f.activities) != 1 || f.activities[result.receipt.ActivityID] != request.Content || f.leads[actor.OrganizationID+":"+attachmentTestLead].feedback != request.Content {
		t.Fatal("the feedback text was not recorded as written")
	}
	extras := world.described[result.receipt.ActivityID]
	files, _ := extras["attachments"].([]any)
	people, _ := extras["mentions"].([]any)
	if len(files) != 2 || files[0].(map[string]any)["id"] != feedbackImageID || files[0].(map[string]any)["file_type"] != "image" ||
		files[1].(map[string]any)["file_name"] != "audio-do-feedback.webm" || files[1].(map[string]any)["file_type"] != "audio" {
		t.Fatalf("history does not describe the files of the feedback: %v", extras)
	}
	if len(people) != 2 || people[0].(map[string]any)["user_id"] != feedbackBrokerID || people[0].(map[string]any)["name"] != "Bruno Corretor" || extras["content_generated"] != nil {
		t.Fatalf("history does not name who was mentioned: %v", extras)
	}
	// The administrator opens every lead: only the broker needs its permissions read.
	if len(resolver.calls) != 1 || resolver.calls[0] != feedbackBrokerID {
		t.Fatalf("permissions read for %v", resolver.calls)
	}
	if len(world.notices) != 2 || len(result.notices) != 2 || world.notices[0].userID != feedbackBrokerID || world.notices[0].leadID != attachmentTestLead ||
		world.notices[0].title != "Ana Gestora mencionou você" || !strings.Contains(world.notices[0].body, "No lead Synthetic lead: Cliente quer a planta.") ||
		!strings.Contains(world.notices[0].metadata, `"dedupe_key":"lead_mention:`+result.receipt.ActivityID+`:`+feedbackBrokerID+`"`) {
		t.Fatalf("mentioned colleagues were not warned about this lead: %+v", world.notices)
	}
	// A lost answer retried with the same command warns nobody again.
	replay, err := submitFeedbackWithExtras(t, f, actor, world, resolver, request)
	if err != nil || replay.receipt != result.receipt || len(f.activities) != 1 || len(world.notices) != 2 || len(replay.notices) != 0 {
		t.Fatal("retrying the same command repeated the feedback or the warning")
	}
	// The same command with other files is another request.
	request.AttachmentIDs = []string{feedbackImageID}
	if _, err := submitFeedbackWithExtras(t, f, actor, world, resolver, request); !errors.Is(err, ErrLeadFeedbackConflict) {
		t.Fatalf("a command reused with other files must conflict, got %v", err)
	}
}

func TestLeadFeedbackWithOnlyFilesGetsAReadableText(t *testing.T) {
	f, actor, world, resolver := newFeedbackExtrasFixture()
	result, err := submitFeedbackWithExtras(t, f, actor, world, resolver, LeadFeedbackRequest{CommandID: attachmentTestKey, Content: "  ", AttachmentIDs: []string{feedbackAudioID}})
	if err != nil {
		t.Fatalf("a recorded audio alone is a feedback: %v", err)
	}
	if f.activities[result.receipt.ActivityID] != "Áudio gravado" || world.described[result.receipt.ActivityID]["content_generated"] != true {
		t.Fatal("a feedback without words must say what it carries and mark the text as generated")
	}
	for _, test := range []struct {
		files []leadFeedbackAttachment
		want  string
	}{
		{nil, ""},
		{[]leadFeedbackAttachment{{FileType: "audio"}, {FileType: "audio"}}, "2 áudios gravados"},
		{[]leadFeedbackAttachment{{FileType: "image"}}, "Imagem anexada"},
		{[]leadFeedbackAttachment{{FileType: "image"}, {FileType: "image"}, {FileType: "image"}}, "3 imagens anexadas"},
		{[]leadFeedbackAttachment{{FileType: "document"}}, "Arquivo anexado"},
		{[]leadFeedbackAttachment{{FileType: "image"}, {FileType: "audio"}}, "2 arquivos anexados"},
	} {
		if got := feedbackAttachmentLabel(test.files); got != test.want {
			t.Fatalf("label %q, want %q", got, test.want)
		}
	}
}

func TestLeadFeedbackRefusesWhatItCannotPointAtAndWritesNothing(t *testing.T) {
	missing := "a1000000-0000-4000-8000-000000000009"
	for name, test := range map[string]struct {
		request  LeadFeedbackRequest
		message  string
		resolver bool
		status   int
		code     string
	}{
		"file of another lead":       {LeadFeedbackRequest{Content: "Segue", AttachmentIDs: []string{feedbackImageID, missing}}, "Um dos anexos não está mais neste lead.", true, 422, "lead_feedback_attachment_refused"},
		"colleague without access":   {LeadFeedbackRequest{Content: "@Olga de Outra Equipe veja", Mentions: []string{feedbackOutsider}}, "Olga de Outra Equipe não tem acesso a este lead.", true, 422, "lead_feedback_mention_refused"},
		"person outside the account": {LeadFeedbackRequest{Content: "@Alguém", Mentions: []string{missing}}, "não está mais ativa na conta", true, 422, "lead_feedback_mention_refused"},
		"oneself":                    {LeadFeedbackRequest{Content: "@Eu", Mentions: []string{attachmentTestActor}}, "mencionar você mesmo", true, 422, "lead_feedback_mention_refused"},
		"permissions cannot be read": {LeadFeedbackRequest{Content: "@Bruno Corretor", Mentions: []string{feedbackBrokerID}}, "", false, 503, "lead_mentions_unavailable"},
	} {
		t.Run(name, func(t *testing.T) {
			f, actor, world, resolver := newFeedbackExtrasFixture()
			test.request.CommandID = attachmentTestKey
			var mentionResolver transactionalTenantResolver
			if test.resolver {
				mentionResolver = resolver
			}
			_, err := submitFeedbackWithExtras(t, f, actor, world, mentionResolver, test.request)
			if err == nil || len(f.activities) != 0 || len(f.receipts) != 0 || len(world.notices) != 0 || f.updates != 0 {
				t.Fatalf("a refused feedback left something behind (err %v)", err)
			}
			response := httptest.NewRecorder()
			writeLeadError(response, httptest.NewRequest(http.MethodPost, "/v1/leads/synthetic/feedback", nil), err)
			if response.Code != test.status || !strings.Contains(response.Body.String(), `"code":"`+test.code+`"`) || !strings.Contains(response.Body.String(), test.message) {
				t.Fatalf("answer %d %s", response.Code, response.Body.String())
			}
		})
	}
}

func TestLeadFeedbackIsKeptWhenTheWarningIsRefused(t *testing.T) {
	f, actor, world, resolver := newFeedbackExtrasFixture()
	world.refuseNotice = true
	result, err := submitFeedbackWithExtras(t, f, actor, world, resolver, LeadFeedbackRequest{CommandID: attachmentTestKey, Content: "@Bruno Corretor ligue", Mentions: []string{feedbackBrokerID}})
	if err != nil || len(f.activities) != 1 || len(result.notices) != 0 || len(world.notices) != 0 {
		t.Fatalf("a refused warning must not undo the feedback: %v", err)
	}
	if world.described[result.receipt.ActivityID]["mentions"] == nil {
		t.Fatal("the mention still belongs to the feedback")
	}
}

func TestLeadFeedbackExtrasValidationAndDigest(t *testing.T) {
	const command = "70000000-0000-4000-8000-000000000001"
	many := func(count int) []string {
		ids := make([]string, 0, count)
		for index := 0; index < count; index++ {
			ids = append(ids, "d1000000-0000-4000-8000-0000000000"+string(rune('a'+index/10))+string(rune('0'+index%10)))
		}
		return ids
	}
	for name, request := range map[string]LeadFeedbackRequest{
		"no words and no file":      {CommandID: command, Content: " ", Mentions: []string{feedbackBrokerID}},
		"file that is not an id":    {CommandID: command, Content: "x", AttachmentIDs: []string{"planta.png"}},
		"mention that is not an id": {CommandID: command, Content: "x", Mentions: []string{"Bruno"}},
		"too many files":            {CommandID: command, Content: "x", AttachmentIDs: many(maxLeadFeedbackAttachments + 1)},
		"too many mentions":         {CommandID: command, Content: "x", Mentions: many(maxLeadFeedbackMentions + 1)},
	} {
		if _, err := request.Validate(); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s was accepted", name)
		}
	}
	input, err := (LeadFeedbackRequest{CommandID: command, AttachmentIDs: []string{strings.ToUpper(feedbackImageID), feedbackImageID, feedbackAudioID}, Mentions: many(maxLeadFeedbackMentions)}).Validate()
	if err != nil || input.content != "" || len(input.attachmentIDs) != 2 || input.attachmentIDs[0] != feedbackImageID || len(input.mentions) != maxLeadFeedbackMentions {
		t.Fatalf("files alone, repeated ids and the limits themselves must be accepted: %v %+v", err, input)
	}
	lead := "80000000-0000-4000-8000-000000000001"
	plain, _ := (LeadFeedbackRequest{CommandID: command, Content: "Ligou", Kind: "call"}).Validate()
	if plain.digest(lead) != feedbackCommandDigest(lead, "call", "Ligou") {
		t.Fatal("a feedback without files or mentions must keep the digest it always had")
	}
	withFiles := func(files, people []string) string {
		value, err := (LeadFeedbackRequest{CommandID: command, Content: "Ligou", Kind: "call", AttachmentIDs: files, Mentions: people}).Validate()
		if err != nil {
			t.Fatal(err)
		}
		return value.digest(lead)
	}
	both := withFiles([]string{feedbackImageID, feedbackAudioID}, []string{feedbackBrokerID})
	if both == plain.digest(lead) || both != withFiles([]string{feedbackAudioID, feedbackImageID}, []string{feedbackBrokerID}) ||
		both == withFiles([]string{feedbackImageID}, []string{feedbackBrokerID}) || both == withFiles([]string{feedbackImageID, feedbackAudioID}, nil) ||
		withFiles([]string{feedbackImageID}, nil) == withFiles(nil, []string{feedbackImageID}) {
		t.Fatal("the digest must follow the files and the mentions, not their order")
	}
}

func TestRecordedVoiceStaysAudio(t *testing.T) {
	for _, test := range []struct{ validated, sniffed, declared, want string }{
		{"video/webm", "video/webm", "audio/webm;codecs=opus", "audio/webm"},
		{"video/mp4", "video/mp4", "audio/mp4", "audio/mp4"},
		{"application/octet-stream", "application/ogg", "audio/ogg; codecs=opus", "audio/ogg"},
		{"video/ogg", "video/ogg", "AUDIO/OGG", "audio/ogg"},
		// A video stays a video, and what is declared never renames other bytes.
		{"video/webm", "video/webm", "video/webm", "video/webm"},
		{"video/webm", "video/webm", "audio/mp4", "video/webm"},
		{"application/octet-stream", "text/html; charset=utf-8", "audio/webm", "application/octet-stream"},
		{"image/png", "image/png", "audio/ogg", "image/png"},
	} {
		if got := recordedAudioContentType(test.validated, test.sniffed, test.declared); got != test.want {
			t.Fatalf("%s declared as %s became %s, want %s", test.sniffed, test.declared, got, test.want)
		}
	}
	if attachmentFileType("audio/webm", "audio-do-feedback.webm") != "audio" {
		t.Fatal("a recorded voice must be filed as audio")
	}
}

func TestMentionWarningShowsAShortPartOfTheFeedback(t *testing.T) {
	if got := feedbackMentionExcerpt("  Cliente   pediu\nretorno  "); got != "Cliente pediu retorno" {
		t.Fatalf("excerpt %q", got)
	}
	long := feedbackMentionExcerpt(strings.Repeat("é", 400))
	if len([]rune(long)) != 140 || !strings.HasSuffix(long, "…") {
		t.Fatalf("a long feedback must be cut to 140 characters, got %d", len([]rune(long)))
	}
}
