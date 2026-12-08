package financial

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
)

func beginContractDocumentIntent(ctx context.Context, writer execer, organizationID, contractID, path, operation string) (string, error) {
	var intentID string
	err := writer.QueryRow(ctx, `
		insert into private.contract_document_storage_intents (organization_id, contract_id, object_path, operation)
		select organization_id, id, $3, $4 from public.contracts
		where organization_id = $1::uuid and id = $2::uuid
		returning id::text
	`, organizationID, contractID, path, operation).Scan(&intentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return intentID, err
}

func finishContractDocumentIntent(ctx context.Context, writer execer, organizationID, intentID string) error {
	tag, err := writer.Exec(ctx, `
		update private.contract_document_storage_intents
		set completed_at = pg_catalog.now()
		where id = $1::uuid and organization_id = $2::uuid
		  and completed_at is null and lease_until > pg_catalog.now()
	`, intentID, organizationID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errors.New("contract document storage intent is no longer current")
	}
	return nil
}
