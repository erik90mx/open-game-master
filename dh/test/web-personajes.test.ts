import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import type { CharacterDraft, ContentPack, LevelRecord } from '../src/shared/types.ts';
import { TRAITS } from '../src/shared/types.ts';
import { autoLevel, createCharacter, defaultDraft, validateDraft } from '../src/engine/build.ts';
import { indexContent } from '../src/engine/content.ts';
import { sheetOf } from '../src/engine/sheet.ts';
import {
  aplicarSugerencia,
  armaPrincipalOp,
  armaSecundariaOp,
  borradorConClase,
  borradorCuadra,
  borradorInicial,
  cargarBorrador,
  CLAVE_BORRADOR,
  guardarBorrador,
  intercambiarValorRasgo,
  normalizarSugerencia,
  personajeDeBorrador,
  textoArma,
  textoArmadura,
} from '../src/web/crear/logica.ts';
import {
  extrasCompaneroEsperadas,
  numerosQueCambian,
  proyectarNivel,
  textoGratis,
} from '../src/web/crear/nivel.ts';
import { ResumenPersonaje } from '../src/web/crear/ResumenPersonaje.tsx';
import {
  agruparRasgos,
  firmar,
  galeriaDeRetratos,
  lineaPersonaje,
  textoOro,
} from '../src/web/sheet/partes.ts';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const basePath = join(rootDir, 'content', 'base.json');
const hasBase = existsSync(basePath);
const pack = (hasBase ? JSON.parse(readFileSync(basePath, 'utf8')) : undefined) as ContentPack | undefined;
const ix = pack ? indexContent(pack) : undefined;

function makeIds(): () => string {
  let n = 0;
  return () => `id-${++n}`;
}

function draftCompleto(classId?: string, subclassId?: string): CharacterDraft {
  const idClase = classId ?? ix!.pack.classes[0]!.id;
  const d = defaultDraft(
    idClase,
    ix!,
    subclassId ? (lista) => ((lista as unknown[]).includes(subclassId) ? (subclassId as never) : lista[0]!) : (lista) => lista[0]!,
  );
  d.name = 'Kael';
  d.experiences = ['Valiente', 'Curiosa'];
  return d;
}

function personaje(clase = 'Assassin', subclase?: string, conPending = true) {
  const d = draftCompleto(ix!.pack.classes.find((c) => c.nameEn === clase)!.id, subclase);
  const ch = createCharacter(d, { id: 'pc', userId: 'u', now: 'now', newId: makeIds() }, ix!);
  return conPending ? { ...ch, levelsPending: 1 } : ch;
}

