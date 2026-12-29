// Lógica de creación de personaje: borrador persistente, sugerencias y piezas derivadas.
import { TRAITS } from '../../shared/types.ts';
import type {
  AncestryDef,
  ArmorDef,
  CardDef,
  Character,
  CharacterDraft,
  ClassDef,
  Companion,
  ContentPack,
  DamageType,
  ItemDef,
  SubclassDef,
  Trait,
  WeaponDef,
} from '../../shared/types.ts';
import {
  defaultDraft,
  grantsCard,
  potionIds,
} from '../../engine/build.ts';
import { describeFormula } from '../../engine/formula.ts';
import { emptySheetVars } from '../../engine/sheet.ts';
import type { ContentIndex } from '../../engine/content.ts';
import { NOMBRE_DANO, NOMBRE_RASGO } from '../labels.ts';
import { IDIOMA } from '../../idiomas/cliente.ts';
import { enLista } from '../../idiomas/texto.ts';
import { retratosDe } from '../store/content.ts';

export const CLAVE_BORRADOR = 'dh:borrador-personaje';

export const PASOS = ['Clase', 'Herencia', 'Rasgos', 'Equipo', 'Cartas', 'Historia'] as const;

export const NOMBRE_PASO = (paso: number): string => PASOS[paso] ?? 'Resumen';

export const RASGOS_ORDEN = TRAITS;

export const VALORES_RASGO = [2, 1, 1, 0, 0, -1] as const;

export const ASPECTOS = [
  'Camina despacio y mira a los ojos cuando alguien habla.',
  'Lleva un mapa en el bolsillo y tiza en las mangas.',
  'Siempre encuentra algo que reparar con las manos.',
  'Habla con calma y deja que otros terminen primero.',
  'Guarda silencio cuando otros levantan la voz.',
  'Come poco, duerme menos y recuerda cada rostro.',
  'Tiene una cicatriz en la ceja y sonríe tarde.',
  'Camina sin hacer ruido y saluda con la cabeza.',
  'Lleva una capa de viaje y botas con barro.',
  'Anota todo en una libreta y subraya lo que no entiende.',
  'Mira las cosas dos veces antes de tocarlas.',
  'Siempre lleva un objeto entre los dedos cuando piensa.',
  'Responde con preguntas y sonríe cuando algo no le convence.',
  'Tiene voz suave y camina con paso firme.',
  'Cruza los brazos cuando piensa y se relaja al escuchar música.',
  'Lleva una cuerda al hombro y el pelo hacia atrás.',
] as const;

// idiomas: no
export const IDENTIDADES = [
  { nombre: 'Kael', pronombres: 'ella' },
  { nombre: 'Alba', pronombres: 'ella' },
  { nombre: 'Sora', pronombres: 'ella' },
  { nombre: 'Lía', pronombres: 'ella' },
  { nombre: 'Mira', pronombres: 'ella' },
  { nombre: 'Selene', pronombres: 'ella' },
  { nombre: 'Nara', pronombres: 'ella' },
  { nombre: 'Isol', pronombres: 'ella' },
  { nombre: 'Alina', pronombres: 'ella' },
  { nombre: 'Eira', pronombres: 'ella' },
  { nombre: 'Noa', pronombres: 'ella' },
  { nombre: 'Vera', pronombres: 'ella' },
  { nombre: 'Lyra', pronombres: 'ella' },
  { nombre: 'Tessa', pronombres: 'ella' },
  { nombre: 'Bria', pronombres: 'él' },
  { nombre: 'Darian', pronombres: 'él' },
  { nombre: 'Corin', pronombres: 'él' },
  { nombre: 'Rowan', pronombres: 'él' },
  { nombre: 'Harlan', pronombres: 'él' },
  { nombre: 'Ferran', pronombres: 'él' },
  { nombre: 'Cael', pronombres: 'él' },
  { nombre: 'Marek', pronombres: 'él' },
  { nombre: 'Brann', pronombres: 'él' },
  { nombre: 'Lucan', pronombres: 'él' },
  { nombre: 'Osric', pronombres: 'él' },
  { nombre: 'Jarek', pronombres: 'él' },
  { nombre: 'Galen', pronombres: 'él' },
  { nombre: 'Alden', pronombres: 'él' },
  { nombre: 'Tavi', pronombres: 'elle' },
  { nombre: 'Neri', pronombres: 'elle' },
  { nombre: 'Vex', pronombres: 'elle' },
  { nombre: 'Aerin', pronombres: 'elle' },
  { nombre: 'Yune', pronombres: 'elle' },
  { nombre: 'Oren', pronombres: 'elle' },
  { nombre: 'Zuri', pronombres: 'elle' },
  { nombre: 'Lune', pronombres: 'elle' },
  { nombre: 'Sable', pronombres: 'elle' },
  { nombre: 'Riven', pronombres: 'elle' },
  { nombre: 'Umbra', pronombres: 'elle' },
  { nombre: 'Wren', pronombres: 'elle' },
  { nombre: 'Cass', pronombres: 'elle' },
  { nombre: 'Neve', pronombres: 'elle' },
] as const;

