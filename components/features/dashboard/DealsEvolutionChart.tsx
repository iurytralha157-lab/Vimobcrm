import { useCallback, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { DashboardChartTooltip } from './DashboardChartTooltip';
import { cn } from '@/lib/utils';
import { DashboardChartError } from './DashboardChartError';
import {
  dashboardEvolutionTickLayout,
  dashboardEvolutionTickLines,
  dashboardEvolutionTickWidth,
  EVOLUTION_TICK_EDGE_PADDING,
} from '@/components/features/dashboard/evolution-chart-model';

export interface DealsEvolutionPoint {
  date: string;
  ganhos: number;
  perdas: number;
  abertos: number;
}

interface DealsEvolutionChartProps {
  data: DealsEvolutionPoint[];
  isLoading?: boolean;
  isError: boolean;
  onRetry: () => void;
}

const SKELETON_BAR_HEIGHTS = [96, 128, 72, 112, 88, 136, 104];
const INITIAL_CHART_DIMENSION = { width: 600, height: 250 };
const chartTickStyle = {
  fill: 'var(--app-text-secondary)',
  fontSize: 11,
  fontWeight: 400,
};

function ChartSkeleton() {
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-end h-[200px] px-2">
        {SKELETON_BAR_HEIGHTS.map((height, i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <Skeleton
              className="w-8 rounded-t-sm"
              style={{ height: `${height}px` }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

type DealsTooltipPayloadEntry = {
  color?: string;
  fill?: string;
  name?: string | number;
  value?: string | number | null;
  [key: string]: unknown;
};

interface DealsTooltipProps {
  active?: boolean;
  payload?: DealsTooltipPayloadEntry[];
  label?: string;
}

function CustomTooltip(props: DealsTooltipProps) {
  return (
    <DashboardChartTooltip
      {...props}
      nameFormatter={(name) => {
        if (name === 'ganhos') return 'Ganhos';
        if (name === 'perdas') return 'Perdidos';
        return 'Em aberto';
      }}
    />
  );
}

/** Pick a nice Y-axis tick count based on available height and max value */
function getYTickCount(chartHeight: number, maxValue: number) {
  // Each tick label needs ~25px vertical space
  const maxTicks = Math.max(3, Math.floor(chartHeight / 25));
  // But don't exceed the data range granularity
  const dataTicks = Math.min(maxTicks, maxValue + 1);
  return Math.min(dataTicks, 12);
}

function isHourlyEvolution(data: DealsEvolutionPoint[]) {
  return data.length > 0 && data.every((point) => /^\d{2}:00$/.test(point.date));
}

function EvolutionAxisTick({ x = 0, y = 0, payload, chartWidth, hourly }: {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
  chartWidth: number;
  hourly: boolean;
}) {
  const label = String(payload?.value ?? '');
  const lines = dashboardEvolutionTickLines(label, hourly);
  const edgeInset = Math.min(chartWidth / 2, dashboardEvolutionTickWidth(label, hourly) / 2 + EVOLUTION_TICK_EDGE_PADDING);
  const labelX = Math.min(chartWidth - edgeInset, Math.max(edgeInset, x));
  return <text data-evolution-tick="true" x={labelX} y={y} textAnchor="middle" dominantBaseline="hanging" style={chartTickStyle} aria-label={label}>
    {lines.map((line, index) => <tspan key={index} x={labelX} dy={index === 0 ? 0 : 13}>{line}</tspan>)}
  </text>;
}

const EVOLUTION_FILLS = {
  abertos: 'color-mix(in srgb, color-mix(in srgb, var(--primary) 70%, var(--primary-foreground)) 65%, transparent)',
  perdas: 'color-mix(in srgb, var(--app-text-secondary) 75%, transparent)',
  ganhos: 'var(--primary)',
};

const EVOLUTION_LEGEND = [
  { key: 'abertos', label: 'Em aberto' },
  { key: 'perdas', label: 'Perdidos' },
  { key: 'ganhos', label: 'Ganhos' },
] as const;

export function DealsEvolutionLegend({ className }: { className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-normal text-[var(--app-text-secondary)]', className)}>
      {EVOLUTION_LEGEND.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: EVOLUTION_FILLS[item.key] }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Distinct leads grouped by their first matching CRM entry and current state. */
export function DealsEvolutionChart(props: DealsEvolutionChartProps) {
  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col rounded-[12px] bg-[var(--app-surface-solid)] p-4">
      <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-[14px] font-normal leading-5 text-[var(--app-text-primary)]">Evolução de negócios</h3>
        <DealsEvolutionLegend />
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <DealsEvolutionBars {...props} />
      </div>
    </section>
  );
}

function DealsEvolutionBars({ data, isLoading, isError, onRetry }: DealsEvolutionChartProps) {
  const isMobile = useIsMobile();
  const [chartSize, setChartSize] = useState({ width: 600, height: 250 });

  const handleResize = useCallback((width: number, height: number) => {
    setChartSize({ width, height });
  }, []);

  if (isLoading) return <ChartSkeleton />;

  if (isError) {
    return <DashboardChartError message="Não foi possível carregar a evolução de negócios." onRetry={onRetry} />;
  }

  if (!data || data.length === 0) {
    return (
      <p className="flex min-h-[160px] flex-1 items-center justify-center text-center text-[12px] font-light text-[var(--app-text-secondary)]">
        Nenhum dado disponível para o período
      </p>
    );
  }

  const maxValue = Math.max(...data.map((d) => d.ganhos + d.perdas + d.abertos), 1);
  // The automatic domain can round its last tick above the highest value.
  const yAxisWidth = Math.max(isMobile ? 30 : 36, dashboardEvolutionTickWidth((maxValue * 2).toLocaleString('pt-BR')) + 8);
  const hourlyEvolution = isHourlyEvolution(data);
  const tickLayout = dashboardEvolutionTickLayout(data.map((point) => point.date), chartSize.width, isMobile, hourlyEvolution, yAxisWidth);
  const yTickCount = getYTickCount(chartSize.height, maxValue);
  const barGap = data.length > 40 ? 1 : data.length > 20 ? 2 : 4;

  return (
    <div className="relative min-h-[160px] w-full flex-1" role="img" aria-label={`Evolução de negócios em ${data.length} intervalos: leads distintos com entrada no período, por estado atual em aberto, perdido ou ganho.`}>
      <ResponsiveContainer
        width="100%"
        height="100%"
        minWidth={1}
        minHeight={1}
        initialDimension={INITIAL_CHART_DIMENSION}
        onResize={handleResize}
      >
        <BarChart data={data} barCategoryGap={barGap} margin={{ top: 8, right: isMobile ? 4 : 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--app-border)" opacity={0.5} vertical={false} />
          <XAxis
            dataKey="date"
            axisLine={false}
            tickLine={false}
            tick={<EvolutionAxisTick chartWidth={chartSize.width} hourly={hourlyEvolution} />}
            tickMargin={6}
            interval={tickLayout.interval}
            height={tickLayout.height}
            minTickGap={5}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={chartTickStyle}
            tickMargin={4}
            width={yAxisWidth}
            tickFormatter={(value: number) => value.toLocaleString('pt-BR')}
            allowDecimals={false}
            tickCount={yTickCount}
            domain={[0, 'auto']}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--app-surface-hover)' }} />
          <Bar dataKey="ganhos" name="ganhos" stackId="cards" fill={EVOLUTION_FILLS.ganhos} isAnimationActive={false} />
          <Bar dataKey="perdas" name="perdas" stackId="cards" fill={EVOLUTION_FILLS.perdas} isAnimationActive={false} />
          <Bar dataKey="abertos" name="abertos" stackId="cards" fill={EVOLUTION_FILLS.abertos} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
