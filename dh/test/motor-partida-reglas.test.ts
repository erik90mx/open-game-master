import { describe, expect, test } from 'vitest';
import type { ActiveEffect, GmRollData, PendingRoll, RestMove } from '../src/shared/types.ts';
import {
  adjust,
  activate,
  countdown,
  endCombat,
  give,
  groupAttack,
  harm,
  move,
  newScene,
  note,
  setCondition,
  startCombat,
} from '../src/engine/gm-moves.ts';
import {
  clear,
  gainFear,
  gainHope,
  mark,
  spendFear,
  spendHope,
} from '../src/engine/resources.ts';
import {
  askRoll,
  attack,
  help,
  resolveRoll,
  unroll,
} from '../src/engine/roll-flow.ts';
import {
  moveGear,
  swapCard,
  toggle,
  useAction,
} from '../src/engine/actions.ts';
import { defend, hitAdversary, hitCharacter } from '../src/engine/hits.ts';
import { resolveDeath } from '../src/engine/death.ts';
import { grantLevel } from '../src/engine/levels.ts';
import { chooseRest, finishRest, startRest } from '../src/engine/rest.ts';
import { event, findAdversary, findPc, next, push, sheet } from '../src/engine/game.ts';
import { RuleError } from '../src/engine/error.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function addActiveEffect(
  pc: ReturnType<typeof makePc>,
  partial: Partial<ActiveEffect> & Pick<ActiveEffect, 'id' | 'name'>,
): void {
  pc.effects.push({
    id: partial.id,
    name: partial.name,
    text: partial.text ?? '',
    from: partial.from ?? 'prueba',
    duration: partial.duration ?? 'scene',
    changes: partial.changes ?? [],
    armor: partial.armor,
    attack: partial.attack,
    when: partial.when ?? [],
    stacks: partial.stacks ?? 1,
    vars: partial.vars ?? {},
  });
}

describe('game, recursos y búsquedas', () => {
  test('findPc/findAdversary por id, nombre, acentos y prefijo único', () => {
    const kael = makePc('p1', 'Kael');
    const lyra = makePc('p2', 'Lýra');
    const g = makePartidaGame([kael, lyra]);
    expect(findPc(g, 'p1').name).toBe('Kael');
    expect(findPc(g, 'KAEL').id).toBe('p1');
    expect(findPc(g, 'lyra').id).toBe('p2');
    expect(findPc(g, 'Ka').id).toBe('p1');
    startCombat(g, [{ name: 'Bandido', count: 2 }]);
    expect(findAdversary(g, 'Bandido 1').name).toBe('Bandido 1');
    expect(findAdversary(g, 'bandido 2').name).toBe('Bandido 2');
    expect(findAdversary(g, 'Bandido').name).toBe('Bandido 1');
    expect(() => findPc(g, 'Nadie')).toThrow(/Válidos/);
    expect(sheet(g, 'p1').evasion).toBe(8);
  });

  test('findAdversary entiende guiones, almohadillas y ordinales sin confundir 1 con 10', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    startCombat(g, [{ name: 'Bandido', alias: 'Espina nueva', count: 10 }]);
    for (const query of [
      'Espina nueva 1',
      'Espina nueva-1',
      'espina nueva #1',
      'Espina nueva n.º 1',
      'Espina nueva nº 1',
    ]) {
      expect(findAdversary(g, query).name).toBe('Espina nueva 1');
    }
    expect(findAdversary(g, 'Espina nueva 10').name).toBe('Espina nueva 10');
    expect(findAdversary(g, 'Espina nueva 1').name).toBe('Espina nueva 1');
    const otros = makePartidaGame([makePc('p2', 'Nia-uno')]);
    expect(findPc(otros, 'Nia uno').id).toBe('p2');
    expect(findPc(otros, 'nia_uno').id).toBe('p2');
  });

  test('event, push y next manejan pendientes y cola', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    event(g, 'hp', ['Kael marca 1 PV']);
    expect(g.out[0]?.kind).toBe('event');
    const roll = (id: string, characterId: string): PendingRoll => ({
      type: 'roll',
      id,
      characterId,
      kind: 'action',
      trait: 'agility',
      difficulty: 10,
      why: 'Prueba',
      adv: [],
      dis: [],
      mods: [],
      weaponId: null,
      action: null,
      scale: 1,
      targets: [],
      suggested: [],
      helpers: [],
      stakes: null,
      threat: null,
      callId: null,
    });
    push(g, roll('r1', 'p1'));
    push(g, roll('r2', 'p1'));
    expect(g.c.turn.pending?.id).toBe('r1');
    expect(g.c.turn.queue).toHaveLength(1);
    g.c.turn.pending = null;
    expect(next(g)?.id).toBe('r2');
  });

  test('mark/clear de PV y Estrés, despertar y desborde de Estrés', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    expect(mark(g, kael.id, 'hp', 2, 'prueba')).toEqual(['Kael marca 2 PV']);
    expect(kael.marks.hp).toBe(2);
    expect(clear(g, kael.id, 'hp', 1, 'prueba')).toEqual(['Kael recupera 1 PV']);
    expect(mark(g, kael.id, 'stress', 6, 'prueba').some((line) => line.includes('Vulnerable'))).toBe(true);
    expect(kael.conditions.some((condition) => condition.id === 'vulnerable')).toBe(true);
    const overflow = mark(g, kael.id, 'stress', 2, 'prueba');
    expect(overflow.some((line) => line.includes('PV'))).toBe(true);
    expect(kael.marks.hp).toBe(2);
    clear(g, kael.id, 'stress', 1, 'prueba');
    expect(kael.conditions.some((condition) => condition.id === 'vulnerable')).toBe(false);

    mark(g, kael.id, 'hp', 10, 'prueba');
    expect(kael.status).toBe('down');
    expect(g.c.turn.pending?.type).toBe('death');
    clear(g, kael.id, 'hp', 1, 'prueba');
    expect(kael.status).toBe('alive');
    expect(g.c.turn.pending).toBeNull();
  });

  test('adversario marca PV restantes y cae al llegar a 0', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    expect(adv.hp).toBe(5);
    mark(g, adv.id, 'hp', 2, 'prueba');
    expect(adv.hp).toBe(3);
    const lines = mark(g, adv.id, 'hp', 3, 'prueba');
    expect(adv.hp).toBe(0);
    expect(adv.defeated).toBe(true);
    expect(adv.fate).toBe('dead');
    expect(lines.some((line) => line.includes('cae'))).toBe(true);
  });

  test('Esperanza y Miedo respetan topes y costos', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [], 11);
    expect(gainHope(g, kael.id, 10).some((line) => line.includes('gana 4'))).toBe(true);
    expect(kael.hope).toBe(6);
    expect(spendHope(g, kael.id, 2)).toEqual(['Kael gasta 2 de Esperanza']);
    expect(() => spendHope(g, kael.id, 10)).toThrow(RuleError);
    expect(kael.hope).toBe(4);
    expect(gainFear(g, 5)[0]).toContain('gana 1');
    expect(g.c.fear).toBe(12);
    expect(spendFear(g, 2)[0]).toContain('gasta 2');
    expect(g.c.fear).toBe(10);
    expect(() => spendFear(g, 99)).toThrow(RuleError);
    expect(g.c.fear).toBe(10);
  });
});