export const EJEMPLOS_IDENTIDAD = IDENTIDADES.map((identidad, indice) => ({
  ...identidad,
  aspecto: ASPECTOS[indice % ASPECTOS.length]!,
}));

export const EJEMPLOS_EXPERIENCIAS = [
  'Crecí entre faroleros',
  'Dibujé mapas de galerías hondas',
  'Deserté de la guardia real',
  'Aprendí con un falsificador',
  'Pastoreé tormentas',
  'Le debo la vida a un gigante',
  'Cuidé un faro durante tres inviernos',
  'Cociné para una tripulación entera',
  'Canté en tabernas de puerto',
  'Robé reliquias de un templo',
  'Crucé el mar en una barca prestada',
  'Sobreviví a un naufragio',
  'Aprendí a leer con mapas viejos',
  'Escapé de una cárcel de sal',
  'Serví en la guardia de un puerto',
  'Busqué a mi familia perdida',
  'Curé heridas con hierbas del bosque',
  'Hablé con espíritus de la marea',
  'Escribí cartas para gente que no podía leer',
  'Traduje un diario prohibido',
  'Cacé tormentas en las colinas',
  'Reparé redes y barcos en el muelle',
  'Guardé un secreto por muchos años',
  'Perdí a alguien en la niebla',
  'Hui de una casa que me quedaba chica',
  'Crié lobos desde cachorros',
  'Estudié las estrellas desde un tejado',
  'Enterré un tesoro que nadie encontró',
  'Vendí mapas falsos a viajeros',
  'Toqué la campana de un faro roto',
  'Viajé con un circo de paso',
  'Aprendí a pelear en las calles',
  'Recogí flores que solo salen de noche',
  'Escuché los secretos de un río',
  'Protegí un jardín escondido',
  'Seguí una señal que solo yo veía',
  'Compartí pan con un desconocido',
  'Avisté una ballena de piedra',
] as const;

export const EJEMPLOS_COMPANERO = [
  { nombre: 'Nube', tipo: 'Lobo gris de pelaje espeso', ataque: 'Muerde las piernas de quien se acerque demasiado.', experiencias: ['Rastreador', 'Leal'] },
  { nombre: 'Brasa', tipo: 'Halcón de alas rojizas', ataque: 'Se lanza en picada y distrae con sus gritos.', experiencias: ['Ojo agudo', 'Veloz'] },
] as const;

export type AlmacenBorrador = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function almacenLocal(): AlmacenBorrador | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Sin almacenamiento el borrador vive solo en memoria.
  }
  return null;
}

function primerElemento<T>(lista: readonly T[]): T {
  if (lista.length === 0) throw new Error('La lista está vacía.');
  return lista[0]!;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return Boolean(valor) && typeof valor === 'object' && !Array.isArray(valor);
}

function textoDe(valor: unknown): string {
  return typeof valor === 'string' ? valor : '';
}

function cadenaDeIds(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((entrada): entrada is string => typeof entrada === 'string') : [];
}

function indiceAlAzar(longitud: number, aleatorio: () => number = Math.random): number {
  if (longitud <= 1) return 0;
  const valor = Math.floor(aleatorio() * longitud);
  return Math.min(longitud - 1, Math.max(0, valor));
}

export function identidadAlAzar(
  nombresExcluidos?: Iterable<string>,
  aleatorio: () => number = Math.random,
): { nombre: string; pronombres: string; aspecto: string } {
  const excluidos = new Set(
    [...(nombresExcluidos ?? [])]
      .map((nombre) => nombre.trim().toLowerCase())
      .filter(Boolean),
  );
  const disponibles = IDENTIDADES.filter((identidad) => !excluidos.has(identidad.nombre.toLowerCase()));
  const pool = disponibles.length > 0 ? disponibles : IDENTIDADES;
  const identidad = pool[indiceAlAzar(pool.length, aleatorio)]!;
  let nombre: string = identidad.nombre;
  let sufijo = 2;
  while (excluidos.has(nombre.toLowerCase()) && sufijo < 100) {
    nombre = `${identidad.nombre} ${sufijo}`.slice(0, 40);
    sufijo += 1;
  }
  const aspecto = ASPECTOS[indiceAlAzar(ASPECTOS.length, aleatorio)]!;
  return { nombre, pronombres: identidad.pronombres, aspecto };
}

export function experienciasAlAzar(aleatorio: () => number = Math.random): [string, string] {
  const pool = [...EJEMPLOS_EXPERIENCIAS];
  const primera = pool.splice(indiceAlAzar(pool.length, aleatorio), 1)[0]!;
  const segunda = pool[indiceAlAzar(pool.length, aleatorio)]!;
  return [primera, segunda];
}

function experienciaDistinta(usadas: ReadonlySet<string>, aleatorio: () => number = Math.random): string {
  const disponibles = EJEMPLOS_EXPERIENCIAS.filter((frase) => !usadas.has(frase.toLowerCase()));
  const pool = disponibles.length > 0 ? disponibles : EJEMPLOS_EXPERIENCIAS;
  return pool[indiceAlAzar(pool.length, aleatorio)]!;
}

