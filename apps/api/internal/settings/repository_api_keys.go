package settings

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type apiKeyScanner interface {
	Scan(dest ...any) error
}

func (repo Repository) ListAPIKeys(ctx context.Context, tenantContext tenant.Context) ([]APIKey, error) {
	if !canManageSetting(tenantContext, permissions.SettingsIntegrations) {
		return nil, tenant.ErrOrganizationAccessDenied
	}

	rows, err := repo.db.Pool().Query(ctx, `
		select
			id::text,
			organization_id::text,
			name,
			key_prefix,
			(is_active and (expires_at is null or expires_at > now())) as is_active,
			last_used_at::text,
			created_by::text,
			expires_at::text,
			created_at::text,
			updated_at::text,
			coalesce(to_jsonb(organization_api_keys) -> 'scopes', '["leads:write"]'::jsonb),
			jsonb_build_object(
				'pipeline_id', to_jsonb(organization_api_keys) ->> 'target_pipeline_id',
				'stage_id', to_jsonb(organization_api_keys) ->> 'target_stage_id',
				'user_id', to_jsonb(organization_api_keys) ->> 'target_user_id'
			)
		from public.organization_api_keys
		where organization_id = $1::uuid
		order by created_at desc, id desc
	`, tenantContext.OrganizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []APIKey{}
	for rows.Next() {
		item, err := scanAPIKey(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}

	return items, rows.Err()
}

func (repo Repository) CreateAPIKey(ctx context.Context, tenantContext tenant.Context, input CreateAPIKeyInput) (CreateAPIKeyResult, error) {
	if !canManageSetting(tenantContext, permissions.SettingsIntegrations) {
		return CreateAPIKeyResult{}, tenant.ErrOrganizationAccessDenied
	}
	name, ok := normalizeAPIKeyName(input.Name)
	if !ok {
		return CreateAPIKeyResult{}, ErrInvalidInput
	}

	scopes, ok := normalizeAPIKeyScopes(input.Scopes)
	if !ok {
		return CreateAPIKeyResult{}, ErrInvalidInput
	}

	rawKey, err := generateRawAPIKey()
	if err != nil {
		return CreateAPIKeyResult{}, err
	}

	keyHash := sha256.Sum256([]byte(rawKey))
	prefix := rawKey[:14]

	legacyScopes := len(scopes) == 1 && scopes[0] == "leads:write"
	scopesColumn, scopesValue := "", ""
	args := []any{tenantContext.OrganizationID, name, prefix, hex.EncodeToString(keyHash[:]), tenantContext.UserID}
	if !legacyScopes {
		// Only keys with new permissions need the scopes column; plain lead keys keep
		// working on a database that did not receive the migration yet.
		scopesColumn, scopesValue = ",\n\t\t\tscopes", ", $6::text[]"
		args = append(args, scopes)
	}
	item, err := scanAPIKey(repo.db.Pool().QueryRow(ctx, `
		insert into public.organization_api_keys (
			organization_id,
			name,
			key_prefix,
			key_hash,
			created_by`+scopesColumn+`
		)
		values ($1::uuid, $2, $3, $4, $5::uuid`+scopesValue+`)
		returning
			id::text,
			organization_id::text,
			name,
			key_prefix,
			(is_active and (expires_at is null or expires_at > now())) as is_active,
			last_used_at::text,
			created_by::text,
			expires_at::text,
			created_at::text,
			updated_at::text,
			coalesce(to_jsonb(organization_api_keys) -> 'scopes', '["leads:write"]'::jsonb),
			jsonb_build_object(
				'pipeline_id', to_jsonb(organization_api_keys) ->> 'target_pipeline_id',
				'stage_id', to_jsonb(organization_api_keys) ->> 'target_stage_id',
				'user_id', to_jsonb(organization_api_keys) ->> 'target_user_id'
			)
	`, args...))
	if err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) && pgError.Code == "42703" {
			return CreateAPIKeyResult{}, ErrAPIKeyScopesUnavailable
		}
		return CreateAPIKeyResult{}, err
	}

	return CreateAPIKeyResult{APIKey: rawKey, Key: item}, nil
}

// apiKeyScopes is what a key may do on /v1/public/api (see publicapi.ScopeSet).
var apiKeyScopes = []string{"leads:write", "leads:read", "properties:read", "properties:write"}

// normalizeAPIKeyScopes keeps the catalog order and refuses unknown names.
// No scope means the original behaviour: the key only creates leads.
func normalizeAPIKeyScopes(values []string) ([]string, bool) {
	if len(values) == 0 {
		return []string{"leads:write"}, true
	}
	requested := map[string]bool{}
	for _, value := range values {
		value = strings.ToLower(strings.TrimSpace(value))
		known := false
		for _, scope := range apiKeyScopes {
			if scope == value {
				known = true
				break
			}
		}
		if !known {
			return nil, false
		}
		requested[value] = true
	}
	scopes := []string{}
	for _, scope := range apiKeyScopes {
		if requested[scope] {
			scopes = append(scopes, scope)
		}
	}
	return scopes, true
}

func normalizeAPIKeyName(value string) (string, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "Chave Padrao", true
	}
	return value, utf8.RuneCountInString(value) <= 80
}

