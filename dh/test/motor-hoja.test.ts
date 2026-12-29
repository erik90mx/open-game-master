import { describe, expect, test } from 'vitest';
import type {
  ActionDef,
  ContentPack,
  EffectDef,
  Feature,
} from '../src/shared/types.ts';
import { indexContent, mergeSpanish } from '../src/engine/content.ts';
import { bonusesFor, emptySheetVars, sheetOf, tierOf, varsOf } from '../src/engine/sheet.ts';
import { makeCharacter } from './personajes.ts';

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

function mkAction(partial: Partial<ActionDef> & Pick<ActionDef, 'id' | 'name'>): ActionDef {
  return {
    ...partial,
    id: partial.id,
    name: partial.name,
    nameEn: partial.nameEn ?? partial.name,
    kind: partial.kind ?? 'effect',
    form: partial.form ?? 'action',
    costs: partial.costs ?? [],
  };
}

function makePack(): ContentPack {
  const pairedEffect = mkEffect({
    id: 'paired-eff',
    name: 'Paired',
    changes: [{ key: 'damage.bonus', op: 'add', value: '@itemTier + 1' }],
    when: [{ type: 'weapon', which: 'primary' }],
  });

  const bareEffect = mkEffect({
    id: 'bare-eff',
    name: 'Bare Bones',
    armor: {
      max: '3 + @strength',
      major: '9 + (@tier - 1) * 2',
      severe: '19 + (@tier - 1) * 5 + max(0, (@tier - 2) * 2 )',
    },
    changes: [
      { key: 'advantageOn', op: 'add', value: 'Old advantage one' },
      { key: 'advantageOn', op: 'add', value: 'Old advantage two' },
    ],
  });

  const bareAction = mkAction({
    id: 'bare-act',
    name: 'Activar',
    text: 'Action EN',
    effects: ['bare-eff'],
  });

  const comparisonEffect = mkEffect({
    id: 'compare-eff',
    name: 'Al borde',
    changes: [{ key: 'evasion', op: 'add', value: '2' }],
    when: [{ type: 'compare', left: '@hpMarked', op: '>=', right: '3' }],
  });

  const spellCardFeature = mkFeature({
    id: 'spell-feat',
    name: 'Bola de fuego',
    effects: [
      mkEffect({
        id: 'spell-eff',
        name: 'Fuego',
        changes: [{ key: 'evasion', op: 'add', value: '5' }],
      }),
    ],
  });

  const resourceFeature = mkFeature({
    id: 'resource-feat',
    name: 'Foco',
    actions: [mkAction({ id: 'focus-act', name: 'Foco', uses: { max: '2', per: 'scene' } })],
    resource: { kind: 'tokens', max: '3', per: 'scene', refill: 'full' },
  });

  return {
    version: 'test',
    classes: [
      {
        id: 'cls',
        name: 'Guardián',
        nameEn: 'Guardian',
        text: 'Class EN',
        source: 'core',
        domains: ['valor', 'blade'],
        hp: 6,
        evasion: 9,
        hope: mkFeature({ id: 'cls-hope', name: 'Esperanza de clase' }),
        features: [
          mkFeature({ id: 'cls-feat', name: 'Rasgo de clase', text: 'Feature EN', questions: 'Question EN' }),
        ],
        subclasses: ['sub'],
        take: [],
        choiceA: [],
        choiceB: [],
        guide: {
          traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
          primary: null,
          secondary: null,
          armor: null,
        },
        questions: ['Q1', 'Q2'],
        connections: ['C1', 'C2'],
      },
      {
        id: 'cls2',
        name: 'Extra',
        nameEn: 'Extra',
        text: 'Extra class',
        source: 'core',
        domains: ['sage', 'arcana'],
        hp: 5,
        evasion: 11,
        hope: mkFeature({ id: 'extra-hope', name: 'Esperanza extra' }),
        features: [
          mkFeature({
            id: 'extra-feat',
            name: 'Rasgo extra',
            effects: [
              mkEffect({
                id: 'extra-eff',
                name: 'Rasgo extra activo',
                changes: [
                  { key: 'evasion', op: 'add', value: '1' },
                  { key: 'trait.knowledge', op: 'add', value: '1' },
                ],
              }),
            ],
          }),
        ],
        subclasses: ['sub2'],
        take: [],
        choiceA: [],
        choiceB: [],
        guide: {
          traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
          primary: null,
          secondary: null,
          armor: null,
        },
        questions: [],
        connections: [],
      },
    ],
    subclasses: [
      {
        id: 'sub',
        name: 'Subclase',
        nameEn: 'Subclass',
        text: '',
        source: 'core',
        classId: 'cls',
        cast: 'presence',
        foundation: [mkFeature({ id: 'sub-found', name: 'Fundamento' })],
        specialization: [],
        mastery: [],
      },
      {
        id: 'sub2',
        name: 'Subclase extra',
        nameEn: 'Extra subclass',
        text: '',
        source: 'core',
        classId: 'cls2',
        cast: 'instinct',
        foundation: [
          mkFeature({
            id: 'extra-sub-found',
            name: 'Fundamento extra',
            effects: [
              mkEffect({
                id: 'extra-sub-eff',
                name: 'Vida extra',
                changes: [{ key: 'hp.max', op: 'add', value: '2' }],
              }),
            ],
          }),
        ],
        specialization: [],
        mastery: [],
      },
    ],
    ancestries: [
      {
        id: 'anc0',
        name: 'Ancestría neutra',
        nameEn: 'Neutral ancestry',
        text: '',
        source: 'core',
        first: mkFeature({ id: 'anc0-first', name: 'Primero neutro' }),
        second: mkFeature({ id: 'anc0-second', name: 'Segundo neutro' }),
      },
      {
        id: 'anc1',
        name: 'Ancestría uno',
        nameEn: 'Ancestry one',
        text: '',
        source: 'core',
        first: mkFeature({
          id: 'anc1-first',
          name: 'Primero uno',
          effects: [
            mkEffect({
              id: 'anc1-first-eff',
              name: 'Agilidad ancestral',
              changes: [{ key: 'trait.agility', op: 'add', value: '1' }],
            }),
          ],
        }),
        second: mkFeature({
          id: 'anc1-second',
          name: 'Segundo uno',
          effects: [
            mkEffect({
              id: 'anc1-second-eff',
              name: 'Fuerza ancestral',
              changes: [{ key: 'trait.strength', op: 'add', value: '1' }],
            }),
          ],
        }),
      },
      {
        id: 'anc2',
        name: 'Ancestría dos',
        nameEn: 'Ancestry two',
        text: '',
        source: 'core',
        first: mkFeature({
          id: 'anc2-first',
          name: 'Primero dos',
          effects: [
            mkEffect({
              id: 'anc2-first-eff',
              name: 'Presencia ancestral',
              changes: [{ key: 'trait.presence', op: 'add', value: '1' }],
            }),
          ],
        }),
        second: mkFeature({
          id: 'anc2-second',
          name: 'Segundo dos',
          effects: [
            mkEffect({
              id: 'anc2-second-eff',
              name: 'Evasión ancestral',
              changes: [{ key: 'evasion', op: 'add', value: '1' }],
            }),
          ],
        }),
      },
    ],
    communities: [
      {
        id: 'comm',
        name: 'Comunidad',
        nameEn: 'Community',
        text: '',
        source: 'core',
        feature: mkFeature({ id: 'comm-feat', name: 'Rasgo de comunidad' }),
      },
    ],
    cards: [
      {
        id: 'bare',
        name: 'Huesos desnudos',
        nameEn: 'Bare Bones',
        text: 'Bare card',
        source: 'core',
        domain: 'valor',
        level: 1,
        recall: 0,
        type: 'ability',
        feature: mkFeature({
          id: 'bare-feat',
          name: 'Huesos desnudos',
          actions: [bareAction],
          effects: [bareEffect],
        }),
      },
      {
        id: 'spellcard',
        name: 'Bola de fuego',
        nameEn: 'Fireball',
        text: 'Spell card',
        source: 'core',
        domain: 'arcana',
        level: 1,
        recall: 1,
        type: 'spell',
        feature: spellCardFeature,
      },
      {
        id: 'compare-card',
        name: 'Al borde',
        nameEn: 'On the Brink',
        text: '',
        source: 'core',
        domain: 'valor',
        level: 1,
        recall: 0,
        type: 'ability',
        feature: mkFeature({
          id: 'compare-feat',
          name: 'Al borde',
          effects: [comparisonEffect],
        }),
      },
      {
        id: 'resource-card',
        name: 'Foco',
        nameEn: 'Focus',
        text: '',
        source: 'core',
        domain: 'sage',
        level: 1,
        recall: 0,
        type: 'ability',
        feature: resourceFeature,
      },
      {
        id: 'advantage-card',
        name: 'Ventaja',
        nameEn: 'Advantage',
        text: '',
        source: 'core',
        domain: 'valor',
        level: 1,
        recall: 0,
        type: 'ability',
        feature: mkFeature({
          id: 'adv-feat',
          name: 'Ventaja',
          effects: [
            mkEffect({
              id: 'adv-eff',
              name: 'Ventaja',
              text: 'Effect EN',
              changes: [
                { key: 'advantageOn', op: 'add', value: 'Old advantage one' },
                { key: 'advantageOn', op: 'add', value: 'Old advantage two' },
              ],
            }),
          ],
        }),
      },
    ],
    weapons: [
      {
        id: 'sword',
        name: 'Espada',
        nameEn: 'Sword',
        text: '',
        source: 'core',
        tier: 1,
        secondary: false,
        hands: 1,
        trait: 'agility',
        range: 'melee',
        damage: '(@prof)d10 + 3',
        types: ['physical'],
        features: [],
      },
      {
        id: 'paired',
        name: 'Daga secundaria',
        nameEn: 'Paired Dagger',
        text: '',
        source: 'core',
        tier: 2,
        secondary: true,
        hands: 1,
        trait: 'agility',
        range: 'melee',
        damage: '(@prof)d6 + 1',
        types: ['physical'],
        features: [
          mkFeature({
            id: 'paired-feat',
            name: 'Paired',
            actions: [mkAction({ id: 'paired-act', name: 'Paired', effects: ['paired-eff'] })],
            effects: [pairedEffect],
          }),
        ],
      },
      {
        id: 'greatsword',
        name: 'Espadón',
        nameEn: 'Greatsword',
        text: '',
        source: 'core',
        tier: 1,
        secondary: false,
        hands: 2,
        trait: 'strength',
        range: 'melee',
        damage: '(@prof)d12 + 4',
        types: ['physical'],
        features: [],
      },
      {
        id: 'magic-sword',
        name: 'Hoja mágica',
        nameEn: 'Magic Blade',
        text: '',
        source: 'core',
        tier: 1,
        secondary: false,
        hands: 1,
        trait: 'agility',
        range: 'melee',
        damage: '(@prof)d8',
        types: ['magical'],
        features: [],
      },
      {
        id: 'high-weapon',
        name: 'Arma mayor',
        nameEn: 'High Weapon',
        text: '',
        source: 'core',
        tier: 3,
        secondary: false,
        hands: 1,
        trait: 'agility',
        range: 'melee',
        damage: '(@prof)d8',
        types: ['physical'],
        features: [],
      },
    ],
    armors: [
      {
        id: 'chainmail',
        name: 'Cota de malla',
        nameEn: 'Chainmail Armor',
        text: '',
        source: 'core',
        tier: 1,
        score: 4,
        major: 7,
        severe: 15,
        features: [
          mkFeature({
            id: 'armor-feat',
            name: 'Pesada',
            actions: [mkAction({ id: 'armor-act', name: 'Pesada' })],
            effects: [
              mkEffect({
                id: 'armor-eff',
                name: 'Pesada',
                changes: [{ key: 'evasion', op: 'add', value: '-1' }],
              }),
            ],
          }),
        ],
      },
      {
        id: 'tower',
        name: 'Torre',
        nameEn: 'Tower',
        text: '',
        source: 'core',
        tier: 1,
        score: 15,
        major: 10,
        severe: 20,
        features: [],
      },
    ],
    items: [
      {
        id: 'item1',
        name: 'Objeto',
        nameEn: 'Item',
        text: '',
        source: 'core',
        kind: 'loot',
        actions: [mkAction({ id: 'item-act', name: 'Usar objeto', effects: ['item-eff'] })],
        effects: [
          mkEffect({
            id: 'item-eff',
            name: 'Efecto de objeto',
            text: 'Item effect EN',
          }),
        ],
      },
    ],
    beastforms: [
      {
        id: 'wolf',
        name: 'Lobo',
        nameEn: 'Wolf',
        text: 'Beast EN',
        source: 'core',
        tier: 1,
        examples: 'Wolf, dog',
        trait: 'strength',
        advantageOn: ['Track'],
        effects: [
          mkEffect({
            id: 'wolf-eff',
            name: 'Forma de lobo',
            changes: [
              { key: 'trait.strength', op: 'add', value: '2' },
              { key: 'evasion', op: 'add', value: '1' },
            ],
            attack: {
              name: 'Mordida',
              trait: 'strength',
              range: 'melee',
              damage: '(@prof)d8 + 2',
              types: ['physical'],
            },
          }),
        ],
        features: [mkFeature({ id: 'wolf-feat', name: 'Rasgo de lobo' })],
        special: 'normal',
      },
    ],
    transformations: [
      {
        id: 'trans',
        name: 'Transformación',
        nameEn: 'Transformation',
        text: '',
        source: 'core',
        questions: ['Trans question'],
        features: [mkFeature({ id: 'trans-feat', name: 'Rasgo de transformación' })],
      },
    ],
    adversaries: [
      {
        id: 'adv',
        name: 'Bandido',
        nameEn: 'Bandit',
        text: 'Enemy EN',
        source: 'core',
        tier: 1,
        type: 'standard',
        difficulty: 12,
        major: 7,
        severe: 12,
        hp: 3,
        stress: 2,
        attack: {
          name: 'Espada',
          bonus: 1,
          range: 'melee',
          damage: { formula: '1d6 + 1', types: ['physical'] },
        },
        experiences: [{ name: 'Robar', value: 2 }],
        resist: { physical: 'none', magical: 'none' },
        motives: 'Buscar oro',
        features: [],
        art: null,
      },
    ],
    environments: [
      {
        id: 'env',
        name: 'Bosque',
        nameEn: 'Forest',
        text: 'Environment EN',
        source: 'core',
        tier: 1,
        type: 'exploration',
        difficulty: null,
        impulses: 'Ocultar',
        adversaries: [],
        features: [mkFeature({ id: 'env-feat', name: 'Rasgo de entorno', questions: 'Environment question' })],
      },
    ],
  };
}