function completarExperiencias(
  experiences: readonly string[] | undefined,
  aleatorio: () => number = Math.random,
): [string, string] {
  const primera = (experiences?.[0] ?? '').trim();
  const segunda = (experiences?.[1] ?? '').trim();
  if (primera && segunda) return [primera, segunda];
  if (!primera && !segunda) return experienciasAlAzar(aleatorio);
  const usadas = new Set([primera, segunda].filter(Boolean).map((frase) => frase.toLowerCase()));
  if (!primera) return [experienciaDistinta(usadas, aleatorio), segunda];
  return [primera, experienciaDistinta(usadas, aleatorio)];
}

function textoId(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
}

export interface EquipoSugeridoClase {
  primaryId: string | null;
  secondaryId: string | null;
  armorId: string | null;
  weaponIds: string[];
}

/** Equipo sugerido de la clase: `suggested` si el contenido lo trae; si no, su guía. */
export function equipoSugeridoDeClase(cls: ClassDef | undefined, ix?: ContentIndex): EquipoSugeridoClase {
  const guia = cls?.guide;
  let primaryId = guia?.primary ?? null;
  let secondaryId = guia?.secondary ?? null;
  let armorId = guia?.armor ?? null;
  const raw = cls ? (cls as unknown as Record<string, unknown>).suggested : undefined;
  if (esObjeto(raw)) {
    const p = textoId(raw.primary ?? raw.primaryId ?? raw.primaryWeapon ?? raw.primaryWeaponId);
    const s = textoId(raw.secondary ?? raw.secondaryId ?? raw.secondaryWeapon ?? raw.secondaryWeaponId);
    const armaduraRaw = raw.armor ?? raw.armorId ?? raw.armorDef ?? raw.armadura;
    const a = Array.isArray(armaduraRaw) ? textoId(armaduraRaw[0]) : textoId(armaduraRaw);
    if (p !== null) primaryId = p;
    if (s !== null) secondaryId = s;
    if (a !== null) armorId = a;
    const armasRaw = raw.weapons ?? raw.weaponIds ?? raw.armas;
    const armas = Array.isArray(armasRaw)
      ? armasRaw.map(textoId).filter((id): id is string => Boolean(id))
      : [];
    if (armas.length > 0) {
      if (p === null) primaryId = armas[0]!;
      if (s === null) secondaryId = armas[1] ?? null;
    }
  } else if (Array.isArray(raw)) {
    const ids = raw.map(textoId).filter((id): id is string => Boolean(id));
    if (ix) {
      const armas: string[] = [];
      for (const id of ids) {
        if (ix.armor(id)) armorId = id;
        else if (ix.weapon(id)) armas.push(id);
      }
      if (armas.length > 0) {
        primaryId = armas[0]!;
        secondaryId = armas[1] ?? null;
      }
    } else if (ids.length > 0) {
      primaryId = ids[0]!;
      secondaryId = ids[1] ?? null;
    }
  }
  const weaponIds = [primaryId, secondaryId].filter((id): id is string => Boolean(id));
  return { primaryId, secondaryId, armorId, weaponIds };
}

/** El borrador inicial siempre tiene algo sensato en cada campo, incluso los de historia. */
export function borradorInicial(
  ix: ContentIndex,
  classId?: string,
  nombresExcluidos?: Iterable<string>,
): CharacterDraft {
  const clase = classId && ix.cls(classId) ? classId : ix.pack.classes[0]?.id;
  if (!clase) throw new Error('El contenido no tiene clases.');
  const base = defaultDraft(clase, ix, primerElemento);
  const cls = ix.cls(clase);
  if (cls) {
    const sugerido = equipoSugeridoDeClase(cls, ix);
    if (sugerido.primaryId && ix.weapon(sugerido.primaryId)) {
      base.primaryId = sugerido.primaryId;
    } else if (sugerido.primaryId === null) {
      base.primaryId = '';
    }
    if (base.primaryId && ix.weapon(base.primaryId)?.hands === 2) {
      base.secondaryId = null;
    } else if (sugerido.secondaryId && ix.weapon(sugerido.secondaryId)) {
      base.secondaryId = sugerido.secondaryId;
    } else {
      base.secondaryId = null;
    }
    if (sugerido.armorId && ix.armor(sugerido.armorId)) {
      base.armorId = sugerido.armorId;
    }
  }
  return completarEjemplos(base, ix, nombresExcluidos);
}

