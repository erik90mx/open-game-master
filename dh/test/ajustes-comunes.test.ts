import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { LlmError } from '../src/gm/llm.ts';
import {
  HARNESS_NO_USADO,
  SIN_MODELO,
  destino,
} from '../src/gm/destino.ts';
import { creaPuente } from '../src/server/puente.ts';
import { readConfig } from '../src/server/config.ts';
import {
  conMuestreo,
  estanBloqueados,
  getGlobalConfig,
  ponAjustesComunes,
  ponPropias,
  variableComun,
} from '../src/puertos/ajustes.ts';
import { isDeviceWorld, serverEnv } from '../src/puertos/server-env.ts';
import { contactBlocked } from '../src/puertos/db-moderation.ts';

const limpiar = () => {
  ponAjustesComunes(null);
  ponPropias({});
};

afterEach(() => {
  limpiar();
});

describe('ajustes comunes', () => {
  test('variableComun prefiere lo común, luego lo propio, luego vacío; serverEnv sigue con process.env', () => {
    ponPropias({ A: 'propia', B: 'propia', C: 'propia' });
    ponAjustesComunes({ config: null, env: { A: 'comun', B: '' }, bloqueos: [] });
    expect(variableComun('A')).toBe('comun');
    expect(variableComun('B')).toBe('propia');
    expect(variableComun('C')).toBe('propia');
    expect(variableComun('D')).toBe('');
    expect(serverEnv('A')).toBe('comun');
    expect(serverEnv('C')).toBe('propia');

    const previo = process.env.DH_SOLO_PROCESO;
    process.env.DH_SOLO_PROCESO = 'entorno';
    try {
      expect(serverEnv('DH_SOLO_PROCESO', 'defecto')).toBe('entorno');
      expect(serverEnv('DH_NO_EXISTE', 'defecto')).toBe('defecto');
    } finally {
      if (previo === undefined) delete process.env.DH_SOLO_PROCESO;
      else process.env.DH_SOLO_PROCESO = previo;
    }
    expect(isDeviceWorld()).toBe(false);
  });

  test('estanBloqueados mira los pares en cualquier sentido y contactBlocked delega', () => {
    ponAjustesComunes({
      config: null,
      env: {},
      bloqueos: [
        ['1', '2'],
        ['3', '4'],
      ],
    });
    expect(estanBloqueados('1', '2')).toBe(true);
    expect(estanBloqueados('2', '1')).toBe(true);
    expect(estanBloqueados('3', '4')).toBe(true);
    expect(estanBloqueados('4', '3')).toBe(true);
    expect(estanBloqueados('1', '4')).toBe(false);
    expect(contactBlocked('2', '1')).toBe(true);
    ponAjustesComunes(null);
    expect(contactBlocked('1', '2')).toBe(false);
  });

  test('getGlobalConfig sanea con parseKeepingValid y conMuestreo solo pone topP donde el panel no fijó top_p', () => {
    ponAjustesComunes({
      config: {
        abilityRerollBelow: 999,
        sampling: {
          profile: '',
          story: { top_p: 0.4 },
          utility: {},
        },
        sharedHost: { paidAi: 'admins' },
      },
      env: {},
      bloqueos: [],
    });
    const base = getGlobalConfig();
    expect(base.sharedHost.paidAi).toBe('admins');
    expect(base.abilityRerollBelow).not.toBe(999);
    expect(base.sampling.story.top_p).toBe(0.4);

    const conTop = conMuestreo({ topP: 0.95 }, () => getGlobalConfig());
    expect(conTop.sampling.story.top_p).toBe(0.4);
    expect(conTop.sampling.utility.top_p).toBe(0.95);

    ponAjustesComunes({
      config: {
        sampling: {
          profile: 'creative',
          story: {},
          utility: {},
        },
      },
      env: {},
      bloqueos: [],
    });
    const creativo = conMuestreo({ topP: 0.95 }, () => getGlobalConfig());
    expect(creativo.sampling.story.top_p).toBeUndefined();
    expect(creativo.sampling.utility.top_p).toBeUndefined();
  });

  test('destino resuelve narrador, modelo auxiliar, proveedores none/harness, esfuerzo y pago', () => {
    ponPropias({
      DEFAULT_TEXT_PROVIDER: 'custom',
      OPENAI_COMPAT_BASE_URL: 'http://127.0.0.1:9999/v1',
      OPENAI_COMPAT_MODEL: 'familia:tag',
      OPENAI_COMPAT_API_KEY: 'clave-propia',
      OGM_ESFUERZO: 'high',
    });

    expect(destino('story')).toEqual({
      proveedor: 'custom',
      baseUrl: 'http://127.0.0.1:9999/v1',
      model: 'familia:tag',
      apiKey: '',
      esfuerzo: 'high',
      pagado: false,
    });

    ponAjustesComunes({
      config: { text: { customModel: 'familia:otro' } },
      env: {},
      bloqueos: [],
    });
    expect(destino('story').model).toBe('familia:otro');
    expect(destino('story').esfuerzo).toBe('high');

    ponAjustesComunes({
      config: { text: { customModel: 'otra-cosa:1' } },
      env: {},
      bloqueos: [],
    });
    expect(destino('story').esfuerzo).toBeUndefined();

    ponAjustesComunes({
      config: {
        text: {
          customBaseUrl: 'http://127.0.0.1:8888/v1',
          customModel: 'familia:tag',
        },
      },
      env: {},
      bloqueos: [],
    });
    expect(destino('story').esfuerzo).toBeUndefined();

    ponAjustesComunes({
      config: {
        text: {
          customBaseUrl: 'http://127.0.0.1:9999/v1',
          customModel: 'familia:tag',
          customApiKey: 'clave-panel',
          utilityProvider: 'custom',
          utilityModel: 'auxiliar',
          utilityBaseUrl: 'http://127.0.0.1:7777/u/v1',
          utilityApiKey: 'clave-aux',
        },
      },
      env: {},
      bloqueos: [],
    });
    expect(destino('story').apiKey).toBe('');
    expect(destino('utility')).toEqual({
      proveedor: 'custom',
      baseUrl: 'http://127.0.0.1:7777/u/v1',
      model: 'auxiliar',
      apiKey: '',
      esfuerzo: undefined,
      pagado: false,
    });

    ponAjustesComunes({
      config: {
        text: {
          customBaseUrl: 'http://127.0.0.1:9999/v1',
          customModel: 'familia:tag',
          utilityProvider: 'local',
          utilityModel: 'auxiliar-local',
        },
      },
      env: {},
      bloqueos: [],
    });
    expect(destino('utility')).toEqual({
      proveedor: 'local',
      baseUrl: '',
      model: 'auxiliar-local',
      apiKey: '',
      esfuerzo: undefined,
      pagado: false,
    });

    ponAjustesComunes({
      config: { text: { provider: 'none' } },
      env: {},
      bloqueos: [],
    });
    let error: unknown;
    try {
      destino('story');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).message).toBe(SIN_MODELO);
    expect((error as LlmError).retry).toBe(false);

    ponAjustesComunes({
      config: { text: { provider: 'harness' } },
      env: {},
      bloqueos: [],
    });
    error = undefined;
    try {
      destino('story');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).message).toBe(HARNESS_NO_USADO);
    expect((error as LlmError).retry).toBe(false);

    ponAjustesComunes({
      config: {
        text: {
          provider: 'custom',
          customBaseUrl: 'https://api.example.com/v1',
          customModel: 'familia:tag',
          customApiKey: 'clave-pago',
        },
      },
      env: {},
      bloqueos: [],
    });
    expect(destino('story').pagado).toBe(true);

    ponAjustesComunes({
      config: null,
      env: {
        OPENAI_COMPAT_API_KEY: 'clave-comun',
        OPENAI_COMPAT_MODEL: 'familia:comun',
      },
      bloqueos: [],
    });
    expect(destino('story')).toMatchObject({
      model: 'familia:comun',
      apiKey: '',
      esfuerzo: 'high',
    });
  });

  test('el puente por socket entrega config, env, admins y bloqueos a los puertos', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-ajustes-'));
    const ruta = join(dir, 'puente.sock');
    const server = createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/ajustes') {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          version: 1,
          config: {
            sampling: { profile: '', story: { top_p: 0.3 }, utility: {} },
            sharedHost: { paidAi: 'admins' },
          },
          env: { OPENAI_COMPAT_MODEL: 'desde-puente' },
          admins: ['8'],
          bloqueos: [['a', 'b']],
        }),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(ruta, () => resolve());
    });
    ponPropias({
      OPENAI_COMPAT_BASE_URL: 'http://127.0.0.1:9999/v1',
      OPENAI_COMPAT_MODEL: 'propia',
      OPENAI_COMPAT_API_KEY: 'clave',
      OGM_ESFUERZO: 'max',
    });
    const puente = creaPuente(ruta);
    try {
      await puente.actualiza();
      expect(puente.vivo).toBe(true);
      expect(puente.admins().has('8')).toBe(true);
      expect(variableComun('OPENAI_COMPAT_MODEL')).toBe('desde-puente');
      expect(serverEnv('OPENAI_COMPAT_MODEL')).toBe('desde-puente');
      expect(contactBlocked('b', 'a')).toBe(true);
      expect(getGlobalConfig().sharedHost.paidAi).toBe('admins');
      const conTop = conMuestreo({ topP: 0.9 }, () => getGlobalConfig());
      expect(conTop.sampling.story.top_p).toBe(0.3);
      expect(conTop.sampling.utility.top_p).toBe(0.9);
    } finally {
      puente.cierra();
      await new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      });
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('readConfig lee ODM_PUENTE', () => {
    expect(readConfig({}).puente).toMatch(/data[\\/]dh\.sock$/);
    expect(readConfig({ ODM_PUENTE: '/tmp/puente.sock' }).puente).toBe('/tmp/puente.sock');
  });
});
