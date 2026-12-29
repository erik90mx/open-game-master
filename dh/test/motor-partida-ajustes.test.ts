import { describe, expect, test } from 'vitest';
import type {
  ActiveEffect,
  AdversaryDef,
  EffectDef,
  Feature,
  PendingRoll,
  Threat,
} from '../src/shared/types.ts';
import { adversaryDifficulty, findAdversary, push, sheet } from '../src/engine/game.ts';
import {
  activate,
  countdown,
  endCombat,
  give,
  groupAttack,
  newScene,
  note,
  startCombat,
} from '../src/engine/gm-moves.ts';
import { askRoll, attack, resolveRoll } from '../src/engine/roll-flow.ts';
import { toggle, moveGear, useAction } from '../src/engine/actions.ts';
import { clear, mark } from '../src/engine/resources.ts';
import { defend, hitAdversary, hitCharacter } from '../src/engine/hits.ts';
import { chooseRest, finishRest, startRest, startSession } from '../src/engine/rest.ts';
import { resolveDeath } from '../src/engine/death.ts';
import { grantLevel } from '../src/engine/levels.ts';
import { viewOf } from '../src/engine/view.ts';
import { RuleError } from '../src/engine/error.ts';
import { makePartidaGame, makePc } from './motor-partida-fixture.ts';

function mkEffect(partial: Partial<EffectDef> & Pick<EffectDef, 'id' | 'name'>): EffectDef {
  return {
    ...partial,
    id: partial.id,
    name: partial.name,
    nameEn: partial.nameEn ?? partial.name,
    always: partial.always ?? true,
    toggle: partial.toggle ?? false,
    statuses: partial.statuses ?? [],
    changes: partial.changes ?? [],
    when: partial.when ?? [],
  };
}

function mkFeature(partial: Partial<Feature> & Pick<Feature, 'id' | 'name'>): Feature {
  return {
    ...partial,
    id: partial.id,
    name: partial.name,
    nameEn: partial.nameEn ?? partial.name,
    text: partial.text ?? '',
    form: partial.form ?? 'passive',
    actions: partial.actions ?? [],
    effects: partial.effects ?? [],
  };
}

function banditDef(g: ReturnType<typeof makePartidaGame>): AdversaryDef {
  return g.ix.pack.adversaries.find((entry) => entry.id === 'bandit')!;
}

function activeEffect(partial: Partial<ActiveEffect> & Pick<ActiveEffect, 'id' | 'name'>): ActiveEffect {
  return {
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
  };
}

