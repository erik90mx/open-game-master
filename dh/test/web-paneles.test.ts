import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type {
  AdversaryView,
  CardDef,
  Feature,
  GmRollData,
  PendingDamage,
  RollData,
  Sheet,
} from '../src/shared/types.ts';
import type { ContentIndex } from '../src/engine/content.ts';
import { makeCharacter } from './personajes.ts';
import type { EntradaMano } from '../src/web/table/reglas.ts';
import {
  blancosDeAtaque,
  costesDefensa,
  filtrarMano,
  dentroDeAlcance,
  etiquetaResultado,
  frasePvResultantes,
  fraseResultado,
  fraseTiradaDual,
  fraseTiradaGm,
  modificadorTirada,
  opcionesDeMano,
  ordenarExperiencias,
  ordenarMano,
  palabraSalud,
  propuestaDescanso,
  pvConDefensa,
  pvTrasDefensa,
  rangoDeAdversario,
  resumenMovimientoDescanso,
  textoMovimientoDescanso,
  tonoResultado,
} from '../src/web/table/reglas.ts';
import { Tirada } from '../src/web/table/Tirada.tsx';

function makeSheet(partial: Partial<Sheet> = {}): Sheet {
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
    attacks: [],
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
    ...partial,
  };
}

function adv(partial: Partial<AdversaryView> & { id: string; name: string }): AdversaryView {
  return {
    type: 'standard',
    text: 'Un enemigo de prueba.',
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

function fakeIndex(cards: CardDef[], items: Record<string, unknown> = {}): ContentIndex {
  return {
    pack: {
      version: 'test',
      classes: [],
      subclasses: [],
      ancestries: [],
      communities: [],
      cards,
      weapons: [],
      armors: [],
      items: [],
      beastforms: [],
      transformations: [],
      adversaries: [],
      environments: [],
    },
    cls: () => undefined,
    subclass: () => undefined,
    ancestry: () => undefined,
    community: () => undefined,
    card: (id: string) => cards.find((card) => card.id === id),
    weapon: () => undefined,
    armor: () => undefined,
    item: (id: string) => items[id],
    beastform: () => undefined,
    transformation: () => undefined,
    adversary: () => undefined,
    environment: () => undefined,
    source: () => undefined,
    action: () => undefined,
  } as unknown as ContentIndex;
}

function cardDef(partial: Partial<CardDef> & { id: string; name: string }): CardDef {
  const feature: Feature = {
    id: `${partial.id}:feature`,
    name: partial.name,
    nameEn: partial.name,
    text: partial.text ?? 'Texto de la carta.',
    form: 'action',
    actions: [],
    effects: [],
    ...(partial.feature ?? {}),
  };
  return {
    nameEn: partial.nameEn ?? partial.name,
    text: partial.text ?? 'Texto de la carta.',
    source: 'core',
    domain: 'blade',
    level: 1,
    recall: 0,
    type: 'ability',
    feature,
    ...partial,
  } as CardDef;
}

describe('frases y resultados', () => {
  test('cada resultado tiene frase y tono', () => {
    const resultados = ['crit', 'successHope', 'successFear', 'failHope', 'failFear', 'success', 'fail'] as const;
    expect(resultados.map((r) => fraseResultado(r))).toEqual([
      'crítico',
      'éxito con Esperanza',
      'éxito con Miedo',
      'fallo con Esperanza',
      'fallo con Miedo',
      'éxito',
      'fallo',
    ]);
    expect(tonoResultado('crit')).toBe('esperanza');
    expect(tonoResultado('successHope')).toBe('esperanza');
    expect(tonoResultado('successFear')).toBe('miedo');
    expect(tonoResultado('failFear')).toBe('miedo');
    expect(tonoResultado('success')).toBe('neutro');
    expect(etiquetaResultado(null)).toBe('sin resultado');
    expect(palabraSalud('fresh')).toBe('Intacto');
    expect(palabraSalud('hurt')).toBe('Herido');
    expect(palabraSalud('bloodied')).toBe('Malherido');
    expect(palabraSalud('nearly')).toBe('Casi cae');
  });

  test('las frases de tirada dual y de DJ cuentan dados, resultado y blancos', () => {
    const dual = {
      type: 'duality',
      characterId: 'pc1',
      kind: 'action',
      trait: 'agility',
      why: 'Saltar la grieta',
      hope: 8,
      fear: 7,
      hopeDie: 12,
      fearDie: 12,
      extra: null,
      parts: [],
      total: 17,
      difficulty: 14,
      outcome: 'successHope',
      targets: [{ id: 'a1', name: 'Bandido', hit: true }],
      damage: null,
      lines: [],
    } satisfies RollData;
    expect(fraseTiradaDual(dual, 'Kael')).toBe(
      'Kael tira Agilidad: 17, éxito con Esperanza',
    );
    const gm = {
      type: 'gm',
      attackerId: 'a1',
      attacker: 'Bandido',
      action: 'Cuchillo',
      dice: [18],
      d20: 18,
      bonus: 3,
      total: 21,
      targets: [{ id: 'pc1', name: 'Kael', evasion: 12, hit: true }],
      crit: false,
      damage: null,
      lines: [],
    } satisfies GmRollData;
    expect(fraseTiradaGm(gm)).toBe('Bandido ataca con Cuchillo: 21, acierta a Kael');
    const crit = { ...gm, d20: 20, total: 23, crit: true } satisfies GmRollData;
    expect(fraseTiradaGm(crit)).toContain('crítico');
  });

  test('modificador de tirada y experiencias sugeridas primero', () => {
    const pending = {
      trait: 'agility' as const,
      mods: [{ label: 'Agilidad', value: 2 }, { label: 'Bono', value: 1 }],
    };
    const mod = modificadorTirada(pending, makeSheet());
    expect(mod.etiqueta).toBe('Agilidad');
    expect(mod.base).toBe(2);
    expect(mod.extras).toEqual([{ label: 'Bono', value: 1 }]);
    expect(mod.total).toBe(3);
    const ordenadas = ordenarExperiencias(
      [
        { id: '1', name: 'Curiosa', value: 2 },
        { id: '2', name: 'Rastrear', value: 2 },
        { id: '3', name: 'Valiente', value: 2 },
      ],
      ['Rastrear', 'Valiente'],
    );
    expect(ordenadas.map((e) => e.name)).toEqual(['Rastrear', 'Valiente', 'Curiosa']);
  });
});

describe('alcance y blancos', () => {
  test('el rango ordena distancias y estar trabado cuenta como melee', () => {
    expect(dentroDeAlcance('melee', 'melee')).toBe(true);
    expect(dentroDeAlcance('melee', 'close')).toBe(false);
    expect(dentroDeAlcance('close', 'melee')).toBe(true);
    expect(dentroDeAlcance('close', 'close')).toBe(true);
    expect(dentroDeAlcance('close', 'far')).toBe(false);
    expect(dentroDeAlcance(undefined, 'veryFar')).toBe(true);

    const jefe = adv({ id: 'a1', name: 'Jefe', range: 'close', engaged: ['pc1'] });
    const lejano = adv({ id: 'a2', name: 'Arquera', range: 'far' });
    expect(rangoDeAdversario(jefe, 'pc1')).toBe('melee');
    expect(rangoDeAdversario(jefe, 'pc2')).toBe('close');
    expect(blancosDeAtaque('melee', 'pc1', [jefe, lejano])).toEqual(['a1']);
    expect(blancosDeAtaque('melee', 'pc2', [jefe, lejano])).toEqual([]);
    expect(blancosDeAtaque('far', 'pc2', [jefe, lejano])).toEqual(['a1', 'a2']);
  });
});

describe('orden de la mano', () => {
  const entrada = (clave: string, tipo: EntradaMano['tipo'], puede: boolean): EntradaMano => ({
    clave,
    tipo,
    nombre: clave,
    sub: '',
    texto: '',
    acciones: [],
    efectos: [],
    puede,
  });

  test('lo usable va primero y lo apagado al final, conservando el orden de cada grupo', () => {
    const apagadaA = entrada('arma-a', 'ataque', false);
    const util1 = entrada('carta-1', 'carta', true);
    const apagadaB = entrada('efecto-b', 'efecto', false);
    const util2 = entrada('objeto-2', 'objeto', true);
    const ordenadas = ordenarMano([apagadaA, util1, apagadaB, util2]);
    expect(ordenadas.map((item) => item.clave)).toEqual([
      'carta-1',
      'objeto-2',
      'arma-a',
      'efecto-b',
    ]);
  });

  test('fuera de combate esconde armas si hay otra cosa, en combate las conserva', () => {
    const arma = entrada('arma', 'ataque', false);
    const carta = entrada('carta', 'carta', true);
    expect(filtrarMano([arma, carta], false).map((item) => item.clave)).toEqual(['carta']);
    expect(filtrarMano([arma, carta], true).map((item) => item.clave)).toEqual(['arma', 'carta']);
    expect(filtrarMano([arma], false).map((item) => item.clave)).toEqual(['arma']);
  });
});

describe('mano y disponibilidad', () => {
  const ataque: Sheet['attacks'][number] = {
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

  test('ataque solo con blancos a alcance; sin blancos queda apagado y explica', () => {
    const enemigoCerca = adv({ id: 'a1', name: 'Bandido', engaged: ['pc1'] });
    const personaje = makeCharacter({ id: 'pc1', hope: 2 });
    const entrada = opcionesDeMano({
      personaje: { character: personaje, sheet: makeSheet({ attacks: [ataque] }) },
      personajes: [{ character: personaje, sheet: makeSheet({ attacks: [ataque] }) }],
      adversarios: [enemigoCerca],
      miedo: 2,
      ix: fakeIndex([]),
    }).find((e) => e.tipo === 'ataque');
    expect(entrada?.acciones[0]?.blancos).toEqual(['a1']);
    expect(entrada?.puede).toBe(true);
    expect(entrada?.acciones[0]?.textoBoton).toBe('Atacar');

    const lejano = adv({ id: 'a2', name: 'Arquera', range: 'far' });
    const sinBlancos = opcionesDeMano({
      personaje: { character: personaje, sheet: makeSheet({ attacks: [ataque] }) },
      personajes: [{ character: personaje, sheet: makeSheet({ attacks: [ataque] }) }],
      adversarios: [lejano],
      miedo: 2,
      ix: fakeIndex([]),
    }).find((e) => e.tipo === 'ataque');
    expect(sinBlancos?.puede).toBe(false);
    expect(sinBlancos?.motivo).toBe('Están lejos. Di cómo te acercas.');
  });

  test('cartas en mano, costos, usos, objetos, efectos y por qué no se pueden', () => {
    const lanzar = cardDef({
      id: 'c1',
      name: 'Lluvia de cuchillas',
      type: 'spell',
      domain: 'midnight',
      feature: {
        id: 'c1:f',
        name: 'Lluvia de cuchillas',
        nameEn: 'Knife Rain',
        text: 'Carta de prueba.',
        form: 'action',
        actions: [
          {
            id: 'act1',
            name: 'Lanzar',
            nameEn: 'Cast',
            kind: 'attack',
            form: 'action',
            costs: [{ res: 'hope', amount: '1' }],
            range: 'veryClose',
            target: 'any',
            roll: { type: 'spellcast' },
            damage: { formula: '(@prof)d8 + 2', types: ['magical'] },
          },
        ],
        effects: [],
      },
    });
    const gastar = cardDef({
      id: 'c2',
      name: 'Gastar mucho',
      feature: {
        id: 'c2:f',
        name: 'Gastar mucho',
        nameEn: 'Spend',
        text: 'Cuesta tres.',
        form: 'action',
        actions: [
          {
            id: 'act2',
            name: 'Gastar Esperanza',
            nameEn: 'Spend',
            kind: 'healing',
            form: 'action',
            costs: [{ res: 'hope', amount: '3' }],
            target: 'self',
          },
        ],
        effects: [],
      },
    });
    const rasgo: Feature = {
      id: 'f1',
      name: 'Marca',
      nameEn: 'Mark',
      text: 'Una vez por escena.',
      form: 'passive',
      actions: [
        {
          id: 'act3',
          name: 'Marcar',
          nameEn: 'Mark',
          kind: 'effect',
          form: 'action',
          costs: [],
          target: 'hostile',
          range: 'close',
          uses: { max: '1', per: 'scene' },
        },
      ],
      effects: [
        {
          id: 'ef1',
          name: 'Marca activa',
          nameEn: 'Active mark',
          always: false,
          toggle: true,
          text: 'Solo si estás concentrado.',
          costs: [{ res: 'hope', amount: '1' }],
          statuses: [],
          changes: [],
          when: [],
        },
      ],
    };
    const pocion = {
      id: 'itdef',
      name: 'Poción',
      text: 'Cura.',
      kind: 'consumable',
      actions: [
        {
          id: 'beber',
          name: 'Beber',
          kind: 'healing',
          form: 'action',
          costs: [{ res: 'quantity', amount: '1' }],
          target: 'self',
          resources: [{ res: 'hp', mode: 'restore', formula: '1d4' }],
        },
      ],
      effects: [],
    };
    const personaje = makeCharacter({
      id: 'pc1',
      hope: 1,
      cards: [{ id: 'c1', loadout: true }, { id: 'c2', loadout: true }, { id: 'vault', loadout: false }],
      used: { act3: 1 },
      items: [{ id: 'inv1', defId: 'itdef', name: 'Poción', qty: 1, note: '' }],
    });
    const entrada = makeSheet({
      attacks: [ataque],
      features: [
        {
          origin: 'class',
          sourceId: 'class',
          sourceName: 'Clase',
          feature: rasgo,
          usesLeft: { act3: 0 },
          tokens: null,
        },
      ],
    });
    const entradas = opcionesDeMano({
      personaje: { character: personaje, sheet: entrada },
      personajes: [{ character: personaje, sheet: entrada }],
      adversarios: [adv({ id: 'a1', name: 'Bandido', engaged: ['pc1'] })],
      miedo: 1,
      ix: fakeIndex([lanzar, gastar], { itdef: pocion }),
    });
    const carta = entradas.find((e) => e.clave === 'carta:c1');
    expect(carta?.dominio).toBe('midnight');
    expect(carta?.acciones[0]?.textoBoton).toBe('Atacar');
    expect(carta?.acciones[0]?.escalable).toBe(false);
    expect(carta?.acciones[0]?.blancos).toEqual(['a1']);

    const gastar3 = entradas.find((e) => e.clave === 'carta:c2');
    expect(gastar3?.acciones[0]?.textoBoton).toBe('Gastar 3 de Esperanza');
    expect(gastar3?.puede).toBe(false);
    expect(gastar3?.motivo).toContain('Esperanza');

    const marca = entradas.find((e) => e.clave === 'rasgo:f1');
    expect(marca?.acciones[0]?.puede).toBe(false);
    expect(marca?.acciones[0]?.motivo).toContain('No quedan usos');

    const objeto = entradas.find((e) => e.clave === 'objeto:inv1');
    expect(objeto?.acciones[0]?.textoBoton).toBe('Usar');
    expect(objeto?.puede).toBe(true);

    const efecto = entradas.find((e) => e.clave === 'efecto:ef1');
    expect(efecto?.efectos[0]?.encendido).toBe(false);
    expect(efecto?.puede).toBe(true);
    expect(efecto?.efectos[0]?.costes[0]?.texto).toBe('1 de Esperanza');

    const sinEsperanza = makeCharacter({ id: 'pc1', hope: 0 });
    const efectoMalo = opcionesDeMano({
      personaje: { character: sinEsperanza, sheet: makeSheet({ features: entrada.features }) },
      personajes: [{ character: sinEsperanza, sheet: makeSheet({ features: entrada.features }) }],
      adversarios: [],
      miedo: 0,
      ix: fakeIndex([]),
    }).find((e) => e.clave === 'efecto:ef1');
    expect(efectoMalo?.puede).toBe(false);
    expect(efectoMalo?.motivo).toContain('Esperanza');
  });

  test('carta de conjuro apagada en forma bestial y acción escalable', () => {
    const conjuro = cardDef({ id: 'c1', name: 'Conjuro', type: 'spell' });
    const escalable = cardDef({
      id: 'c2',
      name: 'Descarga',
      feature: {
        id: 'c2:f',
        name: 'Descarga',
        nameEn: 'Blast',
        text: 'Escala.',
        form: 'action',
        actions: [
          {
            id: 'act',
            name: 'Descarga',
            nameEn: 'Blast',
            kind: 'damage',
            form: 'action',
            costs: [{ res: 'hope', amount: '1', scalable: true }],
            target: 'any',
            range: 'close',
            damage: { formula: '(@scale)d6', types: ['magical'] },
          },
        ],
        effects: [],
      },
    });
    const personaje = makeCharacter({
      id: 'pc1',
      hope: 2,
      beastformId: 'lobo',
      cards: [{ id: 'c1', loadout: true }, { id: 'c2', loadout: true }],
    });
    const entradas = opcionesDeMano({
      personaje: { character: personaje, sheet: makeSheet() },
      personajes: [{ character: personaje, sheet: makeSheet() }],
      adversarios: [adv({ id: 'a1', name: 'Lobo', range: 'close' })],
      miedo: 0,
      ix: fakeIndex([conjuro, escalable]),
    });
    expect(entradas.find((e) => e.clave === 'carta:c1')?.puede).toBe(false);
    const descarga = entradas.find((e) => e.clave === 'carta:c2');
    expect(descarga?.acciones[0]?.escalable).toBe(true);
    expect(descarga?.acciones[0]?.maxEscala).toBe(2);
  });
});

describe('defensas, PV y descanso', () => {
  const pending: PendingDamage = {
    type: 'damage',
    id: 'd1',
    characterId: 'pc1',
    from: 'El ogro',
    amount: 9,
    types: ['physical'],
    direct: false,
    hp: 2,
    options: [
      { id: 'armor', label: 'Armadura', cost: { res: 'armor', amount: 1 }, steps: 1, max: 2 },
      { id: 'stress', label: 'Estrés', cost: { res: 'stress', amount: 1 }, steps: 1, max: 1 },
    ],
    callId: null,
  };

  test('PV resultantes con las funciones del motor', () => {
    expect(pvTrasDefensa(pending, {})).toBe(2);
    expect(pvTrasDefensa(pending, { armor: 1 })).toBe(1);
    expect(pvTrasDefensa(pending, { armor: 2 })).toBe(0);
    expect(pvTrasDefensa(pending, { armor: 1, stress: 1 })).toBe(0);
    expect(pvTrasDefensa(pending, {}, 1)).toBe(1);
    expect(pvConDefensa(pending, pending.options[0]!, 1)).toBe(1);
    expect(pvConDefensa(pending, pending.options[1]!, 1)).toBe(1);
    expect(costesDefensa(pending, { armor: 2, stress: 1 })).toEqual({ armor: 2, stress: 1, hope: 0 });
    expect(frasePvResultantes(1)).toBe('Marcarás 1 PV');
    expect(frasePvResultantes(0)).toBe('No marcarás PV');
  });


  test('propuesta de descanso llena todas las acciones en prioridad y sin repetir', () => {
    const propia = { character: makeCharacter({ id: 'ana', name: 'Ana', marks: { hp: 2, stress: 1, armor: 1 } }), sheet: makeSheet() };
    const mira = { character: makeCharacter({ id: 'mira', name: 'Mira', marks: { hp: 4, stress: 0, armor: 0 } }), sheet: makeSheet() };
    const nelo = { character: makeCharacter({ id: 'nelo', name: 'Nelo', marks: { hp: 1, stress: 0, armor: 2 } }), sheet: makeSheet() };
    expect(propuestaDescanso(propia, [propia, mira, nelo], 6)).toEqual([
      { move: 'wounds', targetId: 'ana' },
      { move: 'stress', targetId: 'ana' },
      { move: 'armor', targetId: 'ana' },
      { move: 'wounds', targetId: 'mira' },
      { move: 'armor', targetId: 'nelo' },
      { move: 'prepare' },
    ]);
    expect(propuestaDescanso(propia, [mira, nelo], 2)).toEqual([
      { move: 'wounds', targetId: 'ana' },
      { move: 'stress', targetId: 'ana' },
    ]);
    const sana = { character: makeCharacter({ id: 'sana', name: 'Sana' }), sheet: makeSheet() };
    expect(propuestaDescanso(sana, [sana], 2)).toEqual([{ move: 'prepare' }, { move: 'prepare' }]);
    const soloMira = { character: makeCharacter({ id: 'sana', name: 'Sana' }), sheet: makeSheet() };
    expect(propuestaDescanso(soloMira, [mira], 2)).toEqual([
      { move: 'wounds', targetId: 'mira' },
      { move: 'prepare' },
    ]);
  });

  test('frases y resúmenes de movimientos de descanso', () => {
    expect(textoMovimientoDescanso('wounds', 'short', 3)).toContain('1d4 + 2');
    expect(textoMovimientoDescanso('wounds', 'long', 3)).toBe('Cura todos los PV.');
    expect(textoMovimientoDescanso('project', 'long', 1)).toContain('cuenta');
    expect(textoMovimientoDescanso('other', 'short', 1)).toContain('algo');
    expect(
      resumenMovimientoDescanso({ move: 'wounds', targetId: 'pc2' }, (id) => (id === 'pc2' ? 'Bria' : id)),
    ).toBe('Curar heridas a Bria');
    expect(resumenMovimientoDescanso({ move: 'other', note: 'trance' }, () => 'x')).toBe(
      'Otra cosa: trance',
    );
  });
});

describe('Tirada en HTML', () => {
  const dual: RollData = {
    type: 'duality',
    characterId: 'pc1',
    kind: 'action',
    trait: 'agility',
    why: 'Saltar la grieta',
    hope: 7,
    fear: 10,
    hopeDie: 12,
    fearDie: 12,
    extra: null,
    parts: [
      { label: 'Agilidad', value: 2 },
      { label: 'Esperanza', value: 7 },
      { label: 'Miedo', value: 10 },
    ],
    total: 19,
    difficulty: 14,
    outcome: 'successHope',
    targets: [{ id: 'a1', name: 'Bandido', hit: true }],
    damage: {
      text: '2d8 + 2',
      dice: [
        { sides: 8, value: 5 },
        { sides: 8, value: 3 },
      ],
      flat: 2,
      critBonus: 0,
      total: 10,
      types: ['physical'],
    },
    lines: ['El golpe encuentra su marca.'],
  };

  test('muestra dados, frase, contra qué, blanco, daño y líneas', () => {
    const html = renderToStaticMarkup(createElement(Tirada, { data: dual, breve: true }));
    expect(html).toContain('tira Agilidad');
    expect(html).toContain('19');
    expect(html).toContain('éxito con Esperanza');
    expect(html).toContain('contra 14');
    expect(html).toContain('Acierta a Bandido');
    expect(html).toContain('10 físico');
    expect(html).toContain('El golpe encuentra su marca.');
    expect(html).toContain('aria-expanded="false"');
  });

  test('gmRoll usa d20 neutro, Evasión de cada blanco y crit', () => {
    const gm: GmRollData = {
      type: 'gm',
      attackerId: 'a1',
      attacker: 'Bandido',
      action: 'Cuchillo',
      dice: [20],
      d20: 20,
      bonus: 3,
      total: 23,
      targets: [{ id: 'pc1', name: 'Kael', evasion: 12, hit: true }],
      crit: true,
      damage: null,
      lines: ['Kael marca 2 PV'],
    };
    const html = renderToStaticMarkup(createElement(Tirada, { data: gm }));
    expect(html).toContain('data-tono="neutro"');
    expect(html).toContain('contra Evasión 12');
    expect(html).toContain('Crítico');
    expect(html).toContain('Kael marca 2 PV');
  });
});
