import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { ArrowRight, Moon, Sun } from "lucide-react";

import type { AuthProviders } from "../../types/auth";
import { HOSTED } from "../../lib/platform";
import { landingCtas, type LandingCtas } from "../../lib/public-route";
import { useTheme } from "../../theme";
import { Logo, Wordmark } from "../shell/Logo";
import { AlertVisual, ConnectVisual, TimelineVisual } from "./ChapterVisuals";
import { HeroBoard } from "./HeroBoard";
import "./landing.css";

/** Frameworks with their own adapter (discovery, command, results). */
const ADAPTERS = ["Playwright", "Cypress", "Selenium", "REST Assured", "Appium", "Serenity BDD", "Karate", "Cucumber", "Pytest", "WebdriverIO", "JUnit", "TestNG"];
/** Run with the command that the project has, or the one that is configured; results are read from JUnit XML. */
const VIA_COMMAND = ["Robot Framework", "Behave", ".NET", "Go", "Ruby", "PHP", "npm scripts", "any other command"];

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
    text: "Open from any browser. Everyone has their own projects, and shares them only with who they invite.",
    items: [
      { title: "Your team", text: "Invite people to your projects and choose what each one can manage." },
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
      first: { lead: "Works with your frameworks:", rest: `${ADAPTERS.join(", ")}.` },
      second: { lead: "Reads what they already write:", rest: "JUnit XML, Allure, Cucumber JSON and Playwright JSON." },
      closing: "Connect the first pipeline and see its results here.",
    }
  : {
      title: "All your test automation, run and understood in one place.",
      intro: "Qualnexa sits on top of the frameworks your teams already use. Run them from one screen, follow them live, and learn whether quality is getting better.",
      first: { lead: "Finds and runs the tests by itself:", rest: `${ADAPTERS.join(", ")}.` },
      second: { lead: "Runs with the command of the project", rest: `and reads its JUnit XML: ${VIA_COMMAND.join(", ")}.` },
      closing: "Bring the first project and see its tests in a minute.",
    };

const BELT = [...ADAPTERS, "Maven", "Gradle"];

/** What accompanies each chapter, in the same order. */
const VISUALS = [<ConnectVisual key="connect" hosted={HOSTED} />, <TimelineVisual key="timeline" />, <AlertVisual key="alert" />];

const wait = (milliseconds: number) => ({ "--wait": `${milliseconds}ms` }) as CSSProperties;

function Cta({ ctas }: { ctas: LandingCtas }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a href={ctas.primary.href} className="ql-cta ql-cta-main">{ctas.primary.label}<ArrowRight size={18} /></a>
      {ctas.secondary && <a href={ctas.secondary.href} className="ql-cta ql-cta-quiet">{ctas.secondary.label}</a>}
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
  return <a href={`#${id}`} onClick={jump} className="transition-colors hover:text-white">{children}</a>;
}

/**
 * Tells its content when it is on screen: `data-seen` stays from the first
 * time (texts appear once) and `data-live` follows it (loops rest outside).
 */
