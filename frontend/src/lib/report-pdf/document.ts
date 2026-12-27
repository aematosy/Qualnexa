import type { AiAnalysis, BriefingResult, FlakyResult, Level, TriageResult } from "../../types/ai.ts";
import type { ProjectHealth, ReportsOverview } from "../../types/analytics.ts";
import type { ExecutionJob, ExecutionJobStatus } from "../../types/execution-job.ts";
import { displayTestName } from "../analytics-format.ts";
import { fixSteps } from "../fix-steps.ts";
import { languageOf } from "../text-language.ts";
import { band, bar, COLOR, dayColumns, donut, dot, gauge, LEVEL, logo, strip, type Outcome, type Slice } from "./charts.ts";
import { fillsLines, fontRuns, mono, rich, type Run } from "./text.ts";
import { WORDS, type Words } from "./words.ts";

/** What a PDF is made from: the analysis and the stored results behind it. */
export type PdfReport =
  | { kind: "briefing"; analysis: AiAnalysis<BriefingResult>; project: ProjectHealth; days: number; period: ReportsOverview }
  | { kind: "flaky"; analysis: AiAnalysis<FlakyResult>; project: ProjectHealth; days: number; period: ReportsOverview }
  | { kind: "triage"; analysis: AiAnalysis<TriageResult>; job: ExecutionJob; history: { outcome: Outcome; at: string }[]; address: string };

/** A node of pdfmake. */
export type Node = Record<string, unknown>;

const PAGE = { width: 595.28, height: 841.89, side: 44 };
const WIDTH = PAGE.width - PAGE.side * 2;
/** The titles on the left, their content on the right, in the same columns everywhere. */
const LABEL = 104;
const BODY = WIDTH - LABEL - 16;
const BAND = 172;

const percent = (rate: number) => `${Math.round(rate * 100)}%`;
const rateColor = (rate: number) => LEVEL[rate >= 0.85 ? "LOW" : rate >= 0.65 ? "MEDIUM" : "HIGH"];
function paragraph(text: string, width: number, more: Node = {}): Node {
  const runs = rich(text.trim());
  return { text: runs, alignment: fillsLines(runs, width) ? "justify" : "left", ...more };
}
const plain = (text: string, more: Node = {}): Node => ({ text: fontRuns(text), ...more });
const none = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 };

const outcome = (status: ExecutionJobStatus): Outcome => (status === "PASSED" ? "PASS" : status === "FAILED" ? "FAIL" : status === "ERROR" || status === "TIMEOUT" ? "ERROR" : "SKIP");

function dates(words: Words) {
  const format = (options: Intl.DateTimeFormatOptions) => (value: string) => new Intl.DateTimeFormat(words.locale, options).format(new Date(value));
  const clock = { hour: "numeric", minute: "2-digit" } as const;
  /** A calendar day such as 2026-12-27. */
  const day = (value: string, options: Intl.DateTimeFormatOptions = {}) => format({ day: "numeric", month: "short", timeZone: "UTC", ...options })(`${value}T00:00:00.000Z`);
  return {
    day,
    days: (from: string, to: string) => `${day(from)} – ${day(to, { year: "numeric" })}`,
    /** With its time, so that nobody has to guess which run it is. */
    moment: format({ day: "numeric", month: "short", year: "numeric", ...clock }),
    exact: format({ day: "numeric", month: "short", year: "numeric", ...clock, second: "2-digit" }),
    zone: (value: string) => new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(new Date(value)).find((part) => part.type === "timeZoneName")?.value ?? "",
  };
}

/** `2.5 s`, `42 s`, `1 min 18 s`: always in seconds, to compare them. */
function lasting(ms: number, words: Words): string {
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toLocaleString(words.locale, { maximumFractionDigits: seconds < 10 ? 1 : 0 })} s`;
  const whole = Math.round(seconds);
  return whole % 60 === 0 ? `${whole / 60} min` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

/** The start of the id that Qualnexa shows for a run. */
const shortId = (id: string) => `#${id.slice(0, 8)}`;

