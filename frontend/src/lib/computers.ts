import type { Computer } from "../types/computer";

const SYSTEMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };
const MINUTE = 60_000;

export function systemOf({ platform, arch }: { platform: string; arch?: string }): string {
  return [SYSTEMS[platform] ?? platform, arch?.replace("arm64", "ARM64")].filter(Boolean).join(" ");
}

export function lastSeen({ status, lastSeenAt }: Pick<Computer, "status" | "lastSeenAt">, now = Date.now()): string {
  if (status === "ONLINE" || status === "ERROR") return "Now";
  if (!lastSeenAt) return "–";
  const minutes = Math.floor((now - Date.parse(lastSeenAt)) / MINUTE);
  if (minutes < 1) return "Less than a minute ago";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return new Date(lastSeenAt).toLocaleDateString();
}
