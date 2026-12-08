package analytics

// Receipt coverage is partial. A signed batch can contain items from multiple
// organizations, so each checkpoint must establish the item's ownership.
// The collector sets created_at and received_at at insert time. Use the indexed
// created_at to bound the lookup and submitted_at for the reporting period.
const campaignInsightsFormReceiptSQL = `
	form_receipt_events as materialized (
		select event.id, event.received_at, event.processed_at, event.raw_payload,
			event.payload->'vimob_item_outcomes' as checkpoints
		from public.meta_webhook_events as event
		cross join params
		cross join time_bounds
		where params.allow_form_reconciliation and event.signature_valid is true
		  and (event.organization_id is null or event.organization_id = $1::uuid)
		  and event.created_at >= time_bounds.starts_at and event.created_at < time_bounds.ends_at + interval '7 days'
		  and event.received_at >= time_bounds.starts_at and event.received_at < time_bounds.ends_at + interval '7 days'
		  and exists (
			select 1
			from jsonb_each(case when jsonb_typeof(event.payload->'vimob_item_outcomes') = 'object'
				then event.payload->'vimob_item_outcomes' else '{}'::jsonb end) as checkpoint(key, value)
			where checkpoint.key ~ '^lead:[0-9]+$' and checkpoint.value->>'organization_id' = $1::uuid::text
		  )
	),
	form_receipt_items as (
		select event.id as receipt_id, event.received_at, item.item_number,
			coalesce(event.processed_at, event.received_at) as state_at,
			item.page_id, item.form_id, item.leadgen_id, item.ad_id,
			item.campaign_id, item.adset_id, item.submitted_at,
			event.checkpoints->('lead:' || item.item_number::text) as checkpoint
		from form_receipt_events as event
		cross join time_bounds
		cross join lateral (
			-- Reproduce the worker's order across all valid Lead Ads items
			-- before applying any tenant, page or form filter to an item.
			select row_number() over (order by batch.position, change.position) - 1 as item_number,
				coalesce(nullif(btrim(change.value->'value'->>'page_id'), ''), nullif(btrim(batch.value->>'id'), '')) as page_id,
				coalesce(nullif(btrim(change.value->'value'->>'form_id'), ''), nullif(btrim(change.value->'value'->>'formID'), '')) as form_id,
				coalesce(nullif(btrim(change.value->'value'->>'leadgen_id'), ''), nullif(btrim(change.value->'value'->>'lead_id'), ''), nullif(btrim(change.value->'value'->>'id'), '')) as leadgen_id,
				nullif(btrim(change.value->'value'->>'ad_id'), '') as ad_id,
				nullif(btrim(change.value->'value'->>'campaign_id'), '') as campaign_id,
				nullif(btrim(change.value->'value'->>'adset_id'), '') as adset_id,
				case
					when btrim(change.value->'value'->>'created_time') ~ '^[0-9]{10}$'
						then to_timestamp(btrim(change.value->'value'->>'created_time')::bigint)
					when btrim(change.value->'value'->>'created_time') ~ '^[0-9]{13}$'
						then to_timestamp(btrim(change.value->'value'->>'created_time')::bigint / 1000)
				end as submitted_at
			from jsonb_array_elements(case when jsonb_typeof(event.raw_payload->'entry') = 'array'
				then event.raw_payload->'entry' else '[]'::jsonb end) with ordinality as batch(value, position)
			cross join lateral jsonb_array_elements(case when jsonb_typeof(batch.value->'changes') = 'array'
				then batch.value->'changes' else '[]'::jsonb end) with ordinality as change(value, position)
			where lower(btrim(change.value->>'field', U&' \0009\000A\000B\000C\000D\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000')) = 'leadgen'
			  and jsonb_typeof(change.value->'value') = 'object'
		) as item
		where item.submitted_at >= time_bounds.starts_at and item.submitted_at < time_bounds.ends_at
		  and item.page_id is not null and item.form_id is not null and item.leadgen_id ~ '^[0-9]{1,30}$'
	),
	form_receipt_ids as (
		select leadgen_id, min(page_id) as page_id, min(form_id) as form_id,
			min(ad_id) as ad_id, min(campaign_id) as campaign_id, min(adset_id) as adset_id,
			(array_agg(case when coalesce(checkpoint->>'reason', '') not in
				('invalid_item', 'route_ambiguous', 'route_owner_changed', 'route_generation_changed')
				then checkpoint->>'state' end order by state_at desc, received_at desc, receipt_id desc, item_number desc))[1] as current_state
		from form_receipt_items
		where checkpoint->>'organization_id' = $1::uuid::text
		  and checkpoint->>'state' in ('processed', 'duplicate', 'discarded', 'waiting_route', 'waiting_config', 'retry', 'permanent_failure', 'quarantined')
		group by leadgen_id
		having count(distinct page_id) = 1 and count(distinct form_id) = 1
		   and count(distinct ad_id) <= 1 and count(distinct campaign_id) <= 1 and count(distinct adset_id) <= 1
	),
	form_receipt_ads as (
		select distinct ad_id from form_receipt_ids where ad_id is not null
	),
	form_receipt_ad_catalog as (
		select metric.ad_id, min(metric.external_account_id) as account_id,
			min(nullif(btrim(metric.campaign_id), '')) as campaign_id,
			max(nullif(btrim(metric.campaign_name), '')) as campaign_name,
			min(nullif(btrim(metric.adset_id), '')) as adset_id,
			case when count(distinct nullif(btrim(metric.objective), '')) = 1
				then min(nullif(btrim(metric.objective), '')) end as objective,
			case when count(distinct nullif(btrim(metric.raw_actions->>'vimob_page_id'), '')) = 1
				then min(nullif(btrim(metric.raw_actions->>'vimob_page_id'), '')) end as page_id
		from form_receipt_ads as ad
		join public.marketing_performance_daily as metric
		  on metric.organization_id = $1::uuid and metric.ad_id = ad.ad_id
		where metric.provider = 'meta' and metric.level = 'ad' and metric.entity_id = metric.ad_id
		group by metric.ad_id
		having count(distinct metric.external_account_id) = 1
		   and count(distinct nullif(btrim(metric.campaign_id), '')) = 1
		   and count(distinct nullif(btrim(metric.adset_id), '')) <= 1
	),`

