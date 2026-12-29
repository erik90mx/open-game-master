import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { Character } from '../src/shared/types.ts';
import { createCharacter, defaultDraft } from '../src/engine/build.ts';
import { sheetOf } from '../src/engine/sheet.ts';
import { loadContent } from '../src/server/content.ts';
import { useT } from '../src/puertos/idioma.ts';
import { DOLL_PLACE, DOLL_PLACES, dollDropPlace, dollLiftPlace, dollView } from '@/components/sheet/paperdoll-logic';
import { Equipo, filasDeEquipo } from '../src/web/sheet/Equipo.tsx';

const { ix } = loadContent();

const ESPADA = '1cwWNt4sqlgA8gCT';
const ESCUDO = 'mxwWKDujgsRcZWPT';
const GUARDADA_UNA = 'iStO0BbeMTTR0rQi';
const GUARDADA_DOS = 'cKQCDyM2UopDL9zF';
const ARMADURA = 'nibfdNtp2PtxvbVz';
const CAPA = '4STt98biZwjFoKOe';
const ANILLO_UNO = 'aUqRifqR5JXXa1dN';
const ANILLO_DOS = 'E7iVLwAEHiTccm3A';
const YELMO = 'kKl1YqFQASZWlcal';
const POCION = 'Aruc2NLutWuVIjP1';

function personajeDePrueba(): Character {
  const cls = ix.pack.classes[0]!;
  const draft = defaultDraft(cls.id, ix, (lista) => lista[0]!);
  draft.name = 'Kael';
  draft.experiences = ['Valiente', 'Curiosa'];
  let n = 0;
  const base = createCharacter(
    draft,
    { id: 'pc-equipo', userId: 'u-equipo', now: 'ahora', newId: () => `id-${++n}` },
    ix,
  );
  const item = (id: string, defId: string, qty = 1, worn?: boolean) => ({
    id,
    defId,
    name: ix.item(defId)!.name,
    qty,
    note: '',
    ...(worn === undefined ? {} : { worn }),
  });
  return {
    ...base,
    equip: {
      primary: ESPADA,
      secondary: ESCUDO,
      armor: ARMADURA,
      stowed: [GUARDADA_UNA, GUARDADA_DOS],
    },
    items: [
      item('capa', CAPA, 1, true),
      item('anillo-uno', ANILLO_UNO, 1, true),
      item('anillo-dos', ANILLO_DOS, 1, true),
      item('yelmo', YELMO, 1, false),
      item('pocion', POCION, 2),
    ],
    marks: { ...base.marks, stress: 1 },
  };
}

