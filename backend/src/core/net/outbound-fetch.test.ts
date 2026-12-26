import assert from "node:assert/strict";
import { test } from "node:test";

import { isPublicAddress, publicFetch } from "./outbound-fetch.js";

test("tells public addresses from private ones", () => {
  for (const address of ["8.8.8.8", "104.16.0.1", "2606:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
  for (const address of [
    "127.0.0.1", "0.0.0.0", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fd00::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nonsense",
  ]) assert.equal(isPublicAddress(address), false, address);
});

test("refuses internal addresses before connecting, however they are written", async () => {
  for (const url of ["http://example.com/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://169.254.169.254/latest", "https://localhost/", "https://localhost:8080/"]) {
    await assert.rejects(publicFetch(url), (error: Error & { code?: string }) => {
      assert.equal(error.code, "forbidden_address", `${url}: ${error.message}`);
      return true;
    });
  }
});