/** A title and its content. Each part stays in one page, and the title with the first one. */
function row(label: string, content: Node | Node[], first = false): Node {
  const parts = Array.isArray(content) ? content : [content];
  return {
    table: { dontBreakRows: true, widths: [LABEL, BODY], body: parts.map((part, index) => [index === 0 ? { text: label, style: "label" } : { text: "" }, part]) },
    layout: { ...none, hLineWidth: (line: number) => (line === 0 && !first ? 0.7 : 0), hLineColor: () => COLOR.line, paddingTop: (line: number) => (line > 0 ? 9 : first ? 0 : 13), paddingLeft: (column: number) => (column === 1 ? 16 : 0) },
    margin: [0, first ? 0 : 13, 0, 0],
  };
}

function heading(text: string, note?: string): Node {
  return { columns: [plain(text, { style: "heading", width: "auto" }), ...(note ? [plain(note, { style: "note", width: "*", alignment: "right", margin: [0, 4, 0, 0] })] : [])], columnGap: 12, margin: [0, 24, 0, 10] };
}

/** The main numbers, all of the same size. */
function numbers(cells: { label: string; value: string; note?: string | undefined; color?: string | undefined; meter?: number | undefined }[]): Node {
  const inside = (WIDTH - 1.5 * (cells.length - 1)) / cells.length - 22;
  return {
    unbreakable: true,
    table: {
      widths: cells.map(() => inside),
      body: [cells.map((cell) => ({
        stack: [
          plain(cell.label, { style: "note" }),
          { columns: [...(cell.color && cell.meter === undefined ? [{ svg: dot(cell.color), width: 7, margin: [0, 7.5, 0, 0] }] : []), plain(cell.value, { fontSize: cell.value.length > 15 ? 10.5 : 13, bold: true, color: COLOR.ink, width: "*", margin: [0, cell.value.length > 15 ? 5 : 3, 0, 0] })], columnGap: 6 },
          ...(cell.note ? [plain(cell.note, { style: "note", margin: [0, 2, 0, 0] })] : []),
          ...(cell.meter === undefined ? [] : [{ svg: bar([{ value: cell.meter, color: cell.color ?? COLOR.brand }], 1, inside, 4), margin: [0, 4, 0, 0] }]),
        ],
      }))],
    },
    layout: { ...none, fillColor: () => COLOR.soft, vLineWidth: (line: number, node: { table: { widths: unknown[] } }) => (line > 0 && line < node.table.widths.length ? 1.5 : 0), vLineColor: () => "#ffffff", paddingLeft: () => 12, paddingRight: () => 10, paddingTop: () => 10, paddingBottom: () => 9 },
  };
}

function legend(slices: Slice[], withValue = true): Node {
  return { columns: [...slices.map((slice) => ({ width: "auto", columns: [{ svg: dot(slice.color), width: 7, margin: [0, 2.6, 0, 0] }, { width: "auto", text: [...fontRuns(slice.label), ...(withValue ? [{ text: `  ${slice.value.toLocaleString("en-US")}`, bold: true, color: COLOR.ink }] : [])], fontSize: 8.5, noWrap: true }], columnGap: 5 })), { width: "*", text: "" }], columnGap: 16 };
}

function donutCard(title: string, slices: Slice[], main: string, note: string): Node {
  return {
    stack: [
      plain(title, { style: "label" }),
      { columns: [{ svg: donut(slices, main, note), width: 112 }, { width: "*", margin: [0, Math.max(0, 48 - slices.length * 9), 0, 0], stack: slices.map((slice) => ({ columns: [{ svg: dot(slice.color), width: 7, margin: [0, 2.8, 0, 0] }, plain(slice.label, { width: "*", fontSize: 9 }), { text: slice.value.toLocaleString("en-US"), width: "auto", bold: true, color: COLOR.ink, fontSize: 9 }], columnGap: 6, margin: [0, 0, 0, 7] })) }], columnGap: 18, margin: [0, 10, 0, 0] },
    ],
  };
}

const OUTCOMES: [Outcome, string][] = [["PASS", COLOR.passed], ["FAIL", COLOR.failed], ["ERROR", COLOR.warning], ["SKIP", COLOR.other]];

function stripCard(title: string, outcomes: Outcome[], names: Record<Outcome, string>, hint: string, width: number): Node {
  const slices = OUTCOMES.map(([key, color]) => ({ label: names[key], color, value: outcomes.filter((item) => item === key).length })).filter((slice) => slice.value > 0);
  return { stack: [plain(title, { style: "label" }), plain(hint, { style: "note", margin: [0, 2, 0, 9] }), { svg: strip(outcomes, width) }, ...(slices.length > 3 ? [slices.slice(0, 2), slices.slice(2)] : [slices]).map((some, line) => ({ ...legend(some), margin: [0, line === 0 ? 10 : 5, 0, 0] }))] };
}