describe('roll-flow y guía', () => {
  test('1. tipos de daño: arma, luego acción, si no físico', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'fire', loadout: true },
        { id: 'slash', loadout: true },
      ],
      hope: 3,
    });
    const g = makePartidaGame([kael], [8, 4, 5]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [adv.id], scale: 1 });
    resolveRoll(g, kael.id, {});
    const draft = g.out.find((entry) => entry.kind === 'roll');
    expect(draft?.data?.type).toBe('duality');
    if (draft?.data?.type === 'duality') {
      expect(draft.data.damage?.types).toEqual(['magical']);
    }
  });

  test('2. varios blancos: cadena de esbirros no rompe la tirada', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [10, 2, 4]);
    startCombat(g, [{ name: 'Rata gigante', count: 3 }]);
    g.c.scene.board = null;
    const rats = g.c.scene.adversaries;
    attack(g, kael.id, 'sword', [rats[0]!.id, rats[1]!.id]);
    expect(() => resolveRoll(g, kael.id, {})).not.toThrow();
    expect(rats.every((rat) => rat.defeated)).toBe(true);

    const kael2 = makePc('p2', 'Lyra', { cards: [{ id: 'slash', loadout: true }] });
    const g2 = makePartidaGame([kael2], [10, 2, 4]);
    startCombat(g2, [{ name: 'Rata gigante', count: 3 }]);
    g2.c.scene.board = null;
    const rats2 = g2.c.scene.adversaries;
    useAction(g2, kael2.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [rats2[0]!.id, rats2[1]!.id], scale: 1 });
    expect(() => resolveRoll(g2, kael2.id, {})).not.toThrow();
    expect(rats2.every((rat) => rat.defeated)).toBe(true);
  });

  test('3. Dificultad de adversario con efectos, known al atacarlo y sin Oculto por nombre', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    adv.effects.push(
      activeEffect({
        id: 'diff-up',
        name: 'Duro',
        changes: [{ key: 'difficulty', op: 'add', value: '2' }],
      }),
    );
    banditDef(g).features.push(
      mkFeature({
        id: 'fake-hidden',
        name: 'Hidden Stalker',
        nameEn: 'Hidden Stalker',
        text: 'Un rasgo con nombre de oculto, sin condición.',
      }),
    );
    expect(adversaryDifficulty(g, adv)).toBe(14);
    expect(viewOf(g.c, g.pcs, g.ix).scene.adversaries[0]!.difficulty).toBeNull();
    attack(g, kael.id, 'sword', [adv.id]);
    resolveRoll(g, kael.id, {});
    expect(adv.known).toBe(true);
    const draft = g.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'duality') {
      expect(draft.data.extra).toBeNull();
      expect(draft.data.difficulty).toBe(14);
    }
    expect(viewOf(g.c, g.pcs, g.ix).scene.adversaries[0]!.difficulty).toBe(14);
  });

  test('4. reacción: sin ventaja por estados del blanco y targets vacío', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [3, 4], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    adv.conditions.push({ id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false });
    askRoll(g, {
      characters: [kael.id],
      trait: 'agility',
      difficulty: 5,
      why: 'Reaccionar',
      kind: 'reaction',
      targets: [adv.id],
    });
    const result = resolveRoll(g, kael.id, {});
    expect(result.guide).toContain('éxito');
    const draft = g.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'duality') {
      expect(draft.data.targets).toEqual([]);
      expect(draft.data.extra).toBeNull();
    }
  });

  test('5. sin Dificultad usa entorno o 11/14/17/20 por rango, nunca fallo por falta', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 3], 3);
    const forest = g.ix.pack.environments.find((entry) => entry.id === 'forest')!;
    forest.difficulty = 14;
    g.c.scene.environmentId = 'forest';
    askRoll(g, { characters: [kael.id], trait: 'agility', why: 'Trepar' });
    resolveRoll(g, kael.id, {});
    let draft = g.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'duality') {
      expect(draft.data.difficulty).toBe(14);
      expect(draft.data.outcome).toBe('failHope');
    }

    const high = makePc('p2', 'Lyra', { level: 5 });
    const g2 = makePartidaGame([high], [8, 4], 3);
    askRoll(g2, { characters: [high.id], trait: 'strength', why: 'Forzar' });
    resolveRoll(g2, high.id, {});
    draft = g2.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'duality') {
      expect(draft.data.difficulty).toBe(17);
      expect(draft.data.outcome).toBe('failHope');
    }
  });

  test('6. guía: movimiento fuerte/menor, stakes y texto por resolver a mano', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [1, 2], 3);
    askRoll(g, {
      characters: [kael.id],
      trait: 'strength',
      difficulty: 20,
      why: 'Mover la roca',
      stakes: { success: 'Abrir el pasadizo', failure: 'Despertar al guardián' },
    });
    const fail = resolveRoll(g, kael.id, {});
    expect(fail.guide).toContain('movimiento fuerte');
    expect(fail.guide).toContain('Si lo lograba: Abrir el pasadizo');
    expect(fail.guide).toContain('Si fallaba: Despertar al guardián');

    const g2 = makePartidaGame([kael], [3, 5], 3);
    askRoll(g2, { characters: [kael.id], trait: 'agility', difficulty: 5, why: 'Correr' });
    const minor = resolveRoll(g2, kael.id, {});
    expect(minor.guide).toContain('movimiento menor');

    const g3 = makePartidaGame([kael], [8, 4, 5], 3);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv = findAdversary(g3, 'Bandido');
    useAction(g3, kael.id, { sourceId: 'slash', actionId: 'slash-act' }, { targets: [adv.id], scale: 1 });
    const actionRoll = resolveRoll(g3, kael.id, {});
    expect(actionRoll.guide).toContain('Por resolver a mano: Texto de Tajo: Tajo feroz. Lo que ya salió arriba está aplicado; el resto decídelo tú.');
  });

  test('7. conjuro que ataca quita Oculto; hitAdversary usa el arma indicada', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [{ id: 'fire', loadout: true }],
      hope: 3,
      conditions: [{ id: 'hidden', name: 'Oculto', until: '', from: '', scene: false }],
    });
    const g = makePartidaGame([kael], [8, 4, 5], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [adv.id], scale: 1 });
    resolveRoll(g, kael.id, {});
    expect(kael.conditions.some((condition) => condition.id === 'hidden')).toBe(false);

    const g2 = makePartidaGame([makePc('p2', 'Lyra', { equip: { primary: 'sword', secondary: 'club', armor: 'leather', stowed: [] } })]);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    hitAdversary(g2, adv2.id, { amount: 10, types: ['physical'] }, 'p2', 'club');
    expect(adv2.hp).toBe(3);
    const g3 = makePartidaGame([makePc('p3', 'Talia', { equip: { primary: 'sword', secondary: 'club', armor: 'leather', stowed: [] } })]);
    startCombat(g3, [{ name: 'Bandido' }]);
    const adv3 = findAdversary(g3, 'Bandido');
    hitAdversary(g3, adv3.id, { amount: 10, types: ['physical'] }, 'p3', 'sword');
    expect(adv3.hp).toBe(2);
  });
});

