'use client';

import { Inbox, Loader2, UserRoundCheck } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useClaimQueuePool } from '@/hooks/leads/use-claim-queue-pool';
import { canClaimQueuePool, leadPoolReasonLabel, type QueuePoolLead } from '@/lib/queue-pool';
import { cn } from '@/lib/utils';

const primaryButton = 'h-[34px] rounded-[6px] bg-[#ff4529] px-3 text-[12px] font-light text-white shadow-none hover:bg-[#ff4529]/90 max-md:h-11';
const quietButton = 'h-[34px] rounded-[6px] border-0 bg-[rgba(15,23,42,.06)] px-3 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[rgba(15,23,42,.1)] dark:bg-white/[.06] dark:hover:bg-white/[.1] max-md:h-11';

/**
 * A lead waiting in the pool has no owner. Anyone in its audience sees that it
 * exists, but has to take it before opening, moving or messaging it. This is
 * the question asked instead of opening the card.
 */
export function LeadPoolClaimDialog({ lead, leadName, onClose }: {
  lead: QueuePoolLead;
  leadName: string;
  onClose: () => void;
}) {
  const claim = useClaimQueuePool();
  const canClaim = canClaimQueuePool(lead);
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open && !claim.isPending) onClose(); }}>
      <AlertDialogContent data-lead-pool-claim className="z-[170] w-[calc(100%_-_2rem)] max-w-[420px] gap-4 rounded-[8px] border-0 p-5 text-[12px] font-light shadow-none">
        <AlertDialogHeader className="gap-3 space-y-0 text-left">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="flex size-[34px] shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
              <Inbox strokeWidth={1.6} className="size-4" />
            </span>
            <div className="min-w-0">
              <AlertDialogTitle className="truncate text-[14px] font-normal leading-tight">{leadName}</AlertDialogTitle>
              <p className="text-[10px] text-[var(--app-text-secondary)]">Lead no bolsão · sem responsável</p>
            </div>
          </div>
          <AlertDialogDescription className="text-[12px] font-light leading-relaxed text-[var(--app-text-primary)]">
            {canClaim
              ? 'Este lead está no bolsão. Quer pegar para você e iniciar o atendimento?'
              : 'Este lead está no bolsão, e o seu acesso não permite pegar leads. Fale com um administrador.'}
          </AlertDialogDescription>
          <p className="text-[10px] text-[var(--app-text-secondary)]">
            {leadPoolReasonLabel(lead.queue_pool?.reason)} Para abrir, mover ou mandar mensagem, o lead precisa de um responsável.
          </p>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <AlertDialogCancel disabled={claim.isPending} className={cn(quietButton, 'mt-0')}>{canClaim ? 'Agora não' : 'Fechar'}</AlertDialogCancel>
          {canClaim && (
            <Button type="button" disabled={claim.isPending} className={primaryButton} onClick={() => claim.mutate({ lead })}>
              {claim.isPending
                ? <Loader2 aria-hidden="true" className="mr-1.5 size-3.5 animate-spin" />
                : <UserRoundCheck aria-hidden="true" strokeWidth={1.6} className="mr-1.5 size-3.5" />}
              {claim.isPending ? 'Pegando…' : 'Pegar lead'}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