/** Names on the left and one bar for each. */
function bars(rows: { name: Run[]; note?: string | undefined; parts: { value: number; color: string }[]; value: string }[]): Node {
  const width = 190;
  const max = Math.max(1, ...rows.map((item) => item.parts.reduce((sum, part) => sum + part.value, 0)));
  return {
    table: {
      dontBreakRows: true,
      widths: ["*", width, 52],
      body: rows.map((item) => [
        { stack: [{ text: item.name, color: COLOR.ink }, ...(item.note ? [plain(item.note, { style: "note", margin: [0, 1, 0, 0] })] : [])] },
        { svg: bar(item.parts, max, width), margin: [0, 2.5, 0, 0] },
        { text: item.value, bold: true, color: COLOR.ink, alignment: "right", fontSize: 9 },
      ]),
    },
    layout: { ...none, hLineWidth: (line: number) => (line > 0 && line < rows.length ? 0.5 : 0), hLineColor: () => COLOR.line, paddingLeft: (column: number) => (column > 0 ? 14 : 0), paddingTop: (line: number) => (line === 0 ? 0 : 6), paddingBottom: () => 6 },
    fontSize: 9,
  };
}

/** One after the other, with its mark on the left. */
function list(items: { mark: Node; content: Node[] }[], markWidth: number): Node[] {
  return items.map((item) => ({
    table: { widths: [markWidth, BODY - markWidth - 10], body: [[item.mark, { stack: item.content }]] },
    layout: { ...none, paddingLeft: (column: number) => (column > 0 ? 10 : 0) },
  }));
}

const bullet: Node = { svg: dot(COLOR.brand).replace("width=\"7\" height=\"7\"", "width=\"5\" height=\"5\""), margin: [0, 5, 0, 0] };
const step = (index: number): Node => ({ text: `${index + 1}`, bold: true, color: COLOR.brand });
const bullets = (items: string[]) => list(items.map((item) => ({ mark: bullet, content: [paragraph(item, BODY - 17)] })), 7);
const steps = (items: string[]) => (items.length === 1 ? paragraph(items[0] as string, BODY) : list(items.map((item, index) => ({ mark: step(index), content: [paragraph(item, BODY - 20)] })), 10));

function levelMark(level: Level, words: Words): Node {
  return { columns: [{ svg: dot(LEVEL[level]), width: 7, margin: [0, 3.6, 0, 0] }, { text: words.level[level], bold: true, color: COLOR.ink, fontSize: 9, width: "auto", margin: [0, 0.8, 0, 0] }], columnGap: 5 };
}

function proof(items: string[]): Node {
  return {
    table: { widths: [BODY - 20], body: items.map((item) => [{ text: mono(item.replaceAll("`", ""), { fontSize: 8.2 }), lineHeight: 1.35, color: COLOR.text }]) },
    layout: { ...none, fillColor: () => COLOR.soft, vLineWidth: (line: number) => (line === 0 ? 2 : 0), vLineColor: () => COLOR.brand, hLineWidth: (line: number) => (line > 0 && line < items.length ? 3 : 0), hLineColor: () => "#ffffff", paddingLeft: () => 10, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 },
  };
}

const small = (text: string, more: Node = {}) => plain(text, { style: "note", ...more });

/** Rows with their titles; it goes to the next page whole. */
function table(widths: (number | string)[], head: Node[], rows: Node[][]): Node {
  return {
    fontSize: 9,
    table: { headerRows: 1, dontBreakRows: true, widths, body: [head, ...rows] },
    layout: { ...none, hLineWidth: (line: number) => (line > 0 && line <= rows.length ? 0.6 : 0), hLineColor: () => COLOR.line, paddingTop: () => 5.5, paddingBottom: () => 5.5, paddingRight: (column: number) => (column < widths.length - 1 ? 12 : 0) },
  };
}

const section = (title: string, note: string | undefined, ...content: Node[]): Node => ({ unbreakable: true, stack: [heading(title, note), ...content] });
const join = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join("  ·  ");

const OUTCOME_COLOR = Object.fromEntries(OUTCOMES) as Record<Outcome, string>;
const FINISHED: ExecutionJobStatus[] = ["PASSED", "FAILED", "ERROR", "TIMEOUT"];

