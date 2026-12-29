// Nombres en español de los valores del motor, sin iconos ni colores.
import type {
  AdversaryType,
  CardDef,
  DamageType,
  Domain,
  DualityOutcome,
  EnvironmentType,
  Range,
  Tier,
  Trait,
} from './types.ts';

export const NOMBRE_RASGO: Record<Trait, string> = {
  agility: 'Agilidad',
  strength: 'Fuerza',
  finesse: 'Destreza',
  instinct: 'Instinto',
  presence: 'Presencia',
  knowledge: 'Conocimiento',
};

export const EJEMPLOS_RASGO: Record<Trait, string> = {
  agility: 'Correr, esquivar, saltar, trepar',
  strength: 'Cargar, empujar, golpear, levantar',
  finesse: 'Colarte, ocultarte, maniobrar con precisión',
  instinct: 'Observar, rastrear, percibir, reaccionar',
  presence: 'Convencer, intimidar, inspirar, mandar',
  knowledge: 'Recordar, analizar, descifrar, invocar',
};

// idiomas: textos
export const NOMBRE_DISTANCIA: Record<Range | 'self', string> = {
  melee: 'cuerpo a cuerpo',
  veryClose: 'muy cerca',
  close: 'cerca',
  far: 'lejos',
  veryFar: 'muy lejos',
  self: 'ti mismo',
};

export const NOMBRE_DOMINIO: Record<Domain, string> = {
  arcana: 'Arcano',
  blade: 'Hoja',
  bone: 'Hueso',
  codex: 'Códice',
  dread: 'Pavor',
  grace: 'Gracia',
  midnight: 'Medianoche',
  sage: 'Salvia',
  splendor: 'Esplendor',
  valor: 'Valor',
};

// idiomas: textos
export const NOMBRE_DANO: Record<DamageType, string> = {
  physical: 'físico',
  magical: 'mágico',
};

// idiomas: textos
export const NOMBRE_RESULTADO: Record<DualityOutcome, string> = {
  crit: 'crítico',
  successHope: 'éxito con Esperanza',
  successFear: 'éxito con Miedo',
  failHope: 'fallo con Esperanza',
  failFear: 'fallo con Miedo',
  success: 'éxito',
  fail: 'fallo',
};

export const NOMBRE_RANGO: Record<Tier, string> = {
  1: 'Rango 1',
  2: 'Rango 2',
  3: 'Rango 3',
  4: 'Rango 4',
};

export const NOMBRE_TIPO_CARTA: Record<CardDef['type'], string> = {
  ability: 'Habilidad',
  spell: 'Hechizo',
  grimoire: 'Grimorio',
};

export const NOMBRE_TIPO_ADVERSARIO: Record<AdversaryType, string> = {
  bruiser: 'Bruto',
  horde: 'Horda',
  leader: 'Líder',
  minion: 'Esbirro',
  ranged: 'Tirador',
  skulk: 'Acechador',
  social: 'Social',
  solo: 'Solitario',
  standard: 'Estándar',
  support: 'Apoyo',
  colossus: 'Coloso',
};

export const NOMBRE_TIPO_ENTORNO: Record<EnvironmentType, string> = {
  exploration: 'Exploración',
  social: 'Social',
  traversal: 'Travesía',
  event: 'Evento',
};
