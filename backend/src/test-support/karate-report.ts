import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

import { ZipArchive } from "archiver";

/** Page of a feature, with the data where Karate 2 leaves it. */
export function karatePage(feature: unknown): string {
  return `<!DOCTYPE html><html><head><title>Karate</title></head><body><script id="karate-data" type="application/json">${JSON.stringify(feature)}</script></body></html>`;
}

/** A small feature: a plain scenario that fails and two examples of an outline. */
export const BOOKING = {
  name: "Booking", relativePath: "features/booking.feature",
  scenarios: [
    { name: "creates", refId: "[1:8]", durationMillis: 697, tags: ["@smoke"], steps: [
      { prefix: "When", keyword: "method", text: "get", status: "passed", durationMillis: 338, logSegments: [{ text: "request log" }] },
      { prefix: "Then", keyword: "status", text: "200", status: "failed", durationMillis: 1, logSegments: [{ text: "x".repeat(20_000) }] },
    ] },
    { name: "lists", refId: "[2.1:20]", durationMillis: 300, steps: [] },
    { name: "lists", refId: "[2.2:21]", durationMillis: 400, steps: [] },
  ],
};

export const BOOKING_JUNIT = `<testsuite name="s" tests="3" failures="1" time="1">
<testcase classname="[features/booking] Booking" name="[1:8] creates" time="0"><failure message="status was 500">x</failure></testcase>
<testcase classname="[features/booking] Booking" name="[2.1:20] lists" time="0"/>
<testcase classname="[features/booking] Booking" name="[2.2:21] lists" time="0.001"/></testsuite>`;

export async function writeZip(path: string, files: Record<string, string>): Promise<void> {
  const archive = new ZipArchive();
  const written = pipeline(archive, createWriteStream(path));
  for (const [name, content] of Object.entries(files)) archive.append(content, { name });
  await archive.finalize();
  await written;
}
