// Textos de la interfaz: turnos, fechas relativas y listas de nombres.
import type { CampaignCard, CampaignStatus, CampaignView, TurnState } from '../shared/types.ts';
import { IDIOMA } from '../idiomas/cliente.ts';
import { etiquetaDe } from '../idiomas/idioma.ts';
import { enLista } from '../idiomas/texto.ts';

export interface TurnLabelCard {
  status?: CampaignStatus | string;
  turn?: Pick<TurnState, 'spotlight' | 'status'> | null;
  members?: readonly unknown[];
  isOwner?: boolean;
}

/** Etiqueta breve de en qué punto está una partida o de quién es el turno. */
export function turnLabel(card: TurnLabelCard | CampaignCard | CampaignView | null | undefined): string {
  if (!card) return 'Sin partida';
  const turn = 'turn' in card ? card.turn : null;
  const status = card.status;

  if (status === 'lobby') return 'En la sala';
  if (status === 'preparing') return 'El DJ prepara la historia';
  if (status === 'finished') return 'Partida terminada';
  if (turn?.status === 'error') return 'Narración en pausa';
  if ('pending' in card && card.pending) {
    const { type, characterName } = card.pending;
    if (type === 'rest') return 'Descanso en curso';
    if (!characterName) return 'Respuesta pendiente';
    if (type === 'roll') return `${characterName} tiene que tirar`;
    if (type === 'damage') return `${characterName} tiene que defenderse`;
    return `${characterName} debe elegir su movimiento de muerte`;
  }
  if (turn?.status === 'thinking' || turn?.status === 'writing') return 'El DJ está narrando';
  if (status === 'playing') {
    if (turn?.spotlight === 'gm') return 'Turno del DJ';
    if (turn?.spotlight === 'players') return 'Turno de los jugadores';
    return 'En curso';
  }
  return 'En curso';
}

function aFecha(valor: string | number | Date): Date | null {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

const ETIQUETA_FECHAS = IDIOMA === 'es' ? 'es-MX' : etiquetaDe(IDIOMA);

function fechaCorta(fecha: Date, base: Date): string {
  const otroAnio = fecha.getFullYear() !== base.getFullYear();
  return new Intl.DateTimeFormat(ETIQUETA_FECHAS, {
    day: 'numeric',
    month: 'short',
    ...(otroAnio ? { year: 'numeric' } : {}),
  }).format(fecha);
}

function relativa(cantidad: number, unidad: 'minute' | 'hour' | 'day'): string {
  const numeric = unidad === 'day' && Math.abs(cantidad) === 1 ? 'auto' : 'always';
  return new Intl.RelativeTimeFormat(ETIQUETA_FECHAS, { numeric }).format(cantidad, unidad);
}

/** Hace cuánto pasó algo: "hace un momento", "hace 3 horas", "ayer", "12 dic". */
export function fechaRelativa(
  fecha: string | number | Date,
  ahora: string | number | Date = new Date(),
): string {
  const objetivo = aFecha(fecha);
  const base = aFecha(ahora);
  if (!objetivo || !base) return '';
  const diferencia = base.getTime() - objetivo.getTime();
  const signo = diferencia < 0 ? 1 : -1;
  const segundos = Math.floor(Math.abs(diferencia) / 1000);

  if (segundos < 60) return signo > 0 ? 'en un momento' : 'hace un momento';
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return relativa(signo * minutos, 'minute');
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return relativa(signo * horas, 'hour');
  const dias = Math.floor(horas / 24);
  if (dias < 7) return relativa(signo * dias, 'day');
  return fechaCorta(objetivo, base);
}

/** Une nombres como en una conversación: "Ana, Beto y Caro". */
export function listaNombres(nombres: readonly (string | null | undefined)[]): string {
  const limpios = nombres.map((nombre) => (nombre ?? '').trim()).filter(Boolean);
  return enLista(limpios, IDIOMA);
}

/** "Capítulo 2, nivel 3" */
export function capituloNivel(capitulo: number, nivel: number): string {
  return `Capítulo ${capitulo}, nivel ${nivel}`;
}

/** Línea de datos de la partida destacada: "Capítulo 2, La marea que sube. Nivel 1. Turno de los jugadores." */
export function datosPartida(
  capitulo: { number: number; title?: string | null },
  nivel: number,
  turno: string,
): string {
  const titulo = (capitulo.title ?? '').trim();
  const cabecera = titulo ? `Capítulo ${capitulo.number}, ${titulo}` : `Capítulo ${capitulo.number}`;
  return `${cabecera}. Nivel ${nivel}. ${turno}.`;
}

/** Número de nivel visible de una partida: el más alto del grupo o 1. */
export function nivelDePartida(characters: readonly { character: { level?: number } }[]): number {
  const niveles = characters.map((entrada) => entrada.character.level ?? 1);
  return niveles.length > 0 ? Math.max(...niveles) : 1;
}

/** Deja solo las 6 letras del código, en mayúsculas. */
export function limpiarCodigo(valor: string): string {
  return valor.replace(/[^a-zA-Z]/g, '').slice(0, 6).toUpperCase();
}

export function codigoValido(valor: string): boolean {
  return /^[A-Z]{6}$/.test(valor);
}
