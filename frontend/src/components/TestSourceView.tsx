import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  Check,
  Copy,
  Database,
  FileCode2,
  Loader2,
  Play,
  TriangleAlert,
} from "lucide-react";

import {
  highlight,
  type HighlightLanguage,
  type TokenKind,
} from "../lib/syntax-highlight";

/** GET /api/projects/:id/tests/source */
interface ExamplesRow {
  line?: number;
  values: string[];
}

interface ExamplesTable {
  line: number;
  name?: string;
  header: string[];
  rows: ExamplesRow[];
  origin: "inline" | "file";
  dataFile?: string;
}

interface TestSource {
  path: string;
  language: HighlightLanguage;
  startLine: number;
  endLine: number;
  code: string;
  background?: { startLine: number; code: string };
  examples: ExamplesTable[];
}

const TOKEN_CLASS: Record<TokenKind, string> = {
  keyword: "text-[#0a84ff] dark:text-[#5ac8fa] font-semibold",
  string: "text-[#248a3d] dark:text-[#7ee787]",
  comment: "text-[var(--text-quaternary)] italic",
  tag: "text-[#af52de] dark:text-[#d2a8ff]",
  param: "text-[#c2410c] dark:text-[#ffb86c]",
  table: "text-[var(--text-quinary)]",
  number: "text-[#b45309] dark:text-[#f2cc60]",
  decorator: "text-[#af52de] dark:text-[#d2a8ff]",
  plain: "",
};

const LANGUAGE_LABEL: Record<HighlightLanguage, string> = {
  gherkin: "Gherkin",
  typescript: "TypeScript",
  javascript: "JavaScript",
  python: "Python",
  text: "Source",
};

function CodeBlock({ code, language, startLine, muted = false }: { code: string; language: HighlightLanguage; startLine: number; muted?: boolean }) {
  const lines = useMemo(() => highlight(code, language), [code, language]);

  return (
    <pre className={`overflow-x-auto rounded-[14px] border border-[var(--hairline)] bg-[var(--fill-quaternary)] py-3 font-mono text-[12px] leading-[1.65] ${muted ? "opacity-70" : ""}`}>
      {lines.map((tokens, index) => (
        <div key={index} className="flex">
          <span className="w-12 shrink-0 select-none pr-3 text-right tabular-nums text-[var(--text-quinary)]">{startLine + index}</span>
          <code className="whitespace-pre pr-4">
            {tokens.map((token, tokenIndex) => (
              <span key={tokenIndex} className={TOKEN_CLASS[token.kind]}>{token.text}</span>
            ))}
            {tokens.length === 0 && " "}
          </code>
        </div>
      ))}
    </pre>
  );
}

