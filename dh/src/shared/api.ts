import { z } from 'zod';
import { DOMAINS, RANGES, TRAITS } from './types.ts';
import type { CharacterDraft, RestMove } from './types.ts';
import { IDIOMAS, type Idioma } from '../idiomas/idioma.ts';

const texto = (max: number, min = 0) => {
  let schema = z.string().trim().max(max, `El texto puede tener como mucho ${max} letras.`);
  if (min > 0) schema = schema.min(min, `El texto debe tener al menos ${min} letras.`);
  return schema;
};

const id = z.string().trim().min(1).max(120);
const nullableId = id.nullable();
const trait = z.enum(TRAITS);
const damageType = z.enum(['physical', 'magical']);

const traitsSchema = z.object({
  agility: z.number().int().min(-10).max(20),
  strength: z.number().int().min(-10).max(20),
  finesse: z.number().int().min(-10).max(20),
  instinct: z.number().int().min(-10).max(20),
  presence: z.number().int().min(-10).max(20),
  knowledge: z.number().int().min(-10).max(20),
});

const storyEntrySchema = z.object({
  q: texto(1000),
  a: texto(2000),
});

const connectionEntrySchema = z.object({
  q: texto(1000),
  a: texto(2000),
  withId: nullableId,
});

const companionDraftSchema = z.object({
  name: texto(60),
  kind: texto(60),
  attack: texto(500),
  types: z.array(damageType).min(1).max(4),
  experiences: z.tuple([texto(60), texto(60)]),
});

export const characterDraftSchema = z.object({
  name: texto(60),
  pronouns: texto(60),
  look: texto(2000),
  portrait: z.string().trim().max(500).nullable(),
  classId: id,
  subclassId: id,
  ancestryId: id,
  ancestryMixId: nullableId,
  ancestryName: texto(60),
  communityId: id,
  traits: traitsSchema,
  primaryId: z.string().trim().max(120),
  secondaryId: nullableId,
  armorId: nullableId,
  potionId: z.string().trim().max(120),
  classItemId: z.string().trim().max(120),
  experiences: z.tuple([texto(60), texto(60)]),
  cardIds: z.tuple([id, id]),
  extraCardId: nullableId.optional(),
  background: z.array(storyEntrySchema).max(40),
  connections: z.array(connectionEntrySchema).max(40),
  companion: companionDraftSchema.nullable(),
});

export type CharacterDraftInput = z.infer<typeof characterDraftSchema>;

/** Valida la forma de un borrador y devuelve una copia ya recortada. */
export function resolveDraft(input: unknown): CharacterDraft {
  return characterDraftSchema.parse(input) as CharacterDraft;
}

const inventoryItemSchema = z.object({
  id: id,
  defId: nullableId,
  name: texto(120),
  qty: z
    .number()
    .int()
    .min(0, 'La cantidad válida va de 0 a 99 unidades.')
    .max(99, 'La cantidad válida va de 0 a 99 unidades.'),
  note: texto(500),
  worn: z.boolean().optional(),
});

const advanceSchema = z.object({
  kind: z.enum([
    'traits',
    'hp',
    'stress',
    'experiences',
    'card',
    'evasion',
    'subclass',
    'proficiency',
    'multiclass',
  ]),
  tier: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  traits: z.tuple([trait, trait]).optional(),
  experiences: z.tuple([z.string().trim().max(120), z.string().trim().max(120)]).optional(),
  cardId: z.string().trim().max(120).optional(),
  classId: z.string().trim().max(120).optional(),
  subclassId: z.string().trim().max(120).optional(),
  domain: z.enum(DOMAINS).optional(),
});

const companionUpgradeSchema = z.enum([
  'intelligent',
  'light',
  'comfort',
  'armored',
  'viciousDie',
  'viciousRange',
  'resilient',
  'bonded',
  'aware',
]);

export const levelRecordSchema = z.object({
  level: z.number().int().min(2).max(10),
  advances: z.array(advanceSchema).max(8),
  cardId: id,
  swap: z.object({ out: id, in: id }).nullable().default(null),
  newExperience: z
    .object({
      id: z.string().trim().max(120).default(''),
      name: texto(60),
      value: z.number().int(),
    })
    .nullable()
    .default(null),
  companionUpgrade: companionUpgradeSchema.nullable().default(null),
  companionExtra: z.array(companionUpgradeSchema).max(4).optional(),
  companionExperience: texto(60).optional(),
});

export type LevelRecordInput = z.infer<typeof levelRecordSchema>;

export const campaignCreateSchema = z.object({
  title: texto(60).optional(),
  frame: texto(60, 1),
  premise: texto(2000),
  avoid: texto(2000).default(''),
  language: z.enum(IDIOMAS as [Idioma, ...Idioma[]]).optional(),
});
export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>;

export const joinSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{6}$/, 'El código debe tener 6 letras.')
    .transform((value) => value.toUpperCase()),
});
export type JoinInput = z.infer<typeof joinSchema>;

