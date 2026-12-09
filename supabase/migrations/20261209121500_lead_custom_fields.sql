-- Campos personalizados do lead, definidos por conta.
--
-- Contas fora do segmento imobiliario (ex.: protecao veicular) guardam aqui os
-- dados proprios do negocio: placa, chassi, cota. As definicoes dizem quais
-- campos a conta usa; os valores ficam num unico objeto por lead. As tabelas
-- ficam no schema private e so a API as le e grava.

create table private.lead_custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  field_key text not null,
  label text not null,
  field_type text not null default 'text',
  position integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint lead_custom_field_definitions_key_format
    check (field_key ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint lead_custom_field_definitions_label_length
    check (char_length(btrim(label)) between 1 and 80),
  constraint lead_custom_field_definitions_type
    check (field_type in ('text', 'number', 'currency', 'date', 'phone')),
  constraint lead_custom_field_definitions_unique_key
    unique (organization_id, field_key)
);

create table private.lead_custom_field_values (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  field_values jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint lead_custom_field_values_object
    check (jsonb_typeof(field_values) = 'object')
);

create index lead_custom_field_values_organization_idx
  on private.lead_custom_field_values (organization_id);

alter table private.lead_custom_field_definitions enable row level security;
alter table private.lead_custom_field_values enable row level security;

revoke all on table private.lead_custom_field_definitions from public, anon, authenticated, service_role;
revoke all on table private.lead_custom_field_values from public, anon, authenticated, service_role;

grant select, insert, update, delete on table private.lead_custom_field_definitions to service_role;
grant select, insert, update, delete on table private.lead_custom_field_values to service_role;
