// Reglas puras de lo que lleva un personaje: armas en mano, armadura y objetos del cuerpo.
import type { Character, InventoryItem } from '../shared/types.ts';
import { isWornPlace, type WornPlace } from '@/lib/srd/worn-places';
import type { ContentIndex } from './content.ts';
import { GEAR_WORDS } from './gear-words.ts';
import { joinNames, normalizeText } from './game.ts';
import { tierOf } from './sheet.ts';

export type GearMove = 'on' | 'off' | 'drop';
export type GearKind = 'weapon' | 'armor' | 'item';
export type GearPlace = 'held' | 'shield' | 'armor' | WornPlace | null; // null: solo se lleva
export interface GearRow {
  key: string;
  kind: GearKind;
  id: string;
  name: string;
  qty: number;
  on: boolean;
  place: GearPlace;
  art: string | null;
}

interface TraceEntry {
  art: string | null;
  place: WornPlace | null;
}

// La tabla de palabras se compila una vez: palabras sueltas y frases por su primera palabra.
const WORD_TABLE = new Map<string, TraceEntry>();
const PHRASE_TABLE = new Map<string, { words: string[]; entry: TraceEntry }[]>();
for (const [art, place, words] of GEAR_WORDS) {
  for (const raw of words.split(',')) {
    const phrase = normalizeText(raw.trim());
    if (!phrase) continue;
    const pieces = phrase.split(' ');
    const entry: TraceEntry = { art, place };
    if (pieces.length === 1) {
      if (!WORD_TABLE.has(pieces[0]!)) WORD_TABLE.set(pieces[0]!, entry);
    } else {
      const list = PHRASE_TABLE.get(pieces[0]!);
      if (list) list.push({ words: pieces, entry });
      else PHRASE_TABLE.set(pieces[0]!, [{ words: pieces, entry }]);
    }
  }
}
for (const list of PHRASE_TABLE.values()) {
  list.sort((a, b) => b.words.length - a.words.length);
}

function tokenCandidates(token: string): string[] {
  const out = [token];
  if (token.endsWith('s') && token.length > 1) out.push(token.slice(0, -1));
  if (token.endsWith('es') && token.length > 2) out.push(token.slice(0, -2));
  if (token.endsWith('ces') && token.length > 3) out.push(`${token.slice(0, -3)}z`);
  return [...new Set(out)];
}

function traceName(name: string): TraceEntry {
  const tokens = normalizeText(name)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  for (let index = 0; index < tokens.length; index++) {
    for (const first of tokenCandidates(tokens[index]!)) {
      const phrases = PHRASE_TABLE.get(first);
      if (!phrases) continue;
      for (const phrase of phrases) {
        if (index + phrase.words.length > tokens.length) continue;
        let matches = true;
        for (let offset = 0; offset < phrase.words.length; offset++) {
          if (!tokenCandidates(tokens[index + offset]!).includes(phrase.words[offset]!)) {
            matches = false;
            break;
          }
        }
        if (matches) return phrase.entry;
      }
    }
    for (const candidate of tokenCandidates(tokens[index]!)) {
      const entry = WORD_TABLE.get(candidate);
      if (entry) return entry;
    }
  }
  return { art: null, place: null };
}

export function gearTrace(
  item: { defId: string | null; name: string },
  ix: ContentIndex,
): { art: string | null; place: WornPlace | null } {
  if (item.defId) {
    const weapon = ix.weapon(item.defId);
    if (weapon) return { art: weapon.art ?? null, place: null };
    const armor = ix.armor(item.defId);
    if (armor) return { art: armor.art ?? null, place: null };
    const def = ix.item(item.defId);
    if (def) {
      return {
        art: def.art ?? null,
        place: isWornPlace(def.place) ? def.place : null,
      };
    }
  }
  const found = traceName(item.name);
  return { art: found.art, place: found.place };
}

function weaponPlace(def: { secondary: boolean }): GearPlace {
  return def.secondary ? 'shield' : 'held';
}

export function gearOf(ch: Character, ix: ContentIndex): GearRow[] {
  const rows: GearRow[] = [];
  const seen = new Set<string>();
  const add = (row: GearRow): void => {
    if (seen.has(row.key)) return;
    seen.add(row.key);
    rows.push(row);
  };
  const addWeapon = (id: string, on: boolean): void => {
    const def = ix.weapon(id);
    if (!def) return;
    add({
      key: `weapon:${id}`,
      kind: 'weapon',
      id,
      name: def.name,
      qty: 1,
      on,
      place: weaponPlace(def),
      art: def.art ?? null,
    });
  };
  const addArmor = (id: string, on: boolean): void => {
    const def = ix.armor(id);
    if (!def) return;
    add({
      key: `armor:${id}`,
      kind: 'armor',
      id,
      name: def.name,
      qty: 1,
      on,
      place: 'armor',
      art: def.art ?? null,
    });
  };

  if (ch.equip.primary) addWeapon(ch.equip.primary, true);
  if (ch.equip.secondary) addWeapon(ch.equip.secondary, true);
  if (ch.equip.armor) addArmor(ch.equip.armor, true);
  for (const id of ch.equip.stowed ?? []) {
    if (ix.weapon(id)) addWeapon(id, false);
    else if (ix.armor(id)) addArmor(id, false);
  }
  for (const item of ch.items ?? []) {
    const trace = gearTrace(item, ix);
    add({
      key: `item:${item.id}`,
      kind: 'item',
      id: item.id,
      name: item.name,
      qty: item.qty,
      on: item.worn === true && trace.place !== null,
      place: trace.place,
      art: trace.art,
    });
  }
  return rows;
}

