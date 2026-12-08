package site

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"math"
	"net/url"
	"strings"
)

func (repo Repository) ResolvePublicSite(ctx context.Context, domain string) (map[string]any, error) {
	domain = normalizePublicDomain(domain)
	if domain == "" {
		return nil, ErrInvalidInput
	}

	item, err := repo.queryJSONObject(ctx, `
		select to_jsonb(site_config)
		from (
		  select s.id, s.organization_id, o.name as organization_name, s.is_active,
		         s.maintenance_mode, s.maintenance_message, s.subdomain,
		         case when s.domain_verified then s.custom_domain end as custom_domain,
		         s.domain_verified, s.site_title, s.site_description,
		         s.logo_url, to_jsonb(s)->>'footer_logo_url' as footer_logo_url, s.favicon_url,
		         s.primary_color, s.secondary_color, s.accent_color,
		         s.whatsapp, s.phone, s.email, s.address, s.city, s.state,
		         s.instagram, s.facebook, s.youtube, s.linkedin,
		         s.about_title, s.about_text, s.about_image_url,
		         s.seo_title, s.seo_description, s.seo_keywords, s.google_analytics_id,
		         to_jsonb(s)->>'google_search_console_verification' as google_search_console_verification,
		         s.hero_image_url, s.hero_title, s.hero_subtitle, s.page_banner_url,
		         s.logo_width, s.logo_height, s.watermark_enabled, s.watermark_opacity,
		         s.watermark_logo_url, s.watermark_size, s.watermark_position,
		         s.site_theme, s.background_color, s.text_color, s.card_color, s.show_about_on_home,
		         s.about_subtitle, s.about_stats, s.about_checkmarks, s.about_features,
		         s.gtm_id, s.meta_pixel_id, s.google_ads_id, s.head_scripts, s.body_scripts,
		         s.updated_at
		  from public.organization_sites s
		  join public.organizations o on o.id = s.organization_id
		  where s.is_active = true
		    and o.is_active = true
		    and (
		      (position('.' in $1) > 0 and s.domain_verified and lower(s.custom_domain) = $1)
		      or (position('.' in $1) = 0 and lower(s.subdomain) = $1)
		    )
		  limit 1
		) as site_config
	`, domain)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return item, err
}

