// Puente con Open Game Master: JSON sobre HTTP en un socket Unix.
import { request as httpRequest } from 'node:http';
import { text } from 'node:stream/consumers';
import { z } from 'zod';
import { ponAjustesComunes, type AjustesComunes } from '../puertos/ajustes.ts';
import { PUENTE_INERTE, type Aviso, type Puente, type Uso } from './puente-tipos.ts';
const ESPERA_MAXIMA_MS = 800, VIGENCIA_MS = 1500, LOTE_USO_MS = 2000;
const MAX_USO_GUARDADO = 200, ESPERA_ENVIO_MS = 5000;
const ajustesSchema = z.object({
  config: z.record(z.string(), z.unknown()).nullable(), env: z.record(z.string(), z.string()),
  admins: z.array(z.string()), bloqueos: z.array(z.tuple([z.string(), z.string()])),
});
async function pedir(ruta: string, metodo: 'GET' | 'POST', camino: string, cuerpo?: unknown, esperaMs = ESPERA_ENVIO_MS): Promise<string> {
  const payload = cuerpo === undefined ? undefined : JSON.stringify(cuerpo);
  const headers: Record<string, string | number> = { accept: 'application/json', connection: 'close' };
  if (payload !== undefined) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = Buffer.byteLength(payload);
  }
  return await new Promise<string>((resolve, reject) => {
    const req = httpRequest(
      { socketPath: ruta, path: camino, method: metodo, headers, agent: false, signal: AbortSignal.timeout(esperaMs) },
      (res) => {
        if ((res.statusCode ?? 0) < 200 || (res.statusCode ?? 0) >= 300) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        text(res).then(resolve, reject);
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}
export function creaPuente(ruta: string | null): Puente {
  if (!ruta) return PUENTE_INERTE;
  let vivo = false, leido = false, ultimaLectura = 0;
  let admins: ReadonlySet<string> = new Set();
  let ultimos: AjustesComunes | null = null;
  let enVuelo: Promise<void> | null = null;
  let cerrado = false;
  let colaUso: Array<Uso & { at: string }> = [];
  let temporizadorUso: ReturnType<typeof setTimeout> | null = null;

  const vaciarUso = (): void => {
    if (colaUso.length === 0) return;
    void pedir(ruta, 'POST', '/uso', { eventos: colaUso.splice(0) }).catch(() => {});
  };
  const programarUso = (): void => {
    if (cerrado || temporizadorUso) return;
    temporizadorUso = setTimeout(() => {
      temporizadorUso = null;
      if (cerrado) return;
      vaciarUso();
    }, LOTE_USO_MS);
    temporizadorUso.unref?.();
  };
  const traer = async (): Promise<void> => {
    try {
      const cuerpo = await pedir(ruta, 'GET', '/ajustes', undefined, ESPERA_MAXIMA_MS);
      const datos = ajustesSchema.parse(JSON.parse(cuerpo)) as AjustesComunes;
      ponAjustesComunes(datos);
      admins = new Set(datos.admins ?? []);
      ultimos = datos;
      vivo = true;
      leido = true;
      ultimaLectura = Date.now();
    } catch {
      vivo = false;
      if (!leido) ponAjustesComunes(null);
    }
  };
  const actualiza = (): Promise<void> => {
    if (cerrado) return Promise.resolve();
    if (enVuelo) return enVuelo;
    if (leido && Date.now() - ultimaLectura < VIGENCIA_MS) {
      if (ultimos) ponAjustesComunes(ultimos);
      return Promise.resolve();
    }
    const peticion = traer().finally(() => {
      if (enVuelo === peticion) enVuelo = null;
    });
    enVuelo = peticion;
    return peticion;
  };
  return {
    get vivo() { return vivo; },
    actualiza,
    admins: () => admins,
    avisa(avisos: Aviso[]) {
      if (!cerrado && avisos.length > 0) void pedir(ruta, 'POST', '/avisos', { avisos }).catch(() => {});
    },
    vistos(userId: string, campaignId: string) {
      if (!cerrado) void pedir(ruta, 'POST', '/avisos/vistos', { userId, campaignId }).catch(() => {});
    },
    uso(evento: Uso) {
      if (cerrado) return;
      if (colaUso.length >= MAX_USO_GUARDADO) colaUso.shift();
      colaUso.push({ ...evento, at: new Date().toISOString() });
      programarUso();
    },
    cierra() {
      if (cerrado) return;
      try {
        if (temporizadorUso) clearTimeout(temporizadorUso);
        temporizadorUso = null;
        vaciarUso();
      } catch {
        // Cerrar nunca lanza.
      } finally {
        cerrado = true;
      }
    },
  };
}
