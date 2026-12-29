import { Hono } from 'hono';
import type { AppEnv } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { crearLibro, type Libro } from '../libro.ts';
import type { Idioma } from '../../idiomas/idioma.ts';
import { idiomaDe } from '../../idiomas/servidor.ts';

const QUERY_MAX = 120;
const CABECERAS = {
  Vary: 'Cookie, X-Odm-Locale, Accept-Language',
  'Cache-Control': 'private, no-cache',
};

export function createLibroRoutes(context: AppContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const libros = new Map<Idioma, Libro>();

  function libroPara(request: Request): Libro {
    const idioma = idiomaDe(request);
    let libro = libros.get(idioma);
    if (!libro) {
      libro = crearLibro(context.contentFor(idioma), {
        idioma,
        nombresEs: context.content.pack,
      });
      libros.set(idioma, libro);
    }
    return libro;
  }

  router.get('/rulebook', (c) => c.json(libroPara(c.req.raw).contenido, 200, CABECERAS));

  router.get('/rulebook/pages/:id', (c) => {
    const page = libroPara(c.req.raw).pagina(c.req.param('id'));
    if (!page) return c.json({ error: 'No existe esa página en el libro.' }, 404, CABECERAS);
    return c.json(page, 200, CABECERAS);
  });

  router.get('/rulebook/search', async (c) => {
    const q = (c.req.query('q') ?? '').slice(0, QUERY_MAX);
    return c.json(await libroPara(c.req.raw).buscar(q), 200, CABECERAS);
  });

  return router;
}
