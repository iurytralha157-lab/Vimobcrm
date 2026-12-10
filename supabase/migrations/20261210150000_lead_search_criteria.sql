-- O que o lead procura: tipo de imovel, cidade, bairro, valor maximo e
-- quantidades minimas (quartos, suites, banheiros, vagas).
--
-- Um documento por lead, preenchido no formulario de novo lead e na aba
-- Imoveis do card, onde tambem filtra as sugestoes do estoque. Fica fora da
-- linha do lead de proposito, como os campos personalizados: os comandos de
-- criar e atualizar lead nao mudam. A tabela fica no schema private e so a API
-- a le e grava.

create table private.lead_search_criteria (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  criteria jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint lead_search_criteria_object
    check (jsonb_typeof(criteria) = 'object')
);

create index lead_search_criteria_organization_idx
  on private.lead_search_criteria (organization_id);

alter table private.lead_search_criteria enable row level security;

revoke all on table private.lead_search_criteria from public, anon, authenticated, service_role;

grant select, insert, update, delete on table private.lead_search_criteria to service_role;
