import { describe, expect, test } from 'vitest';
import {
  adjustSchema,
  attackSchema,
  campaignCreateSchema,
  campaignPatchSchema,
  characterDraftSchema,
  characterPatchSchema,
  deathSchema,
  defendSchema,
  joinSchema,
  levelRecordSchema,
  resolveDraft,
  restMovesSchema,
  restSchema,
  rollSchema,
  saySchema,
  seatSchema,
  suggestSchema,
  useSchema,
} from '../src/shared/api.ts';
import { content, makeDraft } from './servidor-fixture.ts';

describe('esquemas de petición', () => {
  test('recorta textos y aplica topes de 4000, 2000 y 60', () => {
    expect(saySchema.parse({ text: '  Hola  ', aside: false }).text).toBe('Hola');
    expect(saySchema.safeParse({ text: 'x'.repeat(4001), aside: false }).success).toBe(false);
    expect(saySchema.safeParse({ text: 'x'.repeat(4000), aside: false }).success).toBe(true);

    expect(campaignCreateSchema.parse({ frame: 'libre', premise: '  idea  ' }).premise).toBe('idea');
    expect(campaignCreateSchema.safeParse({ frame: 'libre', premise: 'x'.repeat(2001) }).success).toBe(false);
    expect(campaignCreateSchema.safeParse({ frame: 'libre', premise: '', title: 'x'.repeat(61) }).success).toBe(false);
    expect(campaignCreateSchema.safeParse({ frame: 'libre', premise: '', title: 'x'.repeat(60) }).success).toBe(true);
    expect(campaignPatchSchema.safeParse({}).success).toBe(false);
  });

  test('todos los cuerpos de juego tienen esquema', () => {
    expect(joinSchema.parse({ code: ' abcdef ' }).code).toBe('ABCDEF');
    expect(joinSchema.safeParse({ code: 'ABC' }).success).toBe(false);
    expect(seatSchema.safeParse({ characterId: 'abc' }).success).toBe(true);
    expect(attackSchema.parse({ weaponId: null, targets: ['a'] }).targets).toEqual(['a']);
    expect(useSchema.parse({ sourceId: 's', actionId: 'a' }).scale).toBe(1);
    expect(rollSchema.parse({ experiences: [], adv: 1, dis: 'x' }).dis).toBe('x');
    expect(defendSchema.parse({ options: { armor: 1 } }).options).toEqual({ armor: 1 });
    expect(restSchema.parse({ rest: 'short' }).rest).toBe('short');
    expect(restMovesSchema.parse({ moves: [{ move: 'prepare' }, { move: 'project', note: 'Mapa' }] }).moves).toHaveLength(2);
    expect(deathSchema.parse({ move: 'blaze', words: '  Adiós  ' }).words).toBe('Adiós');
    expect(adjustSchema.parse({ characterId: 'c', res: 'hp', delta: -2 }).delta).toBe(-2);

    const draft = makeDraft('  Kael  ');
    expect(characterDraftSchema.safeParse(draft).success).toBe(true);
    expect(resolveDraft(draft).name).toBe('Kael');
    expect(suggestSchema.safeParse({ draft, want: '  algo  ' }).success).toBe(true);
    expect(characterPatchSchema.safeParse({}).success).toBe(false);
    expect(characterPatchSchema.parse({ name: '  Nuevo  ' }).name).toBe('Nuevo');

    const validLevel = {
      level: 2,
      advances: [
        { kind: 'hp', tier: 2 },
        { kind: 'stress', tier: 2 },
      ],
      cardId: content.ix.pack.cards[0]!.id,
      swap: null,
      newExperience: null,
      companionUpgrade: null,
    };
    expect(levelRecordSchema.safeParse(validLevel).success).toBe(true);
    expect(levelRecordSchema.safeParse({ ...validLevel, level: 1 }).success).toBe(false);
  });
});
