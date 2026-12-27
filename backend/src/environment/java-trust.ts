import { execFile } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as tls from "node:tls";
import { promisify } from "node:util";

import { toolsDirectory } from "../config/tools-dir.js";
import { findExecutable } from "./find-executable.js";

const pem = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

/** A list of trusted certificates in the format of Java (JKS). It holds nothing secret: the password is only its seal. */
export function writeTrustStore(certificates: Uint8Array[], at = Date.now()): Buffer {
  const number = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
  const text = (value: string) => { const bytes = Buffer.from(value); const size = Buffer.alloc(2); size.writeUInt16BE(bytes.length); return Buffer.concat([size, bytes]); };
  const date = Buffer.alloc(8);
  date.writeBigUInt64BE(BigInt(at));
  const body = Buffer.concat([
    number(0xfeedfeed), number(2), number(certificates.length),
    ...certificates.flatMap((certificate, index) => [number(2), text(`trusted-${index}`), date, text("X.509"), number(certificate.length), certificate]),
  ]);
  const seal = createHash("sha1").update(Buffer.from("changeit", "utf16le").swap16()).update("Mighty Aphrodite").update(body).digest();
  return Buffer.concat([body, seal]);
}

/** What the system trusts, as the browser does. */
function systemCertificates(): string[] {
  // Node.js has it since 22.15.
  return typeof tls.getCACertificates === "function" ? tls.getCACertificates("system") : [];
}

function homeOfJava(): string | undefined {
  const java = findExecutable("java");
  return java && dirname(dirname(realpathSync(java)));
}

/**
 * Java only trusts the certificates that come with it, so in a network that
 * inspects its traffic it reaches no site although the browser does. Gives the
 * options for it to trust those of the system too, besides its own. Nothing is
 * changed in Java, and nothing is given when it already trusts them all.
 */
export async function javaTrustOptions(home = process.env.JAVA_HOME || homeOfJava(), system = systemCertificates()): Promise<string | undefined> {
  const already = process.env.JAVA_TOOL_OPTIONS ?? "";
  if (!home || system.length === 0 || already.includes("javax.net.ssl.trustStore")) return undefined;
  const own = [["lib"], ["jre", "lib"]].map((folder) => join(home, ...folder, "security", "cacerts")).find((file) => existsSync(file));
  if (!own) return undefined;

  const file = join(toolsDirectory(), "java-trust", `${digest(digest(await readFile(own)) + system.join("")).slice(0, 24)}.jks`);
  if (!existsSync(file)) {
    const { stdout } = await promisify(execFile)(join(home, "bin", process.platform === "win32" ? "keytool.exe" : "keytool"), ["-list", "-rfc", "-keystore", own, "-storepass", "changeit"], { timeout: 30_000, maxBuffer: 32 * 1024 * 1024 });
    const bundled = stdout.match(pem) ?? [];
    // Without its own it would stop trusting the rest of the world.
    if (bundled.length === 0) return undefined;
    const all = new Map([...bundled, ...system].map((certificate) => { const { raw } = new X509Certificate(certificate); return [digest(raw), raw]; }));
    await mkdir(dirname(file), { recursive: true });
    const partial = `${file}.${process.pid}`;
    await writeFile(partial, writeTrustStore([...all.values()]));
    await rename(partial, file);
  }
  return `${already} "-Djavax.net.ssl.trustStore=${file}" -Djavax.net.ssl.trustStorePassword=changeit`.trim();
}
