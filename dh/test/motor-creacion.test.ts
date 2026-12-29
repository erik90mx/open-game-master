import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type {
  Advance,
  Character,
  CharacterDraft,
  Companion,
  CompanionUpgrade,
  ContentPack,
  LevelRecord,
} from '../src/shared/types.ts';
import { TRAITS } from '../src/shared/types.ts';
import {
  TRAIT_SPREAD,
  applyLevel,
  autoLevel,
  createCharacter,
  defaultDraft,
  grantsCard,
  levelOptions,
  potionIds,
  validateDraft,
  validateLevel,
} from '../src/engine/build.ts';
import { indexContent } from '../src/engine/content.ts';
import { sheetOf } from '../src/engine/sheet.ts';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const basePath = join(rootDir, 'content', 'base.json');
const hasBase = existsSync(basePath);
const pack = (hasBase ? JSON.parse(readFileSync(basePath, 'utf8')) : undefined) as ContentPack | undefined;
const ix = pack ? indexContent(pack) : undefined;

const pickFirst = <T,>(list: T[]): T => list[0]!;

function makeIds(): () => string {
  let count = 0;
  return () => `id-${++count}`;
}

function pickForSubclass(subclassId: string) {
  return <T,>(list: T[]): T =>
    (list as unknown[]).includes(subclassId) ? (subclassId as T) : list[0]!;
}

function validDraft(classId: string, subclassId?: string): CharacterDraft {
  const d = defaultDraft(classId, ix!, subclassId ? pickForSubclass(subclassId) : pickFirst);
  d.name = 'Personaje de prueba';
  d.experiences = ['Valiente', 'Curioso'];
  return d;
}

function makeCharacterForSubclass(subclassId: string): Character {
  const subclass = ix!.subclass(subclassId)!;
  return createCharacter(
    validDraft(subclass.classId, subclassId),
    { id: `pc-${subclassId}`, userId: 'u', now: '2026-01-01T00:00:00.000Z', newId: makeIds() },
    ix!,
  );
}

function makeCharacter(classId = 'x'): Character {
  const cls = ix!.pack.classes.find((candidate) => candidate.nameEn === classId) ?? ix!.pack.classes[0]!;
  return createCharacter(
    validDraft(cls.id),
    { id: 'pc', userId: 'u', now: '2026-01-01T00:00:00.000Z', newId: makeIds() },
    ix!,
  );
}

function classByName(nameEn: string) {
  return ix!.pack.classes.find((cls) => cls.nameEn === nameEn)!;
}

function weaponByName(nameEn: string) {
  return ix!.pack.weapons.find((weapon) => weapon.nameEn === nameEn)!;
}

function armorWhere(predicate: (tier: number) => boolean) {
  return ix!.pack.armors.find((armor) => predicate(armor.tier))!;
}

function cardWhere(predicate: (card: ContentPack['cards'][number]) => boolean) {
  return ix!.pack.cards.find(predicate)!;
}

function withPending(ch: Character, count = 1): Character {
  return { ...structuredClone(ch), levelsPending: count };
}

function levelCardFor(ch: Character, targetLevel: number, ixIndex = ix!): string {
  const cls = ixIndex.cls(ch.classId)!;
  const owned = new Set(ch.cards.map((card) => card.id));
  const card = ixIndex.pack.cards.find(
    (candidate) =>
      !owned.has(candidate.id) &&
      cls.domains.includes(candidate.domain) &&
      candidate.level <= targetLevel,
  );
  if (!card) throw new Error('Sin carta de prueba');
  return card.id;
}

function validRecord(ch: Character, overrides: Partial<LevelRecord> = {}): LevelRecord {
  const target = ch.level + 1;
  const achievement = target === 2 || target === 5 || target === 8;
  return {
    level: target,
    advances: [
      { kind: 'hp', tier: 2 },
      { kind: 'evasion', tier: 2 },
    ],
    cardId: levelCardFor(ch, target),
    swap: null,
    newExperience: achievement
      ? { id: `exp-${target}`, name: `Nueva ${target}`, value: 2 }
      : null,
    companionUpgrade: null,
    ...overrides,
  };
}

function levelTo(classId: string, targetLevel: number): Character {
  let ch = makeCharacter(classId);
  let ids = makeIds();
  while (ch.level < targetLevel) {
    const pending = withPending(ch, 1);
    const rec = autoLevel(pending, ix!, pickFirst, ids);
    ch = applyLevel(pending, rec, ix!, ids);
  }
  return ch;
}

function levelSubclassTo(subclassId: string, targetLevel: number): Character {
  let ch = makeCharacterForSubclass(subclassId);
  const ids = makeIds();
  while (ch.level < targetLevel) {
    const pending = withPending(ch, 1);
    const rec = autoLevel(pending, ix!, pickFirst, ids);
    ch = applyLevel(pending, rec, ix!, ids);
  }
  return ch;
}

