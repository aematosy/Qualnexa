import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowRight, Moon, Sun } from "lucide-react";

import type { AuthProviders } from "../../types/auth";
import { HOSTED } from "../../lib/platform";
import { landingCtas, type LandingCtas } from "../../lib/public-route";
import { useTheme } from "../../theme";
import { Logo } from "../shell/Logo";
import { PipelineIllustration } from "./PipelineIllustration";

/** Frameworks with their own adapter (discovery, command, results). */
const ADAPTERS = ["Playwright", "Pytest", "Karate", "Serenity BDD", "Cucumber"];
/** Run as a custom command; results are read from JUnit XML. */
const VIA_COMMAND = ["Cypress", "Selenium", "JUnit", "TestNG", "Maven", "Gradle", "npm", "any other command"];

interface Chapter { id: string; title: string; text: string; items: { title: string; text: string }[] }

const LOCAL_CHAPTERS: Chapter[] = [
  {
    id: "run",
    title: "Run",
    text: "Your frameworks stay as they are. Qualnexa finds the tests, builds the command and watches the process.",
    items: [
      { title: "Choose exactly what runs", text: "Everything, a file, a tag, one test or one row of its data." },
      { title: "Follow the log live", text: "Output streams while the run is active and stays afterwards. Stop a run without touching anything else." },
      { title: "Bring your pipelines", text: "GitHub Actions, GitLab CI and Jenkins publish their results next to local runs." },
    ],
  },
  {
    id: "understand",
    title: "Understand",
    text: "Every report becomes the same model, so a Karate suite and a Playwright suite can be read side by side.",
    items: [
      { title: "See what changed", text: "Compare branches and environments test by test, and find what regressed." },
      { title: "Tell flaky from broken", text: "Each test keeps its own timeline, with the runs where it changed its mind." },
      { title: "Get the failure explained", text: "AI agents read the error, the test code and the history, then propose a cause and a fix." },
    ],
  },
  {
    id: "own",
    title: "Own it",
    text: "It runs where your code is. Results, logs and settings stay in your own database, with secrets encrypted.",
    items: [
      { title: "Your team", text: "Sign in with Google, GitHub or email. Administrators invite people and manage roles." },
      { title: "Your alerts", text: "Slack, Microsoft Teams or email when a run fails, a test regresses or the pass rate drops." },
      { title: "Your AI provider", text: "Claude, OpenAI, Gemini, Azure and others, or an open model on your own machine." },
    ],
  },
];

/** Published for a team, tests run in CI and Qualnexa receives their results. */
const HOSTED_CHAPTERS: Chapter[] = [
  {
    id: "connect",
    title: "Connect",
    text: "Your tests keep running where they run today. One step at the end of the pipeline sends the results here.",
    items: [
      { title: "Bring your pipelines", text: "GitHub Actions, GitLab CI and Jenkins, with a ready-made step to copy." },
      { title: "Keep your reports", text: "JUnit XML, Allure, Cucumber JSON and Playwright JSON are read as they are." },
      { title: "Go back to the source", text: "Every run keeps its branch, its commit and a link to the pipeline that produced it." },
    ],
  },
  {
    id: "understand",
    title: "Understand",
    text: "Every report becomes the same model, so a Karate suite and a Playwright suite can be read side by side.",
    items: [
      { title: "See what changed", text: "Compare branches and environments test by test, and find what regressed." },
      { title: "Tell flaky from broken", text: "Each test keeps its own timeline, with the runs where it changed its mind." },
      { title: "Get the failure explained", text: "With an AI provider connected, agents read the error and the history, then propose a cause and a fix." },
    ],
  },
  {
    id: "team",
    title: "Share",
    text: "One private space for the team, open from any browser. Only invited people can enter.",
    items: [
      { title: "Your team", text: "Administrators invite people and choose what each one can manage." },
      { title: "Your alerts", text: "Slack, Microsoft Teams or email when a run fails, a test regresses or the pass rate drops." },
      { title: "Your AI provider", text: "Claude, OpenAI, Gemini, Azure and others, with your own key, stored encrypted." },
    ],
  },
];

const CHAPTERS = HOSTED ? HOSTED_CHAPTERS : LOCAL_CHAPTERS;

const COPY = HOSTED
  ? {
      title: "All your test automation, understood in one place.",
      intro: "Qualnexa sits on top of the frameworks your teams already use. Your pipelines send their results, and you learn whether quality is getting better.",
      first: { lead: "Works with your frameworks:", rest: `${[...ADAPTERS, "Cypress", "Selenium", "JUnit", "TestNG"].join(", ")}.` },
      second: { lead: "Reads what they already write:", rest: "JUnit XML, Allure, Cucumber JSON and Playwright JSON." },
      closing: "Connect the first pipeline and see its results here.",
    }
  : {
      title: "All your test automation, run and understood in one place.",
      intro: "Qualnexa sits on top of the frameworks your teams already use. Run them from one screen, follow them live, and learn whether quality is getting better.",
      first: { lead: "Finds and runs the tests by itself:", rest: `${ADAPTERS.join(", ")}.` },
      second: { lead: "Runs with your own command", rest: `and reads its JUnit XML: ${VIA_COMMAND.join(", ")}.` },
      closing: "Bring the first project and see its tests in a minute.",
    };

