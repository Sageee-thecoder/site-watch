import { useId } from 'react';
import { cn } from '../../lib/cn';

function scale(value: number, min: number, max: number, size: number): number {
  if (max === min) return size / 2;
  return size - ((value - min) / (max - min)) * size;
}

export function Sparkline({
  values,
  className,
  height = 30,
  stroke = 'currentColor',
}: {
  values: Array<number | null>;
  className?: string;
  height?: number;
  stroke?: string;
}) {
  const id = useId().replace(/:/g, '');
  const numbers = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (numbers.length < 2) {
    return <div className={cn('h-[30px] w-full rounded bg-ink-100/50 dark:bg-ink-800/40', className)} />;
  }
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const step = 100 / Math.max(1, values.length - 1);
  const points = values
    .map((value, index) => (value === null ? null : { x: index * step, y: scale(value, min, max, height - 4) + 2 }))
    .filter((point): point is { x: number; y: number } => point !== null);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  const area = `${line} L${points[points.length - 1].x.toFixed(2)},${height} L${points[0].x.toFixed(2)},${height} Z`;
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className={cn('w-full', className)} style={{ height }} aria-hidden="true">
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.18" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#spark-${id})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export interface ChartPoint {
  label: string;
  value: number | null;
}

export function AreaChart({
  data,
  height = 200,
  unit = 'ms',
  className,
}: {
  data: ChartPoint[];
  height?: number;
  unit?: string;
  className?: string;
}) {
  const id = useId().replace(/:/g, '');
  const width = 640;
  const padding = { top: 12, right: 8, bottom: 22, left: 34 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const values = data.map((point) => point.value).filter((value): value is number => value !== null && Number.isFinite(value));

  if (values.length < 2) {
    return (
      <div className={cn('flex items-center justify-center rounded-lg border border-dashed border-ink-200 text-xs text-ink-400 dark:border-ink-800 dark:text-ink-500', className)} style={{ height }}>
        Not enough monitoring data yet
      </div>
    );
  }

  const max = Math.max(...values, 1);
  const roundedMax = Math.ceil(max / 100) * 100 || 100;
  const stepX = innerWidth / Math.max(1, data.length - 1);
  const points = data
    .map((point, index) =>
      point.value === null
        ? null
        : {
            x: padding.left + index * stepX,
            y: padding.top + innerHeight - (point.value / roundedMax) * innerHeight,
            ...point,
          },
    )
    .filter((point): point is { x: number; y: number; label: string; value: number } => point !== null);

  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const area = `${line} L${points[points.length - 1].x.toFixed(1)},${padding.top + innerHeight} L${points[0].x.toFixed(1)},${padding.top + innerHeight} Z`;
  const grid = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={cn('w-full', className)} role="img" aria-label="Response time trend">
      <defs>
        <linearGradient id={`area-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </linearGradient>
      </defs>
      {grid.map((fraction) => {
        const y = padding.top + innerHeight * fraction;
        const tick = Math.round(roundedMax * (1 - fraction));
        return (
          <g key={fraction}>
            <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 4" />
            <text x={padding.left - 8} y={y + 3} textAnchor="end" fontSize="9" fill="currentColor" opacity="0.4">
              {tick}
            </text>
          </g>
        );
      })}
      <path d={area} fill={`url(#area-${id})`} />
      <path d={line} fill="none" stroke="#10b981" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <circle key={index} cx={point.x} cy={point.y} r="8" fill="transparent">
          <title>{`${point.label}: ${Math.round(point.value)} ${unit}`}</title>
        </circle>
      ))}
      {points.length > 0 && <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="2.5" fill="#10b981" />}
      {[0, Math.floor(data.length / 2), data.length - 1].map((index, position) => {
        const point = data[index];
        if (!point) return null;
        return (
          <text
            key={index}
            x={padding.left + index * stepX}
            y={height - 6}
            textAnchor={position === 0 ? 'start' : position === 2 ? 'end' : 'middle'}
            fontSize="9"
            fill="currentColor"
            opacity="0.4"
          >
            {point.label}
          </text>
        );
      })}
      <text x={padding.left} y={padding.top - 2} fontSize="8" fill="currentColor" opacity="0.35">
        {unit}
      </text>
    </svg>
  );
}

export function UptimeBars({
  data,
  className,
  emptyHeight = 32,
}: {
  data: Array<{ label: string; value: number | null }>;
  className?: string;
  emptyHeight?: number;
}) {
  if (!data.length) {
    return <div className={cn('rounded bg-ink-100 dark:bg-ink-800', className)} style={{ height: emptyHeight }} />;
  }
  return (
    <div className={cn('flex items-stretch gap-[2px]', className)} style={{ height: emptyHeight }}>
      {data.map((item, index) => {
        const value = item.value;
        const color =
          value === null
            ? 'bg-ink-100 dark:bg-ink-800'
            : value >= 99.9
              ? 'bg-brand-500/80 dark:bg-brand-500/70'
              : value >= 99
                ? 'bg-amber-400/80'
                : 'bg-red-500/80';
        return <div key={`${item.label}-${index}`} title={`${item.label}: ${value === null ? 'no data' : `${value}% uptime`}`} className={cn('flex-1 rounded-[2px]', color)} />;
      })}
    </div>
  );
}
