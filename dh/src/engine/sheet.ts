import { TRAITS } from '../shared/types.ts';
import type {
  AttackOption,
  Character,
  DamageType,
  EffectArmor,
  EffectAttack,
  EffectChange,
  EffectDef,
  EffectWhen,
  Feature,
  FeatureOrigin,
  Formula,
  Part,
  RollKind,
  Sheet,
  SheetFeature,
  Tier,
  Trait,
  ConditionId,
  CardDef,
  CommunityDef,
  TransformationDef,
  ArmorDef,
  WeaponDef,
  BeastformDef,
  ClassDef,
} from '../shared/types.ts';
import type { ContentIndex } from './content.ts';
import { RuleError } from './error.ts';
import { describeFormula, evalNumber } from './formula.ts';
import type { Vars } from './formula.ts';
import { tokensOf } from './resources.ts';

const TRAIT_LABEL: Record<Trait, string> = {
  agility: 'Agilidad',
  strength: 'Fuerza',
  finesse: 'Destreza',
  instinct: 'Instinto',
  presence: 'Presencia',
  knowledge: 'Conocimiento',
};

const VARIABLE_NAMES = [
  'prof',
  'tier',
  'level',
  'cast',
  'scale',
  'stacks',
  'itemTier',
  'agility',
  'strength',
  'finesse',
  'instinct',
  'presence',
  'knowledge',
  'hpMax',
  'hpMarked',
  'stressMax',
  'stressMarked',
  'armorMax',
  'armorMarked',
  'hope',
  'fear',
  'partySize',
  'patronDie',
  'comboDie',
] as const;

export function tierOf(level: number): Tier {
  if (level >= 8) return 4;
  if (level >= 5) return 3;
  if (level >= 2) return 2;
  return 1;
}

function achievementProf(level: number): number {
  let value = 0;
  if (level >= 2) value++;
  if (level >= 5) value++;
  if (level >= 8) value++;
  return value;
}

export function emptySheetVars(): Vars {
  const vars: Vars = {};
  for (const name of VARIABLE_NAMES) vars[name] = 0;
  return vars;
}

function makeVars(
  ch: Character,
  tier: Tier,
  prof: number,
  cast: number,
  traits: Record<Trait, number>,
  hpMax: number,
  stressMax: number,
  armorMax: number,
): Vars {
  return {
    prof,
    tier,
    level: ch.level,
    cast,
    scale: 1,
    stacks: 1,
    itemTier: 1,
    ...traits,
    hpMax,
    hpMarked: ch.marks?.hp ?? 0,
    stressMax,
    stressMarked: ch.marks?.stress ?? 0,
    armorMax,
    armorMarked: ch.marks?.armor ?? 0,
    hope: ch.hope ?? 0,
    fear: 0,
    partySize: 1,
    patronDie: ch.level >= 5 ? 8 : 6,
    comboDie: 6,
  };
}

export function varsOf(ch: Character, sheet: Sheet): Vars {
  return makeVars(
    ch,
    sheet.tier,
    sheet.prof,
    sheet.cast?.value ?? 0,
    sheet.traits,
    sheet.hpMax,
    sheet.stressMax,
    sheet.armorMax,
  );
}

interface CollectedFeature {
  feature: Feature;
  origin: FeatureOrigin;
  sourceId: string;
  sourceName: string;
}

export interface EffectEntry {
  id: string;
  name: string;
  changes: EffectChange[];
  armor?: EffectArmor;
  attack?: EffectAttack;
  when: EffectWhen[];
  stacks: number;
  vars: Record<string, number>;
  sourceId: string;
  sourceName: string;
  sourceWeaponId: string | null;
  itemTier: number | null;
}

interface Collected {
  cls: ClassDef;
  castTraits: Trait[];
  features: CollectedFeature[];
  effects: EffectEntry[];
  weapons: { def: WeaponDef; slot: 'primary' | 'secondary' }[];
  armorDef: ArmorDef | undefined;
  beastformDef: BeastformDef | undefined;
  beastformActive: boolean;
  beastformAttack: EffectAttack | undefined;
  unavailableSpells: string[];
  relicWarning: boolean;
}

function hasLightInDark(ch: Character): boolean {
  const upgrades = ch.companion?.upgrades ?? [];
  return upgrades.some((upgrade) => upgrade === 'light' || String(upgrade) === 'Light in the Dark');
}

