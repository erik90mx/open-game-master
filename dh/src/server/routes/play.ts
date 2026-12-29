import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { useAction } from '../../engine/actions.ts';
import { gap, walkable } from '../../engine/board.ts';
import { refreshBoard, rivalBlockers } from '../../engine/table-board.ts';
import { resolveDeath } from '../../engine/death.ts';
import { anyStanding, event, removePending } from '../../engine/game.ts';
import type { Game } from '../../engine/game.ts';
import { adjust, endCombat } from '../../engine/gm-moves.ts';
import { grantLevel } from '../../engine/levels.ts';
import { startRest, chooseRest, finishRest } from '../../engine/rest.ts';
import { attack, help, resolveRoll, unroll } from '../../engine/roll-flow.ts';
import { defend } from '../../engine/hits.ts';
import { suggestCharacter } from '../../gm/helper.ts';
import { idiomaDe } from '../../idiomas/servidor.ts';
import { LlmError } from '../../gm/llm.ts';
import { prepareCampaign } from '../../gm/prepare.ts';
import type { TurnDoc } from '../../gm/turn.ts';
import type { Campaign, Character, RestMove } from '../../shared/types.ts';
import {
  adjustSchema,
  attackSchema,
  deathSchema as deathBody,
  defendSchema as defendBody,
  restMovesSchema,
  restSchema,
  rollSchema,
  saySchema,
  suggestSchema,
  useSchema,
  walkSchema,
} from '../../shared/api.ts';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, readJson } from '../http.ts';
import { touchSession } from '../session.ts';
import { withUsageScope } from '../usage.ts';
import { avisarMiembros } from '../avisos.ts';
import { freeSeat, quietTable } from '../seats.ts';

const BUSY = 'El DJ está narrando; espera un momento.';
const FINISHED = 'Esta partida ya terminó. La historia queda para leerla.';

function isBusy(context: AppContext, id: string, g: Game): boolean {
  return (
    context.turns.isBusy(id) ||
    g.c.turn.status === 'thinking' ||
    g.c.turn.status === 'writing'
  );
}

function pendingOwnerNames(g: Game): string[] {
  const pending = g.c.turn.pending;
  if (!pending) return [];
  if (pending.type === 'rest') {
    const names = Object.entries(pending.choices)
      .filter(([, choice]) => choice === null)
      .map(([id]) => g.pcs.get(id)?.name ?? id);
    return names.length > 0 ? names : ['el grupo'];
  }
  if ('characterId' in pending) {
    return [g.pcs.get(pending.characterId)?.name ?? 'alguien'];
  }
  return ['alguien'];
}

function pendingMessage(g: Game): string {
  const names = pendingOwnerNames(g);
  return names.length > 0
    ? `Hay una espera pendiente de ${names.join(', ')}.`
    : 'Hay una espera pendiente.';
}

function assertFree(context: AppContext, id: string, g: Game): void {
  if (isBusy(context, id, g)) throw new HttpError(409, BUSY);
}

function assertNoPending(g: Game): void {
  if (g.c.turn.pending) throw new HttpError(409, pendingMessage(g));
}

function assertResponsePending(
  g: Game,
  characterId: string,
  type: 'roll' | 'damage' | 'rest' | 'death',
): void {
  const pending = g.c.turn.pending;
  if (!pending) return;
  if (pending.type !== type) {
    throw new HttpError(409, pendingMessage(g));
  }
  if (pending.type === 'rest') {
    if (!(characterId in pending.choices)) throw new HttpError(409, pendingMessage(g));
    return;
  }
  if (pending.characterId !== characterId) {
    const name = g.pcs.get(pending.characterId)?.name ?? 'otro personaje';
    throw new HttpError(409, `Hay una espera pendiente de ${name}.`);
  }
}

interface CampaignState {
  campaign: Campaign;
  g: Game;
}

