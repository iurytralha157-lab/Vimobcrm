package app

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgtype"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

type postgresActiveSessionChecker struct {
	database *dbpkg.Postgres
}

func (checker postgresActiveSessionChecker) IsActive(ctx context.Context, userID, sessionID string) (bool, error) {
	if checker.database == nil || checker.database.Pool() == nil {
		return false, errors.New("auth session database is unavailable")
	}

	var active bool
	err := checker.database.Pool().QueryRow(ctx, `
		select exists (
			select 1
			from auth.sessions
			where id = $1::uuid
			  and user_id = $2::uuid
			  and (not_after is null or not_after > statement_timestamp())
		)
	`, sessionID, userID).Scan(&active)
	if err != nil {
		return false, err
	}
	return active, nil
}

func (checker postgresActiveSessionChecker) activeSessionBatch(ctx context.Context, keys []realtimeSessionKey) ([]bool, error) {
	if checker.database == nil || checker.database.Pool() == nil {
		return nil, errors.New("auth session database is unavailable")
	}
	sessionIDs, userIDs := make([]pgtype.UUID, len(keys)), make([]pgtype.UUID, len(keys))
	for i, key := range keys {
		sessionIDs[i], userIDs[i] = key.sessionID, key.userID
	}
	rows, err := checker.database.Pool().Query(ctx, `
		select requested.ordinality, exists (
			select 1 from auth.sessions
			where id = requested.sid and user_id = requested.uid
			  and (not_after is null or not_after > statement_timestamp())
		)
		from unnest($1::uuid[], $2::uuid[]) with ordinality as requested(sid, uid, ordinality)
		order by requested.ordinality
	`, sessionIDs, userIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	active := make([]bool, 0, len(keys))
	for rows.Next() {
		var ordinal int64
		var allowed bool
		if err := rows.Scan(&ordinal, &allowed); err != nil {
			return nil, err
		}
		if ordinal != int64(len(active)+1) || len(active) == len(keys) {
			return nil, errIncompleteSessionBatch
		}
		active = append(active, allowed)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return active, nil
}
