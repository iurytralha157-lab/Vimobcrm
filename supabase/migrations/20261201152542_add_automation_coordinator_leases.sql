begin;

create table private.automation_coordinator_leases (
  worker text primary key check (worker in ('vimob:automation-worker:runtime', 'vimob:automation-worker:inactivity')),
  lease_token uuid not null,
  lease_expires_at timestamptz not null
);

alter table private.automation_coordinator_leases enable row level security;
revoke all on table private.automation_coordinator_leases from public, anon, authenticated;
grant select, insert, update, delete on table private.automation_coordinator_leases to service_role;

commit;
