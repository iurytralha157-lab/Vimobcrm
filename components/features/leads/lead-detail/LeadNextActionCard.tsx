import { ListTodo, Mail, MessageCircle, Phone } from 'lucide-react';
import type { LeadCadenceState, LeadCadenceTaskState } from '@/lib/validation/lead-cadence-state';
import { cn } from '@/lib/utils';

const TASK_ICONS = { call: Phone, message: MessageCircle, email: Mail, note: ListTodo } as const;
const TASK_LABELS = { call: 'Ligação', message: 'Mensagem', email: 'E-mail', note: 'Tarefa' } as const;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const isDone = (task: LeadCadenceTaskState) => task.is_done || task.status === 'completed';
const formatDue = (value: string | null | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(time)) return null;
  const date = new Date(time);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}, ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

/** The task the card asks the user to do now: the server's next task, else the first pending one. */
export function pickNextCadenceTask(state: LeadCadenceState | null | undefined) {
  if (!state) return null;
  const ordered = [...state.tasks].sort((a, b) => a.position - b.position);
  const next = ordered.find((task) => task.id === state.summary.next_task_id && task.status === 'pending')
    ?? ordered.find((task) => task.status === 'pending' && !isDone(task));
  return next ? { task: next, ordered, index: ordered.indexOf(next) } : null;
}

type LeadNextActionCardProps = {
  state: LeadCadenceState | null | undefined;
  isLoading: boolean;
  error: Error | null | undefined;
  canOperate: boolean;
  isCompleting: boolean;
  mobile: boolean;
  now: number;
  onComplete: (task: LeadCadenceTaskState) => void;
  onOpenCadence: () => void;
  onRetry: () => void;
};

export function LeadNextActionCard({ state, isLoading, error, canOperate, isCompleting, mobile, now, onComplete, onOpenCadence, onRetry }: LeadNextActionCardProps) {
  const next = pickNextCadenceTask(state);
  const summary = state?.summary;
  const header = (
    <div className="mb-1.5 flex flex-wrap items-center gap-2">
      <span className="text-[10px]! font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Próxima ação</span>
      {state?.cadence_enabled && state.enrollment && (
        <span className="text-[10px] font-light text-[var(--app-text-tertiary)]">· Cadência {state.stage_name} · {summary?.completed ?? 0}/{summary?.total ?? 0}</span>
      )}
      {Boolean(summary?.overdue) && (
        <button type="button" onClick={onOpenCadence} className="ml-auto rounded-[6px] bg-red-500/10 px-2 py-0.5 text-[10px] font-light text-red-700 dark:text-red-300">
          {summary!.overdue} {summary!.overdue === 1 ? 'atrasada' : 'atrasadas'} ›
        </button>
      )}
    </div>
  );

  let body;
  if (isLoading && !state) body = <p className="text-xs font-light text-[var(--app-text-tertiary)]">Carregando a cadência…</p>;
  else if (error && !state) body = (
    <div className="flex items-center gap-2 text-xs font-light text-[var(--app-text-secondary)]">
      Não foi possível carregar a cadência.
      <button type="button" onClick={onRetry} className="rounded-[6px] bg-primary/50 px-2.5 py-1 text-xs font-light !text-white hover:bg-primary">Tentar de novo</button>
    </div>
  );
  else if (!state?.cadence_enabled || !state.enrollment) body = <p className="text-xs font-light text-[var(--app-text-tertiary)]">Esta etapa não exige cadência.</p>;
  else if (!next) body = (
    <div className="flex items-center gap-2 text-xs font-light text-[var(--app-text-secondary)]">
      Cadência concluída nesta etapa.
      <button type="button" onClick={onOpenCadence} className="rounded-[6px] bg-primary/50 px-2.5 py-1 text-xs font-light !text-white hover:bg-primary">Ver cadência</button>
    </div>
  );
  else {
    const { task, ordered, index } = next;
    const Icon = TASK_ICONS[task.type];
    const due = formatDue(task.due_at);
    const overdue = Boolean(task.due_at && Date.parse(task.due_at) < now);
    const following = ordered.slice(index + 1).find((item) => item.status === 'pending');
    const followingDue = following ? formatDue(following.due_at) : null;
    const button = cn('rounded-[6px] px-3 text-xs', mobile ? 'h-9 flex-1' : 'h-7');
    body = (
      <>
        <div className="flex flex-wrap items-center gap-2.5 rounded-[8px] bg-[var(--app-surface-solid)] px-2.5 py-1.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white"><Icon strokeWidth={1.5} className="h-3.5 w-3.5" /></span>
          <div className="min-w-[160px] flex-1">
            <p className="text-[13px] font-normal leading-[17px]">{task.title}</p>
            <p className={cn('text-[10px] font-light leading-[14px]', overdue ? 'text-red-700 dark:text-red-300' : 'text-[var(--app-text-tertiary)]')}>
              {TASK_LABELS[task.type]}{due && ` · ${overdue ? 'venceu' : 'até'} ${due}`}{task.is_required && ' · Obrigatória'}
            </p>
          </div>
          <div className={mobile ? 'flex w-full gap-2' : 'contents'}>
            <button type="button" onClick={onOpenCadence} className={cn(button, 'bg-primary/50 font-light !text-white hover:bg-primary')}>Ver cadência</button>
            {canOperate && state.deal_status === 'open' && (
              <button type="button" disabled={isCompleting} onClick={() => onComplete(task)} className={cn(button, 'bg-primary font-light text-primary-foreground hover:bg-primary/90 disabled:opacity-60')}>Concluir</button>
            )}
          </div>
        </div>
        <div className="mt-2 flex gap-1" aria-label={`Passo ${index + 1} de ${ordered.length}`}>
          {ordered.map((item, position) => (
            <span key={item.id} className={cn('h-1 flex-1 rounded-full', position === index ? 'bg-primary' : isDone(item) ? 'bg-primary/50' : 'bg-[var(--app-surface-hover)]')} />
          ))}
        </div>
        {following && (
          <p className="mt-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
            Depois: {following.title} ({TASK_LABELS[following.type].toLowerCase()}){followingDue && ` · até ${followingDue}`}
          </p>
        )}
      </>
    );
  }

  return (
    <section className="min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] p-2.5">
      {header}
      {body}
    </section>
  );
}
