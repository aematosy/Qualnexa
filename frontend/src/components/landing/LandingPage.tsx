import {
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  ArrowRight,
  BarChart3,
  Bell,
  Bot,
  Cpu,
  FolderGit2,
  GitCompareArrows,
  History,
  Layers,
  ListChecks,
  LogIn,
  Moon,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
  Sun,
  TerminalSquare,
  Users,
  Webhook,
} from "lucide-react";

import type {
  AuthProviders,
} from "../../types/auth";

import {
  landingCtas,
  type LandingCtas,
} from "../../lib/public-route";

import {
  useTheme,
} from "../../theme";

import {
  PipelineIllustration,
} from "./PipelineIllustration";

/** Frameworks with their own adapter (discovery, command, results). */
const ADAPTERS = ["Playwright", "Pytest", "Karate", "Serenity BDD · Cucumber"];
/** Run as a custom command; results read from JUnit XML or Cucumber JSON. */
const VIA_COMMAND = ["Cypress", "JUnit", "TestNG", "Selenium", "Maven", "Gradle", "npm / npx", "Any command"];

const FEATURES: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Layers size={17} />, title: "One engine for every framework", text: "Each project resolves to a command, a working directory, an environment and a timeout. Adapters handle the specifics." },
  { icon: <TerminalSquare size={17} />, title: "Live logs, controlled runs", text: "stdout and stderr stream while the run is active and stay afterwards. Cancel a run without touching anything else." },
  { icon: <ListChecks size={17} />, title: "Normalized results", text: "JUnit XML, Cucumber JSON, Playwright and Pytest reports become one model: suites, tests, failures and artifacts." },
  { icon: <BarChart3 size={17} />, title: "Quality analytics", text: "Pass, failure and error rates, durations, trends and the most failing tests, computed from stored history." },
  { icon: <GitCompareArrows size={17} />, title: "Compare environments and branches", text: "See what regressed between QA and staging, or between main and a feature branch, test by test." },
  { icon: <History size={17} />, title: "Test history and flaky tests", text: "Every test's timeline across runs, with flips and flaky tests called out instead of hidden in a pass rate." },
  { icon: <Bot size={17} />, title: "AI that reads the failures", text: "Failure triage, flaky analysis, quality briefings and Ask Qualnexa, grounded on your own runs." },
  { icon: <Bell size={17} />, title: "Notifications that matter", text: "Slack, Microsoft Teams or email when a run fails, a test regresses, a new flaky test appears or the pass rate drops." },
  { icon: <Webhook size={17} />, title: "Your pipelines included", text: "GitHub Actions, GitLab CI and Jenkins publish their results with an ingestion token, next to local runs." },
];

const STEPS: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <FolderGit2 size={18} />, title: "Register a project", text: "Point Qualnexa at a repository folder. It detects the framework, or you give it the command." },
  { icon: <Play size={18} />, title: "Run it or ingest it", text: "Execute from the UI with live logs, or let your CI publish results to Qualnexa." },
  { icon: <Sparkles size={18} />, title: "Analyze and get alerted", text: "Dashboards, comparisons, test history and AI triage. Your team hears about what changed." },
];

const SELF_HOSTED: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Server size={17} />, title: "Your infrastructure", text: "Runs where your code is. Results, logs and settings stay in your own database; secrets are stored encrypted." },
  { icon: <Users size={17} />, title: "Team accounts", text: "Sign in with Google, GitHub or email. Administrators invite people and manage roles." },
  { icon: <Cpu size={17} />, title: "Your choice of AI", text: "Claude, OpenAI, Gemini, GitHub Models, Azure and more, or an open model running locally with Ollama or LM Studio." },
];

function Cta({ ctas, size = "md" }: { ctas: LandingCtas; size?: "md" | "lg" }) {
  const height = size === "lg" ? "h-11 px-5 text-[14px]" : "h-9 px-3.5 text-[12.5px]";
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <a href={ctas.primary.href} className={`inline-flex items-center gap-2 rounded-[12px] bg-[var(--accent-strong)] font-semibold text-white shadow-[0_6px_16px_rgba(10,132,255,0.25)] transition hover:bg-[var(--accent-strong-hover)] ${height}`}>
        {ctas.primary.href === "#/login" ? <LogIn size={15} /> : <ArrowRight size={15} />}
        {ctas.primary.label}
      </a>
      {ctas.secondary && (
        <a href={ctas.secondary.href} className={`inline-flex items-center gap-2 rounded-[12px] border border-[var(--hairline-strong)] bg-[var(--surface)] font-semibold text-[var(--text-primary)] transition hover:bg-[var(--fill-tertiary)] ${height}`}>
          {ctas.secondary.label}
        </a>
      )}
    </div>
  );
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <div className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-strong)]">{eyebrow}</div>
      <h2 className="mt-2 text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]">{title}</h2>
      {text && <p className="mt-3 text-[14px] leading-6 text-[var(--text-tertiary)]">{text}</p>}
    </div>
  );
}

