import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** Tools that Qualnexa downloads, shared by everything of it on this computer. Configurable with QUALNEXA_TOOLS_DIR. */
export function toolsDirectory(): string {
  const configured = process.env.QUALNEXA_TOOLS_DIR?.trim();
  return configured ? resolve(configured) : join(homedir(), ".qualnexa", "tools");
}

/** QUALNEXA_AUTO_TOOLS=false: only what is already installed is used. */
export const toolsAreInstalled = (): boolean => process.env.QUALNEXA_AUTO_TOOLS?.trim().toLowerCase() !== "false";