/** Rellena los campos vacíos de defaultDraft con ejemplos propios, sin tocar lo elegido. */
export function completarEjemplos(
  draft: CharacterDraft,
  ix: ContentIndex,
  nombresExcluidos?: Iterable<string>,
): CharacterDraft {
  const azar = identidadAlAzar(nombresExcluidos);
  const copia: CharacterDraft = {
    ...draft,
    name: draft.name.trim() || azar.nombre,
    pronouns: (draft.pronouns ?? '').trim() || azar.pronombres,
    look: (draft.look ?? '').trim() || azar.aspecto,
    portrait: draft.portrait || retratosDe(draft.classId)[0] || null,
    ancestryName: draft.ancestryName ?? '',
    traits: { ...draft.traits },
    experiences: completarExperiencias(draft.experiences),
    background: (Array.isArray(draft.background) ? draft.background : []).map((entrada) => ({
      q: textoDe(entrada?.q),
      a: textoDe(entrada?.a).trim(),
    })),
    connections: (Array.isArray(draft.connections) ? draft.connections : []).map((entrada) => ({
      q: textoDe(entrada?.q),
      a: textoDe(entrada?.a).trim(),
      withId: entrada?.withId ?? null,
    })),
    companion: draft.companion
      ? {
          name: (draft.companion.name ?? '').trim() || EJEMPLOS_COMPANERO[0]!.nombre,
          kind: (draft.companion.kind ?? '').trim() || EJEMPLOS_COMPANERO[0]!.tipo,
          attack: (draft.companion.attack ?? '').trim() || EJEMPLOS_COMPANERO[0]!.ataque,
          types: draft.companion.types?.length ? [...draft.companion.types] : ['physical'],
          experiences: [
            (draft.companion.experiences?.[0] ?? '').trim() || EJEMPLOS_COMPANERO[0]!.experiencias[0],
            (draft.companion.experiences?.[1] ?? '').trim() || EJEMPLOS_COMPANERO[0]!.experiencias[1],
          ],
        }
      : null,
  };
  const cls = ix.cls(copia.classId);
  if (cls && !ix.subclass(copia.subclassId)) {
    const sub = cls.subclasses[0];
    if (sub) copia.subclassId = sub;
  }
  // Si el contenido cambió y faltara una elección obligatoria, se repara con calma.
  const sub = ix.subclass(copia.subclassId);
  if (sub && !grantsCard(sub, 1)) copia.extraCardId = null;
  return copia;
}

function rasgosValidos(traits: unknown): traits is Record<Trait, number> {
  if (!esObjeto(traits)) return false;
  return TRAITS.every((trait) => typeof traits[trait] === 'number' && Number.isFinite(traits[trait]));
}

/** Comprueba que las referencias del borrador sigan existiendo en el contenido actual. */
export function borradorCuadra(draft: unknown, ix: ContentIndex): draft is CharacterDraft {
  if (!esObjeto(draft)) return false;
  const cls = typeof draft.classId === 'string' ? ix.cls(draft.classId) : undefined;
  if (!cls) return false;
  const sub = typeof draft.subclassId === 'string' ? ix.subclass(draft.subclassId) : undefined;
  if (!sub || sub.classId !== cls.id) return false;
  if (typeof draft.ancestryId !== 'string' || !ix.ancestry(draft.ancestryId)) return false;
  if (draft.ancestryMixId) {
    if (typeof draft.ancestryMixId !== 'string') return false;
    if (!ix.ancestry(draft.ancestryMixId) || draft.ancestryMixId === draft.ancestryId) return false;
  }
  if (typeof draft.communityId !== 'string' || !ix.community(draft.communityId)) return false;
  if (!rasgosValidos(draft.traits)) return false;
  for (const key of ['primaryId', 'secondaryId', 'armorId'] as const) {
    const value = draft[key];
    if (value === null || value === undefined || value === '') continue;
    if (typeof value !== 'string') return false;
    if (key === 'armorId' ? !ix.armor(value) : !ix.weapon(value)) return false;
  }
  if (typeof draft.potionId !== 'string' || (draft.potionId && !ix.item(draft.potionId))) return false;
  if (typeof draft.classItemId !== 'string' || (draft.classItemId && !ix.item(draft.classItemId))) return false;
  const cards = cadenaDeIds(draft.cardIds);
  if (cards.length !== 2 || cards.some((id) => !ix.card(id))) return false;
  if (cards[0] === cards[1]) return false;
  const extra = draft.extraCardId;
  if (extra) {
    if (typeof extra !== 'string' || !ix.card(extra)) return false;
    if (cards.includes(extra)) return false;
  }
  if (!Array.isArray(draft.background) || !Array.isArray(draft.connections)) return false;
  return true;
}

function normalizarBorradorGuardado(datos: CharacterDraft, ix: ContentIndex): CharacterDraft {
  const base = defaultDraft(datos.classId, ix, primerElemento);
  const companion = datos.companion
    ? {
        name: typeof datos.companion.name === 'string' ? datos.companion.name : '',
        kind: typeof datos.companion.kind === 'string' ? datos.companion.kind : '',
        attack: typeof datos.companion.attack === 'string' ? datos.companion.attack : '',
        types: Array.isArray(datos.companion.types) && datos.companion.types.length > 0
          ? [...datos.companion.types]
          : (['physical'] as DamageType[]),
        experiences: [
          typeof datos.companion.experiences?.[0] === 'string' ? datos.companion.experiences[0] : '',
          typeof datos.companion.experiences?.[1] === 'string' ? datos.companion.experiences[1] : '',
        ] as [string, string],
      }
    : null;
  return {
    ...base,
    name: typeof datos.name === 'string' ? datos.name : base.name,
    pronouns: typeof datos.pronouns === 'string' ? datos.pronouns : base.pronouns,
    look: typeof datos.look === 'string' ? datos.look : base.look,
    portrait: datos.portrait ?? retratosDe(datos.classId)[0] ?? null,
    classId: datos.classId,
    subclassId: datos.subclassId,
    ancestryId: datos.ancestryId,
    ancestryMixId: datos.ancestryMixId ?? null,
    ancestryName: typeof datos.ancestryName === 'string' ? datos.ancestryName : '',
    communityId: datos.communityId,
    traits: { ...datos.traits },
    primaryId: datos.primaryId ?? '',
    secondaryId: datos.secondaryId ?? null,
    armorId: datos.armorId ?? null,
    potionId: datos.potionId ?? '',
    classItemId: datos.classItemId ?? '',
    experiences: [
      typeof datos.experiences?.[0] === 'string' ? datos.experiences[0] : '',
      typeof datos.experiences?.[1] === 'string' ? datos.experiences[1] : '',
    ],
    cardIds: [datos.cardIds[0], datos.cardIds[1]],
    extraCardId: datos.extraCardId ?? null,
    background: datos.background.map((entrada) => ({
      q: typeof entrada?.q === 'string' ? entrada.q : '',
      a: typeof entrada?.a === 'string' ? entrada.a : '',
    })),
    connections: datos.connections.map((entrada) => ({
      q: typeof entrada?.q === 'string' ? entrada.q : '',
      a: typeof entrada?.a === 'string' ? entrada.a : '',
      withId: entrada?.withId ?? null,
    })),
    companion,
  };
}