/**
 * Public page shown at the root to visitors without a session. Static product
 * content only: the one request it makes is the public registration policy,
 * which decides the calls to action.
 */
export function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const [providers, setProviders] = useState<AuthProviders | null>(null);

  useEffect(() => {
    void fetch("/api/auth/providers", { credentials: "include" })
      .then(async (response) => (response.ok ? ((await response.json()) as AuthProviders) : null))
      .then(setProviders)
      .catch(() => setProviders(null));
  }, []);

  const ctas = landingCtas(providers);

  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--color-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--hairline)] bg-[var(--glass-panel)] backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5">
          <a href="#/" className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#0b3d91] to-[#5e5ce6] text-white"><ShieldCheck size={17} /></span>
            Qualnexa
          </a>
          <nav className="ml-4 hidden items-center gap-5 text-[12.5px] font-medium text-[var(--text-tertiary)] md:flex">
            <a href="#features" onClick={(event) => scrollToSection(event, "features")} className="hover:text-[var(--text-primary)]">Features</a>
            <a href="#how-it-works" onClick={(event) => scrollToSection(event, "how-it-works")} className="hover:text-[var(--text-primary)]">How it works</a>
            <a href="#self-hosted" onClick={(event) => scrollToSection(event, "self-hosted")} className="hover:text-[var(--text-primary)]">Self-hosted</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} className="flex h-9 w-9 items-center justify-center rounded-[10px] text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]">
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {ctas.primary.href !== "#/login" && (
              <a href="#/login" className="hidden h-9 items-center rounded-[10px] px-3 text-[12.5px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)] sm:inline-flex">Sign in</a>
            )}
            <a href={ctas.primary.href} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-[var(--accent-strong)] px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-[var(--accent-strong-hover)]">
              {ctas.primary.label}
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute -left-40 -top-24 h-[420px] w-[420px] rounded-full bg-[var(--bg-glow-1)] blur-3xl" />
          <div className="pointer-events-none absolute -right-32 top-20 h-[380px] w-[380px] rounded-full bg-[var(--bg-glow-2)] blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:pt-20">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] px-3 py-1 text-[11.5px] font-semibold text-[var(--accent-strong)]">
                <ShieldCheck size={13} />Quality engineering platform
              </div>
              <h1 className="mt-5 text-[36px] font-semibold leading-[1.08] tracking-tight sm:text-[46px]">
                All your test automation,<br className="hidden sm:block" /> <span className="bg-gradient-to-r from-[#0a84ff] to-[#5e5ce6] bg-clip-text text-transparent">run and understood</span> in one place.
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-7 text-[var(--text-tertiary)]">
                Qualnexa sits on top of the frameworks your teams already use. Run Playwright, Pytest, Karate, Serenity or any command from one interface, follow the logs live, and turn every result into history, analytics and alerts.
              </p>
              <div className="mt-7"><Cta ctas={ctas} size="lg" /></div>
              {ctas.note && <p className="mt-3 text-[12px] text-[var(--text-quaternary)]">{ctas.note}</p>}
              <p className="mt-6 text-[12px] text-[var(--text-quaternary)]">Not a new framework: Qualnexa runs yours, unchanged.</p>
            </div>
            <div className="rounded-[24px] border border-[var(--hairline-strong)] bg-[var(--glass-panel)] p-4 shadow-[0_24px_60px_-30px_rgba(10,37,64,0.35)] backdrop-blur sm:p-6">
              <PipelineIllustration />
            </div>
          </div>
        </section>

        <section aria-label="Supported frameworks" className="border-y border-[var(--hairline)] bg-[var(--surface)]">
          <div className="mx-auto grid max-w-6xl gap-4 px-5 py-7 md:grid-cols-2 md:gap-8">
            <FrameworkGroup title="Built-in adapters" text="Discovery, command and results out of the box" items={ADAPTERS} strong />
            <FrameworkGroup title="Through a custom command" text="Results read from JUnit XML or Cucumber JSON" items={VIA_COMMAND} />
          </div>
        </section>

        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
          <SectionTitle eyebrow="Features" title="From the run to the decision" text="Everything after the command: what ran, what failed, why it failed and whether it is getting better." />
          <div className="mt-12 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <article key={feature.title} className="rounded-[18px] border border-[var(--hairline-strong)] bg-[var(--surface)] p-5 transition hover:border-[var(--accent-soft-border)] hover:shadow-[0_12px_30px_-22px_rgba(10,132,255,0.6)]">
                <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]">{feature.icon}</span>
                <h3 className="mt-3.5 text-[14.5px] font-semibold tracking-tight">{feature.title}</h3>
                <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">{feature.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-20 border-y border-[var(--hairline)] bg-[var(--surface)]">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <SectionTitle eyebrow="How it works" title="Three steps, any stack" />
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="relative rounded-[18px] border border-[var(--hairline-strong)] bg-[var(--color-canvas)] p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#0b3d91] to-[#5e5ce6] text-white">{step.icon}</span>
                    <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-quaternary)]">Step {index + 1}</span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-semibold tracking-tight">{step.title}</h3>
                  <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="self-hosted" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
          <SectionTitle eyebrow="Self-hosted" title="Your data, your team, your models" />
          <div className="mt-12 grid gap-3.5 md:grid-cols-3">
            {SELF_HOSTED.map((item) => (
              <article key={item.title} className="flex gap-3.5 rounded-[18px] border border-[var(--hairline-strong)] bg-[var(--surface)] p-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--fill-tertiary)] text-[var(--text-secondary)]">{item.icon}</span>
                <div>
                  <h3 className="text-[14.5px] font-semibold tracking-tight">{item.title}</h3>
                  <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-tertiary)]">{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="px-5 pb-20">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[26px] bg-gradient-to-br from-[#0a2540] via-[#0b3d91] to-[#5e5ce6] px-6 py-12 text-center text-white sm:px-12">
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-10 h-72 w-72 rounded-full bg-[#5ac8fa]/20 blur-3xl" />
            <h2 className="relative text-[26px] font-semibold tracking-tight sm:text-[30px]">Bring your test projects together</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-[14px] leading-6 text-white/75">Register the first project and run it in minutes. Keep using the frameworks you already have.</p>
            <div className="relative mt-7 flex flex-wrap justify-center gap-2.5">
              <a href={ctas.primary.href} className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-white px-5 text-[14px] font-semibold text-[#0b3d91] transition hover:bg-white/90">
                {ctas.primary.label}<ArrowRight size={15} />
              </a>
              {ctas.secondary && (
                <a href={ctas.secondary.href} className="inline-flex h-11 items-center rounded-[12px] border border-white/30 px-5 text-[14px] font-semibold text-white transition hover:bg-white/10">{ctas.secondary.label}</a>
              )}
            </div>
            {ctas.note && <p className="relative mt-4 text-[12px] text-white/60">{ctas.note}</p>}
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--hairline)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-6 text-[12px] text-[var(--text-quaternary)]">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--text-tertiary)]"><ShieldCheck size={14} />Qualnexa</span>
          <span>Multi-framework quality engineering · self-hosted</span>
          <a href="#/login" className="ml-auto font-semibold text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">Sign in</a>
        </div>
      </footer>
    </div>
  );
}

/** In-page anchors must not replace the hash: the hash is the app's router. */
function scrollToSection(event: React.MouseEvent, id: string) {
  event.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function FrameworkGroup({ title, text, items, strong = false }: { title: string; text: string; items: string[]; strong?: boolean }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[12px] font-semibold text-[var(--text-secondary)]">{title}</span>
        <span className="text-[11.5px] text-[var(--text-quaternary)]">{text}</span>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span key={item} className={`rounded-full border px-2.5 py-1 text-[12px] font-medium ${strong ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] text-[var(--text-primary)]" : "border-[var(--hairline-strong)] bg-[var(--fill-quinary)] text-[var(--text-secondary)]"}`}>{item}</span>
        ))}
      </div>
    </div>
  );
}
