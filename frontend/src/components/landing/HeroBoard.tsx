import type { CSSProperties } from "react";
import { BellRing, GitCompareArrows, Lightbulb } from "lucide-react";

import { Mark } from "../shell/Logo";

const FRAMEWORKS = ["Playwright", "Karate", "Pytest", "Cypress", "Serenity"];
const COLUMNS = 18;
const ROWS = 5;

/** Which cells of the drawing are not green. A pattern, not data. */
const FAILED = new Set([25, 43, 68]);
const UNSTABLE = new Set([14, 51]);

const at = (seconds: number, tone?: string) => ({ "--at": `${seconds}s`, ...(tone ? { "--tone": tone } : {}) }) as CSSProperties;
const tone = (index: number) => (FAILED.has(index) ? "#ea5257" : UNSTABLE.has(index) ? "#f0944f" : "#23b566");

const ANSWERS = [
  { label: "What changed", icon: GitCompareArrows, color: "#8fb0ff" },
  { label: "Why it failed", icon: Lightbulb, color: "#ffc37d" },
  { label: "Who should know", icon: BellRing, color: "#7fe0ab" },
];

/** Any framework in, one wall of results, answers out. It shows no figures: nothing here is a real run. */
export function HeroBoard() {
  return (
    <div className="ql-board" role="img" aria-label="Test frameworks send their results to Qualnexa, which shows what changed, why it failed and who should know">
      <svg viewBox="0 0 760 250" fill="none" aria-hidden>
        {FRAMEWORKS.map((name, index) => {
          const x = 76 + index * 152;
          const path = `M${x} 48 C ${x} 118, 380 82, 380 152`;
          return (
            <g key={name}>
              <path d={path} className="ql-wire" />
              <path d={path} pathLength={100} className="ql-packet" style={{ animationDelay: `${index * 0.42}s` }} />
              <g className="ql-chip" style={{ animationDelay: `${0.35 + index * 0.09}s` }}>
                <rect x={x - 66} y="4" width="132" height="46" rx="13" fill="#17233f" stroke="#96b2ff" strokeOpacity=".28" />
                <text x={x} y="33.500" textAnchor="middle" fontSize="19" fontWeight="600" fill="#e6edfb">{name}</text>
              </g>
            </g>
          );
        })}
        <path d="M380 196 V250" className="ql-wire" />
        <path d="M380 196 V250" pathLength={100} className="ql-packet" style={{ animationDelay: "1.4s" }} />
        <circle cx="380" cy="176" r="42" className="ql-ring" fill="#19c9ee" />
        <circle cx="380" cy="176" r="46" fill="#0a1120" />
        <g className="ql-hub"><g transform="translate(336 132) scale(.44)"><Mark turning="#0a1120" /></g></g>
      </svg>

      <div className="ql-wall" aria-hidden>
        {Array.from({ length: COLUMNS * ROWS }, (_, index) => (
          <span key={index} className="ql-cell" style={at(0.9 + (index % COLUMNS) * 0.1 + Math.floor(index / COLUMNS) * 0.07, tone(index))} />
        ))}
      </div>

      <div className="ql-answers" aria-hidden>
        {ANSWERS.map(({ label, icon: Icon, color }, index) => (
          <div key={label} className="ql-answer" style={at(3.2 + index * 0.35)}><Icon color={color} />{label}</div>
        ))}
      </div>
    </div>
  );
}
