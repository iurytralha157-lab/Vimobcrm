package site

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// SiteExtras holds the public-site settings kept as one JSON document per
// organization in private.site_extras: the contact form, the WhatsApp button,
// the home sections, the extra social networks and the office map. An
// organization without a row gets defaultSiteExtras, which repeats what the
// site did before these settings existed.
type SiteExtras struct {
	LeadForm       SiteLeadForm       `json:"lead_form"`
	WhatsAppButton SiteWhatsAppButton `json:"whatsapp_button"`
	HomeSections   []SiteHomeSection  `json:"home_sections"`
	Social         map[string]string  `json:"social"`
	ShowMap        bool               `json:"show_map"`
}

type SiteLeadForm struct {
	Fields         map[string]string      `json:"fields"`
	Questions      []SiteLeadFormQuestion `json:"questions"`
	SuccessMessage string                 `json:"success_message"`
}

type SiteLeadFormQuestion struct {
	ID       string   `json:"id"`
	Label    string   `json:"label"`
	Type     string   `json:"type"`
	Options  []string `json:"options"`
	Required bool     `json:"required"`
}

type SiteWhatsAppButton struct {
	Enabled  bool   `json:"enabled"`
	AskFirst bool   `json:"ask_first"`
	Message  string `json:"message"`
}

type SiteHomeSection struct {
	ID string `json:"id"`
	On bool   `json:"on"`
}

const (
	maxSiteLeadFormQuestions       = 12
	maxSiteLeadFormQuestionLabel   = 120
	maxSiteLeadFormQuestionOptions = 12
	maxSiteLeadFormOptionRunes     = 60
	maxSiteLeadFormSuccessMessage  = 200
	maxSiteWhatsAppMessage         = 300
	maxSiteSocialLinkRunes         = 300
)

var (
	siteLeadFormFieldDefaults = [][2]string{
		{"email", "opt"},
		{"best_time", "opt"},
		{"interest", "off"},
		{"message", "req"},
	}
	siteHomeSectionIDs         = []string{"destaque", "novos", "categorias", "aluguel", "ajuda", "sobre", "bairros"}
	siteExtraSocialKeys        = []string{"tiktok", "x", "threads", "pinterest", "telegram"}
	siteLeadFormQuestionIDRule = regexp.MustCompile(`^[a-z0-9_-]{1,40}$`)
)

func defaultSiteExtras() SiteExtras {
	fields := map[string]string{}
	for _, field := range siteLeadFormFieldDefaults {
		fields[field[0]] = field[1]
	}
	sections := make([]SiteHomeSection, 0, len(siteHomeSectionIDs))
	for _, id := range siteHomeSectionIDs {
		sections = append(sections, SiteHomeSection{ID: id, On: true})
	}
	return SiteExtras{
		LeadForm:       SiteLeadForm{Fields: fields, Questions: []SiteLeadFormQuestion{}},
		WhatsAppButton: SiteWhatsAppButton{Enabled: true, AskFirst: true},
		HomeSections:   sections,
		Social:         map[string]string{},
		ShowMap:        true,
	}
}

