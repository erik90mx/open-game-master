import type {
  ActionDef,
  AdversaryDef,
  AncestryDef,
  ArmorDef,
  BeastformDef,
  CardDef,
  ClassDef,
  CommunityDef,
  ContentPack,
  EffectChange,
  EffectDef,
  EnvironmentDef,
  Feature,
  InventoryItem,
  ItemDef,
  SubclassDef,
  TransformationDef,
  WeaponDef,
} from '../shared/types.ts';

export type ContentDef =
  | ClassDef
  | SubclassDef
  | AncestryDef
  | CommunityDef
  | CardDef
  | WeaponDef
  | ArmorDef
  | ItemDef
  | BeastformDef
  | TransformationDef
  | AdversaryDef
  | EnvironmentDef;

export interface ActionLookup {
  feature: Feature | null;
  action: ActionDef;
  effects: EffectDef[];
}

export interface ContentIndex {
  pack: ContentPack;
  cls(id: string): ClassDef | undefined;
  subclass(id: string): SubclassDef | undefined;
  ancestry(id: string): AncestryDef | undefined;
  community(id: string): CommunityDef | undefined;
  card(id: string): CardDef | undefined;
  weapon(id: string): WeaponDef | undefined;
  armor(id: string): ArmorDef | undefined;
  item(id: string): ItemDef | undefined;
  beastform(id: string): BeastformDef | undefined;
  transformation(id: string): TransformationDef | undefined;
  adversary(id: string): AdversaryDef | undefined;
  environment(id: string): EnvironmentDef | undefined;
  source(id: string): ContentDef | undefined;
  action(sourceId: string, actionId: string): ActionLookup | undefined;
}

function indexList<T extends { id: string }>(items: readonly T[] | undefined): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items ?? []) map.set(item.id, item);
  return map;
}

function pickEffects(effects: readonly EffectDef[], action: ActionDef): EffectDef[] {
  if (action.effects && action.effects.length > 0) {
    const ids = new Set(action.effects);
    return effects.filter((effect) => ids.has(effect.id));
  }
  return [...effects];
}

export function indexContent(pack: ContentPack): ContentIndex {
  const classes = indexList(pack.classes);
  const subclasses = indexList(pack.subclasses);
  const ancestries = indexList(pack.ancestries);
  const communities = indexList(pack.communities);
  const cards = indexList(pack.cards);
  const weapons = indexList(pack.weapons);
  const armors = indexList(pack.armors);
  const items = indexList(pack.items);
  const beastforms = indexList(pack.beastforms);
  const transformations = indexList(pack.transformations);
  const adversaries = indexList(pack.adversaries);
  const environments = indexList(pack.environments);

  const featuresById = new Map<string, Feature>();
  const featureOwners = new Map<string, ContentDef>();
  const ownerFeatures = new Map<string, Feature[]>();

  function registerFeature(feature: Feature | undefined | null, owner: ContentDef): void {
    if (!feature) return;
    featuresById.set(feature.id, feature);
    featureOwners.set(feature.id, owner);
    const list = ownerFeatures.get(owner.id);
    if (list) list.push(feature);
    else ownerFeatures.set(owner.id, [feature]);
  }

  function registerFeatures(features: readonly Feature[] | undefined, owner: ContentDef): void {
    for (const feature of features ?? []) registerFeature(feature, owner);
  }

  for (const cls of pack.classes ?? []) {
    registerFeature(cls.hope, cls);
    registerFeatures(cls.features, cls);
  }
  for (const subclass of pack.subclasses ?? []) {
    registerFeatures(subclass.foundation, subclass);
    registerFeatures(subclass.specialization, subclass);
    registerFeatures(subclass.mastery, subclass);
  }
  for (const ancestry of pack.ancestries ?? []) {
    registerFeature(ancestry.first, ancestry);
    registerFeature(ancestry.second, ancestry);
  }
  for (const community of pack.communities ?? []) registerFeature(community.feature, community);
  for (const card of pack.cards ?? []) registerFeature(card.feature, card);
  for (const weapon of pack.weapons ?? []) registerFeatures(weapon.features, weapon);
  for (const armor of pack.armors ?? []) registerFeatures(armor.features, armor);
  for (const beastform of pack.beastforms ?? []) registerFeatures(beastform.features, beastform);
  for (const transformation of pack.transformations ?? []) {
    registerFeatures(transformation.features, transformation);
  }
  for (const adversary of pack.adversaries ?? []) registerFeatures(adversary.features, adversary);
  for (const environment of pack.environments ?? []) registerFeatures(environment.features, environment);

  function lookupInFeature(feature: Feature, actionId: string): ActionLookup | undefined {
    const action = feature.actions.find((candidate) => candidate.id === actionId);
    if (!action) return undefined;
    return { feature, action, effects: pickEffects(feature.effects, action) };
  }

  function lookupInFeatures(features: readonly Feature[] | undefined, actionId: string): ActionLookup | undefined {
    for (const feature of features ?? []) {
      const found = lookupInFeature(feature, actionId);
      if (found) return found;
    }
    return undefined;
  }

  const index: ContentIndex = {
    pack,
    cls: (id) => classes.get(id),
    subclass: (id) => subclasses.get(id),
    ancestry: (id) => ancestries.get(id),
    community: (id) => communities.get(id),
    card: (id) => cards.get(id),
    weapon: (id) => weapons.get(id),
    armor: (id) => armors.get(id),
    item: (id) => items.get(id),
    beastform: (id) => beastforms.get(id),
    transformation: (id) => transformations.get(id),
    adversary: (id) => adversaries.get(id),
    environment: (id) => environments.get(id),
    source: (id) => featureOwners.get(id),
    action: (sourceId, actionId) => {
      const directFeature = featuresById.get(sourceId);
      if (directFeature) {
        const found = lookupInFeature(directFeature, actionId);
        if (found) return found;
      }
      const card = cards.get(sourceId);
      if (card) {
        const found = lookupInFeature(card.feature, actionId);
        if (found) return found;
      }
      const weapon = weapons.get(sourceId);
      if (weapon) {
        const found = lookupInFeatures(weapon.features, actionId);
        if (found) return found;
      }
      const armor = armors.get(sourceId);
      if (armor) {
        const found = lookupInFeatures(armor.features, actionId);
        if (found) return found;
      }
      const item = items.get(sourceId);
      if (item) {
        const action = item.actions.find((candidate) => candidate.id === actionId);
        if (action) {
          return { feature: null, action, effects: pickEffects(item.effects, action) };
        }
      }
      const owned = ownerFeatures.get(sourceId);
      if (owned) {
        const found = lookupInFeatures(owned, actionId);
        if (found) return found;
      }
      return undefined;
    },
  };
  return index;
}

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