describe.skipIf(!hasBase)('creación de personajes', () => {
  test('constantes exportadas', () => {
    expect(TRAIT_SPREAD).toEqual([2, 1, 1, 0, 0, -1]);
    expect(potionIds(ix!)).toEqual(
      expect.arrayContaining([
        ix!.pack.items.find((item) => item.nameEn === 'Minor Health Potion')!.id,
        ix!.pack.items.find((item) => item.nameEn === 'Minor Stamina Potion')!.id,
      ]),
    );
    expect(potionIds(ix!)).toHaveLength(2);
  });

  test('las 13 clases: borrador válido, creación y hoja sin avisos', () => {
    for (const cls of ix!.pack.classes) {
      const draft = defaultDraft(cls.id, ix!, pickFirst);
      expect(draft.classId).toBe(cls.id);
      expect(draft.subclassId).toBe(cls.subclasses[0]);
      expect(Object.values(draft.traits).sort((a, b) => b - a)).toEqual([...TRAIT_SPREAD]);
      expect(draft.cardIds).toHaveLength(2);
      for (const cardId of draft.cardIds) {
        const card = ix!.card(cardId)!;
        expect(card.level).toBe(1);
        expect(cls.domains).toContain(card.domain);
        expect(card.feature.actions.length).toBeGreaterThan(0);
      }
      expect(draft.background.every((entry) => entry.a === '')).toBe(true);
      expect(draft.connections.every((entry) => entry.a === '')).toBe(true);
      expect(draft.experiences).toEqual(['', '']);
      expect(draft.name).toBe('');

      const complete: CharacterDraft = {
        ...draft,
        name: `Prueba ${cls.nameEn}`,
        experiences: ['Valiente', 'Curioso'],
      };
      expect(validateDraft(complete, ix!)).toEqual([]);
      const ch = createCharacter(
        complete,
        { id: `pc-${cls.id}`, userId: 'u', now: '2026-01-01T00:00:00.000Z', newId: makeIds() },
        ix!,
      );
      expect(ch.level).toBe(1);
      expect(ch.hope).toBe(2);
      expect(ch.levelsPending).toBe(0);
      expect(ch.gold).toEqual({ handfuls: 1, bags: 0, chests: 0 });
      expect(ch.cards).toHaveLength(2);
      expect(ch.cards.every((card) => card.loadout)).toBe(true);
      expect(ch.experiences).toHaveLength(2);
      expect(ch.experiences.every((experience) => experience.value === 2)).toBe(true);
      expect(ch.items.map((item) => item.defId)).toEqual(
        expect.arrayContaining([...cls.take, complete.potionId, complete.classItemId]),
      );
      for (const item of ch.items) {
        expect(item.name).toBe(ix!.item(item.defId!)?.name);
      }
      expect(sheetOf(ch, ix!).warnings).toEqual([]);
    }
  });

  test('compañero solo con la subclase que lo da', () => {
    const ranger = classByName('Ranger');
    const beast = defaultDraft(ranger.id, ix!, pickFirst);
    expect(ix!.subclass(beast.subclassId)!.foundation.some((f) => f.nameEn === 'Companion')).toBe(true);
    expect(beast.companion).not.toBeNull();
    const wayfinder = defaultDraft(ranger.id, ix!, (list) => list[1]!);
    expect(wayfinder.subclassId).toBe(ranger.subclasses[1]);
    expect(wayfinder.companion).toBeNull();
  });

  test('validateDraft rechaza cada regla con mensaje en español', () => {
    const assassin = classByName('Assassin');
    const base = () => structuredClone(validDraft(assassin.id));

    const badTraits = base();
    badTraits.traits.agility = 3;
    expect(validateDraft(badTraits, ix!).some((e) => e.field === 'traits' && /repartir/.test(e.message))).toBe(true);

    const badPrimaryTier = base();
    badPrimaryTier.primaryId = ix!.pack.weapons.find((w) => w.tier === 2 && !w.secondary)!.id;
    badPrimaryTier.secondaryId = null;
    expect(validateDraft(badPrimaryTier, ix!).some((e) => e.field === 'primaryId' && /rango 1/.test(e.message))).toBe(true);

    const secondaryWeapon = ix!.pack.weapons.find((w) => w.tier === 1 && w.secondary)!;
    const badPrimarySecondary = base();
    badPrimarySecondary.primaryId = secondaryWeapon.id;
    badPrimarySecondary.secondaryId = null;
    expect(validateDraft(badPrimarySecondary, ix!).some((e) => e.field === 'primaryId' && /secundaria/.test(e.message))).toBe(true);

    const twoHanded = ix!.pack.weapons.find((w) => w.tier === 1 && !w.secondary && w.hands === 2)!;
    const badTwoHanded = base();
    badTwoHanded.primaryId = twoHanded.id;
    badTwoHanded.secondaryId = secondaryWeapon.id;
    const twoHandedErrors = validateDraft(badTwoHanded, ix!);
    expect(twoHandedErrors.some((e) => /dos manos/.test(e.message))).toBe(true);
    expect(twoHandedErrors.some((e) => /más de dos manos/.test(e.message))).toBe(true);

    const oneHanded = ix!.pack.weapons.find((w) => w.tier === 1 && !w.secondary && w.hands === 1)!;
    const badHands = base();
    badHands.primaryId = oneHanded.id;
    badHands.secondaryId = twoHanded.id;
    expect(validateDraft(badHands, ix!).some((e) => /más de dos manos/.test(e.message))).toBe(true);

    const warrior = classByName('Warrior');
    const badMagic = structuredClone(validDraft(warrior.id));
    badMagic.primaryId = weaponByName('Brightsword').id;
    badMagic.secondaryId = null;
    expect(validateDraft(badMagic, ix!).some((e) => /mágica.*lanzamiento/.test(e.message))).toBe(true);

    const badArmor = base();
    badArmor.armorId = armorWhere((tier) => tier === 2).id;
    expect(validateDraft(badArmor, ix!).some((e) => e.field === 'armorId' && /rango 1/.test(e.message))).toBe(true);

    const duplicateCards = base();
    duplicateCards.cardIds = [duplicateCards.cardIds[0], duplicateCards.cardIds[0]];
    expect(validateDraft(duplicateCards, ix!).some((e) => /distintas/.test(e.message))).toBe(true);

    const highCard = base();
    highCard.cardIds[1] = cardWhere((c) => c.domain === assassin.domains[1] && c.level === 2).id;
    expect(validateDraft(highCard, ix!).some((e) => /nivel 1/.test(e.message))).toBe(true);

    const wrongDomainCard = base();
    wrongDomainCard.cardIds[1] = cardWhere(
      (c) => c.level === 1 && !assassin.domains.includes(c.domain),
    ).id;
    expect(validateDraft(wrongDomainCard, ix!).some((e) => /dominio de la clase/.test(e.message))).toBe(true);

    const emptyExp = base();
    emptyExp.experiences = ['', 'Curioso'];
    expect(validateDraft(emptyExp, ix!).some((e) => e.field === 'experiences' && /texto/.test(e.message))).toBe(true);

    const sameExp = base();
    sameExp.experiences = ['Valiente', 'valiente'];
    expect(validateDraft(sameExp, ix!).some((e) => /distintas/.test(e.message))).toBe(true);

    const longExp = base();
    longExp.experiences = ['x'.repeat(61), 'Curioso'];
    expect(validateDraft(longExp, ix!).some((e) => /60/.test(e.message))).toBe(true);

    const emptyName = base();
    emptyName.name = '   ';
    expect(validateDraft(emptyName, ix!).some((e) => e.field === 'name' && /1 y 40/.test(e.message))).toBe(true);

    const longName = base();
    longName.name = 'x'.repeat(41);
    expect(validateDraft(longName, ix!).some((e) => /40/.test(e.message))).toBe(true);

    const badSubclass = base();
    const bard = classByName('Bard');
    badSubclass.subclassId = bard.subclasses[0]!;
    expect(validateDraft(badSubclass, ix!).some((e) => e.field === 'subclassId' && /clase/.test(e.message))).toBe(true);

    const badPotion = base();
    badPotion.potionId = badPotion.classItemId;
    expect(validateDraft(badPotion, ix!).some((e) => e.field === 'potionId' && /pociones/.test(e.message))).toBe(true);

    const badItem = base();
    badItem.classItemId = badItem.potionId;
    expect(validateDraft(badItem, ix!).some((e) => e.field === 'classItemId' && /objetos/.test(e.message))).toBe(true);

    const badMix = base();
    badMix.ancestryMixId = badMix.ancestryId;
    expect(validateDraft(badMix, ix!).some((e) => e.field === 'ancestryMixId' && /distintas/.test(e.message))).toBe(true);

    const goodMix = base();
    goodMix.ancestryMixId =
      ix!.pack.ancestries.find((ancestry) => ancestry.id !== goodMix.ancestryId)!.id;
    expect(validateDraft(goodMix, ix!)).toEqual([]);
  });

  test('createCharacter lanza RuleError con el primer problema', () => {
    const d = validDraft(classByName('Assassin').id);
    d.name = '';
    expect(() =>
      createCharacter(d, { id: 'id', userId: 'u', now: 'now', newId: makeIds() }, ix!),
    ).toThrowError(/nombre/);
  });

  test('las 13 clases suben del 1 al 10 con autoLevel y la hoja respeta topes', () => {
    for (const cls of ix!.pack.classes) {
      let ch = makeCharacter(cls.id);
      const newId = makeIds();
      for (let target = 2; target <= 10; target += 1) {
        const pending = withPending(ch, 1);
        const rec = autoLevel(pending, ix!, pickFirst, newId);
        expect(rec.level).toBe(target);
        ch = applyLevel(pending, rec, ix!, newId);
        expect(ch.level).toBe(target);
        expect(ch.levels).toHaveLength(target - 1);
        expect(ch.levelsPending).toBe(0);
        const sheet = sheetOf(ch, ix!);
        expect(sheet.hpMax).toBeLessThanOrEqual(12);
        expect(sheet.stressMax).toBeLessThanOrEqual(12);
        expect(sheet.armorMax).toBeLessThanOrEqual(12);
        expect(sheet.warnings).toEqual([]);
        const hand = ch.cards.filter((card) => card.loadout).length;
        expect(hand).toBeLessThanOrEqual(5);
        expect(hand).toBeLessThanOrEqual(sheet.loadoutMax);
      }
      expect(ch.experiences.length).toBeGreaterThanOrEqual(5);
      if (ch.companion) {
        expect(ch.companion.upgrades).toHaveLength(12);
        expect(ch.companion.experiences).toHaveLength(5);
      }
    }
  });

  test('grantsCard identifica a la Escuela del Saber en sus tres escalones', () => {
    const school = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of Knowledge')!;
    const other = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of War')!;
    expect(grantsCard(school, 1)).toBe(true);
    expect(grantsCard(school, 2)).toBe(true);
    expect(grantsCard(school, 3)).toBe(true);
    expect(grantsCard(other, 1)).toBe(false);
    expect(grantsCard(other, 2)).toBe(false);
    expect(grantsCard(other, 3)).toBe(false);
    expect(grantsCard(undefined, 1)).toBe(false);
  });

  test('carta extra de la Escuela del Saber al crear', () => {
    const wizard = classByName('Wizard');
    const school = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of Knowledge')!;
    const war = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of War')!;
    const d = validDraft(wizard.id, school.id);
    expect(d.extraCardId).toBeTruthy();
    const extra = ix!.card(d.extraCardId!)!;
    expect(extra.level).toBe(1);
    expect(wizard.domains).toContain(extra.domain);
    expect(d.cardIds).not.toContain(extra.id);
    expect(validateDraft(d, ix!)).toEqual([]);
    const ch = createCharacter(
      d,
      { id: 'school', userId: 'u', now: 'now', newId: makeIds() },
      ix!,
    );
    expect(ch.cards).toHaveLength(3);
    expect(ch.cards.every((card) => card.loadout)).toBe(true);

    const warDraft = validDraft(wizard.id, war.id);
    expect(warDraft.extraCardId ?? null).toBeNull();

    const missing = structuredClone(d);
    delete missing.extraCardId;
    expect(
      validateDraft(missing, ix!).some((e) => e.field === 'extraCardId' && /regala/.test(e.message)),
    ).toBe(true);

    const duplicate = structuredClone(d);
    duplicate.extraCardId = duplicate.cardIds[0];
    expect(
      validateDraft(duplicate, ix!).some((e) => e.field === 'extraCardId' && /distinta/.test(e.message)),
    ).toBe(true);

    const high = structuredClone(d);
    high.extraCardId = cardWhere(
      (card) => card.domain === wizard.domains[0] && card.level === 2,
    ).id;
    expect(
      validateDraft(high, ix!).some((e) => e.field === 'extraCardId' && /nivel 1/.test(e.message)),
    ).toBe(true);

    const wrongDomain = structuredClone(d);
    wrongDomain.extraCardId = cardWhere(
      (card) => card.level === 1 && !wizard.domains.includes(card.domain),
    ).id;
    expect(
      validateDraft(wrongDomain, ix!).some((e) => e.field === 'extraCardId' && /dominio/.test(e.message)),
    ).toBe(true);

    const forbidden = structuredClone(warDraft);
    forbidden.extraCardId = d.extraCardId;
    expect(
      validateDraft(forbidden, ix!).some((e) => e.field === 'extraCardId' && /no regala/.test(e.message)),
    ).toBe(true);
  });

  test('las 26 subclases crean y suben del 1 al 10 con autoLevel', () => {
    const school = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of Knowledge')!;
    const beastbound = ix!.pack.subclasses.find((sub) => sub.nameEn === 'Beastbound')!;
    for (const sub of ix!.pack.subclasses) {
      const d = defaultDraft(sub.classId, ix!, pickForSubclass(sub.id));
      d.name = `Prueba ${sub.nameEn}`;
      d.experiences = ['Valiente', 'Curioso'];
      expect(validateDraft(d, ix!)).toEqual([]);
      const ch = createCharacter(
        d,
        { id: `pc-${sub.id}`, userId: 'u', now: 'now', newId: makeIds() },
        ix!,
      );
      expect(ch.cards).toHaveLength(grantsCard(sub, 1) ? 3 : 2);
      expect(sheetOf(ch, ix!).warnings).toEqual([]);

      let current = ch;
      const ids = makeIds();
      for (let target = 2; target <= 10; target += 1) {
        const pending = withPending(current, 1);
        const rec = autoLevel(pending, ix!, pickFirst, ids);
        expect(ix!.card(rec.cardId)!.level).toBeLessThanOrEqual(target);
        for (const advance of rec.advances) {
          if (advance.cardId) {
            expect(ix!.card(advance.cardId)!.level).toBeLessThanOrEqual(target);
          }
        }
        if (target === 5 && grantsCard(sub, 2)) {
          expect(rec.advances.find((advance) => advance.kind === 'subclass')?.cardId).toBeTruthy();
        }
        if (target === 8 && grantsCard(sub, 3)) {
          expect(rec.advances.find((advance) => advance.kind === 'subclass')?.cardId).toBeTruthy();
        }
        if (target === 5) {
          const expert = sub.specialization.some((feature) => feature.nameEn === 'Expert Training');
          expect(rec.companionExtra?.length ?? 0).toBe(expert ? 1 : 0);
        }
        if (target === 8) {
          const advanced = sub.mastery.some((feature) => feature.nameEn === 'Advanced Training');
          expect(rec.companionExtra?.length ?? 0).toBe(advanced ? 2 : 0);
        }
        current = applyLevel(pending, rec, ix!, ids);
        expect(current.level).toBe(target);
        const sheet = sheetOf(current, ix!);
        expect(sheet.hpMax).toBeLessThanOrEqual(12);
        expect(sheet.stressMax).toBeLessThanOrEqual(12);
        expect(sheet.armorMax).toBeLessThanOrEqual(12);
        expect(sheet.warnings).toEqual([]);
        const hand = current.cards.filter((card) => card.loadout).length;
        expect(hand).toBeLessThanOrEqual(5);
      }
      if (sub.id === school.id) {
        expect(
          current.levels.filter((record) =>
            record.advances.some((advance) => advance.kind === 'subclass' && advance.cardId),
          ),
        ).toHaveLength(2);
      }
      if (sub.id === beastbound.id) {
        expect(current.companion!.experiences).toHaveLength(5);
        expect(current.companion!.upgrades).toHaveLength(12);
        const upgrades = current.companion!.upgrades;
        for (const upgrade of [
          'intelligent',
          'light',
          'comfort',
          'armored',
          'resilient',
          'bonded',
          'aware',
        ] as const) {
          expect(upgrades.filter((item) => item === upgrade).length).toBeLessThanOrEqual(
            upgrade === 'light' || upgrade === 'comfort' || upgrade === 'armored' || upgrade === 'bonded'
              ? 1
              : 3,
          );
        }
        expect(
          upgrades.filter((item) => item === 'viciousDie' || item === 'viciousRange').length,
        ).toBeLessThanOrEqual(3);
      }
    }
  });

});

