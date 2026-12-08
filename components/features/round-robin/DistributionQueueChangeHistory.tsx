"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  ListFilter,
  PencilLine,
  Power,
  RefreshCw,
  UserMinus,
  UserPlus,
  UsersRound,
} from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRoundRobinHistory } from "@/hooks/use-round-robins";
import type { RoundRobinHistoryEvent } from "@/lib/api/round-robins";
import { distributionQueueHistoryChanges } from "@/lib/round-robin-history";

type HistoryFilter = "all" | "queue" | "rules" | "members";

const HISTORY_FILTERS: Array<{ value: HistoryFilter; label: string }> = [
  { value: "all", label: "Tudo" },
  { value: "queue", label: "Configuração da fila" },
  { value: "rules", label: "Critérios de entrada" },
  { value: "members", label: "Participantes" },
];

function isHistoryFilter(value: string): value is HistoryFilter {
  return HISTORY_FILTERS.some((filter) => filter.value === value);
}

function matchesHistoryFilter(
  event: RoundRobinHistoryEvent,
  filter: HistoryFilter,
) {
  if (filter === "all") return true;
  if (filter === "queue") return event.entity_type === "distribution_queue";
  if (filter === "rules") {
    return event.entity_type === "distribution_queue_rule";
  }
  return event.entity_type === "distribution_queue_member";
}

function memberSubject(event: RoundRobinHistoryEvent) {
  if (event.subject_user?.name) return event.subject_user.name;
  if (event.subject_user?.email) return event.subject_user.email;

  if (event.new_data?.user_id || event.old_data?.user_id) return "Corretor";
  const teamId = event.new_data?.team_id || event.old_data?.team_id;
  return teamId ? "Equipe" : "Participante";
}

function eventDescription(event: RoundRobinHistoryEvent, keys: Set<string>) {
  if (event.entity_type === "distribution_queue") {
    if (event.action === "create") return "Fila de distribuição criada";
    if (event.action === "delete" || (event.new_data?.deleted_at && !event.old_data?.deleted_at)) return "Fila de distribuição excluída";
    if (keys.has("is_active") && typeof event.new_data?.is_active === "boolean") {
      return event.new_data?.is_active === false
        ? "Fila de distribuição desativada"
        : "Fila de distribuição ativada";
    }
    if (keys.has("name")) return "Nome da fila alterado";
    if (keys.has("strategy")) return "Estratégia de distribuição alterada";
    if (keys.has("pipeline_id") || keys.has("target_pipeline_id")) {
      return "Pipeline de destino alterado";
    }
    if (keys.has("target_stage_id")) return "Etapa de destino alterada";
    if (keys.has("reentry_behavior")) {
      return "Política de reentrada atualizada";
    }
    if (keys.has("settings")) return "Configurações operacionais atualizadas";
    return "Dados da fila atualizados";
  }

  if (event.entity_type === "distribution_queue_rule") {
    if (event.action === "create") return "Critério de entrada adicionado";
    if (event.action === "delete") return "Critério de entrada removido";
    return "Critério de entrada atualizado";
  }

  const subject = memberSubject(event);
  if (event.action === "create") return `Inclusão na fila · ${subject}`;
  if (event.action === "delete") return `Remoção da fila · ${subject}`;
  return `Participação alterada · ${subject}`;
}

function eventIcon(event: RoundRobinHistoryEvent, keys: Set<string>) {
  if (event.entity_type === "distribution_queue_rule") return ListFilter;
  if (event.entity_type === "distribution_queue_member") {
    const isTeam = !event.subject_user && !event.new_data?.user_id && !event.old_data?.user_id && (event.new_data?.team_id || event.old_data?.team_id);
    if (isTeam) return UsersRound;
    if (event.action === "create") return UserPlus;
    if (event.action === "delete") return UserMinus;
    return PencilLine;
  }
  if (keys.has("is_active")) return Power;
  return PencilLine;
}

function eventTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { compact: "Horário indisponível", absolute: "Data indisponível" };
  }
  return {
    compact: format(date, "dd/MM · HH:mm", { locale: ptBR }),
    absolute: format(date, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR }),
  };
}

