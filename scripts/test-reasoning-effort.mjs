// Reasoning effort on Chat Completions: "max" is the caller's own knowledge
// of its model and goes out even where the knob map knows nothing, "low"
// waits for a template known to read it, a caller that knows its model takes
// the field (effortKnown) has any value sent, "none" included, and a 400
// naming the field drops it for the retry and for the model.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-reasoning-effort-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { requestCustomMessage } = await import("../src/lib/model-client.ts");

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};

const BASE = "http://127.0.0.1:8001/v1";
const HOSTED = "https://api.openai.com/v1";
const ask = [{ role: "user", content: "I open the door." }];
const seen = [];
let refuseEffort = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  seen.push({ url: String(url), body });
  if (refuseEffort && "reasoning_effort" in body) {
    return Response.json(
      {
        error: {
          message: "Unsupported parameter: 'reasoning_effort' is not supported with this model.",
          param: "reasoning_effort",
          code: "unsupported_parameter",
        },
      },
      { status: 400 },
    );
  }
  return Response.json({ choices: [{ message: { role: "assistant", content: "The door opens." }, finish_reason: "stop" }] });
};

try {
  {
    seen.length = 0;
    refuseEffort = false;
    for (const effort of ["medium", "high", "max"]) {
      const result = await requestCustomMessage(BASE, "effort-model", "", ask, { reasoningEffort: effort });
      assert.ok(!result.error, result.error ? await result.error.text() : "");
      assert.equal(seen.at(-1).body.reasoning_effort, effort);
    }
    ok("medium, high and max are sent whatever the knob map says");
  }

  {
    seen.length = 0;
    refuseEffort = false;
    const result = await requestCustomMessage(BASE, "low-model", "", ask, { reasoningEffort: "low" });
    assert.ok(!result.error, result.error ? await result.error.text() : "");
    assert.equal(seen.length, 1);
    assert.ok(!("reasoning_effort" in seen[0].body), "low waits for a template known to read it");
    ok("low without a known reasoning knob is not sent");
  }

  {
    seen.length = 0;
    refuseEffort = false;
    const result = await requestCustomMessage(HOSTED, "hosted-low-model", "", ask, { reasoningEffort: "low", effortKnown: true });
    assert.ok(!result.error, result.error ? await result.error.text() : "");
    assert.equal(seen.length, 1);
    assert.equal(seen.at(-1).body.reasoning_effort, "low");
    ok("low with effortKnown is sent to a hosted endpoint");
  }

  {
    seen.length = 0;
    refuseEffort = false;
    const result = await requestCustomMessage(HOSTED, "hosted-none-model", "", ask, { reasoningEffort: "none", effortKnown: true });
    assert.ok(!result.error, result.error ? await result.error.text() : "");
    assert.equal(seen.length, 1);
    assert.equal(seen.at(-1).body.reasoning_effort, "none");
    ok("none with effortKnown is sent");
  }

  {
    seen.length = 0;
    refuseEffort = false;
    const result = await requestCustomMessage(HOSTED, "hosted-none-unknown-model", "", ask, { reasoningEffort: "none" });
    assert.ok(!result.error, result.error ? await result.error.text() : "");
    assert.equal(seen.length, 1);
    assert.ok(!("reasoning_effort" in seen[0].body), "none waits for a caller that knows its model takes the field");
    ok("none without effortKnown is not sent");
  }

  {
    seen.length = 0;
    refuseEffort = true;
    const known = await requestCustomMessage(HOSTED, "drop-known-model", "", ask, { reasoningEffort: "none", effortKnown: true });
    assert.ok(!known.error, known.error ? await known.error.text() : "");
    assert.equal(seen.length, 2);
    assert.equal(seen[0].body.reasoning_effort, "none");
    assert.ok(!("reasoning_effort" in seen[1].body), "the retry drops the refused field");
    refuseEffort = false;
    ok("a 400 naming reasoning_effort still retries a known effort without it");
  }

  {
    seen.length = 0;
    refuseEffort = true;
    const result = await requestCustomMessage(BASE, "drop-model", "", ask, { reasoningEffort: "max" });
    assert.ok(!result.error, result.error ? await result.error.text() : "");
    assert.equal(seen.length, 2);
    assert.equal(seen[0].body.reasoning_effort, "max");
    assert.ok(!("reasoning_effort" in seen[1].body), "the retry drops the refused field");

    seen.length = 0;
    refuseEffort = false;
    const again = await requestCustomMessage(BASE, "drop-model", "", ask, { reasoningEffort: "max" });
    assert.ok(!again.error, again.error ? await again.error.text() : "");
    assert.equal(seen.length, 1, "the refusal is remembered for the model");
    assert.ok(!("reasoning_effort" in seen[0].body));
    ok("a 400 naming reasoning_effort retries without it and remembers");
  }
} finally {
  globalThis.fetch = realFetch;
}

// The database handle stays open on purpose; Windows refuses rmSync on it.
removeTempDir(dir);
console.log(`reasoning-effort: ${passed} tests passed`);
