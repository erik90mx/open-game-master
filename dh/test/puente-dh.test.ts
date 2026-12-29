import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { User } from '../src/shared/types.ts';
import { LlmError, compatLlm, scriptedLlm, type ChatMessage } from '../src/gm/llm.ts';
import { destino, PAGO_SOLO_ADMINS } from '../src/gm/destino.ts';
import { createApp } from '../src/server/app.ts';
import type { SessionResolver } from '../src/server/auth.ts';
import { openDatabase } from '../src/server/db.ts';
import { createLive } from '../src/server/live.ts';
import { creaPuente } from '../src/server/puente.ts';
import { trackedLlm, withUsageScope } from '../src/server/usage.ts';
import { createVoice } from '../src/server/voice.ts';
import { readConfig } from '../src/server/config.ts';
import {
  getGlobalConfig,
  estanBloqueados,
  ponAjustesComunes,
  ponPropias,
  variableComun,
} from '../src/puertos/ajustes.ts';
import {
  authHeaders,
  content,
  createCampaign,
  makeDraft,
  makeMessage,
} from './servidor-fixture.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate: () => boolean | Promise<boolean>, timeout = 3500): Promise<void> => {
  const start = Date.now();
  for (;;) {
    if (await predicate()) return;
    if (Date.now() - start > timeout) throw new Error('Tiempo de espera agotado.');
    await sleep(10);
  }
};

interface BridgeState {
  config: unknown;
  env: Record<string, string>;
  admins: string[];
  bloqueos: Array<[string, string]>;
}

interface FakeBridge {
  ruta: string;
  state: BridgeState;
  delayMs: number;
  garbage: boolean;
  requests: Array<{ method: string; url: string; body: unknown }>;
  uso: Array<Record<string, unknown>>;
  close: () => Promise<void>;
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch {
      // La limpieza de pruebas no debe tapar el fallo.
    }
  }
  ponAjustesComunes(null);
  ponPropias({});
});

async function startBridge(dir: string, initial: BridgeState, name = 'puente.sock'): Promise<FakeBridge> {
  const ruta = join(dir, name);
  const bridge: FakeBridge = {
    ruta,
    state: initial,
    delayMs: 0,
    garbage: false,
    requests: [],
    uso: [],
    close: async () => undefined,
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      void (async () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: unknown = null;
        if (raw) {
          try {
            body = JSON.parse(raw) as unknown;
          } catch {
            body = raw;
          }
        }
        bridge.requests.push({ method: req.method ?? '', url: req.url ?? '', body });
        if (bridge.delayMs > 0) await sleep(bridge.delayMs);
        if (req.method === 'GET' && req.url === '/ajustes') {
          if (bridge.garbage) {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end('{esto no es json');
            return;
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ version: 1, ...bridge.state }));
          return;
        }
        if (req.method === 'POST' && req.url === '/uso') {
          const eventos = (body as { eventos?: Array<Record<string, unknown>> })?.eventos ?? [];
          bridge.uso.push(...eventos);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{}');
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      })().catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(ruta, () => resolve());
  });
  bridge.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  cleanups.push(() => bridge.close());
  return bridge;
}

interface FakeLlm {
  url: string;
  nombre: string;
  calls: Array<{ body: Record<string, unknown>; authorization: string | null }>;
  close: () => Promise<void>;
}

