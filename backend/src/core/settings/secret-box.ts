import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

import {
  join,
} from "node:path";

import {
  dataDirectory,
} from "../../config/data-dir.js";

let masterKey: Buffer | undefined;

/** Uses this key for every encryption (tests, or an explicit configuration). */
export function configureSecretKey(key: Buffer): void {
  if (key.length !== 32) throw new Error("The secret key must be 32 bytes.");
  masterKey = key;
}

/**
 * The master key: sha256 of QUALNEXA_SECRET_KEY when set, otherwise the 32
 * bytes stored in `<dataDir>/secret.key`, created (mode 600) on first use.
 * It never lives in the database, so a copy of the database alone does not
 * reveal any secret.
 */
export function secretKey(): Buffer {
  if (masterKey) return masterKey;

  const configured = process.env.QUALNEXA_SECRET_KEY?.trim();
  if (configured) {
    masterKey = createHash("sha256").update(configured).digest();
    return masterKey;
  }

  const directory = dataDirectory();
  const file = join(directory, "secret.key");

  if (existsSync(file)) {
    const stored = Buffer.from(readFileSync(file, "utf8").trim(), "base64");
    if (stored.length !== 32) throw new Error(`${file} does not contain a valid 32-byte key.`);
    masterKey = stored;
    return masterKey;
  }

  mkdirSync(directory, { recursive: true });
  const generated = randomBytes(32);
  writeFileSync(file, `${generated.toString("base64")}\n`, { mode: 0o600, flag: "wx" });
  chmodSync(file, 0o600);
  masterKey = generated;
  return masterKey;
}

/** AES-256-GCM: `v1:<iv>:<tag>:<ciphertext>` (base64 parts). */
export function encryptSecret(plain: string, key: Buffer = secretKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(":");
}

/** The plain value, or undefined when it cannot be decrypted with this key. */
export function decryptSecret(sealed: string, key: Buffer = secretKey()): string | undefined {
  const [version, iv, tag, data] = sealed.split(":");
  if (version !== "v1" || !iv || !tag || data === undefined) return undefined;

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}
