import {
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type {
  DailyPoint,
} from "../../types/analytics";

import type {
  ExecutionJobStatus,
} from "../../types/execution-job";

import {
  statusColor,
} from "./chart-colors";

import {
  formatDuration,
} from "../../lib/execution-format";

import {
  OUTCOMES,
  type OutcomeKey,
} from "./chart-colors";

import {
  formatLongDay,
  formatDay,
  formatPercent,
  niceTicks,
} from "../../lib/analytics-format";

function useElementWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element) {
      return;
    }

    setWidth(element.getBoundingClientRect().width);

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setWidth(entry.contentRect.width);
      }
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, width];
}

/** Path of a column segment: 4px rounded data-end on top, square at the base. */
function columnPath(x: number, y: number, width: number, height: number, roundTop: boolean): string {
  const r = roundTop ? Math.min(4, width / 2, height) : 0;

  return [
    `M${x},${y + height}`,
    `V${y + r}`,
    r ? `Q${x},${y} ${x + r},${y}` : "",
    `H${x + width - r}`,
    r ? `Q${x + width},${y} ${x + width},${y + r}` : "",
    `V${y + height}`,
    "Z",
  ].join(" ");
}

export function OutcomeLegend({ totals }: { totals?: Partial<Record<OutcomeKey, number>> }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Legend">
      {OUTCOMES.map((outcome) => (
        <li key={outcome.key} className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: outcome.color }} aria-hidden />
          {outcome.label}
          {totals && <span className="font-semibold tabular-nums text-[var(--text-secondary)]">{totals[outcome.key] ?? 0}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Stacked daily columns of execution outcomes, with a per-day hover tooltip. */
export function DailyOutcomeChart({ daily, height = 220 }: { daily: DailyPoint[]; height?: number }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);

  const margin = { top: 12, right: 8, bottom: 26, left: 30 };
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;
  const max = Math.max(0, ...daily.map((point) => point.executions));
  const ticks = niceTicks(max);
  const top = ticks.at(-1) ?? 1;
  const slot = daily.length > 0 ? innerWidth / daily.length : 0;
  const barWidth = Math.max(4, Math.min(24, slot * 0.62));
  const labelEvery = daily.length <= 7 ? 1 : daily.length <= 14 ? 2 : 5;
  const y = (value: number) => margin.top + innerHeight - (value / top) * innerHeight;
  const hoveredPoint = hovered === null ? undefined : daily[hovered];

  return (
    <div ref={containerRef} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Executions per day by outcome" onMouseLeave={() => setHovered(null)}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--chart-axis)" : "var(--chart-grid)"} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={margin.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-[var(--text-quaternary)] text-[10.5px] tabular-nums">{tick}</text>
            </g>
          ))}

          {daily.map((point, index) => {
            const x = margin.left + index * slot + (slot - barWidth) / 2;
            const segments = OUTCOMES
              .map((outcome) => ({ ...outcome, value: point[outcome.key] }))
              .filter((segment) => segment.value > 0);
            let base = 0;
            const dimmed = hovered !== null && hovered !== index;
            const isLast = index === daily.length - 1;

            return (
              <g key={point.date} opacity={dimmed ? 0.4 : 1} style={{ transition: "opacity 120ms" }}>
                <g className="qn-grow-y" style={{ animationDelay: `${index * 12}ms` }}>
                {segments.map((segment, segmentIndex) => {
                  const yTop = y(base + segment.value);
                  const yBottom = y(base);
                  base += segment.value;
                  // 2px surface gap between stacked segments.
                  const gap = segmentIndex > 0 ? 2 : 0;
                  const segmentHeight = Math.max(1, yBottom - yTop - gap);

                  return (
                    <path
                      key={segment.key}
                      d={columnPath(x, yTop, barWidth, segmentHeight, segmentIndex === segments.length - 1)}
                      fill={segment.color}
                    />
                  );
                })}
                </g>

                {(index % labelEvery === (daily.length - 1) % labelEvery || isLast) && (
                  <text
                    x={x + barWidth / 2}
                    y={height - 8}
                    textAnchor="middle"
                    className={`text-[10.5px] ${isLast ? "fill-[var(--text-secondary)] font-semibold" : "fill-[var(--text-quaternary)]"}`}
                  >
                    {isLast ? "Today" : formatDay(point.date)}
                  </text>
                )}

                <rect
                  x={margin.left + index * slot}
                  y={margin.top}
                  width={slot}
                  height={innerHeight}
                  fill="transparent"
                  onMouseEnter={() => setHovered(index)}
                  onFocus={() => setHovered(index)}
                  tabIndex={-1}
                />
              </g>
            );
          })}
        </svg>
      )}

      {hoveredPoint && hovered !== null && (
        <div
          className="pointer-events-none absolute z-10 w-[188px] rounded-control border border-[var(--hairline-strong)] bg-[var(--surface-elevated)] px-3 py-2.5 text-[11.5px] shadow-pop"
          style={{
            // Beside the column, never over it: right of it, or left near the edge.
            left: (() => {
              const center = margin.left + hovered * slot + slot / 2;
              const right = center + barWidth / 2 + 10;
              return right + 188 <= width ? right : Math.max(0, center - barWidth / 2 - 10 - 188);
            })(),
            top: 4,
          }}
        >
          <div className="mb-1.5 font-semibold text-[var(--text-primary)]">{formatLongDay(hoveredPoint.date)}</div>
          {hoveredPoint.executions === 0 ? (
            <div className="text-[var(--text-quaternary)]">No executions</div>
          ) : (
            <>
              {OUTCOMES.map((outcome) => (
                <div key={outcome.key} className="flex items-center justify-between gap-3 py-0.5">
                  <span className="flex items-center gap-1.5 text-[var(--text-tertiary)]">
                    <span className="h-2 w-2 rounded-[2px]" style={{ background: outcome.color }} />
                    {outcome.label}
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">{hoveredPoint[outcome.key]}</span>
                </div>
              ))}
              <div className="mt-1.5 border-t border-[var(--hairline)] pt-1.5 text-[var(--text-tertiary)]">
                Tests <span className="font-semibold text-[var(--text-primary)]">{hoveredPoint.testsPassed}</span> passed · <span className="font-semibold text-[var(--text-primary)]">{hoveredPoint.testsFailed}</span> failed
                {hoveredPoint.avgDurationMs !== null && <div>Avg duration <span className="font-semibold text-[var(--text-primary)]">{formatDuration(hoveredPoint.avgDurationMs)}</span></div>}
              </div>
            </>
          )}
        </div>
      )}

      <table className="sr-only">
        <caption>Executions per day by outcome</caption>
        <thead><tr><th>Day</th>{OUTCOMES.map((outcome) => <th key={outcome.key}>{outcome.label}</th>)}<th>Tests passed</th><th>Tests failed</th></tr></thead>
        <tbody>
          {daily.map((point) => (
            <tr key={point.date}><td>{point.date}</td>{OUTCOMES.map((outcome) => <td key={outcome.key}>{point[outcome.key]}</td>)}<td>{point.testsPassed}</td><td>{point.testsFailed}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ring of execution outcomes with the pass rate in the middle. */
export function OutcomeDonut({ values, passRate, size = 148 }: { values: Record<OutcomeKey, number>; passRate: number | null; size?: number }) {
  const stroke = 11;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = OUTCOMES.reduce((sum, outcome) => sum + values[outcome.key], 0);
  const segments = OUTCOMES.filter((outcome) => values[outcome.key] > 0);
  // 2px surface gap between segments (only when there is more than one).
  const gap = segments.length > 1 ? 2 : 0;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Pass rate ${formatPercent(passRate)}`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--fill-secondary)" strokeWidth={stroke} />
        {total > 0 && segments.map((outcome) => {
          const length = (values[outcome.key] / total) * circumference;
          const dash = Math.max(0.5, length - gap);
          const element = (
            <circle
              key={outcome.key}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={outcome.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += length;
          return element;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[22px] font-semibold tracking-tight tabular-nums">{formatPercent(passRate)}</span>
        <span className="text-[11px] text-[var(--text-quaternary)]">of runs passed</span>
      </div>
    </div>
  );
}

/** Single-series trend line (no axes) for a stat tile. Nulls are skipped. */
export function Sparkline({ values, width = 112, height = 32, color = "var(--accent-strong)" }: { values: (number | null)[]; width?: number; height?: number; color?: string }) {
  const points = values
    .map((value, index) => (value === null ? null : { index, value }))
    .filter((point): point is { index: number; value: number } => point !== null);

  if (points.length < 2) {
    return <div style={{ width, height }} aria-hidden />;
  }

  const min = Math.min(...points.map((point) => point.value));
  const max = Math.max(...points.map((point) => point.value));
  const span = max - min || 1;
  const pad = 4;
  const x = (index: number) => pad + (index / Math.max(1, values.length - 1)) * (width - pad * 2);
  const y = (value: number) => pad + (1 - (value - min) / span) * (height - pad * 2);
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.index).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ");
  const first = points[0] as { index: number; value: number };
  const last = points.at(-1) as { index: number; value: number };
  const area = `${line} L${x(last.index).toFixed(1)},${height - pad} L${x(first.index).toFixed(1)},${height - pad} Z`;

  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <path d={area} fill={color} opacity={0.1} />
      <path className="qn-draw" pathLength={1} d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.index)} cy={y(last.value)} r={3.5} fill={color} stroke="var(--chart-surface)" strokeWidth={2} />
    </svg>
  );
}

/** Horizontal meter for a rate: the fill carries the severity. */
export function RateMeter({ rate, width = 72, color: fixedColor }: { rate: number | null; width?: number | string; color?: string }) {
  const color = fixedColor ?? (rate === null
    ? "var(--fill-secondary)"
    : rate >= 0.9
      ? "var(--status-passed)"
      : rate >= 0.7
        ? "var(--status-error)"
        : "var(--status-failed)");

  return (
    <span className="relative inline-block h-1.5 overflow-hidden rounded-full bg-[var(--fill-secondary)]" style={{ width }} aria-hidden>
      {rate !== null && <span className="qn-grow-x absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(4, rate * 100)}%`, background: color }} />}
    </span>
  );
}

