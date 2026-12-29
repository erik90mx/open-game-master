import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { HttpError } from '../http.ts';
import { RUTA_BASE } from '../../shared/ruta.ts';

const PORTRAIT_PATH = `${RUTA_BASE}/api/portraits/`;
const MAX_BYTES = 1024 * 1024;

function detectMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function createPortraitRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/portraits', (c) => {
    const user = c.get('user')!;
    const portraits = context.db.listPortraits(user.id).map((portrait) => ({
      id: portrait.id,
      url: `${PORTRAIT_PATH}${portrait.id}`,
      at: portrait.at,
    }));
    return c.json({ portraits });
  });

  router.post(
    '/portraits',
    bodyLimit({
      maxSize: MAX_BYTES,
      onError: (c) =>
        c.json({ error: 'La imagen pesa demasiado. El máximo es 1 MB.' }, 413),
    }),
    async (c) => {
      const user = c.get('user')!;
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const mime = detectMime(bytes);
      if (!mime) {
        throw new HttpError(400, 'Ese archivo no es una imagen JPG, PNG o WebP.');
      }
      if (context.db.countPortraits(user.id) >= 40) {
        throw new HttpError(409, 'Ya tienes 40 imágenes. Borra una para subir otra.');
      }
      const id = context.newId();
      const at = context.now();
      context.db.insertPortrait({
        id,
        userId: user.id,
        mime,
        bytes,
        at,
      });
      return c.json({ id, url: `${PORTRAIT_PATH}${id}`, at }, 201);
    },
  );

  router.get('/portraits/:id', (c) => {
    const portrait = context.db.getPortrait(c.req.param('id'));
    if (!portrait) throw new HttpError(404, 'La imagen no existe.');
    const bytes = new Uint8Array(portrait.bytes);
    return c.body(bytes, 200, {
      'Content-Type': portrait.mime,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
  });

  router.delete('/portraits/:id', (c) => {
    const user = c.get('user')!;
    const id = c.req.param('id');
    const portrait = context.db.getPortrait(id);
    if (!portrait || portrait.userId !== user.id) {
      throw new HttpError(404, 'La imagen no existe.');
    }
    const url = `${PORTRAIT_PATH}${id}`;
    const now = context.now();
    const cleared: string[] = [];
    const campaigns = new Set<string>();
    context.db.tx(() => {
      for (const character of context.db.listCharactersByUser(user.id)) {
        if (character.portrait !== url) continue;
        character.portrait = null;
        character.updatedAt = now;
        context.db.saveCharacter(character);
        cleared.push(character.id);
        if (character.campaignId) campaigns.add(character.campaignId);
      }
      context.db.deletePortrait(id);
    });
    for (const campaignId of campaigns) context.table.publishView(campaignId);
    return c.json({ ok: true, cleared });
  });

  return router;
}
