begin;

-- One commit records the step result and moves or closes its execution.
-- Older Edge revisions keep their existing API until coordinated rollout.
create function public.finalize_automation_step(
  p_organization_id uuid,
  p_execution_id uuid,
  p_step_id uuid,
  p_node_key text,
  p_lease_token text,
  p_attempt integer,
  p_outcome text,
  p_next_node_key text,
  p_output jsonb,
  p_error_code text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  execution public.automation_executions%rowtype;
  observed_at timestamptz := pg_catalog.clock_timestamp();
  is_terminal boolean;
begin
  if p_outcome is null or p_outcome not in ('succeeded', 'failed', 'cancelled')
     or (p_outcome <> 'succeeded' and p_next_node_key is not null)
     or p_attempt is null or p_attempt < 1
     or nullif(pg_catalog.btrim(p_lease_token), '') is null
     or pg_catalog.jsonb_typeof(coalesce(p_output, '{}'::jsonb)) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_automation_step_result';
  end if;

  select e.* into execution
  from public.automation_executions e
  where e.id = p_execution_id
    and e.organization_id = p_organization_id
    and e.status = 'running'
    and e.locked_by = p_lease_token
    and e.locked_at >= observed_at - interval '15 minutes'
    and e.current_node_key = p_node_key
    and e.attempt_count = p_attempt
  for update;

  if not found or (
    execution.cancellation_requested_at is not null and p_outcome <> 'cancelled'
  ) then
    return false;
  end if;
  observed_at := pg_catalog.clock_timestamp();
  if execution.locked_at < observed_at - interval '15 minutes' then
    return false;
  end if;

  update public.automation_execution_steps s
  set status = p_outcome,
      output = coalesce(p_output, '{}'::jsonb),
      error_message = p_error_code,
      completed_at = observed_at
  where s.id = p_step_id
    and s.execution_id = execution.id
    and s.organization_id = execution.organization_id
    and s.flow_version_id = execution.flow_version_id
    and s.node_key = p_node_key
    and s.attempt = p_attempt
    and s.status = 'running';

  if not found then
    return false;
  end if;

  -- Preserve prior attempts, including the indication that their worker
  -- disappeared. The action's durable effect key remains unchanged.
  update public.automation_execution_steps s
  set status = 'cancelled', error_message = 'execution_lease_superseded', completed_at = observed_at
  where s.execution_id = execution.id
    and s.organization_id = execution.organization_id
    and s.flow_version_id = execution.flow_version_id
    and s.attempt < p_attempt
    and s.status = 'running';

  is_terminal := p_outcome <> 'succeeded' or p_next_node_key is null;
  update public.automation_executions e
  set status = case when not is_terminal then 'running'
                    when p_outcome = 'succeeded' then 'completed' else p_outcome end,
      current_node_key = case when p_outcome = 'succeeded' then p_next_node_key else e.current_node_key end,
      completed_at = case when is_terminal then observed_at else e.completed_at end,
      error_message = case when p_outcome <> 'succeeded' then p_error_code else e.error_message end,
      locked_at = case when is_terminal then null else observed_at end,
      locked_by = case when is_terminal then null else e.locked_by end,
      updated_at = observed_at
  where e.id = execution.id and e.organization_id = execution.organization_id;

  if not found then
    raise exception using errcode = '55000', message = 'automation_step_cursor_not_updated';
  end if;
  return true;
end
$function$;

revoke all on function public.finalize_automation_step(uuid, uuid, uuid, text, text, integer, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.finalize_automation_step(uuid, uuid, uuid, text, text, integer, text, text, jsonb, text)
  to service_role;

create function public.renew_automation_step_lease(
  p_organization_id uuid, p_execution_id uuid, p_lease_token text, p_attempt integer
)
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  with renewed as (
    update public.automation_executions
    set locked_at = pg_catalog.clock_timestamp(), updated_at = pg_catalog.clock_timestamp()
    where organization_id = p_organization_id
      and id = p_execution_id
      and status = 'running'
      and locked_by = p_lease_token
      and attempt_count = p_attempt
      and cancellation_requested_at is null
      and locked_at >= pg_catalog.clock_timestamp() - interval '15 minutes'
    returning id
  )
  select exists(select 1 from renewed);
$function$;

revoke all on function public.renew_automation_step_lease(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.renew_automation_step_lease(uuid, uuid, text, integer) to service_role;

commit;
