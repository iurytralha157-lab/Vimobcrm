package meta

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestMetaSharedPageReceiptPersistsOnlyEachTenantSubmission(t *testing.T) {
	ctx, database := newMetaIntakeLocalPostgres(t)
	pool := database.Pool()
	var fullSchema bool
	if err := pool.QueryRow(ctx, "select to_regclass('public.meta_form_configs') is not null").Scan(&fullSchema); err != nil {
		t.Fatal(err)
	}
	if !fullSchema {
		t.Skip("requires the full disposable Meta intake schema, beyond the inbox-only fixture")
	}
	var nonce string
	if err := pool.QueryRow(ctx, "select gen_random_uuid()::text").Scan(&nonce); err != nil {
		t.Fatal(err)
	}
	pageID := "p01-page-" + nonce
	type route struct {
		organizationID string
		formID         string
		marker         string
	}
	routes := []route{{formID: "p01-a-" + nonce, marker: "Fixture Organization A"}, {formID: "p01-b-" + nonce, marker: "Fixture Organization B"}}
	for index := range routes {
		item := &routes[index]
		var pipelineID, stageID, integrationID string
		if err := pool.QueryRow(ctx, `
			insert into public.organizations (name, slug, is_active) values ($1, $2, true) returning id::text
		`, item.marker, item.formID).Scan(&item.organizationID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `
			insert into public.pipelines (organization_id, name, is_default, is_active, position)
			values ($1::uuid, 'P01 Pipeline', true, true, 0) returning id::text
		`, item.organizationID).Scan(&pipelineID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `
			insert into public.stages (organization_id, pipeline_id, name, stage_key, position, is_active)
			values ($1::uuid, $2::uuid, 'P01 Stage', 'new', 0, true) returning id::text
		`, item.organizationID, pipelineID).Scan(&stageID); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `
			insert into public.meta_integrations (organization_id, page_id, page_name, is_connected, pipeline_id, stage_id)
			values ($1::uuid, $2, 'P01 Shared Page', true, $3::uuid, $4::uuid) returning id::text
		`, item.organizationID, pageID, pipelineID, stageID).Scan(&integrationID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `
			insert into public.meta_form_configs (organization_id, integration_id, form_id, form_name, is_active, source)
			values ($1::uuid, $2::uuid, $3, 'P01 Form', true, 'meta')
		`, item.organizationID, integrationID, item.formID); err != nil {
			t.Fatal(err)
		}
	}

	repo := NewRepository(database, Config{})
	leadIDs := make(map[string]string)
	for _, phase := range []struct {
		suffix      string
		wantStatus  string
		wantReentry bool
	}{
		{"initial", "processed", false},
		{"return", "processed", true},
		{"return", "duplicate", false},
	} {
		t.Run(fmt.Sprintf("%s-%s", phase.suffix, phase.wantStatus), func(t *testing.T) {
			changes := make([]any, 0, len(routes))
			for _, item := range routes {
				changes = append(changes, map[string]any{
					"field": "leadgen",
					"value": map[string]any{
						"form_id": item.formID, "leadgen_id": item.formID + "-" + phase.suffix,
						"field_data": []any{
							map[string]any{"name": "full_name", "values": []any{item.marker}},
							map[string]any{"name": "phone_number", "values": []any{"551140002468"}},
						},
					},
				})
			}
			receipt := map[string]any{"object": "page", "entry": []any{map[string]any{"id": pageID, "changes": changes}}}
			id, err := repo.InsertWebhookEvent(ctx, extractWebhookEventContext(receipt), receipt, true)
			if err != nil {
				t.Fatal(err)
			}
			job, err := repo.ClaimPendingWebhookEvent(ctx, time.Minute)
			if err != nil || job == nil || job.Claim.ID != id {
				t.Fatalf("could not claim fixture receipt: %v", err)
			}
			result, err := repo.ProcessWebhookPayload(ctx, *job)
			if err != nil || len(result.Results) != len(routes) {
				t.Fatalf("process mixed receipt: results=%d error=%v", len(result.Results), err)
			}
			for index, item := range routes {
				event := result.Results[index]
				if event.Status != phase.wantStatus || event.OrganizationID != item.organizationID || event.Reentry != phase.wantReentry {
					t.Fatalf("wrong outcome for route %d: status=%s reentry=%t error=%s", index, event.Status, event.Reentry, event.Error)
				}
				if originalID := leadIDs[item.organizationID]; originalID != "" && event.LeadID != originalID {
					t.Fatalf("retry or reentry changed lead for organization %d", index)
				}
				leadIDs[item.organizationID] = event.LeadID
				var metadata, rawMeta, entries, activities string
				if err := pool.QueryRow(ctx, `
					select l.metadata::text, lm.raw_payload::text,
					       (select jsonb_agg(to_jsonb(e))::text from public.lead_entry_events e where e.lead_id = l.id and e.organization_id = l.organization_id),
					       (select jsonb_agg(a.metadata)::text from public.activities a where a.lead_id = l.id and a.organization_id = l.organization_id)
					from public.leads l
					join public.lead_meta lm on lm.lead_id = l.id and lm.organization_id = l.organization_id
					where l.organization_id = $1::uuid and l.id = $2::uuid
				`, item.organizationID, event.LeadID).Scan(&metadata, &rawMeta, &entries, &activities); err != nil {
					t.Fatal(err)
				}
				for _, saved := range []string{metadata, rawMeta, entries, activities} {
					if !strings.Contains(saved, item.marker) || strings.Contains(saved, routes[1-index].marker) || strings.Contains(saved, "webhook_payload") {
						t.Fatalf("saved data is not scoped to organization %d", index)
					}
				}
			}
			var original string
			if err := pool.QueryRow(ctx, "select raw_payload::text from public.meta_webhook_events where id = $1::uuid", id).Scan(&original); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(original, routes[0].marker) || !strings.Contains(original, routes[1].marker) {
				t.Fatal("mixed receipt was not preserved in the inbox")
			}
		})
	}
}
