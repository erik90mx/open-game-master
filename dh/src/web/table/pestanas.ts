// Pestañas de la mesa: ids del motor, hash y clave de refresco. Sin React ni DOM.
import type { LucideIcon } from 'lucide-react';
import { paintedRailIcon } from '@/app/campaigns/[campaignId]/SessionGlyph';
import { TAB_GLYPHS } from '@/app/campaigns/[campaignId]/sessionGlyphs';
import { visiblePanelTabs } from '@/lib/dm/table-tabs';

/** Las seis pestañas que la mesa toma del juego hermano, en su orden. */
export const PESTANAS_MOTOR = ['party', 'battle', 'map', 'story', 'notes', 'chat'] as const;
export type PestanaMesa = (typeof PESTANAS_MOTOR)[number];

export type PestanaDef = [PestanaMesa, string, LucideIcon, string];

const CONJUNTO = new Set<string>(PESTANAS_MOTOR);

export function esPestana(valor: unknown): valor is PestanaMesa {
  return typeof valor === 'string' && CONJUNTO.has(valor);
}

export interface EntradaPestanas {
  /** Combate con adversarios en la vista. */
  enCombate?: boolean;
  /** Número de miembros de la partida. */
  miembros?: number;
}

/** El icono pintado que el motor da a esa misma pestaña. Se crea una vez: es un componente. */
const pintado = (id: PestanaMesa): LucideIcon => paintedRailIcon(TAB_GLYPHS[id] ?? id);

const PRESENTACION: Record<PestanaMesa, [string, LucideIcon, string]> = {
  party: ['Grupo', pintado('party'), 'Personajes, salud y vínculos del grupo.'],
  battle: ['Combate', pintado('battle'), 'Los adversarios del combate en curso.'],
  map: ['Mapa', pintado('map'), 'El mapa de la región y los lugares que el grupo conoce.'],
  story: ['Historia', pintado('story'), 'Capítulos, códice, misiones, cronología, hechos y cuentas.'],
  notes: ['Notas', pintado('notes'), 'Notas de la partida; quien creó la partida aprueba sugerencias.'],
  chat: ['Chat', pintado('chat'), 'Chat privado entre jugadores. El DJ no lo ve.'],
};

/**
 * Arma las pestañas visibles con las piezas del motor: nunca DM, lead, mundo,
 * contexto ni ajustes; `battle` solo con adversarios y `chat` desde dos miembros.
 */
export function buildPanelTabs(
  _t: (clave: string, vars?: Record<string, string | number>) => string,
  entrada: EntradaPestanas = {},
): PestanaDef[] {
  const enCombate = Boolean(entrada.enCombate);
  const miembros = entrada.miembros ?? 2;
  const ids = visiblePanelTabs({
    hasBattleMap: enCombate,
    mapsEnabled: true,
    hasSettings: false,
    secretStory: false,
    adjudicates: false,
    isLead: false,
  });
  return ids.flatMap((id) => {
    if (!esPestana(id)) return [];
    if (id === 'chat' && miembros < 2) return [];
    if (id === 'battle' && !enCombate) return [];
    const [etiqueta, Icono, pista] = PRESENTACION[id];
    return [[id, etiqueta, Icono, pista] as PestanaDef];
  });
}

/** El hash de una pestaña válida, o null si es la mesa / desconocido. */
export function pestanaDeHash(hash: string | null | undefined): PestanaMesa | null {
  if (!hash) return null;
  const limpio = hash.replace(/^#/, '').split(/[?&]/)[0] ?? '';
  return esPestana(limpio) ? limpio : null;
}

export function hashDePestana(pestana: PestanaMesa | null | undefined): string {
  return pestana ? `#${pestana}` : '';
}

export type AccionHistorial = 'empujar' | 'reemplazar' | 'nada';

/** De la mesa a un panel se empuja; entre paneles se reemplaza. */
export function accionHistorial(
  actual: PestanaMesa | null | undefined,
  siguiente: PestanaMesa | null | undefined,
): AccionHistorial {
  const desde = actual ?? null;
  const hacia = siguiente ?? null;
  if (desde === hacia) return 'nada';
  if (hacia === null) return 'reemplazar';
  if (desde === null) return 'empujar';
  return 'reemplazar';
}

export interface HistorialMinimo {
  pushState(datos: unknown, titulo: string, url?: string | null): void;
  replaceState(datos: unknown, titulo: string, url?: string | null): void;
}

/** Aplica el cambio de hash al historial y devuelve la acción hecha. */
export function navegarHash(
  historial: HistorialMinimo,
  actual: PestanaMesa | null | undefined,
  siguiente: PestanaMesa | null | undefined,
  urlSinHash: string,
): AccionHistorial {
  const accion = accionHistorial(actual, siguiente);
  if (accion === 'nada') return accion;
  const url = `${urlSinHash}${hashDePestana(siguiente ?? null)}`;
  if (accion === 'empujar') historial.pushState(null, '', url);
  else historial.replaceState(null, '', url);
  return accion;
}

export interface EntradaPestanaVisible {
  elegida: PestanaMesa | null;
  ancha: boolean;
  enCombate: boolean;
  enPelea?: PestanaMesa | null;
  disponibles: readonly PestanaMesa[] | ReadonlySet<PestanaMesa>;
}

/** La pestaña que se ve según el ancho, la pelea y la elegida. */
export function pestanaVisible({
  elegida,
  ancha,
  enCombate,
  enPelea = null,
  disponibles,
}: EntradaPestanaVisible): PestanaMesa | null {
  const hay = (id: PestanaMesa | null): id is PestanaMesa => {
    if (!id) return false;
    return Array.isArray(disponibles) ? disponibles.includes(id) : (disponibles as ReadonlySet<PestanaMesa>).has(id);
  };
  if (ancha && enCombate) return enPelea ?? 'battle';
  if (ancha) {
    if (elegida && elegida !== 'battle' && hay(elegida)) return elegida;
    return 'party';
  }
  return hay(elegida) ? elegida : null;
}

interface VistaRefresco {
  journal?: unknown;
  chapters?: unknown;
  chapter?: unknown;
  countdowns?: unknown;
  scene?: { place?: unknown; text?: unknown } | null;
  version?: unknown;
  title?: unknown;
  members?: unknown;
  turn?: unknown;
}

const cacheRefresco = new WeakMap<object, string>();

function estable(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(estable);
  if (valor && typeof valor === 'object') {
    const salida: Record<string, unknown> = {};
    for (const clave of Object.keys(valor as Record<string, unknown>).sort()) {
      salida[clave] = estable((valor as Record<string, unknown>)[clave]);
    }
    return salida;
  }
  return valor;
}

/**
 * Cambia solo si cambian diario, capítulos, cuentas o el lugar de la vista.
 * Se calcula una vez por objeto de vista.
 */
export function claveRefresco(vista: VistaRefresco | null | undefined): string {
  if (!vista) return '';
  const guardada = cacheRefresco.get(vista);
  if (guardada !== undefined) return guardada;
  const clave = JSON.stringify(
    estable([
      vista.journal ?? [],
      vista.chapters ?? [],
      vista.chapter ?? null,
      vista.countdowns ?? [],
      vista.scene?.place ?? '',
    ]),
  );
  cacheRefresco.set(vista, clave);
  return clave;
}
