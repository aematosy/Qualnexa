import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, Download, Folder, HardDrive, Home, Monitor } from "lucide-react";

import { Alert, Dialog, EmptyState, RowsSkeleton } from "./ui";

interface DirectoryItem {
  name: string;
  path: string;
  kind?: string;
}

interface Listing {
  currentPath: string;
  parentPath: string | null;
  directories: DirectoryItem[];
}

const ICONS: Record<string, ReactNode> = {
  home: <Home size={16} />,
  desktop: <Monitor size={16} />,
  documents: <Folder size={16} />,
  downloads: <Download size={16} />,
  directory: <Folder size={16} />,
};

/** Browses the folders of the machine where the backend runs. */
export function DirectoryBrowserDialog({ initialPath, onClose, onSelect }: { initialPath?: string; onClose: () => void; onSelect: (path: string) => void }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [roots, setRoots] = useState<DirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(async (path: string | null): Promise<boolean> => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(path === null ? "/api/filesystem/roots" : `/api/filesystem/directories?path=${encodeURIComponent(path)}`);
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "This folder cannot be opened.");
      }
      if (path === null) {
        setRoots((await response.json()) as DirectoryItem[]);
        setListing(null);
      } else {
        setListing((await response.json()) as Listing);
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This folder cannot be opened.");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // A path typed by hand may not exist: start from the machine's folders instead of a dead end.
  useEffect(() => {
    void open(initialPath ?? null).then(async (opened) => {
      if (opened || !initialPath) return;
      await open(null);
      setError(`${initialPath} cannot be opened. Choose a folder from here.`);
    });
  }, [open, initialPath]);

  const items = listing ? listing.directories : roots;

  return (
    <Dialog title="Choose the project folder" onClose={onClose} width="max-w-xl" flush
      footer={(
        <>
          <button type="button" onClick={onClose} className="qn-btn qn-btn-secondary">Cancel</button>
          <button type="button" disabled={!listing || loading} onClick={() => { if (listing) onSelect(listing.currentPath); }} className="qn-btn qn-btn-primary">Use this folder</button>
        </>
      )}>
      <div className="sticky top-0 z-[1] flex items-center gap-2 border-b border-[var(--hairline)] bg-[var(--surface)] px-3 py-2">
        <button type="button" aria-label="Go up" disabled={loading || (!listing && !error)} onClick={() => void open(listing?.parentPath ?? null)} className="qn-btn qn-btn-ghost qn-btn-icon"><ChevronLeft size={16} /></button>
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]" title={listing?.currentPath}>{listing?.currentPath ?? "This machine"}</span>
      </div>
      <div className="min-h-[300px]">
        {error && <Alert className="m-3">{error}</Alert>}
        {loading && items.length === 0 ? <RowsSkeleton /> : items.length === 0 ? !error && <EmptyState title="No folders inside">You can use this folder.</EmptyState> : (
          <ul className={`p-1.5 transition-opacity ${loading ? "opacity-50" : ""}`}>
            {items.map((item) => (
              <li key={item.path}>
                <button type="button" onClick={() => void open(item.path)} className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--fill-tertiary)]">
                  <span className="text-[var(--text-quaternary)]">{listing ? ICONS.directory : ICONS[item.kind ?? ""] ?? <HardDrive size={16} />}</span>
                  <span className="truncate">{item.name}</span>
                  {!listing && <span className="ml-auto truncate font-mono text-[11.5px] text-[var(--text-quaternary)]">{item.path}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