func (repo Repository) PublicSiteData(ctx context.Context, organizationID string, endpoint string, values url.Values) (map[string]any, error) {
	organizationID, ok := normalizeUUID(organizationID)
	if !ok {
		return nil, ErrInvalidInput
	}
	if err := repo.ensurePublicSiteBrowsable(ctx, organizationID); err != nil {
		return nil, err
	}

	switch strings.TrimSpace(endpoint) {
	case "properties":
		page := parsePublicPositiveInt(values.Get("page"), 1, 1, 10_000)
		limit := parsePublicPositiveInt(values.Get("limit"), 12, 1, 60)
		properties, total, err := repo.listPublicProperties(ctx, organizationID, values, "", page, limit)
		if err != nil {
			return nil, err
		}
		filterOptions, err := repo.listPublicPropertyFilterOptions(ctx, organizationID, values.Get("cidade"), values.Get("bairro"))
		if err != nil {
			return nil, err
		}
		totalPages := 0
		if limit > 0 {
			totalPages = int(math.Ceil(float64(total) / float64(limit)))
		}
		return map[string]any{
			"properties":    properties,
			"total":         total,
			"page":          page,
			"limit":         limit,
			"totalPages":    totalPages,
			"types":         filterOptions.Types,
			"cities":        filterOptions.Cities,
			"neighborhoods": filterOptions.Neighborhoods,
			"condominiums":  filterOptions.Condominiums,
			"purposes":      filterOptions.Purposes,
		}, nil
	case "property":
		property, err := repo.getPublicProperty(ctx, organizationID, values.Get("property_code"))
		if err != nil {
			return nil, err
		}
		return map[string]any{"property": property}, nil
	case "featured":
		properties, _, err := repo.listPublicProperties(ctx, organizationID, values, "featured", 1, 12)
		if err != nil {
			return nil, err
		}
		return map[string]any{"properties": properties}, nil
	case "exclusive":
		properties, _, err := repo.listPublicProperties(ctx, organizationID, values, "exclusive", 1, 12)
		if err != nil {
			return nil, err
		}
		return map[string]any{"properties": properties}, nil
	case "property-types":
		types, err := repo.listPublicPropertyTypes(ctx, organizationID)
		if err != nil {
			return nil, err
		}
		return map[string]any{"types": types}, nil
	case "cities":
		cities, err := repo.listPublicCities(ctx, organizationID)
		if err != nil {
			return nil, err
		}
		return map[string]any{"cities": cities}, nil
	case "neighborhoods":
		neighborhoods, err := repo.listPublicNeighborhoods(ctx, organizationID, values.Get("cidade"))
		if err != nil {
			return nil, err
		}
		return map[string]any{"neighborhoods": neighborhoods}, nil
	case "condominiums":
		condominiums, err := repo.listPublicCondominiums(ctx, organizationID, values.Get("cidade"), values.Get("bairro"))
		if err != nil {
			return nil, err
		}
		return map[string]any{"condominiums": condominiums}, nil
	case "home":
		featured, _, err := repo.listPublicProperties(ctx, organizationID, values, "featured", 1, 6)
		if err != nil {
			return nil, err
		}
		exclusive, _, err := repo.listPublicProperties(ctx, organizationID, values, "exclusive", 1, 6)
		if err != nil {
			return nil, err
		}
		latest, _, err := repo.listPublicProperties(ctx, organizationID, values, "latest", 1, 8)
		if err != nil {
			return nil, err
		}
		filterOptions, err := repo.listPublicPropertyFilterOptions(ctx, organizationID, "", "")
		if err != nil {
			return nil, err
		}
		return map[string]any{
			"featured":  featured,
			"exclusive": exclusive,
			"latest":    latest,
			"types":     filterOptions.Types,
			"cities":    filterOptions.Cities,
		}, nil
	default:
		return nil, ErrInvalidInput
	}
}

// ListPublicMenuItems returns the active menu rows. The Editorial model asks
// for the inactive ones too, to know which of its built-in items were turned off.
func (repo Repository) ListPublicMenuItems(ctx context.Context, organizationID string, includeInactive ...bool) ([]SiteMenuItem, error) {
	organizationID, ok := normalizeUUID(organizationID)
	if !ok {
		return nil, ErrInvalidInput
	}
	if err := repo.ensurePublicSiteBrowsable(ctx, organizationID); err != nil {
		return nil, err
	}

	rows, err := repo.db.Pool().Query(ctx, `
		select id::text, organization_id::text, label, link_type, href, position, open_in_new_tab, is_active, created_at::text
		from public.site_menu_items
		where organization_id = $1::uuid
		  and (is_active = true or $2::boolean)
		order by position asc, created_at asc, id asc
	`, organizationID, len(includeInactive) > 0 && includeInactive[0])
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []SiteMenuItem{}
	for rows.Next() {
		item, err := scanMenuItem(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (repo Repository) ListPublicSearchFilters(ctx context.Context, organizationID string) ([]SiteSearchFilter, error) {
	organizationID, ok := normalizeUUID(organizationID)
	if !ok {
		return nil, ErrInvalidInput
	}
	if err := repo.ensurePublicSiteBrowsable(ctx, organizationID); err != nil {
		return nil, err
	}

	rows, err := repo.db.Pool().Query(ctx, `
		select id::text, organization_id::text, filter_key, label, position, is_active, created_at::text
		from public.site_search_filters
		where organization_id = $1::uuid
		  and is_active = true
		order by position asc, created_at asc, id asc
	`, organizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []SiteSearchFilter{}
	for rows.Next() {
		item, err := scanSearchFilter(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