func (repo Repository) DeleteAPIKey(ctx context.Context, tenantContext tenant.Context, apiKeyID string) error {
	if !canManageSetting(tenantContext, permissions.SettingsIntegrations) {
		return tenant.ErrOrganizationAccessDenied
	}

	apiKeyID, ok := normalizeUUID(apiKeyID)
	if !ok {
		return ErrInvalidInput
	}

	tag, err := repo.db.Pool().Exec(ctx, `
		delete from public.organization_api_keys
		where organization_id = $1::uuid
		  and id = $2::uuid
	`, tenantContext.OrganizationID, apiKeyID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrAPIKeyNotFound
	}

	return nil
}

func scanAPIKey(row apiKeyScanner) (APIKey, error) {
	var item APIKey
	var lastUsedAt, createdBy, expiresAt pgtype.Text
	var scopes, destination []byte

	err := row.Scan(
		&item.ID,
		&item.OrganizationID,
		&item.Name,
		&item.KeyPrefix,
		&item.IsActive,
		&lastUsedAt,
		&createdBy,
		&expiresAt,
		&item.CreatedAt,
		&item.UpdatedAt,
		&scopes,
		&destination,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return APIKey{}, ErrAPIKeyNotFound
		}
		return APIKey{}, err
	}

	item.LastUsedAt = textPointer(lastUsedAt)
	item.CreatedBy = textPointer(createdBy)
	item.ExpiresAt = textPointer(expiresAt)
	if json.Unmarshal(scopes, &item.Scopes) != nil || len(item.Scopes) == 0 {
		item.Scopes = []string{"leads:write"}
	}
	_ = json.Unmarshal(destination, &item.Destination)
	return item, nil
}

func generateRawAPIKey() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}

	return "vimob_" + hex.EncodeToString(bytes[:]), nil
}

// SetAPIKeyDestination chooses where leads created with the key go: funnel,
// column and a fixed broker. Empty values go back to the default (the
// distribution queues decide). Needs migration 20261218030000.
func (repo Repository) SetAPIKeyDestination(ctx context.Context, tenantContext tenant.Context, apiKeyID string, destination APIKeyDestination) (APIKey, error) {
	if !canManageSetting(tenantContext, permissions.SettingsIntegrations) {
		return APIKey{}, tenant.ErrOrganizationAccessDenied
	}
	apiKeyID, ok := normalizeUUID(apiKeyID)
	if !ok {
		return APIKey{}, ErrInvalidInput
	}
	normalized := APIKeyDestination{}
	for _, field := range []struct {
		in  *string
		out **string
	}{
		{destination.PipelineID, &normalized.PipelineID},
		{destination.StageID, &normalized.StageID},
		{destination.UserID, &normalized.UserID},
	} {
		if field.in == nil || strings.TrimSpace(*field.in) == "" {
			continue
		}
		value, ok := normalizeUUID(*field.in)
		if !ok {
			return APIKey{}, ErrInvalidInput
		}
		*field.out = &value
	}
	if normalized.StageID != nil && normalized.PipelineID == nil {
		return APIKey{}, ErrInvalidInput
	}

	var referencesOK bool
	if err := repo.db.Pool().QueryRow(ctx, `
		select
			($2::uuid is null or exists (
				select 1 from public.pipelines item
				where item.organization_id = $1::uuid and item.id = $2::uuid and item.is_active = true
			))
			and ($3::uuid is null or exists (
				select 1 from public.stages item
				where item.organization_id = $1::uuid and item.id = $3::uuid
				  and item.pipeline_id = $2::uuid and item.is_active = true
			))
			and ($4::uuid is null or exists (
				select 1
				from public.organization_members member
				join public.users person on person.id = member.user_id
				where member.organization_id = $1::uuid and member.user_id = $4::uuid
				  and member.is_active = true and person.is_active = true
			))
	`, tenantContext.OrganizationID, nullableUUIDText(normalized.PipelineID), nullableUUIDText(normalized.StageID), nullableUUIDText(normalized.UserID)).Scan(&referencesOK); err != nil {
		return APIKey{}, err
	}
	if !referencesOK {
		return APIKey{}, ErrInvalidInput
	}

	item, err := scanAPIKey(repo.db.Pool().QueryRow(ctx, `
		update public.organization_api_keys
		set target_pipeline_id = $3::uuid,
		    target_stage_id = $4::uuid,
		    target_user_id = $5::uuid,
		    updated_at = now()
		where organization_id = $1::uuid
		  and id = $2::uuid
		returning
			id::text,
			organization_id::text,
			name,
			key_prefix,
			(is_active and (expires_at is null or expires_at > now())) as is_active,
			last_used_at::text,
			created_by::text,
			expires_at::text,
			created_at::text,
			updated_at::text,
			coalesce(to_jsonb(organization_api_keys) -> 'scopes', '["leads:write"]'::jsonb),
			jsonb_build_object(
				'pipeline_id', to_jsonb(organization_api_keys) ->> 'target_pipeline_id',
				'stage_id', to_jsonb(organization_api_keys) ->> 'target_stage_id',
				'user_id', to_jsonb(organization_api_keys) ->> 'target_user_id'
			)
	`, tenantContext.OrganizationID, apiKeyID, nullableUUIDText(normalized.PipelineID), nullableUUIDText(normalized.StageID), nullableUUIDText(normalized.UserID)))
	if err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) && pgError.Code == "42703" {
			return APIKey{}, ErrAPIKeyDestinationUnavailable
		}
		return APIKey{}, err
	}
	return item, nil
}

func nullableUUIDText(value *string) any {
	if value == nil {
		return nil
	}
	return *value
}
