import { describe, expect, test } from 'vitest';
import type { AdversaryView, Sheet } from '../src/shared/types.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { opcionesDeMano } from '../src/web/table/reglas.ts';
import { makeCharacter } from './personajes.ts';

function makeSheet(attacks: Sheet['attacks']): Sheet {
  return {
    tier: 1,
    prof: 1,
    evasion: 12,
    hpMax: 6,
    stressMax: 6,
    hopeMax: 6,
    armorMax: 3,
    major: 7,
    severe: 13,
    traits: { agility: 2, strength: -1, finesse: 1, instinct: 0, presence: 0, knowledge: 1 },
    cast: null,
    domains: [],
    attacks,
    features: [],
    loadoutMax: 5,
    resist: { physical: 'none', magical: 'none' },
    reduce: { physical: 0, magical: 0 },
    stressReduce: { minor: null, major: null, severe: null, any: null },
    severityDown: 0,
    armorSteps: 1,
    armorPerHit: 1,
    armorBlocked: [],
    immuneTo: [],
    hopeDie: 12,
    fearDie: 12,
    advantageOn: [],
    disadvantageOn: [],
    restMoves: { short: 2, long: 2, longInShort: 0 },
    breakdown: {} as Sheet['breakdown'],
    warnings: [],
  };
}

function adv(partial: Partial<AdversaryView> & { id: string; name: string }): AdversaryView {
  return {
    type: 'standard',
    text: 'Un enemigo.',
    health: 'fresh',
    range: 'close',
    engaged: [],
    conditions: [],
    defeated: false,
    fate: null,
    portrait: null,
    difficulty: 12,
    ...partial,
  };
}

const katana: Sheet['attacks'][number] = {
  id: 'katana',
  slot: 'primary',
  name: 'Katana',
  trait: 'agility',
  range: 'melee',
  bonus: 2,
  parts: [{ label: 'Agilidad', value: 2 }],
  damage: '(@prof)d10 + 3',
  damageText: '1d10 + 3',
  types: ['physical'],
  features: [],
};

function mano(character = makeCharacter({ id: 'pc1' }), adversarios: AdversaryView[] = []) {
  const sheet = makeSheet([katana]);
  return opcionesDeMano({
    personaje: { character, sheet },
    personajes: [{ character, sheet }],
    adversarios,
    miedo: 2,
    ix: {} as ContentIndex,
  }).find((entrada) => entrada.tipo === 'ataque');
}

describe('mano y alcance con movimiento', () => {
  test('4. blancos por reachOf, motivos de apagado y aviso de acercarse', () => {
    const cerca = mano(undefined, [adv({ id: 'a1', name: 'Bandido', range: 'close' })]);
    expect(cerca?.puede).toBe(true);
    expect(cerca?.acciones[0]?.blancos).toEqual(['a1']);
    expect(cerca?.acciones[0]?.teAcercas).toBe(true);

    const lejos = mano(undefined, [adv({ id: 'a1', name: 'Bandido', range: 'far' })]);
    expect(lejos?.puede).toBe(false);
    expect(lejos?.motivo).toBe('Están lejos. Di cómo te acercas.');
    expect(lejos?.acciones[0]?.motivo).toBe('Están lejos. Di cómo te acercas.');

    const apresado = makeCharacter({
      id: 'pc1',
      conditions: [{ id: 'restrained', name: 'Apresado', until: '', from: '', scene: false }],
    });
    const sinPegado = mano(apresado, [adv({ id: 'a1', name: 'Bandido', range: 'close' })]);
    expect(sinPegado?.puede).toBe(false);
    expect(sinPegado?.motivo).toBe('Estás apresado: solo alcanzas a quien tienes encima.');
    expect(sinPegado?.acciones[0]?.teAcercas).toBe(false);

    const conPegado = mano(apresado, [
      adv({ id: 'a1', name: 'Bandido', range: 'close', engaged: ['pc1'] }),
    ]);
    expect(conPegado?.puede).toBe(true);
    expect(conPegado?.acciones[0]?.blancos).toEqual(['a1']);
  });

  test('un arma llamada Sin arma produce Ataque sin arma', () => {
    const sinArma = { ...katana, id: 'unarmed', name: 'Sin arma' };
    const character = makeCharacter({ id: 'pc1' });
    const sheet = makeSheet([sinArma]);
    const entradas = opcionesDeMano({
      personaje: { character, sheet },
      personajes: [{ character, sheet }],
      adversarios: [adv({ id: 'a1', name: 'Bandido', range: 'melee', engaged: ['pc1'] })],
      miedo: 2,
      ix: {} as ContentIndex,
    });
    const ataque = entradas.find((entrada) => entrada.tipo === 'ataque');
    expect(ataque?.acciones[0]?.nombre).toBe('Ataque sin arma');
  });
});
