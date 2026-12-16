import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, ArrowRight, Calendar, Clock, FileText, Info, MessageCircle, Paperclip, Phone, Plus, RotateCw, Tag } from 'lucide-react';
import type { UnifiedHistoryEvent } from '@/hooks/use-lead-history';
import { cn } from '@/lib/utils';
import { groupHistoryByDay, HISTORY_CATEGORIES, HISTORY_CATEGORY_LABELS, historyCategoryOf, type HistoryCategory } from './history-categories';
import { buildHistoryEntries } from './history-entries';
import { FeedbackAttachments, FeedbackMentionText } from './LeadFeedbackHistoryExtras';
import { feedbackHistoryAttachmentIds, feedbackHistoryAttachments, feedbackHistoryMentions, feedbackHistoryTextIsGenerated, isDocumentShownInFeedback } from '@/lib/lead-feedback-extras';

const ICON = { strokeWidth: 1.5, className: 'h-3.5 w-3.5' } as const;

function eventIcon(event: UnifiedHistoryEvent) {
  const category = historyCategoryOf(event);
  if (category === 'anotacoes') return <FileText {...ICON} />;
  if (category === 'ligacoes') return <Phone {...ICON} />;
  if (category === 'whatsapp') return <MessageCircle {...ICON} />;
  if (category === 'tarefas') return <Calendar {...ICON} />;
  const type = event.type;
  if (type === 'lead_created') return <Plus {...ICON} />;
  if (type.startsWith('stage_') || type === 'automation_stage_move') return <ArrowRight {...ICON} />;
  if (type.includes('assign') || type.includes('redistribut') || type === 'assignment') return <ArrowLeftRight {...ICON} />;
  if (type === 'first_response' || type.startsWith('sla_')) return <Clock {...ICON} />;
  if (type.startsWith('tag_') || type === 'automation_tag_added') return <Tag {...ICON} />;
  if (type.includes('attach') || type.includes('document')) return <Paperclip {...ICON} />;
  if (type === 'lead_reentry') return <RotateCw {...ICON} />;
  return <Info {...ICON} />;
}

const clock = (value: string) => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

const EMPTY: Record<HistoryCategory, { title: string; hint: string }> = {
  tudo: { title: 'Nada registrado ainda', hint: 'Movimentações, anotações e conversas deste lead aparecem aqui' },
  anotacoes: { title: 'Nenhuma anotação ainda', hint: 'Use o campo acima para registrar o feedback do atendimento' },
  tarefas: { title: 'Nenhuma tarefa ou compromisso', hint: 'Visitas, reuniões e tarefas da Agenda aparecem aqui' },
  whatsapp: { title: 'Nenhuma mensagem', hint: 'As mensagens trocadas no WhatsApp aparecem aqui' },
  ligacoes: { title: 'Nenhuma ligação registrada', hint: 'Registre uma ligação no campo acima, marcando "Ligação"' },
  sistema: { title: 'Nenhum evento do sistema', hint: 'Distribuições, mudanças de etapa e automações aparecem aqui' },
};

type LeadHistoryTimelineProps = {
  /** The lead of this history: the files of a feedback are opened against it. */
  leadId: string;
  events: UnifiedHistoryEvent[] | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  now: number;
  mobile: boolean;
  /** The WhatsApp tab shows the conversation itself. */
  whatsappConversation: ReactNode;
  onCall?: () => void;
  /**
   * Desktop: the block scrolls with the panel until the filter bar reaches the top of the panel;
   * from then on the bar stays put and only the list scrolls inside (the panel is the
   * closest `.lead-detail-v2-scroll` ancestor).
   */
  stickyInPanel?: boolean;
  /** Header of the WhatsApp tab: phone and "Abrir conversa" (the existing chat). */
  whatsappHeader?: { phone: string | null; onOpen?: () => void; action?: ReactNode };
};