describe('movimientos del DJ y acciones', () => {
  test('8. activate: bonuses, ventaja/desventaja, efectos de ataque, triggered, threat.effects y melee', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 12, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    kael.conditions.push({ id: 'vulnerable', name: 'Vulnerable', until: '', from: '', scene: false });
    banditDef(g).features.push(
      mkFeature({
        id: 'bonus-feat',
        name: 'Fuerte',
        effects: [
          mkEffect({
            id: 'bonus-eff',
            name: 'Fuerte',
            changes: [
              { key: 'roll.bonus', op: 'add', value: '2' },
              { key: 'damage.bonus', op: 'add', value: '1' },
            ],
          }),
        ],
      }),
    );
    adv.effects.push(
      activeEffect({
        id: 'active-bonus',
        name: 'Activo',
        changes: [
          { key: 'roll.bonus', op: 'add', value: '2' },
          { key: 'damage.bonus', op: 'add', value: '2' },
        ],
      }),
    );
    activate(g, adv.id, { mode: 'attack', targets: [kael.id] });
    const draft = g.out.find((entry) => entry.kind === 'roll');
    if (draft?.data?.type === 'gm') {
      expect(draft.data.bonus).toBe(5);
      expect(draft.data.dice).toHaveLength(2);
      expect(draft.data.total).toBe(17);
      expect(draft.data.damage?.total).toBe(7);
    }
    expect(adv.range).toBe('melee');
    expect(adv.engaged).toEqual([kael.id]);
    const pending = g.c.turn.pending;
    if (pending?.type === 'damage') expect(pending.hp).toBe(2);
    defend(g, kael.id, {});
  });

  test('8b. rasgo con ataque aplica estados, efectos y recursos a los golpeados', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [15, 12, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    kael.conditions.push({ id: 'hidden', name: 'Oculto', until: '', from: '', scene: false });
    banditDef(g).features.push(
      mkFeature({
        id: 'trick-feat',
        name: 'Truco',
        form: 'action',
        actions: [
          {
            id: 'trick-act',
            name: 'Truco',
            nameEn: 'Trick',
            kind: 'attack',
            form: 'action',
            costs: [],
            roll: { type: 'attack', bonus: 1 },
            damage: { formula: '1d6', types: ['physical'] },
            resources: [{ res: 'stress', mode: 'mark', formula: '1' }],
            effects: ['trick-eff'],
          },
        ],
        effects: [
          mkEffect({
            id: 'trick-eff',
            name: 'Truco',
            always: false,
            statuses: ['vulnerable'],
            changes: [{ key: 'evasion', op: 'add', value: '-1' }],
          }),
        ],
      }),
    );
    activate(g, adv.id, { mode: 'feature', feature: 'Truco', targets: [kael.id] });
    expect(kael.marks.stress).toBe(1);
    expect(kael.conditions.some((condition) => condition.id === 'vulnerable')).toBe(true);
    expect(kael.effects.some((effect) => effect.id === 'trick-eff')).toBe(true);
    expect(adv.engaged).toEqual([kael.id]);
  });

  test('8c. rasgo pasivo sin foco ni activated; threat.effects se aplica al fallar', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [], 0);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    banditDef(g).features.push(
      mkFeature({
        id: 'passive-feat',
        name: 'Instinto',
        form: 'passive',
        actions: [
          {
            id: 'passive-act',
            name: 'Instinto',
            nameEn: 'Instinct',
            kind: 'effect',
            form: 'passive',
            costs: [],
            target: 'self',
          },
        ],
      }),
    );
    const result = activate(g, adv.id, { mode: 'feature', feature: 'Instinto' });
    expect(result.guide).toContain('Instinto');
    expect(g.c.turn.activated).not.toContain(adv.id);

    const kael2 = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([kael2], [4, 1, 2], 5);
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv2 = findAdversary(g2, 'Bandido');
    const low = banditDef(g2).features.find((feature) => feature.id === 'bandit-low')!;
    low.effects.push(
      mkEffect({
        id: 'low-eff',
        name: 'Mareo',
        always: false,
        changes: [{ key: 'evasion', op: 'add', value: '-1' }],
      }),
    );
    activate(g2, adv2.id, { mode: 'feature', feature: 'Golpe bajo', targets: [kael2.id] });
    const pending = g2.c.turn.pending as PendingRoll;
    expect(pending.threat?.effects?.map((effect) => effect.id)).toEqual(['low-eff']);
    resolveRoll(g2, kael2.id, {});
    expect(kael2.effects.some((effect) => effect.id === 'low-eff')).toBe(true);
  });

  test('9. groupAttack solo esbirros del mismo tipo, cuesta 1 Miedo o foco gratis y los activa', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [12, 2, 3], 3);
    g.c.turn.freeMoves = 1;
    startCombat(g, [{ name: 'Rata gigante', count: 2 }]);
    const rats = g.c.scene.adversaries;
    groupAttack(g, rats.map((rat) => rat.id), kael.id);
    expect(g.c.turn.freeMoves).toBe(0);
    expect(g.c.fear).toBe(3);
    for (const rat of rats) {
      expect(g.c.turn.activated).toContain(rat.id);
      expect(rat.range).toBe('melee');
      expect(rat.engaged).toEqual([kael.id]);
    }

    const g2 = makePartidaGame([mael()], [12, 2, 3], 2);
    startCombat(g2, [{ name: 'Rata gigante', count: 2 }]);
    const rats2 = g2.c.scene.adversaries;
    const result = groupAttack(g2, rats2.map((rat) => rat.id), 'p1');
    expect(g2.c.fear).toBe(1);
    expect(result.lines.join(' ')).not.toContain('Usa 1 foco gratis');

    const g3 = makePartidaGame([mael()]);
    startCombat(g3, [{ name: 'Bandido' }, { name: 'Rata gigante' }]);
    const [bandit, rat] = g3.c.scene.adversaries;
    expect(() => groupAttack(g3, [bandit!.id, rat!.id], 'p1')).toThrow(RuleError);
  });

  test('10. startCombat refuerza sin borrar, continúa numeración, distancia cerca y rateEncounter', () => {
    const g = makePartidaGame([mael()]);
    const first = startCombat(g, [
      { name: 'Bandido', count: 2 },
      { name: 'Rata gigante', count: 3 },
    ]);
    expect(first.lines).toEqual(['Aparecen: Bandido ×2 y Rata gigante ×3']);
    expect(first.guide).toContain('costo');
    expect(first.guide).toContain('presupuesto');
    expect(first.guide).toContain('nivel');
    expect(g.c.scene.adversaries.every((entry) => entry.range === 'close')).toBe(true);

    const second = startCombat(g, [{ name: 'Bandido', count: 1 }]);
    expect(g.c.scene.adversaries).toHaveLength(6);
    expect(g.c.scene.adversaries.map((entry) => entry.name)).toContain('Bandido 3');
    expect(g.c.scene.adversaries.some((entry) => entry.name === 'Bandido 1')).toBe(true);
    expect(g.c.scene.adversaries.some((entry) => entry.name === 'Bandido 2')).toBe(true);
    expect(second.lines).toHaveLength(1);
  });

  test('11. cuentas secretas nunca generan mensaje visible', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5, 3], 3);
    const created = countdown(g, {
      hacer: 'crear',
      nombre: 'Trama oculta',
      pasos: 2,
      tipo: 'progreso',
      al_llegar: 'El villano gana',
      secreta: true,
    });
    expect(created.lines).toEqual([]);
    expect(g.out).toHaveLength(0);
    const advanced = countdown(g, { hacer: 'avanzar', nombre: 'Trama oculta', pasos: 1 });
    expect(advanced.lines).toEqual([]);
    expect(g.out).toHaveLength(0);
    askRoll(g, { characters: [kael.id], trait: 'agility', difficulty: 5, why: 'Acción' });
    const roll = resolveRoll(g, kael.id, {});
    expect(roll.lines.join(' ')).not.toContain('Trama oculta');
    expect(g.out.every((draft) => !JSON.stringify(draft).includes('Trama oculta'))).toBe(true);
    const removed = countdown(g, { hacer: 'quitar', nombre: 'Trama oculta' });
    expect(removed.lines).toEqual([]);
  });

  test('12. give exacto, stowed/historia, note corta, foco solo en guía y roll sin evento duplicado', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [5], 3);
    give(g, kael.id, 'pocion');
    expect(kael.items.find((item) => item.defId === 'potion')?.qty).toBe(1);
    expect(give(g, kael.id, 'espada').lines).toEqual(['Kael ya lleva Espada']);
    expect(give(g, kael.id, 'cuero').lines).toEqual(['Kael ya lleva Cuero']);
    expect(kael.equip.stowed).toEqual([]);
    expect(give(g, kael.id, 'garrote').lines).toEqual(['Kael guarda Garrote']);
    expect(kael.equip.stowed).toContain('club');
    const reliquia = give(g, kael.id, 'Reliquia rara');
    expect(reliquia.lines).toEqual(['Kael recibe Reliquia rara']);
    expect(kael.items.find((item) => item.name === 'Reliquia rara')?.defId).toBeNull();
    const dos = give(g, kael.id, { itemId: 'potion', qty: 2 });
    expect(dos.lines).toEqual(['Kael recibe Poción ×2']);

    const n1 = note(g, { titulo: 'Tabernero', texto: 'Amable' });
    expect(n1.lines).toEqual(['Nota: Tabernero']);
    const n2 = note(g, { titulo: 'Tabernero', texto: 'Amable', estado: 'hostil' });
    expect(n2.lines).toEqual([]);
    const n3 = note(g, { titulo: 'Tabernero', texto: 'Ahora desconfía' });
    expect(n3.lines).toEqual(['Nota: Tabernero']);
    const secret = note(g, { titulo: 'Secreto', texto: 'Oculto', secreto: true });
    expect(secret.lines).toEqual([]);

    const kael2 = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([kael2], [12, 3], 3);
    g2.c.turn.freeMoves = 1;
    startCombat(g2, [{ name: 'Bandido' }]);
    const adv = findAdversary(g2, 'Bandido');
    const eventsBefore = g2.out.filter((draft) => draft.kind === 'event').length;
    const res = activate(g2, adv.id, { mode: 'attack', targets: [kael2.id] });
    expect(res.guide).toContain('Usa 1 foco gratis');
    expect(res.lines.join(' ')).not.toContain('Usa 1 foco gratis');
    expect(g2.out.filter((draft) => draft.kind === 'roll')).toHaveLength(1);
    expect(g2.out.filter((draft) => draft.kind === 'event')).toHaveLength(eventsBefore);
  });

  test('13. fin de combate/escena apaga toggles de escena, tregua y muertos no suben', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [{ id: 'toggle-card', loadout: true }],
    });
    const g = makePartidaGame([kael], [], 2);
    const card = g.ix.card('toggle-card')!;
    card.feature.effects[0]!.duration = 'scene';
    toggle(g, kael.id, 'toggle-eff');
    expect(kael.toggles).toContain('toggle-eff');
    startCombat(g, [{ name: 'Bandido' }]);
    const ended = endCombat(g, 'tregua');
    expect(ended.lines.join(' ')).toContain('Hay tregua');
    expect(kael.toggles).not.toContain('toggle-eff');

    toggle(g, kael.id, 'toggle-eff');
    newScene(g, { title: 'Otra', place: 'Sitio', text: 'Texto', kind: 'social' });
    expect(kael.toggles).not.toContain('toggle-eff');

    kael.status = 'dead';
    grantLevel(g);
    expect(kael.levelsPending).toBe(0);
  });

  test('14. moveGear solo lo llevado, stowed con tope, armadura y coste en combate', () => {
    const kael = makePc('p1', 'Kael', {
      equip: { primary: 'sword', secondary: null, armor: 'leather', stowed: [] },
    });
    const g = makePartidaGame([kael]);
    moveGear(g, kael.id, 'weapon:sword', 'off');
    expect(kael.equip.primary).toBeNull();
    expect(kael.equip.stowed).toContain('sword');
    expect(kael.marks.stress).toBe(0);
    moveGear(g, kael.id, 'weapon:sword', 'on');
    expect(kael.equip.primary).toBe('sword');
    expect(kael.equip.stowed).not.toContain('sword');

    moveGear(g, kael.id, 'armor:leather', 'off');
    expect(kael.equip.armor).toBeNull();
    expect(kael.equip.stowed).toContain('leather');
    moveGear(g, kael.id, 'armor:leather', 'on');
    expect(kael.equip.armor).toBe('leather');
    expect(kael.equip.stowed).not.toContain('leather');

    expect(() => moveGear(g, kael.id, 'weapon:club', 'on')).toThrow(RuleError);
    give(g, kael.id, 'garrote');
    moveGear(g, kael.id, 'weapon:club', 'on');
    expect(kael.equip.primary).toBe('club');
    expect(kael.equip.stowed).toContain('sword');

    give(g, kael.id, 'daga');
    g.c.scene.kind = 'combat';
    const stressBefore = kael.marks.stress;
    expect(() => moveGear(g, kael.id, 'weapon:club', 'off')).toThrow(RuleError);
    moveGear(g, kael.id, 'weapon:dagger', 'on');
    expect(kael.marks.stress).toBe(stressBefore + 1);
    expect(kael.equip.secondary).toBe('dagger');
    expect(kael.equip.stowed).toEqual(['sword']);
    expect(() => moveGear(g, kael.id, 'armor:leather', 'off')).toThrow(RuleError);
  });
});