describe('golpes, umbrales y defensa', () => {
  test('hitAdversary aplica umbrales exactos, resistencia y reducción', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    hitAdversary(g, adv.id, { amount: 6, types: ['physical'] });
    expect(adv.hp).toBe(3);

    const g2 = makePartidaGame([makePc('p2', 'Lyra')]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    hitAdversary(g2, adv2.id, { amount: 12, types: ['physical'] });
    expect(adv2.hp).toBe(2);

    const g3 = makePartidaGame([makePc('p3', 'Talia')]);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    const def = g3.ix.adversary('bandit')!;
    def.resist.physical = 'resist';
    hitAdversary(g3, adv3.id, { amount: 9, types: ['physical'] });
    // 9 se resiste a 5 (< Mayor 6): marca 1 PV.
    expect(adv3.hp).toBe(4);
    def.resist.physical = 'none';
  });

  test('target.* y multiplicadores de daño de la hoja y del adversario', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    // Perforante de la espada: Mayor 6-2=4, Grave 12-2=10.
    hitAdversary(g, adv.id, { amount: 10, types: ['physical'] }, kael.id);
    expect(adv.hp).toBe(2);

    const kael2 = makePc('p2', 'Lyra');
    addActiveEffect(kael2, {
      id: 'deal-double',
      name: 'Doble',
      changes: [{ key: 'hpDealt.multiply', op: 'multiply', value: '2' }],
    });
    const g2 = makePartidaGame([kael2]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    hitAdversary(g2, adv2.id, { amount: 3, types: ['physical'] }, kael2.id);
    expect(adv2.hp).toBe(3);

    const g3 = makePartidaGame([makePc('p3', 'Talia')]);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    adv3.effects.push({
      id: 'take-double',
      name: 'Doble',
      text: '',
      from: 'prueba',
      duration: 'scene',
      changes: [{ key: 'hpTaken.multiply', op: 'multiply', value: '2' }],
      when: [],
      stacks: 1,
      vars: {},
    });
    hitAdversary(g3, adv3.id, { amount: 3, types: ['physical'] });
    expect(adv3.hp).toBe(3);
  });

  test('esbirros caen con cualquier daño y encadenan por cada N', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    startCombat(g, [{ name: 'Rata gigante', count: 4 }]);
    const rats = g.c.scene.adversaries;
    hitAdversary(g, rats[0]!.id, { amount: 4, types: ['physical'] });
    expect(rats.filter((rat) => rat.defeated)).toHaveLength(3);
  });

  test('hitCharacter sin opciones aplica y con opciones abre PendingDamage', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    const direct = hitCharacter(g, kael.id, { amount: 1, types: ['physical'] }, 'prueba', null, true);
    expect(kael.marks.hp).toBe(1);
    expect(direct.length).toBeGreaterThan(0);
    expect(g.c.turn.pending).toBeNull();

    const pending = hitCharacter(g, kael.id, { amount: 7, types: ['physical'] }, 'Bandido', 'call1');
    expect(kael.marks.hp).toBe(1);
    expect(g.c.turn.pending?.type).toBe('damage');
    const damage = g.c.turn.pending as Extract<NonNullable<typeof g.c.turn.pending>, { type: 'damage' }>;
    expect(damage.hp).toBe(2);
    expect(damage.options.some((option) => option.id === 'armor')).toBe(true);
    const defended = defend(g, kael.id, { armor: 1 });
    expect(defended.length).toBeGreaterThan(0);
    expect(kael.marks.armor).toBe(1);
    expect(kael.marks.hp).toBe(2);
    expect(g.c.turn.pending).toBeNull();
    expect(pending.length).toBeGreaterThan(0);
  });

  test('defensa con Estrés según stressReduce y costo completo', () => {
    const kael = makePc('p1', 'Kael');
    addActiveEffect(kael, {
      id: 'shrug',
      name: 'Aguantar',
      changes: [{ key: 'stressReduce.any', op: 'override', value: '1' }],
    });
    const g = makePartidaGame([kael]);
    hitCharacter(g, kael.id, { amount: 1, types: ['physical'] }, 'prueba', null, false);
    const pending = g.c.turn.pending;
    expect(pending?.type).toBe('damage');
    if (pending?.type === 'damage') {
      expect(pending.options.some((option) => option.id === 'stress')).toBe(true);
    }
    defend(g, kael.id, { stress: 1 });
    expect(kael.marks.stress).toBe(1);
    expect(kael.marks.hp).toBe(0);
  });
});

