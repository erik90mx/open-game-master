// idiomas: no en este archivo
// Cómo se llama cada grado de trato y con qué palabras puede pedirlo el DJ.
import type { BondTier } from './types.ts';
import { BOND_TIERS } from './types.ts';

export const NOMBRE_TRATO: Record<BondTier, string> = {
  hostile: 'hostil',
  disliked: 'antipatía',
  wary: 'recelo',
  neutral: 'neutral',
  cordial: 'cordial',
  friendly: 'amistad',
  close: 'confianza',
  devoted: 'devoción',
};

const OTRAS_PALABRAS: Record<BondTier, string> = {
  hostile: 'hostilidad enemigo enemiga enemistad odio',
  disliked: 'antipático antipática aversión desagrado disgusto',
  wary: 'receloso recelosa desconfianza cautela cauteloso cautelosa',
  neutral: 'indiferente indiferencia',
  cordial: 'cordialidad amable amabilidad respeto',
  friendly: 'amigo amiga amistoso amistosa simpatía',
  close: 'cercano cercana cercanía íntimo íntima cariño',
  devoted: 'devoto devota lealtad leal amor',
};

const llano = (texto: string): string =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const POR_PALABRA = new Map<string, BondTier>(
  BOND_TIERS.flatMap((grado) =>
    [grado, NOMBRE_TRATO[grado], ...OTRAS_PALABRAS[grado].split(' ')].map(
      (palabra): [string, BondTier] => [llano(palabra), grado],
    ),
  ),
);

/** Grado que nombra un texto, o null si no es ninguno. */
export function tratoDe(texto: unknown): BondTier | null {
  return typeof texto === 'string' ? (POR_PALABRA.get(llano(texto)) ?? null) : null;
}