function testSlices(tests: { passed: number; failed: number; skipped: number; flaky?: number }, words: Words): Slice[] {
  return [
    { label: words.passed, value: tests.passed, color: COLOR.passed }, { label: words.failed, value: tests.failed, color: COLOR.failed },
    { label: words.flakyResult, value: tests.flaky ?? 0, color: COLOR.warning }, { label: words.skipped, value: tests.skipped, color: COLOR.other },
  ].filter((slice) => slice.value > 0);
}

function testsDonut(period: ReportsOverview, words: Words): Node | undefined {
  const { kpis } = period;
  const slices = testSlices({ passed: kpis.testsPassed, failed: kpis.testsFailed, skipped: kpis.testsSkipped }, words);
  return slices.length === 0 || kpis.testPassRate === null ? undefined : donutCard(words.testsOf(kpis.runs), slices, percent(kpis.testPassRate), words.passed.toLowerCase());
}

/** With one active day the ring already says it. */
function perDay(period: ReportsOverview, words: Words): Node[] {
  const date = dates(words);
  if (period.daily.filter((day) => day.testsPassed + day.testsFailed > 0).length < 2) return [];
  return [section(words.perDay, date.days(period.period.from, period.period.to),
    { svg: dayColumns(period.daily.map((day) => ({ label: date.day(day.date), passed: day.testsPassed, failed: day.testsFailed })), WIDTH) },
    { ...legend([{ label: words.passed, value: period.kpis.testsPassed, color: COLOR.passed }, { label: words.failed, value: period.kpis.testsFailed, color: COLOR.failed }]), margin: [30, 6, 0, 0] },
  )];
}

/** Which runs these numbers come from, and when each one ran. */
function runsOf(period: ReportsOverview, words: Words): Node[] {
  const all = period.executions;
  const latest = all[0];
  const oldest = all.at(-1);
  if (!latest || !oldest) return [];
  const date = dates(words);
  const shown = all.slice(0, 10);
  const environments = shown.some((run) => run.environment);
  const recent = all.slice(0, 26).map((run) => outcome(run.status)).reverse();
  const right = { alignment: "right" };
  return [section(words.periodRuns, join(shown.length < period.kpis.runs && words.latestOf(shown.length, period.kpis.runs), words.localTime(date.zone(latest.createdAt))),
    ...(all.length > shown.length ? [{ svg: strip(recent, WIDTH), margin: [0, 2, 0, 0] }, small(words.oldest(date.moment((all[recent.length - 1] ?? oldest).createdAt), date.moment(latest.createdAt)), { margin: [0, 6, 0, 8] })] : []),
    table([58, 104, "*", ...(environments ? [70] : []), 50, 62],
      [small(words.run1), small(words.date), small(words.result), ...(environments ? [small(words.environment)] : []), small(words.testsColumn, right), small(words.duration, right)],
      shown.map((run) => {
        const key = outcome(run.status);
        return [
          { text: mono(shortId(run.id), { fontSize: 8 }), margin: [0, 0.6, 0, 0] },
          plain(date.moment(run.startedAt ?? run.createdAt), { color: COLOR.ink }),
          { columns: [{ svg: dot(OUTCOME_COLOR[key]), width: 7, margin: [0, 2.6, 0, 0] }, plain(words.run[key], { color: COLOR.ink })], columnGap: 5 },
          ...(environments ? [plain(run.environment ?? "–")] : []),
          plain(run.tests ? words.of(run.tests.passed, run.tests.total) : "–", right),
          plain(run.durationMs === undefined ? "–" : lasting(run.durationMs, words), right),
        ];
      })),
  )];
}

function failuresOf(period: ReportsOverview, words: Words): Node[] {
  const clusters = period.failureClusters;
  if (clusters.length === 0) return [];
  const date = dates(words);
  const shown = clusters.slice(0, 5);
  return [section(words.failures, clusters.length > shown.length ? words.topOf(shown.length, clusters.length) : undefined,
    table([150, "*", 34, 92], [small(words.test), small(words.message), small(words.times, { alignment: "right" }), small(words.lastTime)], shown.map((cluster) => {
      // What failed in the last one, not the pattern that groups them.
      const message = cluster.sampleMessage.split("\n").find((line) => line.trim() !== "")?.trim() ?? cluster.signature;
      return [
        { stack: cluster.tests.slice(0, 2).map((test) => plain(displayTestName(test.name), { color: COLOR.ink })) },
        { text: mono(message.length > 150 ? `${message.slice(0, 149)}…` : message, { fontSize: 8 }) },
        plain(String(cluster.occurrences), { bold: true, color: COLOR.ink, alignment: "right" }),
        plain(date.moment(cluster.lastSeenAt)),
      ];
    })),
  )];
}

