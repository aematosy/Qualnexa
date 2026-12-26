import type { S3Target } from "../infrastructure/storage/s3-file-store.js";
import { artifactsRoot } from "./artifacts-dir.js";

const REQUIRED = [
  "QUALNEXA_S3_ENDPOINT",
  "QUALNEXA_S3_BUCKET",
  "QUALNEXA_S3_ACCESS_KEY_ID",
  "QUALNEXA_S3_SECRET_ACCESS_KEY",
] as const;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The S3-compatible service of the environment; undefined keeps files in the data directory. */
export function storageTarget(env: NodeJS.ProcessEnv = process.env): S3Target | undefined {
  const [endpoint, bucket, accessKeyId, secretAccessKey] = REQUIRED.map((name) => env[name]?.trim() ?? "") as [string, string, string, string];

  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  if (missing.length === REQUIRED.length) return undefined;
  if (missing.length > 0) throw new Error(`The file storage is not complete: set ${missing.join(", ")}.`);

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("QUALNEXA_S3_ENDPOINT must be a URL, e.g. https://<account>.r2.cloudflarestorage.com.");
  }

  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error("QUALNEXA_S3_ENDPOINT must use https.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,254}$/.test(bucket)) throw new Error("QUALNEXA_S3_BUCKET is not a valid bucket name.");

  // Cloudflare shows the address with the bucket at the end.
  const path = url.pathname.replace(/\/+$/, "").replace(new RegExp(`^/${bucket.replaceAll(".", "\\.")}$`), "");

  return {
    endpoint: `${url.origin}${path}`,
    bucket,
    accessKeyId,
    secretAccessKey,
    // R2 uses "auto"; Neon and Amazon S3 need the region of the bucket.
    region: env.QUALNEXA_S3_REGION?.trim() || "auto",
  };
}

/** Where files are kept, without credentials. */
export function describeStorage(): { kind: "folder" | "s3"; location: string } {
  const target = storageTarget();
  return target
    ? { kind: "s3", location: `${target.bucket} · ${new URL(target.endpoint).host}` }
    : { kind: "folder", location: artifactsRoot() };
}
