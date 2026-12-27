import { Check } from "lucide-react";

import type { ThemeMode } from "../../theme";
import { Section } from "../ui";

const THEMES: { id: ThemeMode; label: string; help: string; canvas: string; side: string; card: string; line: string; soft: string; accent: string }[] = [
  { id: "light", label: "Light", help: "For bright rooms", canvas: "#f4f6f9", side: "#0e1726", card: "#ffffff", line: "#e4e8ed", soft: "#cdd5df", accent: "#2b5ce6" },
  { id: "dark", label: "Dark", help: "Easier on the eyes at night", canvas: "#0a0f17", side: "#0e1726", card: "#131b26", line: "#212b39", soft: "#34425a", accent: "#4f79f3" },
];

/** Settings → Appearance: each theme is shown as Qualnexa looks with it. */
export function AppearanceSettings({ value, onChange }: { value: ThemeMode; onChange: (theme: ThemeMode) => void }) {
  return (
    <Section title="Appearance" description="Saved in this browser">
      <div role="radiogroup" aria-label="Theme" className="qn-stagger grid gap-4 sm:grid-cols-2">
        {THEMES.map((theme) => {
          const chosen = theme.id === value;
          return (
            <button key={theme.id} type="button" role="radio" aria-checked={chosen} onClick={() => onChange(theme.id)}
              className={`qn-lift overflow-hidden rounded-panel border text-left ${chosen ? "border-[var(--accent-fill)] ring-1 ring-[var(--accent-fill)]" : "border-[var(--hairline-strong)]"}`}>
              <svg viewBox="0 0 320 168" className="block w-full" aria-hidden>
                <rect width="320" height="168" fill={theme.canvas} />
                <rect width="66" height="168" fill={theme.side} />
                <circle cx="16" cy="18" r="6" fill="#4cc9f0" />
                <rect x="28" y="15" width="26" height="6" rx="3" fill="#e6ecf5" />
                <rect x="8" y="38" width="50" height="14" rx="4" fill={theme.accent} opacity="0.55" />
                {[62, 78, 94].map((y) => <rect key={y} x="14" y={y} width="34" height="5" rx="2.5" fill="#42526b" />)}
                <rect x="82" y="16" width="70" height="9" rx="4" fill={theme.soft} />
                {[82, 158, 234].map((x) => <g key={x}><rect x={x} y="38" width="68" height="34" rx="6" fill={theme.card} stroke={theme.line} /><rect x={x + 8} y="46" width="22" height="4" rx="2" fill={theme.soft} /><rect x={x + 8} y="56" width="36" height="8" rx="3" fill={theme.soft} /></g>)}
                <rect x="82" y="82" width="220" height="70" rx="6" fill={theme.card} stroke={theme.line} />
                <path d="M94 136 L130 118 L166 126 L202 104 L238 112 L290 94" pathLength={1} className="qn-draw" fill="none" stroke={theme.accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="flex items-center gap-3 border-t border-[var(--hairline)] px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold">{theme.label}</span>
                  <span className="block text-[12px] text-[var(--text-tertiary)]">{theme.help}</span>
                </span>
                <span className={`flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${chosen ? "border-transparent bg-[var(--accent-fill)] text-white" : "border-[var(--hairline-heavy)]"}`}>{chosen && <Check size={12} className="animate-pop-in" />}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Section>
  );
}
