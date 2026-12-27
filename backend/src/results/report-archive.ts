import type { Readable } from "node:stream";

import unzipper from "unzipper";

import { readKarateFeature, type KarateFeature } from "./karate-report.js";
import { readSerenityOutcome } from "./serenity-report.js";

const HTML = /\.html?$/i;
/** Pages of a report are read whole: a file that grows beyond this when expanded is refused. */
export const MAX_PAGE_BYTES = 40 * 1024 * 1024;
const MAX_DETAIL_FILES = 2_000;

export interface ReportEntry {
  /** Bytes once expanded, as the archive declares. */
  sizeBytes: number;
  open: () => Readable;
}

/** Report tools start at `index.html`; the others are entry pages of tools that do not write one. */
const ENTRY_PAGES = ["index.html", "karate-summary.html", "report.html", "overview-features.html"];

/** The page where a report starts: the least nested one, and among those the best known name. */
export function reportEntryPage(paths: readonly string[]): string | undefined {
  const rank = (path: string) => {
    const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
    const known = ENTRY_PAGES.indexOf(name);
    return known < 0 ? ENTRY_PAGES.length : known;
  };
  const depth = (path: string) => path.split("/").length;
  return paths.filter((path) => HTML.test(path)).sort((left, right) =>
    depth(left) - depth(right) || rank(left) - rank(right) || left.localeCompare(right))[0];
}

/** Files of a zip by their path. Nothing is written to disk, so a hostile path is only a name. */
export async function openReportArchive(file: string): Promise<Map<string, ReportEntry>> {
  const directory = await unzipper.Open.file(file);
  const entries = new Map<string, ReportEntry>();
  for (const entry of directory.files) {
    const path = entry.path.replaceAll("\\", "/").replace(/^(\.?\/)+/, "");
    if (entry.type === "Directory" || path.startsWith("__MACOSX/")) continue;
    entries.set(path, { sizeBytes: entry.uncompressedSize, open: () => entry.stream() });
  }
  return entries;
}

/** Reads a stream whole, never more than `limit` bytes whatever its header says. */
export async function readWithin(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += (chunk as Buffer).length;
    if (size > limit) {
      stream.destroy();
      throw new Error("The file is too large.");
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

export interface PublishedReport {
  hasReport: boolean;
  /** The steps of each scenario, in the shape that Karate gives them. */
  karate: KarateFeature[];
}

/** What a published archive holds. One that cannot be read is kept as a plain file. */
export async function inspectReportArchive(file: string): Promise<PublishedReport> {
  const karate: KarateFeature[] = [];
  let entries: Map<string, ReportEntry>;
  try {
    entries = await openReportArchive(file);
  } catch {
    return { hasReport: false, karate };
  }

  // The pages of Karate, and the scenarios of Serenity.
  const pages = [...entries].filter(([path]) => /(^|\/)feature-html\/[^/]+\.html$|(^|\/)[0-9a-f]{64}\.json$/.test(path)).slice(0, MAX_DETAIL_FILES);
  let budget = MAX_PAGE_BYTES * 2;
  for (const [path, entry] of pages) {
    try {
      const page = await readWithin(entry.open(), Math.min(MAX_PAGE_BYTES, budget));
      budget -= page.length;
      const feature = (path.endsWith(".json") ? readSerenityOutcome : readKarateFeature)(page.toString("utf8"));
      if (feature) karate.push(feature);
    } catch {
      // The report still opens; only the detail of this feature is missing.
    }
  }
  return { hasReport: reportEntryPage([...entries.keys()]) !== undefined, karate };
}
