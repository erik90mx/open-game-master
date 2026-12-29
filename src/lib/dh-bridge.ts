// Bridge between this server and the second game (DH) on the same machine.
// DH reads this server's settings and leaves notices and usage through a Unix
// socket. The words on the wire are DH's own (dh/src/server/puente.ts is the
// other end), so the two sides change together.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { z } from "zod";
import { getGlobalConfig } from "@/lib/db/app-settings";
import { hasUnreadNotification, notifyUsers, setCampaignNotificationsRead } from "@/lib/db/notifications";
import { listBlockPairs } from "@/lib/db/moderation";
import { getUserById, listAdminIds } from "@/lib/db/users";
import { serverEnv } from "@/lib/server-env";
import { recordUsage } from "@/lib/usage/ledger";
import { pingUsers } from "@/lib/user-events";

// The only environment values that leave this server. Never DB_ENCRYPTION_KEY.
const ENV_NAMES = [
  "DEFAULT_TEXT_PROVIDER",
  "LOCAL_TEXT_MODEL",
  "OLLAMA_BASE_URL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "OPENAI_COMPAT_BASE_URL",
  "OPENAI_COMPAT_MODEL",
  "OPENAI_COMPAT_API_KEY",
  "OPENAI_COMPAT_CONTEXT",
  "UTILITY_TEXT_PROVIDER",
  "UTILITY_TEXT_BASE_URL",
  "UTILITY_TEXT_MODEL",
  "UTILITY_TEXT_API_KEY",
  "OPENAI_API_KEY",
  "KOKORO_URL",
  "TTS_PROVIDER",
  "TTS_BASE_URL",
  "TTS_MODEL",
  "TTS_API_KEY",
  "TTS_VOICE",
];

// The system keeps about this many bytes of a socket's path and drops the
// rest without a word, so a longer one would open under another name.
const MAX_SOCKET_PATH = 103;
const BODY_LIMIT = 256 * 1024;
const MAX_NOTICES = 50;
const MAX_USAGE_EVENTS = 200;
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

class Rejection extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const noticeSchema = z.object({
  userId: z.string().min(1),
  kind: z.string().min(1),
  body: z.string(),
  href: z.string().nullish(),
  campaignId: z.string().nullish(),
});

const noticesBodySchema = z.object({
  avisos: z.array(z.unknown()).max(MAX_NOTICES),
});

const seenSchema = z.object({
  userId: z.string(),
  campaignId: z.string(),
});

const usageEventSchema = z.object({
  kind: z.enum(["text", "tts"]),
  campaignId: z.string().nullish(),
  userId: z.string().nullish(),
  role: z.string().nullish(),
  backend: z.string().nullish(),
  model: z.string().nullish(),
  paid: z.boolean().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  units: z.number().optional(),
  durationMs: z.number().optional(),
});

const usageBodySchema = z.object({
  eventos: z.array(z.unknown()).max(MAX_USAGE_EVENTS),
});

function settingsEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ENV_NAMES) {
    const value = serverEnv(name);
    if (value) {
      env[name] = value;
    }
  }
  return env;
}

function addNotice(notice: z.infer<typeof noticeSchema>): number {
  const kind = notice.kind.slice(0, 40);
  const campaignId = (notice.campaignId ?? "").slice(0, 120);
  if (!getUserById(notice.userId)) {
    return 0;
  }
  if (hasUnreadNotification(notice.userId, campaignId, kind)) {
    return 0;
  }
  const href = notice.href && /^\/(?!\/)/.test(notice.href) ? notice.href.slice(0, 300) : "";
  notifyUsers([notice.userId], {
    campaignId,
    kind,
    body: notice.body.slice(0, 300),
    href,
  });
  return 1;
}

function markSeen(raw: unknown): number {
  const parsed = seenSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Rejection(400, "missing user or campaign");
  }
  const userId = parsed.data.userId.slice(0, 120);
  const campaignId = parsed.data.campaignId.slice(0, 120).trim();
  if (!userId || !campaignId) {
    throw new Rejection(400, "missing user or campaign");
  }
  const seen = setCampaignNotificationsRead(userId, campaignId);
  if (seen > 0) {
    pingUsers([userId]);
  }
  return seen;
}

function addUsage(event: z.infer<typeof usageEventSchema>): number {
  const campaignId = (event.campaignId ?? "").slice(0, 120);
  const userId = (event.userId ?? "").slice(0, 120);
  recordUsage({
    kind: event.kind,
    campaignId: campaignId || undefined,
    userId: userId || undefined,
    role: event.role ?? "",
    backend: event.backend ?? "",
    model: event.model ?? "",
    paid: event.paid ?? false,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    units: event.units,
    durationMs: event.durationMs,
  });
  return 1;
}

