package site

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type sitePublicationAddress struct {
	active         bool
	slug           string
	domain         string
	domainVerified bool
}

func changesSitePublicationAddress(values map[string]any) bool {
	activating, _ := values["is_active"].(bool)
	_, changesSlug := values["subdomain"]
	_, changesDomain := values["custom_domain"]
	return activating || changesSlug || changesDomain
}

func lockSitePublicationAddress(ctx context.Context, tx pgx.Tx, organizationID string) (sitePublicationAddress, error) {
	var address sitePublicationAddress
	err := tx.QueryRow(ctx, `
		select is_active, coalesce(subdomain, ''), coalesce(custom_domain, ''), domain_verified
		from public.organization_sites
		where organization_id = $1::uuid
		for update
	`, organizationID).Scan(&address.active, &address.slug, &address.domain, &address.domainVerified)
	if errors.Is(err, pgx.ErrNoRows) {
		return sitePublicationAddress{}, ErrSiteNotFound
	}
	return address, err
}

func (address sitePublicationAddress) validatePatch(values map[string]any) error {
	if active, ok := values["is_active"].(bool); ok {
		address.active = active
	}
	if !address.active {
		return nil
	}
	if value, changed := values["subdomain"]; changed {
		address.slug, _ = value.(string)
	}
	slug := strings.ToLower(address.slug)
	if len(slug) >= 3 && len(slug) <= 63 && domainLabelPattern.MatchString(slug) {
		return nil
	}
	if value, changed := values["custom_domain"]; changed {
		nextDomain, _ := value.(string)
		address.domainVerified = address.domainVerified && strings.EqualFold(address.domain, nextDomain)
		address.domain = nextDomain
	}
	if address.domainVerified && isValidPublicDomain(strings.ToLower(address.domain)) {
		return nil
	}
	return ErrSitePublicationAddressRequired
}

func mapSitePublicationWriteError(err error) error {
	var databaseError *pgconn.PgError
	if !errors.As(err, &databaseError) || databaseError.Code != "23505" {
		return err
	}
	switch databaseError.ConstraintName {
	case "organization_sites_subdomain_key":
		return ErrSiteSlugInUse
	case "organization_sites_custom_domain_key":
		return ErrSiteDomainInUse
	default:
		return err
	}
}