function collectCharacter(ch: Character, ix: ContentIndex): Collected {
  const cls = ix.cls(ch.classId);
  if (!cls) throw new RuleError(`Clase desconocida: ${ch.classId}`);
  const toggles = new Set(ch.toggles ?? []);
  const features: CollectedFeature[] = [];
  const effects: EffectEntry[] = [];
  const weapons: { def: WeaponDef; slot: 'primary' | 'secondary' }[] = [];
  const unavailableSpells: string[] = [];

  const addEffect = (
    effect: EffectDef,
    sourceId: string,
    sourceName: string,
    sourceWeaponId: string | null,
    itemTier: number | null,
  ): void => {
    effects.push({
      id: effect.id,
      name: effect.name,
      changes: effect.changes ?? [],
      armor: effect.armor,
      attack: effect.attack,
      when: effect.when ?? [],
      stacks: effect.stacks?.start ?? 1,
      vars: {},
      sourceId,
      sourceName,
      sourceWeaponId,
      itemTier,
    });
  };

  const addFeature = (
    feature: Feature | null | undefined,
    origin: FeatureOrigin,
    sourceId: string,
    sourceName: string,
    sourceWeaponId: string | null = null,
    itemTier: number | null = null,
  ): void => {
    if (!feature) return;
    features.push({ feature, origin, sourceId, sourceName });
    for (const effect of feature.effects ?? []) {
      const implicitAlways = effect.always === undefined && effect.toggle !== true;
      if (effect.always === true || implicitAlways || toggles.has(effect.id)) {
        addEffect(effect, sourceId, sourceName, sourceWeaponId, itemTier);
      }
    }
  };

  // Clase principal y su clase extra de multiclase.
  for (const feature of cls.features ?? []) addFeature(feature, 'class', cls.id, cls.name);
  addFeature(cls.hope, 'hope', cls.id, cls.name);

  const extraClass = ch.multiclass ? ix.cls(ch.multiclass.classId) : undefined;
  if (extraClass) {
    for (const feature of extraClass.features ?? []) addFeature(feature, 'class', extraClass.id, extraClass.name);
  }

  const subclassDef = ix.subclass(ch.subclassId);
  const addSubclassFeatures = (
    def: ReturnType<ContentIndex['subclass']>,
    level: number,
  ): void => {
    if (!def) return;
    if (level >= 1) {
      for (const feature of def.foundation ?? []) addFeature(feature, 'subclass', def.id, def.name);
    }
    if (level >= 2) {
      for (const feature of def.specialization ?? []) addFeature(feature, 'subclass', def.id, def.name);
    }
    if (level >= 3) {
      for (const feature of def.mastery ?? []) addFeature(feature, 'subclass', def.id, def.name);
    }
  };
  addSubclassFeatures(subclassDef, ch.subclassLevel);
  const extraSubclass = ch.multiclass ? ix.subclass(ch.multiclass.subclassId) : undefined;
  if (ch.multiclass) addSubclassFeatures(extraSubclass, ch.multiclass.subclassLevel);

  // Ascendencia, comunidad y transformación.
  const ancestryDef = ix.ancestry(ch.ancestryId);
  if (ancestryDef) {
    if (ch.ancestryMixId) {
      addFeature(ancestryDef.first, 'ancestry', ancestryDef.id, ancestryDef.name);
      const mix = ix.ancestry(ch.ancestryMixId);
      if (mix) addFeature(mix.second, 'ancestry', mix.id, mix.name);
    } else {
      addFeature(ancestryDef.first, 'ancestry', ancestryDef.id, ancestryDef.name);
      addFeature(ancestryDef.second, 'ancestry', ancestryDef.id, ancestryDef.name);
    }
  }
  const communityDef: CommunityDef | undefined = ix.community(ch.communityId);
  if (communityDef) addFeature(communityDef.feature, 'community', communityDef.id, communityDef.name);
  const transformationDef: TransformationDef | undefined = ch.transformationId
    ? ix.transformation(ch.transformationId)
    : undefined;
  if (transformationDef) {
    for (const feature of transformationDef.features ?? []) {
      addFeature(feature, 'transformation', transformationDef.id, transformationDef.name);
    }
  }

  const beastformActive = ch.beastformId !== null && ch.beastformId !== undefined && ch.beastformId !== '';
  const beastformDef = ch.beastformId ? ix.beastform(ch.beastformId) : undefined;
  const beastformAttack = beastformDef?.effects.find((effect) => effect.attack)?.attack;

  // Cartas en la mano.
  for (const owned of ch.cards ?? []) {
    if (!owned.loadout) continue;
    const card: CardDef | undefined = ix.card(owned.id);
    if (!card) continue;
    if (beastformActive && card.type === 'spell') {
      unavailableSpells.push(card.name);
      continue;
    }
    addFeature(card.feature, 'card', card.id, card.name);
  }

  // Armas y armadura puestas.
  if (!beastformActive) {
    if (ch.equip?.primary) {
      const weapon = ix.weapon(ch.equip.primary);
      if (weapon) {
        weapons.push({ def: weapon, slot: 'primary' });
        for (const feature of weapon.features ?? []) {
          addFeature(feature, 'weapon', weapon.id, weapon.name, weapon.id, weapon.tier);
        }
      }
    }
    if (ch.equip?.secondary) {
      const weapon = ix.weapon(ch.equip.secondary);
      if (weapon) {
        weapons.push({ def: weapon, slot: 'secondary' });
        for (const feature of weapon.features ?? []) {
          addFeature(feature, 'weapon', weapon.id, weapon.name, weapon.id, weapon.tier);
        }
      }
    }
  }
  const armorDef = ch.equip?.armor ? ix.armor(ch.equip.armor) : undefined;
  if (armorDef) {
    for (const feature of armorDef.features ?? []) {
      addFeature(feature, 'armor', armorDef.id, armorDef.name, null, armorDef.tier);
    }
  }

  // Objetos llevados: sus efectos siempre activos cuentan una vez por definición.
  const seenItems = new Set<string>();
  let hasRelic = false;
  let relicWarning = false;
  for (const item of ch.items ?? []) {
    if (!item.defId || (item.qty ?? 0) <= 0) continue;
    const def = ix.item(item.defId);
    if (!def || def.kind === 'consumable') continue;
    if (seenItems.has(def.id)) continue;
    const isRelic = def.nameEn.endsWith('Relic');
    if (isRelic) {
      if (hasRelic) {
        relicWarning = true;
        continue;
      }
      hasRelic = true;
    }
    seenItems.add(def.id);
    for (const effect of def.effects ?? []) {
      if (effect.always === true) addEffect(effect, def.id, def.name, null, null);
    }
  }

  // Efectos activos guardados en el personaje.
  for (const active of ch.effects ?? []) {
    effects.push({
      id: active.id,
      name: active.name,
      changes: active.changes ?? [],
      armor: active.armor,
      attack: active.attack,
      when: active.when ?? [],
      stacks: active.stacks ?? 1,
      vars: { ...(active.vars ?? {}) },
      sourceId: active.from ?? '',
      sourceName: active.from ?? '',
      sourceWeaponId: null,
      itemTier: null,
    });
  }

  // Forma bestial: sus rasgos y efectos están activos mientras dura.
  if (beastformDef) {
    for (const feature of beastformDef.features ?? []) {
      addFeature(feature, 'beastform', beastformDef.id, beastformDef.name, null, beastformDef.tier);
    }
    for (const effect of beastformDef.effects ?? []) {
      addEffect(effect, beastformDef.id, beastformDef.name, null, beastformDef.tier);
    }
  }

  const castTraits: Trait[] = [];
  if (subclassDef?.cast) castTraits.push(subclassDef.cast);
  if (extraSubclass?.cast && extraSubclass.cast !== subclassDef?.cast) castTraits.push(extraSubclass.cast);
  return {
    cls,
    castTraits,
    features,
    effects,
    weapons,
    armorDef,
    beastformDef,
    beastformActive,
    beastformAttack,
    unavailableSpells,
    relicWarning,
  };
}

