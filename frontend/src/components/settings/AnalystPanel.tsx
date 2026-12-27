import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";

import { api } from "../../lib/session";
import { Panel, SettingControl, type Draft, type SettingView } from "./settings-ui";

export const ANALYST_KEYS = ["QUALNEXA_AI_AUTO_ANALYSIS", "QUALNEXA_AI_DAILY_ANALYSES", "QUALNEXA_AI_TEAM_RULES"];

interface Analyst { dailyLimit: number; usedToday: number; skills: { id: string; title: string; description: string; kind: "TOOL" | "TASK" }[] }

/** How much the analyst works by itself, the rules of the team and what it knows. */
export function AnalystPanel({ settings, draft, onChange, actions }: { settings: SettingView[]; draft: Draft; onChange: (key: string, value: string | boolean | null | undefined) => void; actions: React.ReactNode }) {
  const [analyst, setAnalyst] = useState<Analyst | null>(null);
  useEffect(() => { void api<Analyst>("/api/ai/analyst").then(setAnalyst).catch(() => undefined); }, []);

  const control = (key: string) => {
    const setting = settings.find((item) => item.key === key);
    return setting && <SettingControl setting={setting} draft={draft} onChange={onChange} />;
  };

  return (
    <Panel icon={<BookOpen size={17} />} title="Analyst" description="Finds the cause of the runs that fail. It only reads and recommends." actions={actions}>
      <div className="grid gap-4 md:grid-cols-2">
        {control("QUALNEXA_AI_AUTO_ANALYSIS")}
        <div>{control("QUALNEXA_AI_DAILY_ANALYSES")}{analyst && <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">{analyst.usedToday} of {analyst.dailyLimit} used in the last 24 hours</p>}</div>
        <div className="md:col-span-2">{control("QUALNEXA_AI_TEAM_RULES")}</div>
      </div>
      {analyst && (
        <div className="mt-5 grid gap-4 border-t border-[var(--hairline)] pt-4 md:grid-cols-2">
          {(["TASK", "TOOL"] as const).map((kind) => (
            <div key={kind}>
              <h4 className="mb-2 text-[12px] font-semibold text-[var(--text-secondary)]">{kind === "TASK" ? "Skills by kind of work" : "Skills by tool"}</h4>
              <ul className="flex flex-wrap gap-1.5">{analyst.skills.filter((skill) => skill.kind === kind).map((skill) => <li key={skill.id} title={skill.description} className="rounded-chip bg-[var(--fill-tertiary)] px-2.5 py-1 text-[12px]">{skill.title}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
