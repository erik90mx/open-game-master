import type { Character, Trait } from '../src/shared/types.ts';

export type CharacterOverrides = Omit<
  Partial<Character>,
  'traits' | 'bonus' | 'equip' | 'marks' | 'gold' | 'story'
> & {
  traits?: Partial<Record<Trait, number>>;
  bonus?: Partial<Character['bonus']>;
  equip?: Partial<Character['equip']>;
  marks?: Partial<Character['marks']>;
  gold?: Partial<Character['gold']>;
  story?: Partial<Character['story']>;
};

export function makeCharacter(partial: CharacterOverrides = {}): Character {
  const base: Character = {
    id: 'pc1',
    userId: 'user1',
    campaignId: null,
    name: 'Personaje de prueba',
    pronouns: '',
    look: '',
    portrait: null,
    level: 1,
    classId: 'class',
    subclassId: 'subclass',
    subclassLevel: 1,
    multiclass: null,
    ancestryId: 'ancestry',
    ancestryMixId: null,
    ancestryName: '',
    communityId: 'community',
    transformationId: null,
    traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    traitMarks: [],
    experiences: [],
    cards: [],
    bonus: { hp: 0, stress: 0, evasion: 0, proficiency: 0 },
    levels: [],
    levelsPending: 0,
    equip: { primary: null, secondary: null, armor: null, stowed: [] },
    items: [],
    gold: { handfuls: 0, bags: 0, chests: 0 },
    marks: { hp: 0, stress: 0, armor: 0 },
    hope: 2,
    scars: 0,
    conditions: [],
    effects: [],
    used: {},
    tokens: {},
    toggles: [],
    beastformId: null,
    companion: null,
    story: { background: [], connections: [], notes: '' },
    status: 'alive',
    createdAt: '',
    updatedAt: '',
  };

  const { traits, bonus, equip, marks, gold, story, ...rest } = partial;
  return {
    ...base,
    ...rest,
    traits: { ...base.traits, ...(traits ?? {}) },
    bonus: { ...base.bonus, ...(bonus ?? {}) },
    equip: { ...base.equip, ...(equip ?? {}) },
    marks: { ...base.marks, ...(marks ?? {}) },
    gold: { ...base.gold, ...(gold ?? {}) },
    story: { ...base.story, ...(story ?? {}) },
  };
}