describe.skipIf(!hasBase)('borrador de creación', () => {
  test('inicia con defaultDraft, nada vacío y válido para las 13 clases', () => {
    for (const cls of ix!.pack.classes) {
      const d = borradorInicial(ix!, cls.id);
      expect(d.classId).toBe(cls.id);
      expect(d.name.trim()).not.toBe('');
      expect(d.look.trim()).not.toBe('');
      expect(d.experiences.every((e) => e.trim())).toBe(true);
      expect(d.background.every((b) => b.a === '')).toBe(true);
      expect(d.connections.every((c) => c.a === '')).toBe(true);
      expect(validateDraft(d, ix!)).toEqual([]);
      if (d.companion) {
        expect(d.companion.name.trim()).not.toBe('');
        expect(d.companion.experiences.every((e) => e.trim())).toBe(true);
      }
    }
  });

  test('guarda lo escrito, descarta borradores que ya no cuadran y tolera campos vacíos', () => {
    const memoria = new Map<string, string>();
    const almacen = {
      getItem: (k: string) => memoria.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memoria.set(k, v);
      },
      removeItem: (k: string) => {
        memoria.delete(k);
      },
    };
    const d = borradorInicial(ix!);
    d.name = '';
    guardarBorrador(d, almacen);
    expect(memoria.has(CLAVE_BORRADOR)).toBe(true);
    const cargado = cargarBorrador(ix!, almacen);
    expect(cargado.name).toBe('');
    expect(validateDraft(cargado, ix!).some((e) => e.field === 'name')).toBe(true);

    memoria.set(CLAVE_BORRADOR, JSON.stringify({ classId: 'ya-no-existe' }));
    const reiniciado = cargarBorrador(ix!, almacen);
    expect(reiniciado.classId).toBe(ix!.pack.classes[0]!.id);
    expect(borradorCuadra(reiniciado, ix!)).toBe(true);
    expect(borradorCuadra({ ...reiniciado, subclassId: 'otra' }, ix!)).toBe(false);
  });

  test('cambiar de clase conserva identidad y deja elecciones sensatas', () => {
    const original = borradorInicial(ix!);
    original.name = 'Bria';
    original.look = 'Capa remendada.';
    const otra = ix!.pack.classes.find((c) => c.id !== original.classId)!;
    const cambiado = borradorConClase(original, otra.id, ix!);
    expect(cambiado.name).toBe('Bria');
    expect(cambiado.look).toBe('Capa remendada.');
    expect(cambiado.classId).toBe(otra.id);
    expect(validateDraft(cambiado, ix!)).toEqual([]);
  });

  test('intercambiar rasgos conserva el reparto +2, +1, +1, 0, 0, −1', () => {
    const traits = { ...borradorInicial(ix!).traits };
    const antes = TRAITS.map((t) => traits[t]).sort((a, b) => b - a);
    const agilidad = traits.agility;
    const nuevo = intercambiarValorRasgo(traits, 'agility', -1);
    expect(nuevo.agility).toBe(-1);
    expect(TRAITS.map((t) => nuevo[t]).sort((a, b) => b - a)).toEqual(antes);
    expect(nuevo.agility).toBe(agilidad === -1 ? -1 : nuevo.agility);
  });

  test('equipo: armas mágicas solo con lanzamiento, secundaria solo si queda mano y números explicados', () => {
    const guerrero = personaje('Warrior', undefined, false);
    const subGuerrero = ix!.subclass(guerrero.subclassId)!;
    expect(subGuerrero.cast).toBeNull();
    const principales = armaPrincipalOp(ix!, guerrero.subclassId);
    expect(principales.every((w) => !(w.types ?? []).includes('magical'))).toBe(true);
    const mago = personaje('Wizard', undefined, false);
    expect(ix!.subclass(mago.subclassId)!.cast).not.toBeNull();
    expect(armaPrincipalOp(ix!, mago.subclassId).some((w) => (w.types ?? []).includes('magical'))).toBe(true);

    const dosManos = principales.find((w) => w.hands === 2)!;
    expect(armaSecundariaOp(ix!, guerrero.subclassId, dosManos.id)).toEqual([]);
    const unaMano = principales.find((w) => w.hands === 1)!;
    const secundarias = armaSecundariaOp(ix!, guerrero.subclassId, unaMano.id);
    expect(secundarias.length).toBeGreaterThan(0);
    expect(secundarias.every((w) => w.secondary && w.tier === 1)).toBe(true);

    expect(textoArma(dosManos)).toMatch(/Daño .*físico.*dos manos/);
    const armadura = ix!.pack.armors.find((a) => a.tier === 1)!;
    const explicacion = textoArmadura(armadura, 1);
    expect(explicacion).toContain(`Umbrales ${armadura.major + 1} y ${armadura.severe + 1}`);
    expect(explicacion).toContain('marcas 2 PV');
    expect(explicacion).toContain('marcas 3 PV');
  });

  test('normaliza sugerencias en español o inglés y rellena con ejemplos si falta algo', () => {
    const ingles = normalizarSugerencia({
      name: 'Kael',
      look: 'Ropa gastada.',
      experiences: ['Valiente', 'Curiosa'],
      background: ['Prefiero hablar.'],
      connections: ['Confío en el grupo.'],
    });
    expect(ingles.nombre).toBe('Kael');
    expect(ingles.experiencias).toEqual(['Valiente', 'Curiosa']);
    expect(ingles.fondo).toEqual(['Prefiero hablar.']);
    expect(ingles.conexiones).toEqual(['Confío en el grupo.']);

    const espanol = normalizarSugerencia({
      nombre: 'Bria',
      aspecto: 'Capa remendada.',
      experiencias: ['Leal', 'Ingeniosa'],
      respuestas: ['Una respuesta.'],
    });
    expect(espanol.nombre).toBe('Bria');
    expect(espanol.experiencias).toEqual(['Leal', 'Ingeniosa']);

    const d = borradorInicial(ix!);
    const aplicado = aplicarSugerencia(
      d,
      { nombre: 'Tavi', aspecto: 'Botas llenas de barro.', experiencias: ['Ojo agudo', 'Manos hábiles'], respuestas: [], fondo: ['Fondo uno.'], conexiones: ['Con uno.'] },
      'todo',
    );
    expect(aplicado.name).toBe('Tavi');
    expect(aplicado.look).toBe('Botas llenas de barro.');
    expect(aplicado.experiences).toEqual(['Ojo agudo', 'Manos hábiles']);
    expect(aplicado.background[0]!.a).toBe('Fondo uno.');
    expect(aplicado.connections[0]!.a).toBe('Con uno.');
  });

  test('el personaje de vista previa alimenta sheetOf y el resumen muestra números en vivo', () => {
    const d = borradorInicial(ix!);
    const previo = personajeDeBorrador(d, ix!)!;
    const hoja = sheetOf(previo, ix!);
    expect(hoja.hpMax).toBeGreaterThan(0);
    expect(hoja.evasion).toBeGreaterThan(0);
    const html = renderToStaticMarkup(
      createElement(ResumenPersonaje, {
        draft: d,
        ix: ix!,
        errores: validateDraft(d, ix!),
        onCrear: () => undefined,
        creando: false,
      }),
    );
    expect(html).toContain(d.name);
    expect(html).toContain('Crear personaje');
    expect(html).toContain(String(hoja.evasion));
  });
});