describe('tiradas, acciones y mesa', () => {
  test('askRoll y resolveRoll: Esperanza, Experiencia, cuenta regresiva y foco', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 3]);
    g.c.countdowns.push({
      id: 'cd1',
      name: 'Ritual',
      now: 5,
      start: 5,
      kind: 'progress',
      loop: false,
      effect: 'Se completa',
      secret: false,
    });
    askRoll(g, {
      characters: ['Kael'],
      trait: 'agility',
      difficulty: 10,
      why: 'Cruzar',
      mods: [{ label: 'Bono', value: 2 }],
    });
    const result = resolveRoll(g, kael.id, { experiences: ['Valiente'] });
    // 5+3 + agilidad 1 + bono 2 + Experiencia 2 = 13.
    expect(result.guide).toContain('éxito con Esperanza');
    expect(kael.hope).toBe(2); // 2 - 1 experiencia + 1 Esperanza.
    expect(g.c.turn.spotlight).toBe('players');
    expect(g.c.countdowns[0]!.now).toBe(3);
    expect(g.out.some((draft) => draft.kind === 'roll')).toBe(true);
  });

  test('fallo con Miedo pasa el foco y da Miedo al DJ', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [2, 6], 3);
    askRoll(g, { characters: ['Kael'], trait: 'strength', difficulty: 15, why: 'Forzar' });
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('fallo con Miedo');
    expect(g.c.turn.spotlight).toBe('gm');
    expect(g.c.turn.freeMoves).toBe(1);
    expect(g.c.fear).toBe(4);
  });

  test('ataque con ventaja por Vulnerable, daño y estado del objetivo', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 3, 4, 6]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    adv.conditions.push({ id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false });
    attack(g, kael.id, 'sword', [adv.id]);
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('éxito con Esperanza');
    // 5+3+4 + fuerza 2 = 14 contra 12; daño 6 + 2 = 8 -> gravedad 2.
    expect(adv.hp).toBe(3);
    expect(result.guide).toContain('Bandido');
  });

  test('crítico en ataque suma daño máximo, Esperanza y libera Estrés', () => {
    const kael = makePc('p1', 'Kael', { marks: { hp: 0, stress: 1, armor: 0 } });
    const g = makePartidaGame([kael], [6, 6, 4]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    attack(g, kael.id, 'sword', [adv.id]);
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('crítico');
    expect(kael.hope).toBe(3);
    expect(kael.marks.stress).toBe(0);
    // Daño 4 + 2 + bono crítico 8 = 14 -> Grave 10 por Perforante: gravedad 3.
    expect(adv.hp).toBe(2);
  });

  test('ayuda gasta Esperanza y añade un d6; reacción crítica anula el threat', () => {
    const kael = makePc('p1', 'Kael');
    const lyra = makePc('p2', 'Lyra');
    const g = makePartidaGame([kael, lyra], [3, 4, 5]);
    askRoll(g, { characters: ['Kael'], trait: 'agility', difficulty: 10, why: 'Escabullirse' });
    help(g, lyra.id);
    expect(lyra.hope).toBe(1);
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('éxito con Miedo');
    expect(kael.hope).toBe(2);

    const g2 = makePartidaGame([kael], [4, 4]);
    askRoll(g2, {
      characters: ['Kael'],
      trait: 'agility',
      difficulty: 20,
      why: 'Esquivar',
      kind: 'reaction',
      threat: {
        from: 'Bandido',
        damage: { amount: 5, types: ['physical'], direct: true, roll: { text: '1d6', dice: [], flat: 5, critBonus: 0, total: 5, types: ['physical'] } },
        onSave: 'none',
        conditions: [],
        marks: [{ res: 'hp', amount: 2 }],
      },
    });
    const reaction = resolveRoll(g2, kael.id, {});
    expect(reaction.guide).toContain('crítico');
    expect(kael.marks.hp).toBe(0);
    expect(g2.c.turn.spotlight).toBe('players');
  });

  test('threat se aplica al fallar una reacción', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 2]);
    askRoll(g, {
      characters: ['Kael'],
      trait: 'agility',
      difficulty: 15,
      why: 'Esquivar',
      kind: 'reaction',
      threat: {
        from: 'Bandido',
        damage: { amount: 5, types: ['physical'], direct: true, roll: { text: '1d6', dice: [], flat: 5, critBonus: 0, total: 5, types: ['physical'] } },
        onSave: 'none',
        conditions: [{ id: 'restrained', name: 'Apresado', until: '1 escena', from: 'Bandido', scene: true }],
        marks: [{ res: 'stress', amount: 1 }],
      },
    });
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('fallo');
    expect(kael.marks.hp).toBe(1);
    expect(kael.marks.stress).toBe(1);
    expect(kael.conditions.some((condition) => condition.id === 'restrained')).toBe(true);
    expect(g.c.turn.spotlight).toBe('players');
  });

  test('unroll solo cancela tiradas pedidas por el jugador', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    attack(g, kael.id, 'sword', [g.c.scene.adversaries[0]!.id]);
    expect(unroll(g).lines.length).toBeGreaterThan(0);
    expect(g.c.turn.pending).toBeNull();
    askRoll(g, { characters: ['Kael'], trait: 'agility', difficulty: 10, why: 'DJ', callId: 'c1' });
    expect(() => unroll(g)).toThrow(RuleError);
  });

  test('useAction pide tirada, aplica daño y estados en acierto', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'slash', loadout: true },
        { id: 'heal', loadout: true },
      ],
      hope: 3,
    });
    const g = makePartidaGame([kael], [8, 4, 5]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const used = useAction(g, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [adv.id], scale: 1 });
    expect(used.guide).toContain('Tajo feroz');
    expect(g.c.turn.pending?.type).toBe('roll');
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('éxito con Esperanza');
    expect(adv.hp).toBe(3);
    expect(adv.conditions.some((condition) => condition.id === 'vulnerable')).toBe(true);
  });

  test('carta que mata y además marca Estrés no escribe ni aplica nada tras caer', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [{ id: 'slash', loadout: true }],
    });
    const g = makePartidaGame([kael], [8, 4, 5]);
    const card = g.ix.card('slash')!;
    const action = card.feature.actions[0]!;
    action.damage = { formula: '(@prof)d8 + 20', types: ['physical'] };
    action.resources = [{ res: 'stress', mode: 'mark', formula: '1' }];
    startCombat(g, [{ name: 'Rata gigante' }]);
    const adv = findAdversary(g, 'Rata gigante');
    const stressBefore = adv.stress;
    useAction(g, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [adv.id], scale: 1 });
    const result = resolveRoll(g, kael.id, {});
    expect(adv.defeated).toBe(true);
    const caeIndex = result.lines.findIndex((line) => line.includes('Rata gigante cae'));
    expect(caeIndex).toBeGreaterThanOrEqual(0);
    expect(result.lines.slice(caeIndex + 1)).toEqual([]);
    expect(adv.stress).toBe(stressBefore);
    expect(adv.conditions).toHaveLength(0);
  });

  test('useAction cura, cobra Esperanza y gasta objeto con quantity', () => {
    const kael = makePc('p1', 'Kael', {
      marks: { hp: 4, stress: 0, armor: 0 },
      hope: 3,
      items: [{ id: 'it1', defId: 'potion', name: 'Poción', qty: 2, note: '' }],
    });
    const g = makePartidaGame([kael], [3, 4]);
    useAction(g, kael.id, { sourceId: 'heal', actionId: 'heal-act' }, { targets: [kael.id], scale: 1 });
    expect(kael.hope).toBe(2);
    expect(kael.marks.hp).toBe(1);
    useAction(g, kael.id, { sourceId: 'it1', actionId: 'drink' }, { targets: [kael.id], scale: 1 });
    expect(kael.items[0]?.qty).toBe(1);
    expect(kael.marks.hp).toBe(0);
  });

  test('toggle, swapCard, equip y forma bestial', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'slash', loadout: true },
        { id: 'heal', loadout: true },
        { id: 'fire', loadout: false },
        { id: 'toggle-card', loadout: true },
      ],
    });
    const g = makePartidaGame([kael], [2, 3]);
    expect(sheet(g, kael.id).evasion).toBe(8);
    toggle(g, kael.id, 'toggle-eff');
    expect(sheet(g, kael.id).evasion).toBe(10);
    toggle(g, kael.id, 'toggle-eff');
    expect(sheet(g, kael.id).evasion).toBe(8);

    swapCard(g, kael.id, 'fire', 'heal');
    expect(kael.cards.find((card) => card.id === 'fire')?.loadout).toBe(true);
    expect(kael.cards.find((card) => card.id === 'heal')?.loadout).toBe(false);
    g.c.scene.kind = 'combat';
    const marksBefore = kael.marks.stress;
    swapCard(g, kael.id, 'heal', 'fire');
    expect(kael.marks.stress).toBe(marksBefore + 1);

    moveGear(g, kael.id, 'weapon:sword', 'off');
    expect(kael.equip.primary).toBeNull();
    expect(kael.marks.stress).toBe(marksBefore + 1);
    expect(() => moveGear(g, kael.id, 'armor:leather', 'off')).toThrow(RuleError);

    useAction(g, kael.id, { sourceId: 'cls-beast', actionId: 'beast-act' }, { targets: ['wolf'], scale: 1 });
    expect(kael.beastformId).toBe('wolf');
    expect(kael.marks.stress).toBe(marksBefore + 2);
    const stressInForm = kael.marks.stress;
    useAction(g, kael.id, { sourceId: 'cls-beast', actionId: 'beast-act' }, { targets: ['salir'], scale: 1 });
    expect(kael.beastformId).toBeNull();
    expect(kael.marks.stress).toBe(stressInForm);
  });

  test('inventario, oro, notas, escena y cuenta regresiva', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    give(g, kael.id, { itemId: 'potion', qty: 2 });
    expect(kael.items.find((item) => item.defId === 'potion')?.qty).toBe(2);
    give(g, kael.id, 12);
    expect(kael.gold).toEqual({ handfuls: 2, bags: 1, chests: 0 });
    give(g, kael.id, -3);
    expect(kael.gold).toEqual({ handfuls: 9, bags: 0, chests: 0 });

    note(g, { kind: 'pnj', titulo: 'Tabernero', texto: 'Amable', estado: 'neutral', saben: 'Todos' });
    note(g, { kind: 'pnj', titulo: 'Tabernero', texto: 'Amable', estado: 'hostil', saben: 'Todos' });
    expect(g.c.journal).toHaveLength(1);
    expect(g.c.journal[0]!.state).toBe('hostil');

    kael.conditions.push({ id: 'hidden', name: 'Oculto', until: '', from: '', scene: true });
    kael.effects.push({
      id: 'scene-eff',
      name: 'Escena',
      text: '',
      from: '',
      duration: 'scene',
      changes: [],
      when: [],
      stacks: 1,
      vars: {},
    });
    newScene(g, { title: 'Noche', place: 'Plaza', text: 'Todo cambia', kind: 'social', entorno: 'Bosque' });
    expect(g.c.scene.title).toBe('Noche');
    expect(g.c.scene.kind).toBe('social');
    expect(g.c.scene.environmentId).toBe('forest');
    expect(kael.conditions).toHaveLength(0);
    expect(kael.effects).toHaveLength(0);
    expect(g.out.some((draft) => draft.kind === 'scene')).toBe(true);

    countdown(g, { hacer: 'crear', nombre: 'Tormenta', pasos: 3, tipo: 'progreso', al_llegar: 'Cae el rayo' });
    expect(g.c.countdowns).toHaveLength(1);
    countdown(g, { hacer: 'avanzar', nombre: 'Tormenta', pasos: 2 });
    expect(g.c.countdowns[0]!.now).toBe(1);
    countdown(g, { hacer: 'quitar', nombre: 'Tormenta' });
    expect(g.c.countdowns).toHaveLength(0);
  });
});

