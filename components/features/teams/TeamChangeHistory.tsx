"use client";

import { useContext, useMemo } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { History } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useTeamHistory } from "@/hooks/use-teams";
import type { TeamHistoryEvent } from "@/lib/api/teams";
import { getTeamHistoryDetails } from "@/lib/teams/team-history-details";
import { getInitials } from "@/lib/user-display";
import { cn } from "@/lib/utils";

import { TeamSectionBareContext } from "./team-editor-ui";

/** One save by one person: everything changed together shows as a single entry. */
type DisplayHistoryEvent = {
  event: TeamHistoryEvent;
  events: TeamHistoryEvent[];
};

/** Events of the same save arrive within moments of each other. */
const SAME_SAVE_WINDOW_MS = 60_000;

function groupHistoryEvents(events: TeamHistoryEvent[]): DisplayHistoryEvent[] {
  const grouped: DisplayHistoryEvent[] = [];

  for (const event of events) {
    const previous = grouped.at(-1);
    const gap = previous
      ? Math.abs(new Date(previous.event.created_at).getTime() - new Date(event.created_at).getTime())
      : Number.POSITIVE_INFINITY;
    if (
      previous &&
      (previous.event.user?.id || "system") === (event.user?.id || "system") &&
      gap <= SAME_SAVE_WINDOW_MS
    ) {
      previous.events.push(event);
      continue;
    }

    grouped.push({ event, events: [event] });
  }

  return grouped;
}

/** What was done, without the author: the entry already names who did it. */
function eventDescription(event: TeamHistoryEvent) {
  const subject = event.subject_user?.name || "um membro";
  const changedKeys = new Set(Object.keys(event.diff || {}));

  if (event.entity_type === "team") {
    if (event.action === "create") return "Criou a equipe";
    if (event.action === "delete") return "Excluiu a equipe";
    if (changedKeys.has("is_active")) {
      return event.new_data?.is_active === false
        ? "Desativou a equipe"
        : "Ativou a equipe";
    }
    if (changedKeys.has("name")) return "Mudou o nome da equipe";
    if (changedKeys.has("logo_url")) return "Trocou a logo da equipe";
    return "Atualizou os dados da equipe";
  }

  if (event.entity_type === "team_member") {
    if (event.action === "create") return `Adicionou ${subject}`;
    if (event.action === "delete") return `Removeu ${subject}`;
    if (changedKeys.has("is_leader")) {
      return event.new_data?.is_leader === false
        ? `Tirou a liderança de ${subject}`
        : `Definiu ${subject} como líder`;
    }
    return `Atualizou o vínculo de ${subject}`;
  }

  if (event.entity_type === "team_member_availability") {
    return `Atualizou a escala de ${subject}`;
  }

  if (event.entity_type === "team_pipeline") {
    return event.action === "delete"
      ? "Removeu um pipeline da equipe"
      : "Vinculou um pipeline à equipe";
  }

  return "Atualizou a configuração da equipe";
}

