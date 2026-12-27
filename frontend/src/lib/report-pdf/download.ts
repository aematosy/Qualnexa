import type { AiAnalysis, BriefingResult, FlakyResult, TriageResult } from "../../types/ai";
import type { DashboardOverview, ProjectHealth, ReportsOverview } from "../../types/analytics";
import type { ExecutionJob, ExecutionTestResult } from "../../types/execution-job";
import { formatRoute } from "../app-route";
import { api } from "../session";
import { testKeyOf } from "../test-key";
import { fileNameOf, reportDocument, type Node, type PdfReport } from "./document";
import interRegular from "./fonts/Inter-Regular.ttf?url";
import interSemiBold from "./fonts/Inter-SemiBold.ttf?url";
import monoRegular from "./fonts/JetBrainsMono-Regular.ttf?url";
import secondRegular from "pdfmake/build/fonts/Roboto/Roboto-Regular.ttf?url";
import secondMedium from "pdfmake/build/fonts/Roboto/Roboto-Medium.ttf?url";

/** What is on screen. The numbers behind it are read when the PDF is made. */
export type PdfSubject =
  | { kind: "briefing"; analysis: AiAnalysis<BriefingResult>; project: ProjectHealth; days: number }
  | { kind: "flaky"; analysis: AiAnalysis<FlakyResult>; project: ProjectHealth; days: number }
  | { kind: "triage"; analysis: AiAnalysis<TriageResult> };

const OUTCOME = { PASSED: "PASS", FLAKY: "PASS", FAILED: "FAIL", SKIPPED: "SKIP" } as const;

async function complete(subject: PdfSubject): Promise<PdfReport> {
  if (subject.kind !== "triage") {
    const query = new URLSearchParams({ projectId: subject.project.projectId, days: String(subject.days), tzOffsetMinutes: String(new Date().getTimezoneOffset()) });
    // The runs that the analyst saw, so that the text and the numbers agree.
    query.set("until", subject.analysis.createdAt);
    const [period, overview] = await Promise.all([
      api<ReportsOverview>(`/api/analytics/reports?${query}`),
      subject.kind === "flaky" ? api<DashboardOverview>(`/api/analytics/dashboard?${new URLSearchParams([...query].filter(([name]) => name !== "projectId"))}`) : undefined,
    ]);
    return { ...subject, period, project: overview?.projects.find((project) => project.projectId === subject.project.projectId) ?? subject.project };
  }

  const job = await api<ExecutionJob>(`/api/executions/jobs/${encodeURIComponent(subject.analysis.subject)}`);
  const findings = subject.analysis.result?.findings ?? [];
  // With several failures there is no single history to show.
  const test = findings.length === 1 ? job.result?.tests.find((item) => item.catalogTestId === findings[0]?.catalogTestId || item.name === findings[0]?.test) : undefined;
  const history = test ? await api<{ entries: { at: string; status: ExecutionTestResult["status"] }[] }>(`/api/analytics/test-history?${new URLSearchParams({ projectId: job.projectId, testKey: testKeyOf(test) })}`).catch(() => ({ entries: [] })) : { entries: [] };
  return {
    ...subject, job,
    history: history.entries.toSorted((left, right) => left.at.localeCompare(right.at)).slice(-26).map((entry) => ({ outcome: OUTCOME[entry.status], at: entry.at })),
    address: `${window.location.origin}/${formatRoute({ view: "RUN", executionId: job.id })}`,
  };
}

const absolute = (path: string) => new URL(path, window.location.href).href;

/** Makes the PDF in the browser, so nothing else is asked of the server. */
export async function downloadPdf(subject: PdfSubject): Promise<void> {
  const [{ default: pdfMake }, report] = await Promise.all([import("pdfmake/build/pdfmake"), complete(subject)]);
  pdfMake.addFonts({
    Inter: { normal: absolute(interRegular), bold: absolute(interSemiBold) },
    Mono: { normal: absolute(monoRegular), bold: absolute(monoRegular) },
    Second: { normal: absolute(secondRegular), bold: absolute(secondMedium) },
  });
  // Only its own fonts: a text of the analysis cannot make it ask for anything else.
  pdfMake.setUrlAccessPolicy((url: string) => new URL(url).origin === window.location.origin);
  const document: Node = reportDocument(report);
  await pdfMake.createPdf(document).download(fileNameOf(report));
}
