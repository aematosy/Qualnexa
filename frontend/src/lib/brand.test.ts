import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BRAND_TONES, markSvg } from "./brand.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the favicon is the same mark", () => {
  assert.equal(read("../../public/favicon.svg").trim(), markSvg(64, BRAND_TONES.light));
});

test("the styles carry the same tones", () => {
  const css = read("../components/shell/logo.css");
  for (const [theme, tones] of Object.entries(BRAND_TONES)) {
    const block = css.split(theme === "light" ? ":root {" : ".dark, .on-night {")[1]?.split("}")[0] ?? "";
    for (const [tone, [from, to]] of Object.entries(tones)) assert.ok(block.includes(`--mark-${tone}-a: ${from}; --mark-${tone}-b: ${to};`), `${theme} ${tone}`);
  }
});
