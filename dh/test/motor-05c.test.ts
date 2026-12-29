import { describe, expect, test } from 'vitest';
import type { EffectDef, Feature, PendingRoll, ResourceDef } from '../src/shared/types.ts';
import { makePartidaGame, makePc, makePartidaPack } from './motor-partida-fixture.ts';
import { indexContent } from '../src/engine/content.ts';
import {
  clear,
  gainFear,
  gainHope,
  gainTokens,
  mark,
  spendFear,
  spendHope,
  tokensOf,
} from '../src/engine/resources.ts';
import { findAdversary, push } from '../src/engine/game.ts';
import { sheetOf } from '../src/engine/sheet.ts';
import { useAction, toggle, swapCard, moveGear } from '../src/engine/actions.ts';
import { defend, hitAdversary, hitCharacter } from '../src/engine/hits.ts';
import { activate, endCombat, groupAttack, harm, startCombat } from '../src/engine/gm-moves.ts';
import { askRoll, attack, resolveRoll } from '../src/engine/roll-flow.ts';
import { chooseRest, startRest } from '../src/engine/rest.ts';
import { grantLevel } from '../src/engine/levels.ts';
import { RuleError } from '../src/engine/error.ts';

function resourceFeature(id: string, name: string, resource: ResourceDef, partial: Partial<Feature> = {}): Feature {
  return {
    id,
    name,
    nameEn: name,
    text: '',
    form: 'action',
    actions: partial.actions ?? [],
    effects: partial.effects ?? [],
    resource,
    ...partial,
  };
}

