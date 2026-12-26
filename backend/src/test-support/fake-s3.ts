import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { buffer } from "node:stream/consumers";

import type { S3Target } from "../infrastructure/storage/s3-file-store.js";

/**
 * A minimal S3 service in memory, spoken to over real HTTP. It does not check
 * signatures; `failWith` makes it answer an error to everything.
 */
export async function startFakeS3(): Promise<{
  target: S3Target;
  files: Map<string, Buffer>;
  requests: { method: string; authorization: string }[];
  failWith: (failure: { status: number; code: string } | undefined) => void;
  /** Says it deletes, but does not. */
  ignoreDeletes: (ignore: boolean) => void;
  close: () => Promise<void>;
}> {
  const files = new Map<string, Buffer>();
  const requests: { method: string; authorization: string }[] = [];
  let keepDeleted = false;
  let failure: { status: number; code: string } | undefined;

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://s3.test");
      const key = decodeURIComponent(url.pathname).replace(/^\/bucket\/?/, "");
      const body = await buffer(request);
      requests.push({ method: request.method ?? "", authorization: request.headers.authorization ?? "" });
      const fail = (status: number, code: string) => response.writeHead(status).end(`<Error><Code>${code}</Code></Error>`);

      if (failure) return fail(failure.status, failure.code);

      if (request.method === "PUT") {
        // Like the real ones, it needs to know the size beforehand.
        if (request.headers["content-length"] === undefined) return fail(411, "MissingContentLength");
        files.set(key, body);
        return response.writeHead(200).end();
      }
      if (request.method === "DELETE") {
        if (!keepDeleted) files.delete(key);
        return response.writeHead(204).end();
      }
      if (url.searchParams.get("list-type") === "2") {
        // Two per page, to exercise paging.
        const all = [...files.keys()].filter((name) => name.startsWith(url.searchParams.get("prefix") ?? "")).sort();
        // Opaque, with characters that must be escaped in an address.
        const start = Number(/^\+page\/(\d+)=$/.exec(url.searchParams.get("continuation-token") ?? "")?.[1] ?? 0);
        const found = all.slice(start, start + 2);
        const next = start + 2 < all.length ? `<IsTruncated>true</IsTruncated><NextContinuationToken>+page/${start + 2}=</NextContinuationToken>` : "";
        return response.end(`<ListBucketResult><EncodingType>url</EncodingType>${next}${found.map((name) => `<Contents><Key>${encodeURIComponent(name)}</Key></Contents>`).join("")}</ListBucketResult>`);
      }

      const file = files.get(key);
      return file ? response.writeHead(200, { "Content-Length": file.length }).end(file) : fail(404, "NoSuchKey");
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    target: {
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      bucket: "bucket",
      region: "auto",
      accessKeyId: "test-access",
      secretAccessKey: "test-secret",
    },
    files,
    requests,
    failWith: (next) => {
      failure = next;
    },
    ignoreDeletes: (ignore) => {
      keepDeleted = ignore;
    },
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
