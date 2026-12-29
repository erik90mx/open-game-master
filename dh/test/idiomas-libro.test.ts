import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterAll, describe, expect, test } from 'vitest';
import type { Traductor } from '../src/idiomas/servidor.ts';
import type { Idioma } from '../src/idiomas/idioma.ts';
import { rellena } from '../src/idiomas/texto.ts';
import { loadContent } from '../src/server/content.ts';
import type { AppContext } from '../src/server/context.ts';
import { crearLibro } from '../src/server/libro.ts';
import { createLibroRoutes } from '../src/server/routes/libro.ts';
import type { ContentPack } from '../src/shared/types.ts';

const content = loadContent();
const enContent = loadContent({ es: null });
const temporales: string[] = [];

afterAll(() => {
  for (const dir of temporales) rmSync(dir, { recursive: true, force: true });
});

function temporal(): string {
  const dir = mkdtempSync(join(tmpdir(), 'libro-idiomas-'));
  temporales.push(dir);
  return dir;
}

function slug(texto: string): string {
  return (
    texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'seccion'
  );
}

function traductorFalso(idioma: Traductor['idioma'] = 'en'): Traductor {
  const fn = ((
    clave: string | TemplateStringsArray,
    ...resto: unknown[]
  ): string => {
    if (typeof clave === 'string') {
      const valores = (resto[0] as readonly unknown[] | undefined) ?? [];
      return `⟦${rellena(clave, valores)}⟧`;
    }
    const frase = clave.reduce((todo, parte, i) => `${todo}{${i - 1}}${parte}`);
    return `⟦${rellena(frase, resto)}⟧`;
  }) as Traductor;
  Object.defineProperty(fn, 'idioma', { value: idioma });
  Object.defineProperty(fn, 'linea', { value: (texto: string) => `⟦${texto}⟧` });
  return fn;
}

function renombrar(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(renombrar);
  if (valor && typeof valor === 'object') {
    const salida: Record<string, unknown> = {};
    for (const [clave, entrada] of Object.entries(valor as Record<string, unknown>)) {
      salida[clave] =
        clave === 'name' && typeof entrada === 'string' ? `EN ${entrada}` : renombrar(entrada);
    }
    return salida;
  }
  return valor;
}

function sinEnvuelto(texto: string): string {
  let nivel = 0;
  let fuera = '';
  for (const letra of texto) {
    if (letra === '⟦') {
      nivel += 1;
      continue;
    }
    if (letra === '⟧') {
      if (nivel > 0) nivel -= 1;
      continue;
    }
    if (nivel === 0) fuera += letra;
  }
  return fuera;
}

