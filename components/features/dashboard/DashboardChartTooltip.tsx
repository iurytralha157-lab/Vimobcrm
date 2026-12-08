import { DASHBOARD_TOOLTIP_SURFACE } from "@/config/dashboard-layout";
import { cn } from "@/lib/utils";

type ChartTooltipValue = string | number | null | undefined;

interface ChartTooltipPayloadEntry {
  color?: string;
  fill?: string;
  name?: string | number;
  value?: ChartTooltipValue;
  [key: string]: unknown;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayloadEntry[];
  label?: string;
  title?: string;
  valueFormatter?: (value: ChartTooltipValue, entry: ChartTooltipPayloadEntry) => string;
  nameFormatter?: (name: string, entry: ChartTooltipPayloadEntry) => string;
  className?: string;
  showTotal?: boolean;
}

export function DashboardTooltipDetails({ title, detail }: { title: string; detail: string }) {
  return (
    <>
      <p className="break-words">{title}</p>
      <p className="mt-1 tabular-nums">{detail}</p>
    </>
  );
}

export function DashboardChartTooltip({
  active,
  payload,
  label,
  title,
  valueFormatter,
  nameFormatter,
  className,
  showTotal = false
}: ChartTooltipProps) {
  if (!active || !payload || !payload.length) return null;

  const displayTitle = title || label;

  return (
    <div className={cn(DASHBOARD_TOOLTIP_SURFACE, className)}>
      {displayTitle && <p className="break-words">{displayTitle}</p>}
      <div className={cn("space-y-0.5", displayTitle && "mt-1")}>
        {payload.map((entry, index) => {
          const entryName = String(entry.name ?? '');

          return (
            <div key={index} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color || entry.fill }}
                />
                <span className="min-w-0 break-words">
                  {nameFormatter ? nameFormatter(entryName, entry) : entryName}
                </span>
              </div>
              <span className="shrink-0 tabular-nums">
                {valueFormatter ? valueFormatter(entry.value, entry) : entry.value}
              </span>
            </div>
          );
        })}

        {showTotal && payload.length > 1 && (
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <span>Total</span>
            <span className="tabular-nums">
              {payload.reduce((acc, entry) => acc + (Number(entry.value) || 0), 0)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
