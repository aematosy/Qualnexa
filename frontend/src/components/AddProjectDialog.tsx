import { lazy, Suspense, useState, type ReactNode } from "react";
import { FolderArchive, FolderOpen, HardDrive, Loader2, Monitor, Webhook, Workflow } from "lucide-react";

import type { AddProjectRequest } from "../types/project";
import type { GitHubLink } from "../types/github";
import { formatRoute } from "../lib/app-route";
import { HOSTED } from "../lib/platform";
import { AddFromComputer } from "./AddFromComputer";
import { GitHubLinkForm } from "./github/GitHubLinkForm";
import { Alert, Dialog } from "./ui";

const DirectoryBrowserDialog = lazy(async () => ({ default: (await import("./DirectoryBrowserDialog")).DirectoryBrowserDialog }));

type Source = "PATH" | "FOLDER" | "ZIP" | "CI" | "COMPUTER" | "GITHUB";

const CI = { id: "CI" as const, title: "Only results from CI", text: "Tests run in your pipelines", icon: <Webhook size={17} /> };

const SOURCES: { id: Source; title: string; text: string; icon: ReactNode }[] = HOSTED ? [
  { id: "COMPUTER", title: "On my computer", text: "Choose the folder and run them from here", icon: <Monitor size={17} /> },
  { id: "GITHUB", title: "In GitHub Actions", text: "Run them from here, with your computer off", icon: <Workflow size={17} /> },
  CI,
] : [
  { id: "PATH", title: "Folder on this machine", text: "Runs in place, always up to date", icon: <HardDrive size={17} /> },
  { id: "FOLDER", title: "Upload a folder", text: "Qualnexa keeps its own copy", icon: <FolderOpen size={17} /> },
  { id: "ZIP", title: "Upload a ZIP", text: "The whole project, compressed", icon: <FolderArchive size={17} /> },
  CI,
];

function FilePicker({ folder, label, hint, onFiles }: { folder: boolean; label: string; hint: string; onFiles: (files: File[]) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-control border border-dashed border-[var(--hairline-heavy)] px-4 py-5 transition-colors focus-within:border-[var(--accent-fill)] hover:border-[var(--accent-fill)] hover:bg-[var(--accent-soft-surface)]">
      {folder ? <FolderOpen size={20} className="text-[var(--text-tertiary)]" /> : <FolderArchive size={20} className="text-[var(--text-tertiary)]" />}
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{label}</span><span className="block text-[12px] text-[var(--text-quaternary)]">{hint}</span></span>
      <input type="file" className="sr-only" multiple={folder} accept={folder ? undefined : ".zip,application/zip"} onChange={(event) => onFiles(Array.from(event.target.files ?? []))} {...(folder ? { webkitdirectory: "" } : {})} />
    </label>
  );
}