export type GearChange =
  | { ok: false; reason: string }
  | { ok: true; equip: Character['equip']; items: InventoryItem[]; stress: 0 | 1; line: string };

const LIMITED_PLACES = new Set<WornPlace>(['cloak', 'head', 'feet', 'hands', 'wrists']);

function fail(reason: string): GearChange {
  return { ok: false, reason };
}

function cloneEquip(equip: Character['equip']): Character['equip'] {
  return {
    primary: equip.primary ?? null,
    secondary: equip.secondary ?? null,
    armor: equip.armor ?? null,
    stowed: [...(equip.stowed ?? [])],
  };
}

function cloneItems(items: readonly InventoryItem[] | undefined): InventoryItem[] {
  return (items ?? []).map((item) => ({ ...item }));
}

function countStowedWeapons(ix: ContentIndex, stowed: readonly string[]): number {
  return stowed.filter((id) => ix.weapon(id) !== undefined).length;
}

export function gearChange(
  ch: Character,
  ix: ContentIndex,
  key: string,
  move: GearMove,
  now: { danger: boolean; freeStress: number },
): GearChange {
  const cut = key.indexOf(':');
  const kind = cut >= 0 ? key.slice(0, cut) : '';
  const id = cut >= 0 ? key.slice(cut + 1) : '';
  if (!id) return fail('Ya no lo llevas.');

  if (kind === 'weapon') {
    const def = ix.weapon(id);
    if (!def) return fail('Ya no lo llevas.');
    const inPrimary = ch.equip.primary === id;
    const inSecondary = ch.equip.secondary === id;
    const inStowed = (ch.equip.stowed ?? []).includes(id);
    if (!inPrimary && !inSecondary && !inStowed) return fail('Ya no lo llevas.');

    if (move === 'on') {
      if (inPrimary || inSecondary) return fail('Ya lo tienes en uso.');
      if (def.tier > tierOf(ch.level)) {
        return fail(`Es de rango ${def.tier}: aún no puedes usarlo.`);
      }
      const nextEquip = cloneEquip(ch.equip);
      const slot: 'primary' | 'secondary' = def.secondary ? 'secondary' : 'primary';
      const otherSlot = slot === 'primary' ? 'secondary' : 'primary';
      const displaced: string[] = [];
      const oldTarget = nextEquip[slot];
      if (oldTarget && oldTarget !== id) displaced.push(oldTarget);
      nextEquip[slot] = id;
      const otherId = nextEquip[otherSlot];
      if (otherId && otherId !== id) {
        const other = ix.weapon(otherId);
        if (def.hands + (other?.hands ?? 0) > 2) {
          if (!displaced.includes(otherId)) displaced.push(otherId);
          nextEquip[otherSlot] = null;
        }
      }
      const stowed = nextEquip.stowed.filter((entry) => entry !== id);
      for (const oldId of displaced) {
        if (!stowed.includes(oldId)) stowed.push(oldId);
      }
      nextEquip.stowed = stowed;
      if (countStowedWeapons(ix, stowed) > 2) {
        return fail('Solo puedes guardar dos armas. Suelta una primero.');
      }
      if (now.danger && now.freeStress < 1) {
        return fail('No te queda Estrés libre para cambiar de arma.');
      }
      const names = displaced.map((oldId) => ix.weapon(oldId)?.name ?? oldId);
      const stored = names.length > 0 ? ` y guarda ${joinNames(names)}` : '';
      const line = `${ch.name} empuña ${def.name}${def.secondary ? ' como secundaria' : ''}${stored}`;
      const stress: 0 | 1 = now.danger ? 1 : 0;
      return { ok: true, equip: nextEquip, items: cloneItems(ch.items), stress, line };
    }

    if (move === 'off') {
      if (!inPrimary && !inSecondary) {
        if (inStowed) return fail('No lo tienes en uso.');
        return fail('Ya no lo llevas.');
      }
      const nextEquip = cloneEquip(ch.equip);
      if (nextEquip.primary === id) nextEquip.primary = null;
      if (nextEquip.secondary === id) nextEquip.secondary = null;
      const stowed = nextEquip.stowed.filter((entry) => entry !== id);
      stowed.push(id);
      nextEquip.stowed = stowed;
      if (countStowedWeapons(ix, stowed) > 2) {
        return fail('Solo puedes guardar dos armas. Suelta una primero.');
      }
      return {
        ok: true,
        equip: nextEquip,
        items: cloneItems(ch.items),
        stress: 0,
        line: `${ch.name} guarda ${def.name}`,
      };
    }

    const nextEquip = cloneEquip(ch.equip);
    if (nextEquip.primary === id) nextEquip.primary = null;
    if (nextEquip.secondary === id) nextEquip.secondary = null;
    nextEquip.stowed = nextEquip.stowed.filter((entry) => entry !== id);
    return {
      ok: true,
      equip: nextEquip,
      items: cloneItems(ch.items),
      stress: 0,
      line: `${ch.name} suelta ${def.name}`,
    };
  }

  if (kind === 'armor') {
    const def = ix.armor(id);
    if (!def) return fail('Ya no lo llevas.');
    const worn = ch.equip.armor === id;
    const inStowed = (ch.equip.stowed ?? []).includes(id);
    if (!worn && !inStowed) return fail('Ya no lo llevas.');

    if (move === 'on') {
      if (worn) return fail('Ya lo tienes en uso.');
      if (def.tier > tierOf(ch.level)) {
        return fail(`Es de rango ${def.tier}: aún no puedes usarlo.`);
      }
      if (now.danger) return fail('La armadura no se cambia en peligro.');
      const nextEquip = cloneEquip(ch.equip);
      const old = nextEquip.armor;
      nextEquip.armor = id;
      let stowed = nextEquip.stowed.filter((entry) => entry !== id);
      if (old && old !== id) {
        stowed = stowed.filter((entry) => entry !== old);
        stowed.push(old);
      }
      nextEquip.stowed = stowed;
      const oldName = old && old !== id ? ix.armor(old)?.name ?? old : null;
      const stored = oldName ? ` y guarda ${oldName}` : '';
      return {
        ok: true,
        equip: nextEquip,
        items: cloneItems(ch.items),
        stress: 0,
        line: `${ch.name} se pone ${def.name}${stored}`,
      };
    }

    if (move === 'off') {
      if (!worn) {
        if (inStowed) return fail('No lo tienes en uso.');
        return fail('Ya no lo llevas.');
      }
      if (now.danger) return fail('La armadura no se cambia en peligro.');
      const nextEquip = cloneEquip(ch.equip);
      nextEquip.armor = null;
      nextEquip.stowed = [...nextEquip.stowed.filter((entry) => entry !== id), id];
      return {
        ok: true,
        equip: nextEquip,
        items: cloneItems(ch.items),
        stress: 0,
        line: `${ch.name} se quita ${def.name}`,
      };
    }

    if (worn && now.danger) return fail('La armadura no se cambia en peligro.');
    const nextEquip = cloneEquip(ch.equip);
    if (worn) nextEquip.armor = null;
    nextEquip.stowed = nextEquip.stowed.filter((entry) => entry !== id);
    return {
      ok: true,
      equip: nextEquip,
      items: cloneItems(ch.items),
      stress: 0,
      line: `${ch.name} suelta ${def.name}`,
    };
  }

  if (kind === 'item') {
    const index = (ch.items ?? []).findIndex((item) => item.id === id);
    if (index < 0) return fail('Ya no lo llevas.');
    const item = ch.items[index]!;

    if (move === 'on') {
      if (item.worn === true) return fail('Ya lo tienes en uso.');
      const place = gearTrace(item, ix).place;
      if (!place) return fail('Eso no se lleva puesto.');
      const nextItems = cloneItems(ch.items);
      nextItems[index]!.worn = true;
      const displaced: string[] = [];
      if (LIMITED_PLACES.has(place)) {
        for (let other = 0; other < ch.items.length; other++) {
          if (other === index) continue;
          const candidate = ch.items[other]!;
          if (candidate.worn !== true) continue;
          if (gearTrace(candidate, ix).place !== place) continue;
          nextItems[other]!.worn = false;
          displaced.push(candidate.name);
        }
      }
      const takenOff = displaced.length > 0 ? ` y se quita ${joinNames(displaced)}` : '';
      return {
        ok: true,
        equip: cloneEquip(ch.equip),
        items: nextItems,
        stress: 0,
        line: `${ch.name} se pone ${item.name}${takenOff}`,
      };
    }

    if (move === 'off') {
      if (item.worn !== true) return fail('No lo tienes en uso.');
      const nextItems = cloneItems(ch.items);
      nextItems[index]!.worn = false;
      return {
        ok: true,
        equip: cloneEquip(ch.equip),
        items: nextItems,
        stress: 0,
        line: `${ch.name} se quita ${item.name}`,
      };
    }

    const nextItems = cloneItems(ch.items);
    const qty = item.qty - 1;
    if (qty <= 0) nextItems.splice(index, 1);
    else nextItems[index]!.qty = qty;
    return {
      ok: true,
      equip: cloneEquip(ch.equip),
      items: nextItems,
      stress: 0,
      line: `${ch.name} suelta ${item.name}`,
    };
  }

  return fail('Ya no lo llevas.');
}
