import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Crown } from "lucide-react";
import { getInitials } from "@/lib/user-display";
import { isAvailabilityClock } from "@/lib/teams/availability-clock";
import {
  DAYS_SHORT,
  type DaySchedule,
} from "@/components/features/teams/availability-week";

type PreviewMember = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  isLeader: boolean;
  week: DaySchedule[];
};

interface TeamCreationPreviewProps {
  name: string;
  logoUrl?: string | null;
  members: PreviewMember[];
}

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

function dayLabel(day: DaySchedule) {
  if (!day.is_active) return "Sem atendimento";
  if (day.is_all_day) return "24h";
  if (!isAvailabilityClock(day.start_time) || !isAvailabilityClock(day.end_time)) return "Revisar horário";
  return `${day.start_time} – ${day.end_time}${day.start_time > day.end_time ? " (+1 dia)" : ""}`;
}

/** Monday to Sunday, joining neighbouring days that share the same hours: "Seg–Sex 08:00 – 18:00". */
function groupWeek(week: DaySchedule[]) {
  const groups: { first: number; last: number; label: string; active: boolean }[] = [];
  for (const dayOfWeek of WEEK_ORDER) {
    const day = week.find((entry) => entry.day_of_week === dayOfWeek);
    if (!day) continue;
    const label = dayLabel(day);
    const previous = groups[groups.length - 1];
    if (previous && previous.label === label) previous.last = dayOfWeek;
    else groups.push({ first: dayOfWeek, last: dayOfWeek, label, active: day.is_active });
  }
  return groups.map((group) => ({
    key: `${group.first}-${group.last}`,
    days: group.first === group.last ? DAYS_SHORT[group.first] : `${DAYS_SHORT[group.first]}–${DAYS_SHORT[group.last]}`,
    label: group.label,
    active: group.active,
  }));
}

/** Summary of the team being built: one line per person, with the week grouped by equal hours. */
export function TeamCreationPreview({ name, members }: TeamCreationPreviewProps) {
  if (members.length === 0) {
    return (
      <p className="m-0 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2.5 text-[12px] font-light text-[var(--app-text-tertiary)]">
        Nenhum membro ainda. Quem você adicionar aparece aqui com os dias e horários.
      </p>
    );
  }
  return (
    <ul aria-label={`Membros de ${name.trim() || "Nova equipe"}`} className="m-0 flex list-none flex-col gap-[6px] p-0 text-[12px] font-light">
      {members.map((member) => (
        <li key={member.id} className="flex min-h-[42px] min-w-0 flex-wrap items-center gap-x-[10px] gap-y-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-[11px] py-2">
          <Avatar className="h-7 w-7 shrink-0">
            <AvatarImage src={member.avatarUrl || undefined} />
            <AvatarFallback className="bg-primary/50 text-[10px] font-light text-white">
              {getInitials(member.name, { fallback: "?" })}
            </AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-[1_1_140px] items-center gap-1.5">
            <span className="min-w-0 truncate">{member.name}</span>
            {member.isLeader && (
              <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-[6px] bg-primary/50 px-1.5 text-[10px] font-normal text-white">
                <Crown className="h-3 w-3" aria-hidden="true" /> Líder
              </span>
            )}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {groupWeek(member.week).map((group) => (
              <span
                key={group.key}
                className={
                  group.active
                    ? "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[6px] bg-[var(--app-surface-soft)] px-1.5 text-[10px] tabular-nums text-[var(--app-text-primary)]"
                    : "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[6px] px-1 text-[10px] text-[var(--app-text-tertiary)]"
                }
              >
                <span className="font-normal">{group.days}</span> {group.label}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