export function DistributionQueueChangeHistory({
  queueId,
}: {
  queueId: string;
}) {
  const historyQuery = useRoundRobinHistory(queueId);
  const events = useMemo(() => {
    const unique = new Map<string, RoundRobinHistoryEvent>();
    for (const page of historyQuery.data?.pages || []) for (const event of page) if (!unique.has(event.id)) unique.set(event.id, event);
    return Array.from(unique.values());
  }, [historyQuery.data]);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const visibleEvents = useMemo(
    () =>
      events.filter((event) =>
        matchesHistoryFilter(event, filter),
      ),
    [filter, events],
  );

  return (
    <section
      data-distribution-panel="history"
      className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)] p-3.5 sm:p-4"
    >
      <header className="mb-2 shrink-0">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 className="min-w-0 text-[13px] font-normal leading-4">Histórico de alterações</h2>
          <Select
            value={filter}
            onValueChange={(value) => {
              if (isHistoryFilter(value)) setFilter(value);
            }}
          >
            <SelectTrigger
              aria-label="Filtrar histórico de alterações"
              className="h-8 w-auto max-w-[46%] min-w-0 shrink-0 gap-1.5 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-2.5 text-[11px] font-light shadow-none [&>svg]:shrink-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" className="rounded-[8px] border-0 p-1">
              {HISTORY_FILTERS.map((option) => (
                <SelectItem key={option.value} value={option.value} className="rounded-[6px] text-[11px] font-light">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-[10px] leading-4 text-[var(--app-text-tertiary)]">
          {filter !== "all" && `${visibleEvents.length} de `}{events.length}{events.length === 1 ? " registro carregado" : " registros carregados"}
        </p>
      </header>

      {historyQuery.isError && events.length > 0 && (
        <div className="mb-2 rounded-[6px] bg-[var(--app-surface-solid)] p-2 text-[10px] text-[var(--app-text-secondary)]" role="status">
          {historyQuery.isFetchNextPageError ? "Não foi possível carregar mais eventos. O histórico já carregado foi mantido." : "Não foi possível atualizar agora. Exibindo o último histórico carregado."}
          <Button type="button" variant="ghost" disabled={historyQuery.isFetching} className="mt-1 h-7 text-[10px]" onClick={() => void (historyQuery.isFetchNextPageError ? historyQuery.fetchNextPage() : historyQuery.refetch())}>
            <RefreshCw className="mr-1 h-3 w-3" /> Tentar novamente
          </Button>
        </div>
      )}

      <div
        data-distribution-history-scroll
        className="scrollbar-thin -mr-2 max-h-[min(28rem,48dvh)] min-h-0 flex-1 overflow-y-auto pr-2 [scrollbar-gutter:stable] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/30"
        role="region"
        aria-label="Histórico rolável da distribuição"
        tabIndex={0}
      >
        {historyQuery.isPending ? (
          <div className="space-y-2 px-1" aria-label="Carregando histórico">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-12 rounded-[6px]" />
            ))}
          </div>
        ) : historyQuery.isError && events.length === 0 ? (
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-4 text-[11px] leading-4 text-[var(--app-text-tertiary)]">
            O histórico está indisponível no momento. A edição da fila continua
            disponível.
            <Button type="button" variant="ghost" disabled={historyQuery.isFetching} className="mt-2 h-8 text-[11px]" onClick={() => void historyQuery.refetch()}>Tentar novamente</Button>
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-4 text-[11px] leading-4 text-[var(--app-text-tertiary)]">
            Ainda não há alterações auditadas para esta distribuição.
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-4 text-[11px] leading-4 text-[var(--app-text-tertiary)]">
            Nenhuma alteração carregada corresponde ao filtro selecionado.
          </div>
        ) : (
          <>
            <ol
              className="space-y-1"
              aria-label="Alterações recentes da distribuição"
            >
              {visibleEvents.map((event) => {
                const changes = distributionQueueHistoryChanges(event);
                const keys = new Set(changes.map((change) => change.key));
                const Icon = eventIcon(event, keys);
                const time = eventTime(event.created_at);
                const actor = event.user?.name || event.user?.email;
                const isUpdate = event.action !== "create" && event.action !== "delete";
                const changeList = (
                  <dl className="mt-1 space-y-0.5 text-[11px] leading-4 text-[var(--app-text-secondary)]">
                    {changes.map((change) => (
                      <div key={change.key} className="flex flex-wrap items-baseline gap-x-2">
                        <dt className="font-medium">{change.label}</dt>
                        <dd className="min-w-0 break-words">
                          {isUpdate && <><span className="sr-only">De </span>{change.before}<span aria-hidden="true"> → </span><span className="sr-only"> para </span></>}
                          {event.action === "delete" ? change.before : change.after}
                        </dd>
                      </div>
                    ))}
                  </dl>
                );
                return (
                  <li
                    key={event.id}
                    className="flex min-w-0 gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-2"
                  >
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-[6px] bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)]">
                      <Icon className="size-3" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <p className="break-words text-[12px] leading-4 text-[var(--app-text-primary)]">{eventDescription(event, keys)}</p>
                        <time className="text-[10px] leading-4 whitespace-nowrap text-[var(--app-text-tertiary)]" dateTime={event.created_at} title={time.absolute}>{time.compact}</time>
                      </div>
                      <p className="break-words text-[10px] leading-4 text-[var(--app-text-tertiary)]">{actor ? `Por ${actor}` : "Autor não identificado"}</p>
                      {changes.length > 0 && (isUpdate && changes.length <= 2 ? changeList : (
                        <details className="mt-0.5 text-[11px] leading-4 text-[var(--app-text-secondary)]">
                          <summary className="w-fit cursor-pointer">Ver detalhes</summary>
                          {changeList}
                        </details>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
        {historyQuery.hasNextPage && (
          <Button type="button" variant="ghost" disabled={historyQuery.isFetching} className="mt-2 h-8 w-full text-[11px]" onClick={() => void historyQuery.fetchNextPage()}>
            {historyQuery.isFetchingNextPage ? "Carregando eventos…" : "Carregar mais eventos"}
          </Button>
        )}
      </div>
    </section>
  );
}