describe('movimientos del DJ, descansos y muerte', () => {
  test('startCombat crea enemigos numerados, entorno y devuelve presupuesto', () => {
    const g = makePartidaGame([makePc('p1', 'Kael'), makePc('p2', 'Lyra')]);
    const result = startCombat(
      g,
      [
        { name: 'Bandido', count: 2 },
        { name: 'Rata gigante', count: 3 },
        { name: 'Ogro', alias: 'Bruto' },
      ],
      'Bosque',
    );
    expect(result.budget).toBe(8);
    expect(g.c.scene.adversaries).toHaveLength(6);
    expect(g.c.scene.adversaries.map((entry) => entry.name)).toContain('Bandido 1');
    expect(g.c.scene.adversaries.map((entry) => entry.name)).toContain('Bruto');
    expect(g.c.scene.environmentId).toBe('forest');
    expect(g.c.scene.kind).toBe('combat');
  });

  test('activate: foco gratis o Miedo, ataque con daño y PendingDamage', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [10, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    g.c.turn.freeMoves = 1;
    activate(g, adv.id, { mode: 'attack', targets: [kael.id] }, 'call1');
    expect(g.c.turn.freeMoves).toBe(0);
    expect(g.c.fear).toBe(3);
    expect(g.c.turn.activated).toContain(adv.id);
    expect(g.c.turn.pending?.type).toBe('damage');
    expect(g.out.some((draft) => draft.kind === 'roll')).toBe(true);

    const g2 = makePartidaGame([makePc('p1', 'Kael')], [5], 1);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    activate(g2, adv2.id, { mode: 'attack', targets: ['p1'] });
    expect(g2.c.fear).toBe(0);
    expect(() => activate(g2, adv2.id, { mode: 'attack', targets: ['p1'] })).toThrow(RuleError);
  });

  test('activate: Relentless permite repetir y la falta de foco no muta', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 1, 1, 1, 1, 1], 2);
    startCombat(g, [{ name: 'Ogro' }, { name: 'Horda' }]);
    const [ogre, horde] = g.c.scene.adversaries;
    activate(g, ogre!.id, { mode: 'attack', targets: [kael.id] });
    activate(g, ogre!.id, { mode: 'attack', targets: [kael.id] });
    expect(g.c.turn.activated.filter((id) => id === ogre!.id)).toHaveLength(2);
    expect(() => activate(g, ogre!.id, { mode: 'attack', targets: [kael.id] })).toThrow(RuleError);

    const g2 = makePartidaGame([kael], [1], 0);
    startCombat(g2, [{ name: 'Horda' }]);
    const horde2 = g2.c.scene.adversaries[0]!;
    expect(() => activate(g2, horde2.id, { mode: 'attack', targets: [kael.id] })).toThrow(RuleError);
    expect(g2.c.turn.activated).toHaveLength(0);
    expect(horde!.name).toBe('Horda');
  });

  test('horda con mitad de PV marcados usa daño alternativo y crítico 20 natural', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [20, 3, 4], 2);
    startCombat(g, [{ name: 'Horda' }]);
    const horde = g.c.scene.adversaries[0]!;
    horde.hp = 4;
    activate(g, horde.id, { mode: 'attack', targets: [kael.id] });
    const draft = g.out.find((entry) => entry.kind === 'roll');
    expect(draft?.data?.type).toBe('gm');
    if (draft?.data?.type === 'gm') {
      expect(draft.data.crit).toBe(true);
      expect(draft.data.damage?.total).toBe(21);
    }
  });

  test('activate feature con save crea PendingRoll con threat; al fallar se aplica', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [4, 1, 2], 4);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const result = activate(
      g,
      adv.id,
      { mode: 'feature', feature: 'Golpe bajo', targets: [kael.id] },
      'call9',
    );
    expect(result.guide).toContain('Golpe bajo');
    expect(g.c.turn.pending?.type).toBe('roll');
    const pending = g.c.turn.pending as PendingRoll;
    expect(pending.kind).toBe('reaction');
    expect(pending.callId).toBe('call9');
    expect(pending.threat?.damage?.amount).toBe(4);
    expect(g.c.fear).toBe(2);

    const resolved = resolveRoll(g, kael.id, {});
    expect(resolved.guide).toContain('fallo');
    expect(kael.marks.stress).toBe(1);
    expect(g.c.turn.pending?.type).toBe('damage');
  });

  test('activate con dos objetivos reparte las líneas de cada tirada', () => {
    const kael = makePc('p1', 'Kael');
    const nia = makePc('p2', 'Nia');
    const g = makePartidaGame([kael, nia], [10, 2, 10, 5], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const result = activate(
      g,
      adv.id,
      { mode: 'attack', targets: [kael.id, nia.id], experience: 'Emboscar' },
      'callDos',
    );
    const rolls: GmRollData[] = [];
    for (const draft of g.out) {
      if (draft.kind === 'roll' && draft.data?.type === 'gm') rolls.push(draft.data);
    }
    expect(rolls).toHaveLength(2);
    expect(rolls[0]!.lines.some((line) => line.includes('Bandido usa Cuchillo'))).toBe(false);
    expect(rolls[0]!.lines.some((line) => line.includes('El DJ gasta 2 de Miedo'))).toBe(true);
    expect(rolls[0]!.lines.some((line) => line.includes('Experiencia Emboscar'))).toBe(true);
    expect(rolls[0]!.lines.some((line) => line.includes('a Kael'))).toBe(true);
    expect(rolls[0]!.lines.some((line) => line.includes('a Nia'))).toBe(false);
    expect(rolls[1]!.lines.some((line) => line.includes('Bandido usa Cuchillo'))).toBe(false);
    expect(rolls[1]!.lines.some((line) => line.includes('Miedo'))).toBe(false);
    expect(rolls[1]!.lines.some((line) => line.includes('Emboscar'))).toBe(false);
    expect(rolls[1]!.lines.some((line) => line.includes('a Nia'))).toBe(true);
    expect(rolls[1]!.lines.some((line) => line.includes('a Kael'))).toBe(false);
    expect(result.lines.some((line) => line.includes('a Kael'))).toBe(true);
    expect(result.lines.some((line) => line.includes('a Nia'))).toBe(true);

    const kael2 = makePc('p3', 'Kael');
    const nia2 = makePc('p4', 'Nia');
    const g2 = makePartidaGame([kael2, nia2], [10, 2, 10, 5], 3);
    startCombat(g2, [{ name: 'Bandido' }]);
    g2.ix.adversary('bandit')!.features.push({
      id: 'doble-golpe',
      name: 'Doble golpe',
      nameEn: 'Double Strike',
      text: 'Golpea a dos personas.',
      form: 'action',
      actions: [
        {
          id: 'doble-golpe-act',
          name: 'Doble golpe',
          nameEn: 'Double Strike',
          kind: 'attack',
          form: 'action',
          costs: [],
          roll: { type: 'attack', trait: 'strength' },
          damage: { formula: '1d6 + 1', types: ['physical'] },
          target: 'hostile',
          targetCount: 2,
        },
      ],
      effects: [],
    });
    const adv2 = findAdversary(g2, 'Bandido');
    const featureResult = activate(g2, adv2.id, {
      mode: 'feature',
      feature: 'Doble golpe',
      targets: [kael2.id, nia2.id],
    });
    const featureRolls: GmRollData[] = [];
    for (const draft of g2.out) {
      if (draft.kind === 'roll' && draft.data?.type === 'gm') featureRolls.push(draft.data);
    }
    expect(featureRolls).toHaveLength(2);
    expect(featureRolls[0]!.lines.some((line) => line.includes('Bandido usa Doble golpe'))).toBe(false);
    expect(featureRolls[0]!.lines.some((line) => line.includes('a Kael'))).toBe(true);
    expect(featureRolls[0]!.lines.some((line) => line.includes('a Nia'))).toBe(false);
    expect(featureRolls[1]!.lines.some((line) => line.includes('Bandido usa Doble golpe'))).toBe(false);
    expect(featureRolls[1]!.lines.some((line) => line.includes('a Nia'))).toBe(true);
    expect(featureRolls[1]!.lines.some((line) => line.includes('a Kael'))).toBe(false);
    expect(featureResult.lines.some((line) => line.includes('a Kael'))).toBe(true);
    expect(featureResult.lines.some((line) => line.includes('a Nia'))).toBe(true);
  });

  test('groupAttack suma el daño de varios esbirros en un solo golpe', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [12, 2, 3, 4]);
    startCombat(g, [{ name: 'Rata gigante', count: 3 }]);
    const rats = g.c.scene.adversaries.map((entry) => entry.id);
    groupAttack(g, rats, kael.id, 'callG');
    const pending = g.c.turn.pending;
    expect(pending?.type).toBe('damage');
    if (pending?.type === 'damage') {
      expect(pending.amount).toBe(9);
      expect(pending.hp).toBe(2);
      expect(pending.callId).toBe('callG');
    }
    const draft = g.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'gm') {
      expect(draft.data.damage?.total).toBe(9);
      expect(draft.data.targets[0]?.hit).toBe(true);
    }
  });

  test('setCondition con género femenino sin cambiar el nombre guardado', () => {
    const lyra = makePc('p1', 'Lyra', { pronouns: 'ella' });
    const g = makePartidaGame([lyra]);
    const puesta = setCondition(g, lyra.id, 'Apresado', true);
    expect(puesta.lines).toEqual(['Lyra queda Apresada']);
    expect(lyra.conditions.find((condition) => condition.id === 'restrained')?.name).toBe('Apresado');
    const quitada = setCondition(g, lyra.id, 'Apresado', false);
    expect(quitada.lines).toEqual(['Lyra deja de estar Apresada']);
    const oculta = setCondition(g, lyra.id, 'Oculto', true);
    expect(oculta.lines).toEqual(['Lyra queda Oculta']);
    expect(lyra.conditions.find((condition) => condition.id === 'hidden')?.name).toBe('Oculto');
    const mostrada = setCondition(g, lyra.id, 'Oculto', false);
    expect(mostrada.lines).toEqual(['Lyra deja de estar Oculta']);

    const kael = makePc('p2', 'Kael', { pronouns: 'él' });
    const g2 = makePartidaGame([kael]);
    expect(setCondition(g2, kael.id, 'Apresado', true).lines).toEqual(['Kael queda Apresado']);
  });

  test('setCondition anuncia estados inventados y mantiene los conocidos', () => {
    const nima = makePc('p1', 'Nima');
    const g = makePartidaGame([nima]);
    expect(setCondition(g, nima.id, 'Zarza', true).lines).toEqual(['Nima tiene un estado nuevo: Zarza']);
    expect(nima.conditions.some((condition) => condition.id === 'zarza')).toBe(true);
    expect(setCondition(g, nima.id, 'Zarza', false).lines).toEqual(['Nima ya no tiene el estado Zarza']);
    expect(nima.conditions.some((condition) => condition.id === 'zarza')).toBe(false);
    expect(setCondition(g, nima.id, 'Vulnerable', true).lines).toEqual(['Nima queda Vulnerable']);
    expect(setCondition(g, nima.id, 'Vulnerable', false).lines).toEqual(['Nima deja de estar Vulnerable']);
  });

  test('move, endCombat, setCondition, harm y adjust', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [4, 5]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    move(g, adv.id, 'close', ['Kael']);
    expect(adv.range).toBe('close');
    expect(adv.engaged).toEqual([]);
    move(g, adv.id, 'melee', ['Kael']);
    expect(adv.engaged).toEqual([kael.id]);

    setCondition(g, kael.id, 'vulnerable', true, '1 escena');
    expect(kael.conditions.some((condition) => condition.id === 'vulnerable')).toBe(true);
    setCondition(g, kael.id, 'vulnerable', true);
    expect(kael.conditions.filter((condition) => condition.id === 'vulnerable')).toHaveLength(1);
    setCondition(g, kael.id, 'vulnerable', false);
    expect(kael.conditions.some((condition) => condition.id === 'vulnerable')).toBe(false);

    const beforeAdv = adv.hp;
    harm(g, adv.id, '1d6 + 1', 'physical', false, 'DJ');
    expect(adv.hp).toBeLessThan(beforeAdv);
    adjust(g, kael.id, 'hp', -1, 'DJ');
    expect(kael.marks.hp).toBe(1);
    adjust(g, kael.id, 'hp', 1, 'DJ');
    expect(kael.marks.hp).toBe(0);
    adjust(g, kael.id, 'hope', 10, 'DJ');
    expect(kael.hope).toBe(6);

    endCombat(g, 'huyen');
    expect(adv.defeated).toBe(true);
    expect(adv.fate).toBe('fled');
  });

  test('descanso corto cura, prepara, renueva usos y suma Miedo', () => {
    const kael = makePc('p1', 'Kael', {
      marks: { hp: 4, stress: 3, armor: 2 },
      used: { 'second-act': 1 },
      hope: 2,
    });
    kael.effects.push({
      id: 'short-eff',
      name: 'Short',
      text: '',
      from: '',
      duration: 'shortRest',
      changes: [],
      when: [],
      stacks: 1,
      vars: {},
    });
    const g = makePartidaGame([kael], [4, 2], 3);
    startRest(g, 'short');
    expect(g.c.turn.pending?.type).toBe('rest');
    const moves: RestMove[] = [
      { move: 'wounds', targetId: kael.id },
      { move: 'prepare' },
    ];
    const result = chooseRest(g, kael.id, moves);
    expect(result.lines.length).toBeGreaterThan(0);
    expect(kael.marks.hp).toBe(0);
    expect(kael.hope).toBe(3);
    expect(kael.used['second-act']).toBeUndefined();
    expect(kael.effects).toHaveLength(0);
    expect(g.c.fear).toBe(5);
    expect(g.c.shortRests).toBe(1);
    expect(() => finishRest(g)).toThrow(RuleError);
  });

  test('descanso largo cura todo, despierta y reinicia contador corto', () => {
    const kael = makePc('p1', 'Kael', {
      marks: { hp: 6, stress: 5, armor: 2 },
      status: 'down',
      conditions: [{ id: 'unconscious', name: 'Inconsciente', until: '', from: '', scene: false }],
    });
    const lyra = makePc('p2', 'Lyra');
    const g = makePartidaGame([kael, lyra], [2], 1);
    g.c.shortRests = 2;
    startRest(g, 'long');
    chooseRest(g, kael.id, [
      { move: 'wounds', targetId: kael.id },
      { move: 'stress', targetId: kael.id },
    ]);
    chooseRest(g, lyra.id, [{ move: 'prepare' }, { move: 'prepare' }]);
    expect(kael.marks.hp).toBe(0);
    expect(kael.marks.stress).toBe(0);
    expect(kael.status).toBe('alive');
    expect(g.c.shortRests).toBe(0);
    expect(g.c.fear).toBe(1 + 2 + 2);
  });

  test('1. apodos: limpia espacios, número y artículo, capitaliza y usa el nombre si queda vacío', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    const first = startCombat(g, [
      { name: 'Bandido', alias: 'La bestia' },
      { name: 'Ogro', alias: '4   mascaritas', count: 2 },
      { name: 'Rata gigante', alias: 'los' },
    ]);
    expect(g.c.scene.adversaries.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Bestia', 'Mascaritas 1', 'Mascaritas 2', 'Rata gigante']),
    );
    expect(first.lines[0]).toBe('Aparecen: Bestia, Mascaritas ×2 y Rata gigante');

    const numbered = makePartidaGame([makePc('p2', 'Lyra')]);
    startCombat(numbered, [{ name: 'Bandido', alias: 'los mascaritas' }]);
    const again = startCombat(numbered, [{ name: 'Bandido', alias: 'Mascaritas' }]);
    expect(numbered.c.scene.adversaries.map((entry) => entry.name)).toEqual(['Mascaritas', 'Mascaritas 2']);
    expect(again.lines).toEqual(['Aparece: Mascaritas']);
  });

  test('2. aviso visible: Aparece en singular y Aparecen con la cantidad detrás', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    const one = startCombat(g, [{ name: 'Bandido' }]);
    expect(one.lines).toEqual(['Aparece: Bandido']);

    const g2 = makePartidaGame([makePc('p2', 'Lyra')]);
    const many = startCombat(g2, [
      { name: 'Bandido', alias: 'los dedos de la Dama' },
      { name: 'Rata gigante', alias: 'Mascarita', count: 4 },
    ]);
    expect(many.lines).toEqual(['Aparecen: Dedos de la Dama y Mascarita ×4']);
  });

  test('3. move: adversario y personaje comparten «ahora está» con su distancia', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    g.c.scene.board = null;
    const adv = findAdversary(g, 'Bandido');
    const advMove = move(g, adv.id, 'far');
    expect(advMove.lines).toEqual(['Bandido ahora está lejos']);
    expect(adv.range).toBe('far');

    const pcMove = move(g, kael.id, 'close');
    expect(pcMove.lines).toEqual(['Kael ahora está cerca']);
  });

  test('5. entornos y adversarios aceptan el (tipo) copiado y priorizan el nombre exacto con paréntesis', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    const scene = newScene(g, { title: 'Noche', entorno: 'Bosque (exploración)' });
    expect(g.c.scene.environmentId).toBe('forest');
    expect(scene.guide).toContain('Entorno: Bosque');
    startCombat(g, [{ name: 'Bandido (estándar)' }]);
    expect(g.c.scene.adversaries[0]!.defId).toBe('bandit');

    const g2 = makePartidaGame([makePc('p2', 'Lyra')]);
    const forest = g2.ix.pack.environments.find((entry) => entry.id === 'forest')!;
    forest.name = 'Bosque (noche)';
    g2.ix.pack.environments.push({ ...forest, id: 'forest-2', name: 'Bosque' });
    newScene(g2, { title: 'Noche', entorno: 'Bosque (noche)' });
    expect(g2.c.scene.environmentId).toBe('forest');

    const g3 = makePartidaGame([makePc('p3', 'Talia')]);
    const bandit = g3.ix.pack.adversaries.find((entry) => entry.id === 'bandit')!;
    const plainName = bandit.name;
    bandit.name = 'Bandido (jefe)';
    g3.ix.pack.adversaries.push({ ...bandit, id: 'bandit-2', name: plainName });
    startCombat(g3, [{ name: 'Bandido (jefe)' }]);
    expect(g3.c.scene.adversaries[0]!.defId).toBe('bandit');
  });

  test('6. newScene con entorno desconocido abre la escena sin entorno y avisa solo en la guía', () => {
    const g = makePartidaGame([makePc('p1', 'Kael')]);
    g.c.scene.environmentId = 'forest';
    const result = newScene(g, {
      title: 'Noche',
      place: 'Plaza',
      text: 'Todo cambia',
      kind: 'social',
      entorno: 'Bosque perdido',
    });
    expect(g.c.scene.environmentId).toBeNull();
    expect(g.c.scene.title).toBe('Noche');
    expect(result.lines).toEqual(['Escena: Noche (Plaza)']);
    expect(result.guide).toContain('No se encontró el entorno "Bosque perdido"; la escena empieza sin entorno.');
    const sceneEvent = g.out.find((draft) => draft.kind === 'scene');
    expect(JSON.stringify(sceneEvent)).not.toContain('No se encontró');
  });

  test('movimientos de muerte: gloria, evitar, arriesgar y niveles', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1]);
    mark(g, kael.id, 'hp', 10, 'prueba');
    const blaze = resolveDeath(g, kael.id, 'blaze');
    expect(blaze.guide).toContain('Gloria');
    expect(kael.status).toBe('dead');

    const avoidPc = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([avoidPc], [1]);
    mark(g2, avoidPc.id, 'hp', 10, 'prueba');
    resolveDeath(g2, avoidPc.id, 'avoid');
    expect(avoidPc.scars).toBe(1);
    expect(avoidPc.status).toBe('down');

    const riskPc = makePc('p3', 'Talia', { marks: { hp: 6, stress: 2, armor: 0 } });
    const g3 = makePartidaGame([riskPc], [8, 2]);
    mark(g3, riskPc.id, 'hp', 0, 'prueba');
    riskPc.status = 'down';
    const risk = resolveDeath(g3, riskPc.id, 'risk');
    expect(risk.guide).toContain('Arriesgarlo');
    expect(riskPc.status).toBe('alive');
    expect(riskPc.marks.hp).toBe(0);
    expect(riskPc.marks.stress).toBe(0);

    const deadPc = makePc('p4', 'Bram', { marks: { hp: 6, stress: 0, armor: 0 } });
    const g4 = makePartidaGame([deadPc], [2, 7]);
    deadPc.status = 'down';
    resolveDeath(g4, deadPc.id, 'risk');
    expect(deadPc.status).toBe('dead');

    grantLevel(g4);
    expect(deadPc.levelsPending).toBe(0);
  });
});