export function LeadHistoryTimeline({ leadId, events, loading, error, onRetry, hasOlder, loadingOlder, onLoadOlder, now, mobile, whatsappConversation, onCall, stickyInPanel = false, whatsappHeader }: LeadHistoryTimelineProps) {
  const [category, setCategory] = useState<HistoryCategory>('tudo');
  const rootRef = useRef<HTMLDivElement>(null);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const root = rootRef.current;
    const panel = stickyInPanel ? root?.closest<HTMLElement>('.lead-detail-v2-scroll') : null;
    if (!root || !panel) return;
    const update = () => {
      setPanelHeight(panel.clientHeight);
      // Only once the bar has reached the top may the list scroll by itself; before that the
      // wheel keeps moving the whole panel.
      setStuck(root.getBoundingClientRect().top - panel.getBoundingClientRect().top <= 1);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(panel);
    panel.addEventListener('scroll', update, { passive: true });
    return () => { resize.disconnect(); panel.removeEventListener('scroll', update); };
  }, [stickyInPanel]);
  const sticky = stickyInPanel && panelHeight !== null;
  const listScroll = sticky ? cn('min-h-0', stuck ? 'overflow-y-auto' : 'overflow-hidden') : '';
  // A file sent with a feedback is shown inside that feedback, not again as a document on its own.
  const shownInFeedback = feedbackHistoryAttachmentIds(events ?? []);
  const all = shownInFeedback.size === 0 ? events ?? [] : (events ?? []).filter((event) => !isDocumentShownInFeedback(event, shownInFeedback));
  // What one person did at one moment is one row: the days are split first, then each day's
  // events become entries (see history-entries).
  const days = groupHistoryByDay(all, now, 'oldest').map((day) => ({ ...day, entries: buildHistoryEntries(day.events) }));
  const counts = Object.fromEntries(HISTORY_CATEGORIES.map((item) => [item, 0])) as Record<HistoryCategory, number>;
  for (const day of days) for (const entry of day.entries) { counts.tudo += 1; counts[entry.category] += 1; }
  const groups = days
    .map((day) => ({ ...day, entries: category === 'tudo' ? day.entries : day.entries.filter((entry) => entry.category === category) }))
    .filter((day) => day.entries.length > 0);
  const visible = groups.flatMap((day) => day.entries);

  let body: ReactNode;
  if (category === 'whatsapp') body = (
    <div className={cn('flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)]', sticky && 'min-h-0')}>
      {whatsappHeader && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--app-border)] px-3 py-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-[6px] bg-primary/50 text-white"><MessageCircle {...ICON} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-normal">Conversa no WhatsApp</p>
            {whatsappHeader.phone && <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">{whatsappHeader.phone}</p>}
          </div>
          {whatsappHeader.action ?? (whatsappHeader.onOpen && (
            <button type="button" onClick={whatsappHeader.onOpen} className="h-6 rounded-[6px] bg-primary px-2.5 text-[11px] font-light text-primary-foreground hover:bg-primary/90">Abrir conversa</button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">{whatsappConversation}</div>
    </div>
  );
  else if (loading && all.length === 0) body = <section className="rounded-[8px] bg-[var(--app-surface-soft)] p-8 text-center text-[13px] font-light text-[var(--app-text-tertiary)]">Carregando o histórico…</section>;
  else if (error && all.length === 0) body = (
    <section className="rounded-[8px] bg-[var(--app-surface-soft)] p-8 text-center text-[13px] font-light">
      Não foi possível carregar o histórico.
      <button type="button" onClick={onRetry} className="ml-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-1 text-xs font-[200]! hover:text-primary">Tentar de novo</button>
    </section>
  );
  else if (visible.length === 0) body = (
    <section className={cn('flex-1 rounded-[8px] bg-[var(--app-surface-soft)] px-4 py-8 text-center', listScroll)}>
      <p className="text-sm font-normal">{EMPTY[category].title}</p>
      <p className="mt-1 text-xs font-light text-[var(--app-text-tertiary)]">{EMPTY[category].hint}</p>
      {category === 'ligacoes' && onCall && (
        <button type="button" onClick={onCall} className="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[13px] font-light text-primary-foreground"><Phone {...ICON} />Ligar agora</button>
      )}
    </section>
  );
  else body = (
    <section className={cn('lead-detail-v2-scroll flex-1 rounded-[8px] bg-[var(--app-surface-soft)] px-3.5 pb-2 pt-1', listScroll)}>
      {groups.map((group) => (
        <div key={group.key}>
          <p className="pb-1 pt-3 text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">{group.label}</p>
          <ul>
            {group.entries.map((entry) => {
              const event = entry.events[0];
              const single = entry.lines.length === 1;
              const feedbackFiles = single ? feedbackHistoryAttachments(event.metadata) : [];
              const feedbackMentions = single ? feedbackHistoryMentions(event.metadata) : [];
              // A feedback sent with files and no words carries a text written by the CRM; the files say it better.
              const generatedText = feedbackFiles.length > 0 && feedbackHistoryTextIsGenerated(event.metadata);
              return (
                <li key={entry.id} className="flex gap-2.5 py-1.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white">{eventIcon(event)}</span>
                  <div className="min-w-0 flex-1">
                    {single ? (
                      <>
                        <p className="break-words text-xs font-normal">{entry.lines[0].label}</p>
                        {entry.lines[0].detail && !generatedText && (
                          <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] font-light text-[var(--app-text-secondary)]">
                            {feedbackMentions.length > 0 ? <FeedbackMentionText content={entry.lines[0].detail} mentions={feedbackMentions} /> : entry.lines[0].detail}
                          </p>
                        )}
                        <FeedbackAttachments leadId={leadId} attachments={feedbackFiles} />
                      </>
                    ) : (
                      <ul className="flex flex-col gap-0.5">
                        {entry.lines.map((line) => (
                          <li key={line.key} className="min-w-0">
                            <p className="break-words text-xs font-normal">{line.label}</p>
                            {line.detail && (
                              <p className="whitespace-pre-wrap break-words text-[11px] font-light text-[var(--app-text-secondary)]">{line.detail}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-0.5 text-[11px] font-light text-[var(--app-text-tertiary)]">
                      {clock(entry.timestamp)}
                      {event.isAutomation ? ' · Automação' : event.actor?.name ? ` · ${event.actor.name}` : ' · Sistema'}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );

  return (
    <div
      ref={rootRef}
      data-tour="lead-detail-history"
      className={cn('flex min-h-0 flex-col gap-2', sticky && 'sticky top-0 z-[1] bg-[var(--app-surface-solid)] pb-1')}
      style={sticky ? { height: panelHeight } : undefined}
    >
      <div role="tablist" aria-label="Filtrar histórico" className={cn('flex flex-wrap items-center gap-2', mobile && 'grid grid-cols-3')}>
        {!mobile && <span className="mr-1.5 text-[10px]! font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Histórico</span>}
        {HISTORY_CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={category === item}
            onClick={() => setCategory(item)}
            className={cn('inline-flex items-center justify-center rounded-[6px] px-2.5 transition-colors', mobile ? 'h-10' : 'h-6',
              category === item
                ? cn('bg-primary font-light text-primary-foreground', mobile ? 'text-xs' : 'text-[11px]')
                : 'bg-[var(--app-surface-soft)] text-xs font-[200]! text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]')}
          >
            {HISTORY_CATEGORY_LABELS[item]}{item !== 'whatsapp' && ` ${counts[item]}`}
          </button>
        ))}
      </div>
      {category !== 'whatsapp' && hasOlder && (
        <div className="py-2 text-center">
          <button type="button" aria-disabled={loadingOlder} onClick={() => { if (!loadingOlder) onLoadOlder(); }} className="h-8 rounded-[6px] bg-[var(--app-surface-solid)] px-3 text-xs font-[200]! hover:text-primary aria-disabled:opacity-60">
            {loadingOlder ? 'Carregando…' : 'Carregar mais antigos'}
          </button>
        </div>
      )}
      {body}
    </div>
  );
}
