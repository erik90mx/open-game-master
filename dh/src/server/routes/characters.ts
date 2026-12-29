import { Hono } from 'hono';
import { z } from 'zod';
import { applyLevel, createCharacter } from '../../engine/build.ts';
import { moveGear, swapCard, toggle } from '../../engine/actions.ts';
import { copyCharacter } from '../../engine/copy.ts';
import { gearChange } from '../../engine/gear.ts';
import { sheetOf } from '../../engine/sheet.ts';
import { itemsNamed, type ContentIndex } from '../../engine/content.ts';
import type { Character, CharacterView, LevelRecord } from '../../shared/types.ts';
import type { Idioma } from '../../idiomas/idioma.ts';
import { idiomaDe } from '../../idiomas/servidor.ts';
import {
  characterDraftSchema,
  characterPatchSchema,
  levelRecordSchema,
} from '../../shared/api.ts';
import type { CharacterPatchInput } from '../../shared/api.ts';

import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, readJson } from '../http.ts';
import { touchSession } from '../session.ts';
import { RUTA_BASE } from '../../shared/ruta.ts';

const createCharacterSchema = z.preprocess(
  (input) => {
    if (input && typeof input === 'object' && !Array.isArray(input)) {
      const record = input as Record<string, unknown>;
      if (record.portrait === undefined) return { ...record, portrait: null };
    }
    return input;
  },
  characterDraftSchema,
);

const PORTRAIT_PREFIX = `${RUTA_BASE}/api/portraits/`;

function validatePortrait(
  context: AppContext,
  userId: string,
  portrait: string | null | undefined,
): void {
  if (!portrait || !portrait.startsWith(PORTRAIT_PREFIX)) return;
  const id = portrait.slice(PORTRAIT_PREFIX.length);
  const stored = id ? context.db.getPortrait(id) : null;
  if (!stored || stored.userId !== userId) {
    throw new HttpError(400, 'Esa imagen no existe.');
  }
}

function characterView(
  context: AppContext,
  character: Character,
  idioma: Idioma,
): CharacterView & { id: string } {
  const ix = context.contentFor(idioma).ix;
  const shown: Character = { ...character, items: itemsNamed(character.items, ix) };
  const base: CharacterView = {
    character: shown,
    sheet: sheetOf(shown, ix),
  };
  return { ...base, id: character.id };
}

function idiomaGuardadoDe(
  context: AppContext,
  character: Character,
  idiomaPeticion: Idioma,
): Idioma {
  if (!character.campaignId) return idiomaPeticion;
  const campaign = context.db.getCampaign(character.campaignId);
  return campaign ? (campaign.language ?? 'es') : idiomaPeticion;
}

function ownCharacter(context: AppContext, id: string, userId: string): Character {
  const character = context.db.getCharacter(id);
  if (!character || character.userId !== userId) {
    throw new HttpError(404, 'El personaje no existe.');
  }
  return character;
}

function bad(message: string): never {
  throw new HttpError(400, message);
}

function validatePatch(character: Character, patch: CharacterPatchInput, ix: ContentIndex): void {
  let nextCards = character.cards;
  if (patch.cards) {
    const currentIds = new Set(character.cards.map((card) => card.id));
    const seen = new Set<string>();
    for (const card of patch.cards) {
      if (!currentIds.has(card.id)) {
        bad('Solo puedes cambiar qué cartas llevas en la mano, no cuáles tienes.');
      }
      if (seen.has(card.id)) bad('Hay una carta repetida.');
      seen.add(card.id);
      if (!ix.card(card.id)) bad('La carta no existe en el contenido.');
    }
    if (seen.size !== currentIds.size || patch.cards.length !== character.cards.length) {
      bad('Las cartas deben ser las mismas; solo cambia su estado en mano.');
    }
    if (patch.cards.filter((card) => card.loadout).length > 5) {
      bad('No puedes llevar más de cinco cartas en la mano.');
    }
    const loadouts = new Map(patch.cards.map((card) => [card.id, card.loadout]));
    nextCards = character.cards.map((card) => ({
      id: card.id,
      loadout: loadouts.get(card.id) ?? card.loadout,
    }));
  }

  const nextItems = patch.items
    ? itemsNamed(patch.items.map((item) => ({ ...item })), ix)
    : character.items;
  const candidate: Character = {
    ...character,
    cards: nextCards,
    items: nextItems,
  };
  const sheet = sheetOf(candidate, ix);

  if (patch.toggles) {
    const offered = new Set<string>();
    for (const entry of sheet.features) {
      for (const effect of entry.feature.effects ?? []) {
        if (effect.toggle) offered.add(effect.id);
      }
    }
    for (const effectId of patch.toggles) {
      if (!offered.has(effectId)) bad('Ese efecto no está disponible en tu hoja.');
    }
  }

  if (patch.tokens) {
    const offered = new Map<string, number | null>();
    for (const entry of sheet.features) {
      if (!entry.tokens) continue;
      offered.set(entry.feature.id, entry.tokens.max);
      offered.set(entry.sourceId, entry.tokens.max);
    }
    for (const [key, value] of Object.entries(patch.tokens)) {
      if (!offered.has(key)) bad('Ese rasgo no tiene fichas en tu hoja.');
      const max = offered.get(key);
      if (max !== null && max !== undefined && value > max) {
        bad(`Ese rasgo no puede tener más de ${max} fichas.`);
      }
    }
  }
}