describe.skipIf(!hasBase)('subida de nivel', () => {
  test('levelOptions muestra casillas por rango, usadas y bloqueos', () => {
    const ch = makeCharacter('Assassin');
    const options = levelOptions(ch, ix!);
    expect(options.level).toBe(2);
    expect(options.tier).toBe(2);
    expect(options.achievement).toBe(true);
    const traits = options.slots.find((slot) => slot.tier === 2 && slot.kind === 'traits')!;
    expect(traits.total).toBe(3);
    expect(traits.used).toBe(0);
    expect(traits.cost).toBe(1);
    expect(traits.blocked).toBe('');
    expect(options.slots.some((slot) => slot.kind === 'multiclass')).toBe(false);

    const ranger = makeCharacter('Ranger');
    expect(levelOptions(ranger, ix!).companion).toHaveLength(9);

    const level5 = levelTo('Assassin', 4);
    const at5 = levelOptions(level5, ix!);
    expect(at5.level).toBe(5);
    expect(at5.tier).toBe(3);
    expect(at5.slots.some((slot) => slot.tier === 2 && slot.kind === 'traits')).toBe(true);
    expect(at5.slots.find((slot) => slot.tier === 3 && slot.kind === 'proficiency')!.cost).toBe(2);
  });

  test('sin niveles pendientes, applyLevel lanza RuleError', () => {
    const ch = makeCharacter('Assassin');
    const rec = autoLevel(ch, ix!, pickFirst, makeIds());
    expect(() => applyLevel(ch, rec, ix!, makeIds())).toThrowError(/pendientes/);
  });

  test('el nivel del registro debe ser el siguiente', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const rec = validRecord(ch, { level: 3 });
    expect(() => validateLevel(ch, rec, ix!)).toThrowError(/nivel siguiente/);
  });

  test('hay que gastar exactamente dos avances y los de costo doble gastan los dos', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const one = validRecord(ch, { advances: [{ kind: 'hp', tier: 2 }] });
    expect(() => validateLevel(ch, one, ix!)).toThrowError(/dos avances/);
    const three = validRecord(ch, {
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(ch, three, ix!)).toThrowError(/dos avances/);
    const profAt2 = validRecord(ch, { advances: [{ kind: 'proficiency', tier: 2 }] });
    expect(() => validateLevel(ch, profAt2, ix!)).toThrowError(/rango 2/);
  });

  test('no se pueden usar casillas de un rango futuro ni agotar las de un rango', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const future = validRecord(ch, {
      advances: [
        { kind: 'hp', tier: 3 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(ch, future, ix!)).toThrowError(/rango que aún no alcanzas/);

    const traitsAdvances: Advance[] = [2, 3, 4].map((index) => ({
      kind: 'traits',
      tier: 2,
      traits: [TRAITS[(index * 2) % 6]!, TRAITS[((index * 2) + 1) % 6]!],
    }));
    const custom = structuredClone(makeCharacter('Assassin'));
    custom.level = 4;
    custom.subclassLevel = 1;
    custom.traitMarks = [...TRAITS];
    custom.levels = [
      {
        level: 2,
        advances: traitsAdvances,
        cardId: custom.cards[0]!.id,
        swap: null,
        newExperience: { id: 'e2', name: 'Uno', value: 2 },
        companionUpgrade: null,
      },
    ];
    const exhausted = validRecord(custom, {
      advances: [
        {
          kind: 'traits',
          tier: 2,
          traits: [TRAITS[0]!, TRAITS[1]!],
        },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(custom, exhausted, ix!)).toThrowError(/No quedan casillas|Ya no quedan casillas/);
  });

  test('se puede gastar en un rango anterior', () => {
    const ch = levelTo('Assassin', 4);
    const pending = withPending(ch, 1);
    const rec = validRecord(pending, {
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'evasion', tier: 3 },
      ],
      cardId: levelCardFor(pending, 5),
    });
    validateLevel(pending, rec, ix!);
    const next = applyLevel(pending, rec, ix!, makeIds());
    expect(next.bonus.hp).toBe(pending.bonus.hp + 1);
    expect(next.level).toBe(5);
  });

  test('Competencia: logro por nivel en la hoja y bonus solo por avance', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const rec = autoLevel(ch, ix!, pickFirst, makeIds());
    const next = applyLevel(ch, rec, ix!, makeIds());
    expect(next.bonus.proficiency).toBe(0);
    expect(sheetOf(next, ix!).prof).toBe(2);
    expect(sheetOf(next, ix!).breakdown.prof.some((part) => /Hitos/.test(part.label))).toBe(true);

    const at5 = levelTo('Assassin', 4);
    const pending = withPending(at5, 1);
    const profRec = validRecord(pending, {
      advances: [{ kind: 'proficiency', tier: 3 }],
      cardId: levelCardFor(pending, 5),
    });
    const withProf = applyLevel(pending, profRec, ix!, makeIds());
    expect(withProf.bonus.proficiency).toBe(1);
    expect(sheetOf(withProf, ix!).prof).toBe(1 + 2 + 1);
  });

  test('subclase y multiclase se excluyen en el mismo rango y multiclase es una vez en la vida', () => {
    const wizard = classByName('Wizard');
    const at5 = levelTo('Assassin', 4);
    const pending = withPending(at5, 1);
    const multiclassAdvance: Advance = {
      kind: 'multiclass',
      tier: 3,
      classId: wizard.id,
      subclassId: wizard.subclasses[0]!,
      domain: wizard.domains[0]!,
    };
    const rec = validRecord(pending, {
      advances: [multiclassAdvance],
      cardId: levelCardFor(pending, 5),
    });
    validateLevel(pending, rec, ix!);
    const multi = applyLevel(pending, rec, ix!, makeIds());
    expect(multi.multiclass).toEqual({
      classId: wizard.id,
      subclassId: wizard.subclasses[0]!,
      domain: wizard.domains[0]!,
      subclassLevel: 1,
    });
    expect(sheetOf(multi, ix!).domains).toContain(wizard.domains[0]!);

    const nextPending = withPending(multi, 1);
    const subclassRec = validRecord(nextPending, {
      advances: [
        { kind: 'subclass', tier: 3, subclassId: nextPending.subclassId },
        { kind: 'hp', tier: 3 },
      ],
      cardId: levelCardFor(nextPending, 6),
    });
    expect(() => validateLevel(nextPending, subclassRec, ix!)).toThrowError(/no caben en el mismo rango/);

    const later = withPending({ ...structuredClone(multi), level: 7 }, 1);
    const secondMulti = validRecord(later, {
      advances: [
        {
          ...multiclassAdvance,
          tier: 4,
          classId: classByName('Bard').id,
          subclassId: classByName('Bard').subclasses[0]!,
          domain: classByName('Bard').domains[0]!,
        },
      ],
      cardId: levelCardFor(later, 8),
    });
    expect(() => validateLevel(later, secondMulti, ix!)).toThrowError(/una vez/);

    const subclassAt2 = withPending(makeCharacter('Assassin'), 1);
    const subRec = validRecord(subclassAt2, {
      advances: [
        { kind: 'subclass', tier: 2, subclassId: subclassAt2.subclassId },
        { kind: 'hp', tier: 2 },
      ],
      cardId: levelCardFor(subclassAt2, 2),
    });
    expect(() => validateLevel(subclassAt2, subRec, ix!)).toThrowError(/rango 2/);
  });

  test('borrar traitMarks en 5 y 8', () => {
    const at4 = levelTo('Assassin', 4);
    at4.traitMarks = ['agility', 'strength'];
    const pending5 = withPending(at4, 1);
    const rec5 = validRecord(pending5, {
      advances: [
        { kind: 'traits', tier: 3, traits: ['finesse', 'presence'] },
        { kind: 'hp', tier: 3 },
      ],
      cardId: levelCardFor(pending5, 5),
    });
    const at5 = applyLevel(pending5, rec5, ix!, makeIds());
    expect(at5.traitMarks).toEqual(['finesse', 'presence']);
    expect(at5.traits.finesse).toBe(pending5.traits.finesse + 1);
    expect(at5.traits.presence).toBe(pending5.traits.presence + 1);

    at5.traitMarks = ['agility', 'strength', 'finesse', 'presence'];
    const pending8 = withPending({ ...structuredClone(at5), level: 7 }, 1);
    const rec8 = validRecord(pending8, {
      advances: [
        { kind: 'traits', tier: 4, traits: ['agility', 'knowledge'] },
        { kind: 'evasion', tier: 4 },
      ],
      cardId: levelCardFor(pending8, 8),
    });
    const at8 = applyLevel(pending8, rec8, ix!, makeIds());
    expect(at8.traitMarks).toEqual(['agility', 'knowledge']);
  });

  test('nueva Experiencia y logros en 2, 5 y 8', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const missing = validRecord(ch, { newExperience: null });
    expect(() => validateLevel(ch, missing, ix!)).toThrowError(/nueva Experiencia/);

    const wrongValue = validRecord(ch, {
      newExperience: { id: 'e', name: 'Nueva', value: 3 },
    });
    expect(() => validateLevel(ch, wrongValue, ix!)).toThrowError(/\+2/);

    const level3 = withPending({ ...structuredClone(levelTo('Assassin', 2)), level: 2 }, 1);
    const extraExp = validRecord(level3, {
      newExperience: { id: 'e', name: 'Sobra', value: 2 },
    });
    expect(() => validateLevel(level3, extraExp, ix!)).toThrowError(/niveles 2, 5 y 8/);

    const rec = validRecord(ch);
    const next = applyLevel(ch, rec, ix!, makeIds());
    expect(next.experiences).toHaveLength(3);
    expect(next.experiences[2]!.value).toBe(2);
    expect(next.experiences[2]!.name).toBe('Nueva 2');
  });

  test('carta del nivel obligatoria, dominio, nivel y duplicados', () => {
    const ch = withPending(makeCharacter('Assassin'));
    expect(() => validateLevel(ch, validRecord(ch, { cardId: '' }), ix!)).toThrowError(/carta de dominio/);

    const assassin = classByName('Assassin');
    const high = cardWhere(
      (card) => assassin.domains.includes(card.domain) && card.level === 3 && !ch.cards.some((c) => c.id === card.id),
    );
    expect(() => validateLevel(ch, validRecord(ch, { cardId: high.id }), ix!)).toThrowError(/nivel mayor/);

    const wrongDomain = cardWhere(
      (card) => card.level === 1 && !assassin.domains.includes(card.domain),
    );
    expect(() => validateLevel(ch, validRecord(ch, { cardId: wrongDomain.id }), ix!)).toThrowError(
      /dominio de tu clase/,
    );

    expect(() => validateLevel(ch, validRecord(ch, { cardId: ch.cards[0]!.id }), ix!)).toThrowError(
      /Ya tienes/,
    );
  });

  test('cambio de carta respeta propiedad y nivel', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const assassin = classByName('Assassin');
    const out = ch.cards[0]!;
    const newCardId = levelCardFor(ch, 2);
    const incoming = cardWhere(
      (card) =>
        card.level === 1 &&
        assassin.domains.includes(card.domain) &&
        !ch.cards.some((owned) => owned.id === card.id) &&
        card.id !== newCardId,
    );
    const rec = validRecord(ch, {
      cardId: newCardId,
      swap: { out: out.id, in: incoming.id },
    });
    validateLevel(ch, rec, ix!);
    const next = applyLevel(ch, rec, ix!, makeIds());
    expect(next.cards.some((card) => card.id === incoming.id && card.loadout)).toBe(true);
    expect(next.cards.some((card) => card.id === out.id)).toBe(false);

    const notOwned = validRecord(ch, {
      cardId: newCardId,
      swap: { out: 'no-es-mia', in: incoming.id },
    });
    expect(() => validateLevel(ch, notOwned, ix!)).toThrowError(/no es tuya/);

    const tooHigh = cardWhere(
      (card) =>
        card.level === 2 &&
        assassin.domains.includes(card.domain) &&
        !ch.cards.some((owned) => owned.id === card.id),
    );
    const badSwap = validRecord(ch, {
      cardId: newCardId,
      swap: { out: out.id, in: tooHigh.id },
    });
    expect(() => validateLevel(ch, badSwap, ix!)).toThrowError(/igual o menor/);
  });

  test('avance card topa por el nivel nuevo y el tope del rango de la casilla', () => {
    const wizard = classByName('Wizard');
    const ch = withPending(makeCharacter('Wizard'));
    const lvl2 = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 2 &&
        !ch.cards.some((owned) => owned.id === card.id),
    );
    const good = validRecord(ch, {
      cardId: levelCardFor(ch, 2),
      advances: [
        { kind: 'card', tier: 2, cardId: lvl2.id },
        { kind: 'hp', tier: 2 },
      ],
    });
    validateLevel(ch, good, ix!);

    const lvl3 = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 3 &&
        !ch.cards.some((owned) => owned.id === card.id),
    );
    const bad2 = validRecord(ch, {
      cardId: levelCardFor(ch, 2),
      advances: [
        { kind: 'card', tier: 2, cardId: lvl3.id },
        { kind: 'hp', tier: 2 },
      ],
    });
    expect(() => validateLevel(ch, bad2, ix!)).toThrowError(/nivel 2/);

    const at4 = levelTo('Wizard', 4);
    const pending5 = withPending(at4, 1);
    const lvl5 = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 5 &&
        !at4.cards.some((owned) => owned.id === card.id),
    );
    const good3 = validRecord(pending5, {
      cardId: levelCardFor(pending5, 5),
      advances: [
        { kind: 'card', tier: 3, cardId: lvl5.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    validateLevel(pending5, good3, ix!);

    const lvl6 = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 6 &&
        !at4.cards.some((owned) => owned.id === card.id),
    );
    const bad3 = validRecord(pending5, {
      cardId: levelCardFor(pending5, 5),
      advances: [
        { kind: 'card', tier: 3, cardId: lvl6.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    expect(() => validateLevel(pending5, bad3, ix!)).toThrowError(/nivel 5/);

    const at4OldSlot = structuredClone(at4);
    for (const record of at4OldSlot.levels) {
      record.advances = record.advances.filter(
        (advance) => !(advance.kind === 'card' && advance.tier === 2),
      );
    }
    const pendingOldSlot = withPending(at4OldSlot, 1);
    const lvl4 = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 4 &&
        !at4OldSlot.cards.some((owned) => owned.id === card.id),
    );
    const goodOldSlot = validRecord(pendingOldSlot, {
      cardId: levelCardFor(pendingOldSlot, 5),
      advances: [
        { kind: 'card', tier: 2, cardId: lvl4.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    validateLevel(pendingOldSlot, goodOldSlot, ix!);

    const lvl5ForOld = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 5 &&
        !at4OldSlot.cards.some((owned) => owned.id === card.id),
    );
    const badOldSlot = validRecord(pendingOldSlot, {
      cardId: levelCardFor(pendingOldSlot, 5),
      advances: [
        { kind: 'card', tier: 2, cardId: lvl5ForOld.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    expect(() => validateLevel(pendingOldSlot, badOldSlot, ix!)).toThrowError(/nivel 4/);
  });

  test('cartas de multiclase hasta la mitad del nivel, hacia arriba', () => {
    const wizard = classByName('Wizard');
    const at4 = levelTo('Assassin', 4);
    const pending5 = withPending(at4, 1);
    const rec = validRecord(pending5, {
      advances: [
        {
          kind: 'multiclass',
          tier: 3,
          classId: wizard.id,
          subclassId: wizard.subclasses[0]!,
          domain: wizard.domains[0]!,
        },
      ],
      cardId: levelCardFor(pending5, 5),
    });
    const multi = applyLevel(pending5, rec, ix!, makeIds());
    const pending6 = withPending(multi, 1);
    const domain = wizard.domains[0]!;
    const tooHigh = cardWhere(
      (card) =>
        card.domain === domain &&
        card.level === 4 &&
        !multi.cards.some((owned) => owned.id === card.id),
    );
    const bad = validRecord(pending6, {
      cardId: levelCardFor(pending6, 6),
      advances: [
        { kind: 'card', tier: 3, cardId: tooHigh.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    expect(() => validateLevel(pending6, bad, ix!)).toThrowError(/mitad de tu nivel/);

    const okCard = cardWhere(
      (card) =>
        card.domain === domain &&
        card.level === 3 &&
        !multi.cards.some((owned) => owned.id === card.id),
    );
    const good = validRecord(pending6, {
      cardId: levelCardFor(pending6, 6),
      advances: [
        { kind: 'card', tier: 3, cardId: okCard.id },
        { kind: 'hp', tier: 3 },
      ],
    });
    validateLevel(pending6, good, ix!);
  });

  test('carta nueva va a la mano si caben 5 y si no a la bóveda', () => {
    const ch = withPending(makeCharacter('Assassin'));
    const rec = validRecord(ch);
    const next = applyLevel(ch, rec, ix!, makeIds());
    const added = next.cards.find((card) => card.id === rec.cardId)!;
    expect(added.loadout).toBe(true);
    expect(next.cards).toHaveLength(3);

    const full = levelTo('Assassin', 4);
    expect(full.cards.filter((card) => card.loadout)).toHaveLength(5);
    const pending = withPending(full, 1);
    const rec5 = validRecord(pending, {
      cardId: levelCardFor(pending, 5),
      advances: [
        { kind: 'hp', tier: 3 },
        { kind: 'evasion', tier: 3 },
      ],
    });
    const after = applyLevel(pending, rec5, ix!, makeIds());
    const vaulted = after.cards.find((card) => card.id === rec5.cardId)!;
    expect(vaulted.loadout).toBe(false);
    expect(after.cards.filter((card) => card.loadout)).toHaveLength(5);
  });

  test('mejora del compañero: requerida, válida, límites y aplicada', () => {
    const ranger = makeCharacter('Ranger');
    expect(ranger.companion).not.toBeNull();
    const ch = withPending(ranger, 1);

    const noUpgrade = validRecord(ch, { companionUpgrade: null });
    expect(() => validateLevel(ch, noUpgrade, ix!)).toThrowError(/mejora para tu compañero/);

    const recDie = validRecord(ch, {
      companionUpgrade: 'viciousDie',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    const next = applyLevel(ch, recDie, ix!, makeIds());
    expect(next.companion!.upgrades).toEqual(['viciousDie']);
    expect(next.companion!.die).toBe(8);

    const again = withPending(next, 1);
    const lightRecord = validRecord(again, {
      companionUpgrade: 'light',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
    });
    const withLight = applyLevel(again, lightRecord, ix!, makeIds());
    const lightAgain = withPending(withLight, 1);
    const duplicateLight = validRecord(lightAgain, {
      companionUpgrade: 'light',
      advances: [
        { kind: 'stress', tier: 2 },
        { kind: 'traits', tier: 2, traits: ['agility', 'strength'] },
      ],
    });
    expect(() => validateLevel(lightAgain, duplicateLight, ix!)).toThrowError(/no está disponible/);

    const noCompanion = withPending(makeCharacter('Assassin'), 1);
    const wrong = validRecord(noCompanion, {
      companionUpgrade: 'aware',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(noCompanion, wrong, ix!)).toThrowError(/no tiene compañero/);
  });

  test('levelOptions: nivel máximo de cartas, maxCardLevel y grants', () => {
    const lvl1 = makeCharacter('Wizard');
    const opt2 = levelOptions(lvl1, ix!);
    for (const cardId of opt2.cards) {
      expect(ix!.card(cardId)!.level).toBeLessThanOrEqual(2);
    }
    expect(opt2.slots.find((slot) => slot.tier === 2 && slot.kind === 'card')!.maxCardLevel).toBe(2);

    const at4 = levelTo('Wizard', 4);
    const opt5 = levelOptions(at4, ix!);
    for (const cardId of opt5.cards) {
      expect(ix!.card(cardId)!.level).toBeLessThanOrEqual(5);
    }
    expect(opt5.slots.find((slot) => slot.tier === 2 && slot.kind === 'card')!.maxCardLevel).toBe(4);
    expect(opt5.slots.find((slot) => slot.tier === 3 && slot.kind === 'card')!.maxCardLevel).toBe(5);

    const at7 = levelTo('Wizard', 7);
    const opt8 = levelOptions(at7, ix!);
    expect(opt8.slots.find((slot) => slot.tier === 3 && slot.kind === 'card')!.maxCardLevel).toBe(7);
    expect(opt8.slots.find((slot) => slot.tier === 4 && slot.kind === 'card')!.maxCardLevel).toBe(8);

    const school = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of Knowledge')!;
    const schoolAt4 = levelSubclassTo(school.id, 4);
    expect(
      levelOptions(schoolAt4, ix!).slots.find((slot) => slot.tier === 3 && slot.kind === 'subclass')!
        .grants,
    ).toEqual({ card: true, companion: 0 });
    const schoolAt7 = levelSubclassTo(school.id, 7);
    expect(
      levelOptions(schoolAt7, ix!).slots.find((slot) => slot.tier === 4 && slot.kind === 'subclass')!
        .grants?.card,
    ).toBe(true);

    const beast = ix!.pack.subclasses.find((sub) => sub.nameEn === 'Beastbound')!;
    const beastAt4 = levelSubclassTo(beast.id, 4);
    expect(
      levelOptions(beastAt4, ix!).slots.find((slot) => slot.tier === 3 && slot.kind === 'subclass')!
        .grants,
    ).toEqual({ card: false, companion: 1 });
    const beastAt7 = levelSubclassTo(beast.id, 7);
    expect(
      levelOptions(beastAt7, ix!).slots.find((slot) => slot.tier === 4 && slot.kind === 'subclass')!
        .grants,
    ).toEqual({ card: false, companion: 2 });
  });

  test('cartas de regalo de la Escuela del Saber al subir y multiclasear', () => {
    const wizard = classByName('Wizard');
    const school = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of Knowledge')!;
    const war = ix!.pack.subclasses.find((sub) => sub.nameEn === 'School Of War')!;
    const at4 = levelSubclassTo(school.id, 4);
    const pending = withPending(at4, 1);
    const subclassAdvance: Advance = { kind: 'subclass', tier: 3, subclassId: school.id };
    const noGift = validRecord(pending, {
      advances: [subclassAdvance, { kind: 'hp', tier: 3 }],
      cardId: levelCardFor(pending, 5),
    });
    expect(() => validateLevel(pending, noGift, ix!)).toThrowError(/regala una carta/);

    const tooHigh = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level === 6 &&
        !pending.cards.some((owned) => owned.id === card.id),
    );
    const badLevel = validRecord(pending, {
      advances: [{ ...subclassAdvance, cardId: tooHigh.id }, { kind: 'hp', tier: 3 }],
      cardId: levelCardFor(pending, 5),
    });
    expect(() => validateLevel(pending, badLevel, ix!)).toThrowError(/nivel/);

    const mandatory = levelCardFor(pending, 5);
    const gift = cardWhere(
      (card) =>
        wizard.domains.includes(card.domain) &&
        card.level <= 5 &&
        !pending.cards.some((owned) => owned.id === card.id) &&
        card.id !== mandatory,
    );
    const good = validRecord(pending, {
      advances: [{ ...subclassAdvance, cardId: gift.id }, { kind: 'hp', tier: 3 }],
      cardId: mandatory,
    });
    validateLevel(pending, good, ix!);
    const next = applyLevel(pending, good, ix!, makeIds());
    expect(next.cards.some((card) => card.id === gift.id)).toBe(true);
    expect(next.subclassLevel).toBe(2);

    const assassin = classByName('Assassin');
    const assassinAt4 = levelTo('Assassin', 4);
    const pendingAssassin = withPending(assassinAt4, 1);
    const forbiddenGift = cardWhere(
      (card) =>
        assassin.domains.includes(card.domain) &&
        card.level <= 5 &&
        !pendingAssassin.cards.some((owned) => owned.id === card.id) &&
        card.id !== levelCardFor(pendingAssassin, 5),
    );
    const forbidden = validRecord(pendingAssassin, {
      advances: [
        {
          kind: 'subclass',
          tier: 3,
          subclassId: pendingAssassin.subclassId,
          cardId: forbiddenGift.id,
        },
        { kind: 'hp', tier: 3 },
      ],
      cardId: levelCardFor(pendingAssassin, 5),
    });
    expect(() => validateLevel(pendingAssassin, forbidden, ix!)).toThrowError(/no regala carta/);

    const multiNoGift = validRecord(pendingAssassin, {
      advances: [
        {
          kind: 'multiclass',
          tier: 3,
          classId: wizard.id,
          subclassId: school.id,
          domain: wizard.domains[0]!,
        },
      ],
      cardId: levelCardFor(pendingAssassin, 5),
    });
    expect(() => validateLevel(pendingAssassin, multiNoGift, ix!)).toThrowError(/regala una carta/);

    const multiMandatory = levelCardFor(pendingAssassin, 5);
    const multiGift = cardWhere(
      (card) =>
        card.domain === wizard.domains[0] &&
        card.level <= 3 &&
        !pendingAssassin.cards.some((owned) => owned.id === card.id) &&
        card.id !== multiMandatory,
    );
    const multiGood = validRecord(pendingAssassin, {
      advances: [
        {
          kind: 'multiclass',
          tier: 3,
          classId: wizard.id,
          subclassId: school.id,
          domain: wizard.domains[0]!,
          cardId: multiGift.id,
        },
      ],
      cardId: multiMandatory,
    });
    validateLevel(pendingAssassin, multiGood, ix!);
    const multiApplied = applyLevel(pendingAssassin, multiGood, ix!, makeIds());
    expect(multiApplied.multiclass?.subclassId).toBe(school.id);
    expect(multiApplied.cards.some((card) => card.id === multiGift.id)).toBe(true);

    const multiForbidden = validRecord(pendingAssassin, {
      advances: [
        {
          kind: 'multiclass',
          tier: 3,
          classId: wizard.id,
          subclassId: war.id,
          domain: wizard.domains[0]!,
          cardId: multiGift.id,
        },
      ],
      cardId: multiMandatory,
    });
    expect(() => validateLevel(pendingAssassin, multiForbidden, ix!)).toThrowError(/no regala carta/);
  });

  test('límites de mejoras del compañero y opciones disponibles', () => {
    const ranger = makeCharacter('Ranger');
    const withUpgrades = (
      upgrades: CompanionUpgrade[],
      patch: Partial<Companion> = {},
    ): Character => {
      const clone = structuredClone(ranger);
      clone.companion = { ...clone.companion!, upgrades: [...upgrades], ...patch };
      return clone;
    };
    expect(levelOptions(ranger, ix!).companion).toHaveLength(9);
    expect(levelOptions(withUpgrades(['intelligent', 'intelligent']), ix!).companion).toContain(
      'intelligent',
    );
    expect(
      levelOptions(withUpgrades(['intelligent', 'intelligent', 'intelligent']), ix!).companion,
    ).not.toContain('intelligent');
    expect(levelOptions(withUpgrades(['light']), ix!).companion).not.toContain('light');
    expect(
      levelOptions(withUpgrades(['viciousDie', 'viciousRange']), ix!).companion,
    ).toEqual(expect.arrayContaining(['viciousDie', 'viciousRange']));
    const maxVicious = levelOptions(
      withUpgrades(['viciousDie', 'viciousDie', 'viciousRange']),
      ix!,
    ).companion;
    expect(maxVicious).not.toContain('viciousDie');
    expect(maxVicious).not.toContain('viciousRange');
    expect(levelOptions(withUpgrades([], { die: 12 }), ix!).companion).not.toContain('viciousDie');
    expect(levelOptions(withUpgrades([], { range: 'veryFar' }), ix!).companion).not.toContain(
      'viciousRange',
    );
    expect(levelOptions(withUpgrades(['aware', 'aware']), ix!).companion).toContain('aware');
    expect(levelOptions(withUpgrades(['aware', 'aware', 'aware']), ix!).companion).not.toContain(
      'aware',
    );

    const capped = withPending(
      withUpgrades(['intelligent', 'intelligent', 'intelligent']),
      1,
    );
    const badInt = validRecord(capped, {
      companionUpgrade: 'intelligent',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
    });
    expect(() => validateLevel(capped, badInt, ix!)).toThrowError(/no está disponible/);

    const cappedLight = withPending(withUpgrades(['light']), 1);
    const badLight = validRecord(cappedLight, {
      companionUpgrade: 'light',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
    });
    expect(() => validateLevel(cappedLight, badLight, ix!)).toThrowError(/no está disponible/);
  });

  test('Expert Training y Advanced Training dan mejoras extra en cadena', () => {
    const beast = ix!.pack.subclasses.find((sub) => sub.nameEn === 'Beastbound')!;
    const at4 = levelSubclassTo(beast.id, 4);
    const pending5 = withPending(at4, 1);
    const subclassAdvance: Advance = { kind: 'subclass', tier: 3, subclassId: beast.id };
    const rec5 = (overrides: Partial<LevelRecord> = {}): LevelRecord =>
      validRecord(pending5, {
        advances: [subclassAdvance, { kind: 'hp', tier: 3 }],
        cardId: levelCardFor(pending5, 5),
        ...overrides,
      });

    const noExtra = rec5({ companionUpgrade: 'light' });
    expect(() => validateLevel(pending5, noExtra, ix!)).toThrowError(/1 mejora/);
    const twoExtras = rec5({ companionUpgrade: 'light', companionExtra: ['comfort', 'aware'] });
    expect(() => validateLevel(pending5, twoExtras, ix!)).toThrowError(/1 mejora/);
    const chainBad = rec5({ companionUpgrade: 'light', companionExtra: ['light'] });
    expect(() => validateLevel(pending5, chainBad, ix!)).toThrowError(/no está disponible/);

    const good = rec5({ companionUpgrade: 'light', companionExtra: ['comfort'] });
    validateLevel(pending5, good, ix!);
    const next = applyLevel(pending5, good, ix!, makeIds());
    expect(next.subclassLevel).toBe(2);
    expect(next.companion!.upgrades).toEqual(expect.arrayContaining(['light', 'comfort']));

    const at7 = levelSubclassTo(beast.id, 7);
    expect(at7.subclassLevel).toBe(2);
    const pending8 = withPending(at7, 1);
    const masteryAdvance: Advance = { kind: 'subclass', tier: 4, subclassId: beast.id };
    const rec8 = (overrides: Partial<LevelRecord> = {}): LevelRecord =>
      validRecord(pending8, {
        advances: [masteryAdvance, { kind: 'hp', tier: 4 }],
        cardId: levelCardFor(pending8, 8),
        ...overrides,
      });
    const missing = rec8({ companionUpgrade: 'resilient' });
    expect(() => validateLevel(pending8, missing, ix!)).toThrowError(/2 mejora/);
    const good8 = rec8({
      companionUpgrade: 'resilient',
      companionExtra: ['resilient', 'bonded'],
    });
    validateLevel(pending8, good8, ix!);
    const next8 = applyLevel(pending8, good8, ix!, makeIds());
    expect(next8.subclassLevel).toBe(3);
    expect(next8.companion!.upgrades.filter((upgrade) => upgrade === 'resilient')).toHaveLength(2);
  });

  test('Experiencia del compañero en 2, 5 y 8 con nombre propio o el del personaje', () => {
    const ranger = makeCharacter('Ranger');
    const ch = withPending(ranger, 1);
    const rec = validRecord(ch, {
      companionUpgrade: 'intelligent',
      companionExperience: 'Rastreador',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
    });
    const withExp = applyLevel(ch, rec, ix!, makeIds());
    expect(withExp.companion!.experiences).toHaveLength(3);
    expect(withExp.companion!.experiences[2]).toMatchObject({ name: 'Rastreador', value: 2 });

    const ch2 = withPending(ranger, 1);
    const rec2 = validRecord(ch2, {
      companionUpgrade: 'intelligent',
      companionExperience: '',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
    });
    const fallback = applyLevel(ch2, rec2, ix!, makeIds());
    expect(fallback.companion!.experiences[2]!.name).toBe(rec2.newExperience!.name);
    expect(fallback.companion!.experiences[2]!.value).toBe(2);

    const level3 = withPending(levelTo('Ranger', 2), 1);
    const bad = validRecord(level3, {
      companionUpgrade: 'intelligent',
      companionExperience: 'Nope',
      advances: [
        { kind: 'stress', tier: 2 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(level3, bad, ix!)).toThrowError(/Experiencia de compañero/);

    const assassin = withPending(makeCharacter('Assassin'), 1);
    const badNo = validRecord(assassin, {
      companionExperience: 'X',
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'evasion', tier: 2 },
      ],
    });
    expect(() => validateLevel(assassin, badNo, ix!)).toThrowError(/no tiene compañero/);
  });

  test('applyLevel copia el personaje y no muta el original', () => {
    const ch = withPending(makeCharacter('Assassin'), 1);
    const before = JSON.stringify(ch);
    const rec = validRecord(ch);
    const next = applyLevel(ch, rec, ix!, makeIds());
    expect(JSON.stringify(ch)).toBe(before);
    expect(next).not.toBe(ch);
    expect(next.traits).not.toBe(ch.traits);
    expect(next.levels).not.toBe(ch.levels);
    expect(next.levels).toHaveLength(1);
  });
});
