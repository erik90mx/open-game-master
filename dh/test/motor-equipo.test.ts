import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { ContentPack, EffectDef, InventoryItem } from '../src/shared/types.ts';
import { indexContent } from '../src/engine/content.ts';
import { gearChange, gearOf, gearTrace } from '../src/engine/gear.ts';
import { activeEffectEntries, sheetOf } from '../src/engine/sheet.ts';
import { loadContent, makeContent } from '../src/server/content.ts';
import { characterPatchSchema } from '../src/shared/api.ts';
import { WORN_PLACES } from '../../src/lib/srd/worn-places.ts';
import { makePartidaPack, makePc } from './motor-partida-fixture.ts';

const icons = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../src/lib/painted-icons.json', import.meta.url)), 'utf8'),
) as Record<string, string[]>;

function effect(
  id: string,
  name: string,
  nameEn: string,
  key: string,
  value: string,
  always = true,
): EffectDef {
  return {
    id,
    name,
    nameEn,
    always,
    toggle: false,
    statuses: [],
    changes: [{ key: key as EffectDef['changes'][number]['key'], op: 'add', value }],
    when: [],
  };
}

function makeEquipoPack(): ContentPack {
  const pack = makePartidaPack();
  pack.weapons.push(
    {
      id: 'greatclub',
      name: 'Mazo a dos manos',
      nameEn: 'Greatclub',
      text: '',
      source: 'core',
      tier: 1,
      secondary: false,
      hands: 2,
      trait: 'strength',
      range: 'melee',
      damage: '(@prof)d10 + 2',
      types: ['physical'],
      features: [],
    },
    {
      id: 'fine-axe',
      name: 'Hacha fina',
      nameEn: 'Fine Axe',
      text: '',
      source: 'core',
      tier: 2,
      secondary: false,
      hands: 1,
      trait: 'strength',
      range: 'melee',
      damage: '(@prof)d8 + 1',
      types: ['physical'],
      features: [],
    },
  );
  pack.armors.push(
    {
      id: 'plate',
      name: 'Placas',
      nameEn: 'Plate',
      text: '',
      source: 'core',
      tier: 1,
      score: 4,
      major: 7,
      severe: 15,
      features: [],
    },
    {
      id: 'fine-armor',
      name: 'Armadura fina',
      nameEn: 'Fine Armor',
      text: '',
      source: 'core',
      tier: 2,
      score: 3,
      major: 6,
      severe: 13,
      features: [],
    },
  );
  pack.items.push(
    {
      id: 'cloak-def',
      name: 'Capa',
      nameEn: 'Cloak of Test',
      text: '',
      source: 'core',
      kind: 'gear',
      actions: [],
      place: 'cloak',
      effects: [effect('cloak-eff', 'Capa', 'Cloak', 'trait.agility', '1')],
    },
    {
      id: 'ring-def',
      name: 'Anillo',
      nameEn: 'Ring of Test',
      text: '',
      source: 'core',
      kind: 'gear',
      actions: [],
      place: 'ring',
      effects: [effect('ring-eff', 'Anillo', 'Ring', 'trait.strength', '1')],
    },
    {
      id: 'relic-def',
      name: 'Reliquia',
      nameEn: 'Test Relic',
      text: '',
      source: 'core',
      kind: 'loot',
      actions: [],
      effects: [effect('relic-eff', 'Reliquia', 'Test Relic', 'trait.presence', '1')],
    },
    {
      id: 'relic2-def',
      name: 'Otra reliquia',
      nameEn: 'Other Relic',
      text: '',
      source: 'core',
      kind: 'loot',
      actions: [],
      effects: [effect('relic2-eff', 'Otra reliquia', 'Other Relic', 'trait.knowledge', '1')],
    },
    {
      id: 'consumable-def',
      name: 'Poción rara',
      nameEn: 'Rare Potion',
      text: '',
      source: 'core',
      kind: 'consumable',
      actions: [],
      effects: [effect('consumable-eff', 'Poción rara', 'Rare Potion', 'trait.finesse', '1')],
    },
    {
      id: 'idle-def',
      name: 'Objeto apagado',
      nameEn: 'Idle Item',
      text: '',
      source: 'core',
      kind: 'gear',
      actions: [],
      effects: [effect('idle-eff', 'Objeto apagado', 'Idle Item', 'trait.instinct', '1', false)],
    },
  );
  return pack;
}