export function cargarBorrador(
  ix: ContentIndex,
  almacen: AlmacenBorrador | null = almacenLocal(),
  nombresExcluidos?: Iterable<string>,
): CharacterDraft {
  if (almacen) {
    try {
      const crudo = almacen.getItem(CLAVE_BORRADOR);
      if (crudo) {
        const datos = JSON.parse(crudo) as unknown;
        if (borradorCuadra(datos, ix)) {
          return normalizarBorradorGuardado(datos, ix);
        }
      }
    } catch {
      // Un borrador roto se descarta.
    }
    try {
      almacen.removeItem(CLAVE_BORRADOR);
    } catch {
      // Da igual si no se puede limpiar.
    }
  }
  return borradorInicial(ix, undefined, nombresExcluidos);
}

export function guardarBorrador(draft: CharacterDraft, almacen: AlmacenBorrador | null = almacenLocal()): void {
  if (!almacen) return;
  try {
    almacen.setItem(CLAVE_BORRADOR, JSON.stringify(draft));
  } catch {
    // Sin espacio o sin permiso: seguimos con el borrador en memoria.
  }
}

export function borrarBorrador(almacen: AlmacenBorrador | null = almacenLocal()): void {
  if (!almacen) return;
  try {
    almacen.removeItem(CLAVE_BORRADOR);
  } catch {
    // Sin almacenamiento no hay nada que borrar.
  }
}

export function tieneCompanero(subclass: SubclassDef | undefined): boolean {
  if (!subclass) return false;
  return [...subclass.foundation, ...subclass.specialization, ...subclass.mastery].some(
    (feature) => feature.nameEn === 'Companion',
  );
}

function companeroBase(draft: CharacterDraft): NonNullable<CharacterDraft['companion']> {
  const ejemplo = EJEMPLOS_COMPANERO[0]!;
  const actual = draft.companion;
  return {
    name: (actual?.name ?? '').trim() || ejemplo.nombre,
    kind: (actual?.kind ?? '').trim() || ejemplo.tipo,
    attack: (actual?.attack ?? '').trim() || ejemplo.ataque,
    types: actual?.types?.length ? [...actual.types] : ['physical'],
    experiences: [
      (actual?.experiences?.[0] ?? '').trim() || ejemplo.experiencias[0],
      (actual?.experiences?.[1] ?? '').trim() || ejemplo.experiencias[1],
    ],
  };
}

/** Cambia de clase conservando la identidad y la historia ya escritas. */
export function borradorConClase(draft: CharacterDraft, classId: string, ix: ContentIndex): CharacterDraft {
  const base = borradorInicial(ix, classId);
  const nuevasPreguntas = base.background.map((entrada, indice) => ({
    q: entrada.q,
    a: draft.background[indice]?.a ?? entrada.a,
  }));
  const nuevasConexiones = base.connections.map((entrada, indice) => ({
    q: entrada.q,
    a: draft.connections[indice]?.a ?? entrada.a,
    withId: draft.connections[indice]?.withId ?? null,
  }));
  const sub = ix.subclass(base.subclassId);
  const retratosPrevios = retratosDe(draft.classId);
  const retratoAutomatico =
    !draft.portrait || draft.portrait === (retratosPrevios[0] ?? '');
  const portrait = retratoAutomatico
    ? retratosDe(classId)[0] ?? base.portrait ?? null
    : draft.portrait;
  return {
    ...base,
    name: draft.name,
    pronouns: draft.pronouns,
    look: draft.look,
    portrait,
    ancestryId: draft.ancestryId,
    ancestryMixId: draft.ancestryMixId,
    ancestryName: draft.ancestryName,
    communityId: draft.communityId,
    experiences: [...draft.experiences],
    background: nuevasPreguntas,
    connections: nuevasConexiones,
    companion: tieneCompanero(sub) ? companeroBase(draft) : null,
  };
}