// normalizeSiteExtras keeps only what the site understands and rejects values
// the editor would never send (an empty question, an oversized text).
func normalizeSiteExtras(extras *SiteExtras) error {
	fields := map[string]string{}
	for _, field := range siteLeadFormFieldDefaults {
		mode := extras.LeadForm.Fields[field[0]]
		if mode != "off" && mode != "opt" && mode != "req" {
			mode = field[1]
		}
		fields[field[0]] = mode
	}
	extras.LeadForm.Fields = fields

	if len(extras.LeadForm.Questions) > maxSiteLeadFormQuestions {
		return ErrInvalidInput
	}
	questions := make([]SiteLeadFormQuestion, 0, len(extras.LeadForm.Questions))
	seenQuestions := map[string]bool{}
	for _, question := range extras.LeadForm.Questions {
		question.ID = strings.TrimSpace(question.ID)
		question.Label = strings.TrimSpace(question.Label)
		labelRunes := len([]rune(question.Label))
		if !siteLeadFormQuestionIDRule.MatchString(question.ID) || seenQuestions[question.ID] ||
			labelRunes < 1 || labelRunes > maxSiteLeadFormQuestionLabel {
			return ErrInvalidInput
		}
		seenQuestions[question.ID] = true

		options := []string{}
		switch question.Type {
		case "text":
		case "options":
			seenOptions := map[string]bool{}
			for _, option := range question.Options {
				option = strings.TrimSpace(option)
				if option == "" || seenOptions[option] {
					continue
				}
				if len([]rune(option)) > maxSiteLeadFormOptionRunes {
					return ErrInvalidInput
				}
				seenOptions[option] = true
				options = append(options, option)
			}
			if len(options) < 2 || len(options) > maxSiteLeadFormQuestionOptions {
				return ErrInvalidInput
			}
		default:
			return ErrInvalidInput
		}
		question.Options = options
		questions = append(questions, question)
	}
	extras.LeadForm.Questions = questions

	extras.LeadForm.SuccessMessage = strings.TrimSpace(extras.LeadForm.SuccessMessage)
	extras.WhatsAppButton.Message = strings.TrimSpace(extras.WhatsAppButton.Message)
	if len([]rune(extras.LeadForm.SuccessMessage)) > maxSiteLeadFormSuccessMessage ||
		len([]rune(extras.WhatsAppButton.Message)) > maxSiteWhatsAppMessage {
		return ErrInvalidInput
	}

	known := map[string]bool{}
	for _, id := range siteHomeSectionIDs {
		known[id] = true
	}
	sections := make([]SiteHomeSection, 0, len(siteHomeSectionIDs))
	seenSections := map[string]bool{}
	for _, section := range extras.HomeSections {
		if !known[section.ID] || seenSections[section.ID] {
			continue
		}
		seenSections[section.ID] = true
		sections = append(sections, section)
	}
	for _, id := range siteHomeSectionIDs {
		if !seenSections[id] {
			sections = append(sections, SiteHomeSection{ID: id, On: true})
		}
	}
	extras.HomeSections = sections

	social := map[string]string{}
	for _, key := range siteExtraSocialKeys {
		link := strings.TrimSpace(extras.Social[key])
		if len([]rune(link)) > maxSiteSocialLinkRunes {
			return ErrInvalidInput
		}
		if link != "" {
			social[key] = link
		}
	}
	extras.Social = social
	return nil
}

func (repo Repository) loadSiteExtras(ctx context.Context, organizationID string) (SiteExtras, error) {
	var raw []byte
	err := repo.db.Pool().QueryRow(ctx, `
		select config
		from private.site_extras
		where organization_id = $1::uuid
	`, organizationID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return defaultSiteExtras(), nil
	}
	if err != nil {
		// The API can go live before the migration that creates the table.
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && databaseError.Code == "42P01" {
			return defaultSiteExtras(), nil
		}
		return SiteExtras{}, err
	}

	extras := defaultSiteExtras()
	if err := json.Unmarshal(raw, &extras); err != nil {
		return defaultSiteExtras(), nil
	}
	if err := normalizeSiteExtras(&extras); err != nil {
		return defaultSiteExtras(), nil
	}
	return extras, nil
}

func (repo Repository) GetSiteExtras(ctx context.Context, tenantContext tenant.Context) (SiteExtras, error) {
	return repo.loadSiteExtras(ctx, tenantContext.OrganizationID)
}

func (repo Repository) UpdateSiteExtras(ctx context.Context, tenantContext tenant.Context, extras SiteExtras) (SiteExtras, error) {
	if err := normalizeSiteExtras(&extras); err != nil {
		return SiteExtras{}, err
	}
	config, err := json.Marshal(extras)
	if err != nil {
		return SiteExtras{}, err
	}
	if _, err := repo.db.Pool().Exec(ctx, `
		insert into private.site_extras (organization_id, config)
		values ($1::uuid, $2::jsonb)
		on conflict (organization_id) do update
		set config = excluded.config, updated_at = now()
	`, tenantContext.OrganizationID, string(config)); err != nil {
		return SiteExtras{}, err
	}
	return extras, nil
}

func (repo Repository) GetPublicSiteExtras(ctx context.Context, organizationID string) (SiteExtras, error) {
	organizationID, ok := normalizeUUID(organizationID)
	if !ok {
		return SiteExtras{}, ErrInvalidInput
	}
	if err := repo.ensurePublicSiteBrowsable(ctx, organizationID); err != nil {
		return SiteExtras{}, err
	}
	return repo.loadSiteExtras(ctx, organizationID)
}

func (handler Handler) GetSiteExtras(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	extras, err := handler.repo.GetSiteExtras(r.Context(), tenantContext)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[SiteExtras]{Data: extras})
}

func (handler Handler) UpdateSiteExtras(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	// Keys the editor leaves out keep their defaults.
	extras := defaultSiteExtras()
	if err := httpserver.DecodeJSON(w, r, &extras, 1<<20); err != nil {
		return
	}
	saved, err := handler.repo.UpdateSiteExtras(r.Context(), tenantContext, extras)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[SiteExtras]{Data: saved})
}

func (handler Handler) GetPublicSiteExtras(w http.ResponseWriter, r *http.Request) {
	extras, err := handler.repo.GetPublicSiteExtras(r.Context(), r.URL.Query().Get("organization_id"))
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[SiteExtras]{Data: extras})
}