function item(id: string, name: string, defId: string | null = null, qty = 1, worn?: boolean): InventoryItem {
  return { id, defId, name, qty, note: '', ...(worn === undefined ? {} : { worn }) };
}

describe('catálogo con dibujos y lugares', () => {
  test('toda arma, armadura y objeto real tiene un dibujo que existe en painted-icons', () => {
    const { pack } = loadContent();
    for (const def of [...pack.weapons, ...pack.armors, ...pack.items]) {
      expect(def.art, `${def.name} sin art`).toBeTruthy();
      const art = def.art!;
      const [family, key] = art.split('/');
      if (family === 'glyph') continue;
      expect(family, art).toBeTruthy();
      expect(key, art).toBeTruthy();
      expect(icons[family!], `${art} no es una familia de painted-icons`).toBeDefined();
      expect(icons[family!]!.includes(key!), `${art} no está en painted-icons`).toBe(true);
    }
    for (const def of pack.items) {
      if (def.place !== undefined && def.place !== null) {
        expect(WORN_PLACES as readonly string[]).toContain(def.place);
      }
    }
  });

  test('applyArt lee objetos y lugares y descarta lugares que no son del cuerpo', () => {
    const pack = makePartidaPack();
    const loaded = makeContent(pack, {
      art: {
        objetos: { 'inventory/prueba': ['sword', 'leather', 'potion'] },
        lugares: { head: ['potion'], inventado: ['potion'] },
      },
    });
    expect(loaded.ix.weapon('sword')!.art).toBe('inventory/prueba');
    expect(loaded.ix.armor('leather')!.art).toBe('inventory/prueba');
    expect(loaded.ix.item('potion')!.art).toBe('inventory/prueba');
    expect(loaded.ix.item('potion')!.place).toBe('head');
    expect(loaded.art.objetos['inventory/prueba']).toEqual(['sword', 'leather', 'potion']);
  });

  test('api acepta el campo worn', () => {
    const parsed = characterPatchSchema.parse({
      items: [{ id: 'i1', defId: null, name: 'Cosa', qty: 1, note: '', worn: true }],
    });
    expect(parsed.items?.[0]?.worn).toBe(true);
    expect(() =>
      characterPatchSchema.parse({
        items: [{ id: 'i1', defId: null, name: 'Cosa', qty: 1, note: '', worn: 'sí' }],
      }),
    ).toThrow();
  });
});

describe('gearTrace', () => {
  test('manda la definición conocida sobre las palabras', () => {
    const pack = makeEquipoPack();
    const cloak = pack.items.find((entry) => entry.id === 'cloak-def')!;
    cloak.art = 'inventory/magic-cloak';
    const ix = indexContent(pack);
    expect(gearTrace({ defId: 'cloak-def', name: 'Espada cualquiera' }, ix)).toEqual({
      art: 'inventory/magic-cloak',
      place: 'cloak',
    });
    expect(gearTrace({ defId: 'sword', name: 'Espada' }, ix)).toEqual({ art: null, place: null });
  });

  test('palabras inventadas: primera conocida, frases antes que palabras y plurales', () => {
    const ix = indexContent(makeEquipoPack());
    expect(gearTrace({ defId: null, name: 'Poción de ceniza (entera)' }, ix)).toEqual({
      art: 'inventory/gear-potion-of-healing',
      place: null,
    });
    expect(gearTrace({ defId: null, name: 'Unas botas viejas' }, ix)).toEqual({
      art: 'inventory/magic-boots',
      place: 'feet',
    });
    expect(gearTrace({ defId: null, name: 'Capa de lluvia' }, ix)).toEqual({
      art: 'inventory/magic-cloak',
      place: 'cloak',
    });
    expect(gearTrace({ defId: null, name: 'Una piedra de afilar' }, ix)).toEqual({
      art: 'inventory/gear-whetstone',
      place: null,
    });
    expect(gearTrace({ defId: null, name: 'Luces de feria' }, ix)).toEqual({
      art: null,
      place: null,
    });
    expect(gearTrace({ defId: null, name: 'Frasco con aceite para botas' }, ix)).toEqual({
      art: 'inventory/gear-vial',
      place: null,
    });
    expect(gearTrace({ defId: null, name: 'Unas piedras de afilar' }, ix)).toEqual({
      art: 'inventory/gear-whetstone',
      place: null,
    });
    expect(gearTrace({ defId: null, name: 'Unas capas viejas' }, ix)).toEqual({
      art: 'inventory/magic-cloak',
      place: 'cloak',
    });
  });
});

