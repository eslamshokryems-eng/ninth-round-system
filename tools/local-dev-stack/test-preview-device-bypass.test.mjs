// Run: node --experimental-strip-types tools/local-dev-stack/test-preview-device-bypass.test.mjs
import assert from "node:assert/strict";
import { isTestPreviewWithoutDeviceCheck as f } from "../../apps/web/src/lib/test-preview-device-bypass.ts";

const TEST = "https://qpfbkgooaroknmhkylsu.supabase.co";
const PROD = "https://yjuzjvlmyszutuqpwenn.supabase.co";
const cases = [
  ["preview", TEST, true],
  ["preview", `${TEST}/`, true],
  ["production", TEST, false],
  ["development", TEST, false],
  [undefined, TEST, false],
  ["preview", PROD, false],
  ["production", PROD, false],
  ["preview", undefined, false],
  ["preview", "same-origin", false],
  ["preview", "http://127.0.0.1:54321", false],
  ["preview", `${TEST}.evil.example`, false],
  ["preview", `${PROD}/?x=qpfbkgooaroknmhkylsu.supabase.co`, false],
];
for (const [vercelEnv, url, expected] of cases) assert.equal(f(vercelEnv, url), expected, `${vercelEnv} ${url}`);
console.log(`test-preview-device-bypass: ${cases.length} passed`);