function applyPatch(character: Character, patch: CharacterPatchInput, ix: ContentIndex): void {
  if (patch.name !== undefined) character.name = patch.name;
  if (patch.pronouns !== undefined) character.pronouns = patch.pronouns;
  if (patch.look !== undefined) character.look = patch.look;
  if (patch.portrait !== undefined) character.portrait = patch.portrait;
  if (patch.notes !== undefined) character.story.notes = patch.notes;
  if (patch.cards !== undefined) {
    const loadouts = new Map(patch.cards.map((card) => [card.id, card.loadout]));
    character.cards = character.cards.map((card) => ({
      id: card.id,
      loadout: loadouts.get(card.id) ?? card.loadout,
    }));
  }
  if (patch.items !== undefined) {
    character.items = itemsNamed(patch.items.map((item) => ({ ...item })), ix);
  }
  if (patch.toggles !== undefined) character.toggles = [...patch.toggles];
  if (patch.tokens !== undefined) character.tokens = { ...patch.tokens };
}

export function createCharacterRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/characters', (c) => {
    const user = c.get('user')!;
    const idioma = idiomaDe(c.req.raw);
    const list = context.db
      .listCharactersByUser(user.id)
      .map((character) => characterView(context, character, idioma));
    return c.json(list);
  });

  router.post('/characters', async (c) => {
    const user = c.get('user')!;
    const body = await readJson(c, createCharacterSchema);
    validatePortrait(context, user.id, body.portrait);
    const now = context.now();
    const idioma = idiomaDe(c.req.raw);
    const character = createCharacter(
      body,
      {
        id: context.newId(),
        userId: user.id,
        now,
        newId: context.newId,
      },
      context.contentFor(idioma).ix,
    );
    context.db.insertCharacter(character);
    return c.json(characterView(context, character, idioma));
  });

  router.post('/characters/:id/copy', (c) => {
    const user = c.get('user')!;
    const character = ownCharacter(context, c.req.param('id'), user.id);
    const idiomaPeticion = idiomaDe(c.req.raw);
    const idiomaGuardado = idiomaGuardadoDe(context, character, idiomaPeticion);
    const copy = copyCharacter(character, context.contentFor(idiomaGuardado).ix, {
      id: context.newId(),
      now: context.now(),
    });
    context.db.insertCharacter(copy);
    return c.json(characterView(context, copy, idiomaPeticion));
  });

  router.patch('/characters/:id', async (c) => {
    const user = c.get('user')!;
    const character = ownCharacter(context, c.req.param('id'), user.id);
    const patch = await readJson(c, characterPatchSchema);
    validatePortrait(context, user.id, patch.portrait);
    const idiomaPeticion = idiomaDe(c.req.raw);
    const idiomaGuardado = idiomaGuardadoDe(context, character, idiomaPeticion);
    const ixGuardado = context.contentFor(idiomaGuardado).ix;
    const campaign = character.campaignId ? context.db.getCampaign(character.campaignId) : null;
    const playing = campaign?.status === 'playing';
    if (playing && patch.tokens !== undefined) {
      throw new HttpError(409, 'Eso se cambia desde la mesa.');
    }
    const gear = patch.gear;
    const quietGear =
      gear !== undefined &&
      gear.key.startsWith('item:') &&
      (gear.move === 'on' || gear.move === 'off');
    const strict =
      patch.cards !== undefined ||
      patch.toggles !== undefined ||
      (gear !== undefined && !quietGear);
    if (character.campaignId && strict) {
      const campaignId = character.campaignId;
      const g = context.table.loadTable(campaignId);
      if (
        campaign?.status === 'preparing' ||
        context.turns.isBusy(campaignId) ||
        g?.c.turn.status === 'thinking' ||
        g?.c.turn.status === 'writing'
      ) {
        throw new HttpError(409, 'El DJ está narrando; espera un momento.');
      }
    }
    if (playing && character.campaignId && (strict || gear !== undefined)) {
      const campaignId = character.campaignId;
      validatePatch(character, patch, ixGuardado);
      context.db.tx(() => {
        if (strict) context.table.snapshot(campaignId, 'input');
        context.table.updateTable(campaignId, (g) => {
          touchSession(g);
          const pc = g.pcs.get(character.id);
          if (!pc) throw new HttpError(404, 'El personaje no existe.');
          if (gear) {
            const sheet = sheetOf(pc, g.ix);
            const preview = gearChange(pc, g.ix, gear.key, gear.move, {
              danger: g.c.scene.kind === 'combat',
              freeStress: sheet.stressMax - pc.marks.stress,
            });
            if (preview.ok && preview.stress > 0 && gear.pays !== true) {
              throw new HttpError(
                409,
                'Están en peligro: empuñar otra arma cuesta 1 de Estrés. Hazlo desde la mesa.',
              );
            }
          }
          if (patch.name !== undefined) pc.name = patch.name;
          if (patch.pronouns !== undefined) pc.pronouns = patch.pronouns;
          if (patch.look !== undefined) pc.look = patch.look;
          if (patch.portrait !== undefined) pc.portrait = patch.portrait;
          if (patch.notes !== undefined) pc.story.notes = patch.notes;
          if (patch.items !== undefined) {
            pc.items = itemsNamed(patch.items.map((item) => ({ ...item })), ixGuardado);
          }
          if (gear) moveGear(g, pc.id, gear.key, gear.move);
          if (patch.cards) {
            const desired = new Map(patch.cards.map((card) => [card.id, card.loadout]));
            const toIn = pc.cards
              .filter((card) => !card.loadout && desired.get(card.id) === true)
              .map((card) => card.id);
            const toOut = pc.cards
              .filter((card) => card.loadout && desired.get(card.id) === false)
              .map((card) => card.id);
            const pairs = Math.min(toIn.length, toOut.length);
            for (let index = 0; index < pairs; index += 1) {
              swapCard(g, pc.id, toIn[index]!, toOut[index]!);
            }
            for (let index = pairs; index < toIn.length; index += 1) {
              swapCard(g, pc.id, toIn[index]!, null);
            }
            for (let index = pairs; index < toOut.length; index += 1) {
              const entry = pc.cards.find((card) => card.id === toOut[index]);
              if (entry) entry.loadout = false;
            }
          }
          if (patch.toggles) {
            const wanted = new Set(patch.toggles);
            for (const effectId of [...pc.toggles]) {
              if (!wanted.has(effectId)) toggle(g, pc.id, effectId);
            }
            for (const effectId of patch.toggles) {
              if (!pc.toggles.includes(effectId)) toggle(g, pc.id, effectId);
            }
          }
        });
      });
      const updated = context.db.getCharacter(character.id)!;
      return c.json(characterView(context, updated, idiomaPeticion));
    }
    validatePatch(character, patch, ixGuardado);
    applyPatch(character, patch, ixGuardado);
    if (gear) {
      const result = gearChange(character, ixGuardado, gear.key, gear.move, {
        danger: false,
        freeStress: 0,
      });
      if (!result.ok) bad(result.reason);
      character.equip = result.equip;
      character.items = result.items;
    }

    character.updatedAt = context.now();
    context.db.saveCharacter(character);
    if (character.campaignId) context.table.publishView(character.campaignId);
    return c.json(characterView(context, character, idiomaPeticion));
  });

  router.delete('/characters/:id', (c) => {
    const user = c.get('user')!;
    const character = ownCharacter(context, c.req.param('id'), user.id);
    if (character.campaignId) {
      const campaign = context.db.getCampaign(character.campaignId);
      if (campaign) {
        throw new HttpError(
          409,
          `${character.name} está jugando en «${campaign.title}». Déjala primero.`,
        );
      }
    }
    context.db.deleteCharacter(character.id);
    return c.json({ ok: true });
  });

  router.post('/characters/:id/level', async (c) => {
    const user = c.get('user')!;
    const character = ownCharacter(context, c.req.param('id'), user.id);
    const record = await readJson(c, levelRecordSchema);
    const idiomaPeticion = idiomaDe(c.req.raw);
    const idiomaGuardado = idiomaGuardadoDe(context, character, idiomaPeticion);
    const updated = applyLevel(
      character,
      record as LevelRecord,
      context.contentFor(idiomaGuardado).ix,
      context.newId,
    );
    updated.updatedAt = context.now();
    context.db.saveCharacter(updated);
    if (updated.campaignId) context.table.publishView(updated.campaignId);
    return c.json(characterView(context, updated, idiomaPeticion));
  });

  return router;
}
