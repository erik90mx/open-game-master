import { TRAITS } from '../shared/types.ts';
import type {
  Advance,
  AdvanceKind,
  Character,
  CharacterDraft,
  Companion,
  CompanionUpgrade,
  Domain,
  Experience,
  ItemDef,
  LevelOptions,
  LevelRecord,
  LevelSlot,
  SubclassDef,
  Tier,
  Trait,
} from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { RuleError } from './error.ts';
import { tierOf } from './sheet.ts';

export const TRAIT_SPREAD = [2, 1, 1, 0, 0, -1] as const;

// idiomas: no
const POTION_NAMES = ['Minor Health Potion', 'Minor Stamina Potion'] as const;

/** Ids de las pociones menores, buscados por nombre inglés en el contenido. */
export function potionIds(ix: ContentIndex): string[] {
  const ids: string[] = [];
  for (const name of POTION_NAMES) {
    const item = ix.pack.items.find((candidate) => candidate.nameEn === name);
    if (item) ids.push(item.id);
  }
  return ids;
}

const COMPANION_UPGRADES: readonly CompanionUpgrade[] = [
  'intelligent',
  'light',
  'comfort',
  'armored',
  'viciousDie',
  'viciousRange',
  'resilient',
  'bonded',
  'aware',
];

const TIER_BASE: Record<2 | 3 | 4, Partial<Record<AdvanceKind, number>>> = {
  2: { traits: 3, hp: 2, stress: 2, experiences: 1, card: 1, evasion: 1 },
  3: {
    traits: 3,
    hp: 2,
    stress: 2,
    experiences: 1,
    card: 1,
    evasion: 1,
    subclass: 1,
    proficiency: 1,
    multiclass: 1,
  },
  4: {
    traits: 3,
    hp: 2,
    stress: 2,
    experiences: 1,
    card: 1,
    evasion: 1,
    subclass: 1,
    proficiency: 1,
    multiclass: 1,
  },
};

const ADVANCE_COST: Record<AdvanceKind, 1 | 2> = {
  traits: 1,
  hp: 1,
  stress: 1,
  experiences: 1,
  card: 1,
  evasion: 1,
  subclass: 1,
  proficiency: 2,
  multiclass: 2,
};

const CARD_CAP_BY_TIER: Record<2 | 3 | 4, number> = { 2: 4, 3: 7, 4: 10 };

const RANGE_ORDER = ['melee', 'veryClose', 'close', 'far', 'veryFar'] as const;

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((entry) => cloneValue(entry)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cloneValue(entry);
    }
    return out as T;
  }
  return value;
}

function hasCompanionFeature(subclass: SubclassDef | undefined): boolean {
  if (!subclass) return false;
  return [...subclass.foundation, ...subclass.specialization, ...subclass.mastery].some(
    (feature) => feature.nameEn === 'Companion',
  );
}

function subclassFeaturesForStep(
  subclass: SubclassDef | undefined,
  step: number,
): SubclassDef['foundation'] {
  if (!subclass) return [];
  if (step === 1) return subclass.foundation;
  if (step === 2) return subclass.specialization;
  if (step === 3) return subclass.mastery;
  return [];
}

// idiomas: no
const CARD_GRANT_FEATURES = new Set(['Prepared', 'Accomplished', 'Brilliant']);

/** Si el escalón de la subclase (1 fundamento, 2 especialización, 3 maestría) regala carta. */
export function grantsCard(subclass: SubclassDef | undefined, step: number): boolean {
  return subclassFeaturesForStep(subclass, step).some((feature) =>
    CARD_GRANT_FEATURES.has(feature.nameEn),
  );
}

function companionExtraForStep(subclass: SubclassDef | undefined, step: number): number {
  let extra = 0;
  for (const feature of subclassFeaturesForStep(subclass, step)) {
    if (feature.nameEn === 'Expert Training') extra += 1;
    if (feature.nameEn === 'Advanced Training') extra += 2;
  }
  return extra;
}

function traitSpreadIsValid(traits: Record<Trait, number>): boolean {
  const expected = new Map<number, number>();
  for (const value of TRAIT_SPREAD) expected.set(value, (expected.get(value) ?? 0) + 1);
  const actual = new Map<number, number>();
  for (const trait of TRAITS) {
    const value = traits?.[trait];
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    actual.set(value, (actual.get(value) ?? 0) + 1);
  }
  if (expected.size !== actual.size) return false;
  for (const [value, count] of expected) {
    if (actual.get(value) !== count) return false;
  }
  return true;
}

export function defaultDraft(
  classId: string,
  ix: ContentIndex,
  pick: <T>(list: T[]) => T,
): CharacterDraft {
  const cls = ix.cls(classId);
  if (!cls) throw new RuleError(`Clase desconocida: ${classId}`);

  const subclassId = pick([...cls.subclasses]);
  const ancestryId = pick(ix.pack.ancestries.map((ancestry) => ancestry.id));
  const communityId = pick(ix.pack.communities.map((community) => community.id));
  const subclass = ix.subclass(subclassId);

  const traits = {} as Record<Trait, number>;
  for (const trait of TRAITS) traits[trait] = cls.guide.traits[trait] ?? 0;

  const cardIds = cls.domains.map((domain) => {
    const cards = ix.pack.cards.filter((card) => card.level === 1 && card.domain === domain);
    const withActions = cards.filter((card) => (card.feature.actions ?? []).length > 0);
    const pool = withActions.length > 0 ? withActions : cards;
    if (pool.length === 0) throw new RuleError(`No hay cartas de nivel 1 del dominio ${domain}`);
    return pick(pool.map((card) => card.id));
  }) as [string, string];

  const potionId = cls.choiceA[0] ?? potionIds(ix)[0] ?? '';
  const classItemId = cls.choiceB[0] ?? '';

  let extraCardId: string | null = null;
  if (grantsCard(subclass, 1)) {
    const extraCards = ix.pack.cards.filter(
      (card) =>
        card.level === 1 &&
        cls.domains.includes(card.domain) &&
        !cardIds.includes(card.id),
    );
    const withActions = extraCards.filter((card) => (card.feature.actions ?? []).length > 0);
    const pool = withActions.length > 0 ? withActions : extraCards;
    if (pool.length > 0) extraCardId = pick(pool.map((card) => card.id));
  }

  return {
    name: '',
    pronouns: '',
    look: '',
    portrait: null,
    classId,
    subclassId,
    ancestryId,
    ancestryMixId: null,
    ancestryName: '',
    communityId,
    traits,
    primaryId: cls.guide.primary ?? '',
    secondaryId: cls.guide.secondary ?? null,
    armorId: cls.guide.armor ?? null,
    potionId,
    classItemId,
    experiences: ['', ''],
    cardIds,
    extraCardId,
    background: cls.questions.map((q) => ({ q, a: '' })),
    connections: cls.connections.map((q) => ({ q, a: '', withId: null })),
    companion: hasCompanionFeature(subclass)
      ? {
          name: '',
          kind: '',
          attack: '',
          types: ['physical'],
          experiences: ['', ''],
        }
      : null,
  };
}

export interface DraftIssue {
  field: string;
  message: string;
}