/** Cambia de subclase ajustando carta extra y compañero. */
export function borradorConSubclase(draft: CharacterDraft, subclassId: string, ix: ContentIndex): CharacterDraft {
  const sub = ix.subclass(subclassId);
  const cls = ix.cls(draft.classId);
  let extraCardId: string | null = null;
  if (grantsCard(sub, 1)) {
    const usadas = new Set(draft.cardIds);
    const candidatas = (cls ? ix.pack.cards : []).filter(
      (card) =>
        card.level === 1 &&
        card.domain !== undefined &&
        cls?.domains.includes(card.domain) &&
        !usadas.has(card.id),
    );
    const conAcciones = candidatas.filter((card) => (card.feature.actions ?? []).length > 0);
    const pool = conAcciones.length > 0 ? conAcciones : candidatas;
    extraCardId = pool[0]?.id ?? null;
  }
  return {
    ...draft,
    subclassId,
    extraCardId,
    companion: tieneCompanero(sub) ? companeroBase(draft) : null,
  };
}

/** Intercambia el valor de un rasgo con otro que ya tenga el valor elegido. */
export function intercambiarValorRasgo(
  traits: Record<Trait, number>,
  rasgo: Trait,
  valor: number,
): Record<Trait, number> {
  const actual = traits[rasgo];
  if (actual === valor) return { ...traits };
  const otro = TRAITS.find((trait) => trait !== rasgo && traits[trait] === valor);
  if (!otro) return { ...traits };
  return { ...traits, [rasgo]: valor, [otro]: actual };
}

export function armaPrincipalOp(ix: ContentIndex, subclassId: string): WeaponDef[] {
  const sub = ix.subclass(subclassId);
  const cast = sub?.cast ?? null;
  return ix.pack.weapons.filter((weapon) => {
    if (weapon.tier !== 1 || weapon.secondary) return false;
    if (cast === null && (weapon.types ?? []).includes('magical')) return false;
    return true;
  });
}

export function armaSecundariaOp(ix: ContentIndex, subclassId: string, primaryId: string): WeaponDef[] {
  const sub = ix.subclass(subclassId);
  const cast = sub?.cast ?? null;
  const primary = primaryId ? ix.weapon(primaryId) : undefined;
  if (primary && primary.hands >= 2) return [];
  return ix.pack.weapons.filter((weapon) => {
    if (weapon.tier !== 1) return false;
    if (!weapon.secondary) return false;
    if (cast === null && (weapon.types ?? []).includes('magical')) return false;
    if (primary && weapon.id === primary.id) return false;
    if (primary && (primary.hands ?? 0) + (weapon.hands ?? 0) > 2) return false;
    return true;
  });
}

export function armadurasOp(ix: ContentIndex): ArmorDef[] {
  return ix.pack.armors.filter((armor) => armor.tier === 1);
}

export function pocionesOp(ix: ContentIndex, cls: ClassDef | undefined): ItemDef[] {
  const ids = cls && cls.choiceA.length > 0 ? cls.choiceA : potionIds(ix);
  return ids.map((id) => ix.item(id)).filter((item): item is ItemDef => Boolean(item));
}

export function objetosClaseOp(ix: ContentIndex, cls: ClassDef | undefined): ItemDef[] {
  if (!cls) return [];
  return cls.choiceB.map((id) => ix.item(id)).filter((item): item is ItemDef => Boolean(item));
}

export function objetosFijos(ix: ContentIndex, cls: ClassDef | undefined): ItemDef[] {
  if (!cls) return [];
  return cls.take.map((id) => ix.item(id)).filter((item): item is ItemDef => Boolean(item));
}

export function textoFormula(formula: string, prof = 1): string {
  const vars = { ...emptySheetVars(), prof, level: 1, tier: 1 };
  try {
    return describeFormula(formula, vars);
  } catch {
    return formula.replace(/@prof/g, String(prof)).replace(/@(\w+)/g, '0');
  }
}

export function textoArma(weapon: WeaponDef): string {
  const dano = textoFormula(weapon.damage, 1);
  const tipo = enLista((weapon.types ?? []).map((entry) => NOMBRE_DANO[entry]), IDIOMA) || NOMBRE_DANO.physical;
  const manos = weapon.hands === 2 ? 'dos manos' : 'una mano';
  const rasgo = NOMBRE_RASGO[weapon.trait];
  return `Daño ${dano} ${tipo}, ${manos}, ${rasgo}`;
}

export function textoArmadura(armor: ArmorDef, level = 1): string {
  const mayor = armor.major + level;
  const grave = armor.severe + level;
  return `Umbrales ${mayor} y ${grave}: desde ${mayor} marcas 2 PV; desde ${grave} marcas 3 PV. ${armor.score} ranuras de armadura; cada una baja un grado la gravedad.`;
}

export function textoItem(item: ItemDef): string {
  return item.text?.trim() || '';
}

export function cartasDePaso(ix: ContentIndex, cls: ClassDef | undefined): CardDef[] {
  if (!cls) return [];
  return ix.pack.cards.filter((card) => card.level === 1 && cls.domains.includes(card.domain));
}

export function ancestriasOp(ix: ContentIndex): AncestryDef[] {
  return ix.pack.ancestries;
}

export function comunidadesOp(ix: ContentIndex) {
  return ix.pack.communities;
}

