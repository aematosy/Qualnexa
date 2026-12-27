export interface FoundProject { id: string; name: string; path: string; frameworks: string[] }

/** A computer connected to a published Qualnexa. */
export interface Computer {
  id: string;
  name: string;
  platform: string;
  membersCanRun: boolean;
  online: boolean;
  status: "ONLINE" | "OFFLINE" | "REVOKED" | "ERROR";
  /** The four below, of the ones with Qualnexa Agent. `engine`, only while it is there. */
  arch?: string;
  agentVersion?: string;
  engineVersion?: string;
  engine?: "STARTING" | "READY" | "ERROR";
  lastSeenAt?: string;
  projects: { id: string; name: string }[];
  /** In its authorized folders, not shared yet. */
  found: FoundProject[];
  /** It can open its file explorer to choose a folder. */
  choosesFolders: boolean;
  choosing?: { id: string; status: "OPEN" | "ADDED" | "SEVERAL" | "CANCELLED" | "FAILED"; projectId?: string; message?: string };
}

/** What a computer has to run tests, asked to it. */
export interface ComputerTools {
  tools: { id: string; name: string; version?: string; found: boolean; prepared?: boolean }[];
  runtimes: { type: string; version: string; origin: "COMPUTER" | "QUALNEXA"; isDefault: boolean }[];
  /** Versions that can be got for one run. */
  downloadable: Partial<Record<string, string[]>>;
  checkedAt: string;
}