describe('índice de contenido y traducciones', () => {
  test('indexa definiciones y encuentra dueño y acciones', () => {
    const pack = makePack();
    const ix = indexContent(pack);
    expect(ix.cls('cls')).toBe(pack.classes[0]);
    expect(ix.subclass('sub')).toBe(pack.subclasses[0]);
    expect(ix.ancestry('anc1')).toBe(pack.ancestries.find((entry) => entry.id === 'anc1'));
    expect(ix.community('comm')).toBe(pack.communities[0]);
    expect(ix.card('bare')).toBe(pack.cards[0]);
    expect(ix.weapon('sword')).toBe(pack.weapons[0]);
    expect(ix.armor('chainmail')).toBe(pack.armors[0]);
    expect(ix.item('item1')).toBe(pack.items[0]);
    expect(ix.beastform('wolf')).toBe(pack.beastforms[0]);
    expect(ix.transformation('trans')).toBe(pack.transformations[0]);
    expect(ix.adversary('adv')).toBe(pack.adversaries[0]);
    expect(ix.environment('env')).toBe(pack.environments[0]);

    expect(ix.source('cls-feat')?.id).toBe('cls');
    expect(ix.source('bare-feat')?.id).toBe('bare');
    expect(ix.source('paired-feat')?.id).toBe('paired');
    expect(ix.source('no-existe')).toBeUndefined();

    expect(ix.action('bare', 'bare-act')).toMatchObject({
      feature: { id: 'bare-feat' },
      action: { id: 'bare-act' },
      effects: [{ id: 'bare-eff' }],
    });
    expect(ix.action('bare-feat', 'bare-act')?.action.id).toBe('bare-act');
    expect(ix.action('paired', 'paired-act')?.feature?.id).toBe('paired-feat');
    expect(ix.action('chainmail', 'armor-act')?.feature?.id).toBe('armor-feat');
    expect(ix.action('item1', 'item-act')).toMatchObject({
      feature: null,
      action: { id: 'item-act' },
      effects: [{ id: 'item-eff' }],
    });
    expect(ix.action('item1', 'no-existe')).toBeUndefined();
  });

  test('mergeSpanish traduce campos presentes y conserva el inglés faltante sin mutar base', () => {
    const pack = makePack();
    const snapshot = JSON.stringify(pack);
    const translated = mergeSpanish(pack, {
      cls: { name: 'Guardián ES', questions: ['P1'], connections: ['C1 ES'] },
      'cls-feat': { name: 'Rasgo ES', text: 'Texto ES' },
      'env-feat': { questions: 'Pregunta ES' },
      'item-act': { name: 'Usar ES', text: 'Acción ES' },
      'item-eff': { name: 'Efecto ES', text: 'Efecto texto ES' },
      'adv-eff': { name: 'Ventaja ES', text: 'Texto efecto ES', advantageOn: ['Nueva una', 'Nueva dos'] },
      adv: { name: 'Bandido ES', motives: 'Motivo ES', experiences: ['Robar ES'], attack: 'Espada ES' },
      wolf: { name: 'Lobo ES', examples: 'Lobo ES, perro', advantageOn: ['Rastrear ES'], text: 'Lobo texto' },
      env: { impulses: 'Impulso ES' },
    });

    expect(JSON.stringify(pack)).toBe(snapshot);
    const cls = translated.classes[0]!;
    expect(cls.name).toBe('Guardián ES');
    expect(cls.text).toBe('Class EN');
    expect(cls.questions).toEqual(['P1', 'Q2']);
    expect(cls.connections).toEqual(['C1 ES', 'C2']);

    const clsFeature = cls.features[0]!;
    expect(clsFeature.name).toBe('Rasgo ES');
    expect(clsFeature.text).toBe('Texto ES');
    expect(clsFeature.questions).toBe('Question EN');

    const env = translated.environments[0]!;
    expect(env.text).toBe('Environment EN');
    expect(env.impulses).toBe('Impulso ES');
    expect(env.features[0]!.questions).toBe('Pregunta ES');

    const item = translated.items[0]!;
    expect(item.actions[0]).toMatchObject({ name: 'Usar ES', text: 'Acción ES' });
    expect(item.effects[0]).toMatchObject({ name: 'Efecto ES', text: 'Efecto texto ES' });

    const advantageEffect = translated.cards.find((card) => card.id === 'advantage-card')!.feature.effects[0]!;
    expect(advantageEffect.name).toBe('Ventaja ES');
    expect(advantageEffect.text).toBe('Texto efecto ES');
    expect(advantageEffect.changes.map((change) => change.value)).toEqual(['Nueva una', 'Nueva dos']);
    expect(
      pack.cards.find((card) => card.id === 'advantage-card')!.feature.effects[0]!.changes[0]!.value,
    ).toBe('Old advantage one');

    const adv = translated.adversaries[0]!;
    expect(adv.name).toBe('Bandido ES');
    expect(adv.text).toBe('Enemy EN');
    expect(adv.motives).toBe('Motivo ES');
    expect(adv.experiences[0]).toEqual({ name: 'Robar ES', value: 2 });
    expect(adv.attack.name).toBe('Espada ES');

    const wolf = translated.beastforms[0]!;
    expect(wolf.name).toBe('Lobo ES');
    expect(wolf.examples).toBe('Lobo ES, perro');
    expect(wolf.advantageOn).toEqual(['Rastrear ES']);
    expect(wolf.text).toBe('Lobo texto');
  });
});