describe('gearOf', () => {
  test('orden, lugares, dibujos, cantidades y claves sin repetir', () => {
    const pack = makeEquipoPack();
    pack.weapons.find((entry) => entry.id === 'sword')!.art = 'inventory/weapon-longsword';
    pack.armors.find((entry) => entry.id === 'leather')!.art = 'inventory/armor-leather';
    pack.items.find((entry) => entry.id === 'cloak-def')!.art = 'item/cloak-custom';
    const ix = indexContent(pack);
    const ch = makePc('p1', 'Kael', {
      equip: {
        primary: 'sword',
        secondary: 'dagger',
        armor: 'leather',
        stowed: ['club', 'plate', 'sword'],
      },
      items: [
        item('cape', 'Capa', null, 1, true),
        item('torch', 'Antorcha', null, 2, false),
        item('cl', 'Capa fina', 'cloak-def'),
      ],
    });
    const rows = gearOf(ch, ix);
    expect(rows.map((row) => row.key)).toEqual([
      'weapon:sword',
      'weapon:dagger',
      'armor:leather',
      'weapon:club',
      'armor:plate',
      'item:cape',
      'item:torch',
      'item:cl',
    ]);
    expect(rows[0]).toMatchObject({
      kind: 'weapon',
      id: 'sword',
      name: 'Espada',
      qty: 1,
      on: true,
      place: 'held',
      art: 'inventory/weapon-longsword',
    });
    expect(rows[1]).toMatchObject({ id: 'dagger', on: true, place: 'shield', art: null });
    expect(rows[2]).toMatchObject({ id: 'leather', on: true, place: 'armor' });
    expect(rows[3]).toMatchObject({ id: 'club', on: false, place: 'held' });
    expect(rows[4]).toMatchObject({ id: 'plate', on: false, place: 'armor' });
    expect(rows[5]).toMatchObject({
      id: 'cape',
      name: 'Capa',
      qty: 1,
      on: true,
      place: 'cloak',
      art: 'inventory/magic-cloak',
    });
    expect(rows[6]).toMatchObject({
      id: 'torch',
      qty: 2,
      on: false,
      place: null,
      art: 'inventory/gear-torch',
    });
    expect(rows[7]).toMatchObject({
      id: 'cl',
      name: 'Capa fina',
      on: false,
      place: 'cloak',
      art: 'item/cloak-custom',
    });
  });
});

