import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import type { ContentPack } from '../../shared/types.ts';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { esIdioma } from '../../idiomas/idioma.ts';
import { idiomaDe } from '../../idiomas/servidor.ts';

const VARY = 'Accept-Encoding, Cookie, X-Odm-Locale, Accept-Language';

function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  const bare = etag.replace(/^W\//, '');
  return header.split(',').some((raw) => {
    const value = raw.trim();
    if (value === '*') return true;
    return value === etag || value.replace(/^W\//, '') === bare;
  });
}

type Cuentas = Map<string, Map<string, number>>;

function esObjeto(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function anota(cuentas: Cuentas, desde: unknown, hasta: unknown): void {
  if (typeof desde !== 'string' || typeof hasta !== 'string') return;
  if (!desde || !hasta) return;
  let opciones = cuentas.get(desde);
  if (!opciones) {
    opciones = new Map();
    cuentas.set(desde, opciones);
  }
  opciones.set(hasta, (opciones.get(hasta) ?? 0) + 1);
}

/** Campos con frases sueltas que acaban guardadas en una mesa o en un personaje. */
const CAMPOS_DE_FRASES = ['advantageOn', 'disadvantageOn', 'questions', 'connections'] as const;

function recorrePar(
  desde: unknown,
  hasta: unknown,
  cuentas: Cuentas,
  textoDirecto: boolean,
): void {
  if (Array.isArray(desde) && Array.isArray(hasta)) {
    const total = Math.min(desde.length, hasta.length);
    for (let index = 0; index < total; index += 1) {
      recorrePar(desde[index], hasta[index], cuentas, false);
    }
    return;
  }
  if (!esObjeto(desde) || !esObjeto(hasta)) return;

  if (typeof desde.name === 'string' && typeof hasta.name === 'string') {
    anota(cuentas, desde.name, hasta.name);
  }
  if (
    textoDirecto &&
    typeof desde.text === 'string' &&
    typeof hasta.text === 'string'
  ) {
    anota(cuentas, desde.text, hasta.text);
  }

  for (const campo of CAMPOS_DE_FRASES) {
    const valorDesde = desde[campo];
    const valorHasta = hasta[campo];
    if (typeof valorDesde === 'string' && typeof valorHasta === 'string') {
      anota(cuentas, valorDesde, valorHasta);
    } else if (Array.isArray(valorDesde) && Array.isArray(valorHasta)) {
      const total = Math.min(valorDesde.length, valorHasta.length);
      for (let index = 0; index < total; index += 1) {
        anota(cuentas, valorDesde[index], valorHasta[index]);
      }
    }
    if (
      desde.key === campo &&
      hasta.key === campo &&
      typeof desde.value === 'string' &&
      typeof hasta.value === 'string'
    ) {
      anota(cuentas, desde.value, hasta.value);
    }
  }

  const claves = new Set([...Object.keys(desde), ...Object.keys(hasta)]);
  for (const clave of claves) {
    if (
      clave === 'name' ||
      clave === 'text' ||
      (CAMPOS_DE_FRASES as readonly string[]).includes(clave)
    ) {
      continue;
    }
    recorrePar(desde[clave], hasta[clave], cuentas, false);
  }
}

function nombresEntre(desde: ContentPack, hasta: ContentPack): Record<string, string> {
  const cuentas: Cuentas = new Map();
  const packs = [desde, hasta] as unknown as Record<string, unknown>[];
  const claves = new Set([...Object.keys(packs[0]!), ...Object.keys(packs[1]!)]);
  for (const clave of claves) {
    if (clave === 'version') continue;
    const a = packs[0]![clave];
    const b = packs[1]![clave];
    if ((clave === 'adversaries' || clave === 'environments') && Array.isArray(a) && Array.isArray(b)) {
      const total = Math.min(a.length, b.length);
      for (let index = 0; index < total; index += 1) {
        recorrePar(a[index], b[index], cuentas, true);
      }
    } else {
      recorrePar(a, b, cuentas, false);
    }
  }
  const pares: [string, string][] = [];
  for (const [nombre, opciones] of cuentas) {
    let mejor = '';
    let veces = -1;
    for (const [traduccion, cuenta] of opciones) {
      if (cuenta > veces) {
        veces = cuenta;
        mejor = traduccion;
      }
    }
    pares.push([nombre, mejor]);
  }
  return Object.fromEntries(pares);
}

export function createContentRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const cacheNombres = new Map<string, { json: string; etag: string }>();

  router.get('/content', (c) => {
    const idiomaRaw = c.req.query('idioma');
    const idioma = esIdioma(idiomaRaw) ? idiomaRaw : idiomaDe(c.req.raw);
    const loaded = context.contentFor(idioma);
    const etag = loaded.etag;
    const headers = {
      ETag: etag,
      'Cache-Control': 'private, no-cache',
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      Vary: VARY,
    };
    if (etagMatches(c.req.header('if-none-match'), etag)) {
      return c.body(null, 304, {
        ETag: etag,
        'Cache-Control': 'private, no-cache',
        Vary: VARY,
      });
    }
    return c.body(new Uint8Array(loaded.playerGzip), 200, headers);
  });

  router.get('/frames', (c) => {
    const idiomaRaw = c.req.query('idioma');
    const idioma = esIdioma(idiomaRaw) ? idiomaRaw : idiomaDe(c.req.raw);
    const loaded = context.contentFor(idioma);
    const etag = loaded.framesEtag;
    const headers = {
      ETag: etag,
      'Cache-Control': 'private, no-cache',
      'Content-Type': 'application/json; charset=utf-8',
      Vary: VARY,
    };
    if (etagMatches(c.req.header('if-none-match'), etag)) {
      return c.body(null, 304, {
        ETag: etag,
        'Cache-Control': 'private, no-cache',
        Vary: VARY,
      });
    }
    return c.body(JSON.stringify(loaded.frames), 200, headers);
  });

  router.get('/nombres', (c) => {
    const idiomaPeticion = idiomaDe(c.req.raw);
    const deRaw = c.req.query('de');
    const aRaw = c.req.query('a');
    const de = esIdioma(deRaw) ? deRaw : idiomaPeticion;
    const a = esIdioma(aRaw) ? aRaw : idiomaPeticion;
    const clave = `${de}:${a}`;
    let entry = cacheNombres.get(clave);
    if (!entry) {
      const json =
        de === a
          ? '{}'
          : JSON.stringify(
              nombresEntre(context.contentFor(de).pack, context.contentFor(a).pack),
            );
      entry = {
        json,
        etag: `"${createHash('sha256').update(json).digest('hex')}"`,
      };
      cacheNombres.set(clave, entry);
    }
    const headers = {
      ETag: entry.etag,
      'Cache-Control': 'private, no-cache',
      'Content-Type': 'application/json; charset=utf-8',
      Vary: VARY,
    };
    if (etagMatches(c.req.header('if-none-match'), entry.etag)) {
      return c.body(null, 304, {
        ETag: entry.etag,
        'Cache-Control': 'private, no-cache',
        Vary: VARY,
      });
    }
    return c.body(entry.json, 200, headers);
  });

  return router;
}