/** One square per recent execution, oldest → newest. */
export function StatusStrip({ statuses, slots = 12 }: { statuses: ExecutionJobStatus[]; slots?: number }) {
  const padded: (ExecutionJobStatus | null)[] = [
    ...Array.from({ length: Math.max(0, slots - statuses.length) }, () => null),
    ...statuses.slice(-slots),
  ];

  return (
    <span className="inline-flex items-center gap-[3px]" aria-label={`Last ${statuses.length} executions: ${statuses.join(", ") || "none"}`}>
      {padded.map((status, index) => (
        <span
          key={index}
          title={status ?? undefined}
          className="h-3.5 w-[7px] rounded-[2px]"
          style={{ background: status ? statusColor(status) : "var(--fill-tertiary)" }}
        />
      ))}
    </span>
  );
}

export interface StackSeries {
  key: string;
  label: string;
  color: string;
}

/** Stacked daily columns for any set of series (e.g. tests passed / failed / skipped). */
export function DailyStackedChart({ points, series, ariaLabel, height = 230 }: { points: { date: string; values: Record<string, number>; note?: string }[]; series: StackSeries[]; ariaLabel: string; height?: number }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const [hovered, setHovered] = useState<number | null>(null);

  const margin = { top: 12, right: 8, bottom: 26, left: 36 };
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;
  const totals = points.map((point) => series.reduce((sum, item) => sum + (point.values[item.key] ?? 0), 0));
  const ticks = niceTicks(Math.max(0, ...totals));
  const top = ticks.at(-1) ?? 1;
  const slot = points.length > 0 ? innerWidth / points.length : 0;
  const barWidth = Math.max(4, Math.min(24, slot * 0.62));
  const labelEvery = points.length <= 7 ? 1 : points.length <= 14 ? 2 : 5;
  const y = (value: number) => margin.top + innerHeight - (value / top) * innerHeight;
  const hoveredPoint = hovered === null ? undefined : points[hovered];

  return (
    <div ref={containerRef} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHovered(null)}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--chart-axis)" : "var(--chart-grid)"} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={margin.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-[var(--text-quaternary)] text-[10.5px] tabular-nums">{tick}</text>
            </g>
          ))}

          {points.map((point, index) => {
            const x = margin.left + index * slot + (slot - barWidth) / 2;
            const segments = series.map((item) => ({ ...item, value: point.values[item.key] ?? 0 })).filter((segment) => segment.value > 0);
            const isLast = index === points.length - 1;
            let base = 0;

            return (
              <g key={point.date} opacity={hovered !== null && hovered !== index ? 0.4 : 1} style={{ transition: "opacity 120ms" }}>
                <g className="qn-grow-y" style={{ animationDelay: `${index * 12}ms` }}>
                {segments.map((segment, segmentIndex) => {
                  const yTop = y(base + segment.value);
                  const yBottom = y(base);
                  base += segment.value;
                  const gap = segmentIndex > 0 ? 2 : 0;
                  return <path key={segment.key} d={columnPath(x, yTop, barWidth, Math.max(1, yBottom - yTop - gap), segmentIndex === segments.length - 1)} fill={segment.color} />;
                })}
                </g>
                {(index % labelEvery === (points.length - 1) % labelEvery || isLast) && (
                  <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className={`text-[10.5px] ${isLast ? "fill-[var(--text-secondary)] font-semibold" : "fill-[var(--text-quaternary)]"}`}>
                    {isLast ? "Today" : formatDay(point.date)}
                  </text>
                )}
                <rect x={margin.left + index * slot} y={margin.top} width={slot} height={innerHeight} fill="transparent" onMouseEnter={() => setHovered(index)} />
              </g>
            );
          })}
        </svg>
      )}

      {hoveredPoint && hovered !== null && (
        <div
          className="pointer-events-none absolute z-10 w-[188px] rounded-control border border-[var(--hairline-strong)] bg-[var(--surface-elevated)] px-3 py-2.5 text-[11.5px] shadow-pop"
          style={{
            left: (() => {
              const center = margin.left + hovered * slot + slot / 2;
              const right = center + barWidth / 2 + 10;
              return right + 188 <= width ? right : Math.max(0, center - barWidth / 2 - 10 - 188);
            })(),
            top: 4,
          }}
        >
          <div className="mb-1.5 font-semibold text-[var(--text-primary)]">{formatLongDay(hoveredPoint.date)}</div>
          {series.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-3 py-0.5">
              <span className="flex items-center gap-1.5 text-[var(--text-tertiary)]"><span className="h-2 w-2 rounded-[2px]" style={{ background: item.color }} />{item.label}</span>
              <span className="font-semibold tabular-nums text-[var(--text-primary)]">{hoveredPoint.values[item.key] ?? 0}</span>
            </div>
          ))}
          {hoveredPoint.note && <div className="mt-1.5 border-t border-[var(--hairline)] pt-1.5 text-[var(--text-tertiary)]">{hoveredPoint.note}</div>}
        </div>
      )}

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead><tr><th>Day</th>{series.map((item) => <th key={item.key}>{item.label}</th>)}</tr></thead>
        <tbody>{points.map((point) => <tr key={point.date}><td>{point.date}</td>{series.map((item) => <td key={item.key}>{point.values[item.key] ?? 0}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