describe('gearChange de armas', () => {
  test('on en principal guarda la que estaba, y on en secundaria usa como secundaria', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: 'leather', stowed: ['club'] },
    });
    const snapshot = JSON.stringify(ch);
    const res = gearChange(ch, ix, 'weapon:club', 'on', { danger: false, freeStress: 0 });
    expect(res).toMatchObject({
      ok: true,
      stress: 0,
      line: 'Kael empuña Garrote y guarda Espada',
    });
    if (res.ok) {
      expect(res.equip).toMatchObject({ primary: 'club', secondary: null, armor: 'leather' });
      expect(res.equip.stowed).toEqual(['sword']);
      expect(res.equip).not.toBe(ch.equip);
      expect(res.equip.stowed).not.toBe(ch.equip.stowed);
      expect(res.items).not.toBe(ch.items);
    }
    expect(JSON.stringify(ch)).toBe(snapshot);

    const secondary = makePc('p2', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: null, stowed: ['dagger'] },
    });
    const res2 = gearChange(secondary, ix, 'weapon:dagger', 'on', {
      danger: false,
      freeStress: 0,
    });
    expect(res2).toMatchObject({
      ok: true,
      stress: 0,
      line: 'Kael empuña Daga como secundaria',
    });
    if (res2.ok) {
      expect(res2.equip).toMatchObject({ primary: 'sword', secondary: 'dagger' });
      expect(res2.equip.stowed).toEqual([]);
    }
  });

  test('arma de dos manos guarda también la de la otra mano y lista varias guardadas', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: 'dagger', armor: null, stowed: ['greatclub'] },
    });
    const res = gearChange(ch, ix, 'weapon:greatclub', 'on', {
      danger: false,
      freeStress: 0,
    });
    expect(res).toMatchObject({
      ok: true,
      line: 'Kael empuña Mazo a dos manos y guarda Espada y Daga',
    });
    if (res.ok) {
      expect(res.equip).toMatchObject({ primary: 'greatclub', secondary: null });
      expect(res.equip.stowed).toEqual(['sword', 'dagger']);
    }
  });

  test('on en peligro cuesta Estrés y sin Estrés libre se rechaza', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: 'leather', stowed: ['club'] },
    });
    expect(
      gearChange(ch, ix, 'weapon:club', 'on', { danger: true, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'No te queda Estrés libre para cambiar de arma.' });
    const res = gearChange(ch, ix, 'weapon:club', 'on', { danger: true, freeStress: 1 });
    expect(res).toMatchObject({
      ok: true,
      stress: 1,
      line: 'Kael empuña Garrote y guarda Espada',
    });
  });

  test('off guarda gratis siempre y rechaza si pasa de dos armas guardadas', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: null, stowed: ['club'] },
    });
    const res = gearChange(ch, ix, 'weapon:sword', 'off', {
      danger: true,
      freeStress: 0,
    });
    expect(res).toMatchObject({ ok: true, stress: 0, line: 'Kael guarda Espada' });
    if (res.ok) expect(res.equip.stowed).toEqual(['club', 'sword']);

    expect(
      gearChange(ch, ix, 'weapon:club', 'off', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'No lo tienes en uso.' });

    const full = makePc('p2', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: null, stowed: ['club', 'dagger'] },
    });
    expect(
      gearChange(full, ix, 'weapon:sword', 'off', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Solo puedes guardar dos armas. Suelta una primero.' });

    const three = makePc('p3', 'Kael', {
      equip: {
        primary: 'sword',
        secondary: null,
        armor: null,
        stowed: ['club', 'dagger', 'greatclub'],
      },
    });
    expect(
      gearChange(three, ix, 'weapon:greatclub', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Solo puedes guardar dos armas. Suelta una primero.' });
  });

  test('drop de arma desaparece de donde esté, gratis siempre', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: 'dagger', armor: null, stowed: ['club'] },
    });
    const fromHand = gearChange(ch, ix, 'weapon:sword', 'drop', {
      danger: true,
      freeStress: 0,
    });
    expect(fromHand).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Espada' });
    if (fromHand.ok) {
      expect(fromHand.equip.primary).toBeNull();
      expect(fromHand.equip.secondary).toBe('dagger');
    }
    const fromStowed = gearChange(ch, ix, 'weapon:club', 'drop', {
      danger: true,
      freeStress: 0,
    });
    expect(fromStowed).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Garrote' });
    if (fromStowed.ok) expect(fromStowed.equip.stowed).toEqual([]);
    expect(
      gearChange(ch, ix, 'weapon:no-existe', 'drop', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Ya no lo llevas.' });
  });

  test('ya en uso, rango y clave que no lleva', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: 'leather', stowed: ['fine-axe'] },
    });
    expect(
      gearChange(ch, ix, 'weapon:sword', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Ya lo tienes en uso.' });
    expect(
      gearChange(ch, ix, 'weapon:fine-axe', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Es de rango 2: aún no puedes usarlo.' });
    const level2 = makePc('p2', 'Kael', {
      level: 2,
      equip: { primary: null, secondary: null, armor: null, stowed: ['fine-axe'] },
    });
    expect(
      gearChange(level2, ix, 'weapon:fine-axe', 'on', { danger: false, freeStress: 0 }),
    ).toMatchObject({ ok: true, line: 'Kael empuña Hacha fina' });
    expect(
      gearChange(ch, ix, 'weapon:no-existe', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Ya no lo llevas.' });
  });
});

describe('gearChange de armadura', () => {
  test('on cambia y guarda la anterior; off la quita; drop la suelta', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: null, secondary: null, armor: 'plate', stowed: ['leather'] },
    });
    const snapshot = JSON.stringify(ch);
    const on = gearChange(ch, ix, 'armor:leather', 'on', {
      danger: false,
      freeStress: 0,
    });
    expect(on).toMatchObject({
      ok: true,
      stress: 0,
      line: 'Kael se pone Cuero y guarda Placas',
    });
    if (on.ok) {
      expect(on.equip.armor).toBe('leather');
      expect(on.equip.stowed).toEqual(['plate']);
    }
    expect(JSON.stringify(ch)).toBe(snapshot);

    expect(
      gearChange(ch, ix, 'armor:plate', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Ya lo tienes en uso.' });

    const wearing = makePc('p2', 'Kael', {
      equip: { primary: null, secondary: null, armor: 'leather', stowed: ['plate'] },
    });
    const off = gearChange(wearing, ix, 'armor:leather', 'off', {
      danger: false,
      freeStress: 0,
    });
    expect(off).toMatchObject({ ok: true, stress: 0, line: 'Kael se quita Cuero' });
    if (off.ok) {
      expect(off.equip.armor).toBeNull();
      expect(off.equip.stowed).toEqual(['plate', 'leather']);
    }
    expect(
      gearChange(wearing, ix, 'armor:plate', 'off', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'No lo tienes en uso.' });

    const drop = gearChange(wearing, ix, 'armor:leather', 'drop', {
      danger: false,
      freeStress: 0,
    });
    expect(drop).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Cuero' });
    if (drop.ok) {
      expect(drop.equip.armor).toBeNull();
      expect(drop.equip.stowed).toEqual(['plate']);
    }
  });

  test('en peligro no se cambia la puesta, pero soltar una guardada siempre se puede', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: null, secondary: null, armor: 'leather', stowed: ['plate'] },
    });
    const danger = { danger: true, freeStress: 0 };
    expect(gearChange(ch, ix, 'armor:plate', 'on', danger)).toEqual({
      ok: false,
      reason: 'La armadura no se cambia en peligro.',
    });
    expect(gearChange(ch, ix, 'armor:leather', 'off', danger)).toEqual({
      ok: false,
      reason: 'La armadura no se cambia en peligro.',
    });
    expect(gearChange(ch, ix, 'armor:leather', 'drop', danger)).toEqual({
      ok: false,
      reason: 'La armadura no se cambia en peligro.',
    });
    const stowedDrop = gearChange(ch, ix, 'armor:plate', 'drop', danger);
    expect(stowedDrop).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Placas' });
    if (stowedDrop.ok) expect(stowedDrop.equip.stowed).toEqual([]);
  });

  test('rango de armadura y clave ausente', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: null, secondary: null, armor: null, stowed: ['fine-armor'] },
    });
    expect(
      gearChange(ch, ix, 'armor:fine-armor', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Es de rango 2: aún no puedes usarlo.' });
    expect(
      gearChange(ch, ix, 'armor:no-existe', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Ya no lo llevas.' });
  });
});

