import { HOSTED } from "../../lib/platform";

/**
 * Schematic of what Qualnexa does: test frameworks on the left, Qualnexa in
 * the middle, what comes out on the right. Deliberately without numbers: the
 * landing page never shows invented metrics.
 */

const INPUTS = [
  { label: "Playwright" },
  { label: "Pytest" },
  { label: "Karate" },
  { label: "Cypress" },
  { label: "JUnit, TestNG" },
  { label: HOSTED ? "Selenium" : "Custom command" },
];

const OUTPUTS = [
  { label: "Results", detail: "normalized" },
  { label: "Analytics", detail: "trends, branches" },
  { label: "AI triage", detail: "root causes" },
  { label: "Alerts", detail: "Slack, Teams, email" },
];

const HUB = { x: 222, y: 112, width: 124, height: 136 };
const HUB_MID = HUB.y + HUB.height / 2;
const CHIP = { x: 14, width: 136, height: 32 };
const OUT = { x: 418, width: 132, height: 46 };

const chipY = (index: number) => 26 + index * 52;
const outY = (index: number) => 40 + index * 74;

export function PipelineIllustration() {
  return (
    <svg viewBox="0 0 564 340" role="img" aria-labelledby="qn-pipeline-title" className="h-auto w-full">
      <title id="qn-pipeline-title">Test frameworks feed Qualnexa, which produces normalized results, analytics, AI triage and alerts</title>

      {INPUTS.map((input, index) => {
        const cy = chipY(index) + CHIP.height / 2;
        const d = `M${CHIP.x + CHIP.width} ${cy} C${CHIP.x + CHIP.width + 40} ${cy} ${HUB.x - 40} ${HUB_MID} ${HUB.x} ${HUB_MID}`;
        return (
          <g key={input.label}>
            <path d={d} fill="none" style={{ stroke: "var(--hairline-heavy)" }} strokeWidth={1.25} />
            <path d={d} fill="none" className="qn-flow" style={{ stroke: "var(--accent-strong)", animationDelay: `${index * -0.23}s` }} strokeWidth={1.5} strokeLinecap="round" opacity={0.75} />
            <rect x={CHIP.x} y={chipY(index)} width={CHIP.width} height={CHIP.height} rx={5} style={{ fill: "var(--surface)", stroke: "var(--hairline-strong)" }} />
            <text x={CHIP.x + 14} y={cy + 4} fontSize={12} fontWeight={600} style={{ fill: "var(--text-primary)" }}>{input.label}</text>
          </g>
        );
      })}

      {OUTPUTS.map((output, index) => {
        const cy = outY(index) + OUT.height / 2;
        const d = `M${HUB.x + HUB.width} ${HUB_MID} C${HUB.x + HUB.width + 40} ${HUB_MID} ${OUT.x - 40} ${cy} ${OUT.x} ${cy}`;
        return (
          <g key={output.label}>
            <path d={d} fill="none" style={{ stroke: "var(--hairline-heavy)" }} strokeWidth={1.25} />
            <path d={d} fill="none" className="qn-flow" style={{ stroke: "var(--accent-strong)", animationDelay: `${index * -0.31}s` }} strokeWidth={1.5} strokeLinecap="round" opacity={0.75} />
            <rect x={OUT.x} y={outY(index)} width={OUT.width} height={OUT.height} rx={6} style={{ fill: "var(--surface)", stroke: "var(--hairline-strong)" }} />
            <text x={OUT.x + 14} y={outY(index) + 20} fontSize={12.5} fontWeight={650} style={{ fill: "var(--text-primary)" }}>{output.label}</text>
            <text x={OUT.x + 14} y={outY(index) + 35} fontSize={10.5} style={{ fill: "var(--text-tertiary)" }}>{output.detail}</text>
          </g>
        );
      })}

      <rect x={HUB.x} y={HUB.y} width={HUB.width} height={HUB.height} rx={12} fill="#2b5ce6" />
      <rect x={HUB.x} y={HUB.y} width={HUB.width} height={HUB.height} rx={12} fill="none" stroke="#ffffff" strokeOpacity={0.18} />
      <g transform={`translate(${HUB.x + HUB.width / 2 - 24} ${HUB.y + 14}) scale(2)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.5 9.5v5M9 7v10" stroke="#fff" strokeOpacity={0.62} strokeWidth={2} />
        <path d="m12.4 13 2.4 2.6 4.2-6.8" stroke="#fff" strokeWidth={2.2} />
      </g>
      <text x={HUB.x + HUB.width / 2} y={HUB.y + 78} textAnchor="middle" fontSize={15} fontWeight={700} fill="#ffffff">Qualnexa</text>
      <text x={HUB.x + HUB.width / 2} y={HUB.y + 98} textAnchor="middle" fontSize={10} fill="#ffffff" fillOpacity={0.72}>{HOSTED ? "receive" : "run or receive"}</text>
      <text x={HUB.x + HUB.width / 2} y={HUB.y + 112} textAnchor="middle" fontSize={10} fill="#ffffff" fillOpacity={0.72}>compare and keep</text>
    </svg>
  );
}
