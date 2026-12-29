import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseBook, parseInline } from '@/lib/rulebook/markdown';
import { loadContent } from '../src/server/content.ts';
import { crearLibro } from '../src/server/libro.ts';
import { authHeaders, makeTestApp } from './servidor-fixture.ts';

const content = loadContent();
const ordenOriginal = {
  clases: content.pack.classes.map((clase) => clase.id),
  ascendencias: content.pack.ancestries.map((ascendencia) => ascendencia.id),
  comunidades: content.pack.communities.map((comunidad) => comunidad.id),
  transformaciones: content.pack.transformations.map((transformacion) => transformacion.id),
  adversarios: content.pack.adversaries.map((adversario) => adversario.id),
  entornos: content.pack.environments.map((entorno) => entorno.id),
};
const libro = crearLibro(content);
const contenido = libro.contenido;
const paginas = contenido.chapters.flatMap((chapter) =>
  chapter.entries.map((entry) => libro.pagina(entry.id)!.page),
);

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

function ordenados<T extends { name: string; tier?: number }>(lista: readonly T[]): string[] {
  return [...lista]
    .sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || a.name.localeCompare(b.name, 'es'))
    .map((entrada) => entrada.name);
}

function textoInline(nodos: ReturnType<typeof parseInline>): string {
  return nodos
    .map((nodo) => (typeof nodo === 'string' ? nodo : textoInline(nodo.children)))
    .join('');
}

