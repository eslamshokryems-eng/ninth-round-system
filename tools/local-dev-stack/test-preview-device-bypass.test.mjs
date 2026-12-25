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
  // The separate trial project: a Vercel "production" deployment on TEST.
  ["production", TEST, true, "on"],
  ["production", TEST, false, ""],
  ["production", TEST, false, "off"],
  ["development", TEST, false, "on"],
  [undefined, TEST, false, "on"],
  // The live system can never match, even with the trial variable set on it.
  ["production", PROD, false, "on"],
  ["preview", PROD, false, "on"],
  ["production", undefined, false, "on"],
  ["production", `${TEST}.evil.example`, false, "on"],
];
for (const [vercelEnv, url, expected, trial] of cases)
  assert.equal(f(vercelEnv, url, trial), expected, `${vercelEnv} ${url} ${trial}`);
console.log(`test-preview-device-bypass: ${cases.length} passed`);