async function startFakeLlm(nombre: string): Promise<FakeLlm> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      if (req.method !== 'POST') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (!(req.url ?? '').endsWith('/chat/completions')) {
        res.writeHead(404);
        res.end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      llm.calls.push({ body, authorization: req.headers.authorization ?? null });
      const args = JSON.stringify({ nombre: `Nuevo ${nombre}` });
      const sse = [
        `data: ${JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'entregar_personaje', arguments: args },
                  },
                ],
              },
            },
          ],
        })}\n\n`,
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":3}}\n\n',
        'data: [DONE]\n\n',
      ].join('');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(sse);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const llm: FakeLlm = {
    url: `http://127.0.0.1:${port}`,
    nombre,
    calls: [],
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  cleanups.push(() => llm.close());
  return llm;
}

interface FakeTts {
  url: string;
  calls: Array<Record<string, unknown>>;
  close: () => Promise<void>;
}

async function startFakeTts(): Promise<FakeTts> {
  const calls: Array<Record<string, unknown>> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      if (req.method !== 'POST' || !(req.url ?? '').endsWith('/audio/speech')) {
        res.writeHead(404);
        res.end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      calls.push(body);
      const audio = Buffer.from(`[${String(body.input ?? '')}]`, 'utf8');
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(audio.length) });
      res.end(audio);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  const tts: FakeTts = {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  cleanups.push(() => tts.close());
  return tts;
}

function sessionDe(users: Record<string, User>): SessionResolver {
  return (c) => {
    const cookie = c.req.header('cookie') ?? '';
    const token = /(?:^|;\s*)odm_session=([^;]+)/.exec(cookie)?.[1] ?? '';
    return users[token] ?? null;
  };
}

describe('puente con Open Game Master', () => {
  test('actualiza trae ajustes, reutiliza 1500 ms y conserva lo último si llega basura', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const bridge = await startBridge(dir, {
      config: { sharedHost: { paidAi: 'admins' } },
      env: { OPENAI_COMPAT_MODEL: 'modelo-uno' },
      admins: ['7'],
      bloqueos: [['1', '2']],
    });
    ponAjustesComunes(null);
    ponPropias({ OPENAI_COMPAT_MODEL: 'propia' });
    const puente = creaPuente(bridge.ruta);
    cleanups.push(() => puente.cierra());
    const lecturas = () => bridge.requests.filter((r) => r.method === 'GET' && r.url === '/ajustes').length;

    await puente.actualiza();
    expect(puente.vivo).toBe(true);
    expect(lecturas()).toBe(1);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('modelo-uno');
    expect(puente.admins().has('7')).toBe(true);
    expect(estanBloqueados('1', '2')).toBe(true);
    expect(estanBloqueados('2', '1')).toBe(true);
    expect(estanBloqueados('1', '3')).toBe(false);
    expect(getGlobalConfig().sharedHost.paidAi).toBe('admins');

    bridge.state = {
      config: { sharedHost: { paidAi: 'admins' } },
      env: { OPENAI_COMPAT_MODEL: 'modelo-dos' },
      admins: ['9'],
      bloqueos: [],
    };
    await puente.actualiza();
    expect(lecturas()).toBe(1);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('modelo-uno');

    await sleep(1550);
    await puente.actualiza();
    expect(lecturas()).toBe(2);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('modelo-dos');
    expect(puente.admins().has('9')).toBe(true);

    bridge.garbage = true;
    await sleep(1550);
    await puente.actualiza();
    expect(puente.vivo).toBe(false);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('modelo-dos');
    expect(puente.admins().has('9')).toBe(true);
  });

  test('si nunca leyó valen las propias con basura, caído o lento', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const basura = await startBridge(
      dir,
      { config: null, env: { OPENAI_COMPAT_MODEL: 'no' }, admins: [], bloqueos: [] },
      'basura.sock',
    );
    basura.garbage = true;
    ponPropias({ OPENAI_COMPAT_MODEL: 'propia-1' });
    const p1 = creaPuente(basura.ruta);
    cleanups.push(() => p1.cierra());
    await p1.actualiza();
    expect(p1.vivo).toBe(false);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('propia-1');

    const lento = await startBridge(
      dir,
      { config: null, env: { OPENAI_COMPAT_MODEL: 'no' }, admins: [], bloqueos: [] },
      'lento.sock',
    );
    lento.delayMs = 2000;
    ponPropias({ OPENAI_COMPAT_MODEL: 'propia-2' });
    const p2 = creaPuente(lento.ruta);
    cleanups.push(() => p2.cierra());
    const inicio = Date.now();
    await p2.actualiza();
    const transcurrido = Date.now() - inicio;
    expect(transcurrido).toBeGreaterThanOrEqual(700);
    expect(transcurrido).toBeLessThan(1000);
    expect(p2.vivo).toBe(false);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('propia-2');

    ponPropias({ OPENAI_COMPAT_MODEL: 'propia-3' });
    const p3 = creaPuente(join(dir, 'no-existe.sock'));
    cleanups.push(() => p3.cierra());
    await p3.actualiza();
    expect(p3.vivo).toBe(false);
    expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('propia-3');
  });

  test('avisos, vistos y uso se envían sin esperar; uso junta, tope 200 y cierra vacía', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const bridge = await startBridge(dir, {
      config: null,
      env: {},
      admins: [],
      bloqueos: [],
    });
    const puente = creaPuente(bridge.ruta);
    cleanups.push(() => puente.cierra());

    puente.avisa([{ userId: 'u1', kind: 'turno', body: 'Listo', href: '/dh/', campaignId: 'c1' }]);
    puente.vistos('u1', 'c1');
    await waitFor(() =>
      bridge.requests.some((r) => r.url === '/avisos') &&
      bridge.requests.some((r) => r.url === '/avisos/vistos'),
    );
    expect(bridge.requests.find((r) => r.url === '/avisos')?.body).toEqual({
      avisos: [{ userId: 'u1', kind: 'turno', body: 'Listo', href: '/dh/', campaignId: 'c1' }],
    });
    expect(bridge.requests.find((r) => r.url === '/avisos/vistos')?.body).toEqual({
      userId: 'u1',
      campaignId: 'c1',
    });

    puente.uso({
      campaignId: 'c1',
      userId: 'u1',
      kind: 'text',
      role: 'story',
      backend: 'custom',
      model: 'modelo',
      paid: false,
      inputTokens: 12,
      outputTokens: 4,
      durationMs: 25,
    });
    expect(bridge.uso).toHaveLength(0);
    await waitFor(() => bridge.uso.length === 1, 3500);
    expect(bridge.uso[0]).toMatchObject({
      campaignId: 'c1',
      userId: 'u1',
      kind: 'text',
      role: 'story',
      backend: 'custom',
      model: 'modelo',
      paid: false,
      inputTokens: 12,
      outputTokens: 4,
      durationMs: 25,
      at: expect.any(String),
    });

    for (let index = 0; index < 205; index += 1) {
      puente.uso({
        campaignId: `lote-${index}`,
        userId: 'u1',
        kind: 'text',
        role: 'utility',
        backend: 'local',
        model: 'm',
        paid: false,
      });
    }
    puente.cierra();
    expect(() => puente.cierra()).not.toThrow();
    await waitFor(() => bridge.uso.length >= 201, 1500);
    const ids = bridge.uso.map((evento) => String(evento.campaignId));
    expect(ids).toHaveLength(201);
    expect(ids).not.toContain('lote-0');
    expect(ids).toContain('lote-204');
  });

  test('cambia modelo, dirección, clave, creatividad y voz entre dos llamadas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataDir = join(dir, 'datos');
    const llmUno = await startFakeLlm('Uno');
    const llmDos = await startFakeLlm('Dos');
    const ttsUno = await startFakeTts();
    const ttsDos = await startFakeTts();
    const configUno = {
      text: {
        provider: 'custom',
        customBaseUrl: `${llmUno.url}/v1`,
        customModel: 'modelo-uno',
        customApiKey: 'clave-uno',
      },
      sampling: {
        profile: '',
        story: { temperature: 0.25 },
        utility: { temperature: 0.25 },
      },
      speech: {
        ttsProvider: 'kokoro',
        kokoroUrl: ttsUno.url,
        ttsModel: 'tts-modelo-uno',
        ttsVoice: 'voz-uno',
      },
      sharedHost: { paidAi: 'everyone' },
    };
    const bridge = await startBridge(dir, {
      config: configUno,
      env: {
        OPENAI_COMPAT_BASE_URL: `${llmUno.url}/v1`,
        OPENAI_COMPAT_MODEL: 'modelo-uno',
        OGM_ESFUERZO: 'high',
      },
      admins: ['7'],
      bloqueos: [],
    });
    const users: Record<string, User> = {
      'tok-ana': { id: '42', name: 'Ana', avatar: null, isAdmin: false },
      'tok-beto': { id: '7', name: 'Beto', avatar: null, isAdmin: true },
    };
    const db = openDatabase(':memory:');
    const live = createLive();
    const app = createApp({
      db,
      content,
      live,
      session: sessionDe(users),
      config: {
        dataDir,
        puente: bridge.ruta,
        ttsUrl: null,
        ttsVoice: null,
        ttsModel: null,
      },
    });
    cleanups.push(() => {
      live.close();
      db.close();
    });

    const sugerir = (token = 'tok-ana') =>
      app.request('/dh/api/characters/suggest', {
        method: 'POST',
        headers: authHeaders(token, { 'content-type': 'application/json' }),
        body: JSON.stringify({ draft: makeDraft('Borrador'), want: 'nombre' }),
      });
    const primera = await sugerir();
    expect(primera.status).toBe(200);
    expect(await primera.json()).toEqual({ nombre: 'Nuevo Uno' });
    expect(llmUno.calls).toHaveLength(1);
    expect(llmDos.calls).toHaveLength(0);
    expect(llmUno.calls[0]!.authorization).toBe('Bearer clave-uno');
    expect(llmUno.calls[0]!.body.model).toBe('modelo-uno');
    expect(llmUno.calls[0]!.body.temperature).toBe(0.25);

    const campaign = await createCampaign(app, 'tok-ana', 'Voz');
    const mensajeUno = makeMessage(campaign.id, 1, 'Hola mundo.', 'gm');
    db.tx(() => db.insertMessage(campaign.id, mensajeUno));
    const vozUno = await app.request(`/dh/api/campaigns/${campaign.id}/voice/${mensajeUno.id}`, {
      headers: authHeaders('tok-ana'),
    });
    expect(vozUno.status).toBe(200);
    await vozUno.arrayBuffer();
    expect(ttsUno.calls.length).toBeGreaterThan(0);
    expect(ttsUno.calls[0]).toMatchObject({ model: 'tts-modelo-uno', voice: 'voz-uno' });
    expect(ttsDos.calls).toHaveLength(0);

    const configDos = {
      ...configUno,
      text: {
        provider: 'custom',
        customBaseUrl: `${llmDos.url}/v1`,
        customModel: 'modelo-dos',
        customApiKey: 'clave-dos',
      },
      sampling: {
        profile: '',
        story: { temperature: 0.9 },
        utility: { temperature: 0.9 },
      },
      speech: {
        ttsProvider: 'kokoro',
        kokoroUrl: ttsDos.url,
        ttsModel: 'tts-modelo-dos',
        ttsVoice: 'voz-dos',
      },
    };
    bridge.state = {
      config: configDos,
      env: {
        OPENAI_COMPAT_BASE_URL: `${llmDos.url}/v1`,
        OPENAI_COMPAT_MODEL: 'modelo-dos',
        OGM_ESFUERZO: 'high',
      },
      admins: ['7'],
      bloqueos: [],
    };
    await sleep(1550);
    const segunda = await sugerir();
    expect(segunda.status).toBe(200);
    expect(await segunda.json()).toEqual({ nombre: 'Nuevo Dos' });
    expect(llmUno.calls).toHaveLength(1);
    expect(llmDos.calls).toHaveLength(1);
    expect(llmDos.calls[0]!.authorization).toBe('Bearer clave-dos');
    expect(llmDos.calls[0]!.body.model).toBe('modelo-dos');
    expect(llmDos.calls[0]!.body.temperature).toBe(0.9);

    const mensajeDos = makeMessage(campaign.id, 2, 'Hola mundo.', 'gm');
    db.tx(() => db.insertMessage(campaign.id, mensajeDos));
    const ttsUnoAntes = ttsUno.calls.length;
    const vozDos = await app.request(`/dh/api/campaigns/${campaign.id}/voice/${mensajeDos.id}`, {
      headers: authHeaders('tok-ana'),
    });
    expect(vozDos.status).toBe(200);
    await vozDos.arrayBuffer();
    expect(ttsDos.calls.length).toBeGreaterThan(0);
    expect(ttsDos.calls[0]).toMatchObject({ model: 'tts-modelo-dos', voice: 'voz-dos' });
    expect(ttsUno.calls).toHaveLength(ttsUnoAntes);
  });

  test('anota uso de texto y tts con el dueño de la partida y los caracteres', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataDir = join(dir, 'datos');
    const llmFalso = await startFakeLlm('Uno');
    const ttsFalso = await startFakeTts();
    const bridge = await startBridge(dir, {
      config: {
        text: {
          provider: 'custom',
          customBaseUrl: `${llmFalso.url}/v1`,
          customModel: 'modelo-real',
          customApiKey: 'clave-real',
        },
        sampling: { profile: '', story: {}, utility: {} },
        speech: {
          ttsProvider: 'kokoro',
          kokoroUrl: ttsFalso.url,
          ttsModel: 'tts-modelo',
          ttsVoice: 'tts-voz',
        },
        sharedHost: { paidAi: 'everyone' },
      },
      env: { OPENAI_COMPAT_BASE_URL: `${llmFalso.url}/v1`, OPENAI_COMPAT_MODEL: 'modelo-real' },
      admins: [],
      bloqueos: [],
    });
    const puente = creaPuente(bridge.ruta);
    cleanups.push(() => puente.cierra());
    await puente.actualiza();
    const db = openDatabase(':memory:');
    const live = createLive();
    const ana: User = { id: '42', name: 'Ana', avatar: null, isAdmin: false };
    const app = createApp({
      db,
      content,
      live,
      session: () => ana,
      llm: scriptedLlm([]),
      puente,
      config: { dataDir, ttsUrl: null, ttsVoice: null, ttsModel: null },
    });
    cleanups.push(() => {
      live.close();
      db.close();
    });
    const campaign = await createCampaign(app, 'tok-ana', 'Uso');

    const llm = trackedLlm(compatLlm({ destino }), db, puente);
    const respuesta = await withUsageScope({ campaignId: campaign.id }, () =>
      llm.chat([{ role: 'user', content: 'Hola' }]),
    );
    expect(respuesta.model).toBe('modelo-real');
    expect(respuesta.usage).toEqual({ prompt: 11, completion: 3 });

    const voz = createVoice({
      config: { ...readConfig({}), dataDir, ttsUrl: null, ttsVoice: null, ttsModel: null },
      dataDir,
      puente,
    });
    const audio = await voz.audio(campaign.id, 'msg-uso', 'Hola mundo.', ana.id);
    if ('stream' in audio) {
      const reader = audio.stream.getReader();
      for (;;) {
        const parte = await reader.read();
        if (parte.done) break;
      }
    }
    await waitFor(() =>
      existsSync(join(dataDir, 'voz')) && readdirSync(join(dataDir, 'voz')).length > 0,
    );
    puente.cierra();
    await waitFor(() => bridge.uso.length >= 2, 1500);
    const texto = bridge.uso.find((evento) => evento.kind === 'text');
    const vozEvento = bridge.uso.find((evento) => evento.kind === 'tts');
    expect(texto).toMatchObject({
      campaignId: campaign.id,
      userId: '42',
      kind: 'text',
      role: 'story',
      backend: 'custom',
      model: 'modelo-real',
      paid: false,
      inputTokens: 11,
      outputTokens: 3,
    });
    expect(vozEvento).toMatchObject({
      campaignId: campaign.id,
      userId: '42',
      kind: 'tts',
      role: 'narration',
      backend: 'kokoro',
      model: 'tts-modelo',
      paid: false,
      units: 'Hola mundo.'.length,
    });
  });

  test('la IA de pago solo la usan mesas de administradores con el puente vivo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataDir = join(dir, 'datos');
    const bridge = await startBridge(dir, {
      config: {
        text: {
          provider: 'custom',
          customBaseUrl: 'https://api.example.test/v1',
          customModel: 'modelo-pago',
          customApiKey: 'clave-pago',
        },
        sampling: { profile: '', story: {}, utility: {} },
        sharedHost: { paidAi: 'admins' },
      },
      env: {},
      admins: ['7'],
      bloqueos: [],
    });
    const puente = creaPuente(bridge.ruta);
    cleanups.push(() => puente.cierra());
    await puente.actualiza();
    const db = openDatabase(':memory:');
    const live = createLive();
    const users: Record<string, User> = {
      'tok-ana': { id: '42', name: 'Ana', avatar: null, isAdmin: false },
      'tok-beto': { id: '7', name: 'Beto', avatar: null, isAdmin: true },
    };
    const pasos = scriptedLlm([
      {
        calls: [
          {
            name: 'entregar_personaje',
            arguments: JSON.stringify({ nombre: 'Permitido' }),
          },
        ],
      },
    ]);
    const app = createApp({
      db,
      content,
      live,
      session: sessionDe(users),
      llm: pasos,
      puente,
      config: { dataDir, ttsUrl: null, ttsVoice: null, ttsModel: null },
    });
    cleanups.push(() => {
      live.close();
      db.close();
    });
    const sugerir = (token: string) =>
      app.request('/dh/api/characters/suggest', {
        method: 'POST',
        headers: authHeaders(token, { 'content-type': 'application/json' }),
        body: JSON.stringify({ draft: makeDraft('Borrador'), want: 'nombre' }),
      });

    const prohibida = await sugerir('tok-ana');
    expect(prohibida.status).toBe(503);
    expect(await prohibida.json()).toEqual({ error: PAGO_SOLO_ADMINS });
    expect(pasos.requests).toHaveLength(0);

    const permitida = await sugerir('tok-beto');
    expect(permitida.status).toBe(200);
    expect(await permitida.json()).toEqual({ nombre: 'Permitido' });
    expect(pasos.requests).toHaveLength(1);

    const campanaAna = await createCampaign(app, 'tok-ana', 'Ana');
    const llmAjeno = trackedLlm(scriptedLlm([{ text: 'no' }]), db, puente);
    let error: unknown;
    try {
      await withUsageScope({ campaignId: campanaAna.id }, () =>
        llmAjeno.chat([{ role: 'user', content: 'Hola' }] as ChatMessage[]),
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).message).toBe(PAGO_SOLO_ADMINS);
    expect((error as LlmError).retry).toBe(false);

    const campanaBeto = await createCampaign(app, 'tok-beto', 'Beto');
    const llmPropio = trackedLlm(scriptedLlm([{ text: 'sí' }]), db, puente);
    const permitido = await withUsageScope({ campaignId: campanaBeto.id }, () =>
      llmPropio.chat([{ role: 'user', content: 'Hola' }]),
    );
    expect(permitido.text).toBe('sí');

    ponAjustesComunes(null);
    const inerte = trackedLlm(scriptedLlm([{ text: 'sin puente' }]), db);
    const sinPuente = await withUsageScope({ campaignId: campanaAna.id }, () =>
      inerte.chat([{ role: 'user', content: 'Hola' }]),
    );
    expect(sinPuente.text).toBe('sin puente');
  });
  test('la voz de pago queda negada a una mesa que no es de administrador', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const dataDir = join(dir, 'datos');
    const bridge = await startBridge(dir, {
      config: {
        speech: {
          ttsProvider: 'openai',
          ttsBaseUrl: 'https://api.example.test/v1',
          ttsModel: 'tts-pago',
          ttsVoice: 'voz-pago',
          ttsApiKey: 'clave-voz',
        },
        sharedHost: { paidAi: 'admins' },
      },
      env: {},
      admins: ['7'],
      bloqueos: [],
    });
    const users: Record<string, User> = {
      'tok-ana': { id: '42', name: 'Ana', avatar: null, isAdmin: false },
      'tok-beto': { id: '7', name: 'Beto', avatar: null, isAdmin: true },
    };
    const db = openDatabase(':memory:');
    const live = createLive();
    const app = createApp({
      db,
      content,
      live,
      session: sessionDe(users),
      config: { dataDir, puente: bridge.ruta, ttsUrl: null, ttsVoice: null, ttsModel: null },
    });
    cleanups.push(() => {
      live.close();
      db.close();
    });
    const campaign = await createCampaign(app, 'tok-ana', 'Voz paga');
    const mensaje = makeMessage(campaign.id, 1, 'Hola mundo.', 'gm');
    db.tx(() => db.insertMessage(campaign.id, mensaje));
    const respuesta = await app.request(`/dh/api/campaigns/${campaign.id}/voice/${mensaje.id}`, {
      headers: authHeaders('tok-ana'),
    });
    expect(respuesta.status).toBe(403);
    expect(await respuesta.json()).toEqual({ error: PAGO_SOLO_ADMINS });
  });

  test('la clave del panel nunca viaja al auxiliar de otra dirección', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-puente-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const llmA = await startFakeLlm('A');
    const llmB = await startFakeLlm('B');
    const bridge = await startBridge(dir, {
      config: {
        text: {
          provider: 'custom',
          customBaseUrl: `${llmA.url}/v1`,
          customModel: 'narrador',
          customApiKey: 'clave-panel',
          utilityProvider: 'custom',
          utilityModel: 'auxiliar',
          utilityBaseUrl: `${llmB.url}/v1`,
          utilityApiKey: '',
        },
        sampling: { profile: '', story: {}, utility: {} },
        sharedHost: { paidAi: 'everyone' },
      },
      env: {},
      admins: [],
      bloqueos: [],
    });
    const puente = creaPuente(bridge.ruta);
    cleanups.push(() => puente.cierra());
    await puente.actualiza();
    const llm = compatLlm({ destino });
    await llm.chat([{ role: 'user', content: 'hola' }], { role: 'utility' });
    await llm.chat([{ role: 'user', content: 'hola' }], { role: 'story' });
    expect(llmB.calls).toHaveLength(1);
    expect(llmB.calls[0]!.authorization).toBeNull();
    expect(llmB.calls[0]!.body.model).toBe('auxiliar');
    expect(llmA.calls).toHaveLength(1);
    expect(llmA.calls[0]!.authorization).toBe('Bearer clave-panel');
    expect(llmA.calls[0]!.body.model).toBe('narrador');
  });
});
