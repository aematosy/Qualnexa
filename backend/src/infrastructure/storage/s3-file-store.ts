import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

import { AwsV4Signer } from "aws4fetch";
import { XMLParser } from "fast-xml-parser";

import {
  segmentsOf,
  StorageRejectedError,
  StorageUnavailableError,
  type FileSource,
  type FileStore,
  type StoredFile,
} from "./file-store.js";

export interface S3Target {
  /** Address of the service, without the bucket. */
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Time for the service to start answering, besides the time an upload needs. */
const ANSWER_TIMEOUT_MS = 20_000;
/** An upload slower than this is considered stuck. */
const MIN_BYTES_PER_SECOND = 50_000;

const CHECK_KEY = "qualnexa-storage-check";

const xml = new XMLParser({ parseTagValue: false });

const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);

/** Files in a bucket of an S3-compatible service (Neon, Cloudflare R2, MinIO, Amazon S3). */
export class S3FileStore implements FileStore {
  private readonly signingKeys = new Map<string, ArrayBuffer>();

  constructor(private readonly target: S3Target) {}

  async put(key: string, source: FileSource): Promise<void> {
    // A Blob has a known length (S3 requires it) and is read from disk as it is sent.
    const body = "path" in source ? await openAsBlob(source.path) : new Blob([new Uint8Array(source.content)]);

    // A file replaced while it is sent must not be stored cut.
    if ("path" in source && (await stat(source.path)).size !== body.size) throw new Error("The file changed while it was being stored.");

    const response = await this.request("PUT", key, "", body);
    if (!response.ok) throw await this.failure(response);
    await response.body?.cancel();
  }

  async open(key: string): Promise<StoredFile | undefined> {
    const response = await this.request("GET", key);

    if (!response.ok || !response.body) {
      const error = await this.failure(response);
      if (error.reason === "NoSuchKey") return undefined;
      throw error;
    }

    const length = Number(response.headers.get("content-length") ?? Number.NaN);
    return {
      stream: Readable.fromWeb(response.body as ReadableStream),
      sizeBytes: Number.isInteger(length) ? length : undefined,
    };
  }

  async remove(keyOrPrefix: string): Promise<void> {
    if (!keyOrPrefix.endsWith("/")) {
      await this.removeOne(keyOrPrefix);
      return;
    }

    // Each page is deleted before asking again, so the first page is always the next one.
    let previous: string | undefined;
    for (;;) {
      const { keys } = await this.page(keyOrPrefix);
      if (keys.length === 0) return;
      if (keys[0] === previous) throw new StorageUnavailableError("DeleteIgnored");
      previous = keys[0];
      for (const key of keys) await this.removeOne(key);
    }
  }

  /** Writes and deletes a small file: the bucket exists and the keys may write in it. */
  async check(): Promise<void> {
    await this.put(CHECK_KEY, { content: Buffer.from("ok") });
    await this.remove(CHECK_KEY);
  }

  private async removeOne(key: string): Promise<void> {
    const response = await this.request("DELETE", key);
    if (!response.ok) {
      const error = await this.failure(response);
      if (error.reason !== "NoSuchKey") throw error;
      return;
    }
    await response.body?.cancel();
  }

  async list(prefix: string): Promise<string[]> {
    const found: string[] = [];
    let token: string | undefined;
    for (;;) {
      const { keys, next } = await this.page(prefix, token);
      found.push(...keys);
      if (next === undefined) return found;
      // A service that ignores the token would repeat the same page forever.
      if (next === token) throw new StorageUnavailableError("ListingDoesNotAdvance");
      token = next;
    }
  }

  /** `continuation-token` and not `start-after`, which not every service supports (Neon). */
  private async page(prefix: string, token?: string): Promise<{ keys: string[]; next: string | undefined }> {
    segmentsOf(prefix);
    const response = await this.request("GET", undefined, `?${token === undefined ? "" : `continuation-token=${encode(token)}&`}encoding-type=url&list-type=2&prefix=${encode(prefix)}`);
    if (!response.ok) throw await this.failure(response);

    const page = xml.parse(await this.textOf(response)) as { ListBucketResult?: { EncodingType?: string; NextContinuationToken?: string; Contents?: { Key: string } | { Key: string }[] } };
    const contents = page.ListBucketResult?.Contents ?? [];
    const keys = (Array.isArray(contents) ? contents : [contents]).map((entry) =>
      page.ListBucketResult?.EncodingType === "url" ? decodeURIComponent(entry.Key.replaceAll("+", " ")) : entry.Key);
    return { keys, next: page.ListBucketResult?.NextContinuationToken || undefined };
  }

  private async request(method: string, key: string | undefined, query = "", body?: Blob): Promise<Response> {
    const path = [this.target.bucket, ...(key === undefined ? [] : segmentsOf(key))].map(encode).join("/");
    const signed = await new AwsV4Signer({
      method,
      url: `${this.target.endpoint}/${path}${query}`,
      service: "s3",
      region: this.target.region,
      accessKeyId: this.target.accessKeyId,
      secretAccessKey: this.target.secretAccessKey,
      cache: this.signingKeys,
    }).sign();

    // Files are stored as they are. Not signed: proxies may rewrite this header.
    signed.headers.set("Accept-Encoding", "identity");

    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(new Error("timeout")),
      ANSWER_TIMEOUT_MS + ((body?.size ?? 0) / MIN_BYTES_PER_SECOND) * 1000,
    );

    try {
      return await fetch(signed.url, {
        method,
        headers: signed.headers,
        redirect: "manual",
        signal: abort.signal,
        ...(body ? { body } : {}),
      });
    } catch (error) {
      throw new StorageUnavailableError(abort.signal.aborted ? "ETIMEDOUT" : networkCode(error), error);
    } finally {
      clearTimeout(timer);
    }
  }

  private async textOf(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch (error) {
      throw new StorageUnavailableError(networkCode(error), error);
    }
  }

  private async failure(response: Response): Promise<StorageUnavailableError> {
    const text = await this.textOf(response).catch(() => "");
    const reason = /<Code>([A-Za-z0-9]{1,60})<\/Code>/.exec(text)?.[1] ?? `HTTP ${response.status}`;
    const temporary = response.status >= 500 || response.status === 408 || response.status === 429;
    return temporary ? new StorageUnavailableError(reason) : new StorageRejectedError(reason);
  }
}

function networkCode(error: unknown): string {
  for (let current = error; current instanceof Error; current = current.cause) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "no answer";
}