const campaignInsightsFormReconciliationSQL = `
	form_reconciliation_states as (
		select coalesce(receipt.campaign_id, ad.campaign_id) as campaign_id, ad.campaign_name,
			case
				when crm.has_match then 'matched'
				when receipt.current_state in ('waiting_route', 'waiting_config', 'retry') then 'pending'
				when receipt.current_state in ('permanent_failure', 'quarantined') then 'terminal_unmatched'
				else 'indeterminate'
			end as state
		from form_receipt_ids as receipt
		cross join params
		left join form_receipt_ad_catalog as ad on ad.ad_id = receipt.ad_id
		cross join lateral (
			select exists (
				select 1 from public.lead_entry_events as entry
				join public.leads as lead on lead.id = entry.lead_id and lead.organization_id = entry.organization_id
				where entry.organization_id = $1::uuid and entry.provider = 'meta' and entry.is_countable = true
				  and entry.provider_event_id = receipt.leadgen_id
				  and (nullif(entry.form_id, '') is null or entry.form_id = receipt.form_id)
				  and (nullif(entry.page_id, '') is null or entry.page_id = receipt.page_id)
				  and lower(coalesce(lead.metadata->>'meta_details_status', '')) <> 'pending'
				union all
				select 1 from public.leads as lead
				where lead.organization_id = $1::uuid and lead.meta_lead_id = receipt.leadgen_id
				  and lower(coalesce(lead.metadata->>'meta_details_status', '')) <> 'pending'
			) as has_match
		) as crm
		where receipt.current_state <> 'discarded'
		  and coalesce(receipt.campaign_id, ad.campaign_id) is not null
		  and (receipt.campaign_id is null or ad.campaign_id is null or receipt.campaign_id = ad.campaign_id)
		  and (receipt.adset_id is null or ad.adset_id is null or receipt.adset_id = ad.adset_id)
		  and (ad.page_id is null or ad.page_id = receipt.page_id)
		  and (params.page_id is null or receipt.page_id = params.page_id)
		  and (params.ad_id is null or receipt.ad_id = params.ad_id)
		  and (params.adset_id is null or coalesce(receipt.adset_id, ad.adset_id) = params.adset_id)
		  and (params.account_id is null or ad.account_id = params.account_id)
		  and (params.objective is null or ad.objective = params.objective)
		  and (cardinality(params.campaign_ids) = 0 or coalesce(receipt.campaign_id, ad.campaign_id) = any(params.campaign_ids))
	),
	form_reconciliation as (
		select campaign_id, max(campaign_name) as campaign_name,
			jsonb_build_object(
				'knownIds', count(*),
				'matchedIds', count(*) filter (where state = 'matched'),
				'pendingIds', count(*) filter (where state = 'pending'),
				'terminalUnmatchedIds', count(*) filter (where state = 'terminal_unmatched'),
				'indeterminateIds', count(*) filter (where state = 'indeterminate')
			) as counts
		from form_reconciliation_states
		group by campaign_id
	),`
