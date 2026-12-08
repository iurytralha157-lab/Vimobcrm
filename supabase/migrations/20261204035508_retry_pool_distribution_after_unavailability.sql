begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $migration$
declare
  signature constant regprocedure := 'public.redistribute_lead_from_pool_backend(uuid,uuid,text,uuid,uuid,timestamptz,integer,timestamptz)'::regprocedure;
  definition text;
  previous_lookup constant text := $old$  select event.*
  into v_existing_event
  from private.lead_distribution_events as event
  where event.organization_id = p_organization_id
    and event.idempotency_key = p_idempotency_key;

  if found then$old$;
  legacy_recovery constant text := $new$  -- Old transient receipts remain available for audit. Use one stable
  -- recovery key only for the same lead, queue and pool operation.
  if exists (
    select 1 from private.lead_distribution_events as event
    where event.organization_id = p_organization_id
      and event.idempotency_key = p_idempotency_key
      and event.lead_id = p_lead_id
      and event.round_robin_id = p_round_robin_id
      and event.source = 'pool'
      and event.outcome in ('no_available_members', 'queue_closed', 'queue_waiting', 'pooled')
      and not coalesce((event.result->>'success')::boolean, false)
  ) then
    p_idempotency_key := 'pool-resume:' || encode(sha256(convert_to(p_idempotency_key, 'UTF8')), 'hex');
  end if;

$new$;
  previous_distribution constant text := $old$    v_result := private.distribute_lead(
      p_organization_id,
      p_lead_id,
      p_idempotency_key,
      p_round_robin_id,
      false,
      'pool',
      p_now
    );$old$;
  retryable_distribution constant text := $new$    begin
      v_result := private.distribute_lead(
        p_organization_id,
        p_lead_id,
        p_idempotency_key,
        p_round_robin_id,
        false,
        'pool',
        p_now
      );
      if v_result->>'reason' in ('no_available_members', 'queue_closed', 'queue_waiting', 'pooled') then
        raise sqlstate 'P0Q01' using message='pool_distribution_waiting';
      end if;
    exception when sqlstate 'P0Q01' then
      -- Roll back this attempt's writes while keeping the lead lock and
      -- returning the reason. The next check can use the same operation key.
      if sqlerrm <> 'pool_distribution_waiting' then raise; end if;
      return v_result - 'distribution_event_id';
    end;$new$;
begin
  select pg_get_functiondef(oid) into strict definition from pg_proc
    where oid=signature and prosecdef and 'search_path=""'=any(proconfig);
  if strpos(definition, previous_lookup)=0 or
     cardinality(string_to_array(definition, previous_distribution))<>2 then
    raise exception 'unexpected pool redistribution contract';
  end if;
  definition := overlay(definition placing legacy_recovery
    from strpos(definition, previous_lookup) for 0);
  execute replace(definition, previous_distribution, retryable_distribution);
end
$migration$;

commit;
