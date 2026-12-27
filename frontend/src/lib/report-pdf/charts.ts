import type { Level } from "../../types/ai.ts";
import { niceTicks } from "../analytics-format.ts";

/** Green and red differ also in lightness, so they are told apart without seeing color. */
export const COLOR = {
  ink: "#111a2e", text: "#3b465c", muted: "#6b7689", line: "#dfe4ec", soft: "#f4f6fa",
  brand: "#2b5ce6", navy: "#0c1629",
  passed: "#35b779", failed: "#c0272d", warning: "#e8833a", other: "#a9b2c1",
};

export const LEVEL: Record<Level, string> = { LOW: COLOR.passed, MEDIUM: COLOR.warning, HIGH: COLOR.failed };

export interface Slice { label: string; value: number; color: string }

export const escapeXml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const n = (value: number) => Number(value.toFixed(2));
const svg = (width: number, height: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" viewBox="0 0 ${n(width)} ${n(height)}">${body}</svg>`;

function text(x: number, y: number, content: string, { size = 8, color = COLOR.muted, anchor = "start", bold = false } = {}): string {
  return `<text x="${n(x)}" y="${n(y)}" font-family="Inter" font-size="${size}" ${bold ? "font-weight=\"bold\" " : ""}fill="${color}" text-anchor="${anchor}">${escapeXml(content)}</text>`;
}

/** Part of a ring, from `from` to `to` (0 to 1, clockwise from the top). */
function arc(center: number, radius: number, from: number, to: number, color: string, thickness: number): string {
  if (to - from >= 0.9999) return `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="${color}" stroke-width="${thickness}"/>`;
  const point = (at: number) => `${n(center + radius * Math.sin(at * 2 * Math.PI))} ${n(center - radius * Math.cos(at * 2 * Math.PI))}`;
  return `<path d="M ${point(from)} A ${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(to)}" fill="none" stroke="${color}" stroke-width="${thickness}"/>`;
}

/** One value over a dark background. */
export function gauge({ value, main, note, color }: { value: number; main: string; note: string; color: string }): string {
  const size = 104;
  const filled = Math.min(1, Math.max(0, value));
  return svg(size, size, `${arc(52, 45, 0, 1, "#26344f", 8)}${filled > 0 ? arc(52, 45, 0, filled, color, 8) : ""}${text(52, 57, main, { size: 25, color: "#ffffff", anchor: "middle", bold: true })}${text(52, 71, note, { size: 7.5, color: "#a9b8d6", anchor: "middle" })}`);
}

export function donut(slices: Slice[], main: string, note: string): string {
  const size = 112;
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const shown = slices.filter((slice) => slice.value > 0);
  // A white gap between two parts; a tiny part keeps at least a thin mark.
  const gap = shown.length > 1 ? 0.006 : 0;
  let at = 0;
  const rings = shown.map((slice) => {
    const from = at;
    at += slice.value / total;
    return arc(56, 45, from + gap / 2, Math.max(from + gap / 2 + 0.004, at - gap / 2), slice.color, 14);
  });
  return svg(size, size, `${rings.join("")}${text(56, 60, main, { size: 20, color: COLOR.ink, anchor: "middle", bold: true })}${text(56, 72, note, { size: 7.5, anchor: "middle" })}`);
}

/** Tests that passed and failed on each day. */
export function dayColumns(days: { label: string; passed: number; failed: number }[], width: number): string {
  const height = 142;
  const left = 30;
  const base = height - 20;
  const top = 14;
  const highest = Math.max(1, ...days.map((day) => day.passed + day.failed));
  const ticks = niceTicks(highest).filter(Number.isInteger);
  const max = Math.max(highest, ticks.at(-1) ?? 0);
  const y = (value: number) => base - (value / max) * (base - top);
  const slot = (width - left) / days.length;
  const bar = Math.min(24, slot * 0.6);
  const every = Math.ceil(days.length / 10);

  const grid = ticks.map((tick) => `<line x1="${left}" y1="${n(y(tick))}" x2="${width}" y2="${n(y(tick))}" stroke="${COLOR.line}" stroke-width="0.7"/>${text(left - 7, y(tick) + 2.7, tick.toLocaleString("en-US"), { size: 7.5, anchor: "end" })}`);
  const bars = days.map((day, index) => {
    const x = left + slot * index + (slot - bar) / 2;
    const column = (from: number, to: number, color: string, last: boolean) => {
      const start = y(from) - (from > 0 ? 1.4 : 0);
      const end = Math.min(y(to), start - 1.2);
      const radius = last ? Math.min(3, bar / 2, start - end) : 0;
      return `<path d="M ${n(x)} ${n(start)} L ${n(x)} ${n(end + radius)} Q ${n(x)} ${n(end)} ${n(x + radius)} ${n(end)} L ${n(x + bar - radius)} ${n(end)} Q ${n(x + bar)} ${n(end)} ${n(x + bar)} ${n(end + radius)} L ${n(x + bar)} ${n(start)} Z" fill="${color}"/>`;
    };
    return [
      day.passed > 0 ? column(0, day.passed, COLOR.passed, day.failed === 0) : "",
      day.failed > 0 ? column(day.passed, day.passed + day.failed, COLOR.failed, true) : "",
      index % every === 0 ? text(x + bar / 2, height - 6, day.label, { size: 7.5, anchor: "middle" }) : "",
    ].join("");
  });
  return svg(width, height, grid.join("") + bars.join(""));
}

/** One horizontal bar, split in parts. */
export function bar(parts: { value: number; color: string }[], max: number, width: number, height = 9): string {
  const shown = parts.filter((part) => part.value > 0);
  let x = 0;
  const marks = shown.map((part, index) => {
    const size = Math.max(2, (part.value / max) * width);
    const mark = `<rect x="${n(x)}" y="0" width="${n(Math.max(1.5, size - (index < shown.length - 1 ? 1.5 : 0)))}" height="${height}" rx="2" fill="${part.color}"/>`;
    x += size;
    return mark;
  });
  return svg(width, height, `<rect width="${width}" height="${height}" rx="2" fill="${COLOR.soft}"/>${marks.join("")}`);
}

export type Outcome = "PASS" | "FAIL" | "ERROR" | "SKIP";

/** One square per run with its sign, so that it is read without color. */
export function strip(outcomes: Outcome[], width: number): string {
  const size = 15;
  const step = size + 4;
  const perLine = Math.max(1, Math.floor((width + 4) / step));
  const lines = Math.ceil(outcomes.length / perLine);
  const color = { PASS: COLOR.passed, FAIL: COLOR.failed, ERROR: COLOR.warning, SKIP: COLOR.other };
  const sign = { PASS: "M4.2 7.8 L6.6 10.2 L10.8 5", FAIL: "M5 5 L10 10 M10 5 L5 10", ERROR: "M7.5 4 L7.5 8.4 M7.5 10.6 L7.5 11", SKIP: "M4.6 7.5 L10.4 7.5" };
  return svg(width, lines * step - 4, outcomes.map((outcome, index) => `<g transform="translate(${(index % perLine) * step} ${Math.floor(index / perLine) * step})"><rect width="${size}" height="${size}" rx="3.5" fill="${color[outcome]}"/><path d="${sign[outcome]}" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>`).join(""));
}

export const dot = (color: string) => svg(7, 7, `<circle cx="3.5" cy="3.5" r="3.5" fill="${color}"/>`);

/** The band at the top of the first page. */
export function band(width: number, height: number): string {
  const ticks = Array.from({ length: 26 }, (_, index) => {
    const length = 14 + ((index * 37) % 46);
    return `<line x1="${width - 14 - index * 11}" y1="${height}" x2="${width - 14 - index * 11}" y2="${height - length}" stroke="#2b5ce6" stroke-opacity="${n(0.3 - index * 0.011)}" stroke-width="3"/>`;
  });
  return svg(width, height, `<rect width="${width}" height="${height}" fill="${COLOR.navy}"/>${ticks.join("")}<rect y="${height - 3}" width="${width}" height="3" fill="${COLOR.brand}"/>`);
}

export const logo = (size: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#2b5ce6"/><path d="M5.5 9.5v5M9 7v10" stroke="#aabef5" stroke-width="2" stroke-linecap="round" fill="none"/><path d="m12.4 13 2.4 2.6 4.2-6.8" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
