// idiomas: no en este archivo
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Campaign, JournalEntry, Message } from '../shared/types.ts';
import { chapterForDate } from '../engine/chapters.ts';
import { arrive, ensureRegion, findPlace, putPlace } from '../engine/region.ts';
import { textKey } from '@/lib/language/text-logic';

interface EscenaRelleno {
  place: string;
  at: string;
  actual?: boolean;
}

export interface EscenaConSeq {
  seq: number;
  place: string;
  at: string;
}

export function leeEscenas(
  filas: { seq: number; doc: string; at: string }[],
): EscenaConSeq[] {
  return filas.map((fila) => {
    const mensaje = JSON.parse(fila.doc) as Partial<Message>;
    const data = mensaje.data as { place?: unknown } | null | undefined;
    const place = typeof data?.place === 'string' ? data.place : '';
    return { seq: Number(fila.seq), place, at: mensaje.at || fila.at };
  });
}

export function rellenaLugares(
  c: Campaign,
  escenas: { place: string; at: string }[],
  newId: () => string,
): boolean {
  if (c.region && c.region.places.length > 0) return false;
  const regionAntes = c.region ? JSON.stringify(c.region) : null;
  const notasAntes = c.journal.length;
  const lista: EscenaRelleno[] = escenas.map((escena) => ({ ...escena }));
  const claveActual = textKey(c.scene?.place ?? '');
  const ultima = lista.at(-1)?.place ?? '';
  const claveUltima = textKey(ultima);
  if (claveActual && claveActual !== claveUltima) {
    lista.push({
      place: c.scene.place,
      at: c.scene.startedAt || c.updatedAt,
      actual: true,
    });
  }
  if (claveActual && claveActual === claveUltima && lista.length > 0) {
    lista[lista.length - 1]!.actual = true;
  }
  const creadas = new Set<string>();
  for (const escena of lista) {
    if (!textKey(escena.place)) continue;
    let nota = findPlace(c, escena.place);
    if (!nota) {
      nota = {
        id: newId(),
        kind: 'place',
        title: escena.place,
        text: escena.actual ? c.scene.text : '',
        state: '',
        knownBy: '',
        secret: false,
        portrait: null,
        updatedAt: escena.at,
        createdAt: escena.at,
        seen: [c.chapter.number],
      } satisfies JournalEntry;
      c.journal.push(nota);
      creadas.add(nota.id);
    } else if (escena.actual && creadas.has(nota.id)) {
      nota.text = c.scene.text;
    }
    putPlace(c, nota.id, { linkFrom: c.region?.hereId });
    arrive(c, nota.id);
  }
  ensureRegion(c);
  const regionDespues = c.region ? JSON.stringify(c.region) : null;
  return c.journal.length !== notasAntes || regionDespues !== regionAntes;
}

/** Las notas de antes no decían en qué capítulo salió cada quien. Las secretas se quedan sin él: aún no han salido. */
export function rellenaCapitulos(c: Campaign): boolean {
  const faltan = c.journal.filter((nota) => !nota.secret && !nota.seen);
  for (const nota of faltan) nota.seen = [chapterForDate(c, nota.createdAt ?? nota.updatedAt)];
  return faltan.length > 0;
}

export function completaCampana(
  c: Campaign,
  escenas: { place: string; at: string }[],
  newId: () => string,
): boolean {
  const conCapitulo = rellenaCapitulos(c);
  const conLugares = rellenaLugares(c, escenas, newId);
  return conCapitulo || conLugares;
}

export function rellenaMapas(raw: DatabaseSync): void {
  const hayCampanas = raw
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'campaigns'`)
    .get() as { ok?: number } | undefined;
  const hayMensajes = raw
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'messages'`)
    .get() as { ok?: number } | undefined;
  if (!hayCampanas?.ok || !hayMensajes?.ok) return;
  const haySnapshots = raw
    .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'snapshots'`)
    .get() as { ok?: number } | undefined;
  const partidas = raw
    .prepare(`SELECT id, doc FROM campaigns WHERE deleted_at IS NULL AND status <> ?`)
    .all('lobby') as unknown as { id: string; doc: string }[];
  const leerEscenas = raw.prepare(
    `SELECT seq, doc, at FROM messages
     WHERE campaign_id = ? AND kind = 'scene' AND undone = 0 ORDER BY seq ASC`,
  );
  const guardar = raw.prepare('UPDATE campaigns SET doc = ? WHERE id = ?');
  const leerFotos = haySnapshots?.ok
    ? raw.prepare(
        `SELECT id, seq, doc FROM snapshots
         WHERE campaign_id = ? ORDER BY seq ASC, rowid ASC`,
      )
    : null;
  const guardarFoto = haySnapshots?.ok
    ? raw.prepare('UPDATE snapshots SET doc = ? WHERE id = ?')
    : null;
  for (const fila of partidas) {
    try {
      const campaign = JSON.parse(fila.doc) as Campaign;
      if (campaign.status === 'lobby') continue;
      const filas = leerEscenas.all(fila.id) as unknown as {
        seq: number;
        doc: string;
        at: string;
      }[];
      const escenas = leeEscenas(filas);
      const idsNuevos: string[] = [];
      if (
        completaCampana(campaign, escenas, () => {
          const id = randomUUID();
          idsNuevos.push(id);
          return id;
        })
      ) {
        guardar.run(JSON.stringify(campaign), fila.id);
      }
      if (!leerFotos || !guardarFoto) continue;
      const fotos = leerFotos.all(fila.id) as unknown as {
        id: string;
        seq: number;
        doc: string;
      }[];
      for (const foto of fotos) {
        try {
          const doc = JSON.parse(foto.doc) as { campaign?: Campaign } | null;
          const campaignFoto = doc?.campaign;
          if (!campaignFoto || campaignFoto.status === 'lobby') continue;
          let indice = 0;
          const cambio = completaCampana(
            campaignFoto,
            escenas.filter((escena) => escena.seq <= Number(foto.seq)),
            () => idsNuevos[indice++] ?? randomUUID(),
          );
          if (cambio) guardarFoto.run(JSON.stringify(doc), foto.id);
        } catch {
          // Una foto con el documento roto no frena las demás ni la partida.
        }
      }
    } catch {
      // Una partida con el documento roto no frena la migración de las demás.
    }
  }
}