describe('gearChange de objetos', () => {
  test('on y off, lugares limitados y lugares con varios; sin lugar se rechaza', () => {
    const ix = indexContent(makeEquipoPack());
    const base = makePc('p1', 'Kael', {
      equip: { primary: null, secondary: null, armor: null, stowed: [] },
      items: [
        item('cape', 'Capa'),
        item('mantle', 'Manto'),
        item('ring1', 'Anillo de plata'),
        item('ring2', 'Anillo de oro'),
        item('oil', 'Frasco con aceite para botas'),
        item('known', 'Capa fina', 'cloak-def'),
      ],
    });
    const snapshot = JSON.stringify(base);
    const first = gearChange(base, ix, 'item:mantle', 'on', { danger: true, freeStress: 0 });
    expect(first).toMatchObject({ ok: true, stress: 0, line: 'Kael se pone Manto' });
    expect(JSON.stringify(base)).toBe(snapshot);
    if (!first.ok) throw new Error('debía ponerse');
    const onBase = { ...base, items: first.items };
    const swap = gearChange(onBase, ix, 'item:cape', 'on', {
      danger: true,
      freeStress: 0,
    });
    expect(swap).toMatchObject({
      ok: true,
      stress: 0,
      line: 'Kael se pone Capa y se quita Manto',
    });
    if (swap.ok) {
      expect(swap.items.find((entry) => entry.id === 'cape')!.worn).toBe(true);
      expect(swap.items.find((entry) => entry.id === 'mantle')!.worn).toBe(false);
    }
    const withCape = swap.ok ? swap : null;
    if (!withCape) throw new Error('debía cambiarse');
    const off = gearChange({ ...base, items: withCape.items }, ix, 'item:cape', 'off', {
      danger: true,
      freeStress: 0,
    });
    expect(off).toMatchObject({ ok: true, stress: 0, line: 'Kael se quita Capa' });
    if (off.ok) expect(off.items.find((entry) => entry.id === 'cape')!.worn).toBe(false);
    expect(
      gearChange(base, ix, 'item:oil', 'on', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'Eso no se lleva puesto.' });
    expect(
      gearChange({ ...base, items: first.items }, ix, 'item:mantle', 'on', {
        danger: false,
        freeStress: 0,
      }),
    ).toEqual({ ok: false, reason: 'Ya lo tienes en uso.' });
    expect(
      gearChange(base, ix, 'item:cape', 'off', { danger: false, freeStress: 0 }),
    ).toEqual({ ok: false, reason: 'No lo tienes en uso.' });

    const ring1 = gearChange(base, ix, 'item:ring1', 'on', { danger: false, freeStress: 0 });
    if (!ring1.ok) throw new Error('debía ponerse el anillo');
    const ring2 = gearChange({ ...base, items: ring1.items }, ix, 'item:ring2', 'on', {
      danger: false,
      freeStress: 0,
    });
    expect(ring2).toMatchObject({ ok: true, line: 'Kael se pone Anillo de oro' });
    if (ring2.ok) {
      expect(ring2.items.find((entry) => entry.id === 'ring1')!.worn).toBe(true);
      expect(ring2.items.find((entry) => entry.id === 'ring2')!.worn).toBe(true);
    }

    const known = gearChange(base, ix, 'item:known', 'on', { danger: false, freeStress: 0 });
    expect(known).toMatchObject({ ok: true, line: 'Kael se pone Capa fina' });
  });

  test('los cinco lugares de uno solo desplazan al que estaba', () => {
    const ix = indexContent(makeEquipoPack());
    const pairs: [string, string][] = [
      ['Sombrero', 'Casco'],
      ['Capa', 'Manto'],
      ['Botas', 'Zapatos'],
      ['Guantes', 'Manoplas'],
      ['Brazalete', 'Pulsera'],
    ];
    for (const [first, second] of pairs) {
      const ch = makePc('p1', 'Kael', {
        equip: { primary: null, secondary: null, armor: null, stowed: [] },
        items: [item('a', first), item('b', second)],
      });
      const one = gearChange(ch, ix, 'item:a', 'on', { danger: false, freeStress: 0 });
      if (!one.ok) throw new Error(`no se puso ${first}`);
      const both = gearChange({ ...ch, items: one.items }, ix, 'item:b', 'on', {
        danger: false,
        freeStress: 0,
      });
      expect(both).toMatchObject({ ok: true, line: `Kael se pone ${second} y se quita ${first}` });
      if (both.ok) {
        expect(both.items.find((entry) => entry.id === 'a')!.worn).toBe(false);
        expect(both.items.find((entry) => entry.id === 'b')!.worn).toBe(true);
      }
    }
  });

  test('drop baja cantidad, borra al llegar a cero y es gratis siempre', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      equip: { primary: null, secondary: null, armor: null, stowed: [] },
      items: [item('torch', 'Antorcha', null, 2)],
    });
    const snapshot = JSON.stringify(ch);
    const one = gearChange(ch, ix, 'item:torch', 'drop', { danger: true, freeStress: 0 });
    expect(one).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Antorcha' });
    if (one.ok) {
      expect(one.items).toHaveLength(1);
      expect(one.items[0]!.qty).toBe(1);
      expect(one.items[0]).not.toBe(ch.items[0]);
    }
    expect(JSON.stringify(ch)).toBe(snapshot);
    if (!one.ok) throw new Error('debía soltar');
    const two = gearChange({ ...ch, items: one.items }, ix, 'item:torch', 'drop', {
      danger: true,
      freeStress: 0,
    });
    expect(two).toMatchObject({ ok: true, stress: 0, line: 'Kael suelta Antorcha' });
    if (two.ok) expect(two.items).toEqual([]);
    expect(
      gearChange({ ...ch, items: two.ok ? two.items : [] }, ix, 'item:torch', 'drop', {
        danger: false,
        freeStress: 0,
      }),
    ).toEqual({ ok: false, reason: 'Ya no lo llevas.' });
  });
});