function ExamplesPanel({ table, onRunRows }: { table: ExamplesTable; onRunRows: (lines: number[]) => void }) {
  const selectable = table.origin === "inline" && table.rows.every((row) => row.line !== undefined);
  const [selected, setSelected] = useState<number[]>([]);
  const allLines = table.rows.flatMap((row) => (row.line !== undefined ? [row.line] : []));
  const shown = table.rows.slice(0, 50);

  function toggle(line: number) {
    setSelected((current) => (current.includes(line) ? current.filter((item) => item !== line) : [...current, line]));
  }

  return (
    <div className="rounded-[16px] border border-[var(--hairline)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-[12px] font-semibold">
          <Database size={14} className="text-[var(--accent-strong)]" />
          Prepare data
          <span className="font-normal text-[var(--text-quaternary)]">
            {table.name ? `${table.name} · ` : ""}{table.rows.length} row{table.rows.length === 1 ? "" : "s"}
            {table.origin === "file" ? ` from ${table.dataFile}` : ` · Examples line ${table.line}`}
          </span>
        </div>
        {selectable && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setSelected(selected.length === allLines.length ? [] : allLines)} className="text-[11.5px] font-semibold text-[var(--accent-strong)] hover:underline">
              {selected.length === allLines.length ? "Clear" : "Select all"}
            </button>
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={() => onRunRows([...selected].sort((left, right) => left - right))}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-strong)] px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-[var(--accent-strong-hover)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play size={12} />
              Run {selected.length || ""} selected row{selected.length === 1 ? "" : "s"}
            </button>
          </div>
        )}
      </div>

      <div className="max-h-[280px] overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-left text-[12px]">
          <thead className="sticky top-0 bg-[var(--surface)]">
            <tr className="text-[10.5px] uppercase tracking-[0.08em] text-[var(--text-quaternary)]">
              {selectable && <th className="w-9 px-3 py-2" />}
              <th className="w-12 px-2 py-2 font-medium">{table.origin === "inline" ? "Line" : "#"}</th>
              {table.header.map((column) => <th key={column} className="px-2 py-2 font-medium normal-case tracking-normal">{column}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => {
              const checked = row.line !== undefined && selected.includes(row.line);

              return (
                <tr
                  key={row.line ?? index}
                  onClick={() => selectable && row.line !== undefined && toggle(row.line)}
                  className={`${selectable ? "cursor-pointer" : ""} ${checked ? "bg-[var(--accent-soft-surface)]" : "hover:bg-[var(--fill-quaternary)]"}`}
                >
                  {selectable && (
                    <td className="border-t border-[var(--hairline)] px-3 py-1.5">
                      <span className={`flex h-4 w-4 items-center justify-center rounded-[5px] border ${checked ? "border-[var(--accent-strong)] bg-[var(--accent-strong)] text-white" : "border-[var(--hairline-heavy)]"}`}>
                        {checked && <Check size={11} strokeWidth={3} />}
                      </span>
                    </td>
                  )}
                  <td className="border-t border-[var(--hairline)] px-2 py-1.5 font-mono text-[11px] tabular-nums text-[var(--text-quaternary)]">{row.line ?? index + 1}</td>
                  {table.header.map((_, column) => (
                    <td key={column} className="border-t border-[var(--hairline)] px-2 py-1.5 font-mono text-[11.5px]">{row.values[column] ?? ""}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!selectable && (
        <p className="border-t border-[var(--hairline)] px-3.5 py-2 text-[11px] text-[var(--text-quaternary)]">
          These rows are loaded from a data file at run time, so they run together. Edit {table.dataFile ?? "the data file"} to change them.
        </p>
      )}
      {table.rows.length > shown.length && (
        <p className="border-t border-[var(--hairline)] px-3.5 py-2 text-[11px] text-[var(--text-quaternary)]">Showing the first {shown.length} of {table.rows.length} rows.</p>
      )}
    </div>
  );
}

/** The source of one test (Gherkin scenario or code), with its Examples data ready to run row by row. */
export function TestSourceView({ projectId, testId, onRunRows }: { projectId: string; testId: string; onRunRows: (lines: number[]) => void }) {
  const [source, setSource] = useState<TestSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tests/source?testId=${encodeURIComponent(testId)}`);
        const body = (await response.json()) as TestSource & { message?: string };

        if (!response.ok) {
          throw new Error(body.message ?? `Unable to load the test source (${response.status}).`);
        }

        if (!cancelled) setSource(body);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Unable to load the test source.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId, testId]);

  if (error) {
    return <div className="flex items-center gap-2 rounded-[14px] border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3.5 py-2.5 text-[12px] text-[var(--badge-red-text)]"><TriangleAlert size={14} />{error}</div>;
  }

  if (!source) {
    return <div className="flex items-center gap-2 px-1 py-3 text-[12px] text-[var(--text-quaternary)]"><Loader2 size={14} className="animate-spin" />Loading source…</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-tertiary)]">
          <FileCode2 size={14} className="text-[var(--accent-strong)]" />
          <span className="rounded-full bg-[var(--fill-tertiary)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]">{LANGUAGE_LABEL[source.language]}</span>
          <span className="font-mono">{source.path}:{source.startLine}–{source.endLine}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(source.code).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      {source.background && (
        <details className="group">
          <summary className="cursor-pointer text-[11.5px] font-medium text-[var(--text-tertiary)]">Background (runs before the scenario)</summary>
          <div className="mt-2"><CodeBlock code={source.background.code} language={source.language} startLine={source.background.startLine} muted /></div>
        </details>
      )}

      <CodeBlock code={source.code} language={source.language} startLine={source.startLine} />

      {source.examples.map((table) => (
        <ExamplesPanel key={table.line} table={table} onRunRows={onRunRows} />
      ))}
    </div>
  );
}