export function validateDraft(d: CharacterDraft, ix: ContentIndex): DraftIssue[] {
  const errors: DraftIssue[] = [];
  const add = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  const cls = ix.cls(d.classId);
  if (!cls) {
    add('classId', 'La clase elegida no existe.');
  }

  if (!traitSpreadIsValid(d.traits)) {
    add('traits', 'Los rasgos deben repartirse como +2, +1, +1, 0, 0 y −1.');
  }

  const name = (d.name ?? '').trim();
  if (name.length < 1 || name.length > 40) {
    add('name', 'El nombre debe tener entre 1 y 40 letras.');
  }

  const subclass = ix.subclass(d.subclassId);
  if (!subclass) {
    add('subclassId', 'La subclase elegida no existe.');
  } else if (cls && subclass.classId !== cls.id) {
    add('subclassId', 'La subclase debe ser de la clase elegida.');
  }

  const ancestry = ix.ancestry(d.ancestryId);
  if (!ancestry) {
    add('ancestryId', 'La ascendencia elegida no existe.');
  }
  const ancestryMixId = d.ancestryMixId || null;
  if (ancestryMixId) {
    const mix = ix.ancestry(ancestryMixId);
    if (!mix) {
      add('ancestryMixId', 'La segunda ascendencia no existe.');
    } else if (ancestryMixId === d.ancestryId) {
      add('ancestryMixId', 'La mezcla debe juntar dos ascendencias distintas.');
    }
  }
  if (!ix.community(d.communityId)) {
    add('communityId', 'La comunidad elegida no existe.');
  }

  const primary = d.primaryId ? ix.weapon(d.primaryId) : undefined;
  const secondary = d.secondaryId ? ix.weapon(d.secondaryId) : undefined;

  if (d.primaryId && !primary) {
    add('primaryId', 'El arma principal no existe.');
  } else if (primary) {
    if (primary.tier !== 1) add('primaryId', 'El arma principal debe ser de rango 1.');
    if (primary.secondary) add('primaryId', 'El arma principal no puede ser un arma secundaria.');
  } else if (!d.primaryId && cls?.guide.primary) {
    add('primaryId', 'Debes elegir un arma principal.');
  }

  if (d.secondaryId && !secondary) {
    add('secondaryId', 'El arma secundaria no existe.');
  } else if (secondary) {
    if (secondary.tier !== 1) add('secondaryId', 'El arma secundaria debe ser de rango 1.');
  }

  if (primary && primary.hands === 2 && d.secondaryId) {
    add('secondaryId', 'Un arma de dos manos no permite llevar arma secundaria.');
  }

  const hands = (primary?.hands ?? 0) + (secondary?.hands ?? 0);
  if (hands > 2) {
    add('secondaryId', 'Entre las dos armas no puedes llevar más de dos manos.');
  }

  const castTrait = subclass?.cast ?? null;
  if (castTrait === null) {
    if (primary && (primary.types ?? []).includes('magical')) {
      add('primaryId', 'Un arma mágica requiere un rasgo de lanzamiento.');
    }
    if (secondary && (secondary.types ?? []).includes('magical')) {
      add('secondaryId', 'Un arma mágica requiere un rasgo de lanzamiento.');
    }
  }

  if (!d.armorId) {
    add('armorId', 'Debes elegir una armadura de rango 1.');
  } else {
    const armor = ix.armor(d.armorId);
    if (!armor) add('armorId', 'La armadura elegida no existe.');
    else if (armor.tier !== 1) add('armorId', 'La armadura debe ser de rango 1.');
  }

  const cardIds: string[] = Array.isArray(d.cardIds) ? d.cardIds : [];
  if (cardIds.length !== 2) {
    add('cardIds', 'Debes elegir dos cartas de dominio.');
  }
  if (cardIds.length === 2) {
    const [firstId, secondId] = cardIds;
    if (firstId === secondId) add('cardIds', 'Las dos cartas deben ser distintas.');
    for (const cardId of [firstId, secondId]) {
      const card = ix.card(cardId);
      if (!card) {
        add('cardIds', 'La carta elegida no existe.');
        continue;
      }
      if (card.level !== 1) add('cardIds', 'Las cartas de creación deben ser de nivel 1.');
      if (cls && !cls.domains.includes(card.domain)) {
        add('cardIds', 'La carta debe ser de un dominio de la clase.');
      }
    }
  }

  const extraCardId = d.extraCardId || null;
  if (grantsCard(subclass, 1)) {
    if (!extraCardId) {
      add('extraCardId', 'Esta subclase regala una carta extra: debes elegirla.');
    } else {
      const extra = ix.card(extraCardId);
      if (!extra) {
        add('extraCardId', 'La carta extra no existe.');
      } else {
        if (extra.level !== 1) add('extraCardId', 'La carta extra debe ser de nivel 1.');
        if (cls && !cls.domains.includes(extra.domain)) {
          add('extraCardId', 'La carta extra debe ser de un dominio de la clase.');
        }
        if (cardIds.includes(extraCardId)) {
          add('extraCardId', 'La carta extra debe ser distinta de las otras dos.');
        }
      }
    }
  } else if (extraCardId) {
    add('extraCardId', 'Esta subclase no regala una carta extra.');
  }

  const experiences = Array.isArray(d.experiences) ? d.experiences : [];
  if (experiences.length !== 2) {
    add('experiences', 'Debes escribir dos Experiencias.');
  }
  if (experiences.length === 2) {
    const first = (experiences[0] ?? '').trim();
    const second = (experiences[1] ?? '').trim();
    if (!first || !second) add('experiences', 'Las dos Experiencias deben tener texto.');
    if (first.length > 60 || second.length > 60) {
      add('experiences', 'Cada Experiencia puede tener como mucho 60 letras.');
    }
    if (first && second && first.toLowerCase() === second.toLowerCase()) {
      add('experiences', 'Las dos Experiencias deben ser distintas.');
    }
  }

  if (cls) {
    const allowedPotions = cls.choiceA.length > 0 ? cls.choiceA : potionIds(ix);
    if (!allowedPotions.includes(d.potionId)) {
      add('potionId', 'Elige una de las pociones permitidas por tu clase.');
    }
    if (!cls.choiceB.includes(d.classItemId)) {
      add('classItemId', 'Elige uno de los objetos de clase permitidos.');
    }
  }

  return errors;
}

export interface CreateOptions {
  id: string;
  userId: string;
  now: string;
  newId: () => string;
}

function itemName(def: ItemDef | undefined, fallback: string): string {
  return def?.name ?? fallback;
}

function buildCompanion(
  draftCompanion: NonNullable<CharacterDraft['companion']>,
  newId: () => string,
): Companion {
  return {
    name: (draftCompanion.name ?? '').trim(),
    kind: (draftCompanion.kind ?? '').trim(),
    evasion: 10,
    stressMax: 3,
    stress: 0,
    die: 6,
    range: 'melee',
    attack: (draftCompanion.attack ?? '').trim(),
    types:
      draftCompanion.types && draftCompanion.types.length > 0
        ? [...draftCompanion.types]
        : ['physical'],
    experiences: (draftCompanion.experiences ?? ['', '']).map((name) => ({
      id: newId(),
      name: (name ?? '').trim(),
      value: 2,
    })),
    upgrades: [],
  };
}