export const campaignPatchSchema = z
  .object({
    title: texto(60, 1).optional(),
    avoid: texto(2000).optional(),
    language: z.enum(IDIOMAS as [Idioma, ...Idioma[]]).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined || value.avoid !== undefined || value.language !== undefined,
    {
      message: 'Indica qué quieres cambiar de la partida.',
    },
  );
export type CampaignPatchInput = z.infer<typeof campaignPatchSchema>;

export const seatSchema = z.object({
  characterId: id,
  /** Sienta una copia y deja al original donde está. */
  copy: z.boolean().optional(),
});
export type SeatInput = z.infer<typeof seatSchema>;

export const saySchema = z.object({
  text: texto(4000, 1),
  aside: z.boolean().default(false),
  square: z
    .object({
      x: z.number().int().min(0).max(63),
      y: z.number().int().min(0).max(63),
    })
    .optional(),
});
export type SayInput = z.infer<typeof saySchema>;

export const attackSchema = z.object({
  weaponId: z.string().trim().min(1).max(120).nullable().optional().default(null),
  targets: z.array(id).min(1).max(30),
});
export type AttackInput = z.infer<typeof attackSchema>;

/** Mover la ficha propia en el tablero del combate. */
export const walkSchema = z.object({
  x: z.number().int().min(0).max(63),
  y: z.number().int().min(0).max(63),
});
export type WalkInput = z.infer<typeof walkSchema>;

export const useSchema = z.object({
  sourceId: id,
  actionId: id,
  targets: z.array(id).max(30).optional().default([]),
  scale: z.number().int().min(0).max(100).optional().default(1),
});
export type UseInput = z.infer<typeof useSchema>;

const rollSource = z.union([
  z.string().trim().max(500),
  z.array(z.string().trim().max(500)).max(20),
  z.number().int().min(0).max(20),
]);

/** De quién es la respuesta. Sin él, del personaje propio; responder por otro solo puede quien creó la partida. */
const forCharacter = { characterId: id.optional() };

export const rollSchema = z.object({
  ...forCharacter,
  experiences: z.array(z.string().trim().max(120)).max(20).optional().default([]),
  adv: rollSource.optional().default(0),
  dis: rollSource.optional().default(0),
  /** Tirada en Equipo: id del compañero. */
  with: id.optional(),
});
export type RollInput = z.infer<typeof rollSchema>;

export const defendSchema = z.object({
  ...forCharacter,
  options: z.record(z.string().trim().min(1).max(120), z.number().int().min(0).max(20)),
});
export type DefendInput = z.infer<typeof defendSchema>;

export const restSchema = z.object({
  rest: z.enum(['short', 'long']),
});
export type RestInput = z.infer<typeof restSchema>;

export const restMoveSchema = z.discriminatedUnion('move', [
  z.object({
    move: z.enum(['wounds', 'stress', 'armor']),
    targetId: id,
  }),
  z.object({ move: z.literal('prepare') }),
  z.object({ move: z.literal('project'), note: texto(2000, 1) }),
  z.object({ move: z.literal('other'), note: texto(300, 1) }),
]);

export const restMovesSchema = z.object({
  ...forCharacter,
  moves: z.array(restMoveSchema).max(8),
});
export type RestMovesInput = z.infer<typeof restMovesSchema>;

export const deathSchema = z.object({
  ...forCharacter,
  move: z.enum(['blaze', 'avoid', 'risk']),
  words: texto(4000).optional(),
});
export type DeathInput = z.infer<typeof deathSchema>;

export const adjustSchema = z.object({
  characterId: id,
  res: z.enum(['hp', 'stress', 'armor', 'hope']),
  delta: z.number().int().min(-99).max(99),
});
export type AdjustInput = z.infer<typeof adjustSchema>;

export const characterPatchSchema = z
  .object({
    name: texto(60, 1).optional(),
    pronouns: texto(60).optional(),
    look: texto(2000).optional(),
    portrait: z.string().trim().max(500).nullable().optional(),
    notes: texto(4000).optional(),
    cards: z
      .array(z.object({ id, loadout: z.boolean() }))
      .max(120)
      .optional(),
    items: z.array(inventoryItemSchema).max(300).optional(),
    /** Un movimiento de equipo: `key` de `gearOf`; `pays`, que el jugador ya vio que cuesta Estrés. */
    gear: z
      .object({
        key: z.string().trim().min(1).max(220),
        move: z.enum(['on', 'off', 'drop']),
        pays: z.boolean().optional(),
      })
      .optional(),
    toggles: z.array(z.string().trim().min(1).max(160)).max(120).optional(),
    tokens: z.record(z.string().trim().min(1).max(160), z.number().int().min(0).max(999)).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Indica qué quieres cambiar del personaje.',
  });
export type CharacterPatchInput = z.infer<typeof characterPatchSchema>;

export const suggestSchema = z.object({
  draft: characterDraftSchema,
  want: texto(2000),
});
export type SuggestInput = z.infer<typeof suggestSchema>;

export { RANGES, TRAITS, damageType };
export type { RestMove };