describe('05c textos de mesa', () => {
  test('1. formas únicas de recursos', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael], [], 10);
    expect(mark(g, kael.id, 'hp', 1)).toEqual(['Kael marca 1 PV']);
    expect(clear(g, kael.id, 'hp', 1)).toEqual(['Kael recupera 1 PV']);
    expect(mark(g, kael.id, 'stress', 2)).toEqual(['Kael marca 2 de Estrés']);
    expect(clear(g, kael.id, 'stress', 1)).toEqual(['Kael quita 1 de Estrés']);
    expect(spendHope(g, kael.id, 1)).toEqual(['Kael gasta 1 de Esperanza']);
    expect(gainHope(g, kael.id, 1)).toEqual(['Kael gana 1 de Esperanza']);
    expect(mark(g, kael.id, 'hope', 1)).toEqual(['Kael pierde 1 de Esperanza']);
    expect(mark(g, kael.id, 'armor', 1)).toEqual(['Kael usa 1 de armadura']);
    expect(clear(g, kael.id, 'armor', 1)).toEqual(['Kael repara 1 de armadura']);
    expect(gainFear(g, 2)[0]).toBe('El DJ gana 2 de Miedo');
    expect(spendFear(g, 2)[0]).toBe('El DJ gasta 2 de Miedo');
  });

  test('2-3. frases, listas con y, uso visible y why', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'heal', loadout: true },
        { id: 'fire', loadout: true },
      ],
      hope: 3,
    });
    const lyra = makePc('p2', 'Lyra');
    const g = makePartidaGame([kael, lyra], [5, 3], 3);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const used = useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [adv.id] });
    const pending = g.c.turn.pending as PendingRoll;
    expect(pending.why).toBe('Bola de fuego');
    expect(used.lines.join(' ')).not.toContain('Kael usa');
    expect(g.out.some((draft) => draft.kind === 'event' && JSON.stringify(draft).includes('Kael usa Bola'))).toBe(false);

    kael.cards.push({ id: 'fire', loadout: true });
    g.ix.card('heal')!.feature.name = 'Libro de Norai';
    g.ix.card('heal')!.feature.actions[0]!.name = 'Bola de fuego';
    g.ix.card('heal')!.feature.actions.push({ ...g.ix.card('heal')!.feature.actions[0]!, id: 'otra', name: 'Otra' });
    g.ix.card('heal')!.feature.actions[0]!.costs = [];
    g.ix.card('heal')!.feature.actions[0]!.resources = [];
    useAction(g, kael.id, { sourceId: 'heal', actionId: 'heal-act' }, { targets: [kael.id] });
    const eventDraft = [...g.out].reverse().find((draft) => draft.kind === 'event');
    expect(JSON.stringify(eventDraft)).toContain('Kael usa Bola de fuego (Libro de Norai)');

    // Objeto
    kael.items.push({ id: 'it1', defId: 'potion', name: 'Poción de salud menor', qty: 2, note: '' });
    useAction(g, kael.id, { sourceId: 'it1', actionId: 'drink' }, { targets: [kael.id] });
    expect(JSON.stringify([...g.out].reverse().find((draft) => draft.kind === 'event'))).toContain('Kael usa Poción de salud menor');

    // Adversario con acción propia
    const bandit = g.ix.pack.adversaries.find((entry) => entry.id === 'bandit')!;
    bandit.features.push({
      id: 'cronch',
      name: '¡CRONCH!',
      nameEn: 'CRONCH!',
      text: '',
      form: 'action',
      actions: [{ id: 'cronch-act', name: 'Marcar Estrés', nameEn: 'Mark Stress', kind: 'effect', form: 'action', costs: [] }],
      effects: [],
    });
    const res = activate(g, adv.id, { mode: 'feature', feature: '¡CRONCH!' });
    expect(res.lines).toContain('Bandido usa ¡CRONCH!');

    // Reacción en grupo con y
    const saveFeature = bandit.features.find((entry) => entry.id === 'bandit-low')!;
    g.c.turn.queue = [];
    g.c.turn.pending = null;
    lyra.status = 'alive';
    activate(g, adv.id, { mode: 'feature', feature: saveFeature.name, targets: [kael.id, lyra.id] });
    expect(JSON.stringify([...g.out].reverse().find((draft) => draft.kind === 'event'))).toContain('Kael y Lyra deben reaccionar');
  });

  test('4. daño con nivel y evento de defend con icono de PV', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const hit = hitAdversary(g, adv.id, { amount: 8, types: ['physical', 'magical'] }, 'Fuego');
    expect(hit.guide).toContain('Fuego: 8 de daño físico y mágico a Bandido (Mayor)');
    expect(hit.guide).not.toContain('gravedad');
    hitCharacter(g, kael.id, { amount: 7, types: ['physical'] }, 'Bandido', 'c1');
    const defended = defend(g, kael.id, { armor: 1 });
    expect(defended.lines).toEqual(['Kael usa 1 de armadura y marca 1 PV']);
    const last = [...g.out].reverse().find((draft) => draft.kind === 'event');
    expect((last?.data as { icon?: string } | null)?.icon).toBe('hp');
    const kael2 = makePc('p2', 'Lyra');
    const g2 = makePartidaGame([kael2]);
    hitCharacter(g2, kael2.id, { amount: 1, types: ['physical'] }, 'prueba');
    expect(defend(g2, kael2.id, {}).lines).toEqual(['Lyra marca 1 PV']);
  });

  test('4b. motivo del daño sin puntuación final y omitido si pasa de 60 letras', () => {
    const kael = makePc('p1', 'Kael');
    const g = makePartidaGame([kael]);
    startCombat(g, [{ name: 'Bandido' }]);
    const adv = findAdversary(g, 'Bandido');
    const corto = hitAdversary(g, adv.id, { amount: 1, types: ['physical'] }, 'escuela.');
    expect(corto.guide).toContain('escuela: 1 de daño físico a Bandido');
    expect(corto.guide).not.toContain('escuela.:');
    const largo = hitAdversary(g, adv.id, { amount: 1, types: ['physical'] }, 'x'.repeat(61));
    expect(largo.guide.startsWith('1 de daño físico a Bandido')).toBe(true);
    expect(largo.guide).not.toContain('x'.repeat(61));
  });

  test('5. errores de costo con nombre del rasgo', () => {
    const kael = makePc('p1', 'Kael', {
      hope: 0,
      cards: [{ id: 'fire', loadout: true }],
    });
    const g = makePartidaGame([kael]);
    g.ix.card('fire')!.feature.name = 'Torbellino';
    g.ix.card('fire')!.feature.actions[0]!.name = 'Gastar 1 de Esperanza';
    g.ix.card('fire')!.feature.actions[0]!.uses = { max: '1', per: 'shortRest' };
    expect(() =>
      useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [kael.id] }),
    ).toThrow('No te alcanza la Esperanza para Torbellino');
    kael.hope = 2;
    useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [kael.id] });
    expect(() =>
      useAction(g, kael.id, { sourceId: 'fire', actionId: 'fire-act' }, { targets: [kael.id] }),
    ).toThrow('Torbellino: ya lo usaste; vuelve con un descanso corto');
  });

  test('6. endCombat, swapCard, equip, descanso y nivel', () => {
    const kael = makePc('p1', 'Kael', {
      cards: [
        { id: 'slash', loadout: true },
        { id: 'heal', loadout: true },
        { id: 'fire', loadout: false },
      ],
    });
    const mira = makePc('p2', 'Mira', { marks: { hp: 3, stress: 0, armor: 0 } });
    const g = makePartidaGame([kael, mira], [], 2);
    startCombat(g, [{ name: 'Bandido' }]);
    const ended = endCombat(g, 'huyen');
    expect(ended.lines).toEqual(['Los que quedaban huyen', 'Fin del combate']);
    expect(ended.guide).not.toContain('fled');
    const swap = swapCard(g, kael.id, 'fire', 'heal');
    expect(swap.lines).toEqual(['Kael pone Bola de fuego en la mano y guarda Curar en la bóveda']);
    giveAndEquip(g, kael.id);
    const equipRes = moveGear(g, kael.id, 'weapon:club', 'on');
    expect(equipRes.lines).toEqual(['Kael empuña Garrote y guarda Espada']);

    const restG = makePartidaGame([kael, mira], [2, 2], 1);
    startRest(restG, 'short');
    chooseRest(restG, kael.id, [{ move: 'wounds', targetId: mira.id }]);
    const done = chooseRest(restG, mira.id, [{ move: 'other', note: 'rendir tributo a su patrón' }]);
    expect(done.lines).toContain('Kael atiende a Mira: recupera 3 PV');
    expect(done.lines).toContain('Mira dedica su descanso a: rendir tributo a su patrón');

    kael.level = 3;
    mira.level = 3;
    const levelRes = grantLevel(g);
    expect(levelRes.lines[0]).toBe('El grupo sube a nivel 4');
  });

  test('7-8. caídos y red de seguridad', () => {
    const kael = makePc('p1', 'Kael', { status: 'down' });
    const mira = makePc('p2', 'Mira');
    const g = makePartidaGame([kael, mira], [5, 3]);
    expect(() => askRoll(g, { characters: [kael.id], trait: 'agility' })).toThrow(RuleError);
    const asked = askRoll(g, { characters: [kael.id, mira.id], trait: 'agility', difficulty: 10 });
    expect(g.c.turn.pending).toMatchObject({ characterId: mira.id });
    expect(asked.guide).toContain('Kael');
    g.c.turn.pending = null;
    g.c.turn.queue = [];

    startCombat(g, [{ name: 'Bandido' }]);
    const adv = g.c.scene.adversaries[0]!;
    expect(() => activate(g, adv.id, { mode: 'attack', targets: [kael.id] })).toThrow(
      'Kael está caído; elige otro objetivo.',
    );
    expect(() => groupAttack(g, [adv.id], kael.id)).toThrow('Kael está caído; elige otro objetivo.');
    expect(() => harm(g, kael.id, '1', 'physical', false, 'DJ')).toThrow('Kael está caído; elige otro objetivo.');
    expect(() => attack(g, mira.id, 'sword', [kael.id])).toThrow('Kael está caído; elige otro objetivo.');

    // En grupo se salta
    kael.status = 'down';
    attack(g, mira.id, 'sword', [kael.id, adv.id]);
    expect((g.c.turn.pending as unknown as PendingRoll).targets).toEqual([adv.id]);

    // Red de seguridad: espera de alguien que dejó la mesa
    g.c.turn.pending = null;
    g.c.turn.queue = [];
    const roll = (id: string, characterId: string): PendingRoll => ({
      type: 'roll', id, characterId, kind: 'action', trait: 'agility', difficulty: 10,
      why: 'Prueba', adv: [], dis: [], mods: [], weaponId: null, action: null, scale: 1,
      targets: [], suggested: [], helpers: [], stakes: null, threat: null, callId: null,
    });
    g.pcs.delete(kael.id);
    push(g, roll('r1', kael.id));
    push(g, roll('r2', mira.id));
    const safe = resolveRoll(g, mira.id, {});
    expect(safe.guide).not.toContain('No se encontró');
    expect(g.c.turn.pending).toBeNull();
  });

  test('9-10. fichas, from y toggle', () => {
    const kael = makePc('p3', 'Kael');
    const pack = makePartidaPack();
    const feature = resourceFeature('favor', 'Favor', {
      kind: 'tokens', max: null, per: 'never', refill: 'empty', start: '3',
    }, {
      actions: [
        {
          id: 'show', name: 'Mostrar tributo', nameEn: 'Show Tribute', kind: 'effect', form: 'action', costs: [],
          resources: [{ res: 'token', mode: 'restore', formula: '2' }],
        },
        {
          id: 'spend', name: 'Gastar favor', nameEn: 'Spend Favor', kind: 'effect', form: 'action',
          costs: [{ res: 'token', amount: '1', from: 'favor' }],
        },
      ],
      effects: [
        {
          id: 'favor-eff', name: 'Favor activo', nameEn: 'Favor', always: false, toggle: true,
          statuses: [], changes: [], when: [], costs: [{ res: 'token', amount: '1', from: 'favor' }],
        } satisfies EffectDef,
      ],
    });
    pack.classes[0]!.features.push(feature);
    const ix = indexContent(pack);
    kael.classId = 'cls';
    expect(tokensOf(kael, 'favor', ix)).toBe(3);
    expect(sheetOf(kael, ix).features.find((entry) => entry.feature.id === 'favor')?.tokens).toEqual({ now: 3, max: null });

    const full = resourceFeature('full', 'Foco', { kind: 'tokens', max: '3', per: 'scene', refill: 'full' });
    pack.classes[0]!.features.push(full);
    const ix2 = indexContent(pack);
    expect(tokensOf(kael, 'full', ix2)).toBe(3);
    const g = makePartidaGame([kael]);
    g.ix = ix2;
    expect(gainTokens(g, kael.id, 'full', 5).length).toBe(0);
    kael.tokens.full = 0;
    expect(gainTokens(g, kael.id, 'full', 5).lines).toEqual(['Kael gana 3 fichas']);
    expect(kael.tokens.full).toBe(3);

    // full: true vacía antes de sumar
    const g3 = makePartidaGame([kael]);
    g3.ix = ix;
    kael.tokens.favor = 3;
    useAction(g3, kael.id, { sourceId: 'favor', actionId: 'show' });
    expect(kael.tokens.favor).toBe(5);
    useAction(g3, kael.id, { sourceId: 'favor', actionId: 'spend' });
    expect(kael.tokens.favor).toBe(4);

    kael.tokens.favor = 0;
    expect(() => toggle(g3, kael.id, 'favor-eff')).toThrow('No quedan fichas de Favor');
    kael.tokens.favor = 2;
    toggle(g3, kael.id, 'favor-eff');
    expect(kael.tokens.favor).toBe(1);
    toggle(g3, kael.id, 'favor-eff');
    expect(kael.tokens.favor).toBe(1);
  });
});

function giveAndEquip(g: ReturnType<typeof makePartidaGame>, pcId: string) {
  const pc = g.pcs.get(pcId)!;
  pc.equip.stowed = ['club'];
}
