import { describe, expect, test } from 'vitest';
import type { PendingRoll, RollData } from '../src/shared/types.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';
import { askRoll, attack, resolveRoll } from '../src/engine/roll-flow.ts';
import { useAction } from '../src/engine/actions.ts';
import { findAdversary } from '../src/engine/game.ts';
import { startCombat } from '../src/engine/gm-moves.ts';
import { startSession } from '../src/engine/rest.ts';
import { sheetOf } from '../src/engine/sheet.ts';

function pendingRoll(g: ReturnType<typeof makePartidaGame>, index = 0): PendingRoll {
  const all = [g.c.turn.pending, ...g.c.turn.queue].filter(
    (entry): entry is PendingRoll => entry?.type === 'roll',
  );
  return all[index]!;
}

describe('05d tirada de grupo', () => {
  test('1-3. orden, grupo, reacciones sin threat/stakes y líder al final', () => {
    const kael = makePc('p1', 'Kael');
    const mira = makePc('p2', 'Mira', { traits: { strength: 2, agility: 3, finesse: 0, instinct: 0, presence: 1, knowledge: 0 } });
    const tobar = makePc('p3', 'Tobar', { traits: { strength: 2, agility: 0, finesse: 0, instinct: 2, presence: 1, knowledge: 0 } });
    const g = makePartidaGame([kael, mira, tobar]);
    const stakes = { success: 'Cruzan', failure: 'Caen' };
    const result = askRoll(g, {
      characters: ['Mira', 'Tobar'],
      leader: 'Kael',
      trait: 'strength',
      traits: [
        { personaje: 'Mira', rasgo: 'agility' },
        { characterId: 'p3', trait: 'instinct' },
      ],
      difficulty: 12,
      why: 'Cruzar el puente',
      stakes,
      threat: { from: 'Bandido', damage: null, onSave: 'none', conditions: [], marks: [] },
    });
    expect(result.guide).toContain('Kael');
    const all = [g.c.turn.pending, ...g.c.turn.queue] as PendingRoll[];
    expect(all).toHaveLength(3);
    expect(all[0]).toMatchObject({ characterId: mira.id, kind: 'reaction', trait: 'agility', difficulty: 12, threat: null, stakes: null });
    expect(all[1]).toMatchObject({ characterId: tobar.id, kind: 'reaction', trait: 'instinct', difficulty: 12, threat: null, stakes: null });
    expect(all[2]).toMatchObject({ characterId: kael.id, kind: 'action', trait: 'strength', difficulty: 12 });
    expect(all[2]!.stakes).toEqual(stakes);
    expect(all[2]!.threat).not.toBeNull();
    const groupId = all[0]!.group?.id;
    expect(groupId).toBeTruthy();
    for (const pending of all) {
      expect(pending.group).toEqual({ id: groupId, leaderId: kael.id });
    }

    // Con una sola persona viva es una tirada normal.
    g.c.turn.pending = null;
    g.c.turn.queue = [];
    mira.status = 'down';
    tobar.status = 'down';
    const single = askRoll(g, {
      characters: ['Kael', 'Mira'],
      leader: 'Kael',
      trait: 'strength',
      difficulty: 10,
      why: 'Forzar',
      stakes,
    });
    expect(single.guide).toContain('Mira');
    const only = g.c.turn.pending as unknown as PendingRoll;
    expect(only.characterId).toBe(kael.id);
    expect(only.kind).toBe('action');
    expect(only.group).toBeUndefined();
    expect(only.stakes).toEqual(stakes);
  });

  test('2. reacciones suman ayuda o estorba al líder y los caídos no cuentan', () => {
    const kael = makePc('p1', 'Kael');
    const mira = makePc('p2', 'Mira');
    const tobar = makePc('p3', 'Tobar');
    const g = makePartidaGame([kael, mira, tobar], [10, 5, 1, 2, 6, 4]);
    askRoll(g, {
      characters: ['Kael', 'Mira', 'Tobar'],
      leader: 'Kael',
      trait: 'strength',
      traits: [{ personaje: 'Mira', rasgo: 'strength' }, { personaje: 'Tobar', rasgo: 'strength' }],
      difficulty: 15,
      why: 'Trepar',
    });
    // Mira acierta: +1 al líder.
    resolveRoll(g, mira.id, {});
    const leader = pendingRoll(g, 1);
    expect(leader.characterId).toBe(kael.id);
    expect(leader.mods).toContainEqual({ label: 'Mira ayuda', value: 1 });

    // Mira cae antes de que tire el líder: su bonificación no cuenta.
    mira.status = 'down';
    // Tobar falla: -1 al líder.
    resolveRoll(g, tobar.id, {});
    expect(leader.mods).toContainEqual({ label: 'Tobar estorba', value: -1 });
    resolveRoll(g, kael.id, {});
    const draft = [...g.out].reverse().find((entry) => entry.kind === 'roll');
    const data = draft?.data as RollData;
    expect(data.parts.some((part) => part.label === 'Mira ayuda')).toBe(false);
    expect(data.parts.some((part) => part.label === 'Tobar estorba')).toBe(true);
  });
});

