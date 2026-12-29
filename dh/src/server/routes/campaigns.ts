import { randomInt } from 'node:crypto';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { clipRecap } from '@/lib/recap';
import { copyCharacter, restAtHome } from '../../engine/copy.ts';
import { itemsNamed } from '../../engine/content.ts';
import { event } from '../../engine/game.ts';
import { cardOf, viewOf } from '../../engine/view.ts';
import type {
  Campaign,
  CampaignCard,
  Character,
  LiveEvent,
  Member,
} from '../../shared/types.ts';
import {
  campaignCreateSchema,
  campaignPatchSchema,
  joinSchema,
  seatSchema,
} from '../../shared/api.ts';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError, readJson } from '../http.ts';
import { withUsageScope } from '../usage.ts';
import { enviarAvisos, marcarVistos } from '../avisos.ts';
import { freeSeat, quietTable } from '../seats.ts';
import type { Idioma } from '../../idiomas/idioma.ts';
import { idiomaDe, traductorDe } from '../../idiomas/servidor.ts';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const BUSY = 'El DJ está narrando; espera un momento.';
const FINISHED = 'Esta partida ya terminó. La historia queda para leerla.';

function answerTurn(context: AppContext, id: string, guide: string, upTo: number): void {
  void withUsageScope({ campaignId: id }, () => context.turns.answer(id, guide, upTo)).catch(
    () => undefined,
  );
}

function newCode(context: AppContext): string {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    let code = '';
    for (let index = 0; index < 6; index += 1) {
      code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    }
    if (!context.db.campaignCodeExists(code)) return code;
  }
  throw new HttpError(500, 'No se pudo generar un código de invitación.');
}

