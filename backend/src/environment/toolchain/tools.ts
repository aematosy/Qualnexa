import { execFile } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import semver from "semver";
import { z } from "zod";

import { toolsDirectory } from "../../config/tools-dir.js";
import { install, requestText, type InstallContext } from "./tool-store.js";

const MAVEN = "3.9.16";
/** Gradle 8 builds older projects too; from Java 25 on, 9 is needed. */
const GRADLE = "8.14.9";
const GRADLE_FOR_NEW_JAVA = "9.9.4";
const UV = "0.14.0";

export const DEFAULT_JAVA = 21;
const LONG_TERM_JAVA = [8, 11, 17, 21, 25];
/** An organization that inspects its traffic adds one or two, not a whole list. */
const MAX_CERTIFICATES = 10;

const isWindows = process.platform === "win32";
const isMac = process.platform === "darwin";
const run = promisify(execFile);

/** Alpine and the like, which need their own builds. */
const isMusl = (): boolean => process.platform === "linux" && !(process.report.getReport() as { header?: { glibcVersionRuntime?: string } }).header?.glibcVersionRuntime;

const firstWord = (text: string): string => text.trim().split(/\s+/)[0] ?? "";

const assets = z.array(z.object({
  release_name: z.string(),
  binary: z.object({ package: z.object({ link: z.url({ protocol: /^https$/ }), checksum: z.string() }) }),
}));

/** Home of a downloaded JDK, whose folder is different on macOS. */
export const jdkHomeOf = (folder: string): string => isMac && existsSync(join(folder, "Contents", "Home")) ? join(folder, "Contents", "Home") : folder;

/** Eclipse Temurin. A version that does not exist for this computer is replaced by the next long-term one. */
export async function installJava(major: number, context: InstallContext): Promise<{ home: string; major: number }> {
  const os = isMac ? "mac" : isWindows ? "windows" : isMusl() ? "alpine-linux" : "linux";
  const architecture = process.arch === "arm64" ? "aarch64" : process.arch;

  for (const version of [major, ...LONG_TERM_JAVA.filter((item) => item > major)]) {
    const url = `https://api.adoptium.net/v3/assets/latest/${version}/hotspot?os=${os}&architecture=${architecture}&image_type=jdk`;
    const [asset] = assets.parse(JSON.parse(await requestText(url, context.signal)));
    if (!asset) {
      context.log(`There is no Java ${version} for this computer.`);
      continue;
    }
    const folder = await install({
      label: `Java ${version}`, folder: `jdk-${version}-${asset.release_name.replace(/[^\w.+-]/g, "")}`,
      url: asset.binary.package.link, checksum: { algorithm: "sha256", value: asset.binary.package.checksum },
    }, context);
    const home = jdkHomeOf(folder);
    await trustOrganization(home, context);
    return { home, major: version };
  }
  throw new Error(`There is no Java ${major} nor a newer one for this computer.`);
}

/**
 * A company that inspects its traffic gives Node its certificate in
 * NODE_EXTRA_CA_CERTS. Java has a list of its own: without it, Maven and
 * Gradle could download nothing. Only the Java of Qualnexa is changed.
 */
async function trustOrganization(home: string, { log, signal }: InstallContext): Promise<void> {
  const source = process.env.NODE_EXTRA_CA_CERTS;
  const done = join(home, ".qualnexa-certificates");
  if (!source || existsSync(done)) return;
  try {
    const certificates = (await readFile(source, "utf8")).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
    for (const [index, pem] of certificates.slice(0, MAX_CERTIFICATES).entries()) {
      const file = join(home, `qualnexa-${index}.pem`);
      await writeFile(file, new X509Certificate(pem).toString());
      // The password is the one every Java comes with: the list is public.
      await run(join(home, "bin", isWindows ? "keytool.exe" : "keytool"), ["-importcert", "-noprompt", "-cacerts", "-storepass", "changeit", "-alias", `qualnexa-${index}`, "-file", file], { signal });
      await rm(file);
    }
    await writeFile(done, "");
  } catch (error) {
    signal.throwIfAborted();
    log(`The certificate of NODE_EXTRA_CA_CERTS could not be added to this Java: ${error instanceof Error ? error.message.split("\n")[0] : "unknown reason"}`);
  }
}