export interface Sugerencia {
  nombre?: string;
  aspecto?: string;
  experiencias?: [string, string];
  respuestas: string[];
  fondo?: string[];
  conexiones?: string[];
}

function limpiarTexto(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const limpio = valor.replace(/\s+/g, ' ').trim();
  return limpio || undefined;
}

function limpiarLista(valor: unknown, max = 60): string[] {
  if (Array.isArray(valor)) {
    return valor
      .map((entrada) => limpiarTexto(entrada))
      .filter((entrada): entrada is string => Boolean(entrada))
      .map((entrada) => entrada.slice(0, max));
  }
  if (typeof valor === 'string') {
    return valor
      .split(/\n|;|\|/)
      .map((entrada) => limpiarTexto(entrada))
      .filter((entrada): entrada is string => Boolean(entrada))
      .map((entrada) => entrada.slice(0, max));
  }
  return [];
}

/** Acepta tanto la respuesta en español del servidor como la de la maqueta en inglés. */
export function normalizarSugerencia(datos: unknown): Sugerencia {
  if (!esObjeto(datos)) return { respuestas: [] };
  const fuente = esObjeto(datos.character) ? datos.character : esObjeto(datos.data) ? datos.data : datos;
  const nombre = limpiarTexto(fuente.nombre ?? fuente.name);
  const aspecto = limpiarTexto(fuente.aspecto ?? fuente.look);
  const experiencias = limpiarLista(fuente.experiencias ?? fuente.experiences, 60);
  const fondo = limpiarLista(fuente.background, 300);
  const conexiones = limpiarLista(fuente.connections, 300);
  const respuestas = [
    ...limpiarLista(fuente.respuestas, 300),
    ...fondo,
    ...conexiones,
    ...limpiarLista(fuente.history, 300),
  ];
  const out: Sugerencia = { respuestas };
  if (fondo.length > 0) out.fondo = fondo;
  if (conexiones.length > 0) out.conexiones = conexiones;
  if (nombre) out.nombre = nombre.slice(0, 40);
  if (aspecto) out.aspecto = aspecto.slice(0, 300);
  if (experiencias.length > 0) {
    const primera = experiencias[0]!;
    const segunda =
      experiencias.find((entrada) => entrada.toLowerCase() !== primera.toLowerCase()) ??
      experienciaDistinta(new Set([primera.toLowerCase()]));
    out.experiencias = [primera, segunda];
  }
  return out;
}

export function sugerenciaDeEjemplo(campo: 'identidad' | 'experiencias' | 'historia' | 'conexiones' | 'companero'): Sugerencia {
  if (campo === 'identidad') {
    const azar = identidadAlAzar();
    return { nombre: azar.nombre, aspecto: azar.aspecto, respuestas: [] };
  }
  if (campo === 'experiencias') {
    return { experiencias: experienciasAlAzar(), respuestas: [] };
  }
  if (campo === 'historia') return { respuestas: [] };
  if (campo === 'conexiones') return { respuestas: [] };
  return {
    nombre: EJEMPLOS_COMPANERO[0]!.nombre,
    aspecto: EJEMPLOS_COMPANERO[0]!.ataque,
    respuestas: EJEMPLOS_COMPANERO.map((c) => `${c.nombre} (${c.tipo}): ${c.ataque}`),
  };
}

/** Aplica una sugerencia completa a un borrador. */
export function aplicarSugerencia(
  draft: CharacterDraft,
  sugerencia: Sugerencia,
  campo: 'identidad' | 'experiencias' | 'historia' | 'conexiones' | 'companero' | 'todo',
): CharacterDraft {
  const siguiente: CharacterDraft = { ...draft };
  if (campo === 'identidad' || campo === 'todo') {
    if (sugerencia.nombre) siguiente.name = sugerencia.nombre;
    if (sugerencia.aspecto) siguiente.look = sugerencia.aspecto;
  }
  if (campo === 'experiencias' || campo === 'todo') {
    if (sugerencia.experiencias) siguiente.experiences = [...sugerencia.experiencias];
  }
  if (campo === 'historia' || campo === 'todo') {
    const respuestas =
      sugerencia.fondo && sugerencia.fondo.length > 0
        ? sugerencia.fondo
        : sugerencia.respuestas;
    if (respuestas.length > 0) {
      siguiente.background = siguiente.background.map((entrada, indice) => ({
        ...entrada,
        a: entrada.a.trim() ? entrada.a : respuestas[indice] ?? entrada.a,
      }));
    }
    if (campo === 'todo') {
      const conexiones =
        sugerencia.conexiones && sugerencia.conexiones.length > 0
          ? sugerencia.conexiones
          : [];
      if (conexiones.length > 0) {
        siguiente.connections = siguiente.connections.map((entrada, indice) => ({
          ...entrada,
          a: entrada.a.trim() ? entrada.a : conexiones[indice] ?? entrada.a,
        }));
      }
    }
  }
  if (campo === 'conexiones') {
    const respuestas =
      sugerencia.conexiones && sugerencia.conexiones.length > 0
        ? sugerencia.conexiones
        : sugerencia.respuestas;
    if (respuestas.length > 0) {
      siguiente.connections = siguiente.connections.map((entrada, indice) => ({
        ...entrada,
        a: entrada.a.trim() ? entrada.a : respuestas[indice] ?? entrada.a,
      }));
    }
  }
  if (campo === 'companero' && siguiente.companion) {
    const ejemplo = EJEMPLOS_COMPANERO[Math.floor(Math.random() * EJEMPLOS_COMPANERO.length)] ?? EJEMPLOS_COMPANERO[0]!;
    siguiente.companion = {
      ...siguiente.companion,
      name: sugerencia.nombre ?? ejemplo.nombre,
      kind: ejemplo.tipo,
      attack: sugerencia.aspecto ?? ejemplo.ataque,
      experiences: [
        sugerencia.respuestas?.[0]?.slice(0, 60) ?? ejemplo.experiencias[0],
        sugerencia.respuestas?.[1]?.slice(0, 60) ?? ejemplo.experiencias[1],
      ],
    };
  }
  return siguiente;
}