function newCampaign(
  context: AppContext,
  user: { id: string; name: string; avatar: string | null },
  input: { title?: string; frame: string; premise: string; avoid: string; language: Idioma },
  now: string,
): Campaign {
  const id = context.newId();
  const frame = context.content.frames.find((entry) => entry.id === input.frame);
  const member: Member = {
    userId: user.id,
    name: user.name,
    avatar: user.avatar,
    characterId: null,
    lastSeenAt: now,
  };
  return {
    id,
    ownerId: user.id,
    title: input.title?.trim() ?? '',
    code: newCode(context),
    frame: input.frame,
    premise: input.premise,
    avoid: input.avoid,
    language: input.language,
    cover: frame?.cover ?? '',
    status: 'lobby',
    members: [member],
    fear: 0,
    session: { number: 1, lastActivityAt: now },
    chapter: { number: 1, title: '' },
    scene: {
      id: context.newId(),
      title: '',
      place: '',
      text: '',
      kind: 'exploration',
      image: null,
      environmentId: null,
      adversaries: [],
      startedAt: now,
    },
    turn: {
      spotlight: 'players',
      status: 'idle',
      pending: null,
      queue: [],
      freeMoves: 0,
      activated: [],
      suggestions: [],
      error: null,
    },
    countdowns: [],
    journal: [],
    shortRests: 0,
    secret: { plan: '', summary: '', summaryUpTo: 0 },
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

// Solo la crónica pública. El resumen de memoria del DJ puede adelantar secretos.
function lastRecap(context: AppContext, campaign: Campaign): CampaignCard['recap'] {
  if (campaign.status === 'lobby' || campaign.status === 'preparing') return null;
  const narrations = context.db.listMessages(campaign.id, { kind: 'gm', limit: 6 });
  for (const message of narrations.reverse()) {
    const text = clipRecap(message.text);
    if (text) return { text, at: message.at };
  }
  const scene = clipRecap(campaign.scene.text);
  if (scene) return { text: scene, at: campaign.scene.startedAt };
  const chapter = campaign.chapters?.at(-1);
  const summary = chapter && clipRecap(chapter.summary);
  return chapter && summary ? { text: summary, at: chapter.closedAt } : null;
}

export function createCampaignRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/campaigns', (c) => {
    const user = c.get('user')!;
    const cards: CampaignCard[] = context.db
      .listCampaignsForUser(user.id)
      .map((campaign) => {
        const pcs = new Map<string, Character>(
          context.db
            .listParty(campaign)
            .map((character) => [character.id, character]),
        );
        return cardOf(campaign, pcs, user.id, context.content.retratos, lastRecap(context, campaign));
      });
    return c.json(cards);
  });

  router.post('/campaigns', async (c) => {
    const user = c.get('user')!;
    if (user.canCreate === false) {
      throw new HttpError(
        403,
        'En este servidor las partidas las abre un administrador. Pídele un código para unirte.',
      );
    }
    const input = await readJson(c, campaignCreateSchema);
    const now = context.now();
    const campaign = newCampaign(
      context,
      user,
      { ...input, language: input.language ?? idiomaDe(c.req.raw) },
      now,
    );
    context.db.tx(() => {
      context.db.insertCampaign(campaign);
      context.db.addMember(campaign.id, user.id);
    });
    return c.json(viewOf(campaign, new Map(), context.contentFor(campaign.language ?? 'es').ix));
  });

  router.get('/campaigns/:id', (c) => {
    const user = c.get('user')!;
    context.table.requireMember(c.req.param('id'), user.id);
    const view = context.table.view(c.req.param('id'));
    if (!view) throw new HttpError(404, 'La partida no existe.');
    return c.json(view);
  });

  router.patch('/campaigns/:id', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    context.table.requireOwner(id, user.id);
    const patch = await readJson(c, campaignPatchSchema);
    context.table.updateTable(id, (g) => {
      if (patch.language !== undefined) {
        if (g.c.status !== 'lobby') {
          throw new HttpError(400, 'El idioma de la historia se elige antes de empezar.');
        }
        g.c.language = patch.language;
      }
      if (patch.title !== undefined) g.c.title = patch.title;
      if (patch.avoid !== undefined) g.c.avoid = patch.avoid;
    });
    const view = context.table.view(id);
    return c.json(view);
  });

  router.delete('/campaigns/:id', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const campaign = context.table.requireOwner(id, user.id);
    await context.turns.cancel(id);
    const now = context.now();
    const characters = context.db.listCharactersByCampaign(id);
    const purgeBefore = new Date(Date.parse(now) - 30 * 24 * 60 * 60 * 1000).toISOString();
    context.db.tx(() => {
      for (const character of characters) {
        character.campaignId = null;
        character.updatedAt = now;
        context.db.saveCharacter(character);
      }
      context.db.hideCampaign(id, now);
      context.db.purgeCampaigns(purgeBefore);
    });
    const users = new Set(campaign.members.map((member) => member.userId));
    for (const member of campaign.members) {
      marcarVistos(context.puente, member.userId, id);
    }
    for (const character of characters) users.add(character.userId);
    for (const userId of users) context.live.disconnect(id, userId);
    return c.json({ ok: true });
  });

  router.post('/join', async (c) => {
    const user = c.get('user')!;
    const input = await readJson(c, joinSchema);
    const campaign = context.db.getCampaignByCode(input.code);
    if (!campaign) throw new HttpError(404, 'No hay ninguna partida con ese código.');
    if (
      campaign.status === 'finished' &&
      !campaign.members.some((member) => member.userId === user.id)
    ) {
      throw new HttpError(409, 'Esa partida ya terminó.');
    }
    const now = context.now();
    let joined = false;
    context.table.updateTable(campaign.id, (g) => {
      const existing = g.c.members.find((member) => member.userId === user.id);
      if (existing) {
        existing.name = user.name;
        existing.avatar = user.avatar;
        existing.lastSeenAt = now;
      } else {
        if (g.c.members.length >= 6) {
          throw new HttpError(409, 'La mesa está llena (6 personas).');
        }
        g.c.members.push({
          userId: user.id,
          name: user.name,
          avatar: user.avatar,
          characterId: null,
          lastSeenAt: now,
        });
        joined = true;
      }
    });
    const view = context.table.view(campaign.id);
    if (
      joined &&
      campaign.ownerId !== user.id &&
      !context.live.conectado(campaign.id, campaign.ownerId)
    ) {
      enviarAvisos(context.puente, [
        {
          userId: campaign.ownerId,
          kind: 'dh_friend_joined',
          body: traductorDe(campaign.language ?? 'es').linea(
            `${user.name} se unió a «${view?.title ?? campaign.title}».`,
          ),
          href: `/dh/partida/${campaign.id}`,
          campaignId: campaign.id,
        },
      ]);
    }
    return c.json(view);
  });

  router.post('/campaigns/:id/seat', async (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const memberCampaign = context.table.requireMember(id, user.id);
    if (memberCampaign.status === 'finished') throw new HttpError(409, FINISHED);
    const input = await readJson(c, seatSchema);
    const original = context.db.getCharacter(input.characterId);
    if (!original || original.userId !== user.id) {
      throw new HttpError(404, 'El personaje no existe.');
    }
    if (!input.copy) {
      if (original.status === 'dead' || original.status === 'retired') {
        throw new HttpError(409, `${original.name} ya terminó su historia.`);
      }
      if (original.campaignId && original.campaignId !== id) {
        const old = context.db.getCampaign(original.campaignId);
        if (old) {
          throw new HttpError(409, `${original.name} está jugando en «${old.title}».`);
        }
      }
    }
    const before = context.table.loadTable(id);
    if (!before) throw new HttpError(404, 'La partida no existe.');
    if (before.c.status === 'finished') throw new HttpError(409, FINISHED);
    if (
      before.c.status === 'preparing' ||
      context.turns.isBusy(id) ||
      before.c.turn.status === 'thinking' ||
      before.c.turn.status === 'writing'
    ) {
      throw new HttpError(409, BUSY);
    }

    const now = context.now();
    let seatEvent: string | null = null;
    let guide: string | null = null;
    context.table.updateTable(id, (g) => {
      const member = g.c.members.find((entry) => entry.userId === user.id);
      if (!member) throw new HttpError(404, 'La partida no existe.');
      if (g.c.status === 'finished') throw new HttpError(409, FINISHED);
      let seated = original;
      if (input.copy) {
        seated = copyCharacter(original, g.ix, { id: context.newId(), now });
        context.db.insertCharacter(seated);
      }
      const returning = member.previous?.characterId === seated.id;
      if (!input.copy && seated.campaignId !== id && !returning) {
        restAtHome(seated, g.ix);
      }
      const sameCharacter = member.characterId === seated.id;
      const previousId =
        member.characterId && member.characterId !== seated.id ? member.characterId : null;
      if (previousId) {
        const freed = freeSeat(context, g, member);
        const previous = freed.character;
        guide = freed.guide;
        if (g.c.status === 'playing') {
          const ended =
            previous && (previous.status === 'dead' || previous.status === 'retired');
          seatEvent = ended
            ? `${seated.name} se une a la historia`
            : `${previous?.name ?? previousId} sale de la historia; llega ${seated.name}`;
        }
      } else if (!sameCharacter && g.c.status === 'playing') {
        seatEvent = `${seated.name} se une a la historia`;
      }

      const others = [...g.pcs.values()].filter((entry) => entry.id !== seated.id);
      let highest = others.reduce((max, entry) => Math.max(max, entry.level), 0);
      if (g.c.status === 'playing' && member.previous) {
        highest = Math.max(highest, member.previous.level);
      }
      seated.items = itemsNamed(seated.items, g.ix);
      seated.campaignId = id;
      seated.updatedAt = now;
      if (highest > seated.level) {
        // Nunca menos de los que ya traía ganados.
        seated.levelsPending = Math.max(seated.levelsPending ?? 0, highest - seated.level);
      }
      g.pcs.set(seated.id, seated);
      member.characterId = seated.id;
      member.lastSeenAt = now;
      if (seatEvent) event(g, 'journal', [seatEvent]);
    });

    const view = context.table.view(id);
    if (guide) {
      const upTo = context.db.lastSeq(id);
      answerTurn(context, id, guide, upTo);
    }
    return c.json(view);
  });

  router.delete('/campaigns/:id/seat', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const campaign = context.table.requireMember(id, user.id);
    if (campaign.status === 'finished') throw new HttpError(409, FINISHED);
    const before = context.table.loadTable(id);
    if (!before) throw new HttpError(404, 'La partida no existe.');
    if (
      before.c.status === 'preparing' ||
      context.turns.isBusy(id) ||
      before.c.turn.status === 'thinking' ||
      before.c.turn.status === 'writing'
    ) {
      throw new HttpError(409, BUSY);
    }
    const member = before.c.members.find((entry) => entry.userId === user.id);
    const hasCharacter =
      Boolean(member?.characterId) ||
      [...before.pcs.values()].some((pc) => pc.userId === user.id);
    if (!hasCharacter) {
      throw new HttpError(409, 'No tienes personaje en esta partida.');
    }

    let guide: string | null = null;
    context.table.updateTable(id, (g) => {
      const fresh = g.c.members.find((entry) => entry.userId === user.id);
      if (!fresh) throw new HttpError(404, 'La partida no existe.');
      const freed = freeSeat(context, g, fresh);
      if (
        g.c.status === 'playing' &&
        freed.character &&
        (freed.character.status === 'alive' || freed.character.status === 'down')
      ) {
        event(g, 'journal', [`${freed.character.name} sale de la historia`]);
      }
      if (freed.guide) {
        if (g.pcs.size === 0) quietTable(context, g);
        else guide = freed.guide;
      }
    });

    const view = context.table.view(id);
    if (guide) {
      const upTo = context.db.lastSeq(id);
      answerTurn(context, id, guide, upTo);
    }
    return c.json(view);
  });

  router.post('/campaigns/:id/finish', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const campaign = context.table.requireOwner(id, user.id);
    if (campaign.status === 'finished') throw new HttpError(409, FINISHED);
    if (campaign.status === 'lobby' || campaign.status === 'preparing') {
      throw new HttpError(409, 'La partida todavía no empieza; puedes borrarla.');
    }
    const before = context.table.loadTable(id);
    if (!before) throw new HttpError(404, 'La partida no existe.');
    if (
      context.turns.isBusy(id) ||
      before.c.turn.status === 'thinking' ||
      before.c.turn.status === 'writing'
    ) {
      throw new HttpError(409, BUSY);
    }
    context.table.updateTable(id, (g) => {
      if (g.c.status === 'finished') throw new HttpError(409, FINISHED);
      event(g, 'journal', ['Aquí termina la historia']);
      g.c.turn.status = 'idle';
      g.c.turn.pending = null;
      g.c.turn.queue = [];
      g.c.turn.suggestions = [];
      g.c.turn.error = null;
      g.c.turn.freeMoves = 0;
      g.c.turn.activated = [];
      g.c.turn.spotlight = 'players';
      g.c.scene.board = null;
      if (g.c.scene.kind === 'combat') g.c.scene.kind = 'exploration';
      for (const pc of g.pcs.values()) pc.campaignId = null;
      g.c.party = structuredClone([...g.pcs.values()]);
      g.c.status = 'finished';
      context.db.deleteTurn(g.c.id);
    });
    const view = context.table.view(id);
    return c.json(view);
  });

  router.get('/campaigns/:id/messages', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    context.table.requireMember(id, user.id);
    const beforeRaw = c.req.query('before');
    let before: number | null = null;
    if (beforeRaw !== undefined && beforeRaw !== '') {
      const parsed = Number.parseInt(beforeRaw, 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new HttpError(400, 'El parámetro before no es válido.');
      }
      before = parsed;
    }
    return c.json(context.table.pageMessages(id, before, 40));
  });

  router.get('/campaigns/:id/events', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    context.table.requireMember(id, user.id);
    const initialView = context.table.view(id);
    if (!initialView) throw new HttpError(404, 'La partida no existe.');
    marcarVistos(context.puente, user.id, id);
    const initialPage = context.table.pageMessages(id, null, 40);

    c.header('X-Accel-Buffering', 'no');
    const respuesta = streamSSE(c, async (stream) => {
      let chain: Promise<void> = Promise.resolve();
      let unsubscribe: (() => void) | null = null;
      let finish: (() => void) | null = null;
      const wait = new Promise<void>((resolve) => {
        finish = resolve;
      });

      const write = (event: LiveEvent, idValue?: string): void => {
        chain = chain
          .then(async () => {
            if (stream.aborted || stream.closed) return;
            await stream.writeSSE({
              data: JSON.stringify(event),
              ...(idValue !== undefined ? { id: idValue } : {}),
            });
          })
          .catch(() => undefined);
      };

      const lastSeq = initialPage.messages[initialPage.messages.length - 1]?.seq;
      write(
        {
          type: 'hello',
          view: initialView,
          messages: initialPage.messages,
          hasMore: initialPage.hasMore,
        },
        String(lastSeq ?? 0),
      );

      const cleanup = (): void => {
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        finish?.();
      };

      unsubscribe = context.live.subscribe(
        id,
        user.id,
        (event) => {
          if (event.type === 'message') write(event, String(event.message.seq));
          else write(event);
        },
        () => {
          cleanup();
          void stream.close();
        },
      );
      stream.onAbort(cleanup);

      await wait;
      await chain;
    });
    respuesta.headers.set('Cache-Control', 'no-store, no-transform');
    return respuesta;
  });

  return router;
}