describe('equipo de la hoja', () => {
  test('dollView pone cada fila en su lugar y worn/fits siguen equipped', () => {
    const ch = personajeDePrueba();
    const filas = filasDeEquipo(ch, ix, {
      propio: true,
      peligro: false,
      estresLibre: 5,
      pausa: null,
    });
    const vista = dollView(filas, { armorName: null, shieldName: null });
    const nombres = (lista: { name: string }[]) => lista.map((fila) => fila.name);

    expect(nombres(vista.tiles.held.fits)).toEqual([
      `weapon:${ESPADA}`,
      `weapon:${GUARDADA_UNA}`,
      `weapon:${GUARDADA_DOS}`,
    ]);
    expect(nombres(vista.tiles.shield.fits)).toEqual([`weapon:${ESCUDO}`]);
    expect(nombres(vista.tiles.body.fits)).toEqual([`armor:${ARMADURA}`]);
    expect(nombres(vista.tiles.cloak.fits)).toEqual(['item:capa']);
    expect(nombres(vista.tiles.ring.fits)).toEqual(['item:anillo-uno', 'item:anillo-dos']);
    expect(nombres(vista.tiles.head.fits)).toEqual(['item:yelmo']);
    expect(nombres(vista.tiles.other.fits)).toEqual(['item:pocion']);

    expect(nombres(vista.tiles.held.worn)).toEqual([`weapon:${ESPADA}`]);
    expect(nombres(vista.tiles.shield.worn)).toEqual([`weapon:${ESCUDO}`]);
    expect(nombres(vista.tiles.body.worn)).toEqual([`armor:${ARMADURA}`]);
    expect(nombres(vista.tiles.cloak.worn)).toEqual(['item:capa']);
    expect(nombres(vista.tiles.ring.worn)).toEqual(['item:anillo-uno', 'item:anillo-dos']);
    expect(vista.tiles.head.worn).toEqual([]);
    expect(vista.tiles.other.worn).toEqual([]);

    for (const tile of Object.values(vista.tiles)) {
      expect(nombres(tile.worn), `${tile.place.id}: worn`).toEqual(
        nombres(tile.fits.filter((fila) => fila.equipped)),
      );
      expect(tile.worn.every((fila) => tile.fits.includes(fila))).toBe(true);
    }
    expect(nombres(Object.values(vista.tiles).flatMap((tile) => tile.fits)).sort()).toEqual(
      nombres(filas).sort(),
    );
  });

  test('dollDropPlace y dollLiftPlace respetan el bloqueo', () => {
    const ch = personajeDePrueba();
    const filas = filasDeEquipo(ch, ix, {
      propio: true,
      peligro: false,
      estresLibre: 5,
      pausa: null,
    });
    const when = { inCombat: false, myTurn: true };
    const guardada = filas.find((fila) => fila.name === `weapon:${GUARDADA_UNA}`)!;
    const capa = filas.find((fila) => fila.name === 'item:capa')!;

    expect(guardada.equipped).toBe(false);
    expect(guardada.bloqueo).toBeNull();
    expect(dollDropPlace(guardada, filas, when)).toBe('held');
    expect(dollDropPlace({ ...guardada, bloqueo: 'No se puede ahora.' }, filas, when)).toBeNull();

    expect(capa.equipped).toBe(true);
    expect(capa.bloqueo).toBeNull();
    expect(dollLiftPlace(capa, filas, when)).toBe('cloak');
    expect(dollLiftPlace({ ...capa, bloqueo: 'No se puede ahora.' }, filas, when)).toBeNull();
  });

  test('filasDeEquipo calcula coste, bloqueos, pausa y personajes ajenos', () => {
    const ch = personajeDePrueba();
    const enPeligro = filasDeEquipo(ch, ix, {
      propio: true,
      peligro: true,
      estresLibre: 3,
      pausa: null,
    });
    const guardada = enPeligro.find((fila) => fila.name === `weapon:${GUARDADA_UNA}`)!;
    expect(guardada.bloqueo).toBeNull();
    expect(guardada.coste).toBe(1);
    const armadura = enPeligro.find((fila) => fila.name === `armor:${ARMADURA}`)!;
    expect(armadura.bloqueo).toMatch(/armadura/i);
    expect(armadura.coste).toBe(0);
    expect(armadura.soltable).toBe(false);

    const pausa = 'El DJ está narrando.';
    const enPausa = filasDeEquipo(ch, ix, {
      propio: true,
      peligro: false,
      estresLibre: 5,
      pausa,
    });
    for (const fila of enPausa) {
      expect(fila.soltable).toBe(false);
      if (fila.fila.kind === 'weapon') expect(fila.bloqueo).toBe(pausa);
    }

    const ajeno = filasDeEquipo(ch, ix, {
      propio: false,
      peligro: true,
      estresLibre: 0,
      pausa: null,
    });
    expect(ajeno.every((fila) => fila.bloqueo === null)).toBe(true);
    expect(ajeno.every((fila) => fila.coste === 0)).toBe(true);
    expect(ajeno.every((fila) => fila.soltable === false)).toBe(true);

    const pocion = filasDeEquipo(ch, ix, {
      propio: true,
      peligro: false,
      estresLibre: 5,
      pausa: null,
    }).find((fila) => fila.name === 'item:pocion')!;
    expect(pocion.detalle).not.toContain('×2');
  });

  test('cada lugar del cuerpo tiene texto en español distinto de la clave', () => {
    const t = useT();
    for (const id of DOLL_PLACES) {
      if (id === 'mount') continue;
      const place = DOLL_PLACE[id];
      for (const [campo, clave] of [
        ['label', place.label],
        ['goes', place.goes],
        ['rule', place.rule],
      ] as const) {
        const español = t(clave);
        expect(español, `${id}.${campo}: ${clave}`).not.toBe(clave);
        expect(español.trim().length, `${id}.${campo}`).toBeGreaterThan(0);
      }
    }
  });

  test('Equipo se pinta con lugares, fichas y textos en español, sin abrir un lugar', () => {
    const ch = personajeDePrueba();
    const html = renderToStaticMarkup(
      createElement(Equipo, {
        ch,
        sheet: sheetOf(ch, ix),
        ix,
        propio: true,
        peligro: false,
        pausa: null,
        onGear: () => undefined,
      }),
    );

    expect(html).toContain('class="motor equipo__cuerpo"');
    expect(html).toContain('data-doll-place=');
    expect(html).toContain('data-chip=');
    expect(html).toContain('en la mano');
    expect(html).toContain('en uso');
    expect(html).not.toContain('data-doll-panel');
    expect(html).not.toContain('aria-expanded="true"');

    const texto = html.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ');
    for (const id of DOLL_PLACES) {
      if (id === 'mount') continue;
      const place = DOLL_PLACE[id];
      expect(texto, `${id}.label`).not.toContain(place.label);
      expect(texto, `${id}.goes`).not.toContain(place.goes);
      expect(texto, `${id}.rule`).not.toContain(place.rule);
    }
    for (const inglés of [
      'What is ',
      'Select the mark beside it',
      'Nothing you carry goes here',
      'Nobody has said what',
      'Drag an item from the list above',
    ]) {
      expect(texto, inglés).not.toContain(inglés);
    }
  });
});