describe('hoja calculada', () => {
  test('tierOf y competencia por nivel', () => {
    expect([1, 2, 4, 5, 7, 8, 10].map(tierOf)).toEqual([1, 2, 2, 3, 3, 4, 4]);
    const pack = makePack();
    const ix = indexContent(pack);
    for (const [level, expected] of [
      [1, 1],
      [2, 2],
      [4, 2],
      [5, 3],
      [7, 3],
      [8, 4],
      [10, 4],
    ] as const) {
      const ch = makeCharacter({ level, classId: 'cls', subclassId: 'sub', ancestryId: 'anc1', communityId: 'comm' });
      const sheet = sheetOf(ch, ix);
      expect(sheet.tier).toBe(tierOf(level));
      expect(sheet.prof).toBe(expected);
    }
    const advanced = makeCharacter({
      level: 2,
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      bonus: { proficiency: 1 },
    });
    expect(sheetOf(advanced, ix).prof).toBe(3);
  });

  test('nivel 1 con cota de malla: umbrales 8/16 y Evasión −1', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      equip: { armor: 'chainmail' },
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.major).toBe(8);
    expect(sheet.severe).toBe(16);
    expect(sheet.evasion).toBe(8);
    expect(sheet.armorMax).toBe(4);
    expect(sheet.breakdown.major.reduce((sum, part) => sum + part.value, 0)).toBe(8);
    expect(sheet.breakdown.severe.reduce((sum, part) => sum + part.value, 0)).toBe(16);
  });

  test('sin armadura: umbrales Mayor = nivel y Grave = 2 × nivel', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({ classId: 'cls', subclassId: 'sub', ancestryId: 'anc1', communityId: 'comm' });
    const sheet = sheetOf(ch, ix);
    expect(sheet.armorMax).toBe(0);
    expect(sheet.major).toBe(1);
    expect(sheet.severe).toBe(2);
    expect(sheet.evasion).toBe(9);
  });

  test('Bare Bones con Fuerza 2 en rangos 1 y 3', () => {
    const ix = indexContent(makePack());
    const level1 = makeCharacter({
      level: 1,
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { strength: 2 },
      cards: [{ id: 'bare', loadout: true }],
    });
    const sheet1 = sheetOf(level1, ix);
    expect(sheet1.armorMax).toBe(5);
    expect(sheet1.major).toBe(10);
    expect(sheet1.severe).toBe(20);

    const level5 = makeCharacter({
      level: 5,
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { strength: 2 },
      cards: [{ id: 'bare', loadout: true }],
    });
    const sheet5 = sheetOf(level5, ix);
    expect(sheet5.tier).toBe(3);
    expect(sheet5.armorMax).toBe(5);
    expect(sheet5.major).toBe(18);
    expect(sheet5.severe).toBe(36);
  });

  test('dos armas con Paired: el bono usa el rango del arma secundaria y solo aplica a la principal', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { agility: 2 },
      equip: { primary: 'sword', secondary: 'paired' },
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.attacks.map((attack) => attack.slot)).toEqual(['primary', 'secondary', 'unarmed']);
    expect(sheet.attacks[0]!.damageText).toBe('1d10 + 3');

    const primary = bonusesFor(sheet, ch, ix, {
      kind: 'attack',
      trait: 'agility',
      weaponId: 'sword',
      types: ['physical'],
    });
    expect(primary.damage).toContainEqual({ label: 'Paired', formula: '2 + 1' });

    const secondary = bonusesFor(sheet, ch, ix, {
      kind: 'attack',
      trait: 'agility',
      weaponId: 'paired',
      types: ['physical'],
    });
    expect(secondary.damage).toEqual([]);
  });

  test('efecto temporal con @cast fijado por otro personaje', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { presence: 1 },
      effects: [
        {
          id: 'temp',
          name: 'Bendición',
          text: '',
          from: 'otro',
          duration: 'scene',
          changes: [
            { key: 'evasion', op: 'add', value: '@cast' },
            { key: 'damage.bonus', op: 'add', value: '@cast' },
          ],
          when: [],
          stacks: 1,
          vars: { cast: 4 },
        },
      ],
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.evasion).toBe(13);
    const bonuses = bonusesFor(sheet, ch, ix, {
      kind: 'attack',
      trait: 'presence',
      types: ['physical'],
    });
    expect(bonuses.damage).toContainEqual({ label: 'Bendición', formula: '4' });
  });

  test('forma bestial reemplaza armas y ataque, y avisa cartas spell', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      equip: { primary: 'sword' },
      cards: [{ id: 'spellcard', loadout: true }],
      beastformId: 'wolf',
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.traits.strength).toBe(2);
    expect(sheet.evasion).toBe(10);
    expect(sheet.attacks.map((attack) => attack.slot)).toEqual(['form']);
    expect(sheet.attacks[0]).toMatchObject({
      id: 'form',
      name: 'Mordida',
      trait: 'strength',
      range: 'melee',
      damage: '(@prof)d8 + 2',
      damageText: '1d8 + 2',
      types: ['physical'],
    });
    expect(sheet.advantageOn).toContain('Track');
    expect(sheet.warnings.some((warning) => warning.includes('Bola de fuego'))).toBe(true);
    expect(sheet.warnings.some((warning) => warning.includes('forma bestial'))).toBe(true);
    expect(sheet.features.some((entry) => entry.feature.id === 'spell-feat')).toBe(false);
  });

  test('multiclase suma rasgos de la clase extra, subclase y dominio', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      multiclass: { classId: 'cls2', subclassId: 'sub2', domain: 'sage', subclassLevel: 1 },
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.evasion).toBe(10);
    expect(sheet.traits.knowledge).toBe(1);
    expect(sheet.hpMax).toBe(8);
    expect(sheet.domains).toEqual(['valor', 'blade', 'sage']);
    expect(sheet.features).toContainEqual(expect.objectContaining({ origin: 'class', sourceId: 'cls2' }));
    expect(sheet.features).toContainEqual(expect.objectContaining({ origin: 'subclass', sourceId: 'sub2' }));
  });

  test('topes de 12, Esperanza mínima y bono Light in the Dark', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      bonus: { hp: 20, stress: 20 },
      scars: 7,
      equip: { armor: 'tower' },
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.hpMax).toBe(12);
    expect(sheet.stressMax).toBe(12);
    expect(sheet.armorMax).toBe(12);
    expect(sheet.hopeMax).toBe(0);

    const companion = {
      name: 'Lum',
      kind: 'Lobo',
      evasion: 10,
      stressMax: 3,
      stress: 0,
      die: 6 as const,
      range: 'melee' as const,
      attack: 'Mordida',
      types: ['physical' as const],
      experiences: [],
      upgrades: ['light' as const],
    };
    const withLight = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      companion,
    });
    expect(sheetOf(withLight, ix).hopeMax).toBe(7);
    expect(sheetOf(withLight, ix).attacks.map((attack) => attack.slot)).toContain('companion');
    expect(sheetOf(withLight, ix).attacks.find((attack) => attack.slot === 'companion')?.damageText).toBe(
      '1d6',
    );
  });

  test('mezcla de ascendencias: first de una y second de la otra', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc1',
      ancestryMixId: 'anc2',
      communityId: 'comm',
    });
    const sheet = sheetOf(ch, ix);
    expect(sheet.traits.agility).toBe(1);
    expect(sheet.evasion).toBe(10);
    expect(sheet.traits.strength).toBe(0);
    expect(sheet.traits.presence).toBe(0);
  });

  test('compare se prende al marcar suficientes PV', () => {
    const ix = indexContent(makePack());
    const base = {
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      cards: [{ id: 'compare-card', loadout: true }],
    };
    const low = sheetOf(makeCharacter({ ...base, marks: { hp: 2 } }), ix);
    expect(low.evasion).toBe(9);
    const high = sheetOf(makeCharacter({ ...base, marks: { hp: 3 } }), ix);
    expect(high.evasion).toBe(11);
  });

  test('features con usos y tokens, y avisos de equipo y cartas', () => {
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { agility: 1 },
      cards: [
        { id: 'resource-card', loadout: true },
        { id: 'bare', loadout: true },
        { id: 'compare-card', loadout: true },
        { id: 'advantage-card', loadout: true },
        { id: 'spellcard', loadout: true },
        { id: 'resource-card', loadout: true },
      ],
      used: { 'focus-act': 1 },
      tokens: { 'resource-feat': 2 },
      equip: { primary: 'greatsword', secondary: 'paired' },
    });
    const sheet = sheetOf(ch, ix);
    const resource = sheet.features.find((entry) => entry.feature.id === 'resource-feat');
    expect(resource?.usesLeft['focus-act']).toBe(1);
    expect(resource?.tokens).toEqual({ now: 2, max: 3 });
    expect(sheet.warnings.some((warning) => warning.includes('manos'))).toBe(true);
    expect(sheet.warnings.some((warning) => warning.includes('cartas'))).toBe(true);

    const noCast = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      multiclass: { classId: 'cls2', subclassId: 'sub2', domain: 'sage', subclassLevel: 1 },
      equip: { primary: 'magic-sword' },
    });
    // Subclase con lanzamiento: no debe avisar.
    expect(sheetOf(noCast, ix).warnings.some((warning) => warning.includes('mágica'))).toBe(false);
    const sub = makePack();
    sub.subclasses[0]!.cast = null;
    sub.subclasses[1]!.cast = null;
    const ixNoCast = indexContent(sub);
    const withNoCast = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      equip: { primary: 'magic-sword' },
    });
    expect(sheetOf(withNoCast, ixNoCast).warnings.some((warning) => warning.includes('mágica'))).toBe(true);

    const outOfTier = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      equip: { primary: 'high-weapon' },
    });
    expect(sheetOf(outOfTier, ix).warnings.some((warning) => warning.includes('rango mayor'))).toBe(true);
  });

  test('emptySheetVars y varsOf contienen las variables de la hoja', () => {
    const empty = emptySheetVars();
    expect(Object.keys(empty).length).toBeGreaterThan(20);
    expect(empty.prof).toBe(0);
    const ix = indexContent(makePack());
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { strength: 2, presence: 1 },
      marks: { hp: 2, stress: 1, armor: 1 },
      hope: 3,
    });
    const sheet = sheetOf(ch, ix);
    const vars = varsOf(ch, sheet);
    expect(vars.prof).toBe(sheet.prof);
    expect(vars.tier).toBe(sheet.tier);
    expect(vars.level).toBe(1);
    expect(vars.cast).toBe(1);
    expect(vars.strength).toBe(2);
    expect(vars.hpMax).toBe(sheet.hpMax);
    expect(vars.hpMarked).toBe(2);
    expect(vars.stressMarked).toBe(1);
    expect(vars.armorMarked).toBe(1);
    expect(vars.hope).toBe(3);
  });
});