function campaignState(context: AppContext, id: string, userId: string): CampaignState {
  const campaign = context.table.requireMember(id, userId);
  if (campaign.status === 'finished') throw new HttpError(409, FINISHED);
  const g = context.table.loadTable(id);
  if (!g) throw new HttpError(404, 'La partida no existe.');
  return { campaign, g };
}

function ownMemberCharacter(g: Game, campaign: Campaign, userId: string): Character | null {
  const member = campaign.members.find((entry) => entry.userId === userId);
  if (!member?.characterId) return null;
  return g.pcs.get(member.characterId) ?? null;
}

function requireActor(
  context: AppContext,
  campaignId: string,
  userId: string,
  bodyCharacterId: string | undefined,
  options: { allowDead?: boolean; allowDown?: boolean; allowAnyOwner?: boolean } = {},
): CampaignState & { character: Character } {
  const state = campaignState(context, campaignId, userId);
  const { campaign, g } = state;
  let character: Character | undefined;
  if (bodyCharacterId) {
    character = g.pcs.get(bodyCharacterId);
    if (!character) throw new HttpError(404, 'Ese personaje no está en la partida.');
    if (character.userId !== userId && campaign.ownerId !== userId) {
      throw new HttpError(403, 'Solo quien creó la partida puede responder por otro personaje.');
    }
  } else {
    const own = ownMemberCharacter(g, campaign, userId);
    if (!own) throw new HttpError(400, 'Elige un personaje antes de jugar.');
    character = own;
  }
  if (!character) throw new HttpError(404, 'Ese personaje no está en la partida.');
  const mayAct =
    character.status === 'alive' ||
    Boolean(options.allowDead) ||
    (Boolean(options.allowDown) && character.status === 'down');
  if (!mayAct) {
    throw new HttpError(400, `${character.name} no puede actuar ahora mismo.`);
  }
  return { ...state, character };
}

function applyInput<T>(
  context: AppContext,
  id: string,
  fn: (g: Game) => T,
): { upTo: number; result: T } {
  const upTo = context.db.lastSeq(id);
  let result!: T;
  context.db.tx(() => {
    context.table.snapshot(id, 'input');
    result = context.table.updateTable(id, (g) => {
      touchSession(g);
      return fn(g);
    });
  });
  return { upTo, result };
}

function runAnswer(context: AppContext, id: string, guide: string, upTo: number): void {
  void withUsageScope({ campaignId: id }, () => context.turns.answer(id, guide, upTo)).catch(
    () => undefined,
  );
}

function runBegin(context: AppContext, id: string, input: string, upTo: number): void {
  void withUsageScope({ campaignId: id }, () => context.turns.begin(id, input, upTo)).catch(
    () => undefined,
  );
}

function namedGuide(character: Character | null | undefined, guide: string): string {
  if (!character || guide.includes(character.name)) return guide;
  return `${character.name}: ${guide}`;
}