function validNotices(body: unknown): z.infer<typeof noticeSchema>[] {
  const parsed = noticesBodySchema.safeParse(body);
  if (!parsed.success) {
    throw new Rejection(400, "invalid notices");
  }
  return parsed.data.avisos.flatMap((item) => {
    const one = noticeSchema.safeParse(item);
    return one.success ? [one.data] : [];
  });
}

function validUsageEvents(body: unknown): z.infer<typeof usageEventSchema>[] {
  const parsed = usageBodySchema.safeParse(body);
  if (!parsed.success) {
    throw new Rejection(400, "invalid usage events");
  }
  return parsed.data.eventos.flatMap((item) => {
    const one = usageEventSchema.safeParse(item);
    return one.success ? [one.data] : [];
  });
}

type Route = {
  key: string;
  readsBody: boolean;
  run: (body: unknown) => unknown;
};

const ROUTES: Route[] = [
  {
    key: "GET /ajustes",
    readsBody: false,
    run: () => ({
      version: 1,
      config: getGlobalConfig(),
      env: settingsEnv(),
      admins: listAdminIds(),
      bloqueos: listBlockPairs(),
    }),
  },
  {
    key: "POST /avisos",
    readsBody: true,
    run: (body) => ({ puestos: validNotices(body).reduce((total, notice) => total + addNotice(notice), 0) }),
  },
  {
    key: "POST /avisos/vistos",
    readsBody: true,
    run: (body) => ({ vistos: markSeen(body) }),
  },
  {
    key: "POST /uso",
    readsBody: true,
    run: (body) => ({
      anotados: validUsageEvents(body).reduce((total, event) => total + addUsage(event), 0),
    }),
  },
];

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total <= BODY_LIMIT) {
      chunks.push(buffer);
    }
  }
  if (total > BODY_LIMIT) {
    throw new Rejection(413, "body too large");
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Rejection(400, "invalid JSON");
  }
}

export function createDhBridge(): http.Server {
  const answer = async (req: http.IncomingMessage): Promise<string> => {
    const route = ROUTES.find((candidate) => candidate.key === `${req.method} ${req.url}`);
    if (!route) {
      throw new Rejection(404, "not found");
    }
    const body = route.readsBody ? await readJson(req) : null;
    return JSON.stringify(route.run(body));
  };
  return http.createServer((req, res) => {
    answer(req)
      .then((text) => res.writeHead(200, JSON_HEADERS).end(text))
      .catch((error) => {
        const own = error instanceof Rejection;
        const text = JSON.stringify({ error: own ? error.message : "failed" });
        res.writeHead(own ? error.status : 500, JSON_HEADERS).end(text);
      })
      .catch(() => res.destroy());
  });
}

// Opens the socket at `socketPath`. Any failure leaves one [dh] line and the
// app carries on without the bridge. On Windows it always fails: Node opens no
// socket at a file path there.
export function startDhBridge(socketPath: string): http.Server | undefined {
  let logged = false;
  const say = (message: string) => {
    if (!logged) {
      console.log(`[dh] ${message}`);
    }
    logged = true;
  };
  const fail = (error: unknown) =>
    say(
      `could not open the bridge socket at ${socketPath} (${error instanceof Error ? error.message : String(error)}); the app continues without it`,
    );
  try {
    if (Buffer.byteLength(socketPath) > MAX_SOCKET_PATH) {
      throw new Error(`its path is over ${MAX_SOCKET_PATH} bytes: set a shorter one in ODM_DH_SOCKET`);
    }
    const previous = fs.lstatSync(socketPath, { throwIfNoEntry: false });
    if (previous && !previous.isSocket()) {
      throw new Error("path exists and is not a socket");
    }
    if (previous) {
      // Left behind by an earlier start: only a socket may be removed here.
      fs.unlinkSync(socketPath);
    }
    // No data/ folder yet on a server whose database lives elsewhere.
    fs.mkdirSync(path.dirname(socketPath), { recursive: true });
    const server = createDhBridge();
    server.on("error", fail);
    // It hands out the AI keys, so the socket is this user's alone from the
    // moment listen() creates it, not from a chmod afterwards.
    const mask = process.umask(0o177);
    try {
      server.listen(socketPath, () => say("bridge socket ready"));
    } finally {
      process.umask(mask);
    }
    server.unref();
    return server;
  } catch (error) {
    fail(error);
    return undefined;
  }
}
