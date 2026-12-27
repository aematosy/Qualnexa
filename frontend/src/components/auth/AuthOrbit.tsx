import type { CSSProperties } from "react";

import { Mark } from "../shell/Logo";

import "./auth-orbit.css";

const OUTER = ["Playwright", "Selenium", "Karate", "Cypress", "Appium"];
const INNER = ["Pytest", "Serenity", "REST Assured"];
const TICKS = 60;

/** Which marks of the drawing are not green. A pattern, not data. */
const FAILED = new Set([17, 18, 41]);

const style = (values: Record<string, string>) => values as CSSProperties;

function Orbit({ names, inner = false }: { names: string[]; inner?: boolean }) {
  return (
    <div className="qo-orbit" data-inner={inner}>
      {names.map((name, index) => (
        <span key={name} className="qo-seat" style={style({ "--angle": `${(index * 360) / names.length + (inner ? 30 : -90)}deg` })}>
          <span className="qo-chip" style={{ animationDelay: `${0.4 + index * 0.09}s` }}>{name}</span>
        </span>
      ))}
    </div>
  );
}

/** Frameworks around one centre, where many runs close into one verdict. It shows no figures: nothing here is a real run. */
export function AuthOrbit() {
  return (
    <div className="qo-stage">
      <div className="qo" role="img" aria-label="Test frameworks around Qualnexa, which turns their runs into one result">
        <div className="qo-beam" aria-hidden />
        <Orbit names={OUTER} />
        <Orbit names={INNER} inner />
        <svg className="qo-core" viewBox="0 0 200 200" fill="none" aria-hidden>
          <circle cx="100" cy="100" r="84" className="qo-wave" />
          <circle cx="100" cy="100" r="92" fill="#0b1428" />
          {Array.from({ length: TICKS }, (_, index) => (
            <g key={index} transform={`rotate(${(index * 360) / TICKS} 100 100)`}>
              <path d="M100 13v13" className="qo-mark" />
              <path d="M100 13v13" className="qo-tick" stroke={FAILED.has(index) ? "#ff6469" : "#2fd17c"} style={style({ "--at": `${(0.6 + index * 0.065).toFixed(2)}s` })} />
            </g>
          ))}
          <g transform="translate(36 36) scale(.64)"><Mark turning="#0b1428" /></g>
        </svg>
      </div>
    </div>
  );
}