/** The lines of one entry, without repeating the same sentence (a week is seven events). */
function entryLines(events: TeamHistoryEvent[]) {
  return [...new Set(events.map(eventDescription))];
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

export function TeamChangeHistory({ teamId }: { teamId: string }) {
  const bare = useContext(TeamSectionBareContext);
  const historyQuery = useTeamHistory(teamId);
  const displayHistory = useMemo(
    () => groupHistoryEvents([...new Map((historyQuery.data?.pages.flat() || []).map((event) => [event.id, event])).values()]),
    [historyQuery.data],
  );

  return (
    <section
      data-team-panel="history"
      className={cn(
        "flex w-full min-w-0 flex-col",
        !bare && "h-full min-h-[360px] flex-1 overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)] p-3.5 sm:p-4",
      )}
    >
      {!bare && (
        <div className="flex shrink-0 items-center gap-2.5 pb-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[6px] bg-primary/50 text-white">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <h2 className="min-w-0 truncate text-[13px] font-normal">
            Histórico de alterações
          </h2>
        </div>
      )}

      <div
        data-team-history-scroll
        className={cn(
          "scrollbar-thin focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/30",
          bare ? "max-h-[min(420px,50dvh)] overflow-y-auto" : "-mr-2 min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]",
        )}
        role="region"
        aria-label="Histórico rolável da equipe"
        tabIndex={0}
      >
        {historyQuery.isPending ? (
          <div className="flex flex-col gap-[6px]" aria-label="Carregando histórico">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-[52px] rounded-[6px]" />
            ))}
          </div>
        ) : historyQuery.isError && displayHistory.length === 0 ? (
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-3 text-[12px] text-[var(--app-text-tertiary)]">
            O histórico está indisponível no momento. A edição da equipe
            continua disponível.
          </div>
        ) : displayHistory.length === 0 ? (
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-3 text-[12px] text-[var(--app-text-tertiary)]">
            Ainda não há alterações registradas para esta equipe.
          </div>
        ) : (
          <>
            {historyQuery.isRefetchError && (
              <p
                className="mb-1.5 rounded-[6px] bg-amber-500/10 px-2 py-1.5 text-[10px] leading-[14px] text-amber-700 dark:text-amber-300"
                role="status"
              >
                Não foi possível atualizar agora. Exibindo o último histórico
                carregado.
              </p>
            )}
            <ol
              className="m-0 flex list-none flex-col gap-[6px] p-0"
              aria-label="Alterações recentes da equipe"
            >
              {displayHistory.map(({ event, events }) => {
                const time = eventTime(event.created_at);
                const author = event.user?.name || "Sistema";
                const lines = entryLines(events);
                const details = events.flatMap(getTeamHistoryDetails);
                return (
                  <li
                    key={event.id}
                    className="flex min-w-0 gap-[10px] rounded-[6px] bg-[var(--app-surface-solid)] px-[11px] py-2.5"
                  >
                    <Avatar className="h-7 w-7 shrink-0">
                      <AvatarFallback className="bg-primary/50 text-[10px] font-light text-white">
                        {getInitials(author, { fallback: "?" })}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <p className="m-0 min-w-0 flex-1 truncate text-[12px] font-normal text-[var(--app-text-primary)]">
                          {author}
                        </p>
                        <time
                          dateTime={event.created_at}
                          title={time.absolute}
                          className="shrink-0 text-[10px] tabular-nums text-[var(--app-text-tertiary)]"
                        >
                          {time.compact}
                        </time>
                      </div>
                      <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                        {lines.map((line) => (
                          <li key={line} className="flex min-w-0 items-start gap-1.5 text-[12px] font-light leading-[16px] text-[var(--app-text-secondary)]">
                            <span aria-hidden="true" className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-primary/50" />
                            <span className="min-w-0 break-words">{line}</span>
                          </li>
                        ))}
                      </ul>
                      {details.length > 0 && (
                        <details className="mt-1.5 text-[10px] text-[var(--app-text-tertiary)]">
                          <summary className="cursor-pointer select-none hover:text-[var(--app-text-primary)]">Ver o que mudou</summary>
                          <div className="mt-1 flex flex-col gap-0.5 rounded-[6px] bg-[var(--app-surface-soft)] px-2 py-1.5 leading-[14px] text-[var(--app-text-secondary)]">
                            {details.map((detail, index) => (
                              <p key={`${detail.label}:${index}`} className="m-0 break-words"><span className="font-normal">{detail.label}</span>: {detail.before ? `${detail.before} → ` : ""}{detail.after}</p>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {historyQuery.hasNextPage && (
              <Button type="button" variant="ghost" onClick={() => void historyQuery.fetchNextPage()} disabled={historyQuery.isFetchingNextPage} className="mt-2 h-7 w-full rounded-[6px] bg-[var(--app-surface-solid)] text-[11px] font-light">
                {historyQuery.isFetchingNextPage ? "Carregando..." : "Carregar alterações anteriores"}
              </Button>
            )}
            {historyQuery.isFetchNextPageError && <p role="status" className="mt-1 px-2 text-[10px] text-destructive">Não foi possível carregar mais alterações. Tente novamente.</p>}
          </>
        )}
      </div>
    </section>
  );
}