function anclas(md: string): string[] {
  return [...md.matchAll(/\{#([a-z0-9-]+)\}/g)].map((match) => match[1]!);
}

describe('libro en siete idiomas', () => {
  test('en español el libro completo es idéntico byte a byte al de antes', () => {
    const libro = crearLibro(content);
    const paginas = libro.contenido.chapters.flatMap((chapter) =>
      chapter.entries.map((entry) => libro.pagina(entry.id)),
    );
    const huella = createHash('sha256')
      .update(JSON.stringify({ contenido: libro.contenido, paginas }))
      .digest('hex');
    expect(huella).toBe('b06ceb5666b4644e1b906523812f08231c16483c5d26d2940ff1060a708689ef');
  });

  test('con un traductor falso todo texto de libro.ts va envuelto y los ids no cambian', () => {
    const t = traductorFalso('en');
    const packEn = renombrar(enContent.pack) as ContentPack;
    const es = crearLibro(content, { nombresEs: content.pack });
    const falso = crearLibro(
      { pack: packEn, art: content.art },
      { idioma: 'en', t, nombresEs: content.pack },
    );
    const idsEs = es.contenido.chapters.flatMap((chapter) =>
      chapter.entries.map((entry) => entry.id),
    );
    const idsFalsos = falso.contenido.chapters.flatMap((chapter) =>
      chapter.entries.map((entry) => entry.id),
    );
    expect([...idsFalsos].sort()).toEqual([...idsEs].sort());
    for (const id of idsEs) {
      expect(anclas(falso.pagina(id)!.page.md).sort(), id).toEqual(anclas(es.pagina(id)!.page.md).sort());
    }

    const etiquetas = [
      'Dificultad',
      'Umbrales',
      'Estrés',
      'Ataque',
      'Experiencias',
      'Resistencias',
      'Motivos y tácticas',
      'resistente a daño',
      'inmune a daño',
      'Dominios',
      'Evasión',
      'Rasgo de Esperanza',
      'Rasgos de clase',
      'Objetos iniciales',
      'Uno de:',
      'Ninguno',
      'Ninguna',
      'Subclases',
      'Rasgo de conjuro',
      'Fundamento',
      'Especialización',
      'Maestría',
      'Preguntas de trasfondo',
      'Conexiones',
      'Rasgos',
      'Preguntas',
      'Costo de recuperar',
      'Ejemplos',
      'Cambios',
      'Ventajas',
      'Rasgo y alcance',
      'Rasgo especial',
      'Armadura',
      'Ascendencias',
      'Comunidades',
      'Transformaciones',
      'Armas',
      'Armaduras',
      'Objetos',
      'Consumibles',
      'Formas de bestia',
      'principales de rango',
      'secundarias de rango',
      'Impulsos',
      'Variable',
      'Adversarios',
      'el mejor rasgo',
      'mejora a',
      'baja a',
      'Cae con cualquier daño',
      'Libro de reglas de Mesa DH',
      'Licencia de Juego',
      'Traducción y conversión',
    ];
    const problemas: string[] = [];
    for (const id of idsFalsos) {
      const pagina = falso.pagina(id)!.page;
      if (pagina.title.includes('⟦') && !pagina.title.startsWith('⟦')) {
        problemas.push(`${id}: título con texto envuelto mezclado`);
      }
      if (pagina.kind !== 'rules') {
        const visible = sinEnvuelto(
          [pagina.title, pagina.meta ?? '', pagina.group ?? '', pagina.family ?? '', pagina.md].join('\n'),
        );
        for (const etiqueta of etiquetas) {
          if (visible.includes(etiqueta)) problemas.push(`${id}: ${etiqueta}`);
        }
      }
      expect(pagina.id).toBe(id);
    }
    expect(problemas).toEqual([]);
    expect(falso.contenido.source.publisher).toBe('Mesa DH');
    expect(sinEnvuelto(falso.contenido.source.title)).toBe('');
    expect(falso.contenido.source.title).toContain('Mesa DH');

    const clase = packEn.classes![0]!;
    const nombreEsClase = content.pack.classes!.find((item) => item.id === clase.id)!.name;
    const paginaClase = falso.pagina(`clase-${slug(nombreEsClase)}`)!.page;
    expect(paginaClase.title).toBe(clase.name);
    expect(paginaClase.title).not.toContain('⟦');
  });

  test('busca en inglés con el idioma del libro y pone primero el título exacto', async () => {
    const libro = crearLibro(
      { pack: enContent.pack, art: enContent.art },
      { idioma: 'en', t: traductorFalso('en'), nombresEs: content.pack },
    );
    const clase = enContent.pack.classes[0]!;
    const idEsperado = `clase-${slug(content.pack.classes.find((item) => item.id === clase.id)!.name)}`;
    const porTitulo = await libro.buscar(clase.name);
    expect(porTitulo.hits[0]?.page).toBe(idEsperado);
    expect(porTitulo.hits[0]?.title).toBe(clase.name);

    const porTexto = await libro.buscar('stealth');
    expect(porTexto.hits.some((hit) => hit.page === idEsperado)).toBe(true);
    expect(porTexto.hits.every((hit) => typeof hit.page === 'string' && typeof hit.title === 'string')).toBe(
      true,
    );
    // La corrección de palabras y las páginas preferidas son solo del español.
    const critico = await libro.buscar('critico');
    expect(critico.hits[0]?.page).not.toBe('estados');
  });

  test('en chino busca la frase tal cual, títulos primero y máximo 40', async () => {
    const dir = temporal();
    mkdirSync(join(dir, 'zh'), { recursive: true });
    writeFileSync(
      join(dir, 'indice.json'),
      JSON.stringify({
        partes: [],
        capitulos: [{ id: 'prueba', numeral: 'I', titulo: 'Prueba', resumen: 'Resumen' }],
        rapidos: [],
      }),
    );
    const paginas = ['# 其他 {#otros}\n\nEsta página menciona 火球术 de pasada.'];
    paginas.push('# 火球术 {#fuego}\n\n## 防御 {#defensa}\n\n火球术 también defiende.');
    for (let i = 0; i < 45; i += 1) {
      paginas.push(`# 页${i} {#pagina-${i}}\n\nAquí también aparece 火球术.`);
    }
    writeFileSync(join(dir, 'zh', 'prueba.md'), paginas.join('\n\n'));
    const libro = crearLibro({ pack: content.pack }, { dir, idioma: 'zh' });

    const resultado = await libro.buscar('火球术');
    expect(resultado.hits.length).toBe(40);
    expect(resultado.hits[0]?.title).toBe('火球术');
    expect(resultado.hits[0]?.page).toBe('fuego');
    expect(resultado.hits[0]?.chapter).toBe('Prueba');
    expect(resultado.hits[1]?.page).toBe('otros');
    expect(resultado.hits.every((hit) => Array.isArray(hit.words))).toBe(true);

    const exacto = await libro.buscar('火球 术');
    expect(exacto.hits).toEqual([]);
  });

  test('la prosa y el índice usan el idioma si existe y si no el de respaldo', () => {
    const dir = temporal();
    mkdirSync(join(dir, 'fr'), { recursive: true });
    writeFileSync(
      join(dir, 'indice.json'),
      JSON.stringify({
        partes: [],
        capitulos: [
          { id: 'uno', numeral: 'I', titulo: 'Uno', resumen: 'Resumen uno' },
          { id: 'dos', numeral: 'II', titulo: 'Dos', resumen: 'Resumen dos' },
        ],
        rapidos: [],
      }),
    );
    writeFileSync(join(dir, 'uno.md'), '# Original {#original}\n\nTexto español.\n');
    writeFileSync(join(dir, 'dos.md'), '# Dos base {#dos-base}\n\nTexto de respaldo.\n');
    writeFileSync(
      join(dir, 'fr', 'indice.json'),
      JSON.stringify({
        partes: [],
        capitulos: [
          { id: 'uno', numeral: 'I', titulo: 'Un', resumen: 'Résumé un' },
          { id: 'dos', numeral: 'II', titulo: 'Deux', resumen: 'Résumé deux' },
        ],
        rapidos: [],
      }),
    );
    writeFileSync(join(dir, 'fr', 'uno.md'), '# Traduit {#uno}\n\nTexte français.\n');

    const frances = crearLibro({ pack: content.pack }, { dir, idioma: 'fr' });
    expect(frances.contenido.chapters.map((chapter) => chapter.title)).toEqual(['Un', 'Deux']);
    expect(frances.pagina('uno')?.page.title).toBe('Traduit');
    expect(frances.pagina('uno')?.page.md).toContain('Texte français.');
    expect(frances.pagina('original')).toBeNull();
    expect(frances.pagina('dos-base')?.page.title).toBe('Dos base');
    expect(frances.pagina('dos-base')?.page.md).toContain('Texto de respaldo.');

    const aleman = crearLibro({ pack: content.pack }, { dir, idioma: 'de' });
    expect(aleman.contenido.chapters.map((chapter) => chapter.title)).toEqual(['Uno', 'Dos']);
    expect(aleman.pagina('original')?.page.title).toBe('Original');
    expect(aleman.pagina('dos-base')?.page.title).toBe('Dos base');
  });

  test('las rutas crean un libro por idioma y no dejan cachear la página anterior', async () => {
    const llamadas: Idioma[] = [];
    const contexto = {
      content,
      contentFor: (idioma: Idioma) => {
        llamadas.push(idioma);
        return idioma === 'en' ? { ...content, pack: enContent.pack } : content;
      },
    } as unknown as AppContext;
    const app = new Hono();
    app.route('/', createLibroRoutes(contexto));
    const cabeceras = { 'x-odm-locale': 'en' };

    const indice = await app.request('/rulebook', { headers: cabeceras });
    expect(indice.status).toBe(200);
    expect(indice.headers.get('Vary')).toBe('Cookie, X-Odm-Locale, Accept-Language');
    expect(indice.headers.get('Cache-Control')).toBe('private, no-cache');
    const cuerpo = (await indice.json()) as {
      chapters: Array<{ entries: Array<{ id: string; title: string }> }>;
    };
    const entradas = cuerpo.chapters.flatMap((chapter) => chapter.entries);
    const clase = enContent.pack.classes[0]!;
    const idClase = `clase-${slug(content.pack.classes.find((item) => item.id === clase.id)!.name)}`;
    expect(entradas.find((entry) => entry.id === idClase)?.title).toBe(clase.name);

    const otraVez = await app.request('/rulebook', { headers: cabeceras });
    expect(otraVez.status).toBe(200);
    expect(llamadas.filter((idioma) => idioma === 'en')).toHaveLength(1);

    const pagina = await app.request(`/rulebook/pages/${idClase}`, { headers: cabeceras });
    expect(pagina.headers.get('Vary')).toBe('Cookie, X-Odm-Locale, Accept-Language');
    expect(pagina.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(((await pagina.json()) as { page: { title: string } }).page.title).toBe(clase.name);

    const busqueda = await app.request('/rulebook/search?q=stealth', { headers: cabeceras });
    expect(busqueda.headers.get('Vary')).toBe('Cookie, X-Odm-Locale, Accept-Language');
    expect(busqueda.headers.get('Cache-Control')).toBe('private, no-cache');

    const español = await app.request('/rulebook', { headers: { 'x-odm-locale': 'es' } });
    const cuerpoEs = (await español.json()) as {
      chapters: Array<{ entries: Array<{ id: string; title: string }> }>;
    };
    const entradaEs = cuerpoEs.chapters
      .flatMap((chapter) => chapter.entries)
      .find((entry) => entry.id === idClase);
    expect(entradaEs?.title).toBe(content.pack.classes.find((item) => item.id === clase.id)!.name);
    expect(llamadas).toContain('es');
  });
});