describe('golpes, recursos y descansos', () => {
  test('15. severity.down de adversario y guías/opciones en español', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    adv.effects.push(
      activeEffect({
        id: 'tough',
        name: 'Duro',
        changes: [{ key: 'severity.down', op: 'add', value: '1' }],
      }),
    );
    const hit = hitAdversary(g, adv.id, { amount: 12, types: ['physical'] });
    expect(adv.hp).toBe(3);
    expect(hit.guide).toContain('físico');
    expect(hit.guide).not.toContain('physical');

    const pending = hitCharacter(g, kael.id, { amount: 7, types: ['physical'] }, 'Bandido', 'c1');
    expect(pending.guide).toContain('Armadura');
    expect(pending.guide).not.toContain('armor');
    const damage = g.c.turn.pending;
    if (damage?.type === 'damage') {
      expect(damage.options.map((option) => option.label)).toContain('Armadura');
    }
  });

  test('16. liberar Estrés solo quita Vulnerable si venía del Estrés', () => {
    const a = makePc('p1', 'Kael');
    const g = makePartidaGame([a]);
    mark(g, a.id, 'stress', 6, 'prueba');
    expect(a.conditions.some((condition) => condition.id === 'vulnerable')).toBe(true);
    clear(g, a.id, 'stress', 1, 'prueba');
    expect(a.conditions.some((condition) => condition.id === 'vulnerable')).toBe(false);

    const b = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([b]);
    b.conditions.push({ id: 'vulnerable', name: 'Vulnerable', until: '', from: 'Otra', scene: false });
    mark(g2, b.id, 'stress', 6, 'prueba');
    clear(g2, b.id, 'stress', 1, 'prueba');
    expect(b.conditions.some((condition) => condition.id === 'vulnerable' && condition.from === 'Otra')).toBe(true);
  });

  test('17. al caer o morir se quitan golpes y tiradas pendientes del personaje', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    const roll: PendingRoll = {
      type: 'roll',
      id: 'r1',
      characterId: kael.id,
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
    };
    hitCharacter(g, kael.id, { amount: 7, types: ['physical'] }, 'Bandido', 'c1');
    expect(g.c.turn.pending?.type).toBe('damage');
    push(g, roll);
    expect(g.c.turn.queue).toHaveLength(1);
    mark(g, kael.id, 'hp', 10, 'prueba');
    expect(g.c.turn.pending?.type).toBe('death');
    expect(g.c.turn.queue.some((entry) => entry.type === 'roll' && entry.characterId === kael.id)).toBe(false);

    const dead = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([dead]);
    push(g2, { ...roll, id: 'r2', characterId: dead.id });
    dead.status = 'down';
    dead.marks.hp = sheet(g2, dead.id).hpMax;
    resolveDeath(g2, dead.id, 'blaze');
    expect(g2.c.turn.pending).toBeNull();
    expect(g2.c.turn.queue).toHaveLength(0);
  });

  test('18. toggles stance: encender uno apaga los demás y daño grave/caer los apaga', () => {
    const kael = makePc('p1', 'Kael', { cards: [{ id: 'toggle-card', loadout: true }] });
    const g = makePartidaGame([kael]);
    const feature = g.ix.card('toggle-card')!.feature;
    feature.effects.push(
      mkEffect({ id: 'stance-a', name: 'Postura A', always: false, toggle: true }),
      mkEffect({ id: 'stance-b', name: 'Postura B', always: false, toggle: true }),
    );
    toggle(g, kael.id, 'stance-a');
    toggle(g, kael.id, 'toggle-eff');
    expect(kael.toggles).toEqual(expect.arrayContaining(['stance-a', 'toggle-eff']));
    toggle(g, kael.id, 'stance-b');
    expect(kael.toggles).toContain('stance-b');
    expect(kael.toggles).not.toContain('stance-a');
    expect(kael.toggles).toContain('toggle-eff');

    hitCharacter(g, kael.id, { amount: 12, types: ['physical'] }, 'prueba', null, true);
    expect(kael.toggles.filter((id) => id.startsWith('stance'))).toEqual([]);
    toggle(g, kael.id, 'stance-a');
    mark(g, kael.id, 'hp', 10, 'prueba');
    expect(kael.toggles.filter((id) => id.startsWith('stance'))).toEqual([]);
  });

  test('19. finishRest termina ya y quien no eligió descansa sin movimientos', () => {
    const kael = makePc('p1', 'Kael', { marks: { hp: 4, stress: 2, armor: 0 } });
    const lyra = makePc('p2', 'Lyra', { marks: { hp: 4, stress: 2, armor: 0 } });
    const g = makePartidaGame([kael, lyra], [2, 2], 1);
    startRest(g, 'short');
    chooseRest(g, kael.id, [{ move: 'wounds', targetId: kael.id }]);
    const result = finishRest(g);
    expect(result.lines.length).toBeGreaterThan(0);
    expect(g.c.turn.pending).toBeNull();
    expect(lyra.marks.hp).toBe(4);
    expect(() => finishRest(g)).toThrow(RuleError);
  });

  test('20. largo baja longRest, project solo en largo y longInShort usa movimientos largos', () => {
    const kael = makePc('p1', 'Kael', { marks: { hp: 4, stress: 0, armor: 0 } });
    const g = makePartidaGame([kael], [1], 1);
    kael.effects.push(
      activeEffect({
        id: 'recovery',
        name: 'Recuperación',
        changes: [{ key: 'rest.shortLongMoves', op: 'add', value: '1' }],
      }),
    );
    g.c.countdowns.push({
      id: 'long1',
      name: 'Larga',
      now: 2,
      start: 2,
      kind: 'longRest',
      loop: false,
      effect: 'Listo',
      secret: false,
    });
    startRest(g, 'short');
    expect(() => chooseRest(g, kael.id, [{ move: 'project', note: 'Proyecto' }])).toThrow(RuleError);
    chooseRest(g, kael.id, [{ move: 'wounds', targetId: kael.id }]);
    expect(kael.marks.hp).toBe(0);
    expect(g.c.countdowns[0]!.now).toBe(2);

    const g2 = makePartidaGame([makePc('p2', 'Lyra')], [1], 1);
    g2.c.countdowns.push(
      {
        id: 'proj',
        name: 'Proyecto',
        now: 2,
        start: 2,
        kind: 'manual',
        loop: false,
        effect: 'Listo',
        secret: false,
      },
      {
        id: 'long2',
        name: 'Larga',
        now: 2,
        start: 2,
        kind: 'longRest',
        loop: false,
        effect: 'Listo',
        secret: false,
      },
    );
    startRest(g2, 'long');
    chooseRest(g2, 'p2', [{ move: 'project', note: 'Proyecto' }]);
    expect(g2.c.countdowns[0]!.now).toBe(1);
    expect(g2.c.countdowns[1]!.now).toBe(1);
  });

  test('21. renueva usos y fichas de bóveda y equipo guardado sin línea por rasgo', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'slash', loadout: true },
        { id: 'heal', loadout: false },
      ],
      equip: { primary: null, secondary: null, armor: 'leather', stowed: ['sword'] },
    });
    const g = makePartidaGame([kael], [2], 1);
    const healFeature = g.ix.card('heal')!.feature;
    healFeature.actions[0]!.uses = { max: '1', per: 'shortRest' };
    healFeature.resource = { kind: 'tokens', max: '2', per: 'shortRest', refill: 'full' };
    const swordFeature = g.ix.weapon('sword')!.features[0]!;
    swordFeature.actions.push({
      id: 'pierce-act',
      name: 'Perforar',
      nameEn: 'Pierce',
      kind: 'effect',
      form: 'action',
      costs: [],
      uses: { max: '1', per: 'shortRest' },
    });
    kael.used['heal-act'] = 1;
    kael.used['pierce-act'] = 1;
    kael.tokens['heal-feat'] = 0;
    startRest(g, 'short');
    finishRest(g);
    expect(kael.used['heal-act']).toBeUndefined();
    expect(kael.used['pierce-act']).toBeUndefined();
    expect(kael.tokens['heal-feat']).toBe(2);
    expect(g.out.some((draft) => JSON.stringify(draft).includes('renueva'))).toBe(false);
  });

  test('22. startSession sube sesión y renueva usos, fichas y efectos de sesión', () => {
    const kael = makePc('p1', 'Kael', { cards: [{ id: 'slash', loadout: true }] });
    const g = makePartidaGame([kael]);
    const feature = g.ix.card('slash')!.feature;
    feature.actions[0]!.uses = { max: '1', per: 'session' };
    feature.resource = { kind: 'tokens', max: '3', per: 'session', refill: 'full' };
    kael.used['slash-act'] = 1;
    kael.tokens['slash-feat'] = 0;
    kael.effects.push(activeEffect({ id: 'session-eff', name: 'Sesión', duration: 'session' }));
    const result = startSession(g);
    expect(result.lines[0]).toContain('sesión 2');
    expect(g.c.session.number).toBe(2);
    expect(kael.used['slash-act']).toBeUndefined();
    expect(kael.tokens['slash-feat']).toBe(3);
    expect(kael.effects.some((effect) => effect.id === 'session-eff')).toBe(false);
  });

  test('23. resolveDeath muestra dados y Gloria acepta palabras', () => {
    const riskPc = makePc('p1', 'Talia', { marks: { hp: 6, stress: 0, armor: 0 } });
    const g = makePartidaGame([riskPc], [4, 2]);
    riskPc.status = 'down';
    const risk = resolveDeath(g, riskPc.id, 'risk');
    expect(risk.lines).toContain('Esperanza 4, Miedo 2');
    expect(risk.guide).toContain('Esperanza 4, Miedo 2');

    const blazePc = makePc('p2', 'Bram');
    const g2 = makePartidaGame([blazePc]);
    mark(g2, blazePc.id, 'hp', 10, 'prueba');
    const blaze = resolveDeath(g2, blazePc.id, 'blaze', 'Aún no ha terminado');
    expect(blaze.guide).toContain('Aún no ha terminado');
    expect(blaze.guide).toContain('crítico');
    expect(blaze.guide).toContain('despedirlo');
  });

  test('24. vista limpia difficulty, stakes y threat en pending/queue', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    const threat: Threat = {
      from: 'Bandido',
      damage: { amount: 9, types: ['physical'], direct: false, roll: { text: '1d6', dice: [], flat: 9, critBonus: 0, total: 9, types: ['physical'] } },
      onSave: 'half',
      conditions: [{ id: 'restrained', name: 'Apresado', until: '', from: 'Bandido', scene: true }],
      marks: [{ res: 'hp', amount: 2 }],
      effects: [activeEffect({ id: 'eff-secreta', name: 'Efecto secreto', text: 'TEXTO_EFECTO' })],
    };
    const pending: PendingRoll = {
      type: 'roll',
      id: 'r1',
      characterId: kael.id,
      kind: 'reaction',
      trait: 'agility',
      difficulty: 13,
      why: 'Esquivar',
      adv: [],
      dis: [],
      mods: [],
      weaponId: null,
      action: null,
      scale: 1,
      targets: ['secreto-target'],
      suggested: [],
      helpers: [],
      stakes: { success: 'SECRETO_EXITO', failure: 'SECRETO_FALLO' },
      threat,
      callId: 'c1',
    };
    g.c.turn.pending = pending;
    g.c.turn.queue = [{ ...pending, id: 'r2' }];
    const view = viewOf(g.c, g.pcs, g.ix);
    const viewPending = view.turn.pending as unknown as Record<string, unknown>;
    expect('difficulty' in viewPending).toBe(false);
    expect('stakes' in viewPending).toBe(false);
    const viewThreat = viewPending.threat as Record<string, unknown>;
    expect(viewThreat.from).toBe('Bandido');
    expect(viewThreat.onSave).toBe('half');
    expect(viewThreat.damage).toBeNull();
    expect(viewThreat.conditions).toEqual([]);
    expect(viewThreat.marks).toEqual([]);
    expect(viewThreat.effects).toEqual([]);
    const queuePending = view.turn.queue[0] as unknown as Record<string, unknown>;
    expect('difficulty' in queuePending).toBe(false);
    expect('stakes' in queuePending).toBe(false);
    expect(JSON.stringify(view)).not.toContain('SECRETO');
    expect(JSON.stringify(view)).not.toContain('TEXTO_EFECTO');
  });
});

function mael() {
  return makePc('p1', 'Kael');
}
