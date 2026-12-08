"use client";

import { useEffect, useMemo, useState } from "react";

import { useEnhancedDashboardStats } from "@/hooks/use-dashboard-stats";
import type { MemberAvailability } from "@/hooks/use-member-availability";
import { useOrganizationPresenceList } from "@/hooks/presence";
import { useTeamDistributionStats } from "@/hooks/use-teams";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import type { Team, TeamDistributionStats } from "@/lib/api/teams";
import { isAvailableAtClock } from "@/lib/teams/availability-clock";

const REFERENCE_TIME_ZONE = "America/Sao_Paulo";
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};
const REFERENCE_CLOCK_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: REFERENCE_TIME_ZONE,
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const COVERAGE_DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", {
  timeZone: REFERENCE_TIME_ZONE,
  dateStyle: "short",
  timeStyle: "short",
});

type TeamOperationalOverviewProps = {
  team: Team;
  availability: MemberAvailability[];
  activeUserIds?: ReadonlySet<string>;
};

function getReferenceClock(date: Date) {
  const parts = REFERENCE_CLOCK_FORMATTER.formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value || "";
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(
    parts.find((part) => part.type === "minute")?.value || 0,
  );

  return {
    dayOfWeek: WEEKDAY_INDEX[weekday] ?? date.getDay(),
    seconds: hour * 3600 + minute * 60 + Number(parts.find((part) => part.type === "second")?.value || 0),
    label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

function isMemberAvailableNow(
  availability: MemberAvailability[],
  clock: ReturnType<typeof getReferenceClock>,
) {
  return isAvailableAtClock(availability, clock.dayOfWeek, clock.seconds);
}

function distributionMetricTitle(stats: TeamDistributionStats) {
  const eventLabel = stats.totalEvents === 1 ? "evento" : "eventos";
  const leadLabel = stats.uniqueLeads === 1 ? "lead único" : "leads únicos";
  const redistributionLabel =
    stats.redistributionEvents === 1 ? "redistribuição" : "redistribuições";
  const details = `${stats.totalEvents} ${eventLabel}, ${stats.uniqueLeads} ${leadLabel} e ${stats.redistributionEvents} ${redistributionLabel}.`;

  if (stats.coverage === "complete") {
    return `Histórico completo desta equipe. ${details}`;
  }

  const completeSince = new Date(stats.completeSince);
  const coverageBoundary = Number.isNaN(completeSince.getTime())
    ? "o marco de captura"
    : COVERAGE_DATE_FORMATTER.format(completeSince);
  return `Valor mínimo comprovado. ${details} A captura é completa desde ${coverageBoundary}; eventos anteriores podem não estar incluídos.`;
}

function MetricCard({
  label,
  value,
  title,
}: {
  label: string;
  value: number | string;
  title?: string;
}) {
  return (
    <div
      className="min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] px-3.5 py-3"
      title={title}
      aria-label={`${label}: ${value}${title ? `. ${title}` : ""}`}
    >
      <p className="truncate text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">
        {label}
      </p>
      <p className="mt-1 truncate text-[15px] font-normal leading-5 tabular-nums text-[var(--app-text-primary)]">
        {value}
      </p>
    </div>
  );
}

export function TeamOperationalOverview({
  team,
  availability,
  activeUserIds,
}: TeamOperationalOverviewProps) {
  const [now, setNow] = useState<Date | null>(null);
  const members = useMemo(
    () =>
      (team.members || []).filter(
        (member) => !activeUserIds || activeUserIds.has(member.user_id),
      ),
    [activeUserIds, team.members],
  );
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const canViewDashboard =
    !permissionsLoading && hasPermission("dashboard_view");
  const presenceQuery = useOrganizationPresenceList({
    enabled: members.length > 0,
  });
  const dashboardQuery = useEnhancedDashboardStats(
    { teamId: team.id },
    { enabled: canViewDashboard },
  );
  const distributionStatsQuery = useTeamDistributionStats(team.id);

  useEffect(() => {
    // Keep the server and first client render deterministic, then start the live clock.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(new Date());
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const clock = now ? getReferenceClock(now) : null;
  const memberUserIds = useMemo(
    () => new Set(members.map((member) => member.user_id)),
    [members],
  );
  const availabilityByMemberId = useMemo(() => {
    const grouped = new Map<string, MemberAvailability[]>();
    for (const entry of availability) {
      const current = grouped.get(entry.team_member_id) || [];
      current.push(entry);
      grouped.set(entry.team_member_id, current);
    }
    return grouped;
  }, [availability]);
  const presenceByUserId = useMemo(
    () =>
      new Map(
        (presenceQuery.data?.users || [])
          .filter((user) => memberUserIds.has(user.user_id))
          .map((user) => [user.user_id, user]),
      ),
    [memberUserIds, presenceQuery.data?.users],
  );
  const availableNow = clock
    ? members.filter((member) =>
        isMemberAvailableNow(
          availabilityByMemberId.get(member.id) || [],
          clock,
        ),
      ).length
    : null;
  const onlineNow = Array.from(presenceByUserId.values()).filter(
    (user) => user.presence_status === "online",
  ).length;
  const presenceValue =
    members.length === 0
      ? 0
      : presenceQuery.canViewPresence
        ? presenceQuery.isPending
          ? "…"
          : presenceQuery.isError
            ? "—"
            : onlineNow
        : "—";
  const teamLeadsValue = canViewDashboard
    ? dashboardQuery.isPending
      ? "…"
      : dashboardQuery.isError
        ? "—"
        : dashboardQuery.data?.totalLeads || 0
    : "—";
  const distributionStats = distributionStatsQuery.data;
  const distributionValue = distributionStatsQuery.isPending
    ? "…"
    : distributionStatsQuery.isError || !distributionStats
      ? "—"
      : `${distributionStats.totalEvents}${distributionStats.coverage === "partial" ? "+" : ""}`;
  const distributionTitle = distributionStatsQuery.isError
    ? "Não foi possível carregar as distribuições desta equipe."
    : distributionStats
      ? distributionMetricTitle(distributionStats)
      : "Carregando distribuições e redistribuições.";

  return (
    <section
      className="app-scrollbar grid shrink-0 auto-cols-[minmax(128px,1fr)] grid-flow-col gap-2 overflow-x-auto lg:grid-flow-row lg:grid-cols-5 lg:overflow-visible"
      aria-label="Indicadores da equipe"
    >
      <MetricCard label="Membros" value={members.length} />
      <MetricCard label="Online agora" value={presenceValue} />
      <MetricCard label="Em horário"
        value={availableNow ?? "…"}
      />
      <MetricCard label="Leads (30 dias)"
        value={teamLeadsValue}
      />
      <MetricCard label="Distribuições"
        value={distributionValue}
        title={distributionTitle}
      />
    </section>
  );
}
