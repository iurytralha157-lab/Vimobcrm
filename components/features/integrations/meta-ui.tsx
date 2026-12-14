import type { ComponentType, ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

/**
 * Small layout pieces shared by the Meta settings screens, following the
 * same look as the lead card and lead form: soft blocks without borders,
 * icon chips in the Vimob orange at 50% and thin, standardized type.
 */

type IconType = ComponentType<{ className?: string }>;

/** The pop-up's own close button as a 34px grey block, like the lead form. Goes on DialogContent. */
export const META_DIALOG_CLOSE_CLASS = "[&>button.absolute]:right-4 [&>button.absolute]:top-3 [&>button.absolute]:flex [&>button.absolute]:h-[34px] [&>button.absolute]:w-[34px] [&>button.absolute]:items-center [&>button.absolute]:justify-center [&>button.absolute]:rounded-[6px] [&>button.absolute]:bg-[var(--app-surface-soft)] [&>button.absolute]:p-0 [&>button.absolute]:text-[var(--app-text-secondary)] [&>button.absolute]:opacity-100 [&>button.absolute]:hover:bg-[var(--app-surface-hover)]";
/** Neutral chip (counters, "Novo"): grey instead of orange. */
export const META_CHIP_CLASS = "shrink-0 rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[10px] font-normal text-[var(--app-text-secondary)]";

export function MetaIconChip({ icon: Icon, size = "md" }: { icon: IconType; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white",
        size === "sm" && "h-6 w-6",
        size === "md" && "h-7 w-7",
        size === "lg" && "h-8 w-8",
      )}
    >
      <Icon className={size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5"} />
    </span>
  );
}

export function MetaSection({
  icon,
  title,
  description,
  aside,
  children,
  className,
}: {
  icon: IconType;
  title: string;
  description?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col gap-2.5 rounded-[8px] bg-[var(--app-surface-soft)] p-3.5", className)}>
      <div className="flex items-center gap-2.5">
        <MetaIconChip icon={icon} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-normal leading-5 text-[var(--app-text-primary)]">{title}</h3>
          {description && (
            <p className="text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">{description}</p>
          )}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function MetaSegmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled = false,
  className,
}: {
  value: T;
  options: { value: T; label: string; count?: number; icon?: IconType }[];
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex min-w-0 gap-0.5 rounded-[8px] bg-[var(--app-surface-hover)] p-[3px]", className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex h-[30px] min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 text-[12px] font-light text-[var(--app-text-secondary)] transition-colors",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60",
              active && "bg-[var(--app-surface-solid)] font-normal text-[var(--app-text-primary)]",
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            <span className="truncate">{option.label}</span>
            {typeof option.count === "number" && (
              <span className="text-[11px] font-light tabular-nums text-[var(--app-text-tertiary)]">{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function MetaStatTile({
  icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: IconType;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "good" | "warn";
}) {
  // Same card as the other settings pages: 10px label in caps, 15px number, 10px help. No icon chip.
  void icon;
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[8px] bg-[var(--app-surface-soft)] px-3 py-2.5">
      <p className="truncate text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">{label}</p>
      <p className="flex min-w-0 items-center gap-1.5 truncate text-[15px] font-normal leading-5 tabular-nums text-[var(--app-text-primary)]">
        {tone !== "default" && (
          <span
            aria-hidden="true"
            className={cn("h-2 w-2 shrink-0 rounded-full", tone === "good" ? "bg-emerald-500" : "bg-amber-500")}
          />
        )}
        {value}
      </p>
      {hint && <p className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{hint}</p>}
    </div>
  );
}

export function MetaStatusDot({ active, label }: { active: boolean; label?: string }) {
  return (
    <span className="flex items-center gap-2 text-[12px] font-light text-[var(--app-text-primary)]">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", active ? "bg-emerald-500" : "bg-[var(--app-text-tertiary)] opacity-50")} />
      {label ?? (active ? "Ativo" : "Inativo")}
    </span>
  );
}

export function metaInitials(value?: string | null) {
  const parts = String(value ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return `${parts[0]?.[0] ?? ""}${parts.length > 1 ? parts.at(-1)?.[0] ?? "" : ""}`.toUpperCase();
}

export function MetaPersonAvatar({
  name,
  src,
  className,
}: {
  name?: string | null;
  src?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={cn("h-6 w-6", className)} title={name || undefined}>
      <AvatarImage src={src || undefined} alt={name || ""} className="object-cover" />
      <AvatarFallback className="bg-primary/50 text-[10px] font-normal text-white">{metaInitials(name)}</AvatarFallback>
    </Avatar>
  );
}

export function MetaAvatarStack({
  people,
  max = 3,
}: {
  people: { id: string; name?: string | null; avatar_url?: string | null }[];
  max?: number;
}) {
  if (people.length === 0) return null;
  const visible = people.slice(0, max);
  const hidden = people.length - visible.length;
  return (
    <span className="flex shrink-0 items-center">
      {visible.map((person, index) => (
        <MetaPersonAvatar
          key={person.id}
          name={person.name}
          src={person.avatar_url}
          className={cn("ring-2 ring-[var(--app-surface-solid)]", index > 0 && "-ml-1.5")}
        />
      ))}
      {hidden > 0 && (
        <span className="-ml-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--app-surface-hover)] px-1 text-[10px] text-[var(--app-text-secondary)] ring-2 ring-[var(--app-surface-solid)]">
          +{hidden}
        </span>
      )}
    </span>
  );
}