function OnScreen({ children, id, className }: { children: ReactNode; id?: string; className: string }) {
  const element = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const [live, setLive] = useState(true);

  useEffect(() => {
    if (!element.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      const visible = entry?.isIntersecting ?? false;
      setLive(visible);
      if (visible) setSeen(true);
    }, { rootMargin: "0px 0px -12% 0px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);

  return <section ref={element} id={id} data-seen={seen} data-live={live} className={className}>{children}</section>;
}

function Title({ text }: { text: string }) {
  return (
    <h1 className="ql-display">
      {text.split(" ").map((word, index) => <span key={index}><span className="ql-word"><span style={{ animationDelay: `${80 + index * 70}ms` }}>{word}</span></span>{" "}</span>)}
    </h1>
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
    <div className="ql min-h-screen">
      <header className="on-night sticky top-0 z-30 border-b border-white/10 bg-[#0a1120] text-white">
        <div className="ql-wrap ql-bar">
          <a href="#/" className="flex items-center gap-2.5 text-[1.12em]"><Logo size={34} /><Wordmark /></a>
          <nav aria-label="Sections" className="hidden gap-[1.8em] text-[#a9b8d3] md:flex">{CHAPTERS.map((chapter) => <JumpLink key={chapter.id} id={chapter.id}>{chapter.title}</JumpLink>)}</nav>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} className="grid size-11 place-items-center rounded-control text-[#a9b8d3] transition-colors hover:bg-white/10 hover:text-white">{theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}</button>
            <a href="#/login" className="inline-flex min-h-11 items-center rounded-control border border-white/25 px-[1.1em] py-[0.5em] transition-colors hover:bg-white/10">Sign in</a>
          </div>
        </div>
      </header>

      <main>
        <OnScreen className="on-night ql-night">
          <div className="ql-wrap ql-hero">
            <div>
              <Title text={COPY.title} />
              <p className="ql-lead ql-late mt-[1.3em] max-w-[36em] text-[#b9c8e0]" style={{ animationDelay: "620ms" }}>{COPY.intro}</p>
              <div className="ql-late mt-[clamp(26px,3vw,52px)]" style={{ animationDelay: "760ms" }}>
                <Cta ctas={ctas} />
                {ctas.note && <p className="ql-small mt-4 text-[#93a5c4]">{ctas.note}</p>}
              </div>
            </div>
            <HeroBoard />
          </div>
        </OnScreen>

        <div className="ql-belt">
          {[false, true].map((copy) => <ul key={String(copy)} aria-hidden={copy || undefined} aria-label={copy ? undefined : "Frameworks"}>{BELT.map((name) => <li key={name}>{name}</li>)}</ul>)}
        </div>

        <OnScreen className="ql-wrap py-[clamp(36px,4vw,80px)]">
          <div className="grid gap-x-[clamp(32px,6vw,140px)] gap-y-6 md:grid-cols-2">
            {[COPY.first, COPY.second].map((fact, index) => <p key={fact.lead} className="ql-body ql-reveal text-[var(--text-tertiary)]" style={wait(index * 110)}><b className="font-semibold text-[var(--text-primary)]">{fact.lead}</b> {fact.rest}</p>)}
          </div>
        </OnScreen>

        {CHAPTERS.map((chapter, index) => (
          <OnScreen key={chapter.id} id={chapter.id} className={`ql-chapter ${index % 2 === 0 ? "bg-[var(--surface)]" : ""}`}>
            <div className="ql-wrap ql-split" data-flip={index % 2 === 1}>
              <div>
                <h2 className="ql-heading ql-reveal">{chapter.title}</h2>
                <p className="ql-lead ql-reveal mt-[0.9em] max-w-[34em] text-[var(--text-tertiary)]" style={wait(40)}>{chapter.text}</p>
                <dl className="ql-list mt-[clamp(28px,3vw,56px)]">
                  {chapter.items.map((item, position) => <div key={item.title} className="ql-reveal" style={wait(80 + position * 50)}><dt className="ql-item">{item.title}</dt><dd className="ql-body mt-1.5 max-w-[42em] text-[var(--text-tertiary)]">{item.text}</dd></div>)}
                </dl>
              </div>
              <div className="ql-reveal" style={wait(60)}>{VISUALS[index]}</div>
            </div>
          </OnScreen>
        ))}

        <OnScreen className="on-night ql-night">
          <div className="ql-wrap flex flex-col items-start gap-[clamp(28px,3.4vw,64px)] py-[clamp(80px,11vw,220px)]">
            <h2 className="ql-display ql-reveal max-w-[13em]">{COPY.closing}</h2>
            <div className="ql-reveal" style={wait(140)}><Cta ctas={ctas} /></div>
          </div>
        </OnScreen>
      </main>
    </div>
  );
}
