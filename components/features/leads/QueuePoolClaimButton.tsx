'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LeadPoolClaimDialog } from '@/components/features/leads/lead-detail/LeadPoolClaimDialog';
import { useClaimQueuePool } from '@/hooks/leads/use-claim-queue-pool';
import { canClaimQueuePool, type QueuePoolLead } from '@/lib/queue-pool';
import { cn } from '@/lib/utils';

export function QueuePoolClaimButton({ lead, compact = false, className, disabled = false, leadName }: { lead: QueuePoolLead; compact?: boolean; className?: string; disabled?: boolean; leadName?: string }) {
  const claim = useClaimQueuePool();
  const [asking, setAsking] = useState(false);
  if (!lead.queue_pool || lead.assigned_user_id) return null;
  // The pool of leads that found nobody on arrival asks before handing the lead over.
  const unassignedPool = lead.queue_pool.kind === 'unassigned';
  const poolTag = <span data-lead-pool-tag className="pointer-events-auto inline-flex h-10 shrink-0 items-center rounded-[6px] bg-[rgba(255,69,41,.12)] px-1.5 text-[10px] font-light text-[#c2331d] md:h-6 dark:text-[#ff8a75]">Bolsão</span>;
  if (!canClaimQueuePool(lead)) {
    return unassignedPool ? poolTag : <span className={cn('text-[11px] text-muted-foreground', className)}>Bolsão da fila</span>;
  }
  if (unassignedPool) {
    return <>
      {poolTag}
      <Button type="button" size="sm" disabled={disabled} className={cn('pointer-events-auto', compact && 'h-10 px-2 text-[10px] md:h-6', className)} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setAsking(true); }}>
        Pegar lead
      </Button>
      {asking && <LeadPoolClaimDialog lead={lead} leadName={leadName?.trim() || 'Lead'} onClose={() => setAsking(false)} />}
    </>;
  }
  return <Button type="button" size="sm" disabled={claim.isPending || disabled} className={cn('pointer-events-auto', compact && 'h-10 px-2 text-[10px] md:h-6', className)} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); claim.mutate({ lead }); }}>
    {claim.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />}
    {claim.isPending ? 'Assumindo...' : 'Assumir lead'}
  </Button>;
}
