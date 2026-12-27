import { useId } from "react";

import { FULL_MARK, GRADIENT, SIMPLE_MARK, VIEW_BOX, type MarkShape, type Tone } from "../../lib/brand";

import "./logo.css";

const TONES: Tone[] = ["cyan", "green", "blue", "violet", "play", "gate"];

/**
 * The drawing itself, to be placed inside any SVG of 200 by 200. With `turning`
 * the cycle goes round behind the leg, which needs the color of the background.
 */
export function Mark({ simple = false, turning }: { simple?: boolean; turning?: string }) {
  const id = useId();
  const mark = simple ? SIMPLE_MARK : FULL_MARK;
  const paint = (tone: Tone) => `url(#${id}${tone})`;
  const draw = (shape: MarkShape) => <path key={shape.d} d={shape.d} fill={paint(shape.tone)} />;

  return (
    <>
      <defs>
        {TONES.map((tone) => {
          const [x1, y1, x2, y2] = GRADIENT[tone];
          return (
            <linearGradient key={tone} id={`${id}${tone}`} x1={x1} y1={y1} x2={x2} y2={y2}>
              <stop stopColor={`var(--mark-${tone}-a)`} />
              <stop offset="1" stopColor={`var(--mark-${tone}-b)`} />
            </linearGradient>
          );
        })}
      </defs>
      {turning ? <g className="qn-cycle">{mark.cycle.map(draw)}{draw(mark.whole)}</g> : <>{mark.cycle.map(draw)}{mark.crossed.map(draw)}</>}
      {turning && <path d="M120 120 167.900 167.900" stroke={turning} strokeWidth="40" />}
      <g className={turning && "qn-gate"}>{mark.gate.map(draw)}</g>
      {draw(mark.leg)}
      <path d={mark.play.d} fill={paint("play")} stroke={paint("play")} strokeWidth={mark.play.stroke} strokeLinejoin="round" />
    </>
  );
}

/** A Q that is a cycle of tests with the button that runs it. Below 40 px it loses the inner ring. */
export function Logo({ size = 26 }: { size?: number }) {
  return <svg width={size} height={size} viewBox={VIEW_BOX} fill="none" className="shrink-0" aria-hidden><Mark simple={size < 40} /></svg>;
}

/** The name as it is always written. */
export function Wordmark() {
  return <span className="font-bold tracking-[-0.025em]">Qual<span className="text-[var(--brand-cyan)]">nexa</span></span>;
}
