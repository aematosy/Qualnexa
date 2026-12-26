/**
 * Packages the engine of Qualnexa with the official Node.js, so it runs on a
 * computer without it. One host builds every platform:
 *
 *   node agent/scripts/build-engine.mjs                 the platform of this computer
 *   node agent/scripts/build-engine.mjs --all           the four of them
 *   node agent/scripts/build-engine.mjs darwin-x64 …    the ones written
 *
 * A package only contains what is listed here: nothing is copied from the
 * folder of the project.
 */
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createGzip, gunzipSync } from "node:zlib";

const agent = dirname(dirname(fileURLToPath(import.meta.url)));
const repository = dirname(agent);
const backend = join(repository, "backend");
const cache = join(agent, ".cache");
const output = join(agent, "dist");
const NAME = "qualnexa-engine";

// The tools of the backend: this folder has no dependencies of its own.
const require = createRequire(join(backend, "package.json"));
const { build } = require("esbuild");
const { TarArchive, ZipArchive } = await import(pathToFileURL(join(backend, "node_modules", "archiver", "index.js")).href);

const { version: engineVersion, node } = JSON.parse(readFileSync(join(agent, "engine.json"), "utf8"));
const PLATFORMS = Object.keys(node.sha256);

const sha256 = (content) => createHash("sha256").update(content).digest("hex");

// ---- The engine, the same file for every platform -----------------------------

/** Optional parts of the libraries that the engine never uses. */
const NOT_INCLUDED = ["pg-native", "@aws-sdk/client-s3"];

async function bundle() {
  const { outputFiles, metafile } = await build({
    absWorkingDir: repository,
    entryPoints: ["backend/src/runner/engine.ts"],
    bundle: true, platform: "node", format: "esm", target: `node${node.version.split(".")[0]}`,
    outfile: "engine.mjs", write: false, metafile: true, logLevel: "warning",
    // Libraries written for `require` need it inside a module.
    banner: { js: 'import { createRequire as qualnexaRequire } from "node:module";\nconst require = qualnexaRequire(import.meta.url);' },
    plugins: [{
      name: "not-included",
      setup(plugin) {
        plugin.onResolve({ filter: new RegExp(`^(${NOT_INCLUDED.join("|")})$`) }, ({ path }) => ({ path, namespace: "not-included" }));
        plugin.onLoad({ filter: /.*/, namespace: "not-included" }, ({ path }) => ({ contents: `throw new Error(${JSON.stringify(`${path} is not included in this package.`)});` }));
      },
    }],
  });

  const outside = Object.values(metafile.outputs).flatMap(({ imports }) => imports).filter(({ path, external }) => external && !path.startsWith("node:") && !require("node:module").isBuiltin(path));
  if (outside.length > 0) throw new Error(`Left out of the package: ${outside.map(({ path }) => path).join(", ")}`);

  // The Agent has its own window and its own way to start with the computer.
  const interfaces = Object.keys(metafile.inputs).filter((path) => /runner\/(folder-picker|autostart|setup|main)\.ts$|this-computer/.test(path));
  if (interfaces.length > 0) throw new Error(`Not of the engine: ${interfaces.join(", ")}`);

  const packages = [...new Set(Object.keys(metafile.inputs).flatMap((path) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(path)?.[1] ?? []))].sort();
  return { engine: Buffer.from(outputFiles[0].contents), packages };
}

/** The licences of what is inside, as they ask for. */
function licences(packages) {
  return packages.map((path) => {
    const folder = join(repository, path);
    const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const file = readdirSync(folder).filter((entry) => /^(licen[cs]e|copying)/i.test(entry) && statSync(join(folder, entry)).isFile()).sort()[0];
    return `${name} ${version} (${typeof license === "string" ? license : "see its text"})\n\n${file ? readFileSync(join(folder, file), "utf8").replace(/\r\n/g, "\n").trim() : "It includes no text of its licence."}\n`;
  }).join(`\n${"-".repeat(78)}\n\n`);
}

// ---- Node.js, as published, checked against the hash kept in engine.json -------

async function download(platform) {
  const [os, arch] = platform.split("-");
  const file = `node-v${node.version}-${os === "win32" ? "win" : os}-${arch}.${os === "win32" ? "zip" : "tar.gz"}`;
  const saved = join(cache, file);
  if (!existsSync(saved)) {
    const response = await fetch(`https://nodejs.org/dist/v${node.version}/${file}`);
    if (!response.ok) throw new Error(`nodejs.org answered ${response.status} for ${file}.`);
    mkdirSync(cache, { recursive: true });
    writeFileSync(saved, Buffer.from(await response.arrayBuffer()));
  }
  const content = readFileSync(saved);
  if (sha256(content) !== node.sha256[platform]) {
    rmSync(saved);
    throw new Error(`${file} is not the file that engine.json expects.`);
  }
  return content;
}