function slowestOf(period: ReportsOverview, words: Words): Node[] {
  return period.slowestTests.length === 0 ? [] : [section(words.slowest, words.average, bars(period.slowestTests.slice(0, 5).map((test) => ({ name: fontRuns(displayTestName(test.name)), parts: [{ value: test.avgDurationMs, color: COLOR.brand }], value: lasting(test.avgDurationMs, words) }))))];
}

/** The parts of the health, as the backend weighs them. */
function healthCard(period: ReportsOverview, passRate: number | null, words: Words): Node {
  const finished = period.executions.filter((run) => FINISHED.includes(run.status));
  const clean = finished.filter((run) => outcome(run.status) !== "ERROR").length;
  const unstable = Math.min(10, period.kpis.unstableTests * 2);
  const rows: [string, string, string][] = [
    ...(period.kpis.testPassRate === null ? [] : [[words.testsPassedRate, percent(period.kpis.testPassRate), words.healthPart(40)] as [string, string, string]]),
    ...(passRate === null ? [] : [[words.runsPassed, percent(passRate), words.healthPart(40)] as [string, string, string]]),
    ...(finished.length === 0 ? [] : [[words.noErrors, percent(clean / finished.length), words.healthPart(20)] as [string, string, string]]),
    ...(unstable === 0 ? [] : [[words.flaky, String(period.kpis.unstableTests), words.minus(unstable)] as [string, string, string]]),
  ];
  return { stack: [plain(words.healthWhy, { style: "label" }), { margin: [0, 8, 0, 0], ...facts(rows.map(([label, value, note]) => [small(label), plain(value, { fontSize: 9, bold: true, color: COLOR.ink, alignment: "right" }), small(note, { alignment: "right" })]), ["*", 30, 58]) }] };
}

function facts(rows: Node[][], widths: (number | string)[]): Node {
  return { table: { widths, body: rows }, layout: { ...none, hLineWidth: (line: number) => (line > 0 && line < rows.length ? 0.5 : 0), hLineColor: () => COLOR.line, paddingTop: () => 5, paddingBottom: () => 5 } };
}

function side(left: Node | undefined, right: Node | undefined): Node[] {
  const width = (WIDTH - 32) / 2;
  const parts = [left, right].filter((part) => part !== undefined);
  return parts.length === 0 ? [] : [{ unbreakable: true, margin: [0, 22, 0, 0], columns: parts.map((part) => ({ width, ...part })), columnGap: 32 }];
}

function briefing(report: Extract<PdfReport, { kind: "briefing" }>, words: Words): Node[] {
  const result = report.analysis.result as BriefingResult;
  const { period } = report;
  const { kpis } = period;
  const { passRate, previousPassRate } = result.facts;
  const date = dates(words);
  const change = passRate === null || previousPassRate === null ? null : Math.round(passRate * 100) - Math.round(previousPassRate * 100);
  const finished = period.executions.filter((run) => FINISHED.includes(run.status));
  const passed = finished.filter((run) => run.status === "PASSED").length;
  const latest = period.executions[0];
  // The days just before these, as many.
  const before = (ago: number) => new Date(Date.parse(period.period.from) - ago * 86_400_000).toISOString().slice(0, 10);
  const point = (item: { title: string; detail: string }, width: number) => [{ text: rich(item.title), bold: true, color: COLOR.ink }, paragraph(item.detail, width, { margin: [0, 2, 0, 0] })];
  return [
    { text: rich(result.headline), style: "lead" },
    paragraph(result.summary, WIDTH, { margin: [0, 8, 0, 18] }),
    numbers([
      ...(latest ? [{ label: words.lastRun, value: words.run[outcome(latest.status)], color: OUTCOME_COLOR[outcome(latest.status)], note: date.moment(latest.startedAt ?? latest.createdAt) }] : []),
      // The list has the last 200: with more, only the rate is exact.
      { label: words.runsPassed, value: passRate === null ? words.noData : period.executions.length === kpis.runs ? words.of(passed, finished.length) : percent(passRate), note: passRate === null ? undefined : period.executions.length === kpis.runs ? percent(passRate) : words.ofRuns(kpis.runs) },
      { label: words.averageTime, value: kpis.avgDurationMs === null ? words.noData : lasting(kpis.avgDurationMs, words), note: words.perRun },
      { label: words.against, value: change === null ? words.noRunsBefore : change === 0 ? words.same : change > 0 ? words.better(change) : words.worse(-change), note: date.days(before(report.days), before(1)) },
    ]),
    ...side(testsDonut(period, words), result.healthScore === null ? undefined : healthCard(period, passRate, words)),
    ...perDay(period, words),
    ...runsOf(period, words),
    { text: "", fontSize: 1, margin: [0, 6, 0, 0] },
    ...(result.risks.length > 0 ? [row(words.risks, list(result.risks.map((risk) => ({ mark: levelMark(risk.severity, words), content: point(risk, BODY - 58) })), 48))] : []),
    ...(result.recommendations.length > 0 ? [row(words.todo, list(result.recommendations.map((item, index) => ({ mark: step(index), content: point(item, BODY - 20) })), 10))] : []),
    ...(result.highlights.length > 0 ? [row(words.highlights, bullets(result.highlights))] : []),
    ...failuresOf(period, words),
    ...slowestOf(period, words),
  ];
}