function withEffectVars(base: Vars, entry: EffectEntry): Vars {
  const vars: Vars = { ...base, stacks: entry.stacks };
  if (entry.itemTier !== null) vars.itemTier = entry.itemTier;
  for (const [name, value] of Object.entries(entry.vars)) {
    if (typeof value === 'number') vars[name] = value;
  }
  vars.stacks = entry.stacks;
  return vars;
}

function evalCompare(when: Extract<EffectWhen, { type: 'compare' }>, vars: Vars): boolean {
  const left = evalNumber(when.left, vars);
  const right = evalNumber(when.right, vars);
  switch (when.op) {
    case '>=':
      return left >= right;
    case '>':
      return left > right;
    case '<=':
      return left <= right;
    case '<':
      return left < right;
    case '==':
      return left === right;
  }
}

type WhenType = EffectWhen['type'];

function isDefenseKey(key: string): boolean {
  return (
    key === 'armor.perHit' ||
    key === 'armor.steps' ||
    key === 'severity.down' ||
    key.startsWith('reduce.') ||
    key.startsWith('stressReduce.') ||
    key === 'hpTaken.multiply'
  );
}

function relevantConditions(key: string): readonly WhenType[] {
  if (key.startsWith('roll.')) return ['roll', 'weapon', 'duality', 'compare'];
  if (
    key.startsWith('damage.') ||
    key === 'proficiency' ||
    key.startsWith('target.') ||
    key === 'anyDamageType'
  ) {
    return ['weapon', 'damage', 'roll', 'compare'];
  }
  if (isDefenseKey(key)) return ['damage', 'compare'];
  return ['compare'];
}