/** Reads some files of a .tar.gz. */
function fromTar(content, wanted) {
  const tar = gunzipSync(content);
  const found = {};
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const name = tar.toString("utf8", at, at + 100).split("\0")[0];
    const size = Number.parseInt(tar.toString("ascii", at + 124, at + 136), 8);
    const inside = name.slice(name.indexOf("/") + 1);
    if (wanted.includes(inside)) found[inside] = Buffer.from(tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
}

async function fromZip(content, wanted) {
  const { files } = await require("unzipper").Open.buffer(content);
  const found = {};
  for (const file of files) {
    const inside = file.path.slice(file.path.indexOf("/") + 1);
    if (wanted.includes(inside)) found[inside] = await file.buffer();
  }
  return found;
}

async function nodeFor(platform) {
  const windows = platform.startsWith("win32");
  const program = windows ? "node.exe" : "bin/node";
  const files = await (windows ? fromZip : fromTar)(await download(platform), [program, "LICENSE"]);
  if (!files[program] || !files.LICENSE) throw new Error(`Node.js for ${platform} does not have the expected files.`);
  return { program: files[program], licence: files.LICENSE };
}

// ---- The package ----------------------------------------------------------------

/*
 * The options in NODE_OPTIONS are for the Node.js of a project, not for this
 * one: they are set aside and the engine hands them to the projects. Nothing
 * is added to the PATH, so no project finds the Node.js of Qualnexa.
 *
 * --use-system-ca: a company that inspects its traffic installs its certificate
 * in the system, and the Node.js of nodejs.org only trusts its own list.
 */
const UNIX_LAUNCHER = `#!/bin/sh
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P) || exit 1
if [ -n "\${NODE_OPTIONS+set}" ]; then
  export QUALNEXA_PROJECT_NODE_OPTIONS="$NODE_OPTIONS"
  unset NODE_OPTIONS
fi
exec "$here/runtime/node" --use-system-ca "$here/engine/engine.mjs" "$@"
`;
const WINDOWS_LAUNCHER = `@echo off
setlocal DisableDelayedExpansion
if defined NODE_OPTIONS set "QUALNEXA_PROJECT_NODE_OPTIONS=%NODE_OPTIONS%"
set "NODE_OPTIONS="
"%~dp0runtime\\node.exe" --use-system-ca "%~dp0engine\\engine.mjs" %*
exit /b %ERRORLEVEL%
`.replaceAll("\n", "\r\n");

async function pack(platform, { engine, notices, database }) {
  const [os, arch] = platform.split("-");
  const windows = os === "win32";
  const { program, licence } = await nodeFor(platform);

  const files = [
    { name: windows ? `${NAME}.cmd` : NAME, content: Buffer.from(windows ? WINDOWS_LAUNCHER : UNIX_LAUNCHER), program: true },
    { name: `runtime/${windows ? "node.exe" : "node"}`, content: program, program: true },
    { name: "runtime/LICENSE", content: licence },
    { name: "engine/engine.mjs", content: engine },
    ...database,
    { name: "LICENSES.txt", content: notices },
  ];
  const metadata = {
    name: NAME, version: engineVersion, os, arch, node: node.version,
    files: Object.fromEntries(files.map(({ name, content }) => [name, sha256(content)])),
  };
  files.push({ name: "version.json", content: Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`) });

  const title = `${NAME}-${engineVersion}-${platform}`;
  const folder = join(output, title, NAME);
  rmSync(dirname(folder), { recursive: true, force: true });
  for (const { name, content, program: runs } of files) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content, { mode: runs ? 0o755 : 0o644 });
  }

  // The same content gives the same file: no dates, and always in this order.
  const archive = join(output, `${title}.${windows ? "zip" : "tar.gz"}`);
  const date = new Date("2020-01-01T00:00:00Z");
  const packed = windows ? new ZipArchive({ forceUTC: true, zlib: { level: 6 } }) : new TarArchive();
  for (const { name, content, program: runs } of files) packed.append(content, { name: `${NAME}/${name}`, date, mode: runs ? 0o755 : 0o644 });
  const written = pipeline(...(windows ? [packed] : [packed, createGzip({ level: 6 })]), createWriteStream(archive));
  await Promise.all([packed.finalize(), written]);

  const content = readFileSync(archive);
  const summary = {
    file: relative(output, archive).split(sep).join("/"), os, arch, engineVersion, nodeVersion: node.version,
    sizeBytes: content.length, unpackedBytes: files.reduce((total, file) => total + file.content.length, 0), sha256: sha256(content),
  };
  writeFileSync(`${archive}.json`, `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

const asked = process.argv.slice(2);
const platforms = asked.includes("--all") ? PLATFORMS : asked.length > 0 ? asked : [`${process.platform}-${process.arch}`];
const unknown = platforms.filter((platform) => !PLATFORMS.includes(platform));
if (unknown.length > 0) {
  console.error(`No package for ${unknown.join(", ")}. There are: ${PLATFORMS.join(", ")}.`);
  process.exit(1);
}

const { engine, packages } = await bundle();
// The database of the run in progress, only in memory; it looks for these files next to itself.
const pglite = join(backend, "node_modules", "@electric-sql", "pglite", "dist");
const database = ["initdb.wasm", "pglite.data", "pglite.wasm"].map((name) => ({ name: `engine/${name}`, content: readFileSync(join(pglite, name)) }));
const parts = { engine, database, notices: Buffer.from(licences(packages)) };

const summaries = await Promise.all(platforms.map((platform) => pack(platform, parts)));
console.log(`Engine ${engineVersion}, ${packages.length} libraries, ${(engine.length / 1e6).toFixed(1)} MB, sha256 ${sha256(engine)}`);
for (const { file, os, arch, nodeVersion, sizeBytes, sha256: hash } of summaries) {
  console.log(`BUILT ${file}\n  os ${os} · arch ${arch} · engine ${engineVersion} · node ${nodeVersion} · ${(sizeBytes / 1e6).toFixed(1)} MB\n  sha256 ${hash}`);
}