const testTitle = (name: string, id: string | undefined): Node => ({ stack: [plain(displayTestName(name), { style: "test" }), ...(id ? [{ text: mono(id, { fontSize: 8, color: COLOR.muted }), margin: [0, 3, 0, 0] }] : [])] });
const certainty = (value: number, words: Words) => ({ label: words.certainty, value: percent(value), color: LEVEL[value >= 0.75 ? "LOW" : value >= 0.45 ? "MEDIUM" : "HIGH"], meter: value });

/** Title of one of several tests, never alone at the end of a page. */
function piece(eyebrow: string, title: Node, facts: Node): Node {
  return { unbreakable: true, margin: [0, 26, 0, 0], stack: [{ text: eyebrow, style: "eyebrow" }, { ...title, margin: [0, 5, 0, 10] }, facts] };
}

function flaky(report: Extract<PdfReport, { kind: "flaky" }>, words: Words): Node[] {
  const result = report.analysis.result as FlakyResult;
  const unstable = report.project.unstable.tests;
  return [
    paragraph(result.summary, WIDTH, { style: "lead", alignment: "left" }),
    ...(unstable.length > 0 ? [heading(words.changes, words.runs), bars(unstable.map((test) => ({ name: fontRuns(displayTestName(test.name)), note: `${words.passed}: ${test.passes}  ·  ${words.failed}: ${test.failures}`, parts: [{ value: test.passes, color: COLOR.passed }, { value: test.failures, color: COLOR.failed }], value: String(test.passes + test.failures) }))),
      { ...legend([{ label: words.passed, value: 0, color: COLOR.passed }, { label: words.failed, value: 0, color: COLOR.failed }], false), margin: [0, 8, 0, 0] }] : []),
    ...perDay(report.period, words),
    ...runsOf(report.period, words),
    ...result.tests.flatMap((test, index) => [
      piece(words.unstableOne(index + 1, result.tests.length), testTitle(test.test, test.catalogTestId), numbers([
        { label: words.cause, value: words.unstable[test.likelyCause] ?? test.likelyCause }, certainty(test.confidence, words), { label: words.meanwhile, value: test.quarantine ? words.quarantine : words.keep },
      ])),
      { ...row(words.whyChanges, paragraph(test.explanation, BODY), true), margin: [0, 14, 0, 0] },
      row(words.fix, steps(fixSteps(test.stabilization))),
    ]),
  ];
}