/** Folder with `mvn`. */
export async function installMaven(context: InstallContext): Promise<string> {
  const folder = `maven-${MAVEN}`;
  const url = `https://repo.maven.apache.org/maven2/org/apache/maven/apache-maven/${MAVEN}/apache-maven-${MAVEN}-bin.${isWindows ? "zip" : "tar.gz"}`;
  const home = await installWithChecksum(`Maven ${MAVEN}`, folder, url, `${url}.sha512`, "sha512", context);
  return join(home, "bin");
}

/** Folder with `gradle`. */
export async function installGradle(javaMajor: number | undefined, context: InstallContext): Promise<string> {
  const version = (javaMajor ?? 0) >= 25 ? GRADLE_FOR_NEW_JAVA : GRADLE;
  const url = `https://services.gradle.org/distributions/gradle-${version}-bin.zip`;
  const bin = join(await installWithChecksum(`Gradle ${version}`, `gradle-${version}`, url, `${url}.sha256`, "sha256", context), "bin");
  if (!isWindows) await chmod(join(bin, "gradle"), 0o755);
  return bin;
}

/** uv, which installs Python and its packages. */
export async function installUv(context: InstallContext): Promise<string> {
  const architecture = process.arch === "arm64" ? "aarch64" : "x86_64";
  const system = isMac ? "apple-darwin" : isWindows ? "pc-windows-msvc" : isMusl() ? "unknown-linux-musl" : "unknown-linux-gnu";
  const url = `https://github.com/astral-sh/uv/releases/download/${UV}/uv-${architecture}-${system}.${isWindows ? "zip" : "tar.gz"}`;
  return join(await installWithChecksum(`uv ${UV} (Python)`, `uv-${UV}`, url, `${url}.sha256`, "sha256", context), isWindows ? "uv.exe" : "uv");
}

async function installWithChecksum(label: string, folder: string, url: string, checksumUrl: string, algorithm: "sha256" | "sha512", context: InstallContext): Promise<string> {
  const target = join(toolsDirectory(), folder);
  if (existsSync(target)) return target;
  return install({ label, folder, url, checksum: { algorithm, value: firstWord(await requestText(checksumUrl, context.signal)) } }, context);
}

const releases = z.array(z.object({ version: z.string(), lts: z.union([z.string(), z.boolean()]) }));

/** Folder with `node`, `npm` and `npx`: the newest long-term version that `range` accepts, or the newest of all. */
export async function installNode(range: string, context: InstallContext): Promise<string> {
  const accepted = releases.parse(JSON.parse(await requestText("https://nodejs.org/dist/index.json", context.signal))).filter((item) => semver.satisfies(item.version, range));
  const version = (accepted.find((item) => item.lts !== false) ?? accepted[0])?.version;
  if (!version) throw new Error(`There is no Node.js ${range}.`);

  const name = `node-${version}-${isWindows ? "win" : process.platform}-${process.arch}`;
  const file = `${name}.${isWindows ? "zip" : "tar.gz"}`;
  const target = join(toolsDirectory(), `node-${version}`);
  if (!existsSync(target)) {
    const sums = await requestText(`https://nodejs.org/dist/${version}/SHASUMS256.txt`, context.signal);
    const line = sums.split("\n").find((item) => item.endsWith(`  ${file}`));
    if (!line) throw new Error(`There is no Node.js ${version} for this computer.`);
    await install({ label: `Node.js ${version}`, folder: `node-${version}`, url: `https://nodejs.org/dist/${version}/${file}`, checksum: { algorithm: "sha256", value: firstWord(line) } }, context);
  }
  return isWindows ? target : join(target, "bin");
}
