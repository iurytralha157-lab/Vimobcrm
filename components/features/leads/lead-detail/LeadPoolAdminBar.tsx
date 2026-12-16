'use client';

import { Inbox, Loader2, Shuffle, UserRoundCheck, UserRoundPen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useClaimQueuePool } from '@/hooks/leads/use-claim-queue-pool';
import { useAssignLeadRoundRobin } from '@/hooks/use-assign-lead-roundrobin';
import { canAssignFromLeadPool, canClaimQueuePool, leadPoolReasonLabel, type QueuePoolLead } from '@/lib/queue-pool';
import { cn } from '@/lib/utils';

const smallButton = 'h-7 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-2.5 text-[11px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)] max-md:h-10';

/**
 * The administrator opens a pooled lead read-only. Only what gives the lead an
 * owner works: take it, hand it to someone, or send it back to the queue.
 */
export function LeadPoolAdminBar({ lead, disabled = false, changingAssignee = false, onChangeAssignee, className }: {
  lead: QueuePoolLead;
  disabled?: boolean;
  changingAssignee?: boolean;
  onChangeAssignee: () => void;
  className?: string;
}) {
  const claim = useClaimQueuePool();
  const redistribute = useAssignLeadRoundRobin();
  if (!canAssignFromLeadPool(lead)) return null;
  const busy = disabled || claim.isPending || redistribute.isPending || changingAssignee;
  // A lead that no queue serves has no queue to try again.
  const hasQueue = Boolean(lead.queue_pool?.round_robin_id);
  return (
    <div data-lead-pool-admin role="status" className={cn('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 bg-[rgba(255,69,41,.08)] px-3 py-2 text-[12px] font-light text-[var(--app-text-primary)]', className)}>
      <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
        <Inbox strokeWidth={1.6} className="size-3.5" />
      </span>
      <div className="min-w-0 flex-[1_1_220px]">
        <p className="text-[12px]">Lead no bolsão · sem responsável</p>
        <p className="text-[10px] text-[var(--app-text-secondary)]">
          {leadPoolReasonLabel(lead.queue_pool?.reason)} O card fica só para leitura até alguém ser o responsável.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {canClaimQueuePool(lead) && (
          <Button type="button" size="sm" disabled={busy} className={cn(smallButton, 'bg-[#ff4529] text-white hover:bg-[#ff4529]/90')} onClick={() => claim.mutate({ lead })}>
            {claim.isPending ? <Loader2 aria-hidden="true" className="mr-1 size-3 animate-spin" /> : <UserRoundCheck aria-hidden="true" strokeWidth={1.6} className="mr-1 size-3" />}
            {claim.isPending ? 'Pegando…' : 'Pegar para mim'}
          </Button>
        )}
        <Button type="button" size="sm" disabled={busy} className={smallButton} onClick={onChangeAssignee}>
          {changingAssignee ? <Loader2 aria-hidden="true" className="mr-1 size-3 animate-spin" /> : <UserRoundPen aria-hidden="true" strokeWidth={1.6} className="mr-1 size-3" />}
          {changingAssignee ? 'Passando…' : 'Mudar responsável'}
        </Button>
        {hasQueue && (
          <Button type="button" size="sm" disabled={busy} className={smallButton} onClick={() => redistribute.mutate(lead.id)}>
            {redistribute.isPending ? <Loader2 aria-hidden="true" className="mr-1 size-3 animate-spin" /> : <Shuffle aria-hidden="true" strokeWidth={1.6} className="mr-1 size-3" />}
            {redistribute.isPending ? 'Distribuindo…' : 'Distribuir pela fila'}
          </Button>
        )}
      </div>
    </div>
  );
}