function triage(report: Extract<PdfReport, { kind: "triage" }>, words: Words): Node[] {
  const result = report.analysis.result as TriageResult;
  const { job } = report;
  const tests = job.result;
  const date = dates(words);
  const slices = tests ? testSlices(tests, words) : [];
  const counted = tests ? tests.passed + tests.flaky + tests.failed : 0;
  const causes = new Map<string, number>();
  for (const finding of result.findings) causes.set(finding.verdict, (causes.get(finding.verdict) ?? 0) + 1);
  const about = ([
    [words.run1, shortId(job.id)], [words.executed, job.startedAt && date.exact(job.startedAt)], [words.duration, job.durationMs === undefined ? undefined : lasting(job.durationMs, words)],
    [words.framework, job.frameworks.join(", ")], [words.environment, job.environment], [words.branch, job.ci?.branch], [words.commit, job.ci?.commit?.slice(0, 10)],
  ] as [string, string | undefined][]).flatMap(([label, value]) => (value ? [[small(label), plain(value, { fontSize: 9, color: COLOR.ink })]] : []));
  const oldest = report.history[0];
  const latest = report.history.at(-1);

  return [
    { text: words.what, style: "eyebrow" },
    paragraph(result.summary, WIDTH, { style: "lead", alignment: "left", margin: [0, 5, 0, 0] }),
    ...side(
      slices.length > 0 && counted > 0 ? donutCard(words.testsOfRun, slices, percent(((tests?.passed ?? 0) + (tests?.flaky ?? 0)) / counted), words.passed.toLowerCase()) : undefined,
      { stack: [plain(words.facts, { style: "label" }), { margin: [0, 8, 0, 0], ...facts(about, [72, "*"]) }] },
    ),
    ...(oldest && latest && report.history.length > 1 ? [{ unbreakable: true, margin: [0, 18, 0, 0], ...stripCard(words.testHistory, report.history.map((entry) => entry.outcome), { PASS: words.passed, FAIL: words.failed, ERROR: words.run.ERROR, SKIP: words.skipped }, words.oldest(date.moment(oldest.at), date.moment(latest.at)), WIDTH) }] : []),
    ...(causes.size > 1 && result.findings.length > 2 ? [{ unbreakable: true, stack: [heading(words.causes), bars([...causes].sort((left, right) => right[1] - left[1]).map(([verdict, value]) => ({ name: fontRuns(words.verdict[verdict as keyof Words["verdict"]] ?? verdict), parts: [{ value, color: COLOR.brand }], value: String(value) })))] }] : []),
    ...result.findings.flatMap((finding, index) => {
      const fix = fixSteps(finding.suggestedFix);
      return [
        piece(words.finding(index + 1, result.findings.length), testTitle(finding.test, finding.catalogTestId), numbers([
          { label: words.cause, value: words.verdict[finding.verdict] ?? finding.verdict }, certainty(finding.confidence, words), { label: words.owner, value: words.team[finding.owner] ?? finding.owner },
        ])),
        { ...row(words.why, paragraph(finding.rootCause, BODY), true), margin: [0, 14, 0, 0] },
        ...(fix.length > 0 ? [row(words.fix, steps(fix))] : []),
        ...(finding.evidence.length > 0 ? [row(words.evidence, proof(finding.evidence))] : []),
      ];
    }),
    ...(result.nextSteps.length > 0 ? [row(words.after, bullets(result.nextSteps))] : []),
    { text: [{ text: words.open, link: report.address, color: COLOR.brand, decoration: "underline" }], margin: [0, 20, 0, 0], fontSize: 9 },
  ];
}

function cover(report: PdfReport, words: Words): { title: string; notes: string[]; gauge?: string } {
  const date = dates(words);
  if (report.kind === "triage") {
    const { job } = report;
    const risk = (report.analysis.result as TriageResult).risk;
    return {
      title: job.projectName,
      notes: [join(job.frameworks.join(", "), job.environment), job.startedAt ? `${words.executed}: ${date.moment(job.startedAt)}` : ""],
      gauge: gauge({ value: { LOW: 1 / 3, MEDIUM: 2 / 3, HIGH: 1 }[risk], main: words.level[risk], note: words.releaseRisk, color: LEVEL[risk] }),
    };
  }
  const { project, days, period } = report;
  const latest = period.executions[0];
  const notes = [join(project.frameworks.join(", "), words.lastDays(days), date.days(period.period.from, period.period.to)), latest ? `${words.lastRun}: ${date.moment(latest.startedAt ?? latest.createdAt)}` : ""];
  if (report.kind === "flaky") {
    const { total } = project.unstable;
    const known = Math.max(project.catalogTests, total);
    return { title: project.projectName, notes, gauge: gauge({ value: total / Math.max(known, 1), main: String(total), note: words.unstableCount(project.catalogTests >= total ? known : 0), color: LEVEL.MEDIUM }) };
  }
  const health = (report.analysis.result as BriefingResult).healthScore;
  return { title: project.projectName, notes, ...(health === null ? {} : { gauge: gauge({ value: health / 100, main: String(health), note: words.health, color: rateColor(health / 100) }) }) };
}

