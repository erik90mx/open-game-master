import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { COMPRESSIBLE_CONTENT_TYPE_REGEX, compress } from 'hono/compress';
import { ZodError } from 'zod';
import type { ContentPack } from '../shared/types.ts';
import type { ContentIndex } from '../engine/content.ts';
import type { Rng } from '../engine/formula.ts';
import type { Llm } from '../gm/llm.ts';
import { compatLlm } from '../gm/llm.ts';
import type { TurnDoc } from '../gm/turn.ts';
import { createTurns } from '../gm/turn.ts';
import { PREPARE_ERROR } from '../gm/prepare.ts';
import { RuleError } from '../engine/error.ts';
import type { AppEnv, SessionResolver } from './auth.ts';
import { createAuth } from './auth.ts';
import type { Config } from './config.ts';
import { config as defaultConfig } from './config.ts';
import type { ArtTable, Frame, LoadedContent } from './content.ts';
import { loadContent, makeContent } from './content.ts';
import type { AppContext } from './context.ts';
import type { OpenOptions } from './db.ts';
import { Database, openDatabase } from './db.ts';
import { HttpError, zodErrorMessage } from './http.ts';
import type { LiveHub } from './live.ts';
import { createLive } from './live.ts';
import { createTable } from './table.ts';
import { startBackupLoop } from './backup.ts';
import { trackedLlm, withUsageScope } from './usage.ts';
import type { Puente } from './puente-tipos.ts';
import { creaPuente } from './puente.ts';
import { destino } from '../gm/destino.ts';
import { ponAjustesComunes, ponPropias } from '../puertos/ajustes.ts';
import { createVoice } from './voice.ts';
import { createMeRoutes } from './routes/me.ts';
import { createContentRoutes } from './routes/content.ts';
import { createCampaignRoutes } from './routes/campaigns.ts';
import { createCharacterRoutes } from './routes/characters.ts';
import { createPlayRoutes } from './routes/play.ts';
import { createPortraitRoutes } from './routes/portraits.ts';
import { createMotorRoutes } from './routes/motor.ts';
import { createLibroRoutes } from './routes/libro.ts';
import { createAmigosRoutes } from './routes/amigos.ts';
import { avisarMiembros } from './avisos.ts';
import { publicNotes } from './historia.ts';
import { RUTA_BASE, RUTA_MOTOR } from '../shared/ruta.ts';
import { etiquetaDe, type Idioma } from '../idiomas/idioma.ts';
import { idiomaDe, traductorDe } from '../idiomas/servidor.ts';

export interface AppDeps {
  db?: Database | string | OpenOptions;
  content?: LoadedContent | ContentPack | ContentIndex;
  session?: SessionResolver;
  fetch?: typeof fetch;
  llm?: Llm;
  now?: () => string;
  newId?: () => string;
  rng?: Rng | (() => Rng);
  config?: Partial<Config>;
  live?: LiveHub;
  heartbeatMs?: number;
  puente?: Puente;
  webDir?: string;
}

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const defaultWebDir = fileURLToPath(new URL('../../dist/web', import.meta.url));

function resolveContent(deps: AppDeps): LoadedContent {
  if (deps.content) {
    if ('ix' in deps.content && 'playerGzip' in deps.content) {
      return deps.content as LoadedContent;
    }
    if ('pack' in deps.content && 'cls' in deps.content) {
      const ix = deps.content as ContentIndex;
      const extra = deps.content as { frames?: Frame[]; art?: Partial<ArtTable> };
      return makeContent(ix.pack, { frames: extra.frames, art: extra.art });
    }
    if ('classes' in deps.content) {
      return makeContent(deps.content as ContentPack);
    }
  }
  return loadContent();
}

function propiasDeConfig(cfg: Config): Record<string, string> {
  return {
    DEFAULT_TEXT_PROVIDER: 'custom',
    OPENAI_COMPAT_BASE_URL: cfg.llmBaseUrl,
    OPENAI_COMPAT_MODEL: cfg.llmModel,
    OPENAI_COMPAT_API_KEY: cfg.llmApiKey ?? '',
    TTS_PROVIDER: cfg.ttsUrl ? 'kokoro' : 'off',
    KOKORO_URL: cfg.ttsUrl ?? '',
    TTS_MODEL: cfg.ttsModel ?? '',
    TTS_VOICE: cfg.ttsVoice ?? '',
    OGM_ESFUERZO: cfg.llmEffort,
  };
}

