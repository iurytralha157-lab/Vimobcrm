package leads

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type contactExportIdentity struct {
	ID         string       `json:"id"`
	Name       string       `json:"name"`
	Phone      *string      `json:"phone"`
	Email      *string      `json:"email"`
	CreatedAt  time.Time    `json:"created_at"`
	UpdatedAt  time.Time    `json:"updated_at"`
	Tags       []ContactTag `json:"tags"`
	TotalCount int64        `json:"total_count"`
}

func (page ContactPageResponse) MarshalJSON() ([]byte, error) {
	if !page.identityOnly {
		type completePage ContactPageResponse
		return json.Marshal(completePage(page))
	}
	data := make([]contactExportIdentity, 0, len(page.Data))
	for _, item := range page.Data {
		data = append(data, contactExportIdentity{
			ID: item.ID, Name: item.Name, Phone: item.Phone, Email: item.Email,
			CreatedAt: item.CreatedAt, UpdatedAt: item.UpdatedAt, Tags: []ContactTag{},
			TotalCount: page.Total,
		})
	}
	return json.Marshal(struct {
		Data          []contactExportIdentity `json:"data"`
		Total         int64                   `json:"total"`
		Page          int                     `json:"page"`
		Limit         int                     `json:"limit"`
		ExportVersion string                  `json:"exportVersion"`
	}{data, page.Total, page.Page, page.Limit, page.ExportVersion})
}

func listContactExportIdentity(ctx context.Context, queryer contactReadQueryer, scope tenant.Context, filter ContactListFilter, total int64) ([]Contact, error) {
	where, args, err := buildContactWhere(scope, filter)
	if err != nil {
		return nil, err
	}
	args = append(args, filter.Limit, (filter.Page-1)*filter.Limit)
	rows, err := queryer.Query(ctx, `
		select l.id::text, l.name, l.phone, l.email, l.created_at, l.updated_at
		from public.leads l
		where `+strings.Join(where, " and ")+`
		`+contactOrderBy(filter)+fmt.Sprintf(" limit $%d offset $%d", len(args)-1, len(args)), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Contact{}
	for rows.Next() {
		item := Contact{TotalCount: total}
		if err := rows.Scan(&item.ID, &item.Name, &item.Phone, &item.Email, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	return result, rows.Err()
}

func contactIdentityVersionQuery(where []string) string {
	return `
		select count(*)::bigint,
		       encode(sha256(convert_to(coalesce(string_agg(
		         encode(sha256(convert_to(jsonb_build_array(l.id, l.name, l.phone, l.email,
		           l.created_at, l.updated_at)::text, 'UTF8')), 'hex'),
		         '' order by l.created_at desc, l.id desc
		       ), ''), 'UTF8')), 'hex')
		from public.leads l
		where ` + strings.Join(where, " and ")
}
