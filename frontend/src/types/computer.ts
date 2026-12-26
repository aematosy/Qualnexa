export interface FoundProject { id: string; name: string; path: string; frameworks: string[] }

/** A computer connected to a published Qualnexa. */
export interface Computer {
  id: string;
  name: string;
  platform: string;
  membersCanRun: boolean;
  online: boolean;
  projects: { id: string; name: string }[];
  /** In its authorized folders, not shared yet. */
  found: FoundProject[];
  /** It can open its file explorer to choose a folder. */
  choosesFolders: boolean;
  choosing?: { id: string; status: "OPEN" | "ADDED" | "SEVERAL" | "CANCELLED" | "FAILED"; projectId?: string; message?: string };
}