export function createPlayRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.post('/campaigns/:id/start', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const { campaign, g } = campaignState(context, id, user.id);
    if (campaign.ownerId !== user.id) {
      throw new HttpError(403, 'Solo quien creó la partida puede hacer esto.');
    }
    if (campaign.status !== 'lobby') {
      throw new HttpError(409, 'La partida ya está en marcha.');
    }
    const missing = campaign.members.filter(
      (member) => !member.characterId || !g.pcs.has(member.characterId),
    );
    if (missing.length > 0) {
      const names = missing.map((member) => member.name || member.userId).join(', ');
      throw new HttpError(400, `Falta que ${names} elija${missing.length === 1 ? '' : 'n'} personaje.`);
    }
    context.table.updateTable(id, (g) => {
      if (g.c.status !== 'lobby') {
        throw new HttpError(409, 'La partida ya está en marcha.');
      }
      g.c.status = 'preparing';
      g.c.fear = g.pcs.size;
    });
    const prepareDeps = {
      llm: context.llm,
      effort: context.config.llmEffort,
      update: <T,>(campaignId: string, fn: (game: Game) => T): T =>
        context.table.updateTable(campaignId, fn),
      load: (campaignId: string) => {
        const loaded = context.table.loadTable(campaignId);
        if (!loaded) throw new HttpError(404, 'La partida no existe.');
        return loaded;
      },
      begin: async (campaignId: string, input: string) => {
        const beginUpTo = context.db.lastSeq(campaignId);
        await context.turns.begin(campaignId, input, beginUpTo);
      },
      onReady: (campaignId: string) => {
        const loaded = context.table.loadTable(campaignId);
        if (!loaded) return;
        avisarMiembros(
          context.puente,
          context.live,
          loaded.c,
          'dh_lista',
          `La partida «${loaded.c.title}» está lista para empezar.`,
          `/dh/partida/${campaignId}`,
        );
      },
    };
    void withUsageScope({ campaignId: id }, () => prepareCampaign(prepareDeps, id)).catch(
      () => undefined,
    );
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/say', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, saySchema);
    const { campaign, g } = campaignState(context, id, user.id);
    if (body.aside) {
      const own = ownMemberCharacter(g, campaign, user.id);
      context.db.tx(() => {
        context.table.updateTable(id, (gg) => {
          touchSession(gg);
          gg.out.push({
            kind: 'aside',
            userId: user.id,
            characterId: own?.id ?? null,
            text: body.text,
            data: null,
          });
        });
      });
      return c.json({ ok: true }, 202);
    }
    assertFree(context, id, g);
    const character = ownMemberCharacter(g, campaign, user.id);
    if (!character) throw new HttpError(400, 'Elige un personaje antes de jugar.');
    if (character.status !== 'alive') {
      throw new HttpError(400, `${character.name} no puede actuar ahora mismo.`);
    }
    let cancelRoll = false;
    const pending = g.c.turn.pending;
    if (pending) {
      if (pending.type === 'roll' && pending.characterId === character.id && pending.callId !== null) {
        cancelRoll = true;
      } else if (pending.type !== 'rest' && 'characterId' in pending && pending.characterId !== character.id) {
        throw new HttpError(409, pendingMessage(g));
      } else if (pending.type === 'rest') {
        const mine = pending.choices[character.id];
        if (mine === null || mine === undefined) {
          throw new HttpError(409, 'Primero elijan sus acciones de descanso.');
        }
        const missing = Object.entries(pending.choices)
          .filter(([, choice]) => choice === null)
          .map(([id]) => g.pcs.get(id)?.name ?? id);
        if (missing.length > 0) {
          const names =
            missing.length === 1
              ? missing[0]!
              : `${missing.slice(0, -1).join(', ')} y ${missing[missing.length - 1]!}`;
          throw new HttpError(
            409,
            `Falta que ${names} ${missing.length === 1 ? 'elija' : 'elijan'} sus acciones de descanso.`,
          );
        }
        throw new HttpError(409, 'Primero elijan sus acciones de descanso.');
      } else {
        throw new HttpError(409, pendingMessage(g));
      }
    }
    let beginInput = `${character.name}: ${body.text}`;
    const cancelGuide = `${character.name}, en vez de tirar: ${body.text}`;
    const { upTo } = applyInput(context, id, (gg) => {
      const pc = gg.pcs.get(character.id);
      if (cancelRoll) {
        const current = gg.c.turn.pending;
        if (current && current.type === 'roll' && current.characterId === pc?.id) {
          removePending(gg, current);
        }
      }
      if (body.square) {
        const board = gg.c.scene.board;
        const token = board?.tokens.find((entry) => entry.id === character.id);
        const distance = token ? gap(token, body.square) : null;
        const ago =
          distance === null ? '' : `, a ${distance} casilla${distance === 1 ? '' : 's'}`;
        beginInput = `${character.name}: ${body.text} [quiere llegar a la casilla ${body.square.x},${body.square.y}${ago}]`;
      }
      gg.out.push({
        kind: 'player',
        userId: user.id,
        characterId: character.id,
        text: body.text,
        data: null,
      });
    });
    if (cancelRoll) runAnswer(context, id, cancelGuide, upTo);
    else runBegin(context, id, beginInput, upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/walk', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, walkSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    assertNoPending(state.g);
    if ((state.g.c.turn.queue?.length ?? 0) > 0) {
      throw new HttpError(409, 'Hay una espera pendiente.');
    }
    const actor = requireActor(context, id, user.id, undefined);
    if (actor.g.c.scene.kind !== 'combat' || !actor.g.c.scene.board) {
      throw new HttpError(400, 'No hay un tablero de combate abierto.');
    }
    if (actor.character.conditions.some((condition) => condition.id === 'restrained')) {
      throw new HttpError(400, `${actor.character.name} está Apresado y no puede moverse.`);
    }
    context.table.updateTable(id, (gg) => {
      touchSession(gg);
      refreshBoard(gg);
      const board = gg.c.scene.board;
      if (!board) throw new HttpError(400, 'No hay un tablero de combate abierto.');
      const pc = gg.pcs.get(actor.character.id);
      if (!pc || pc.status !== 'alive') {
        throw new HttpError(400, 'Ese personaje no puede moverse ahora mismo.');
      }
      if (pc.conditions.some((condition) => condition.id === 'restrained')) {
        throw new HttpError(400, `${pc.name} está Apresado y no puede moverse.`);
      }
      const blockers = rivalBlockers(gg, pc);
      const reachable = walkable(board, pc.id, blockers);
      const index = body.y * board.width + body.x;
      if (!reachable.has(index)) {
        throw new HttpError(400, 'Esa casilla no está al alcance.');
      }
      const token = board.tokens.find((entry) => entry.id === pc.id);
      if (!token) throw new HttpError(400, `${pc.name} no está en el tablero.`);
      token.x = body.x;
      token.y = body.y;
      refreshBoard(gg);
    });
    context.table.publishView(id);
    return c.json({ ok: true });
  });

  router.post('/campaigns/:id/attack', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, attackSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, undefined);
    assertNoPending(state.g);
    const { upTo, result } = applyInput(context, id, (gg) =>
      attack(gg, actor.character.id, body.weaponId ?? null, body.targets, {
        validateReach: true,
      }),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/use', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, useSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, undefined);
    assertNoPending(state.g);
    const { upTo, result } = applyInput(context, id, (gg) =>
      useAction(
        gg,
        actor.character.id,
        { sourceId: body.sourceId, actionId: body.actionId },
        { targets: body.targets, scale: body.scale },
      ),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/roll', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, rollSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, body.characterId);
    const pending = state.g.c.turn.pending;
    if (pending && pending.type !== 'rest' && 'characterId' in pending && pending.characterId !== actor.character.id) {
      if (actor.character.userId !== user.id && state.campaign.ownerId !== user.id) {
        throw new HttpError(403, 'Solo quien creó la partida puede responder por otro personaje.');
      }
    }
    assertResponsePending(actor.g, actor.character.id, 'roll');
    const choices = {
      experiences: body.experiences,
      adv: body.adv,
      dis: body.dis,
      ...(body.with ? { with: body.with } : {}),
    };
    const { upTo, result } = applyInput(context, id, (gg) =>
      resolveRoll(gg, actor.character.id, choices),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/help', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, undefined);
    const { upTo, result } = applyInput(context, id, (gg) => help(gg, actor.character.id));
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/unroll', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, undefined);
    const pending = state.g.c.turn.pending;
    if (pending) {
      if (pending.type !== 'roll' || pending.characterId !== actor.character.id) {
        throw new HttpError(409, pendingMessage(state.g));
      }
    }
    const { upTo, result } = applyInput(context, id, (gg) => unroll(gg));
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/defend', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, defendBody);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, body.characterId);
    assertResponsePending(actor.g, actor.character.id, 'damage');
    const { upTo, result } = applyInput(context, id, (gg) =>
      defend(gg, actor.character.id, body.options),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/rest', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, restSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const own = ownMemberCharacter(state.g, state.campaign, user.id);
    const allowDown = body.rest === 'long' && own?.status === 'down' && !anyStanding(state.g);
    const actor = requireActor(context, id, user.id, undefined, { allowDown });
    assertNoPending(state.g);
    const { upTo, result } = applyInput(context, id, (gg) => {
      if (!anyStanding(gg) && gg.c.scene.kind === 'combat') {
        endCombat(gg, 'se_van');
      }
      return startRest(gg, body.rest);
    });
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/rest/moves', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, restMovesSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const pendingRest = state.g.c.turn.pending?.type === 'rest' ? state.g.c.turn.pending : null;
    const target = body.characterId
      ? state.g.pcs.get(body.characterId)
      : ownMemberCharacter(state.g, state.campaign, user.id);
    const allowDown = pendingRest?.rest === 'long' && target?.status === 'down';
    const actor = requireActor(context, id, user.id, body.characterId, { allowDown });
    assertResponsePending(actor.g, actor.character.id, 'rest');
    const { upTo, result } = applyInput(context, id, (gg) =>
      chooseRest(gg, actor.character.id, body.moves as RestMove[]),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/rest/finish', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const state = campaignState(context, id, user.id);
    if (state.campaign.ownerId !== user.id) {
      throw new HttpError(403, 'Solo quien creó la partida puede hacer esto.');
    }
    assertFree(context, id, state.g);
    const ownerCharacter = ownMemberCharacter(state.g, state.campaign, user.id);
    const { upTo, result } = applyInput(context, id, (gg) => finishRest(gg));
    runAnswer(context, id, namedGuide(ownerCharacter, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/death', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, deathBody);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const actor = requireActor(context, id, user.id, body.characterId, { allowDead: true });
    assertResponsePending(actor.g, actor.character.id, 'death');
    const { upTo, result } = applyInput(context, id, (gg) =>
      resolveDeath(gg, actor.character.id, { move: body.move, words: body.words }),
    );
    runAnswer(context, id, namedGuide(actor.character, result.guide), upTo);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/level', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const state = campaignState(context, id, user.id);
    if (state.campaign.ownerId !== user.id) {
      throw new HttpError(403, 'Solo quien creó la partida puede hacer esto.');
    }
    assertFree(context, id, state.g);
    applyInput(context, id, (gg) => grantLevel(gg));
    return c.json({ ok: true });
  });

  router.post('/campaigns/:id/adjust', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const body = await readJson(c, adjustSchema);
    const state = campaignState(context, id, user.id);
    assertFree(context, id, state.g);
    const target = state.g.pcs.get(body.characterId);
    if (!target) throw new HttpError(404, 'Ese personaje no está en la partida.');
    if (target.userId !== user.id && state.campaign.ownerId !== user.id) {
      throw new HttpError(403, 'Solo quien creó la partida puede ajustar otro personaje.');
    }
    applyInput(context, id, (gg) =>
      adjust(gg, body.characterId, body.res, body.delta, 'Ajuste manual'),
    );
    return c.json({ ok: true });
  });

  router.delete('/campaigns/:id/members/:userId', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const targetId = c.req.param('userId');
    const campaign = context.table.requireMember(id, user.id);
    if (targetId !== user.id && campaign.ownerId !== user.id) {
      throw new HttpError(403, 'Solo quien creó la partida puede sacar a otro miembro.');
    }
    if (targetId === campaign.ownerId) {
      throw new HttpError(409, 'Quien creó la partida no puede salirse; puede borrarla.');
    }
    const member = campaign.members.find((entry) => entry.userId === targetId);
    if (!member) throw new HttpError(404, 'Ese miembro no está en la partida.');
    if (campaign.status === 'finished') {
      context.table.updateTable(id, (gg) => {
        gg.c.members = gg.c.members.filter((entry) => entry.userId !== targetId);
      });
      context.live.disconnect(id, targetId);
      return c.json({ ok: true });
    }
    const g = context.table.loadTable(id);
    if (!g) throw new HttpError(404, 'La partida no existe.');
    assertFree(context, id, g);

    let guide: string | null = null;
    context.table.updateTable(id, (gg) => {
      const freshMember = gg.c.members.find((entry) => entry.userId === targetId);
      if (!freshMember) throw new HttpError(404, 'Ese miembro no está en la partida.');
      if (gg.c.ownerId === targetId) {
        throw new HttpError(409, 'Quien creó la partida no puede salirse; puede borrarla.');
      }
      const freed = freeSeat(context, gg, freshMember);
      const name = freed.character?.name ?? freshMember.name;
      gg.c.members = gg.c.members.filter((entry) => entry.userId !== targetId);
      if (gg.c.status === 'playing') {
        event(gg, 'journal', [`${name} se va de la historia`]);
      }
      if (freed.guide) {
        if (gg.pcs.size === 0) quietTable(context, gg);
        else guide = freed.guide;
      }
    });

    context.live.disconnect(id, targetId);
    if (guide) {
      const upTo = context.db.lastSeq(id);
      runAnswer(context, id, guide, upTo);
    }
    return c.json({ ok: true });
  });

  router.post('/campaigns/:id/undo', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const state = campaignState(context, id, user.id);
    const hasCopy = context.table.hasSnapshot(id, 'input');
    if (hasCopy && (context.turns.isBusy(id) || state.g.c.turn.status !== 'idle')) {
      await context.turns.cancel(id);
    }
    const restored = hasCopy ? context.table.restore(id, 'input') : null;
    if (restored) {
      return c.json(
        {
          ok: true,
          ...restored.view,
          view: restored.view,
          messages: restored.messages,
          hasMore: restored.hasMore,
        },
        202,
      );
    }
    const current = context.table.view(id);
    const page = context.table.pageMessages(id, null, 40);
    return c.json(
      {
        ok: true,
        ...(current ?? {}),
        ...(current ? { view: current } : {}),
        messages: page.messages,
        hasMore: page.hasMore,
      },
      202,
    );
  });

  router.post('/campaigns/:id/retry', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    campaignState(context, id, user.id);
    await context.turns.cancel(id);
    const restored = context.table.restore(id, 'llm');
    if (!restored) throw new HttpError(409, 'No hay nada que repetir.');
    void withUsageScope({ campaignId: id }, () => context.turns.retry(id)).catch(() => undefined);
    return c.json({ ok: true }, 202);
  });

  router.post('/campaigns/:id/continue', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    campaignState(context, id, user.id);
    if (context.turns.isBusy(id)) throw new HttpError(409, BUSY);
    const turn = context.db.getTurn(id) as TurnDoc | null;
    if (!turn) throw new HttpError(409, 'No hay un turno pendiente.');
    void withUsageScope({ campaignId: id }, () => context.turns.resume(id)).catch(
      () => undefined,
    );
    return c.json({ ok: true }, 202);
  });

  router.post('/characters/suggest', async (c) => {
    const user = c.get('user')!;
    const body = await readJson(c, suggestSchema);
    const idioma = idiomaDe(c.req.raw);
    try {
      const result = await withUsageScope({ purpose: 'personaje', userId: user.id }, () =>
        suggestCharacter(
          context.llm,
          body.draft,
          body.want,
          context.contentFor(idioma).ix,
          [],
          context.config.llmEffort,
          idioma,
        ),
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof LlmError) throw new HttpError(503, error.message);
      throw error;
    }
  });

  router.get('/campaigns/:id/voice/:messageId', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const campaign = context.table.requireMember(id, user.id);
    const message = context.db.getMessage(id, c.req.param('messageId'));
    if (!message || message.kind !== 'gm') {
      throw new HttpError(404, 'Mensaje no encontrado.');
    }
    const audio = await context.voice.audio(id, message.id, message.text, campaign.ownerId);
    if ('file' in audio) {
      c.header('Cache-Control', 'private, max-age=86400');
      const served = await serveStatic({ path: audio.file })(c, async () => {
        throw new HttpError(404, 'Mensaje no encontrado.');
      });
      return served ?? c.res;
    }
    return new Response(audio.stream, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  return router;
}
