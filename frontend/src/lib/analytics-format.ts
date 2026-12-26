export type DeltaDirection = "up" | "down" | "flat";

export interface Delta {
  text: string;
  direction: DeltaDirection;
}

/** `0.842` → `84%`; below 10 % keeps one decimal; `null` → `—`. */
export function formatPercent(
  rate: number | null | undefined,
): string {

  if (rate === null || rate === undefined) {
    return "—";
  }

  const percent = rate * 100;

  if (percent > 0 && percent < 10 && !Number.isInteger(Math.round(percent * 10) / 10)) {
    return `${(Math.round(percent * 10) / 10).toFixed(1)}%`;
  }

  return `${Math.round(percent)}%`;
}

/** Change between two rates in percentage points, or null without both. */
export function rateDelta(
  current: number | null,
  previous: number | null,
): Delta | null {

  if (current === null || previous === null) {
    return null;
  }

  const points = Math.round((current - previous) * 100);

  if (points === 0) {
    return { text: "±0 pts", direction: "flat" };
  }

  return {
    text: `${points > 0 ? "+" : "−"}${Math.abs(points)} pts`,
    direction: points > 0 ? "up" : "down",
  };
}

/** Relative change of a count or duration, or null without a previous base. */
export function relativeDelta(
  current: number | null,
  previous: number | null,
): Delta | null {

  if (current === null || previous === null || previous === 0) {
    return null;
  }

  const percent = Math.round(((current - previous) / previous) * 100);

  if (percent === 0) {
    return { text: "±0%", direction: "flat" };
  }

  return {
    text: `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`,
    direction: percent > 0 ? "up" : "down",
  };
}

/** `1284` → `1,284`; `12900` → `12.9K`. */
export function compactNumber(
  value: number,
): string {

  if (Math.abs(value) < 10_000) {
    return value.toLocaleString("en-US");
  }

  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** `just now`, `5 min ago`, `3 h ago`, `2 d ago`. */
export function formatRelativeTime(
  iso: string | undefined,
  now: number,
): string {

  if (!iso) {
    return "—";
  }

  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));

  if (seconds < 45) return "just now";

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;

  return `${Math.round(hours / 24)} d ago`;
}

/** `2026-12-06` → `Dec 6`. */
export function formatDay(
  date: string,
): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00.000Z`));
}

/** `2026-12-06` → `Sun, Dec 6`. */
export function formatLongDay(
  date: string,
): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00.000Z`));
}

/** `65000` → `1:05` (elapsed clock). */
export function formatElapsed(
  ms: number,
): string {

  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** Clean, increasing axis ticks from 0 that cover `max` (at most ~5). */
export function niceTicks(
  max: number,
): number[] {

  if (max <= 0) {
    return [0, 1];
  }

  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough) ?? magnitude * 10;
  const integerStep = Math.max(1, Math.ceil(step));
  const ticks: number[] = [];

  for (let value = 0; value < max + integerStep; value += integerStep) {
    ticks.push(value);

    if (value >= max) {
      break;
    }
  }

  return ticks;
}

/** Karate prefixes JUnit names with `[1:8]` / `[1.2:14]`; drop it for display. */
export function displayTestName(
  name: string,
): string {
  const reference = /^\[\d+(?:\.(\d+))?:\d+\]\s*/.exec(name);
  if (!reference) return name;
  // The examples of an outline share their title: the number tells them apart.
  const title = name.slice(reference[0].length);
  return reference[1] ? `${title} · example ${reference[1]}` : title || name;
}
