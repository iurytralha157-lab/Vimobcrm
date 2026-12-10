-- Configuracoes extras do site publico, por conta.
--
-- Guarda num unico documento o que a tela Configuracoes > Site passou a
-- permitir editar: campos e perguntas do formulario de contato, botao de
-- WhatsApp, secoes da pagina inicial (quais aparecem e em que ordem), redes
-- sociais adicionais e o mapa do escritorio. Conta sem linha usa os padroes da
-- API, que repetem o comportamento anterior do site. A tabela fica no schema
-- private e so a API a le e grava.

create table private.site_extras (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint site_extras_config_object
    check (jsonb_typeof(config) = 'object')
);

alter table private.site_extras enable row level security;

revoke all on table private.site_extras from public, anon, authenticated, service_role;

grant select, insert, update, delete on table private.site_extras to service_role;