export function wordsOf(report: PdfReport): Words {
  return WORDS[languageOf((report.analysis.result as { summary: string }).summary)];
}

/** Short: the project, what it is and its day. */
export function fileNameOf(report: PdfReport): string {
  const project = report.kind === "triage" ? report.job.projectName : report.project.projectName;
  const slug = project.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28).replace(/^-|-$/g, "") || "qualnexa";
  // The day of the person, not the one in UTC.
  const day = new Intl.DateTimeFormat("sv-SE").format(new Date(report.analysis.finishedAt ?? report.analysis.createdAt));
  return `${slug}-${wordsOf(report).file[report.kind]}-${day}.pdf`;
}

/** The whole PDF, as pdfmake reads it. */
export function reportDocument(report: PdfReport): Node {
  const words = wordsOf(report);
  const { title: name, notes, gauge: ring } = cover(report, words);
  const title = name.length > 80 ? `${name.slice(0, 79)}…` : name;
  const kind = words[report.kind];
  const written = dates(words).moment(report.analysis.finishedAt ?? report.analysis.createdAt);
  const body = report.kind === "briefing" ? briefing(report, words) : report.kind === "flaky" ? flaky(report, words) : triage(report, words);
  const size = title.length > 34 ? 18 : title.length > 22 ? 22 : 27;

  return {
    pageSize: "A4",
    pageMargins: [PAGE.side, 58, PAGE.side, 74],
    info: { title: `${title} · ${kind}`, author: "Qualnexa", creator: "Qualnexa" },
    language: words === WORDS.es ? "es" : "en",
    background: (page: number) => (page === 1 ? { svg: band(PAGE.width, BAND) } : null),
    header: (page: number) => (page === 1 ? null : {
      margin: [PAGE.side, 24, PAGE.side, 0],
      columns: [{ svg: logo(13), width: 13 }, plain(title, { width: "*", fontSize: 8.5, bold: true, color: COLOR.ink, margin: [0, 1.5, 0, 0] }), plain(kind, { width: "auto", style: "note", margin: [0, 1.5, 0, 0] })],
      columnGap: 7,
    }),
    footer: (page: number, pages: number) => ({
      margin: [PAGE.side, 12, PAGE.side, 0],
      stack: [
        // Who wrote it, once, at the end.
        page === pages ? plain(words.written(report.analysis.model, written), { style: "note", alignment: "justify" }) : { text: " \n ", style: "note" },
        { margin: [0, 9, 0, 0], columns: [plain(`Qualnexa  ·  ${words.analyzed(written)}`, { style: "note" }), plain(words.page(page, pages), { style: "note", alignment: "right" })] },
      ],
    }),
    content: [
      {
        margin: [0, -30, 0, 0],
        table: {
          widths: ["*", 104], heights: [BAND - 28 + 24],
          body: [[
            { stack: [
              { columns: [{ svg: logo(18, "dark"), width: 18 }, { text: ["Qual", { text: "nexa", color: COLOR.cyan }], color: "#ffffff", bold: true, fontSize: 11, margin: [0, 2, 0, 0] }], columnGap: 8 },
              plain(kind, { color: "#8fb0ff", bold: true, fontSize: 10, margin: [0, title.length > 34 ? 9 : 18, 0, 0] }),
              plain(title, { color: "#ffffff", bold: true, fontSize: size, lineHeight: 1.1, margin: [0, 3, 0, 5] }),
              ...notes.filter(Boolean).map((note, index) => plain(note, { color: index === 0 ? "#b8c4dc" : "#ffffff", fontSize: 9.5, margin: [0, index, 0, 0] })),
            ] },
            ring ? { svg: ring, margin: [0, 13, 0, 0] } : { text: "" },
          ]],
        },
        layout: none,
      },
      ...body,
    ],
    defaultStyle: { font: "Inter", fontSize: 9.8, lineHeight: 1.32, color: COLOR.text },
    styles: {
      lead: { fontSize: 12.5, bold: true, color: COLOR.ink, lineHeight: 1.35 },
      heading: { fontSize: 12.5, bold: true, color: COLOR.ink },
      label: { fontSize: 9.8, bold: true, color: COLOR.ink },
      test: { fontSize: 12, bold: true, color: COLOR.ink },
      eyebrow: { fontSize: 8.5, bold: true, color: COLOR.brand },
      note: { fontSize: 8, color: COLOR.muted, bold: false },
    },
  };
}
