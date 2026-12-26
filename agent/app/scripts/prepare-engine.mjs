/**
 * Puts the package of the engine, as it was built and tested, where Tauri takes
 * its resources from. Each file is checked against the hashes of the package.
 *
 *   node scripts/prepare-engine.mjs [platform]   darwin-arm64, darwin-x64, win32-x64 or linux-x64
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = dirname(dirname(fileURLToPath(import.meta.url)));
const agent = dirname(app);
const TARGETS = { "aarch64-apple-darwin": "darwin-arm64", "x86_64-apple-darwin": "darwin-x64", "x86_64-pc-windows-msvc": "win32-x64", "x86_64-unknown-linux-gnu": "linux-x64" };
const platform = process.argv[2] ?? TARGETS[process.env.TAURI_ENV_TARGET_TRIPLE] ?? `${process.platform}-${process.arch}`;
const { version } = JSON.parse(readFileSync(join(agent, "engine.json"), "utf8"));
const from = join(agent, "dist", `qualnexa-engine-${version}-${platform}`, "qualnexa-engine");
const to = join(app, "src-tauri", "engine");

if (!existsSync(from)) throw new Error(`There is no engine ${version} for ${platform}. Build it first: node agent/scripts/build-engine.mjs ${platform}`);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
const { files } = JSON.parse(readFileSync(join(to, "version.json"), "utf8"));
for (const [name, hash] of Object.entries(files)) {
  if (createHash("sha256").update(readFileSync(join(to, name))).digest("hex") !== hash) throw new Error(`${name} is not the file that was built.`);
}
console.log(`Engine ${version} for ${platform}: ${Object.keys(files).length} files, as they were built.`);
