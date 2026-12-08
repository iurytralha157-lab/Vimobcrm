import type { ElementType } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";

export function AdminWarning({ message }: { message: string | null | undefined }) {
  if (!message) return null;

  return (
    <div className="flex items-start gap-3 rounded-[8px] bg-destructive/10 p-4 text-sm text-destructive">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-medium">Dados indisponíveis no momento</p>
        <p className="mt-1 text-muted-foreground">{message}</p>
      </div>
    </div>
  );
}

export function KpiCard({
  title,
  value,
  icon: Icon,
  helper,
}: {
  title: string;
  value: string | number;
  icon: ElementType;
  helper?: string;
}) {
  void Icon;
  return (
    <div className="rounded-[8px] border-0 bg-[var(--app-surface-soft)] p-3.5 shadow-none">
      <p className="text-[10px] font-light uppercase tracking-[.06em] text-[var(--app-text-secondary)]">{title}</p>
      <p className="mt-1 truncate text-[15px] font-normal text-[var(--app-text-primary)]">{value}</p>
      {helper ? <p className="mt-0.5 text-[11px] font-light leading-snug text-[var(--app-text-tertiary)]">{helper}</p> : null}
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="app-card flex min-h-[260px] flex-col items-center justify-center p-8 text-center">
      <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-[8px] bg-primary/50 text-primary-foreground">
        <ShieldCheck className="h-5 w-5" strokeWidth={1.6} />
      </span>
      <h3 className="text-[14px] font-normal">{title}</h3>
      <p className="mt-2 max-w-md text-[12px] font-light leading-5 text-[var(--app-text-secondary)]">{description}</p>
    </div>
  );
}
