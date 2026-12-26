import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** The browsers that the configuration names; Playwright uses Chromium when it says nothing. */
export async function browsersOf(folder: string, configurations: string[]): Promise<string[]> {
  const text = (await Promise.all(configurations.map((name) => readFile(join(folder, name), "utf8").catch(() => "")))).join("\n");
  return ["chromium", ...(/firefox/i.test(text) ? ["firefox"] : []), ...(/webkit|safari|iphone|ipad/i.test(text) ? ["webkit"] : [])];
}
