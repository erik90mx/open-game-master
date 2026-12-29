// The second game's hooks: the pure /dh path rules, the proxy rewrite with
// and without ODM_DH_URL, and every bridge route over a real Unix socket on
// a throwaway encrypted database.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-dh-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_ENV_FILE = path.join(dir, "missing.env");
delete process.env.ODM_DH_URL;
process.env.OPENAI_COMPAT_MODEL = "shared-model";
process.env.DISCORD_CLIENT_SECRET = "not-for-the-second-game";

register("./lib/register-alias.mjs", import.meta.url);

const { DH_ROOT, dhOrigin, isDhPath, dhTargetUrl } = await import("../src/lib/dh-logic.ts");
const { startDhBridge } = await import("../src/lib/dh-bridge.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { blockUser } = await import("../src/lib/db/moderation.ts");
const { listNotifications, unreadCount } = await import("../src/lib/db/notifications.ts");
const { usageOverview } = await import("../src/lib/usage/ledger.ts");
const { proxy } = await import("../src/proxy.ts");
const { NextRequest } = await import("next/server");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

function request(socketPath, method, urlPath, body, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const payload =
      body === undefined
        ? undefined
        : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    const headers = { ...extraHeaders };
    if (payload !== undefined) {
      headers["content-length"] = String(payload.length);
      headers["content-type"] = headers["content-type"] ?? "application/json";
    }
    const req = http.request(
      { socketPath, path: urlPath, method, headers, agent: false },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // A bad response body is asserted through the raw text.
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
}

function rewriteOf(pathname, init) {
  return proxy(new NextRequest(`http://test${pathname}`, init)).headers.get("x-middleware-rewrite");
}

let server;
let socketDir;

try {
  await test("dh-logic accepts only http and https origins without credentials", () => {
    assert.equal(DH_ROOT, "/dh");
    assert.equal(dhOrigin(), null);
    assert.equal(dhOrigin(""), null);
    assert.equal(dhOrigin("   "), null);
    assert.equal(dhOrigin("not a url"), null);
    assert.equal(dhOrigin("ftp://example.org"), null);
    assert.equal(dhOrigin("javascript:alert(1)"), null);
    assert.equal(dhOrigin("http://user:pass@example.org"), null);
    assert.equal(dhOrigin("http://user@example.org"), null);
    assert.equal(dhOrigin("http://127.0.0.1:3006/"), "http://127.0.0.1:3006");
    assert.equal(dhOrigin("https://example.org/dh/?a=1"), "https://example.org");
  });

  await test("dh-logic matches /dh and /dh/... but never /dhx", () => {
    assert.equal(isDhPath("/dh"), true);
    assert.equal(isDhPath("/dh/"), true);
    assert.equal(isDhPath("/dh/api/health"), true);
    assert.equal(isDhPath("/dhx"), false);
    assert.equal(isDhPath("/dhx/table"), false);
    assert.equal(isDhPath("/api/dh"), false);
    assert.equal(isDhPath("/"), false);
    assert.equal(dhTargetUrl("http://127.0.0.1:3006", "/dh/api/health", "?a=1"), "http://127.0.0.1:3006/dh/api/health?a=1");
    assert.equal(dhTargetUrl("http://127.0.0.1:3006", "/dh", ""), "http://127.0.0.1:3006/dh");
  });

  await test("without a usable ODM_DH_URL the proxy leaves /dh and /dhx to this app", () => {
    for (const value of ["", "ftp://127.0.0.1:3999", "http://user:pass@127.0.0.1:3999"]) {
      process.env.ODM_DH_URL = value;
      for (const pathname of ["/dh", "/dh/api/health", "/dhx"]) {
        assert.equal(rewriteOf(pathname), null, `${pathname} with ${value || "nothing"}`);
      }
    }
  });

  await test("with ODM_DH_URL the proxy rewrites /dh only, after its body budget", async () => {
    const origin = "http://127.0.0.1:3999";
    process.env.ODM_DH_URL = origin;
    assert.equal(rewriteOf("/dh"), `${origin}/dh`);
    assert.equal(rewriteOf("/dh/api/health?x=1"), `${origin}/dh/api/health?x=1`);
    assert.equal(rewriteOf("/dhx"), null);
    assert.equal(rewriteOf("/api/campaigns"), null);

    const tooLarge = proxy(
      new NextRequest("http://test/dh/api/health", {
        method: "POST",
        headers: { "content-length": String(8 * 1024 * 1024 + 1) },
      }),
    );
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.headers.get("x-middleware-rewrite"), null);
    assert.ok((await tooLarge.json()).error.includes("too large"));

    const chunked = proxy(
      new NextRequest("http://test/dh/api/health", {
        method: "POST",
        headers: { "transfer-encoding": "chunked" },
      }),
    );
    assert.equal(chunked.status, 411);
    assert.equal(chunked.headers.get("x-middleware-rewrite"), null);

    const fits = proxy(
      new NextRequest("http://test/dh/api/health", {
        method: "POST",
        headers: { "content-length": "10" },
      }),
    );
    assert.equal(fits.headers.get("x-middleware-rewrite"), `${origin}/dh/api/health`);
    delete process.env.ODM_DH_URL;
  });

  // Node opens no socket at a file path on Windows, so there is no bridge there.
  const bridgeTest = process.platform === "win32" ? async (name) => console.log(`skipped on Windows: ${name}`) : test;
  const admin = createUser("dh-admin", "x", { isAdmin: true });
  const player = createUser("dh-player", "x");
  const other = createUser("dh-other", "x");
  assert.equal(blockUser(other.id, player.id), true);

  // A test's own scratch folder can be too deep for a socket's path.
  socketDir = process.platform === "win32" ? dir : fs.mkdtempSync("/tmp/odm-dh-");
  const socketPath = path.join(socketDir, "not-there-yet", "dh.sock");
  await bridgeTest("startDhBridge opens a 600 socket and replaces only sockets", async () => {
    const mask = process.umask();
    server = startDhBridge(socketPath);
    assert.ok(server, "the bridge socket opened");
    assert.equal(fs.statSync(socketPath).mode & 0o777, 0o600);
    assert.equal(process.umask(), mask);
    const ordinary = path.join(dir, "not-a-socket");
    fs.writeFileSync(ordinary, "keep me");
    const lines = [];
    const original = console.log;
    console.log = (...args) => lines.push(args.join(" "));
    let refused;
    try {
      refused = startDhBridge(ordinary);
    } finally {
      console.log = original;
    }
    assert.equal(refused, undefined);
    assert.equal(fs.readFileSync(ordinary, "utf8"), "keep me");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^\[dh\] /);

    const deep = path.join(dir, "x".repeat(120), "dh.sock");
    console.log = (...args) => lines.push(args.join(" "));
    try {
      assert.equal(startDhBridge(deep), undefined);
    } finally {
      console.log = original;
    }
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^\[dh\] .*ODM_DH_SOCKET/);
    assert.equal(fs.existsSync(path.dirname(deep)), false);

    const stalePath = path.join(socketDir, "stale.sock");
    const first = startDhBridge(stalePath);
    assert.ok(first);
    for (let tries = 0; tries < 200 && !fs.existsSync(stalePath); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const second = startDhBridge(stalePath);
    assert.ok(second);
    let answer;
    for (let tries = 0; !answer; tries += 1) {
      try {
        answer = await request(stalePath, "GET", "/ajustes");
      } catch (error) {
        if (tries === 199) throw error;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }
    assert.equal(answer.status, 200);
    if (second.listening) await new Promise((resolve) => second.close(resolve));
    if (first.listening) await new Promise((resolve) => first.close(resolve));
  });

  await bridgeTest("GET /ajustes returns config, env, admins and blocks without the DB key", async () => {
    const response = await request(socketPath, "GET", "/ajustes");
    assert.equal(response.status, 200);
    assert.match(response.headers["content-type"], /^application\/json/);
    assert.equal(response.json.version, 1);
    assert.ok(response.json.config && typeof response.json.config === "object");
    assert.equal(response.json.env.OPENAI_COMPAT_MODEL, "shared-model");
    assert.equal(JSON.stringify(response.json).includes("not-for-the-second-game"), false);
    assert.equal("DB_ENCRYPTION_KEY" in response.json.env, false);
    assert.equal(Object.values(response.json.env).includes(process.env.DB_ENCRYPTION_KEY), false);
    assert.deepEqual(response.json.admins, [admin.id]);
    assert.deepEqual(response.json.bloqueos, [[other.id, player.id]]);
  });

  await bridgeTest("POST /avisos skips invalid items, unknown users and duplicates", async () => {
    const first = await request(socketPath, "POST", "/avisos", {
      avisos: [
        { userId: player.id, kind: "dh_turn", body: "Your turn", href: "/dh/partida/c1", campaignId: "c1" },
        { userId: "nobody", kind: "dh_turn", body: "No such user", campaignId: "c1" },
        { userId: player.id, kind: "", body: "Missing kind", campaignId: "c1" },
        { userId: player.id, kind: "dh_long", body: "x".repeat(400), href: "https://evil.example", campaignId: "c2" },
      ],
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.json, { puestos: 2 });

    const notices = listNotifications(player.id);
    const turn = notices.find((notice) => notice.kind === "dh_turn");
    assert.equal(turn?.body, "Your turn");
    assert.equal(turn?.campaignId, "c1");
    assert.equal(turn?.href, "/dh/partida/c1");
    const long = notices.find((notice) => notice.kind === "dh_long");
    assert.equal(long?.body.length, 300);
    assert.equal(long?.href, "");
    assert.equal(notices.some((notice) => notice.body === "No such user"), false);

    const repeated = await request(socketPath, "POST", "/avisos", {
      avisos: [{ userId: player.id, kind: "dh_turn", body: "Again", campaignId: "c1" }],
    });
    assert.deepEqual(repeated.json, { puestos: 0 });
    assert.equal(listNotifications(player.id).filter((notice) => notice.kind === "dh_turn").length, 1);
  });

  await bridgeTest("POST /avisos/vistos marks a campaign read and allows a new notice after", async () => {
    const before = unreadCount(player.id);
    const bad = await request(socketPath, "POST", "/avisos/vistos", { userId: player.id });
    assert.equal(bad.status, 400);
    assert.equal(typeof bad.json.error, "string");
    const marked = await request(socketPath, "POST", "/avisos/vistos", {
      userId: player.id,
      campaignId: "c1",
    });
    assert.equal(marked.status, 200);
    assert.deepEqual(marked.json, { vistos: 1 });
    assert.equal(unreadCount(player.id), before - 1);
    const again = await request(socketPath, "POST", "/avisos/vistos", {
      userId: player.id,
      campaignId: "c1",
    });
    assert.deepEqual(again.json, { vistos: 0 });
    const fresh = await request(socketPath, "POST", "/avisos", {
      avisos: [{ userId: player.id, kind: "dh_turn", body: "Back again", campaignId: "c1" }],
    });
    assert.deepEqual(fresh.json, { puestos: 1 });
  });

  await bridgeTest("POST /uso records valid text and TTS events and skips invalid ones", async () => {
    const before = usageOverview().accounts.find((account) => account.userId === player.id)?.calls ?? 0;
    const response = await request(socketPath, "POST", "/uso", {
      eventos: [
        {
          campaignId: "c1",
          userId: player.id,
          kind: "text",
          role: "story",
          backend: "custom",
          model: "shared-model",
          paid: false,
          inputTokens: 12,
          outputTokens: 4,
          durationMs: 25,
          at: new Date().toISOString(),
        },
        {
          campaignId: "c1",
          userId: player.id,
          kind: "tts",
          role: "narration",
          backend: "kokoro",
          model: "voice",
          paid: false,
          units: 3.5,
          durationMs: 10,
        },
        { userId: player.id, kind: "image" },
        { userId: player.id, kind: "text", inputTokens: "bad" },
      ],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.json, { anotados: 2 });
    const after = usageOverview().accounts.find((account) => account.userId === player.id)?.calls ?? 0;
    assert.equal(after - before, 2);
  });

  await bridgeTest("the bridge answers bad bodies, bad lists, oversized bodies and unknown routes", async () => {
    const malformed = await request(socketPath, "POST", "/avisos", "{");
    assert.equal(malformed.status, 400);
    const badList = await request(socketPath, "POST", "/avisos", { avisos: "not a list" });
    assert.equal(badList.status, 400);
    const tooMany = await request(socketPath, "POST", "/avisos", {
      avisos: Array.from({ length: 51 }, () => ({})),
    });
    assert.equal(tooMany.status, 400);
    const badEvents = await request(socketPath, "POST", "/uso", { eventos: {} });
    assert.equal(badEvents.status, 400);
    const tooManyEvents = await request(socketPath, "POST", "/uso", {
      eventos: Array.from({ length: 201 }, () => ({})),
    });
    assert.equal(tooManyEvents.status, 400);
    const badSeen = await request(socketPath, "POST", "/avisos/vistos", "{");
    assert.equal(badSeen.status, 400);
    const huge = await request(socketPath, "POST", "/uso", {
      eventos: [{ kind: "text", model: "x".repeat(260 * 1024) }],
    });
    assert.equal(huge.status, 413);
    const missing = await request(socketPath, "GET", "/nope");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.json.error, "string");
    const wrongMethod = await request(socketPath, "POST", "/ajustes", {});
    assert.equal(wrongMethod.status, 404);
  });
} finally {
  if (server?.listening) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  fs.rmSync(dir, { recursive: true, force: true });
  if (socketDir) fs.rmSync(socketDir, { recursive: true, force: true });
}

console.log(`${passed} dh tests passed`);
