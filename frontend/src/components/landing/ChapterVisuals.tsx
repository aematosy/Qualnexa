import type { CSSProperties } from "react";
import { Mail, MessagesSquare, Hash } from "lucide-react";

const at = (seconds: number, tone?: string) => ({ "--at": `${seconds}s`, ...(tone ? { "--tone": tone } : {}) }) as CSSProperties;

const GREEN = "#23b566";
const RED = "#ea5257";

const PUBLISH = {
  steps: ["Checkout", "Test", "Publish"],
  code: [
    "# after your test step",
    "- name: Publish results to Qualnexa",
    "  if: always()",
    "  env:",
    "    QUALNEXA_URL: https://qualnexa.example.com",
    "    QUALNEXA_TOKEN: ${{ secrets.QUALNEXA_TOKEN }}",
    "  run: |",
    "    curl -fsSLO \"$QUALNEXA_URL/api/ingest/qualnexa-publish.sh\"",
    "    bash qualnexa-publish.sh \"reports/*.xml\"",
  ],
};

const RUN = {
  steps: ["Choose", "Run", "Read"],
  code: ["$ npx playwright test", "$ pytest -m smoke", "$ mvn test", "$ ./gradlew test", "$ any other command"],
};

/** The steps of a pipeline (or of a local run) and what is written to get them. */
export function ConnectVisual({ hosted }: { hosted: boolean }) {
  const { steps, code } = hosted ? PUBLISH : RUN;
  return (
    <div className="ql-show" aria-hidden>
      <div className="ql-steps">{steps.map((step, index) => <div key={step} className="ql-card ql-step">{step}<i style={at(0.2 + index * 1.1)} /></div>)}</div>
      <div className="ql-card ql-code">{code.map((line, index) => <span key={line} style={at(0.2 + index * 0.09)}>{line}</span>)}</div>
    </div>
  );
}

const LANES = [
  { name: "Stable", text: "Passes every time", failed: [] as number[] },
  { name: "Flaky", text: "Changes without a reason", failed: [2, 5, 6, 9] },
  { name: "Broken", text: "Stopped passing, and stayed there", failed: [7, 8, 9, 10, 11] },
];

/** How the same test looks over time in each case: an explanation, not data. */
export function TimelineVisual() {
  return (
    <div className="ql-show" aria-hidden>
      {LANES.map((lane, row) => (
        <div key={lane.name} className="ql-card ql-lane">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4"><b>{lane.name}</b><small>{lane.text}</small></div>
          <div className="ql-runs">{Array.from({ length: 12 }, (_, index) => <span key={index} style={at(0.15 + index * 0.05 + row * 0.12, lane.failed.includes(index) ? RED : GREEN)} />)}</div>
        </div>
      ))}
    </div>
  );
}

const TARGETS = [
  { name: "Slack", icon: Hash },
  { name: "Teams", icon: MessagesSquare },
  { name: "Email", icon: Mail },
];

/** One failed run reaches the people who should know. */
export function AlertVisual() {
  return (
    <div className="ql-show" aria-hidden>
      <div className="ql-fan">
        <div className="ql-card ql-event"><span className="ql-dot" />A run failed</div>
        <svg viewBox="0 0 600 100" preserveAspectRatio="none" fill="none" className="ql-wires">
          {[100, 300, 500].map((x, index) => {
            const path = `M300 0 C 300 60, ${x} 40, ${x} 100`;
            return <g key={x}><path d={path} className="ql-wire" vectorEffect="non-scaling-stroke" /><path d={path} pathLength={100} className="ql-packet" style={{ animationDelay: `${index * 0.3}s` }} /></g>;
          })}
        </svg>
        <div className="ql-targets">{TARGETS.map(({ name, icon: Icon }, index) => <div key={name} className="ql-card ql-target" style={at(1.4 + index * 0.3)}><Icon />{name}</div>)}</div>
      </div>
    </div>
  );
}