describe('condiciones por clave y ajustes de hoja', () => {
  test('cada clave ignora condiciones que no le importan y defensa con damage usa hit', () => {
    const pack = makePack();
    pack.cards.push({
      id: 'cond-card',
      name: 'Condicional',
      nameEn: 'Conditional',
      text: '',
      source: 'core',
      domain: 'valor',
      level: 1,
      recall: 0,
      type: 'ability',
      feature: mkFeature({
        id: 'cond-feat',
        name: 'Condicional',
        effects: [
          mkEffect({
            id: 'cond-evasion',
            name: 'Evasión con arma',
            changes: [{ key: 'evasion', op: 'add', value: '1' }],
            when: [{ type: 'weapon', which: 'primary' }],
          }),
          mkEffect({
            id: 'cond-severity',
            name: 'Gravedad física',
            changes: [{ key: 'severity.down', op: 'add', value: '1' }],
            when: [{ type: 'damage', damage: 'physical' }],
          }),
          mkEffect({
            id: 'cond-roll',
            name: 'Bono de tirada',
            changes: [{ key: 'roll.bonus', op: 'add', value: '2' }],
            when: [{ type: 'damage', damage: 'magical' }],
          }),
          mkEffect({
            id: 'cond-damage',
            name: 'Daño con Esperanza',
            changes: [{ key: 'damage.bonus', op: 'add', value: '@strength' }],
            when: [{ type: 'duality', result: 'hope' }],
          }),
          mkEffect({
            id: 'cond-prof',
            name: 'Competencia con principal',
            changes: [{ key: 'proficiency', op: 'add', value: '1' }],
            when: [{ type: 'weapon', which: 'primary' }],
          }),
          mkEffect({
            id: 'cond-target',
            name: 'Perforar',
            changes: [
              { key: 'target.major', op: 'subtract', value: '2' },
              { key: 'target.severe', op: 'subtract', value: '2' },
              { key: 'anyDamageType', op: 'override', value: '1' },
            ],
          }),
          mkEffect({
            id: 'cond-rest',
            name: 'Descanso',
            changes: [
              { key: 'rest.shortLongMoves', op: 'add', value: '1' },
              { key: 'rest.shortMoves', op: 'subtract', value: '1' },
              { key: 'burden.ignore', op: 'override', value: '1' },
            ],
          }),
        ],
      }),
    });
    const ix = indexContent(pack);
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      traits: { strength: 2 },
      cards: [{ id: 'cond-card', loadout: true }],
      equip: { primary: 'greatsword', secondary: 'paired' },
    });
    const plain = sheetOf(ch, ix);
    expect(plain.evasion).toBe(10);
    expect(plain.severityDown).toBe(0);
    expect(plain.prof).toBe(1);
    expect(plain.restMoves).toEqual({ short: 1, long: 2, longInShort: 1 });
    expect(plain.warnings.some((warning) => warning.includes('manos'))).toBe(false);

    const physical = sheetOf(ch, ix, { types: ['physical'] });
    expect(physical.severityDown).toBe(1);
    const magical = sheetOf(ch, ix, { types: ['magical'] });
    expect(magical.severityDown).toBe(0);

    const primary = bonusesFor(plain, ch, ix, {
      kind: 'attack',
      trait: 'strength',
      weaponId: 'greatsword',
      types: ['physical'],
    });
    expect(primary.mods).toContainEqual({ label: 'Bono de tirada', value: 2 });
    expect(primary.damage).toContainEqual({ label: 'Daño con Esperanza', formula: '2' });
    expect(primary.prof).toBe(1);
    expect(primary.target).toEqual({ major: -2, severe: -2 });
    expect(primary.anyType).toBe(true);

    const secondary = bonusesFor(plain, ch, ix, {
      kind: 'attack',
      trait: 'agility',
      weaponId: 'paired',
      types: ['physical'],
    });
    expect(secondary.prof).toBe(0);
  });
});


describe('multiclase y lanzamiento', () => {
  test('multiclase no otorga Esperanza extra y elige el mayor rasgo de lanzamiento', () => {
    const pack = makePack();
    const extra = pack.classes.find((entry) => entry.id === 'cls2')!;
    extra.hope = mkFeature({
      id: 'extra-hope',
      name: 'Esperanza extra',
      effects: [
        mkEffect({
          id: 'extra-hope-eff',
          name: 'Esperanza extra',
          changes: [{ key: 'evasion', op: 'add', value: '99' }],
        }),
      ],
    });
    const ch = makeCharacter({
      classId: 'cls',
      subclassId: 'sub',
      ancestryId: 'anc0',
      communityId: 'comm',
      multiclass: { classId: 'cls2', subclassId: 'sub2', domain: 'sage', subclassLevel: 1 },
      traits: { presence: 1, instinct: 3 },
    });
    const ix = indexContent(pack);
    const sheet = sheetOf(ch, ix);
    expect(sheet.evasion).toBe(10);
    expect(sheet.cast).toEqual({ trait: 'instinct', value: 3 });
    expect(sheet.features.some((entry) => entry.feature.id === 'extra-hope')).toBe(false);
  });
});
