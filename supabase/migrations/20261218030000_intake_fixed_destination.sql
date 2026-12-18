-- Lead intake by webhook and public API can now pick where the lead goes:
--   * webhooks_integrations.target_user_id: a fixed broker; the lead is assigned
--     to this person directly and the distribution queues are skipped.
--   * organization_api_keys.target_pipeline_id / target_stage_id / target_user_id:
--     the same choice per API key (funnel, column and broker).
-- Every column is optional: empty keeps the old behaviour (queues decide).
-- The Go API reads these columns through to_jsonb(...), so it keeps working,
-- with the old behaviour, while this migration is not applied yet.

alter table public.webhooks_integrations
  add column if not exists target_user_id uuid references public.users(id) on delete set null;

comment on column public.webhooks_integrations.target_user_id is
  'Fixed broker for leads received by this incoming webhook. Null: the distribution queues decide.';

alter table public.organization_api_keys
  add column if not exists target_pipeline_id uuid references public.pipelines(id) on delete set null,
  add column if not exists target_stage_id uuid references public.stages(id) on delete set null,
  add column if not exists target_user_id uuid references public.users(id) on delete set null;

comment on column public.organization_api_keys.target_pipeline_id is
  'Funnel for leads created with this key. Null: the default funnel and the distribution queues decide.';
comment on column public.organization_api_keys.target_stage_id is
  'Column (stage) for leads created with this key. Null: the first column of the funnel.';
comment on column public.organization_api_keys.target_user_id is
  'Fixed broker for leads created with this key. Null: the distribution queues decide.';
