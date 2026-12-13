import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { LeadDetailStage } from '@/components/features/leads/lead-detail/types';
import { getStageStepperStyle, stageTooltipClassName } from '@/components/features/leads/lead-detail/utils';
import { cn } from '@/lib/utils';

const ICON = { strokeWidth: 1.5 } as const;

type LeadDetailStageNavProps = {
  stages: LeadDetailStage[];
  activeStageId: string | null | undefined;
  leadName: string;
  /** Days in the current stage, when known. */
  daysInStage: number | null;
  mobile: boolean;
  disabled: boolean;
  revalidating?: boolean;
  portalClassName?: string;
  /** Stages that open their own dialog (e.g. lost reason) skip this confirmation. */
  needsConfirmation: (stage: LeadDetailStage) => boolean;
  onMove: (stageId: string) => void;
};

export function LeadDetailStageNav({
  stages, activeStageId, leadName, daysInStage, mobile, disabled, revalidating = false, portalClassName, needsConfirmation, onMove,
}: LeadDetailStageNavProps) {
  const [listOpen, setListOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<LeadDetailStage | null>(null);
  const railRef = useRef<HTMLElement>(null);
  const currentIndex = stages.findIndex((stage) => stage.id === activeStageId);
  const current = currentIndex >= 0 ? stages[currentIndex] : null;

  useEffect(() => {
    const rail = railRef.current;
    const activeStep = rail?.querySelector('[aria-current="step"]');
    if (!rail || !activeStep) return;

    const { left, right } = rail.getBoundingClientRect();
    const step = activeStep.getBoundingClientRect();
    if (step.left < left) rail.scrollLeft += step.left - left;
    else if (step.right > right) rail.scrollLeft += step.right - right;
  }, [currentIndex, mobile, stages.length]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('pt-BR');
    return stages
      .map((stage, index) => ({ stage, index }))
      .filter(({ stage }) => !needle || stage.name.toLocaleLowerCase('pt-BR').includes(needle));
  }, [query, stages]);

  // A stage list that changes underneath an open confirmation must not move to a stale target.
  const pendingTarget = pending && stages.some((stage) => stage.id === pending.id) ? pending : null;

  const request = (stage: LeadDetailStage | undefined) => {
    if (!stage || disabled || stage.id === activeStageId) return;
    setListOpen(false);
    if (needsConfirmation(stage)) setPending(stage);
    else onMove(stage.id);
  };

  const confirm = () => {
    const target = pendingTarget;
    setPending(null);
    if (target && !disabled) onMove(target.id);
  };

  const hasPrevious = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < stages.length - 1;
  const stepButton = (hasDestination: boolean) => cn(
    'flex size-[var(--lead-stage-step-size)] shrink-0 items-center justify-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] transition-colors hover:bg-[var(--app-surface-hover)]',
    (!hasDestination || (disabled && !revalidating)) && 'opacity-40 disabled:hover:bg-[var(--app-surface-soft)]',
  );
  const stepperStyle = { ...getStageStepperStyle(stages.length), '--lead-stage-step-size': mobile ? '2.5rem' : '2rem' };

  const list = (
    <Popover modal open={listOpen} onOpenChange={(open) => { setListOpen(open && !disabled); if (!open) setQuery(''); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={current ? `Etapa atual: ${current.name}. Escolher outra etapa` : 'Escolher etapa'}
          className={cn('flex h-[var(--lead-stage-step-size)] min-w-0 items-center gap-1 rounded-[6px] bg-[var(--app-surface-soft)] px-2 text-xs font-extralight! transition-colors hover:bg-[var(--app-surface-hover)] disabled:cursor-default', mobile ? 'flex-1' : 'max-w-[240px]')}
        >
          {current && (
            <span className="shrink-0 rounded-[4px] bg-primary/50 px-1 text-[10px] text-white">
              {currentIndex + 1}/{stages.length}
            </span>
          )}
          <span className="truncate text-[var(--app-text-primary)]">{current?.name || 'Sem etapa'}</span>
          {daysInStage !== null && <span className="shrink-0 text-[var(--app-text-tertiary)]">· {daysInStage}d</span>}
          <ChevronDown {...ICON} className="ml-auto h-3.5 w-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Escolher etapa"
        data-vaul-no-drag
        className={cn('flex max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-1.5rem)] flex-col p-0', portalClassName)}
      >
        <label className="m-2 flex h-9 shrink-0 items-center gap-1 rounded-[6px] bg-[var(--app-surface-soft)] px-2.5">
          <Search {...ICON} className="h-3.5 w-3.5 shrink-0 text-primary" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar etapa"
            aria-label="Buscar etapa"
            className={cn('min-w-0 flex-1 bg-transparent font-light outline-none placeholder:text-[var(--app-text-tertiary)]', mobile ? 'text-base' : 'text-xs')}
          />
        </label>
        <div role="listbox" aria-label="Etapas do funil" className="min-h-0 max-h-72 touch-pan-y overflow-y-auto overscroll-contain p-1 scrollbar-thin">
          {filtered.map(({ stage, index }) => {
            const active = stage.id === activeStageId;
            return (
              <button
                key={stage.id}
                type="button"
                role="option"
                aria-selected={active}
                disabled={disabled}
                onClick={() => request(stage)}
                className={cn('flex w-full items-center gap-1 rounded-[6px] px-2 text-left text-xs font-extralight! hover:bg-[var(--app-surface-soft)]', mobile ? 'min-h-10' : 'min-h-8', active && 'text-primary')}
              >
                <span className="w-5 shrink-0 text-[10px] text-[var(--app-text-tertiary)]">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">{stage.name}</span>
                {active && <Check {...ICON} className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
          {filtered.length === 0 && <p className="px-2 py-3 text-xs text-[var(--app-text-tertiary)]">Nenhuma etapa encontrada.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );

  const rail = (
    <TooltipProvider delayDuration={0}>
      <nav
        ref={railRef}
        aria-label="Etapas do funil"
        data-lead-stage-stepper
        data-vaul-no-drag={mobile || undefined}
        data-tour="lead-detail-stages"
        className="flex min-w-0 flex-1 items-center overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
      >
        {stages.map((stage, index) => {
          const active = stage.id === activeStageId;
          const past = currentIndex >= 0 && index < currentIndex;
          return (
            <Tooltip key={stage.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Mover para ${stage.name}`}
                  aria-current={active ? 'step' : undefined}
                  data-lead-stage-step
                  onClick={() => request(stage)}
                  className={cn(
                    'stage-tab-link font-extralight! tabular-nums focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--app-text-secondary)] disabled:cursor-default',
                    active && 'active',
                    past && 'past',
                  )}
                >
                  {index + 1}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6} className={stageTooltipClassName}>{index + 1}. {stage.name}</TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </TooltipProvider>
  );

  return (
    <div className="relative min-w-0" style={stepperStyle}>
      {mobile ? (
        // Phone: previous / picker / next only; the numbered squares stay on the computer.
        <div data-tour="lead-detail-stages" className="flex min-w-0 items-center gap-2">
          <button type="button" aria-label="Etapa anterior" disabled={disabled || !hasPrevious} onClick={() => request(stages[currentIndex - 1])} className={stepButton(hasPrevious)}><ChevronLeft {...ICON} className="size-3.5" /></button>
          {list}
          <button type="button" aria-label="Próxima etapa" disabled={disabled || !hasNext} onClick={() => request(stages[currentIndex + 1])} className={stepButton(hasNext)}><ChevronRight {...ICON} className="size-3.5" /></button>
        </div>
      ) : (
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" aria-label="Etapa anterior" disabled={disabled || !hasPrevious} onClick={() => request(stages[currentIndex - 1])} className={stepButton(hasPrevious)}><ChevronLeft {...ICON} className="size-3.5" /></button>
          {list}
          <button type="button" aria-label="Próxima etapa" disabled={disabled || !hasNext} onClick={() => request(stages[currentIndex + 1])} className={stepButton(hasNext)}><ChevronRight {...ICON} className="size-3.5" /></button>
          {rail}
        </div>
      )}
      {pendingTarget && (
        <StageMoveConfirm
          mobile={mobile}
          leadName={leadName}
          from={current?.name || 'Sem etapa'}
          to={pendingTarget.name}
          onCancel={() => setPending(null)}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}

function StageMoveConfirm({ mobile, leadName, from, to, onCancel, onConfirm }: {
  mobile: boolean; leadName: string; from: string; to: string; onCancel: () => void; onConfirm: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { confirmRef.current?.focus(); }, []);
  const button = cn('rounded-[6px] px-2.5 text-xs font-extralight!', mobile ? 'h-11 flex-1' : 'h-7');
  const body = (
    <div
      role="alertdialog"
      aria-modal={mobile || undefined}
      aria-label="Confirmar mudança de etapa"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel(); } }}
      className={cn('bg-[var(--app-surface-solid)] p-3 text-[var(--app-text-primary)]', mobile ? 'rounded-t-[12px] pb-[max(1rem,env(safe-area-inset-bottom))]' : 'vimob-popover-content w-72 max-w-[calc(100vw-1.5rem)] rounded-[8px]')}
    >
      <div className="flex items-start gap-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white">
          <ArrowRight strokeWidth={1.5} className="size-3.5" />
        </span>
        <p className="min-w-0 break-words text-xs font-extralight! leading-snug">
          Mover {leadName} de {from} para <span className="text-primary">{to}</span>?
        </p>
      </div>
      <div className="mt-2.5 flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} className={cn(button, 'bg-[var(--app-surface-soft)] hover:bg-[var(--app-surface-hover)]')}>Cancelar</button>
        <button ref={confirmRef} type="button" onClick={onConfirm} className={cn(button, 'bg-primary text-primary-foreground hover:bg-primary/90')}>Mover lead</button>
      </div>
    </div>
  );
  if (!mobile) return <div className="absolute left-0 top-full z-30 mt-2">{body}</div>;
  // Inside the mobile drawer: a sheet that rises from the bottom over a dimmed card.
  return (
    <div className="vimob-dialog-overlay fixed inset-0 z-[120] flex flex-col justify-end" onClick={onCancel}>
      <div onClick={(event) => event.stopPropagation()}>{body}</div>
    </div>
  );
}