export function createCharacter(
  d: CharacterDraft,
  options: CreateOptions,
  ix: ContentIndex,
): Character {
  const issues = validateDraft(d, ix);
  if (issues.length > 0) throw new RuleError(issues[0]!.message);

  const cls = ix.cls(d.classId)!;
  const ancestry = ix.ancestry(d.ancestryId);
  const newId = options.newId;

  const itemIds = [...cls.take, d.potionId, d.classItemId];
  const items = itemIds.map((defId) => {
    const def = ix.item(defId);
    return {
      id: newId(),
      defId,
      name: itemName(def, defId),
      qty: 1,
      note: '',
    };
  });

  const traits = {} as Record<Trait, number>;
  for (const trait of TRAITS) traits[trait] = d.traits[trait] ?? 0;
  const cardIds = [...d.cardIds];
  if (d.extraCardId) cardIds.push(d.extraCardId);

  return {
    id: options.id,
    userId: options.userId,
    campaignId: null,
    name: d.name.trim(),
    pronouns: d.pronouns ?? '',
    look: d.look ?? '',
    portrait: d.portrait ?? null,
    level: 1,
    classId: d.classId,
    subclassId: d.subclassId,
    subclassLevel: 1,
    multiclass: null,
    ancestryId: d.ancestryId,
    ancestryMixId: d.ancestryMixId || null,
    ancestryName: (d.ancestryName ?? '').trim() || ancestry?.name || '',
    communityId: d.communityId,
    transformationId: null,
    traits,
    traitMarks: [],
    experiences: d.experiences.map((name) => ({
      id: newId(),
      name: name.trim(),
      value: 2,
    })),
    cards: cardIds.map((id) => ({ id, loadout: true })),
    bonus: { hp: 0, stress: 0, evasion: 0, proficiency: 0 },
    levels: [],
    levelsPending: 0,
    equip: {
      primary: d.primaryId || null,
      secondary: d.secondaryId || null,
      armor: d.armorId || null,
      stowed: [],
    },
    items,
    gold: { handfuls: 1, bags: 0, chests: 0 },
    marks: { hp: 0, stress: 0, armor: 0 },
    hope: 2,
    scars: 0,
    conditions: [],
    effects: [],
    used: {},
    tokens: {},
    toggles: [],
    beastformId: null,
    companion: d.companion ? buildCompanion(d.companion, newId) : null,
    story: {
      background: (d.background ?? []).map((entry) => ({ q: entry.q, a: entry.a })),
      connections: (d.connections ?? []).map((entry) => ({
        q: entry.q,
        a: entry.a,
        withId: entry.withId ?? null,
      })),
      notes: '',
    },
    status: 'alive',
    createdAt: options.now,
    updatedAt: options.now,
  };
}

// ---------------------------------------------------------------- niveles

interface EffectiveMulticlass {
  classId: string;
  subclassId: string;
  domain: Domain;
  subclassLevel: 1 | 2 | 3;
}

function targetLevelOf(ch: Character): number {
  return ch.level + 1;
}

function baseTraitMarks(ch: Character, targetLevel: number): Trait[] {
  if (targetLevel === 5 || targetLevel === 8) return [];
  return [...(ch.traitMarks ?? [])];
}

function usedSlots(ch: Character): Map<string, number> {
  const used = new Map<string, number>();
  for (const record of ch.levels ?? []) {
    for (const advance of record.advances ?? []) {
      const key = `${advance.tier}:${advance.kind}`;
      used.set(key, (used.get(key) ?? 0) + 1);
    }
  }
  return used;
}

function hasAdvanceInTier(
  ch: Character,
  tier: 2 | 3 | 4,
  kind: AdvanceKind,
  extra: readonly Advance[] = [],
): boolean {
  for (const record of ch.levels ?? []) {
    if ((record.advances ?? []).some((advance) => advance.tier === tier && advance.kind === kind)) {
      return true;
    }
  }
  return extra.some((advance) => advance.tier === tier && advance.kind === kind);
}

function effectiveMulticlass(ch: Character, advances: readonly Advance[]): EffectiveMulticlass | null {
  if (ch.multiclass) return ch.multiclass;
  const advance = advances.find((candidate) => candidate.kind === 'multiclass');
  if (!advance || !advance.classId || !advance.subclassId || !advance.domain) return null;
  return {
    classId: advance.classId,
    subclassId: advance.subclassId,
    domain: advance.domain,
    subclassLevel: 1,
  };
}

function cardLevelAllowed(
  cardDomain: Domain,
  cardLevel: number,
  clsDomains: readonly Domain[],
  multiclass: EffectiveMulticlass | null,
  mainCap: number,
  multCap: number,
): boolean {
  if (clsDomains.includes(cardDomain)) return cardLevel <= mainCap;
  if (multiclass && multiclass.domain === cardDomain) return cardLevel <= multCap;
  return false;
}

function cardDomainAllowed(
  cardDomain: Domain,
  clsDomains: readonly Domain[],
  multiclass: EffectiveMulticlass | null,
): boolean {
  return clsDomains.includes(cardDomain) || (multiclass ? multiclass.domain === cardDomain : false);
}

function resolveExperience(ch: Character, key: string): Experience | undefined {
  return ch.experiences.find((experience) => experience.id === key || experience.name === key);
}

function slotTotal(tier: 2 | 3 | 4, kind: AdvanceKind): number {
  return TIER_BASE[tier][kind] ?? 0;
}

function nextUpgradeStep(current: Companion['die']): Companion['die'] | null {
  switch (current) {
    case 6:
      return 8;
    case 8:
      return 10;
    case 10:
      return 12;
    default:
      return null;
  }
}

function nextRangeStep(range: Companion['range']): Companion['range'] | null {
  const index = RANGE_ORDER.indexOf(range);
  if (index < 0 || index >= RANGE_ORDER.length - 1) return null;
  return RANGE_ORDER[index + 1] ?? null;
}

const UPGRADE_LIMITS: Record<CompanionUpgrade, number> = {
  intelligent: 3,
  light: 1,
  comfort: 1,
  armored: 1,
  viciousDie: 3,
  viciousRange: 3,
  resilient: 3,
  bonded: 1,
  aware: 3,
};

function upgradeCount(upgrades: readonly CompanionUpgrade[], upgrade: CompanionUpgrade): number {
  return upgrades.filter((candidate) => candidate === upgrade).length;
}

function upgradeAvailable(companion: Companion, upgrade: CompanionUpgrade): boolean {
  if (!COMPANION_UPGRADES.includes(upgrade)) return false;
  const upgrades = companion.upgrades ?? [];
  if (upgrade === 'viciousDie' || upgrade === 'viciousRange') {
    const viciousTotal =
      upgradeCount(upgrades, 'viciousDie') + upgradeCount(upgrades, 'viciousRange');
    if (viciousTotal >= 3) return false;
    if (upgrade === 'viciousDie') return nextUpgradeStep(companion.die) !== null;
    return nextRangeStep(companion.range) !== null;
  }
  return upgradeCount(upgrades, upgrade) < UPGRADE_LIMITS[upgrade];
}

function availableUpgradesFor(companion: Companion): CompanionUpgrade[] {
  return COMPANION_UPGRADES.filter((upgrade) => upgradeAvailable(companion, upgrade));
}

function availableCompanionUpgrades(ch: Character): CompanionUpgrade[] {
  if (!ch.companion) return [];
  return availableUpgradesFor(ch.companion);
}

function nextSubclassStep(ch: Character): { subclassId: string; step: number } | null {
  if (ch.subclassLevel < 3) {
    return { subclassId: ch.subclassId, step: ch.subclassLevel + 1 };
  }
  if (ch.multiclass && ch.multiclass.subclassLevel < 3) {
    return { subclassId: ch.multiclass.subclassId, step: ch.multiclass.subclassLevel + 1 };
  }
  return null;
}