describe('05d tirada en equipo', () => {
  test('4. errores y uso por sesión', () => {
    const kael = makePc('p1', 'Kael', { hope: 1 });
    const mira = makePc('p2', 'Mira');
    const g = makePartidaGame([kael, mira], [5, 3, 4, 2]);
    askRoll(g, { characters: [kael.id], trait: 'agility', difficulty: 10, why: 'Saltar', kind: 'reaction' });
    expect(() => resolveRoll(g, kael.id, { with: mira.id })).toThrow(/reacción/);
    g.c.turn.pending = null;
    askRoll(g, { characters: [kael.id], trait: 'agility', difficulty: 10, why: 'Saltar' });
    expect(() => resolveRoll(g, kael.id, { with: kael.id })).toThrow(/contigo/);
    mira.status = 'down';
    expect(() => resolveRoll(g, kael.id, { with: mira.id })).toThrow(/Mira/);
    mira.status = 'alive';
    expect(() => resolveRoll(g, kael.id, { with: mira.id })).toThrow(/Esperanza/);
    kael.hope = 5;
    kael.used.tag = 1;
    expect(() => resolveRoll(g, kael.id, { with: mira.id })).toThrow(/sesión/);
    startSession(g);
    expect(kael.used.tag).toBeUndefined();

    // allyCost del compañero y efectos en la hoja
    mira.effects.push({
      id: 'tag-cost',
      name: 'Compañero',
      text: '',
      from: 'prueba',
      duration: 'scene',
      changes: [{ key: 'tag.allyCost', op: 'subtract', value: '1' }],
      when: [],
      stacks: 1,
      vars: {},
    });
    expect(sheetOf(mira, g.ix).tag).toEqual({ max: 1, allyCost: 2 });
  });

  test('5-6. vale la mejor, esperanza/miedo compartidos y foco/cuentas una vez', () => {
    const kael = makePc('p1', 'Kael', { hope: 5, marks: { hp: 0, stress: 1, armor: 0 } });
    const mira = makePc('p2', 'Mira', { hope: 5, marks: { hp: 0, stress: 1, armor: 0 } });
    const g = makePartidaGame([kael, mira], [2, 5, 6, 3]);
    g.c.countdowns.push({
      id: 'cd',
      name: 'Ritual',
      now: 5,
      start: 5,
      kind: 'progress',
      loop: false,
      effect: 'Se cumple',
      secret: false,
    });
    askRoll(g, { characters: [kael.id], trait: 'agility', difficulty: 10, why: 'Actuar' });
    const result = resolveRoll(g, kael.id, { with: mira.id });
    expect(result.lines).toContain('Kael y Mira actúan en equipo');
    expect(result.guide).toContain('Kael y Mira actúan en equipo');
    expect(result.guide).not.toContain('Por resolver a mano:');
    const draft = [...g.out].reverse().find((entry) => entry.kind === 'roll');
    const data = draft?.data as RollData;
    expect(data.outcome).toBe('successHope');
    expect(data.tag).toMatchObject({ characterId: mira.id, name: 'Mira', hope: 6, fear: 3, used: 'partner' });
    expect(kael.hope).toBe(3); // 5 - 3 + 1
    expect(mira.hope).toBe(6); // 5 + 1
    expect(g.c.countdowns[0]!.now).toBe(3); // solo una vez, éxito con Esperanza = -2
    expect(g.c.turn.spotlight).toBe('players');

    // Crítico: ambos ganan 1 y quitan 1 de Estrés.
    const kael2 = makePc('p3', 'Kael', { hope: 5, marks: { hp: 0, stress: 1, armor: 0 } });
    const mira2 = makePc('p4', 'Mira', { hope: 5, marks: { hp: 0, stress: 1, armor: 0 } });
    const g2 = makePartidaGame([kael2, mira2], [5, 5, 2, 3]);
    askRoll(g2, { characters: [kael2.id], trait: 'agility', difficulty: 10, why: 'Actuar' });
    resolveRoll(g2, kael2.id, { with: mira2.id });
    expect(kael2.marks.stress).toBe(0);
    expect(mira2.marks.stress).toBe(0);
    expect(kael2.hope).toBe(3);
    expect(mira2.hope).toBe(6);

    // Con Miedo: el DJ gana 2.
    const kael3 = makePc('p5', 'Kael', { hope: 5 });
    const mira3 = makePc('p6', 'Mira', { hope: 5 });
    const g3 = makePartidaGame([kael3, mira3], [3, 6, 2, 4], 1);
    askRoll(g3, { characters: [kael3.id], trait: 'agility', difficulty: 10, why: 'Actuar' });
    resolveRoll(g3, kael3.id, { with: mira3.id });
    expect(g3.c.fear).toBe(3);
  });

  test('7-8. ataque en equipo suma daños y tipos del iniciador', () => {
    const kael = makePc('p1', 'Kael', { hope: 5 });
    const mira = makePc('p2', 'Mira', { hope: 5 });
    const g = makePartidaGame([kael, mira], [7, 4, 5, 2, 4, 5]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    g.ix.weapon('sword')!.types = ['magical'];
    attack(g, kael.id, 'sword', [adv.id]);
    const result = resolveRoll(g, kael.id, { with: mira.id });
    expect(result.guide).toContain('Kael y Mira actúan en equipo');
    const draft = [...g.out].reverse().find((entry) => entry.kind === 'roll');
    const data = draft?.data as RollData;
    expect(data.tag).toMatchObject({ name: 'Mira', hope: 5, fear: 2, used: 'own' });
    expect(data.damage?.dice).toEqual([
      { sides: 8, value: 4 },
      { sides: 8, value: 5 },
    ]);
    expect(data.damage?.flat).toBe(4);
    expect(data.damage?.total).toBe(13);
    expect(data.damage?.types).toEqual(['magical']);
    expect(data.damage?.text).toBe('1d8 + 2 + 1d8 + 2');
  });

  test('9. guía: texto completo solo si dice más que daño y costo', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [{ id: 'fire', loadout: true }],
      hope: 3,
    });
    const g = makePartidaGame([kael], [8, 3, 4]);
    const feature = g.ix.card('fire')!.feature;
    const action = feature.actions[0]!;
    feature.text = '**Gasta 1 de Esperanza** para causar 1d6 de daño mágico.';
    useAction(g, kael.id, { sourceId: 'fire', actionId: action.id }, { targets: [kael.id] });
    const simple = resolveRoll(g, kael.id, {});
    expect(simple.guide).not.toContain('Por resolver a mano:');

    const kael2 = makePc('p2', 'Kael', {
      cards: [{ id: 'fire', loadout: true }],
      hope: 3,
    });
    const g2 = makePartidaGame([kael2], [8, 3, 4]);
    const feature2 = g2.ix.card('fire')!.feature;
    feature2.name = 'Bola de fuego';
    feature2.text = '**Gasta 1 de Esperanza** para lanzar una bola de fuego que causa 1d6 de daño mágico. El objetivo queda Vulnerable.';
    const action2 = feature2.actions[0]!;
    useAction(g2, kael2.id, { sourceId: 'fire', actionId: action2.id }, { targets: [kael2.id] });
    const extra = resolveRoll(g2, kael2.id, {});
    expect(extra.guide).toContain('Por resolver a mano: Texto de Bola de fuego:');
    expect(extra.guide).toContain(feature2.text);
    expect(extra.guide.endsWith('Lo que ya salió arriba está aplicado; el resto decídelo tú.')).toBe(true);
    expect(action2).toBeTruthy();
  });
});
