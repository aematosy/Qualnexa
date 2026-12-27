/**
 * The mark of Qualnexa: a Q made of a cycle that never stops, with the button that runs it.
 * One geometry for the app, the favicon and the PDF. Drawn around (100, 100).
 */
export type Tone = "cyan" | "green" | "blue" | "violet" | "play" | "gate";

export interface MarkShape { d: string; tone: Tone }

/** On white the bright cyan and green cannot be read, so each background has its own tones. */
export const BRAND_TONES: Record<"light" | "dark", Record<Tone, [string, string]>> = {
  light: { cyan: ["#06b6d4", "#1f7ae8"], green: ["#0db877", "#10c983"], blue: ["#2f7bf5", "#2457dc"], violet: ["#7a3ff0", "#5b35d5"], play: ["#0fc584", "#1f7ae8"], gate: ["#1590c4", "#1590c4"] },
  dark: { cyan: ["#19e3f5", "#1f8cf0"], green: ["#0fd98a", "#12f08f"], blue: ["#2f7bf5", "#2457dc"], violet: ["#7a3ff0", "#5b35d5"], play: ["#19f59a", "#1f8cf0"], gate: ["#1fa9dc", "#1fa9dc"] },
};

/** Which corner each gradient starts from: x1, y1, x2, y2. */
export const GRADIENT: Record<Tone, [number, number, number, number]> = {
  cyan: [1, 0, 0, 1], green: [0, 0, 1, 1], blue: [0, 0, 1, 1], violet: [0, 0, 1, 1], play: [0, 0, 0, 1], gate: [0, 0, 1, 1],
};

export const VIEW_BOX = "7 -5 210 210";

const OUTER = 92;
const round = (value: number) => Number(value.toFixed(2));

function polar(radius: number, angle: number): string {
  const turn = ((angle - 90) * Math.PI) / 180;
  return `${round(100 + radius * Math.cos(turn))} ${round(100 + radius * Math.sin(turn))}`;
}

/** A piece of a ring, clockwise. A positive tip makes that end an arrow. */
function arc(outer: number, inner: number, from: number, to: number, startTip = 0, endTip = 0): string {
  const middle = (outer + inner) / 2;
  const end = endTip ? `L${polar(middle, to + endTip)}` : "";
  const start = startTip ? `L${polar(middle, from + startTip)}` : "";
  return `M${polar(outer, from)}A${outer} ${outer} 0 0 1 ${polar(outer, to)}${end}L${polar(inner, to)}A${inner} ${inner} 0 0 0 ${polar(inner, from)}${start}Z`;
}

/** The full drawing has room for the inner ring; the simple one stays clear from 16 px. */
function build(simple: boolean) {
  const inner = simple ? 56 : 62;
  const tip = simple ? 11 : 9;
  const gap = simple ? 2.5 : 1.5;
  const half = simple ? 17 : 14;
  const clear = simple ? 24 : 20;
  const cut = (radius: number) => (Math.asin(clear / radius) * 180) / Math.PI;
  const middle = (OUTER + inner) / 2;

  const diagonal = (along: number, side: number) => `${round(100 + (along - side) * Math.SQRT1_2)} ${round(100 + (along + side) * Math.SQRT1_2)}`;
  const base = OUTER / Math.SQRT1_2;
  const start = simple ? 38 : 36;
  const leg: MarkShape = { tone: "blue", d: `M${diagonal(start, -half)}L${diagonal(base + half, -half)}L${diagonal(base - half, half)}L${diagonal(start, half)}Z` };

  const piece = (from: number, tone: Tone): MarkShape => ({ tone, d: arc(OUTER, inner, from + gap, from + 90 - gap, tip, tip) });
  const cycle = [piece(272, "cyan"), piece(2, "green"), piece(182, "blue")];
  /** The violet quarter, open where the leg goes through. */
  const crossed: MarkShape[] = [
    { tone: "violet", d: `M${polar(OUTER, 92 + gap)}A${OUTER} ${OUTER} 0 0 1 ${polar(OUTER, 135 - cut(OUTER))}L${polar(inner, 135 - cut(inner))}A${inner} ${inner} 0 0 0 ${polar(inner, 92 + gap)}L${polar(middle, 92 + tip + gap)}Z` },
    { tone: "violet", d: `M${polar(OUTER, 135 + cut(OUTER))}A${OUTER} ${OUTER} 0 0 1 ${polar(OUTER, 182 - gap)}L${polar(middle, 182 + tip - gap)}L${polar(inner, 182 - gap)}A${inner} ${inner} 0 0 0 ${polar(inner, 135 + cut(inner))}Z` },
  ];
  const gate: MarkShape[] = simple ? [] : [4, 184, 274].map((from) => ({ tone: "gate", d: arc(46, 35.5, from + 4, from + 78) }));

  return { cycle, whole: piece(92, "violet"), crossed, gate, leg, play: { d: simple ? "M80 72V128L128 100Z" : "M86 81V119L118 100Z", stroke: simple ? 10 : 7 } };
}

export const FULL_MARK = build(false);
export const SIMPLE_MARK = build(true);

/** The simple mark as a picture of its own, for the places without React. */
export function markSvg(size: number, tones: Record<Tone, [string, string]>): string {
  const { cycle, crossed, leg, play } = SIMPLE_MARK;
  const used: Tone[] = ["cyan", "green", "blue", "violet", "play"];
  const defs = used.map((tone) => {
    const [x1, y1, x2, y2] = GRADIENT[tone];
    return `<linearGradient id="${tone}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${tones[tone][0]}"/><stop offset="1" stop-color="${tones[tone][1]}"/></linearGradient>`;
  });
  const shapes = [...cycle, ...crossed, leg].map((shape) => `<path fill="url(#${shape.tone})" d="${shape.d}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${VIEW_BOX}"><defs>${defs.join("")}</defs>${shapes.join("")}<path fill="url(#play)" stroke="url(#play)" stroke-width="${play.stroke}" stroke-linejoin="round" d="${play.d}"/></svg>`;
}
