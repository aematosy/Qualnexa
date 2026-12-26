import { lookup as resolveName, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

import { isHosted } from "../../config/hosted.js";

const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) PRIVATE.addSubnet(network, prefix, "ipv4");
// Inside the only public range of IPv6: ways to reach IPv4 addresses, and examples.
for (const [network, prefix] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) PRIVATE.addSubnet(network, prefix, "ipv6");
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, "ipv4");
  return family === 6 && PUBLIC_V6.check(address, "ipv6") && !PRIVATE.check(address, "ipv6");
}

export class ForbiddenAddressError extends Error {
  readonly code = "forbidden_address";

  constructor(detail: string) {
    super(`This address cannot be used from a published Qualnexa: ${detail}`);
  }
}

const NOT_PUBLIC = "it belongs to a private network.";

/** Checks what is really going to be connected to, so a name cannot change its answer afterwards. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  resolveName(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, "", 0);
    const first = addresses[0];
    if (!first || addresses.some((item) => !isPublicAddress(item.address))) return callback(new ForbiddenAddressError(NOT_PUBLIC), "", 0);
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
};

/** `fetch` that only reaches public HTTPS addresses and does not follow redirects. */
export async function publicFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:") throw new ForbiddenAddressError("it must start with https://.");
  // The lookup is not used when the address is already an IP.
  if (isIP(host) && !isPublicAddress(host)) throw new ForbiddenAddressError(NOT_PUBLIC);

  const sent = new Request(url, { ...init, redirect: "manual" });
  const body = sent.body ? Buffer.from(await sent.arrayBuffer()) : undefined;
  const headers = { ...Object.fromEntries(sent.headers), "accept-encoding": "identity", ...(body ? { "content-length": String(body.length) } : {}) };

  return new Promise((resolve, reject) => {
    const outgoing = httpsRequest(url, { method: sent.method, headers, lookup: publicLookup, signal: sent.signal, agent: false }, (incoming) => {
      const status = incoming.statusCode ?? 502;
      const answer = new Headers();
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) answer.append(incoming.rawHeaders[index] ?? "", incoming.rawHeaders[index + 1] ?? "");

      const empty = status === 204 || status === 205 || status === 304;
      if (empty) incoming.resume();
      resolve(new Response(empty ? null : Readable.toWeb(incoming) as ReadableStream<Uint8Array>, { status, headers: answer }));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

/** For addresses someone can write in Settings. Locally they may be of the own network (Ollama, a proxy). */
export const outboundFetch: typeof fetch = (input, init) =>
  isHosted() ? publicFetch(input instanceof Request ? input.url : input, init) : fetch(input, init);