function mergeStringArray(target: unknown[], translation: unknown[]): void {
  const length = Math.min(target.length, translation.length);
  for (let index = 0; index < length; index++) {
    const value = translation[index];
    if (typeof value === 'string') target[index] = value;
  }
}

function applyChangeTexts(changes: EffectChange[], field: string, translation: unknown[]): void {
  const matches = changes.filter((change) => change.key === field);
  for (let index = 0; index < matches.length && index < translation.length; index++) {
    const value = translation[index];
    if (typeof value === 'string') matches[index]!.value = value;
  }
}

function applyTranslation(target: Record<string, unknown>, translation: Record<string, unknown>): void {
  for (const field of ['name', 'text', 'examples', 'impulses', 'motives'] as const) {
    const value = translation[field];
    if (typeof value === 'string') target[field] = value;
  }

  for (const field of ['questions', 'connections'] as const) {
    const value = translation[field];
    const current = target[field];
    if (typeof value === 'string' && typeof current === 'string') {
      target[field] = value;
    } else if (Array.isArray(value) && Array.isArray(current)) {
      mergeStringArray(current, value);
    }
  }

  for (const field of ['advantageOn', 'disadvantageOn'] as const) {
    const value = translation[field];
    if (!Array.isArray(value)) continue;
    if (Array.isArray(target[field])) {
      mergeStringArray(target[field] as unknown[], value);
    } else if (Array.isArray(target.changes)) {
      applyChangeTexts(target.changes as EffectChange[], field, value);
    }
  }

  const experiences = translation.experiences;
  if (Array.isArray(experiences) && Array.isArray(target.experiences)) {
    const targetExperiences = target.experiences as unknown[];
    for (let index = 0; index < targetExperiences.length && index < experiences.length; index++) {
      const value = experiences[index];
      const entry = targetExperiences[index];
      if (typeof value === 'string' && entry && typeof entry === 'object' && 'name' in entry) {
        (entry as { name: string }).name = value;
      } else if (value && typeof value === 'object' && 'name' in value) {
        const nested = (value as { name?: unknown }).name;
        if (typeof nested === 'string' && entry && typeof entry === 'object' && 'name' in entry) {
          (entry as { name: string }).name = nested;
        }
      }
    }
  }

  const attack = translation.attack;
  const targetAttack = target.attack;
  if (targetAttack && typeof targetAttack === 'object' && !Array.isArray(targetAttack) && 'name' in targetAttack) {
    if (typeof attack === 'string') {
      (targetAttack as { name: string }).name = attack;
    } else if (attack && typeof attack === 'object' && 'name' in attack) {
      const nested = (attack as { name?: unknown }).name;
      if (typeof nested === 'string') (targetAttack as { name: string }).name = nested;
    }
  }
}

function applyTranslations(value: unknown, es: Record<string, Record<string, unknown>>): void {
  if (Array.isArray(value)) {
    for (const entry of value) applyTranslations(entry, es);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const object = value as Record<string, unknown>;
  if (typeof object.id === 'string') {
    const translation = es[object.id];
    if (translation && typeof translation === 'object' && !Array.isArray(translation)) {
      applyTranslation(object, translation);
    }
  }
  for (const entry of Object.values(object)) applyTranslations(entry, es);
}

export function itemsNamed(items: InventoryItem[], ix: ContentIndex): InventoryItem[] {
  let changed = false;
  const out = items.map((item) => {
    if (!item.defId) return item;
    const def = ix.item(item.defId) ?? ix.weapon(item.defId) ?? ix.armor(item.defId);
    if (!def || def.name === item.name) return item;
    changed = true;
    return { ...item, name: def.name };
  });
  return changed ? out : items;
}

export function mergeTexts(
  base: ContentPack,
  texts: Record<string, { name?: string; text?: string; [campo: string]: unknown }>,
): ContentPack {
  const copy = cloneValue(base);
  applyTranslations(copy, texts as Record<string, Record<string, unknown>>);
  return copy;
}

/** Nombre anterior; se conserva para no romper a quienes ya lo importan. */
export const mergeSpanish = mergeTexts;