export function campoDeError(field: string): number {
  if (field === 'classId' || field === 'subclassId') return 0;
  if (field === 'ancestryId' || field === 'ancestryMixId' || field === 'communityId') return 1;
  if (field === 'traits') return 2;
  if (
    field === 'primaryId' ||
    field === 'secondaryId' ||
    field === 'armorId' ||
    field === 'potionId' ||
    field === 'classItemId'
  ) {
    return 3;
  }
  if (field === 'cardIds' || field === 'extraCardId') return 4;
  return 5;
}

function nombreItem(ix: ContentIndex, id: string | null, fallback: string): { id: string; defId: string | null; name: string; qty: number; note: string } {
  const def = id ? ix.item(id) : undefined;
  return {
    id: `preview-item-${fallback}-${id ?? 'vacio'}`,
    defId: id,
    name: def?.name ?? fallback,
    qty: 1,
    note: '',
  };
}

/** Construye un personaje de vista previa para que el resumen use sheetOf en vivo. */
export function personajeDeBorrador(draft: CharacterDraft, ix: ContentIndex): Character | null {
  const cls = ix.cls(draft.classId);
  if (!cls) return null;
  const ancestry = ix.ancestry(draft.ancestryId);
  const companion: Companion | null = draft.companion
    ? {
        name: draft.companion.name.trim() || 'Compañero',
        kind: draft.companion.kind.trim(),
        evasion: 10,
        stressMax: 3,
        stress: 0,
        die: 6,
        range: 'melee',
        attack: draft.companion.attack.trim(),
        types: draft.companion.types?.length ? [...draft.companion.types] : ['physical'],
        experiences: draft.companion.experiences.map((name, indice) => ({
          id: `preview-comp-exp-${indice}`,
          name: name.trim() || `Experiencia ${indice + 1}`,
          value: 2,
        })),
        upgrades: [],
      }
    : null;
  const items = [
    ...cls.take.map((id, indice) => nombreItem(ix, id, `Objeto ${indice + 1}`)),
    nombreItem(ix, draft.potionId, 'Poción'),
    nombreItem(ix, draft.classItemId, 'Objeto de clase'),
  ];
  const cardIds = [...draft.cardIds];
  if (draft.extraCardId) cardIds.push(draft.extraCardId);
  return {
    id: 'preview',
    userId: 'preview',
    campaignId: null,
    name: draft.name.trim() || 'Sin nombre',
    pronouns: draft.pronouns ?? '',
    look: draft.look ?? '',
    portrait: draft.portrait ?? null,
    level: 1,
    classId: draft.classId,
    subclassId: draft.subclassId,
    subclassLevel: 1,
    multiclass: null,
    ancestryId: draft.ancestryId,
    ancestryMixId: draft.ancestryMixId || null,
    ancestryName: (draft.ancestryName ?? '').trim() || ancestry?.name || '',
    communityId: draft.communityId,
    transformationId: null,
    traits: { ...draft.traits },
    traitMarks: [],
    experiences: draft.experiences.map((name, indice) => ({
      id: `preview-exp-${indice}`,
      name: name.trim() || `Experiencia ${indice + 1}`,
      value: 2,
    })),
    cards: cardIds.map((id) => ({ id, loadout: true })),
    bonus: { hp: 0, stress: 0, evasion: 0, proficiency: 0 },
    levels: [],
    levelsPending: 0,
    equip: {
      primary: draft.primaryId || null,
      secondary: draft.secondaryId || null,
      armor: draft.armorId || null,
      stowed: [],
    },
    items,
    gold: { handfuls: 1, bags: 0, chests: 0 },
    marks: { hp: 0, stress: 0, armor: 0 },
    hope: 2,
    scars: 0,
    conditions: [],
    effects: [],
    used: {},
    tokens: {},
    toggles: [],
    beastformId: null,
    companion,
    story: {
      background: draft.background.map((entrada) => ({ q: entrada.q, a: entrada.a })),
      connections: draft.connections.map((entrada) => ({ q: entrada.q, a: entrada.a, withId: entrada.withId ?? null })),
      notes: '',
    },
    status: 'alive',
    createdAt: '',
    updatedAt: '',
  };
}

export function nombreClase(ix: ContentIndex, id: string): string {
  return ix.cls(id)?.name ?? id;
}

export type { ContentPack };