export function levelOptions(ch: Character, ix: ContentIndex): LevelOptions {
  const level = targetLevelOf(ch);
  const tier = tierOf(level) as Tier;
  const cls = ix.cls(ch.classId);
  const used = usedSlots(ch);
  const marks = baseTraitMarks(ch, level);
  const unmarkedTraits = TRAITS.filter((trait) => !marks.includes(trait));
  const currentTier = tier >= 2 ? (tier as 2 | 3 | 4) : 2;

  const multiclass = effectiveMulticlass(ch, []);
  const cardCandidates = ix.pack.cards.filter((card) => {
    if ((ch.cards ?? []).some((owned) => owned.id === card.id)) return false;
    if (!cls) return false;
    const mainCap = level;
    const multCap = Math.ceil(level / 2);
    return cardLevelAllowed(card.domain, card.level, cls.domains, multiclass, mainCap, multCap);
  });
  const cards = cardCandidates.map((card) => card.id);

  const slots: LevelSlot[] = [];
  const tiers: Array<2 | 3 | 4> = [2, 3, 4].filter(
    (candidate) => candidate <= currentTier,
  ) as Array<2 | 3 | 4>;

  const advanceKindsForTier = (tierKey: 2 | 3 | 4): AdvanceKind[] => {
    const base: AdvanceKind[] = ['traits', 'hp', 'stress', 'experiences', 'card', 'evasion'];
    if (tierKey >= 3) base.push('subclass', 'proficiency', 'multiclass');
    return base;
  };

  for (const slotTier of tiers) {
    for (const kind of advanceKindsForTier(slotTier)) {
      const total = slotTotal(slotTier, kind);
      const count = used.get(`${slotTier}:${kind}`) ?? 0;
      let blocked = '';
      if (count >= total) {
        blocked = 'Ya no quedan casillas de este avance en este rango.';
      } else if (kind === 'traits' && unmarkedTraits.length < 2) {
        blocked = 'No hay dos rasgos sin marcar.';
      } else if (kind === 'experiences' && (ch.experiences ?? []).length < 2) {
        blocked = 'Necesitas dos Experiencias para mejorar.';
      } else if (kind === 'subclass') {
        const mainBlocked = ch.subclassLevel >= 3;
        const multiCan = ch.multiclass && ch.multiclass.subclassLevel < 3;
        if (mainBlocked && !multiCan) blocked = 'La subclase ya está al máximo.';
        else if (hasAdvanceInTier(ch, slotTier, 'multiclass')) {
          blocked = 'La multiclase cierra la subclase en este rango.';
        }
      } else if (kind === 'multiclass') {
        if (ch.multiclass) blocked = 'Ya multiclasteaste una vez.';
        else if (hasAdvanceInTier(ch, slotTier, 'subclass')) {
          blocked = 'La subclase cierra la multiclase en este rango.';
        }
      } else if (kind === 'card') {
        const maxCardLevel = Math.min(level, CARD_CAP_BY_TIER[slotTier]);
        const hasCard = ix.pack.cards.some((card) => {
          if ((ch.cards ?? []).some((owned) => owned.id === card.id)) return false;
          if (!cls) return false;
          return cardLevelAllowed(
            card.domain,
            card.level,
            cls.domains,
            multiclass,
            maxCardLevel,
            Math.ceil(level / 2),
          );
        });
        if (!hasCard) blocked = 'No hay cartas disponibles en este rango.';
      }
      const slot: LevelSlot = {
        tier: slotTier,
        kind,
        total,
        used: count,
        cost: ADVANCE_COST[kind],
        blocked,
      };
      if (kind === 'card') {
        slot.maxCardLevel = Math.min(level, CARD_CAP_BY_TIER[slotTier]);
      }
      if (kind === 'subclass') {
        const next = nextSubclassStep(ch);
        if (next) {
          const nextSubclass = ix.subclass(next.subclassId);
          slot.grants = {
            card: grantsCard(nextSubclass, next.step),
            companion: companionExtraForStep(nextSubclass, next.step),
          };
        } else {
          slot.grants = { card: false, companion: 0 };
        }
      }
      slots.push(slot);
    }
  }

  return {
    level,
    tier,
    slots,
    traits: unmarkedTraits,
    cards,
    achievement: level === 2 || level === 5 || level === 8,
    companion: availableCompanionUpgrades(ch),
  };
}

function fail(message: string): never {
  throw new RuleError(message);
}