/** Registers a project; stays open with the message if it cannot be analyzed. */
export function AddProjectDialog({ onClose, onSubmit, onAdded }: { onClose: () => void; onSubmit: (request: AddProjectRequest) => Promise<void>; onAdded: (projectId: string) => void }) {
  const [source, setSource] = useState<Source>(HOSTED ? "COMPUTER" : "PATH");
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [folder, setFolder] = useState<File[]>([]);
  const [archive, setArchive] = useState<File | undefined>();
  const [github, setGitHub] = useState<GitHubLink | undefined>();
  const [browsing, setBrowsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = source !== "COMPUTER" && name.trim() !== "" && (source === "CI" || (source === "GITHUB" ? github !== undefined : source === "PATH" ? path.trim() !== "" : source === "ZIP" ? archive !== undefined : folder.length > 0));

  function choosePath(value: string) {
    setPath(value);
    // A sensible first name, never replacing one already written.
    if (name.trim() === "") setName(value.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
  }

  async function submit() {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(source === "CI" || source === "GITHUB" ? { name: name.trim(), sourceType: "CI", github: source === "GITHUB" ? github : undefined } : {
        name: name.trim(),
        sourceType: "LOCAL",
        localMode: source,
        localPath: source === "PATH" ? path.trim() : undefined,
        localArchive: source === "ZIP" ? archive : undefined,
        localFiles: source === "FOLDER" ? folder : undefined,
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The project could not be added.";
      setError(message.startsWith("ENOENT") ? "That folder does not exist on the machine where Qualnexa runs." : message.startsWith("EACCES") || message.startsWith("EPERM") ? "Qualnexa has no permission to read that folder." : message);
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog title="Add project" onClose={() => { if (!saving) onClose(); }} width="max-w-xl"
        footer={(
          <>
            <button type="button" onClick={onClose} disabled={saving} className="qn-btn qn-btn-secondary">Cancel</button>
            {source === "COMPUTER" ? <a href={formatRoute({ view: "SETTINGS", tab: "COMPUTERS" })} className="qn-btn qn-btn-secondary">Manage computers</a> : <button type="submit" form="add-project" disabled={!ready || saving} className="qn-btn qn-btn-primary">{saving && <Loader2 size={14} className="animate-spin" />}{saving ? "Reading the project" : source === "CI" ? "Create project" : "Add project"}</button>}
          </>
        )}>
        <form id="add-project" className="space-y-5" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          {error && <Alert className="">{error}</Alert>}

          <fieldset>
            <legend className="mb-2 text-[13px] font-medium">Where are the tests?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {SOURCES.map((item) => (
                <label key={item.id} className={`flex cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-[var(--accent-soft-border)] ${source === item.id ? "border-[var(--accent-fill)] bg-[var(--accent-soft-surface)]" : "border-[var(--hairline-strong)] hover:bg-[var(--fill-quinary)]"}`}>
                  <input type="radio" name="source" className="sr-only" checked={source === item.id} onChange={() => { setSource(item.id); setError(null); }} />
                  <span className={`mt-0.5 ${source === item.id ? "text-[var(--accent-strong)]" : "text-[var(--text-tertiary)]"}`}>{item.icon}</span>
                  <span><span className="block text-[13px] font-medium">{item.title}</span><span className="block text-[12px] text-[var(--text-tertiary)]">{item.text}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          <div key={source} className="animate-fade-in">
            {source === "PATH" && (
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium">Project folder</span>
                <span className="flex gap-2">
                  <input autoFocus value={path} onChange={(event) => setPath(event.target.value)} onBlur={() => { if (path.trim()) choosePath(path); }} placeholder="/Users/me/projects/checkout-tests" className="qn-input min-w-0 flex-1 font-mono" />
                  <button type="button" onClick={() => setBrowsing(true)} className="qn-btn qn-btn-secondary">Browse</button>
                </span>
              </label>
            )}
            {source === "FOLDER" && <FilePicker folder label={folder.length > 0 ? `${folder.length.toLocaleString("en-US")} files chosen` : "Choose the project folder"} hint="Leave out node_modules and build folders to upload faster" onFiles={setFolder} />}
            {source === "ZIP" && <FilePicker folder={false} label={archive?.name ?? "Choose the ZIP file"} hint="The whole project, with its configuration files" onFiles={(files) => setArchive(files[0])} />}
            {source === "COMPUTER" && <AddFromComputer onAdded={onAdded} />}
            {source === "GITHUB" && <GitHubLinkForm onChange={(link) => { setGitHub(link); if (link) setName((current) => current.trim() ? current : link.repository.split("/")[1] ?? ""); }} />}
            {source === "CI" && <p className="text-[13px] leading-5 text-[var(--text-tertiary)]">Next, Integrations gives you the token and the snippet for GitHub Actions, GitLab CI or Jenkins.</p>}
          </div>

          {source !== "COMPUTER" && <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium">Name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Checkout tests" className="qn-input w-full" />
          </label>}
        </form>
      </Dialog>

      {browsing && (
        <Suspense fallback={null}>
          <DirectoryBrowserDialog initialPath={path.trim() || undefined} onClose={() => setBrowsing(false)} onSelect={(selected) => { choosePath(selected); setBrowsing(false); }} />
        </Suspense>
      )}
    </>
  );
}
