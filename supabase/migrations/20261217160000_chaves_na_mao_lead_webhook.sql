-- Chaves na Mao publishes a lead webhook contract
-- (github.com/chavesnamao/documentation, lead-documentation): POST JSON with
-- Basic base64(email:token) per advertiser account. Leads use the shared
-- portal webhook ledger for idempotency, so it must accept this portal.
-- The advertiser token is stored only as a SHA-256 digest in
-- portal_integrations.lead_webhook_secret_ref.

alter table public.portal_webhook_events
  drop constraint if exists portal_webhook_events_portal_check;

alter table public.portal_webhook_events
  add constraint portal_webhook_events_portal_check
  check (portal = any (array['grupo_olx'::text, 'chaves_na_mao'::text]))
  not valid;

alter table public.portal_webhook_events
  validate constraint portal_webhook_events_portal_check;

comment on constraint portal_webhook_events_portal_check on public.portal_webhook_events is
  'Lead webhook events from Grupo OLX and Chaves na Mao; each portal keeps its own integration and token.';