function conditionsApplyForSheet(
  entry: EffectEntry,
  key: string,
  vars: Vars,
  hit?: { types: readonly DamageType[] },
): boolean {
  const relevant = relevantConditions(key);
  for (const condition of entry.when ?? []) {
    if (!relevant.includes(condition.type)) continue;
    if (condition.type === 'compare') {
      if (!evalCompare(condition, vars)) return false;
    } else if (condition.type === 'damage' && isDefenseKey(key)) {
      if (!hit || !hit.types.includes(condition.damage)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function matchesBonusCondition(
  entry: EffectEntry,
  condition: EffectWhen,
  context: BonusContext,
  vars: Vars,
  ch: Character,
): boolean {
  if (condition.type === 'compare') return evalCompare(condition, vars);
  if (condition.type === 'weapon') {
    const weaponId = context.weaponId ?? null;
    if (condition.which === 'primary') {
      if (!weaponId) return false;
      return weaponId === ch.equip?.primary || weaponId === 'primary';
    }
    if (condition.which === 'same') {
      return Boolean(weaponId) && entry.sourceWeaponId !== null && weaponId === entry.sourceWeaponId;
    }
    return Boolean(weaponId) && weaponId !== 'unarmed' && weaponId !== 'form' && weaponId !== 'companion';
  }
  if (condition.type === 'damage') return (context.types ?? []).includes(condition.damage);
  if (condition.type === 'roll') {
    if (condition.kinds.length > 0 && !condition.kinds.includes(context.kind)) return false;
    if (
      condition.traits.length > 0 &&
      (context.trait === undefined || !condition.traits.includes(context.trait))
    ) {
      return false;
    }
    return true;
  }
  if (condition.type === 'duality') {
    return context.duality === undefined || context.duality === condition.result;
  }
  return false;
}

function conditionsMatchForBonus(
  entry: EffectEntry,
  key: string,
  context: BonusContext,
  vars: Vars,
  ch: Character,
): boolean {
  const relevant = relevantConditions(key);
  for (const condition of entry.when ?? []) {
    if (!relevant.includes(condition.type)) continue;
    if (!matchesBonusCondition(entry, condition, context, vars, ch)) return false;
  }
  return true;
}

function applyOp(current: number, op: EffectChange['op'], value: number): { next: number; delta: number } {
  let next: number;
  switch (op) {
    case 'add':
      next = current + value;
      break;
    case 'subtract':
      next = current - value;
      break;
    case 'override':
      next = value;
      break;
    case 'multiply':
      next = current * value;
      break;
    case 'upgrade':
      next = Math.max(current, value);
      break;
    case 'downgrade':
      next = Math.min(current, value);
      break;
  }
  return { next, delta: next - current };
}

function pushPart(parts: Part[], label: string, value: number): void {
  parts.push({ label, value });
}

function highestTrait(traits: Record<Trait, number>, candidates: readonly Trait[] = TRAITS): Trait {
  let best = candidates[0] ?? 'agility';
  let bestValue = traits[best] ?? 0;
  for (const trait of candidates) {
    const value = traits[trait] ?? 0;
    if (value > bestValue) {
      best = trait;
      bestValue = value;
    }
  }
  return best;
}

function resolveAttackTrait(
  trait: Trait | 'highest' | null | undefined,
  traits: Record<Trait, number>,
  fallback?: readonly Trait[],
): Trait {
  if (trait === 'highest') return highestTrait(traits);
  if (trait === null || trait === undefined) return highestTrait(traits, fallback ?? TRAITS);
  return trait;
}

export function sheetOf(ch: Character, ix: ContentIndex, hit?: { types: readonly DamageType[] }): Sheet {
  const collected = collectCharacter(ch, ix);
  const cls = collected.cls;
  const tier = tierOf(ch.level);
  const traits: Record<Trait, number> = {
    agility: ch.traits?.agility ?? 0,
    strength: ch.traits?.strength ?? 0,
    finesse: ch.traits?.finesse ?? 0,
    instinct: ch.traits?.instinct ?? 0,
    presence: ch.traits?.presence ?? 0,
    knowledge: ch.traits?.knowledge ?? 0,
  };

  let prof = 1 + achievementProf(ch.level) + (ch.bonus?.proficiency ?? 0);
  let evasion = cls.evasion + (ch.bonus?.evasion ?? 0);
  let hpMax = cls.hp + (ch.bonus?.hp ?? 0);
  let stressMax = 6 + (ch.bonus?.stress ?? 0);
  let loadoutMax = 5;
  let armorMax = 0;
  let major = 0;
  let severe = 0;
  const hopeMax = Math.max(0, 6 - (ch.scars ?? 0) + (hasLightInDark(ch) ? 1 : 0));
  let hopeDie = 12;
  let fearDie = 12;
  let severityDown = 0;
  let armorSteps = 1;
  let armorPerHit = 1;
  const resist: Record<DamageType, 'none' | 'resist' | 'immune'> = { physical: 'none', magical: 'none' };
  const reduce: Record<DamageType, number> = { physical: 0, magical: 0 };
  const stressReduce: Sheet['stressReduce'] = { minor: null, major: null, severe: null, any: null };
  const armorBlocked: DamageType[] = [];
  const immuneTo: ConditionId[] = [];
  const advantageOn: string[] = [];
  const disadvantageOn: string[] = [];
  const restMoves = { short: 2, long: 2, longInShort: 0 };
  const tag = { max: 1, allyCost: 3 };
  let ignoreBurden = false;

  const breakdown: Sheet['breakdown'] = {
    evasion: [{ label: 'Base', value: cls.evasion }],
    hpMax: [{ label: 'Clase', value: cls.hp }],
    stressMax: [{ label: 'Base', value: 6 }],
    armorMax: [],
    major: [],
    severe: [],
    prof: [{ label: 'Base', value: 1 }],
    agility: [{ label: 'Base', value: traits.agility }],
    strength: [{ label: 'Base', value: traits.strength }],
    finesse: [{ label: 'Base', value: traits.finesse }],
    instinct: [{ label: 'Base', value: traits.instinct }],
    presence: [{ label: 'Base', value: traits.presence }],
    knowledge: [{ label: 'Base', value: traits.knowledge }],
  };
  const bonus = ch.bonus ?? { hp: 0, stress: 0, evasion: 0, proficiency: 0 };
  if (bonus.evasion !== 0) pushPart(breakdown.evasion, 'Bonos', bonus.evasion);
  if (bonus.hp !== 0) pushPart(breakdown.hpMax, 'Bonos', bonus.hp);
  if (bonus.stress !== 0) pushPart(breakdown.stressMax, 'Bonos', bonus.stress);
  const achievement = achievementProf(ch.level);
  if (achievement !== 0) pushPart(breakdown.prof, 'Hitos de nivel', achievement);
  if (bonus.proficiency !== 0) pushPart(breakdown.prof, 'Avances', bonus.proficiency);

  const chosenCastTrait = (): Trait | null => {
    if (collected.castTraits.length === 0) return null;
    let chosen = collected.castTraits[0]!;
    for (const trait of collected.castTraits) {
      if (traits[trait] > traits[chosen]) chosen = trait;
    }
    return chosen;
  };
  const castNow = (): number => {
    const trait = chosenCastTrait();
    return trait ? traits[trait] : 0;
  };
  const currentVars = (): Vars =>
    makeVars(ch, tier, prof, castNow(), traits, hpMax, stressMax, armorMax);

  // Primera pasada: rasgos y Competencia.
  for (const entry of collected.effects) {
    for (const change of entry.changes) {
      if (change.key === 'proficiency') {
        const vars = withEffectVars(currentVars(), entry);
        if (!conditionsApplyForSheet(entry, change.key, vars, hit)) continue;
        const value = evalNumber(change.value, vars);
        const { next, delta } = applyOp(prof, change.op, value);
        prof = next;
        pushPart(breakdown.prof, entry.name, delta);
      } else if (change.key.startsWith('trait.')) {
        const trait = change.key.slice('trait.'.length) as Trait;
        if (!TRAITS.includes(trait)) continue;
        const vars = withEffectVars(currentVars(), entry);
        if (!conditionsApplyForSheet(entry, change.key, vars, hit)) continue;
        const value = evalNumber(change.value, vars);
        const { next, delta } = applyOp(traits[trait], change.op, value);
        traits[trait] = next;
        pushPart(breakdown[trait], entry.name, delta);
      }
    }
  }

  // Armadura base o efecto con umbrales si no lleva armadura.
  let armorConsumed: EffectEntry | undefined;
  if (collected.armorDef) {
    const armor = collected.armorDef;
    armorMax = armor.score;
    major = armor.major + ch.level;
    severe = armor.severe + ch.level;
    pushPart(breakdown.armorMax, armor.name, armor.score);
    pushPart(breakdown.major, armor.name, armor.major);
    pushPart(breakdown.major, 'Nivel', ch.level);
    pushPart(breakdown.severe, armor.name, armor.severe);
    pushPart(breakdown.severe, 'Nivel', ch.level);
  } else {
    const armorEffect = collected.effects.find((entry) => {
      if (!entry.armor || entry.armor.major === undefined || entry.armor.severe === undefined) return false;
      const vars = withEffectVars(currentVars(), entry);
      return conditionsApplyForSheet(entry, 'armor.max', vars, hit);
    });
    if (armorEffect && armorEffect.armor) {
      const vars = withEffectVars(currentVars(), armorEffect);
      const effectMax = evalNumber(armorEffect.armor.max, vars);
      const effectMajor = evalNumber(armorEffect.armor.major!, vars);
      const effectSevere = evalNumber(armorEffect.armor.severe!, vars);
      armorMax = effectMax;
      major = effectMajor + ch.level;
      severe = effectSevere + ch.level;
      pushPart(breakdown.armorMax, armorEffect.name, effectMax);
      pushPart(breakdown.major, armorEffect.name, effectMajor);
      pushPart(breakdown.major, 'Nivel', ch.level);
      pushPart(breakdown.severe, armorEffect.name, effectSevere);
      pushPart(breakdown.severe, 'Nivel', ch.level);
      armorConsumed = armorEffect;
    } else {
      armorMax = 0;
      major = ch.level;
      severe = ch.level * 2;
      pushPart(breakdown.armorMax, 'Sin armadura', 0);
      pushPart(breakdown.major, 'Nivel', ch.level);
      pushPart(breakdown.severe, 'Nivel × 2', ch.level * 2);
    }
  }

  const applySheetChange = (change: EffectChange, label: string, vars: Vars): void => {
    const key = change.key;
    if (key.startsWith('trait.') || key === 'proficiency') return;
    if (key === 'burden.ignore') {
      const value = evalNumber(change.value, vars);
      ignoreBurden = !(change.op === 'subtract' || value <= 0);
      return;
    }
    if (key === 'advantageOn' || key === 'disadvantageOn') {
      const list = key === 'advantageOn' ? advantageOn : disadvantageOn;
      const text = change.value;
      if (change.op === 'subtract') {
        const index = list.indexOf(text);
        if (index >= 0) list.splice(index, 1);
      } else if (text && !list.includes(text)) {
        list.push(text);
      }
      return;
    }
    if (
      key === 'difficulty' ||
      key === 'roll.bonus' ||
      key === 'roll.dice' ||
      key === 'damage.bonus' ||
      key === 'damage.dice' ||
      key === 'target.major' ||
      key === 'target.severe' ||
      key === 'hpDealt.multiply' ||
      key === 'hpTaken.multiply' ||
      key === 'anyDamageType' ||
      key === 'rally' ||
      key.startsWith('other:')
    ) {
      return;
    }
    const value = evalNumber(change.value, vars);
    const applyScalar = (
      current: number,
      targetBreakdown: Part[] | null,
      min = -Infinity,
      max = Infinity,
    ): number => {
      const result = applyOp(current, change.op, value);
      const clamped = Math.max(min, Math.min(max, result.next));
      if (targetBreakdown) pushPart(targetBreakdown, label, clamped - current);
      return clamped;
    };

    if (key === 'evasion') {
      evasion = applyScalar(evasion, breakdown.evasion);
      return;
    }
    if (key === 'threshold.major') {
      major = applyScalar(major, breakdown.major);
      return;
    }
    if (key === 'threshold.severe') {
      severe = applyScalar(severe, breakdown.severe);
      return;
    }
    if (key === 'hp.max') {
      hpMax = applyScalar(hpMax, breakdown.hpMax);
      return;
    }
    if (key === 'stress.max') {
      stressMax = applyScalar(stressMax, breakdown.stressMax);
      return;
    }
    if (key === 'armor.max') {
      armorMax = applyScalar(armorMax, breakdown.armorMax);
      return;
    }
    if (key === 'loadout.max') {
      loadoutMax = applyScalar(loadoutMax, null);
      return;
    }
    if (key === 'resist.physical' || key === 'resist.magical') {
      const type: DamageType = key === 'resist.physical' ? 'physical' : 'magical';
      const current = resist[type];
      if (change.op === 'subtract' || (change.op === 'override' && value <= 0)) {
        if (current === 'resist') resist[type] = 'none';
      } else if (current !== 'immune' && (value > 0 || change.op === 'override')) {
        resist[type] = 'resist';
      }
      return;
    }
    if (key === 'immune.physical' || key === 'immune.magical') {
      const type: DamageType = key === 'immune.physical' ? 'physical' : 'magical';
      if (change.op === 'subtract' || (change.op === 'override' && value <= 0)) {
        if (resist[type] === 'immune') resist[type] = 'none';
      } else if (value > 0 || change.op === 'override') {
        resist[type] = 'immune';
      }
      return;
    }
    if (key === 'reduce.physical' || key === 'reduce.magical') {
      const type: DamageType = key === 'reduce.physical' ? 'physical' : 'magical';
      reduce[type] = applyScalar(reduce[type], null, 0);
      return;
    }
    if (
      key === 'stressReduce.minor' ||
      key === 'stressReduce.major' ||
      key === 'stressReduce.severe' ||
      key === 'stressReduce.any'
    ) {
      const slot = key.slice('stressReduce.'.length) as keyof Sheet['stressReduce'];
      const current = stressReduce[slot] ?? 0;
      const result = applyOp(current, change.op, value);
      stressReduce[slot] = result.next > 0 ? result.next : null;
      return;
    }
    if (key === 'severity.down') {
      severityDown = applyScalar(severityDown, null, 0);
      return;
    }
    if (key === 'armor.steps') {
      armorSteps = applyScalar(armorSteps, null, 0);
      return;
    }
    if (key === 'armor.perHit') {
      armorPerHit = applyScalar(armorPerHit, null, 1);
      return;
    }
    if (key === 'armor.noPhysical') {
      const on = !(change.op === 'subtract' || value <= 0);
      const index = armorBlocked.indexOf('physical');
      if (on && index < 0) armorBlocked.push('physical');
      if (!on && index >= 0) armorBlocked.splice(index, 1);
      return;
    }
    if (key === 'armor.noMagical') {
      const on = !(change.op === 'subtract' || value <= 0);
      const index = armorBlocked.indexOf('magical');
      if (on && index < 0) armorBlocked.push('magical');
      if (!on && index >= 0) armorBlocked.splice(index, 1);
      return;
    }
    if (key === 'armor.disabled') {
      const on = !(change.op === 'subtract' || value <= 0);
      for (const type of ['physical', 'magical'] as const) {
        const index = armorBlocked.indexOf(type);
        if (on && index < 0) armorBlocked.push(type);
        if (!on && index >= 0) armorBlocked.splice(index, 1);
      }
      return;
    }
    if (key === 'tag.uses') {
      tag.max = applyScalar(tag.max, null, 0);
      return;
    }
    if (key === 'tag.allyCost') {
      tag.allyCost = applyScalar(tag.allyCost, null, 0);
      return;
    }
    if (key === 'rest.shortMoves') {
      restMoves.short = applyScalar(restMoves.short, null, 0);
      return;
    }
    if (key === 'rest.longMoves') {
      restMoves.long = applyScalar(restMoves.long, null, 0);
      return;
    }
    if (key === 'rest.shortLongMoves') {
      restMoves.longInShort = applyScalar(restMoves.longInShort, null, 0);
      return;
    }
    if (key === 'hopeDie') {
      hopeDie = applyScalar(hopeDie, null, 1);
      return;
    }
    if (key === 'fearDie') {
      fearDie = applyScalar(fearDie, null, 1);
      return;
    }
    if (key.startsWith('immuneTo.')) {
      const condition = key.slice('immuneTo.'.length);
      const on = !(change.op === 'subtract' || value <= 0);
      const index = immuneTo.indexOf(condition);
      if (on && index < 0) immuneTo.push(condition);
      if (!on && index >= 0) immuneTo.splice(index, 1);
    }
  };

  // Segunda pasada: todo lo que depende de rasgos y Competencia.
  for (const entry of collected.effects) {
    if (
      entry.armor &&
      entry !== armorConsumed &&
      entry.armor.major === undefined &&
      entry.armor.severe === undefined
    ) {
      const vars = withEffectVars(currentVars(), entry);
      if (conditionsApplyForSheet(entry, 'armor.max', vars, hit)) {
        const amount = evalNumber(entry.armor.max, vars);
        armorMax += amount;
        pushPart(breakdown.armorMax, entry.name, amount);
      }
    }
    for (const change of entry.changes) {
      if (change.key === 'proficiency' || change.key.startsWith('trait.')) continue;
      const vars = withEffectVars(currentVars(), entry);
      if (!conditionsApplyForSheet(entry, change.key, vars, hit)) continue;
      applySheetChange(change, entry.name, vars);
    }
  }

  // Topes y mínimos.
  const cap = (current: number, parts: Part[], top: number): number => {
    const clamped = Math.max(0, Math.min(top, current));
    if (clamped !== current) {
      pushPart(parts, clamped < current ? 'Tope' : 'Mínimo', clamped - current);
    }
    return clamped;
  };
  hpMax = cap(hpMax, breakdown.hpMax, 12);
  stressMax = cap(stressMax, breakdown.stressMax, 12);
  armorMax = cap(armorMax, breakdown.armorMax, 12);
  loadoutMax = Math.max(0, loadoutMax);

  const castTrait = chosenCastTrait();
  const cast = castTrait ? { trait: castTrait, value: traits[castTrait] } : null;

  if (collected.beastformDef) {
    for (const text of collected.beastformDef.advantageOn ?? []) {
      if (text && !advantageOn.includes(text)) advantageOn.push(text);
    }
  }

  const domains = [...cls.domains];
  if (ch.multiclass && !domains.includes(ch.multiclass.domain)) domains.push(ch.multiclass.domain);

  const sheet: Sheet = {
    tier,
    prof,
    evasion,
    hpMax,
    stressMax,
    hopeMax,
    armorMax,
    major,
    severe,
    traits,
    cast,
    domains,
    attacks: [],
    features: [],
    loadoutMax,
    resist,
    reduce,
    stressReduce,
    severityDown,
    armorSteps,
    armorPerHit,
    armorBlocked,
    immuneTo,
    hopeDie,
    fearDie,
    advantageOn,
    disadvantageOn,
    restMoves,
    tag: { max: Math.max(0, tag.max), allyCost: Math.max(0, tag.allyCost) },
    breakdown,
    warnings: [],
  };

  const sheetVars = varsOf(ch, sheet);
  sheet.features = collected.features.map((item): SheetFeature => {
    const usesLeft: Record<string, number> = {};
    for (const action of item.feature.actions ?? []) {
      if (!action.uses) continue;
      const max = evalNumber(action.uses.max, sheetVars);
      const used = ch.used?.[action.id] ?? 0;
      usesLeft[action.id] = Math.max(0, max - used);
    }
    let tokens: SheetFeature['tokens'] = null;
    if (item.feature.resource) {
      const resource = item.feature.resource;
      const max = resource.max !== null && resource.max !== undefined ? evalNumber(resource.max, sheetVars) : null;
      const now = tokensOf(ch, item.feature.id, resource, sheetVars);
      tokens = { now: Math.max(0, now), max };
    }
    return {
      origin: item.origin,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      feature: item.feature,
      usesLeft,
      tokens,
    };
  });

  const buildAttack = (options: {
    id: string;
    slot: AttackOption['slot'];
    name: string;
    trait: Trait;
    range: AttackOption['range'];
    damage: Formula;
    types: readonly DamageType[];
    features: Feature[];
    itemTier?: number;
  }): AttackOption => {
    const traitValue = traits[options.trait];
    const vars: Vars = { ...sheetVars };
    if (options.itemTier !== undefined) vars.itemTier = options.itemTier;
    return {
      id: options.id,
      slot: options.slot,
      name: options.name,
      trait: options.trait,
      range: options.range,
      bonus: traitValue,
      parts: [{ label: TRAIT_LABEL[options.trait], value: traitValue }],
      damage: options.damage,
      damageText: describeFormula(options.damage, vars),
      types: [...options.types],
      features: options.features,
    };
  };

  const attacks: AttackOption[] = [];
  if (!collected.beastformActive) {
    for (const weapon of collected.weapons) {
      attacks.push(
        buildAttack({
          id: weapon.def.id,
          slot: weapon.slot,
          name: weapon.def.name,
          trait: weapon.def.trait,
          range: weapon.def.range,
          damage: weapon.def.damage,
          types: weapon.def.types,
          features: weapon.def.features ?? [],
          itemTier: weapon.def.tier,
        }),
      );
    }
    const activeAttack = [...collected.effects]
      .reverse()
      .find((entry) => {
        if (!entry.attack) return false;
        const vars = withEffectVars(sheetVars, entry);
        return conditionsApplyForSheet(entry, 'armor.max', vars, hit);
      })?.attack;
    if (activeAttack) {
      const trait = resolveAttackTrait(activeAttack.trait, traits, ['strength', 'finesse']);
      attacks.push(
        buildAttack({
          id: 'unarmed',
          slot: 'unarmed',
          name: activeAttack.name,
          trait,
          range: activeAttack.range,
          damage: activeAttack.damage,
          types: activeAttack.types,
          features: [],
        }),
      );
    } else {
      const trait = highestTrait(traits, ['strength', 'finesse']);
      attacks.push(
        buildAttack({
          id: 'unarmed',
          slot: 'unarmed',
          name: 'Sin arma',
          trait,
          range: 'melee',
          damage: '(@prof)d4',
          types: ['physical'],
          features: [],
        }),
      );
    }
  } else {
    let formAttack = collected.beastformAttack;
    if (!formAttack) {
      formAttack = [...collected.effects]
        .reverse()
        .find((entry) => entry.attack)?.attack;
    }
    if (formAttack) {
      const trait = resolveAttackTrait(formAttack.trait, traits);
      attacks.push(
        buildAttack({
          id: 'form',
          slot: 'form',
          name: formAttack.name,
          trait,
          range: formAttack.range,
          damage: formAttack.damage,
          types: formAttack.types,
          features: collected.beastformDef?.features ?? [],
          itemTier: collected.beastformDef?.tier,
        }),
      );
    }
  }

  if (ch.companion) {
    const companionTrait = sheet.cast?.trait ?? highestTrait(traits);
    attacks.push(
      buildAttack({
        id: 'companion',
        slot: 'companion',
        name: ch.companion.name || 'Compañero',
        trait: companionTrait,
        range: ch.companion.range,
        damage: `(@prof)d${ch.companion.die}`,
        types: ch.companion.types ?? ['physical'],
        features: [],
      }),
    );
  }
  sheet.attacks = attacks;

  const warnings: string[] = [];
  const hands = collected.weapons.reduce((sum, weapon) => sum + (weapon.def.hands ?? 0), 0);
  if (hands > 2 && !ignoreBurden) warnings.push('Llevas más de dos manos de armas equipadas');
  const gear: { name: string; tier: number }[] = [
    ...collected.weapons.map((weapon) => ({ name: weapon.def.name, tier: weapon.def.tier })),
    ...(collected.armorDef ? [{ name: collected.armorDef.name, tier: collected.armorDef.tier }] : []),
  ];
  for (const item of gear) {
    if (item.tier > tier) warnings.push(`${item.name} es de un rango mayor al tuyo`);
  }
  if (sheet.cast === null) {
    for (const weapon of collected.weapons) {
      if ((weapon.def.types ?? []).includes('magical')) {
        warnings.push(`${weapon.def.name} es mágica y no tienes rasgo de lanzamiento`);
      }
    }
  }
  const handCount = (ch.cards ?? []).filter((card) => card.loadout).length;
  if (handCount > loadoutMax) {
    warnings.push(`Tienes ${handCount} cartas en mano y el tope es ${loadoutMax}`);
  }
  for (const name of collected.unavailableSpells) {
    warnings.push(`${name} no está disponible en forma bestial`);
  }
  if (collected.relicWarning) warnings.push('Solo puedes llevar una reliquia');
  sheet.warnings = warnings;

  return sheet;
}

export function activeEffectEntries(ch: Character, ix: ContentIndex): EffectEntry[] {
  return collectCharacter(ch, ix).effects;
}

export function effectVars(base: Vars, entry: EffectEntry): Vars {
  return withEffectVars(base, entry);
}

export function conditionsMatchEffect(
  entry: EffectEntry,
  key: string,
  context: BonusContext,
  vars: Vars,
  ch: Character,
): boolean {
  return conditionsMatchForBonus(entry, key, context, vars, ch);
}

export interface BonusContext {
  kind: RollKind;
  trait?: Trait;
  weaponId?: string | null;
  types?: readonly DamageType[];
  duality?: 'hope' | 'fear';
}

export interface Bonuses {
  mods: Part[];
  damage: { label: string; formula: Formula }[];
  dice: { label: string; formula: Formula }[];
  prof: number;
  target: { major: number; severe: number };
  anyType: boolean;
}

function hasContextCondition(entry: EffectEntry, key: string): boolean {
  const relevant = relevantConditions(key);
  return (entry.when ?? []).some(
    (condition) =>
      relevant.includes(condition.type) &&
      (condition.type === 'weapon' || condition.type === 'damage' || condition.type === 'roll'),
  );
}

function scalarBonus(op: EffectChange['op'], value: number): number {
  if (op === 'subtract') return -value;
  if (op === 'downgrade') return -value;
  return value;
}

export function bonusesFor(
  sheet: Sheet,
  ch: Character,
  ix: ContentIndex,
  context: BonusContext,
): Bonuses {
  const collected = collectCharacter(ch, ix);
  const base = varsOf(ch, sheet);
  const mods: Part[] = [];
  const damage: { label: string; formula: Formula }[] = [];
  const dice: { label: string; formula: Formula }[] = [];
  let prof = 0;
  const target = { major: 0, severe: 0 };
  let anyType = false;

  for (const entry of collected.effects) {
    const vars = withEffectVars(base, entry);
    for (const change of entry.changes) {
      if (!conditionsMatchForBonus(entry, change.key, context, vars, ch)) continue;
      if (change.key === 'roll.bonus') {
        const value = evalNumber(change.value, vars);
        mods.push({ label: entry.name, value: scalarBonus(change.op, value) });
      } else if (change.key === 'roll.dice') {
        const formula = describeFormula(change.value, vars);
        dice.push({
          label: entry.name,
          formula: change.op === 'subtract' ? `-(${formula})` : formula,
        });
      } else if (change.key === 'damage.bonus' || change.key === 'damage.dice') {
        const formula = describeFormula(change.value, vars);
        damage.push({
          label: entry.name,
          formula: change.op === 'subtract' ? `-(${formula})` : formula,
        });
      } else if (change.key === 'proficiency') {
        if (!hasContextCondition(entry, change.key)) continue;
        const value = evalNumber(change.value, vars);
        prof += scalarBonus(change.op, value);
      } else if (change.key === 'target.major' || change.key === 'target.severe') {
        const slot = change.key === 'target.major' ? 'major' : 'severe';
        const value = evalNumber(change.value, vars);
        target[slot] += scalarBonus(change.op, value);
      } else if (change.key === 'anyDamageType') {
        const value = evalNumber(change.value, vars);
        const on = !(change.op === 'subtract' || value <= 0);
        anyType = on;
      }
    }
  }
  return { mods, damage, dice, prof, target, anyType };
}
