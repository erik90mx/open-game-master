import { Hono } from 'hono';
import { z } from 'zod';
import type { Context } from 'hono';
import { sesionDe } from '../auth.ts';
import type { AppEnv } from '../auth.ts';
import { enviarAvisos } from '../avisos.ts';
import type { AppContext } from '../context.ts';
import { HttpError, readJson } from '../http.ts';
import { traductorDe } from '../../idiomas/servidor.ts';

const invitaSchema = z.object({
  friendUserId: z.string().trim().min(1).max(120),
  campaignId: z.string().trim().min(1).max(120),
});

const SIN_AVISO = 'No se pudo mandar la invitación. Comparte el código de la partida.';

/** Las amistades viven en el otro juego: se le pregunta con la sesión de quien invita. */
async function esAmigo(context: AppContext, c: Context, friendUserId: string): Promise<boolean> {
  const base = context.config.gameUrl.replace(/\/+$/, '');
  try {
    const response = await context.fetch(`${base}/api/friends`, { headers: sesionDe(c) ?? {} });
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as { friends: { userId: string }[] };
    return body.friends.some((friend) => friend.userId === friendUserId);
  } catch {
    throw new HttpError(503, SIN_AVISO);
  }
}

export function createAmigosRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/amigos/partidas', (c) => {
    const user = c.get('user')!;
    const campaigns = context.db
      .listCampaignsForUser(user.id)
      .map(({ id, title }) => ({ id, title }));
    return c.json({ campaigns });
  });

  router.post('/amigos/invita', async (c) => {
    const user = c.get('user')!;
    const { friendUserId, campaignId } = await readJson(c, invitaSchema);
    const campaign = context.table.requireMember(campaignId, user.id);
    if (campaign.members.some((member) => member.userId === friendUserId)) {
      throw new HttpError(409, 'Ya está en esa partida.');
    }
    if (campaign.members.length >= 6) throw new HttpError(409, 'La mesa está llena (6 personas).');
    if (!context.puente.vivo) throw new HttpError(503, SIN_AVISO);
    if (!(await esAmigo(context, c, friendUserId))) {
      throw new HttpError(403, 'Solo puedes invitar a personas de tu lista de amigos.');
    }
    enviarAvisos(context.puente, [
      {
        userId: friendUserId,
        kind: 'friend_invite',
        body: traductorDe(campaign.language ?? 'es').linea(
          `${user.name} te invita a la partida «${campaign.title}».`,
        ),
        href: `/dh/unirme/${campaign.code}`,
        campaignId: campaign.id,
      },
    ]);
    return c.json({ ok: true });
  });

  return router;
}
