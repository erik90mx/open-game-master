import { describe, expect, test } from 'vitest';
import type { ActiveEffect, ArmorDef } from '../src/shared/types.ts';
import { indexContent } from '../src/engine/content.ts';
import { moveGear } from '../src/engine/actions.ts';
import { newScene } from '../src/engine/gm-moves.ts';
import { clear, mark } from '../src/engine/resources.ts';
import { chooseRest, startRest } from '../src/engine/rest.ts';
import { sheetOf } from '../src/engine/sheet.ts';
import { viewOf } from '../src/engine/view.ts';
import { makePartidaGame, makePartidaPack, makePc } from './motor-partida-fixture.ts';

function armadura(id: string, name: string, score: number): ArmorDef {
  return {
    id,
    name,
    nameEn: name,
    text: '',
    source: 'core',
    tier: 1,
    score,
    major: 5,
    severe: 10,
    features: [],
  };
}

function efectoArmadura(duration: ActiveEffect['duration']): ActiveEffect {
  return {
    id: 'bendicion-escudo',
    name: 'Bendición del escudo',
    text: '',
    from: 'prueba',
    duration,
    changes: [],
    armor: { max: '2' },
    when: [],
    stacks: 1,
    vars: {},
  };
}

function juegoConEscudos() {
  const pack = makePartidaPack();
  pack.armors.push(armadura('torre', 'Escudo torre', 4));
  const ix = indexContent(pack);
  const pc = makePc('p1', 'Kael', {
    equip: { primary: 'sword', secondary: null, armor: 'torre', stowed: ['leather'] },
    marks: { hp: 0, stress: 0, armor: 3 },
  });
  const g = makePartidaGame([pc], [1]);
  g.ix = ix;
  return { g, pc };
}

describe('marcas de más', () => {
  test('la vista entrega el mínimo y cambiar de escudo no repara', () => {
    const { g, pc } = juegoConEscudos();
    expect(sheetOf(pc, g.ix).armorMax).toBe(4);
    moveGear(g, pc.id, 'armor:leather', 'on');
    expect(sheetOf(pc, g.ix).armorMax).toBe(2);
    expect(pc.marks.armor).toBe(3);
    expect(viewOf(g.c, g.pcs, g.ix).characters[0]!.character.marks.armor).toBe(2);

    moveGear(g, pc.id, 'armor:torre', 'on');
    expect(sheetOf(pc, g.ix).armorMax).toBe(4);
    expect(pc.marks.armor).toBe(3);
    expect(viewOf(g.c, g.pcs, g.ix).characters[0]!.character.marks.armor).toBe(3);

    pc.marks.hp = 99;
    pc.marks.stress = 99;
    const vista = viewOf(g.c, g.pcs, g.ix).characters[0]!.character;
    expect(vista.marks.hp).toBe(sheetOf(pc, g.ix).hpMax);
    expect(vista.marks.stress).toBe(sheetOf(pc, g.ix).stressMax);
  });

  test('clear cuenta desde el mínimo: 3 marcadas con máximo 2 deja 1 al reparar 1', () => {
    const { g, pc } = juegoConEscudos();
    moveGear(g, pc.id, 'armor:leather', 'on');
    expect(pc.marks.armor).toBe(3);
    expect(clear(g, pc.id, 'armor', 1)).toEqual(['Kael repara 1 de armadura']);
    expect(pc.marks.armor).toBe(1);
  });

  test('al terminar un efecto temporal que daba armadura las marcas bajan al nuevo máximo', () => {
    const { g, pc } = juegoConEscudos();
    moveGear(g, pc.id, 'armor:leather', 'on');
    pc.marks.armor = 2;
    pc.effects.push(efectoArmadura('scene'));
    expect(sheetOf(pc, g.ix).armorMax).toBe(4);
    mark(g, pc.id, 'armor', 2);
    expect(pc.marks.armor).toBe(4);
    newScene(g, { title: 'Después', text: 'Termina la escena.' });
    expect(sheetOf(pc, g.ix).armorMax).toBe(2);
    expect(pc.marks.armor).toBe(2);

    const segundo = juegoConEscudos();
    moveGear(segundo.g, segundo.pc.id, 'armor:leather', 'on');
    segundo.pc.marks.armor = 2;
    segundo.pc.effects.push(efectoArmadura('shortRest'));
    mark(segundo.g, segundo.pc.id, 'armor', 2);
    expect(segundo.pc.marks.armor).toBe(4);
    startRest(segundo.g, 'short');
    chooseRest(segundo.g, segundo.pc.id, []);
    expect(sheetOf(segundo.pc, segundo.g.ix).armorMax).toBe(2);
    expect(segundo.pc.marks.armor).toBe(2);
  });
});