export function validateLevel(ch: Character, rec: LevelRecord, ix: ContentIndex): void {
  const level = targetLevelOf(ch);
  if (level > 10) fail('Ya estás en el nivel máximo.');
  if (!rec || rec.level !== level) {
    fail('La subida de nivel debe ser del nivel siguiente al actual.');
  }
  if (!Array.isArray(rec.advances)) fail('Faltan los avances del nivel.');

  const subclassAdvances = rec.advances.filter((advance) => advance?.kind === 'subclass');
  const multiclassAdvances = rec.advances.filter((advance) => advance?.kind === 'multiclass');
  if (
    subclassAdvances.some((subclassAdvance) =>
      multiclassAdvances.some((multiclassAdvance) => multiclassAdvance.tier === subclassAdvance.tier),
    )
  ) {
    fail('La subclase y la multiclase no caben en el mismo rango.');
  }

  let cost = 0;
  for (const advance of rec.advances) {
    if (!advance || !Object.prototype.hasOwnProperty.call(ADVANCE_COST, advance.kind)) {
      fail('Hay un avance desconocido.');
    }
    cost += ADVANCE_COST[advance.kind];
  }
  if (cost !== 2) {
    fail('Debes gastar exactamente dos avances (los de costo doble gastan los dos).');
  }

  const cls = ix.cls(ch.classId);
  if (!cls) fail('La clase del personaje no existe.');
  const targetTier = tierOf(level) as Tier;
  if (targetTier < 2) fail('Todavía no puedes subir de nivel.');
  const currentTier = targetTier as 2 | 3 | 4;

  const used = usedSlots(ch);
  const multiclass = effectiveMulticlass(ch, rec.advances);
  const baseMarks = baseTraitMarks(ch, level);
  let marks = [...baseMarks];
  const ownedCards = new Set((ch.cards ?? []).map((card) => card.id));
  const plannedCards = new Set<string>();
  let mainSubclassLevel = ch.subclassLevel;
  let multiSubclassLevel = ch.multiclass?.subclassLevel ?? 0;
  let expectedCompanionExtras = 0;

  const checkTierAndCapacity = (advance: Advance): void => {
    const tier = advance.tier;
    if (tier !== 2 && tier !== 3 && tier !== 4) {
      fail('El avance debe marcar una casilla de un rango válido.');
    }
    if (tier > currentTier) {
      fail('No puedes usar casillas de un rango que aún no alcanzas.');
    }
    const baseMap = TIER_BASE[tier];
    if (!Object.prototype.hasOwnProperty.call(baseMap, advance.kind)) {
      fail(`El avance "${advance.kind}" no existe en el rango ${tier}.`);
    }
    const total = slotTotal(tier, advance.kind);
    const key = `${tier}:${advance.kind}`;
    const usedCount = used.get(key) ?? 0;
    if (usedCount >= total) {
      fail(`Ya no quedan casillas de "${advance.kind}" en el rango ${tier}.`);
    }
    used.set(key, usedCount + 1);
  };

  const validateGiftCard = (cardId: string | undefined): void => {
    if (!cardId) fail('Esta subclase regala una carta: debes elegirla en el avance.');
    const card = ix.card(cardId);
    if (!card) fail('La carta de regalo no existe.');
    if (ownedCards.has(card.id) || plannedCards.has(card.id)) {
      fail('Ya tienes esa carta de regalo.');
    }
    if (!cardDomainAllowed(card.domain, cls.domains, multiclass)) {
      fail('La carta de regalo no es de un dominio accesible.');
    }
    if (cls.domains.includes(card.domain)) {
      if (card.level > level) {
        fail(`La carta de regalo no puede superar tu nivel (${level}).`);
      }
    } else if (multiclass && multiclass.domain === card.domain) {
      const cap = Math.ceil(level / 2);
      if (card.level > cap) {
        fail(`La carta de multiclase no puede superar la mitad de tu nivel (${cap}).`);
      }
    }
    plannedCards.add(card.id);
  };

  // Carta obligatoria del nivel.
  if (!rec.cardId) fail('Debes elegir la carta de dominio de este nivel.');
  const levelCard = ix.card(rec.cardId);
  if (!levelCard) fail('La carta de dominio de este nivel no existe.');
  if (ownedCards.has(levelCard.id)) fail('Ya tienes esa carta de dominio.');
  if (
    !cardLevelAllowed(
      levelCard.domain,
      levelCard.level,
      cls.domains,
      multiclass,
      level,
      Math.ceil(level / 2),
    )
  ) {
    if (!cardDomainAllowed(levelCard.domain, cls.domains, multiclass)) {
      fail('La carta de dominio no es de un dominio de tu clase.');
    }
    if (multiclass && multiclass.domain === levelCard.domain && !cls.domains.includes(levelCard.domain)) {
      fail('La carta de multiclase no puede superar la mitad de tu nivel.');
    }
    fail('La carta de dominio es de nivel mayor que el tuyo.');
  }
  plannedCards.add(levelCard.id);

  // Cambio opcional de carta.
  if (rec.swap) {
    const outEntry = (ch.cards ?? []).find((card) => card.id === rec.swap!.out);
    if (!outEntry) fail('La carta que quieres cambiar no es tuya.');
    const outCard = ix.card(rec.swap.out);
    if (!outCard) fail('La carta que quieres cambiar no existe.');
    const inCard = ix.card(rec.swap.in);
    if (!inCard) fail('La carta nueva no existe.');
    if (inCard.id === outCard.id) fail('La carta nueva debe ser distinta de la que cambias.');
    if (ownedCards.has(inCard.id)) fail('La carta nueva ya la tienes.');
    if (plannedCards.has(inCard.id)) fail('La carta nueva ya se gana en este nivel.');
    if (inCard.level > level) {
      fail('La carta nueva no puede ser de nivel mayor que el tuyo.');
    }
    if (inCard.level > outCard.level) {
      fail('La carta nueva debe ser de nivel igual o menor que la que cambias.');
    }
    if (!cardDomainAllowed(inCard.domain, cls.domains, multiclass)) {
      fail('La carta nueva no es de un dominio accesible.');
    }
    if (
      multiclass &&
      !cls.domains.includes(inCard.domain) &&
      multiclass.domain === inCard.domain &&
      inCard.level > Math.ceil(level / 2)
    ) {
      fail('La carta de multiclase no puede superar la mitad de tu nivel.');
    }
    plannedCards.add(inCard.id);
  }

  // Avances.
  for (const advance of rec.advances) {
    checkTierAndCapacity(advance);

    switch (advance.kind) {
      case 'traits': {
        const pair = advance.traits;
        if (!pair || pair.length !== 2) fail('Debes elegir dos rasgos distintos sin marcar.');
        const [first, second] = pair;
        if (first === second || !TRAITS.includes(first) || !TRAITS.includes(second)) {
          fail('Debes elegir dos rasgos distintos sin marcar.');
        }
        if (marks.includes(first) || marks.includes(second)) {
          fail('Ese rasgo ya está marcado en este rango.');
        }
        marks.push(first, second);
        break;
      }
      case 'experiences': {
        const pair = advance.experiences;
        if (!pair || pair.length !== 2) fail('Debes elegir dos Experiencias distintas.');
        const first = resolveExperience(ch, pair[0]);
        const second = resolveExperience(ch, pair[1]);
        if (!first || !second) fail('Debes elegir dos Experiencias que existan.');
        if (first.id === second.id) fail('Debes elegir dos Experiencias distintas.');
        break;
      }
      case 'card': {
        if (!advance.cardId) fail('Debes elegir una carta para este avance.');
        const card = ix.card(advance.cardId);
        if (!card) fail('La carta del avance no existe.');
        if (ownedCards.has(card.id) || plannedCards.has(card.id)) {
          fail('Ya tienes esa carta de avance.');
        }
        if (!cardDomainAllowed(card.domain, cls.domains, multiclass)) {
          fail('La carta del avance no es de un dominio accesible.');
        }
        if (cls.domains.includes(card.domain)) {
          const cap = Math.min(level, CARD_CAP_BY_TIER[advance.tier]);
          if (card.level > cap) {
            fail(`La carta del avance no puede superar el nivel ${cap} en el rango ${advance.tier}.`);
          }
        } else if (multiclass && multiclass.domain === card.domain) {
          const cap = Math.min(Math.ceil(level / 2), CARD_CAP_BY_TIER[advance.tier]);
          if (card.level > cap) {
            fail(`La carta de multiclase no puede superar la mitad de tu nivel (${cap}).`);
          }
        }
        plannedCards.add(card.id);
        break;
      }
      case 'subclass': {
        let target: 'main' | 'multi' | null = null;
        if (advance.subclassId) {
          if (advance.subclassId === ch.subclassId) target = 'main';
          else if (ch.multiclass && advance.subclassId === ch.multiclass.subclassId) target = 'multi';
          else fail('La subclase indicada no es tuya.');
        } else if (mainSubclassLevel < 3) {
          target = 'main';
        } else if (ch.multiclass && multiSubclassLevel < 3) {
          target = 'multi';
        } else {
          fail('La subclase ya está al máximo.');
        }
        if (hasAdvanceInTier(ch, advance.tier, 'multiclass', rec.advances)) {
          fail('La subclase y la multiclase no caben en el mismo rango.');
        }
        if (target === 'main') {
          if (mainSubclassLevel >= 3) fail('La subclase ya está al máximo.');
          const step = mainSubclassLevel + 1;
          const targetSubclass = ix.subclass(ch.subclassId);
          if (grantsCard(targetSubclass, step)) validateGiftCard(advance.cardId);
          else if (advance.cardId) fail('Esta subclase no regala carta en este escalón.');
          expectedCompanionExtras += companionExtraForStep(targetSubclass, step);
          mainSubclassLevel += 1;
        } else {
          if (!ch.multiclass || multiSubclassLevel >= 3) {
            fail('La subclase ya está al máximo.');
          }
          const step = multiSubclassLevel + 1;
          const targetSubclass = ix.subclass(ch.multiclass!.subclassId);
          if (grantsCard(targetSubclass, step)) validateGiftCard(advance.cardId);
          else if (advance.cardId) fail('Esta subclase no regala carta en este escalón.');
          expectedCompanionExtras += companionExtraForStep(targetSubclass, step);
          multiSubclassLevel += 1;
        }
        break;
      }
      case 'proficiency': {
        if (advance.tier < 3) fail('La Competencia solo se puede mejorar desde el rango 3.');
        break;
      }
      case 'multiclass': {
        if (ch.multiclass) fail('Ya multiclasteaste una vez.');
        if (advance.tier < 3) fail('La multiclase solo está disponible desde el rango 3.');
        if (hasAdvanceInTier(ch, advance.tier, 'subclass', rec.advances)) {
          fail('La subclase y la multiclase no caben en el mismo rango.');
        }
        if (!advance.classId) fail('Debes elegir una clase para multiclasear.');
        const newCls = ix.cls(advance.classId);
        if (!newCls) fail('La clase de multiclase no existe.');
        if (newCls.id === ch.classId) fail('No puedes multiclasear con tu misma clase.');
        if (!advance.subclassId) fail('Debes elegir una subclase de la clase nueva.');
        const newSub = ix.subclass(advance.subclassId);
        if (!newSub || newSub.classId !== newCls.id) {
          fail('La subclase de multiclase no es de esa clase.');
        }
        if (!advance.domain || !newCls.domains.includes(advance.domain)) {
          fail('El dominio de multiclase debe ser de la clase nueva.');
        }
        if (grantsCard(newSub!, 1)) validateGiftCard(advance.cardId);
        else if (advance.cardId) fail('Esta subclase no regala carta en este escalón.');
        expectedCompanionExtras += companionExtraForStep(newSub!, 1);
        break;
      }
      case 'hp':
      case 'stress':
      case 'evasion':
        break;
    }
  }

  if (rec.advances.filter((advance) => advance.kind === 'multiclass').length > 1) {
    fail('Ya multiclasteaste una vez.');
  }

  // Logros de nivel.
  const achievement = level === 2 || level === 5 || level === 8;
  if (achievement) {
    if (!rec.newExperience) fail('Debes elegir una nueva Experiencia en este nivel.');
    const name = (rec.newExperience.name ?? '').trim();
    if (name.length < 1 || name.length > 60) {
      fail('La nueva Experiencia debe tener entre 1 y 60 letras.');
    }
    if (rec.newExperience.value !== 2) {
      fail('La nueva Experiencia debe empezar en +2.');
    }
    if (
      (ch.experiences ?? []).some(
        (experience) => experience.name.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      fail('La nueva Experiencia debe ser distinta de las que ya tienes.');
    }
  } else if (rec.newExperience) {
    fail('Solo se gana una Experiencia nueva en los niveles 2, 5 y 8.');
  }

  // Compañero.
  const companionExperience =
    typeof rec.companionExperience === 'string' ? rec.companionExperience.trim() : '';
  const extras = rec.companionExtra ?? [];
  if (!ch.companion) {
    if (rec.companionUpgrade) fail('Este personaje no tiene compañero.');
    if (extras.length > 0) fail('Este personaje no tiene compañero.');
    if (companionExperience) fail('Este personaje no tiene compañero.');
  } else {
    if (achievement) {
      if (companionExperience.length > 60) {
        fail('La Experiencia del compañero puede tener como mucho 60 letras.');
      }
    } else if (companionExperience) {
      fail('Solo se gana una Experiencia de compañero en los niveles 2, 5 y 8.');
    }
    if (!rec.companionUpgrade) fail('Elige una mejora para tu compañero.');
    if (!Array.isArray(extras)) fail('Las mejoras extra del compañero no son válidas.');
    if (extras.length !== expectedCompanionExtras) {
      if (expectedCompanionExtras > 0) {
        fail(`Este escalón de subclase da ${expectedCompanionExtras} mejora(s) extra de compañero.`);
      }
      fail('Esta subclase no da mejoras extra de compañero en este nivel.');
    }
    const sim = cloneValue(ch.companion);
    const chain: CompanionUpgrade[] = [rec.companionUpgrade, ...extras];
    for (const upgrade of chain) {
      if (!COMPANION_UPGRADES.includes(upgrade)) {
        fail('La mejora del compañero no existe.');
      }
      if (!upgradeAvailable(sim, upgrade)) {
        fail('Esa mejora del compañero no está disponible.');
      }
      applyCompanionUpgrade(sim, upgrade);
    }
  }
}

function applyCompanionUpgrade(companion: Companion, upgrade: CompanionUpgrade): void {
  companion.upgrades = [...(companion.upgrades ?? []), upgrade];
  switch (upgrade) {
    case 'intelligent': {
      const first = companion.experiences[0];
      if (first) first.value += 1;
      break;
    }
    case 'viciousDie': {
      const next = nextUpgradeStep(companion.die);
      if (next !== null) companion.die = next;
      break;
    }
    case 'viciousRange': {
      const next = nextRangeStep(companion.range);
      if (next !== null) companion.range = next;
      break;
    }
    case 'resilient': {
      companion.stressMax = Math.min(12, companion.stressMax + 1);
      break;
    }
    case 'aware': {
      companion.evasion += 2;
      break;
    }
    case 'light':
    case 'comfort':
    case 'armored':
    case 'bonded':
      break;
  }
}

function addCardToCharacter(next: Character, cardId: string): void {
  const hand = next.cards.filter((card) => card.loadout).length;
  next.cards.push({ id: cardId, loadout: hand < 5 });
}

export function applyLevel(
  ch: Character,
  rec: LevelRecord,
  ix: ContentIndex,
  newId: () => string,
): Character {
  if ((ch.levelsPending ?? 0) <= 0) fail('No tienes niveles pendientes por subir.');
  validateLevel(ch, rec, ix);

  const next = cloneValue(ch);
  const level = targetLevelOf(ch);
  const baseMarks = baseTraitMarks(ch, level);
  next.traitMarks = [...baseMarks];
  const advanceCardIds: string[] = [];

  for (const advance of rec.advances) {
    switch (advance.kind) {
      case 'traits': {
        for (const trait of advance.traits ?? []) {
          next.traits[trait] = (next.traits[trait] ?? 0) + 1;
          if (!next.traitMarks.includes(trait)) next.traitMarks.push(trait);
        }
        break;
      }
      case 'hp':
        next.bonus.hp += 1;
        break;
      case 'stress':
        next.bonus.stress += 1;
        break;
      case 'evasion':
        next.bonus.evasion += 1;
        break;
      case 'proficiency':
        next.bonus.proficiency += 1;
        break;
      case 'experiences': {
        for (const key of advance.experiences ?? []) {
          const experience = resolveExperience(next, key);
          if (experience) experience.value += 1;
        }
        break;
      }
      case 'card': {
        if (advance.cardId) advanceCardIds.push(advance.cardId);
        break;
      }
      case 'subclass': {
        if (advance.subclassId && next.multiclass && advance.subclassId === next.multiclass.subclassId) {
          next.multiclass.subclassLevel = Math.min(3, next.multiclass.subclassLevel + 1) as 1 | 2 | 3;
        } else if (!advance.subclassId && next.subclassLevel >= 3 && next.multiclass) {
          next.multiclass.subclassLevel = Math.min(3, next.multiclass.subclassLevel + 1) as 1 | 2 | 3;
        } else {
          next.subclassLevel = Math.min(3, next.subclassLevel + 1) as 1 | 2 | 3;
        }
        if (advance.cardId) advanceCardIds.push(advance.cardId);
        break;
      }
      case 'multiclass': {
        next.multiclass = {
          classId: advance.classId!,
          subclassId: advance.subclassId!,
          domain: advance.domain as Domain,
          subclassLevel: 1,
        };
        if (advance.cardId) advanceCardIds.push(advance.cardId);
        break;
      }
    }
  }

  if (rec.newExperience) {
    next.experiences.push({
      id: rec.newExperience.id || newId(),
      name: rec.newExperience.name.trim(),
      value: 2,
    });
    if (next.companion && (level === 2 || level === 5 || level === 8)) {
      const companionName =
        (rec.companionExperience ?? '').trim() || rec.newExperience.name.trim();
      next.companion.experiences.push({
        id: newId(),
        name: companionName,
        value: 2,
      });
    }
  }

  const cardToLoadout = new Map(next.cards.map((card) => [card.id, card.loadout]));
  if (rec.swap) {
    const index = next.cards.findIndex((card) => card.id === rec.swap!.out);
    if (index >= 0) {
      const loadout = cardToLoadout.get(rec.swap.out) ?? false;
      next.cards[index] = { id: rec.swap.in, loadout };
    }
  }
  addCardToCharacter(next, rec.cardId);
  for (const cardId of advanceCardIds) addCardToCharacter(next, cardId);

  if (next.companion && rec.companionUpgrade) {
    applyCompanionUpgrade(next.companion, rec.companionUpgrade);
    for (const extra of rec.companionExtra ?? []) {
      applyCompanionUpgrade(next.companion, extra);
    }
  }

  next.level = level;
  next.levels = [...next.levels, cloneValue(rec)];
  next.levelsPending = Math.max(0, (next.levelsPending ?? 0) - 1);
  return next;
}

function uniqueExperienceName(ch: Character, targetLevel: number): string {
  const base = `Experiencia ${targetLevel}`;
  let name = base;
  let counter = 1;
  const existing = new Set(
    (ch.experiences ?? []).map((experience) => experience.name.trim().toLowerCase()),
  );
  while (existing.has(name.toLowerCase())) {
    counter += 1;
    name = `${base} (${counter})`;
  }
  return name.slice(0, 60);
}

function chooseLevelCard(
  ch: Character,
  ix: ContentIndex,
  targetLevel: number,
  multiclass: EffectiveMulticlass | null,
  pick: <T>(list: T[]) => T,
): string {
  const cls = ix.cls(ch.classId);
  if (!cls) fail('La clase del personaje no existe.');
  const owned = new Set((ch.cards ?? []).map((card) => card.id));
  const candidates = ix.pack.cards.filter((card) => {
    if (owned.has(card.id)) return false;
    return cardLevelAllowed(
      card.domain,
      card.level,
      cls.domains,
      multiclass,
      targetLevel,
      Math.ceil(targetLevel / 2),
    );
  });
  if (candidates.length === 0) fail('No hay cartas de dominio disponibles para este nivel.');
  return pick(candidates.map((card) => card.id));
}

function buildAdvance(
  kind: AdvanceKind,
  tier: 2 | 3 | 4,
  ch: Character,
  ix: ContentIndex,
  targetLevel: number,
  recSoFar: LevelRecord,
  pick: <T>(list: T[]) => T,
): Advance | null {
  const cls = ix.cls(ch.classId);
  if (!cls) return null;

  const planned = recSoFar.advances;
  const multiclass = effectiveMulticlass(ch, planned);
  const currentMarks = [...baseTraitMarks(ch, targetLevel)];
  for (const advance of planned) {
    if (advance.kind === 'traits') currentMarks.push(...(advance.traits ?? []));
  }
  const plannedCards = new Set<string>([recSoFar.cardId].filter(Boolean));
  for (const advance of planned) {
    if (advance.cardId) plannedCards.add(advance.cardId);
  }
  if (recSoFar.swap) plannedCards.add(recSoFar.swap.in);
  const owned = new Set((ch.cards ?? []).map((card) => card.id));
  const used = usedSlots(ch);
  for (const advance of planned) {
    const key = `${advance.tier}:${advance.kind}`;
    used.set(key, (used.get(key) ?? 0) + 1);
  }

  if ((used.get(`${tier}:${kind}`) ?? 0) >= slotTotal(tier, kind)) return null;
  if (!Object.prototype.hasOwnProperty.call(TIER_BASE[tier], kind)) return null;

  const pickGiftCard = (effective: EffectiveMulticlass | null): string | null => {
    const candidates = ix.pack.cards.filter((card) => {
      if (owned.has(card.id) || plannedCards.has(card.id)) return false;
      return cardLevelAllowed(
        card.domain,
        card.level,
        cls.domains,
        effective,
        targetLevel,
        Math.ceil(targetLevel / 2),
      );
    });
    if (candidates.length === 0) return null;
    return pick(candidates.map((card) => card.id));
  };

  switch (kind) {
    case 'traits': {
      const unmarked = TRAITS.filter((trait) => !currentMarks.includes(trait));
      if (unmarked.length < 2) return null;
      const first = pick([...unmarked]);
      const rest = unmarked.filter((trait) => trait !== first);
      const second = pick(rest);
      return { kind, tier, traits: [first, second] };
    }
    case 'hp':
      return { kind, tier };
    case 'stress':
      return { kind, tier };
    case 'evasion':
      return { kind, tier };
    case 'proficiency':
      if (tier < 3) return null;
      return { kind, tier };
    case 'experiences': {
      const experiences = ch.experiences ?? [];
      if (experiences.length < 2) return null;
      const first = pick([...experiences]);
      const rest = experiences.filter((experience) => experience.id !== first.id);
      if (rest.length === 0) return null;
      const second = pick(rest);
      return { kind, tier, experiences: [first.id, second.id] };
    }
    case 'card': {
      const capMain = Math.min(targetLevel, CARD_CAP_BY_TIER[tier]);
      const capMulti = Math.min(Math.ceil(targetLevel / 2), CARD_CAP_BY_TIER[tier]);
      const candidates = ix.pack.cards.filter((card) => {
        if (owned.has(card.id) || plannedCards.has(card.id)) return false;
        if (!cardDomainAllowed(card.domain, cls.domains, multiclass)) return false;
        if (cls.domains.includes(card.domain)) return card.level <= capMain;
        return card.level <= capMulti;
      });
      if (candidates.length === 0) return null;
      const cardId = pick(candidates.map((card) => card.id));
      return { kind, tier, cardId };
    }
    case 'subclass': {
      if (tier < 3) return null;
      if (hasAdvanceInTier(ch, tier, 'multiclass', planned)) return null;
      if (hasAdvanceInTier(ch, tier, 'subclass', planned)) return null;
      const plannedSubclasses = planned.filter((advance) => advance.kind === 'subclass');
      let mainLevel = ch.subclassLevel;
      let multiLevel = ch.multiclass?.subclassLevel ?? 0;
      for (const plannedAdvance of plannedSubclasses) {
        if (plannedAdvance.subclassId === ch.subclassId) mainLevel += 1;
        else if (ch.multiclass && plannedAdvance.subclassId === ch.multiclass.subclassId) {
          multiLevel += 1;
        } else if (mainLevel < 3) mainLevel += 1;
        else if (ch.multiclass && multiLevel < 3) multiLevel += 1;
      }
      let targetId: string | null = null;
      let targetStep = 0;
      if (mainLevel < 3) {
        targetId = ch.subclassId;
        targetStep = mainLevel + 1;
      } else if (ch.multiclass && multiLevel < 3) {
        targetId = ch.multiclass.subclassId;
        targetStep = multiLevel + 1;
      }
      if (!targetId) return null;
      const targetSubclass = ix.subclass(targetId);
      if (!grantsCard(targetSubclass, targetStep)) {
        return { kind, tier, subclassId: targetId };
      }
      const giftId = pickGiftCard(multiclass);
      if (!giftId) return null;
      return { kind, tier, subclassId: targetId, cardId: giftId };
    }
    case 'multiclass': {
      if (tier < 3) return null;
      if (ch.multiclass) return null;
      if (hasAdvanceInTier(ch, tier, 'subclass', planned)) return null;
      if (hasAdvanceInTier(ch, tier, 'multiclass', planned)) return null;
      const classes = ix.pack.classes.filter((candidate) => candidate.id !== ch.classId);
      if (classes.length === 0) return null;
      const newCls = pick(classes);
      const subclasses = newCls.subclasses
        .map((id) => ix.subclass(id))
        .filter((candidate): candidate is SubclassDef => Boolean(candidate));
      if (subclasses.length === 0) return null;
      const newSub = pick(subclasses);
      const domain = pick([...newCls.domains]);
      const nextMulticlass: EffectiveMulticlass = {
        classId: newCls.id,
        subclassId: newSub.id,
        domain,
        subclassLevel: 1,
      };
      if (grantsCard(newSub, 1)) {
        const giftId = pickGiftCard(nextMulticlass);
        if (!giftId) return null;
        return {
          kind,
          tier,
          classId: newCls.id,
          subclassId: newSub.id,
          domain,
          cardId: giftId,
        };
      }
      return {
        kind,
        tier,
        classId: newCls.id,
        subclassId: newSub.id,
        domain,
      };
    }
  }
}

function expectedCompanionExtrasForAdvances(
  ch: Character,
  advances: readonly Advance[],
  ix: ContentIndex,
): number {
  let mainLevel = ch.subclassLevel;
  let multiLevel = ch.multiclass?.subclassLevel ?? 0;
  let total = 0;
  for (const advance of advances) {
    if (advance.kind === 'subclass') {
      let target: 'main' | 'multi' | null = null;
      if (advance.subclassId) {
        if (advance.subclassId === ch.subclassId) target = 'main';
        else if (ch.multiclass && advance.subclassId === ch.multiclass.subclassId) target = 'multi';
      } else if (mainLevel < 3) target = 'main';
      else if (ch.multiclass && multiLevel < 3) target = 'multi';
      if (target === 'main') {
        total += companionExtraForStep(ix.subclass(ch.subclassId), mainLevel + 1);
        mainLevel += 1;
      } else if (target === 'multi' && ch.multiclass) {
        total += companionExtraForStep(ix.subclass(ch.multiclass.subclassId), multiLevel + 1);
        multiLevel += 1;
      }
    } else if (advance.kind === 'multiclass') {
      total += companionExtraForStep(advance.subclassId ? ix.subclass(advance.subclassId) : undefined, 1);
    }
  }
  return total;
}

function buildAutoRecord(
  ch: Character,
  targetLevel: number,
  achievement: boolean,
  cardId: string,
  newId: () => string,
): LevelRecord {
  return {
    level: targetLevel,
    advances: [],
    cardId,
    swap: null,
    newExperience: achievement
      ? {
          id: newId(),
          name: uniqueExperienceName(ch, targetLevel),
          value: 2,
        }
      : null,
    companionUpgrade: null,
  };
}

export function autoLevel(
  ch: Character,
  ix: ContentIndex,
  pick: <T>(list: T[]) => T,
  newId: () => string,
): LevelRecord {
  const targetLevel = targetLevelOf(ch);
  const currentTier = Math.max(2, Math.min(4, tierOf(targetLevel))) as 2 | 3 | 4;
  const achievement = targetLevel === 2 || targetLevel === 5 || targetLevel === 8;

  const baseMulticlass = effectiveMulticlass(ch, []);
  const cardId = chooseLevelCard(ch, ix, targetLevel, baseMulticlass, pick);

  const preferred: Record<number, AdvanceKind[]> = {
    2: ['traits', 'hp'],
    3: ['stress', 'experiences'],
    4: ['evasion', 'card'],
    5: ['subclass', 'traits'],
    6: ['proficiency'],
    7: ['experiences', 'card'],
    8: ['subclass', 'traits'],
    9: ['proficiency'],
    10: ['experiences', 'card'],
  };
  const order = preferred[targetLevel] ?? ['traits', 'hp'];

  const makeBase = (): LevelRecord =>
    buildAutoRecord(ch, targetLevel, achievement, cardId, newId);

  const finalize = (rec: LevelRecord): LevelRecord | null => {
    if (achievement && ch.companion) rec.companionExperience = '';
    if (!ch.companion) {
      rec.companionUpgrade = null;
      delete rec.companionExtra;
      return rec;
    }
    const sim = cloneValue(ch.companion);
    const pickUpgrade = (): CompanionUpgrade | null => {
      const list = availableUpgradesFor(sim);
      if (list.length === 0) return null;
      const upgrade = pick([...list]);
      applyCompanionUpgrade(sim, upgrade);
      return upgrade;
    };
    const normal = pickUpgrade();
    if (!normal) return null;
    rec.companionUpgrade = normal;
    const extraCount = expectedCompanionExtrasForAdvances(ch, rec.advances, ix);
    const extras: CompanionUpgrade[] = [];
    for (let index = 0; index < extraCount; index += 1) {
      const extra = pickUpgrade();
      if (!extra) return null;
      extras.push(extra);
    }
    if (extraCount > 0) rec.companionExtra = extras;
    else delete rec.companionExtra;
    return rec;
  };

  const tryBuild = (kinds: AdvanceKind[]): LevelRecord | null => {
    const rec = makeBase();
    for (const kind of kinds) {
      const advance = buildAdvance(kind, currentTier, ch, ix, targetLevel, rec, pick);
      if (!advance) return rec.advances.length > 0 ? rec : null;
      rec.advances.push(advance);
    }
    return rec;
  };

  let lastError: unknown = null;
  const accept = (rec: LevelRecord | null): LevelRecord | null => {
    if (!rec) return null;
    try {
      validateLevel(ch, rec, ix);
      return rec;
    } catch (error) {
      lastError = error;
      return null;
    }
  };

  const preferredRecord = tryBuild(order);
  if (preferredRecord && preferredRecord.advances.length > 0) {
    const accepted = accept(finalize(preferredRecord));
    if (accepted) return accepted;
  }

  const singleFallbacks: AdvanceKind[] = [
    'traits',
    'hp',
    'stress',
    'experiences',
    'card',
    'evasion',
    'subclass',
  ];
  for (const first of singleFallbacks) {
    for (const second of singleFallbacks) {
      const rec = makeBase();
      const a = buildAdvance(first, currentTier, ch, ix, targetLevel, rec, pick);
      if (!a) continue;
      rec.advances.push(a);
      if (ADVANCE_COST[first] === 2) {
        const accepted = accept(finalize(rec));
        if (accepted) return accepted;
        continue;
      }
      const b = buildAdvance(second, currentTier, ch, ix, targetLevel, rec, pick);
      if (!b) continue;
      rec.advances.push(b);
      if (ADVANCE_COST[second] === 2) continue;
      const accepted = accept(finalize(rec));
      if (accepted) return accepted;
    }
  }
  for (const costTwo of ['proficiency', 'multiclass'] as AdvanceKind[]) {
    const rec = makeBase();
    const advance = buildAdvance(costTwo, currentTier, ch, ix, targetLevel, rec, pick);
    if (advance) {
      rec.advances.push(advance);
      const accepted = accept(finalize(rec));
      if (accepted) return accepted;
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new RuleError('No se encontró una subida de nivel válida.');
}
