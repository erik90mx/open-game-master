import type { Context } from 'hono';
import { Hono } from 'hono';
import type { Campaign } from '../../shared/types.ts';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { conPeticion } from '../../puertos/peticion.ts';
import { ensureRegion } from '../../engine/region.ts';
import { isErrorResponse, requireMember } from '@/lib/campaign-api';
import * as notesRoute from '@/app/api/campaigns/[campaignId]/notes/route';
import * as noteRoute from '@/app/api/campaigns/[campaignId]/notes/[noteId]/route';
import * as sideChatRoute from '@/app/api/campaigns/[campaignId]/side-chat/route';
import * as sideMembersRoute from '@/app/api/campaigns/[campaignId]/side-chat/[threadId]/members/route';
import * as sideMessagesRoute from '@/app/api/campaigns/[campaignId]/side-chat/[threadId]/messages/route';
import * as sideReadRoute from '@/app/api/campaigns/[campaignId]/side-chat/[threadId]/read/route';
import * as historia from '../historia.ts';
import { idiomaDe, traductorDe } from '../../idiomas/servidor.ts';

export function createMotorRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.use('*', async (c, next) => {
    await conPeticion(
      {
        user: c.get('user') ?? null,
        campaignId: null,
        db: context.db,
        live: context.live,
        request: c.req.raw,
      },
      () => next(),
    );
  });

  async function campaignOf(c: Context<AppEnv>) {
    const campaignId = c.req.param('campaignId') ?? '';
    const member = await requireMember(campaignId);
    if (isErrorResponse(member)) return { failure: member as Response } as const;
    // Una partida de antes del mapa aún no tiene región. Sale igual cada vez, así que leer no guarda nada.
    ensureRegion(member.campaign);
    return { member } as const;
  }

  function characterNames(campaign: Campaign): Map<string, string> {
    return new Map(
      context.db.listParty(campaign).map((character) => [character.id, character.name]),
    );
  }

  function viewerCharacterIds(campaign: Campaign, userId: string): string[] {
    const party = context.db.listParty(campaign);
    const ids = new Set<string>();
    for (const character of party) {
      if (character.userId === userId) ids.add(character.id);
    }
    for (const member of campaign.members) {
      if (member.userId !== userId || !member.characterId) continue;
      const character =
        party.find((entry) => entry.id === member.characterId) ??
        context.db.getCharacter(member.characterId);
      if (character?.userId === userId) ids.add(character.id);
    }
    return [...ids];
  }

  router.get('/campaigns/:campaignId/overworld', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.overworld(result.member.campaign));
  });

  router.get('/campaigns/:campaignId/places', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.places(result.member.campaign));
  });

  router.get('/campaigns/:campaignId/chapters', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const t = traductorDe(idiomaDe(c.req.raw));
    return c.json(historia.chapters(result.member.campaign, t));
  });

  router.get('/campaigns/:campaignId/codex', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const campaign = result.member.campaign;
    return c.json(
      historia.codex(
        campaign,
        viewerCharacterIds(campaign, result.member.user.id),
      ),
    );
  });

  router.get('/campaigns/:campaignId/codex/:kind/:entryId', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const campaign = result.member.campaign;
    const entry = historia.codexEntry(
      campaign,
      c.req.param('kind'),
      c.req.param('entryId'),
      viewerCharacterIds(campaign, result.member.user.id),
      characterNames(campaign),
    );
    if (!entry) return c.json({ error: 'No existe esa entrada.' }, 404);
    return c.json({ entry });
  });

  router.get('/campaigns/:campaignId/quests', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.quests(result.member.campaign));
  });

  router.get('/campaigns/:campaignId/dm/clocks', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.clocks(result.member.campaign));
  });

  router.get('/campaigns/:campaignId/timeline', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const campaign = result.member.campaign;
    const t = traductorDe(idiomaDe(c.req.raw));
    return c.json(
      historia.timeline(campaign, context.db.listAllMessages(campaign.id), t),
    );
  });

  router.get('/campaigns/:campaignId/facts', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const campaign = result.member.campaign;
    const t = traductorDe(idiomaDe(c.req.raw));
    return c.json({
      facts: historia.facts(campaign, t),
      lead: result.member.user.id === campaign.ownerId,
    });
  });

  router.get('/campaigns/:campaignId/relationships', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    const campaign = result.member.campaign;
    const t = traductorDe(idiomaDe(c.req.raw));
    return c.json(historia.relationships(campaign, characterNames(campaign), t));
  });

  router.get('/campaigns/:campaignId/pact', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.pact());
  });

  router.get('/campaigns/:campaignId/news', async (c) => {
    const result = await campaignOf(c);
    if ('failure' in result) return result.failure;
    return c.json(historia.news());
  });

  router.get('/campaigns/:campaignId/notes', (c) =>
    notesRoute.GET(c.req.raw, {
      params: Promise.resolve({ campaignId: c.req.param('campaignId') }),
    }),
  );

  router.post('/campaigns/:campaignId/notes', (c) =>
    notesRoute.POST(c.req.raw, {
      params: Promise.resolve({ campaignId: c.req.param('campaignId') }),
    }),
  );

  router.patch('/campaigns/:campaignId/notes/:noteId', (c) =>
    noteRoute.PATCH(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        noteId: c.req.param('noteId'),
      }),
    }),
  );

  router.delete('/campaigns/:campaignId/notes/:noteId', (c) =>
    noteRoute.DELETE(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        noteId: c.req.param('noteId'),
      }),
    }),
  );

  router.get('/campaigns/:campaignId/side-chat', (c) =>
    sideChatRoute.GET(c.req.raw, {
      params: Promise.resolve({ campaignId: c.req.param('campaignId') }),
    }),
  );

  router.post('/campaigns/:campaignId/side-chat', (c) =>
    sideChatRoute.POST(c.req.raw, {
      params: Promise.resolve({ campaignId: c.req.param('campaignId') }),
    }),
  );

  router.post('/campaigns/:campaignId/side-chat/:threadId/members', (c) =>
    sideMembersRoute.POST(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        threadId: c.req.param('threadId'),
      }),
    }),
  );

  router.delete('/campaigns/:campaignId/side-chat/:threadId/members', (c) =>
    sideMembersRoute.DELETE(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        threadId: c.req.param('threadId'),
      }),
    }),
  );

  router.get('/campaigns/:campaignId/side-chat/:threadId/messages', (c) =>
    sideMessagesRoute.GET(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        threadId: c.req.param('threadId'),
      }),
    }),
  );

  router.post('/campaigns/:campaignId/side-chat/:threadId/messages', (c) =>
    sideMessagesRoute.POST(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        threadId: c.req.param('threadId'),
      }),
    }),
  );

  router.post('/campaigns/:campaignId/side-chat/:threadId/read', (c) =>
    sideReadRoute.POST(c.req.raw, {
      params: Promise.resolve({
        campaignId: c.req.param('campaignId'),
        threadId: c.req.param('threadId'),
      }),
    }),
  );

  router.all('*', (c) => c.json({ error: 'No encontrado.' }, 404));

  return router;
}