function Cta({ ctas, dark = false }: { ctas: LandingCtas; dark?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <a href={ctas.primary.href} className={`group inline-flex h-11 items-center gap-2 rounded-control px-5 text-[14px] font-semibold transition-colors ${dark ? "bg-white text-[#101824] hover:bg-[#dfe6f0]" : "bg-[var(--accent-fill)] text-white hover:bg-[var(--accent-fill-hover)]"}`}>{ctas.primary.label}<ArrowRight size={15} className="transition-transform duration-200 group-hover:translate-x-0.5" /></a>
      {ctas.secondary && <a href={ctas.secondary.href} className={`inline-flex h-11 items-center rounded-control border px-5 text-[14px] font-semibold transition-colors ${dark ? "border-white/25 text-white hover:bg-white/10" : "border-[var(--hairline-strong)] bg-[var(--surface)] hover:bg-[var(--fill-tertiary)]"}`}>{ctas.secondary.label}</a>}
    </div>
  );
}

/** In-page anchors must not replace the hash: the hash is the app's router. */
function JumpLink({ id, children }: { id: string; children: ReactNode }) {
  function jump(event: MouseEvent) {
    event.preventDefault();
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }
  return <a href={`#${id}`} onClick={jump} className="transition-colors hover:text-[var(--text-primary)]">{children}</a>;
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
    <div className="min-h-screen overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-[var(--hairline)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
          <a href="#/" className="flex items-center gap-2.5 text-[15px] font-semibold"><Logo />Qualnexa</a>
          <nav aria-label="Sections" className="hidden gap-5 text-[13px] text-[var(--text-tertiary)] md:flex">{CHAPTERS.map((chapter) => <JumpLink key={chapter.id} id={chapter.id}>{chapter.title}</JumpLink>)}</nav>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} className="qn-btn qn-btn-ghost qn-btn-icon">{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</button>
            <a href="#/login" className="qn-btn qn-btn-secondary">Sign in</a>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-14 sm:pt-20">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14">
          <div className="qn-page">
            <h1 className="text-[38px] font-semibold leading-[1.06] tracking-[-0.03em] sm:text-[50px]">{COPY.title}</h1>
            <p className="mt-5 max-w-xl text-[16px] leading-7 text-[var(--text-tertiary)]">{COPY.intro}</p>
            <div className="mt-8"><Cta ctas={ctas} />{ctas.note && <p className="mt-3 text-[13px] text-[var(--text-quaternary)]">{ctas.note}</p>}</div>
          </div>
          <div className="animate-fade-in"><PipelineIllustration /></div>
          </div>
          <div className="mt-14 grid border-t border-[var(--hairline-strong)] pt-6 gap-5 text-[14px] leading-6 md:grid-cols-2 md:gap-12">
            <p className="text-[var(--text-tertiary)]"><b className="font-semibold text-[var(--text-primary)]">{COPY.first.lead}</b> {COPY.first.rest}</p>
            <p className="text-[var(--text-tertiary)]"><b className="font-semibold text-[var(--text-primary)]">{COPY.second.lead}</b> {COPY.second.rest}</p>
          </div>
        </section>

        {CHAPTERS.map((chapter) => (
          <section key={chapter.id} id={chapter.id} className="scroll-mt-14 border-t border-[var(--hairline)] even:bg-[var(--surface)]">
            <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-16 lg:py-24">
              <div className="qn-in-view self-start lg:sticky lg:top-24">
                <h2 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] sm:text-[36px]">{chapter.title}</h2>
                <p className="mt-3 max-w-sm text-[15px] leading-7 text-[var(--text-tertiary)]">{chapter.text}</p>
              </div>
              <dl className="divide-y divide-[var(--hairline-strong)] border-y border-[var(--hairline-strong)]">
                {chapter.items.map((item) => <div key={item.title} className="qn-in-view py-6"><dt className="text-[18px] font-semibold tracking-[-0.01em]">{item.title}</dt><dd className="mt-1.5 max-w-lg text-[14.5px] leading-6 text-[var(--text-tertiary)]">{item.text}</dd></div>)}
              </dl>
            </div>
          </section>
        ))}

        <section className="bg-[#101824] text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-8 px-5 py-16">
            <h2 className="max-w-lg text-[28px] font-semibold leading-tight tracking-[-0.025em] sm:text-[34px]">{COPY.closing}</h2>
            <Cta ctas={ctas} dark />
          </div>
        </section>
      </main>
    </div>
  );
}
