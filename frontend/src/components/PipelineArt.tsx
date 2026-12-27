import { Logo } from "./shell/Logo";

const SOURCES = ["Playwright", "Pytest", "Karate", "Serenity"];
const ROWS = [34, 82, 130, 178];
const RESULTS = [{ y: 58, width: 96 }, { y: 106, width: 72 }, { y: 154, width: 112 }];

/** Schematic of the product: any framework in, one kind of result out. It shows no data. */
export function PipelineArt({ className = "" }: { className?: string }) {
  return (
    <div className={`relative mx-auto w-full max-w-[600px] ${className}`} aria-hidden>
      <svg viewBox="0 0 600 212" fill="none" className="w-full">
        {ROWS.map((y, index) => {
          const path = `M128 ${y} C 200 ${y}, 200 106, 262 106`;
          return (
            <g key={y}>
              <path d={path} stroke="var(--hairline-strong)" strokeWidth="1.5" />
              <path d={path} pathLength={100} className="qn-packet" style={{ animationDelay: `${index * 420}ms` }} />
            </g>
          );
        })}
        {RESULTS.map(({ y }, index) => {
          const path = `M338 106 C 390 106, 390 ${y}, 436 ${y}`;
          return (
            <g key={y}>
              <path d={path} stroke="var(--hairline-strong)" strokeWidth="1.5" />
              <path d={path} pathLength={100} className="qn-packet" style={{ animationDelay: `${900 + index * 420}ms` }} />
            </g>
          );
        })}
        {SOURCES.map((name, index) => (
          <g key={name} className="qn-enter" style={{ animationDelay: `${index * 70}ms` }}>
            <rect x="12" y={(ROWS[index] ?? 0) - 16} width="116" height="32" rx="9" fill="var(--surface-elevated)" stroke="var(--hairline-strong)" />
            <circle cx="30" cy={ROWS[index]} r="3.5" fill="var(--accent-fill)" />
            <text x="43" y={(ROWS[index] ?? 0) + 4.5} fontSize="12.5" fontWeight="550" fill="var(--text-secondary)">{name}</text>
          </g>
        ))}
        {RESULTS.map(({ y, width }, index) => (
          <g key={y} className="qn-enter" style={{ animationDelay: `${420 + index * 110}ms` }}>
            <rect x="436" y={y - 17} width="152" height="34" rx="9" fill="var(--surface-elevated)" stroke="var(--hairline-strong)" />
            <circle cx="455" cy={y} r="8" fill="var(--success-soft-surface)" />
            <path d={`m451.500 ${y} 2.600 2.800 4.600-5.400`} pathLength={1} className="qn-draw" stroke="var(--status-passed)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: `${760 + index * 160}ms` }} />
            <rect x="471" y={y - 3} width={width - 6} height="6" rx="3" fill="var(--fill-secondary)" />
          </g>
        ))}
      </svg>
      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <span className="qn-pulse-ring absolute inset-0 rounded-2xl bg-[var(--accent-fill)] opacity-40" />
        <span className="qn-float relative block rounded-[18px] border border-[var(--hairline-strong)] bg-[var(--surface-elevated)] p-2 shadow-[0_14px_34px_-12px_rgb(20_120_220_/_0.6)]"><Logo size={56} /></span>
      </span>
    </div>
  );
}
