import type { ReactNode } from 'react';
import { ptBR } from 'date-fns/locale';
import { ArrowLeftRight } from 'lucide-react';
import { formatDateSafely } from '@/components/features/leads/lead-detail/utils';
import type { UnifiedHistoryEvent } from '@/hooks/use-lead-history';
import { formatPersonDisplayName } from '@/lib/display-name';
import { compareLeadCardHistoryDates, isLeadOwnershipEvent } from './history-categories';

const TITLE = 'text-[10px] font-[200]! uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]';
const SECTION = 'space-y-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3';
const NOTE = 'text-[11px] font-light text-[var(--app-text-secondary)]';

/** Transferir tab: who owns the lead now, change owner, change funnel / automatic distribution and the ownership history. */
export function LeadTransferPanel({ location, assigneeName, canTransfer, assigneePicker, pipelineDistribution, events, historyPartial }: {
  location: string;
  assigneeName: string | null;
  canTransfer: boolean;
  assigneePicker: ReactNode;
  /** Funnel change with manual or automatic (roleta) distribution, wrapped in TransferFunnelSection; renders nothing without permission. */
  pipelineDistribution: ReactNode;
  events: UnifiedHistoryEvent[];
  historyPartial: boolean;
}) {
  const ownership = events.filter(isLeadOwnershipEvent).sort((a, b) => compareLeadCardHistoryDates(a, b, 'oldest'));
  return (
    <div className="space-y-2.5">
      <section className="flex items-center gap-1 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white"><ArrowLeftRight strokeWidth={1.5} className="h-3.5 w-3.5" /></span>
        <p className="min-w-0 break-words text-xs font-light">
          Hoje em {location || 'sem etapa'} · {assigneeName || 'Sem responsável'}
        </p>
      </section>
      <section className={SECTION}>
        <h3 className={TITLE}>Trocar responsável</h3>
        {!canTransfer && <p className={NOTE}>Você não tem permissão para transferir este lead.</p>}
        {assigneePicker}
      </section>
      {pipelineDistribution}
      <section className="rounded-[8px] bg-[var(--app-surface-soft)] p-3">
        <h3 className={`mb-1.5 ${TITLE}`}>Histórico de responsáveis</h3>
        {ownership.length === 0 ? (
          <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Nenhuma mudança de responsável registrada{historyPartial ? ' no histórico carregado' : ''}.</p>
        ) : (
          <ul className="space-y-1.5">
            {ownership.map((event) => {
              const actorName = event.actor?.name?.trim();
              const showAuthor = actorName && event.actor?.id !== event.metadata?.to_user_id && !event.label.includes(`por ${actorName}`);
              return (
                <li key={event.id} className="rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-1.5">
                  <p className="break-words text-xs font-light">{event.label}</p>
                  {event.content && event.content !== event.label && (
                    <p className="break-words text-[11px] font-light text-[var(--app-text-secondary)]">{event.content}</p>
                  )}
                  <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">
                    {formatDateSafely(event.timestamp, "dd/MM/yyyy 'às' HH:mm", ptBR, '')}
                    {event.isAutomation ? ' · Automação' : showAuthor ? ` · por ${formatPersonDisplayName(actorName)}` : ''}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export function TransferFunnelSection({ children }: { children: ReactNode }) {
  return (
    <section className={SECTION}>
      <h3 className={TITLE}>Mudar de funil</h3>
      <p className={NOTE}>Escolha outro funil e o responsável, ou uma fila para distribuir no funil atual.</p>
      {children}
    </section>
  );
}