describe('libro de reglas', () => {
  test('ids únicos y válidos y capítulos en el orden del índice', () => {
    const indice = JSON.parse(readFileSync(new URL('../content/libro/indice.json', import.meta.url), 'utf8')) as {
      capitulos: Array<{ id: string }>;
    };
    expect(contenido.chapters.map((chapter) => chapter.id)).toEqual(
      indice.capitulos.map((chapter) => chapter.id),
    );
    const ids = contenido.chapters.flatMap((chapter) => chapter.entries.map((entry) => entry.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(contenido.pageCount);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,96}$/);
    expect(contenido.chapters.find((chapter) => chapter.id === 'clases')?.entries.some((e) => e.id === 'clase-bardo')).toBe(true);
    expect(contenido.chapters.find((chapter) => chapter.id === 'herencia')?.entries.some((e) => e.id === 'ascendencia-elfo')).toBe(true);
  });

  test('clases, herencias, adversarios y entornos van por rango y nombre sin alterar el paquete', () => {
    const capitulo = (id: string) => contenido.chapters.find((chapter) => chapter.id === id)!;
    const titulos = (id: string, prefijos: string[]) =>
      capitulo(id)
        .entries.filter((entry) => prefijos.some((prefijo) => entry.id.startsWith(prefijo)))
        .map((entry) => entry.title);

    expect(titulos('clases', ['clase-'])).toEqual(ordenados(content.pack.classes));
    expect(titulos('herencia', ['ascendencia-'])).toEqual(ordenados(content.pack.ancestries));
    expect(titulos('herencia', ['comunidad-'])).toEqual(ordenados(content.pack.communities));
    expect(titulos('herencia', ['transformacion-'])).toEqual(ordenados(content.pack.transformations));
    expect(titulos('adversarios', ['adversario-'])).toEqual(ordenados(content.pack.adversaries));
    expect(titulos('entornos', ['entorno-'])).toEqual(ordenados(content.pack.environments));

    expect(content.pack.classes.map((clase) => clase.id)).toEqual(ordenOriginal.clases);
    expect(content.pack.ancestries.map((ascendencia) => ascendencia.id)).toEqual(ordenOriginal.ascendencias);
    expect(content.pack.communities.map((comunidad) => comunidad.id)).toEqual(ordenOriginal.comunidades);
    expect(content.pack.transformations.map((transformacion) => transformacion.id)).toEqual(
      ordenOriginal.transformaciones,
    );
    expect(content.pack.adversaries.map((adversario) => adversario.id)).toEqual(ordenOriginal.adversarios);
    expect(content.pack.environments.map((entorno) => entorno.id)).toEqual(ordenOriginal.entornos);
  });

  test('ningún enlace page: está roto', () => {
    const ids = new Set(paginas.map((pagina) => pagina.id));
    const rotos: Array<[string, string]> = [];
    for (const pagina of paginas) {
      for (const match of pagina.md.matchAll(/\[[^\]]+\]\(page:([^)\s]+)\)/g)) {
        if (!ids.has(match[1]!)) rotos.push([pagina.id, match[1]!]);
      }
    }
    expect(rotos).toEqual([]);
  });

  test('toda ficha del contenido tiene su página', () => {
    const ids = new Set(paginas.map((pagina) => pagina.id));
    for (const clase of content.pack.classes) expect(ids.has(`clase-${slug(clase.name)}`)).toBe(true);
    for (const ascendencia of content.pack.ancestries) {
      expect(ids.has(`ascendencia-${slug(ascendencia.name)}`)).toBe(true);
    }
    for (const comunidad of content.pack.communities) {
      expect(ids.has(`comunidad-${slug(comunidad.name)}`)).toBe(true);
    }
    for (const transformacion of content.pack.transformations) {
      expect(ids.has(`transformacion-${slug(transformacion.name)}`)).toBe(true);
    }
    for (const carta of content.pack.cards) expect(ids.has(`carta-${slug(carta.name)}`)).toBe(true);
    for (const adversario of content.pack.adversaries) {
      expect(ids.has(`adversario-${slug(adversario.name)}`)).toBe(true);
    }
    for (const entorno of content.pack.environments) {
      expect(ids.has(`entorno-${slug(entorno.name)}`)).toBe(true);
    }
    for (const id of [
      'armas-principales-1',
      'armas-principales-2',
      'armas-principales-3',
      'armas-principales-4',
      'armas-secundarias-1',
      'armas-secundarias-2',
      'armas-secundarias-3',
      'armas-secundarias-4',
      'armaduras',
      'objetos',
      'consumibles',
      'bestias-1',
      'bestias-2',
      'bestias-3',
      'bestias-4',
    ]) {
      expect(ids.has(id)).toBe(true);
    }
    const texto = paginas.map((pagina) => `${pagina.title}\n${pagina.md}`).join('\n');
    for (const arma of content.pack.weapons) expect(texto).toContain(arma.name);
    for (const armadura of content.pack.armors) expect(texto).toContain(armadura.name);
    for (const item of content.pack.items) expect(texto).toContain(item.name);
    for (const bestia of content.pack.beastforms) expect(texto).toContain(bestia.name);
  });

  test('ninguna página trae restos prohibidos', () => {
    const problemas: string[] = [];
    for (const pagina of paginas) {
      const texto = JSON.stringify(pagina);
      for (const token of ['null', 'undefined', '[object', '@prof', '@Lookup']) {
        if (texto.includes(token)) problemas.push(`${pagina.id}: ${token}`);
      }
      if (pagina.id !== 'creditos' && texto.includes('Daggerheart')) {
        problemas.push(`${pagina.id}: Daggerheart`);
      }
    }
    expect(problemas).toEqual([]);
  });

  test('adversarios sin bono, resistencias ni experiencias no escriben relleno', () => {
    const abominacion = libro.pagina('adversario-abominacion-de-los-reinos-exteriores')!.page.md;
    expect(abominacion).toContain('**Ataque** Pseudópodo masivo, muy cerca,');
    expect(abominacion).not.toMatch(/\+?null/);

    const oso = libro.pagina('adversario-oso')!.page.md;
    expect(oso).not.toContain('**Resistencias**');

    const sinExperiencias = content.pack.adversaries.find(
      (adversario) => adversario.experiences.length === 0,
    )!;
    const paginaSinExperiencias = libro.pagina(`adversario-${slug(sinExperiencias.name)}`)!.page.md;
    expect(paginaSinExperiencias).not.toContain('**Experiencias**');

    const pack = structuredClone(content.pack);
    const conFisica = pack.adversaries.find((adversario) => adversario.name === sinExperiencias.name)!;
    conFisica.resist = { physical: 'resist', magical: 'none' };
    const otro = pack.adversaries.find((adversario) => adversario.id !== sinExperiencias.id)!;
    otro.resist = { physical: 'none', magical: 'immune' };
    const copia = crearLibro({ pack, art: content.art });
    const mdFisica = copia.pagina(`adversario-${slug(conFisica.name)}`)!.page.md;
    const lineaFisica = mdFisica.split('\n').find((linea) => linea.startsWith('**Resistencias**')) ?? '';
    expect(lineaFisica).toBe('**Resistencias** resistente a daño físico');
    const mdMagica = copia.pagina(`adversario-${slug(otro.name)}`)!.page.md;
    const lineaMagica = mdMagica.split('\n').find((linea) => linea.startsWith('**Resistencias**')) ?? '';
    expect(lineaMagica).toBe('**Resistencias** inmune a daño mágico');
  });

  test('armaduras y armas separan rangos y omiten la columna de rasgo vacía', () => {
    const armaduras = libro.pagina('armaduras')!.page.md;
    for (const tier of [1, 2, 3, 4]) {
      expect(armaduras).toContain(`## Rango ${tier} {#rango-${tier}}`);
    }
    expect(armaduras).toContain('| Armadura | Valor base | Umbrales | Rasgo especial |');
    expect(armaduras).toContain('| Armadura brigantina | 3 | 6 / 12 |');

    const armas = libro.pagina('armas-principales-1')!.page.md;
    expect(armas).toContain('| Arma | Rasgo y alcance | Daño | Manos | Rasgo especial |');
    expect(armas).toMatch(/\| 2 \|/);
    expect(armas).toMatch(/\| 1 \|/);

    const pack = structuredClone(content.pack);
    for (const armadura of pack.armors.filter((item) => item.tier === 1)) armadura.features = [];
    for (const arma of pack.weapons.filter((item) => item.tier === 1 && !item.secondary)) {
      arma.features = [];
    }
    const copia = crearLibro({ pack, art: content.art });
    const mdArmaduras = copia.pagina('armaduras')!.page.md;
    const tablasArmadura = parseBook(mdArmaduras).filter((bloque) => bloque.kind === 'table');
    expect(tablasArmadura[0]).toMatchObject({
      head: ['Armadura', 'Valor base', 'Umbrales'],
    });
    expect(tablasArmadura[1]).toMatchObject({
      head: ['Armadura', 'Valor base', 'Umbrales', 'Rasgo especial'],
    });
    const mdArmas = copia.pagina('armas-principales-1')!.page.md;
    const tablaArmas = parseBook(mdArmas).find((bloque) => bloque.kind === 'table');
    expect(tablaArmas).toMatchObject({
      head: ['Arma', 'Rasgo y alcance', 'Daño', 'Manos'],
    });
  });

  test('las tablas no dejan ** sueltos al parsearlas', () => {
    const problemas: string[] = [];
    let tablas = 0;
    for (const pagina of paginas) {
      for (const bloque of parseBook(pagina.md)) {
        if (bloque.kind !== 'table') continue;
        tablas += 1;
        for (const celda of [...bloque.head, ...bloque.rows.flat()]) {
          if (textoInline(parseInline(celda)).includes('**')) {
            problemas.push(`${pagina.id}: ${celda}`);
          }
        }
      }
    }
    expect(tablas).toBeGreaterThan(0);
    expect(problemas).toEqual([]);
  });

  test('prev y next cierran la cadena de páginas', () => {
    const ids = contenido.chapters.flatMap((chapter) => chapter.entries.map((entry) => entry.id));
    for (let i = 0; i < ids.length; i += 1) {
      const respuesta = libro.pagina(ids[i]!);
      expect(respuesta).not.toBeNull();
      const actual = respuesta!;
      expect(actual.page.id).toBe(ids[i]);
      expect(actual.page.folio).toBe(i + 1);
      expect(actual.prev?.id ?? null).toBe(i > 0 ? ids[i - 1] : null);
      expect(actual.next?.id ?? null).toBe(i < ids.length - 1 ? ids[i + 1] : null);
      if (i > 0) expect(actual.prev?.title).toBe(libro.pagina(ids[i - 1]!)!.page.title);
      if (i < ids.length - 1) expect(actual.next?.title).toBe(libro.pagina(ids[i + 1]!)!.page.title);
    }
    let cursor = libro.pagina(ids[0]!);
    let pasos = 1;
    while (cursor?.next) {
      cursor = libro.pagina(cursor.next.id);
      pasos += 1;
    }
    expect(pasos).toBe(ids.length);
    expect(cursor?.page.id).toBe(ids.at(-1));
    expect(libro.pagina(ids.at(-1)!)?.next).toBeNull();
  });

  test('busca sin acentos y encuentra lo esperado primero', async () => {
    const evasion = await libro.buscar('evasion');
    expect(evasion.hits[0]?.page).toBe('salud');
    const vulnerable = await libro.buscar('vulnerable');
    expect(vulnerable.hits[0]?.page).toBe('estados');
    const dragon = await libro.buscar('dragon');
    expect(dragon.hits[0]?.title.toLowerCase()).toContain('dragón');
    const bardo = await libro.buscar('bardo');
    expect(bardo.hits[0]?.page).toBe('clase-bardo');
    const descanso = await libro.buscar('descanso cor');
    expect(descanso.hits[0]?.page).toBe('descansos');
    expect((await libro.buscar('evasión')).hits[0]?.page).toBe('salud');

    const reglas: Array<[string, string]> = [
      ['vulnerable', 'estados'],
      ['apresado', 'estados'],
      ['escondido', 'estados'],
      ['descanso largo', 'descansos'],
      ['umbral', 'salud'],
      ['crítico', 'tiradas'],
    ];
    for (const [consulta, pagina] of reglas) {
      const resultado = await libro.buscar(consulta);
      expect(resultado.hits[0]?.page).toBe(pagina);
      expect(resultado.hits[0]?.kind).toBe('rules');
    }
    expect((await libro.buscar('oso')).hits[0]?.page).toBe('adversario-oso');
    expect((await libro.buscar('torbellino')).hits[0]?.page).toBe('carta-torbellino');
  });

  test('las tres rutas responden con y sin sesión', async () => {
    const { app } = makeTestApp();

    for (const ruta of ['/dh/api/rulebook', '/dh/api/rulebook/pages/clase-bardo', '/dh/api/rulebook/search?q=dragon']) {
      const sinSesion = await app.request(ruta);
      expect(sinSesion.status).toBe(401);
    }

    const cabecera = authHeaders('tok-ana');
    const indice = await app.request('/dh/api/rulebook', { headers: cabecera });
    expect(indice.status).toBe(200);
    expect(indice.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(indice.headers.get('Vary')).toContain('Cookie, X-Odm-Locale, Accept-Language');
    const cuerpoIndice = (await indice.json()) as { pageCount: number; chapters: unknown[] };
    expect(cuerpoIndice.pageCount).toBe(contenido.pageCount);
    expect(cuerpoIndice.chapters.length).toBe(contenido.chapters.length);

    const pagina = await app.request('/dh/api/rulebook/pages/clase-bardo', { headers: cabecera });
    expect(pagina.status).toBe(200);
    expect(pagina.headers.get('Cache-Control')).toBe('private, no-cache');
    expect(pagina.headers.get('Vary')).toContain('Cookie, X-Odm-Locale, Accept-Language');
    const cuerpoPagina = (await pagina.json()) as {
      page: { id: string };
      chapter: { id: string };
      prev: unknown;
      next: unknown;
    };
    expect(cuerpoPagina.page.id).toBe('clase-bardo');
    expect(cuerpoPagina.chapter.id).toBe('clases');
    expect(cuerpoPagina.prev).not.toBeNull();
    expect(cuerpoPagina.next).not.toBeNull();

    const noExiste = await app.request('/dh/api/rulebook/pages/no-existe', { headers: cabecera });
    expect(noExiste.status).toBe(404);
    expect(((await noExiste.json()) as { error?: string }).error).toBeTruthy();

    const busqueda = await app.request('/dh/api/rulebook/search?q=dragon', { headers: cabecera });
    expect(busqueda.status).toBe(200);
    const cuerpoBusqueda = (await busqueda.json()) as { hits: Array<{ title: string }> };
    expect(cuerpoBusqueda.hits.length).toBeGreaterThan(0);
    expect(cuerpoBusqueda.hits[0]?.title.toLowerCase()).toContain('dragón');

    const larga = await app.request(`/dh/api/rulebook/search?q=${'a'.repeat(130)}`, {
      headers: cabecera,
    });
    expect(larga.status).toBe(200);
    expect(Array.isArray(((await larga.json()) as { hits: unknown[] }).hits)).toBe(true);
  });
});