describe.skipIf(!hasBase)('hoja y subida de nivel', () => {
  test('partes de la hoja: línea, rasgos agrupados, firmas y oro', () => {
    const ch = personaje('Guardian', undefined, false);
    const vista = { character: ch, sheet: sheetOf(ch, ix!) };
    expect(lineaPersonaje(vista, ix!)).toMatch(/Guardian.*nivel 1/);
    const grupos = agruparRasgos(vista.sheet.features);
    expect(grupos.map((g) => g.clave)).toEqual(expect.arrayContaining(['clase', 'subclase', 'ascendencia', 'comunidad']));
    for (const grupo of grupos) expect(grupo.rasgos.length).toBeGreaterThan(0);
    expect(firmar(2)).toBe('+2');
    expect(firmar(-1)).toBe('−1');
    expect(firmar(0)).toBe('0');
    expect(textoOro(ch)).toContain('puñado');
    expect(Array.isArray(galeriaDeRetratos(ch))).toBe(true);
  });

  test('proyección de nivel: antes y después solo muestra números que cambian', () => {
    const ch = personaje('Assassin');
    const vista = { character: ch, sheet: sheetOf(ch, ix!) };
    const rec = autoLevel(ch, ix!, (lista) => lista[0]!, makeIds());
    const proy = proyectarNivel(ch, rec, ix!);
    expect(proy.personaje.level).toBe(2);
    const cambios = numerosQueCambian(vista, proy.hoja, proy.personaje);
    expect(cambios.find((c) => c.clave === 'nivel')).toMatchObject({ antes: 1, despues: 2 });
    expect(cambios.find((c) => c.clave === 'competencia')).toMatchObject({ antes: 1, despues: 2 });
    expect(cambios.find((c) => c.clave === 'umbral-mayor')).toMatchObject({
      antes: vista.sheet.major,
      despues: vista.sheet.major + 1,
    });
    expect(cambios.every((c) => c.antes !== c.despues)).toBe(true);
  });

  test('subida con compañero: avance de subclase calcula mejoras extra y texto de lo gratis', () => {
    const beast = ix!.pack.subclasses.find((s) => s.nameEn === 'Beastbound')!;
    const ranger = personaje('Ranger', beast.id);
    const gratis = textoGratis(ranger, 2);
    expect(gratis.join(' ')).toMatch(/nivel 2/);
    expect(gratis.join(' ')).toMatch(/Competencia/);
    expect(gratis.join(' ')).toMatch(/compañero/);

    const rec: LevelRecord = {
      level: 2,
      advances: [{ kind: 'hp', tier: 2 }, { kind: 'evasion', tier: 2 }],
      cardId: autoLevel(ranger, ix!, (l) => l[0]!, makeIds()).cardId,
      swap: null,
      newExperience: { id: '', name: 'Nueva experiencia', value: 2 },
      companionUpgrade: 'viciousDie',
    };
    expect(extrasCompaneroEsperadas(ranger, rec.advances, ix!)).toBe(0);
    const at4 = { ...ranger, level: 4, subclassLevel: 1 as const, levelsPending: 1 };
    const avanzando = [{ kind: 'subclass' as const, tier: 3 as const, subclassId: beast.id }, { kind: 'hp' as const, tier: 3 as const }];
    expect(extrasCompaneroEsperadas(at4, avanzando, ix!)).toBe(1);
  });
});
