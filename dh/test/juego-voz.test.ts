import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { planSpeech, speechRequests, speechText } from '@/lib/tts-segments';
import { pruneVoiceCache, VOICE_UNAVAILABLE } from '../src/server/voice.ts';
import { authHeaders, createCampaign, makeMessage } from './servidor-fixture.ts';
import { makeJuegoApp } from './juego-base.ts';
import type { JuegoApp } from './juego-base.ts';

interface TtsFalso {
  url: string;
  calls: Array<Record<string, unknown>>;
  status: number;
  delayMs: number;
  close: () => Promise<void>;
}

const apps: JuegoApp[] = [];
const servers: TtsFalso[] = [];
const dirs: string[] = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
  for (const app of apps.splice(0)) app.cleanup();
  for (const server of servers.splice(0)) await server.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function startTts(options: { status?: number; delayMs?: number } = {}): Promise<TtsFalso> {
  const state: TtsFalso = {
    url: '',
    calls: [],
    status: options.status ?? 200,
    delayMs: options.delayMs ?? 0,
    close: async () => undefined,
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      void (async () => {
        if (req.method !== 'POST' || req.url !== '/v1/audio/speech') {
          res.writeHead(404);
          res.end();
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
        state.calls.push(body);
        if (state.delayMs > 0) await sleep(state.delayMs);
        if (state.status !== 200) {
          res.writeHead(state.status, { 'content-type': 'application/json' });
          res.end('{"error":"caído"}');
          return;
        }
        const audio = Buffer.from(`[${String(body.input ?? '')}]`, 'utf8');
        res.writeHead(200, {
          'content-type': 'audio/mpeg',
          'content-length': String(audio.length),
        });
        res.end(audio);
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  state.url = `http://127.0.0.1:${port}`;
  state.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  servers.push(state);
  return state;
}

const largo =
  'Primera frase del puerto que suena con calma y claridad. ' +
  Array.from({ length: 26 }, (_, i) => `Frase ${i + 2} junto al agua y las redes.`).join(' ');

const peticionesDe = (texto: string) =>
  speechRequests(planSpeech(speechText(texto), { narratorVoice: 'voz', cast: [], lines: [] }));

const audioDe = (texto: string) =>
  Buffer.concat(
    peticionesDe(texto).map((peticion) => Buffer.from(`[${peticion.text}]`, 'utf8')),
  );

async function montarVoz(app: JuegoApp, texto = largo) {
  const campaign = await createCampaign(app.app, 'tok-ana', 'Voz');
  const mensaje = makeMessage(campaign.id, 1, texto, 'gm');
  app.db.tx(() => {
    app.db.insertMessage(campaign.id, mensaje);
  });
  return { campaign, mensaje };
}

function pedirVoz(app: JuegoApp, campaignId: string, messageId: string) {
  return app.app.request(`/dh/api/campaigns/${campaignId}/voice/${messageId}`, {
    headers: authHeaders('tok-ana'),
  });
}

describe('voz del servidor', () => {
  test('partes en orden, archivo en caché y rango 206', async () => {
    const tts = await startTts();
    const app = makeJuegoApp({
      config: { ttsUrl: tts.url, ttsVoice: 'voz', ttsModel: 'modelo' },
    });
    apps.push(app);
    const { campaign, mensaje } = await montarVoz(app);

    const requests = peticionesDe(largo);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    const expected = audioDe(largo);

    const vivo = await pedirVoz(app, campaign.id, mensaje.id);
    expect(vivo.status).toBe(200);
    expect(vivo.headers.get('content-type')).toContain('audio/mpeg');
    expect(vivo.headers.get('cache-control')).toBe('no-store');
    expect(vivo.headers.get('x-accel-buffering')).toBe('no');
    expect(vivo.headers.get('x-voz-partes')).toBeNull();
    const bajado = Buffer.from(await vivo.arrayBuffer());
    expect(bajado.equals(expected)).toBe(true);
    expect(tts.calls).toHaveLength(requests.length);
    expect(tts.calls.map((call) => String(call.input)).sort()).toEqual(
      requests.map((request) => request.text).sort(),
    );
    expect(tts.calls[0]).toMatchObject({ model: 'modelo', voice: 'voz', response_format: 'mp3' });

    const guardado = await pedirVoz(app, campaign.id, mensaje.id);
    expect(guardado.status).toBe(200);
    expect(guardado.headers.get('content-type')).toContain('audio/mpeg');
    expect(guardado.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(guardado.headers.get('x-voz-partes')).toBeNull();
    expect(Buffer.from(await guardado.arrayBuffer()).equals(expected)).toBe(true);
    expect(tts.calls).toHaveLength(requests.length);
    const vozDir = join(app.dataDir, 'voz');
    expect(readdirSync(vozDir).some((name) => name.endsWith('.mp3'))).toBe(true);

    const rango = await app.app.request(
      `/dh/api/campaigns/${campaign.id}/voice/${mensaje.id}`,
      { headers: authHeaders('tok-ana', { range: 'bytes=1-4' }) },
    );
    expect(rango.status).toBe(206);
    expect(rango.headers.get('accept-ranges')).toBe('bytes');
    expect(rango.headers.get('content-range')).toBe(`bytes 1-4/${expected.length}`);
    expect(Buffer.from(await rango.arrayBuffer()).equals(expected.subarray(1, 5))).toBe(true);
    expect(tts.calls).toHaveLength(requests.length);

    const me = await app.app.request('/dh/api/me', { headers: authHeaders('tok-ana') });
    expect(await me.json()).toMatchObject({ voice: true });
  });

  test('dos oyentes a la vez piden una sola vez cada trozo', async () => {
    const tts = await startTts({ delayMs: 30 });
    const app = makeJuegoApp({
      config: { ttsUrl: tts.url, ttsVoice: 'voz', ttsModel: 'modelo' },
    });
    apps.push(app);
    const { campaign, mensaje } = await montarVoz(app);
    const requests = peticionesDe(largo);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    const expected = audioDe(largo);

    const [a, b] = await Promise.all([
      pedirVoz(app, campaign.id, mensaje.id),
      pedirVoz(app, campaign.id, mensaje.id),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.headers.get('content-type')).toContain('audio/mpeg');
    expect(b.headers.get('content-type')).toContain('audio/mpeg');
    const [audioA, audioB] = await Promise.all([
      a.arrayBuffer().then((body) => Buffer.from(body)),
      b.arrayBuffer().then((body) => Buffer.from(body)),
    ]);
    expect(audioA.equals(expected)).toBe(true);
    expect(audioB.equals(expected)).toBe(true);
    expect(tts.calls).toHaveLength(requests.length);
  });

  test('503 si el servidor de voz falla o no está configurado, 400 sin texto y 404', async () => {
    const caido = await startTts({ status: 503 });
    const app = makeJuegoApp({
      config: { ttsUrl: caido.url, ttsVoice: 'voz', ttsModel: 'modelo' },
    });
    apps.push(app);
    const { campaign, mensaje } = await montarVoz(app, 'Hola.');
    const sinVoz = await pedirVoz(app, campaign.id, mensaje.id);
    expect(sinVoz.status).toBe(503);
    expect(await sinVoz.json()).toEqual({ error: VOICE_UNAVAILABLE });
    const vozDir = join(app.dataDir, 'voz');
    expect(!existsSync(vozDir) || readdirSync(vozDir).length === 0).toBe(true);

    const noConfig = makeJuegoApp({ tts: false });
    apps.push(noConfig);
    const sinConfig = await montarVoz(noConfig, 'Hola.');
    const respuesta = await pedirVoz(noConfig, sinConfig.campaign.id, sinConfig.mensaje.id);
    expect(respuesta.status).toBe(503);
    expect(await respuesta.json()).toEqual({ error: VOICE_UNAVAILABLE });
    const meSin = await noConfig.app.request('/dh/api/me', {
      headers: authHeaders('tok-ana'),
    });
    expect(await meSin.json()).toMatchObject({ voice: false });

    const vacio = makeJuegoApp({
      config: { ttsUrl: caido.url, ttsVoice: 'voz', ttsModel: 'modelo' },
    });
    apps.push(vacio);
    const sinTexto = await montarVoz(vacio, '   ');
    expect((await pedirVoz(vacio, sinTexto.campaign.id, sinTexto.mensaje.id)).status).toBe(400);

    const fuera = await app.app.request(
      `/dh/api/campaigns/${campaign.id}/voice/${mensaje.id}`,
      { headers: authHeaders('tok-beto') },
    );
    expect(fuera.status).toBe(404);
    const inexistente = await pedirVoz(app, campaign.id, 'no-existe');
    expect(inexistente.status).toBe(404);
  });

  test('poda la caché de voz por tamaño y antigüedad', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-voz-prune-'));
    dirs.push(dir);
    mkdirSync(join(dir, 'voz'), { recursive: true });
    const viejo = join(dir, 'voz', 'viejo.mp3');
    const nuevo = join(dir, 'voz', 'nuevo.mp3');
    writeFileSync(viejo, Buffer.alloc(6));
    writeFileSync(nuevo, Buffer.alloc(6));
    utimesSync(viejo, new Date(1000), new Date(1000));
    pruneVoiceCache(dir, 6);
    expect(() => statSync(viejo)).toThrow();
    expect(statSync(nuevo).size).toBe(6);
  });
});