export function createApp(deps: AppDeps = {}): Hono<AppEnv> {
  const webDir = deps.webDir ?? defaultWebDir;
  const indexPath = join(webDir, 'index.html');
  const cfg: Config = { ...defaultConfig, ...(deps.config ?? {}) };
  const propias = propiasDeConfig(cfg);
  ponPropias(propias);

  const dbInput = deps.db;
  const db =
    dbInput instanceof Database
      ? dbInput
      : typeof dbInput === 'string'
        ? openDatabase(dbInput)
        : dbInput && typeof dbInput === 'object' && 'raw' in dbInput
          ? (dbInput as Database)
          : openDatabase(dbInput ?? { dataDir: cfg.dataDir });
  const injectedContent = deps.content !== undefined;
  const content = resolveContent(deps);
  const cacheIdiomas = new Map<Idioma, LoadedContent>();
  const contentFor = (idioma: Idioma): LoadedContent => {
    if (injectedContent) return content;
    if (idioma === 'es') return content;
    let loaded = cacheIdiomas.get(idioma);
    if (!loaded) {
      loaded = loadContent({ idioma });
      cacheIdiomas.set(idioma, loaded);
    }
    return loaded;
  };
  const live = deps.live ?? createLive({ heartbeatMs: deps.heartbeatMs });
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID());
  const fetchImpl = deps.fetch ?? globalThis.fetch;

  const table = createTable({
    db,
    contentFor,
    live,
    now,
    newId,
    rng: deps.rng,
  });

  const auth = createAuth({
    gameUrl: cfg.gameUrl,
    fetch: fetchImpl,
    resolve: deps.session,
  });

  const puente = deps.puente ?? creaPuente(cfg.puente);
  ponAjustesComunes(null);
  void puente.actualiza();

  const baseLlm: Llm = deps.llm ?? compatLlm({ destino });
  const llm = trackedLlm(baseLlm, db, puente);
  const turns = createTurns({
    llm,
    update: (id, fn) => table.updateTable(id, fn),
    load: (id) => {
      const g = table.loadTable(id);
      if (!g) throw new HttpError(404, 'La partida no existe.');
      return g;
    },
    messages: (id) => db.listAllMessages(id),
    saveTurn: (id, doc) => db.saveTurn(id, doc),
    readTurn: (id) => db.getTurn(id) as TurnDoc | null,
    publish: (id, event) => live.publish(id, event),
    snapshot: (id, kind) => {
      table.snapshot(id, kind);
    },
    newId,
    publicNotes: (id) => publicNotes(db, id),
    onTurnClosed: (id, { first }) => {
      if (first) return;
      const g = table.loadTable(id);
      if (!g) return;
      avisarMiembros(
        puente,
        live,
        g.c,
        'dh_turn',
        `La historia avanzó en «${g.c.title}».`,
        `/dh/partida/${id}`,
      );
    },
    config: { effort: cfg.llmEffort },
  });
  const voice = createVoice({ config: cfg, dataDir: cfg.dataDir, puente });

  const context: AppContext = {
    config: cfg,
    db,
    content,
    contentFor,
    live,
    table,
    auth,
    fetch: fetchImpl,
    now,
    newId,
    rng: deps.rng,
    llm,
    turns,
    voice,
    puente,
  };

  const purgeBefore = new Date(Date.parse(now()) - 30 * 24 * 60 * 60 * 1000).toISOString();
  db.purgeCampaigns(purgeBefore);

  for (const campaign of db.listAllCampaigns()) {
    if (campaign.status === 'preparing') {
      try {
        table.updateTable(campaign.id, (g) => {
          g.c.status = 'lobby';
          g.c.turn.status = 'idle';
          g.c.turn.error = PREPARE_ERROR;
        });
      } catch {
        // Si la partida ya no existe, se ignora.
      }
    } else if (campaign.turn.status === 'thinking' || campaign.turn.status === 'writing') {
      void withUsageScope({ campaignId: campaign.id }, () => turns.resume(campaign.id)).catch(
        () => undefined,
      );
    }
  }

  if (deps.config?.dataDir !== undefined || db.path !== ':memory:') {
    startBackupLoop({ db, dataDir: cfg.dataDir });
  }

  const app = new Hono<AppEnv>();
  const version = pkg.version;

  app.use('*', async (c, next) => {
    try {
      await next();
    } finally {
      c.res.headers.set('X-Content-Type-Options', 'nosniff');
      c.res.headers.set('Referrer-Policy', 'same-origin');
      const path = c.req.path;
      if (
        path === `${RUTA_BASE}/api/content` ||
        path === `${RUTA_BASE}/api/frames` ||
        path === `${RUTA_BASE}/api/nombres`
      ) {
        c.res.headers.set('Cache-Control', 'private, no-cache');
      } else if (path.startsWith(`${RUTA_BASE}/api/`)) {
        const rutaLibro =
          path === `${RUTA_BASE}/api/rulebook` ||
          new RegExp(`^${RUTA_BASE}/api/rulebook/pages/[^/]+$`).test(path);
        const keepCache =
          (rutaLibro ||
            /\/voice\/[^/]+$/.test(path) ||
            /\/portraits\/[^/]+$/.test(path) ||
            path.endsWith('/events')) &&
          c.res.headers.has('Cache-Control');
        if (!keepCache) {
          c.res.headers.set('Cache-Control', 'no-store');
        }
      } else if (path === `${RUTA_BASE}/selector.js`) {
        c.res.headers.set('Cache-Control', 'no-cache');
      } else if (path.startsWith(`${RUTA_BASE}/assets/`)) {
        c.res.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (path.startsWith(RUTA_BASE)) {
        c.res.headers.set('Cache-Control', 'no-cache');
      }
    }
  });

  const comprimir = compress({
    contentTypeFilter: (type) =>
      !type.toLowerCase().includes('text/event-stream') &&
      COMPRESSIBLE_CONTENT_TYPE_REGEX.test(type),
  });
  app.use(`${RUTA_BASE}/api/*`, comprimir);
  app.use(`${RUTA_BASE}/assets/*`, comprimir);

  app.use(`${RUTA_BASE}/api/*`, async (c, next) => {
    await next();
    const response = c.res;
    if (response.status < 400) return;
    if (!(response.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return;
    const idioma = idiomaDe(c.req.raw);
    if (idioma === 'es') return;
    let body: unknown;
    try {
      body = await response.clone().json();
    } catch {
      return;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return;
    const record = body as Record<string, unknown>;
    if (typeof record.error !== 'string') return;
    const translated = { ...record, error: traductorDe(idioma).linea(record.error) };
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    headers.set('content-type', 'application/json; charset=utf-8');
    c.res = new Response(JSON.stringify(translated), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });

  app.use(`${RUTA_BASE}/api/*`, async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'POST' || method === 'PATCH' || method === 'DELETE' || method === 'PUT') {
      const origin = c.req.header('origin');
      if (origin !== undefined) {
        let sameHost = false;
        try {
          const parsed = new URL(origin);
          const host = c.req.header('host') || new URL(c.req.url).host;
          // Detrás del proxy, Host es el interno y X-Forwarded-Host el público. Es seguro
          // aceptar el primero de esa cabecera porque un sitio ajeno no puede añadirla a una
          // petición del navegador sin ganar antes el preflight CORS, que aquí no se concede.
          const reenviado = (c.req.header('x-forwarded-host') ?? '').split(',')[0]?.trim();
          sameHost =
            parsed.host === host ||
            (reenviado !== undefined && reenviado !== '' && parsed.host === reenviado);
        } catch {
          sameHost = false;
        }
        if (!sameHost) return c.json({ error: 'Origen no permitido.' }, 403);
      }
    }
    await next();
  });

  app.use(`${RUTA_BASE}/api/*`, async (c, next) => {
    const path = c.req.path;
    const open =
      path === `${RUTA_BASE}/api/health` ||
      path === `${RUTA_BASE}/api/content` ||
      path === `${RUTA_BASE}/api/frames` ||
      path === `${RUTA_BASE}/api/nombres`;
    if (open) {
      await next();
      return;
    }
    const user = await auth.resolve(c);
    c.set('user', user);
    const isMe = path === `${RUTA_BASE}/api/me`;
    if (!isMe && !user) return c.json({ error: 'Necesitas iniciar sesión.' }, 401);
    await next();
  });

  app.onError((error, c) => {
    const fail = (
      status: 400 | 401 | 403 | 404 | 409 | 500 | 503,
      message: string,
    ): Response => {
      const response = c.json({ error: message }, status);
      response.headers.set('X-Content-Type-Options', 'nosniff');
      response.headers.set('Referrer-Policy', 'same-origin');
      const path = c.req.path;
      response.headers.set(
        'Cache-Control',
        path === `${RUTA_BASE}/api/content` ||
        path === `${RUTA_BASE}/api/frames` ||
        path === `${RUTA_BASE}/api/nombres`
          ? 'private, no-cache'
          : 'no-store',
      );
      return response;
    };
    if (error instanceof HttpError) {
      return fail(
        error.status as 400 | 401 | 403 | 404 | 409 | 500 | 503,
        error.message,
      );
    }
    if (error instanceof RuleError) return fail(400, error.message);
    if (error instanceof ZodError) return fail(400, zodErrorMessage(error));
    console.error(
      `[${c.req.method} ${c.req.path}]`,
      error instanceof Error ? error.stack ?? error.message : String(error),
    );
    return fail(500, 'Error interno del servidor.');
  });

  app.get(`${RUTA_BASE}/api/health`, (c) => c.json({ ok: true, version }));

  app.route(`${RUTA_BASE}/api`, createMeRoutes(context));
  app.route(`${RUTA_BASE}/api`, createContentRoutes(context));
  app.route(`${RUTA_BASE}/api`, createCampaignRoutes(context));
  app.route(`${RUTA_BASE}/api`, createCharacterRoutes(context));
  app.route(`${RUTA_BASE}/api`, createPortraitRoutes(context));
  app.route(`${RUTA_BASE}/api`, createLibroRoutes(context));
  app.route(`${RUTA_BASE}/api`, createAmigosRoutes(context));
  app.route(`${RUTA_BASE}/api`, createPlayRoutes(context));
  app.route(RUTA_MOTOR, createMotorRoutes(context));


  let indexCache: { mtimeMs: number; size: number; html: string } | null = null;
  const readIndex = (): string | null => {
    try {
      const stats = statSync(indexPath);
      if (!indexCache || indexCache.mtimeMs !== stats.mtimeMs || indexCache.size !== stats.size) {
        indexCache = {
          mtimeMs: stats.mtimeMs,
          size: stats.size,
          html: readFileSync(indexPath, 'utf8'),
        };
      }
      return indexCache.html;
    } catch {
      return null;
    }
  };
  const withLanguage = (html: string, lang: string): string =>
    html.replace(/<html\b[^>]*>/i, (tag) => {
      const langAttr = /(?<![-\w])lang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i;
      if (langAttr.test(tag)) return tag.replace(langAttr, `lang="${lang}"`);
      return tag.replace(/>$/, ` lang="${lang}">`);
    });
  const servePage = (c: Context<AppEnv>) => {
    const html = readIndex();
    if (html === null) return c.text('No encontrado', 404);
    const lang = etiquetaDe(idiomaDe(c.req.raw));
    const body = withLanguage(html, lang);
    return c.body(body, 200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      Vary: ['Cookie', 'Accept-Language'].join(', '),
      'Content-Length': String(Buffer.byteLength(body)),
    });
  };

  app.all(`${RUTA_BASE}/api/*`, (c) => c.json({ error: 'No encontrado' }, 404));
  app.get(RUTA_BASE, servePage);
  app.get(`${RUTA_BASE}/`, servePage);
  app.get(`${RUTA_BASE}/index.html`, servePage);
  app.use(
    `${RUTA_BASE}/*`,
    serveStatic({
      root: webDir,
      rewriteRequestPath: (path) => path.slice(RUTA_BASE.length) || '/',
    }),
  );
  app.get(`${RUTA_BASE}/*`, servePage);

  return app;
}