describe('hoja: efectos de objetos llevados y reliquias', () => {
  test('aplica always de objetos no consumibles una vez por definición y solo la primera reliquia', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      items: [
        item('c1', 'Capa', 'cloak-def'),
        item('c2', 'Capa', 'cloak-def'),
        item('r1', 'Anillo', 'ring-def'),
        item('rel1', 'Reliquia', 'relic-def'),
        item('rel2', 'Otra reliquia', 'relic2-def'),
        item('cons', 'Poción rara', 'consumable-def'),
        item('idle', 'Objeto apagado', 'idle-def'),
        item('inv', 'Inventado'),
      ],
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.traits.agility).toBe(2);
    expect(sheet.traits.strength).toBe(3);
    expect(sheet.traits.finesse).toBe(0);
    expect(sheet.traits.instinct).toBe(0);
    expect(sheet.traits.presence).toBe(2);
    expect(sheet.traits.knowledge).toBe(0);
    expect(sheet.warnings).toContain('Solo puedes llevar una reliquia');
    const entries = activeEffectEntries(ch, ix);
    expect(entries.filter((entry) => entry.id === 'cloak-eff')).toHaveLength(1);
    expect(entries.some((entry) => entry.id === 'ring-eff')).toBe(true);
    expect(entries.some((entry) => entry.id === 'relic-eff')).toBe(true);
    expect(entries.some((entry) => entry.id === 'relic2-eff')).toBe(false);
    expect(entries.some((entry) => entry.id === 'consumable-eff')).toBe(false);
    expect(entries.some((entry) => entry.id === 'idle-eff')).toBe(false);
  });

  test('la primera reliquia depende del orden en que se llevan', () => {
    const ix = indexContent(makeEquipoPack());
    const ch = makePc('p1', 'Kael', {
      items: [item('rel2', 'Otra reliquia', 'relic2-def'), item('rel1', 'Reliquia', 'relic-def')],
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.traits.knowledge).toBe(1);
    expect(sheet.traits.presence).toBe(1);
    const entries = activeEffectEntries(ch, ix);
    expect(entries.some((entry) => entry.id === 'relic2-eff')).toBe(true);
    expect(entries.some((entry) => entry.id === 'relic-eff')).toBe(false);
  });
});
