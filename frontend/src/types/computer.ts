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
}
