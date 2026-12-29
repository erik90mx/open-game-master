// idiomas: no en este archivo
// El idioma de la historia: el DJ recibe sus instrucciones en español, pero narra en el idioma de la partida.
import { readFileSync } from 'node:fs';
import { NOMBRE_IDIOMA, type Idioma } from '../idiomas/idioma.ts';

interface Glosario {
  notas?: string;
  terminos?: Record<string, string>;
}

const PALABRAS_JUEGO: readonly string[] = [
  'Hope',
  'Fear',
  'Stress',
  'Hit Point',
  'Armor Slot',
  'Evasion',
  'damage threshold',
  'critical success',
  'Difficulty',
  'advantage',
  'disadvantage',
  'Experience',
  'Agility',
  'Strength',
  'Finesse',
  'Instinct',
  'Presence',
  'Knowledge',
  'Melee',
  'Very Close',
  'Close',
  'Far',
  'Very Far',
  'Vulnerable',
  'Restrained',
  'Hidden',
  'Cloaked',
  'short rest',
  'long rest',
  'rest',
];

function leerGlosario(ruta: URL): Glosario {
  try {
    const raw = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const obj = raw as Glosario;
    return {
      notas: typeof obj.notas === 'string' ? obj.notas : '',
      terminos:
        obj.terminos && typeof obj.terminos === 'object' && !Array.isArray(obj.terminos)
          ? obj.terminos
          : {},
    };
  } catch {
    return {};
  }
}

let espanol: Glosario | null = null;

function glosarioEspanol(): Glosario {
  if (!espanol) {
    espanol = leerGlosario(new URL('../../content/glosario.json', import.meta.url));
  }
  return espanol;
}

const glosarios = new Map<Idioma, Glosario>();

function glosarioDe(idioma: Idioma): Glosario {
  let hecho = glosarios.get(idioma);
  if (!hecho) {
    hecho = leerGlosario(new URL(`../../content/glosarios/${idioma}.json`, import.meta.url));
    glosarios.set(idioma, hecho);
  }
  return hecho;
}

function palabrasDe(idioma: Idioma): string[] {
  const base = glosarioEspanol().terminos ?? {};
  const destino = glosarioDe(idioma).terminos ?? {};
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const ingles of PALABRAS_JUEGO) {
    const palabra = base[ingles];
    const traduccion = destino[ingles];
    if (!palabra || !traduccion || seen.has(palabra)) continue;
    seen.add(palabra);
    lines.push(`- ${palabra} = ${traduccion}`);
  }
  return lines;
}

/** Cómo se escribe un diálogo en cada idioma: sin esto el DJ copia la raya española. */
const DIALOGO: Record<Exclude<Idioma, 'es'>, string> = {
  en: '"Run!" Kael shouts. "They\'re coming."',
  fr: '— Cours ! crie Kael. Ils arrivent.',
  de: '„Lauf!“, ruft Kael. „Sie kommen.“',
  zh: '“快跑！”凯尔喊道，“他们来了。”',
  tr: '“Koş!” diye bağırır Kael. “Geliyorlar.”',
  ru: '— Беги! — кричит Каэль. — Они идут.',
};

const bloques = new Map<Idioma, string>();
const recordatorios = new Map<Idioma, string>();

export function idiomaDeCampana(campaign: { language?: Idioma }): Idioma {
  return campaign.language ?? 'es';
}

/** La frase para pedir nombres de PNJ con la escritura del idioma; null si la lista sirve. */
export function nombresPropios(idioma: Idioma): string | null {
  if (idioma === 'zh') {
    return 'escríbelos en chino simplificado con la escritura china (caracteres chinos; no uses nombres en alfabeto latino).';
  }
  if (idioma === 'ru') {
    return 'escríbelos en ruso con la escritura rusa (alfabeto cirílico; no uses nombres en alfabeto latino).';
  }
  return null;
}

/** Instrucciones para narrar en el idioma de la partida. Vacío en español. */
export function bloqueIdioma(idioma: Idioma): string {
  if (idioma === 'es') return '';
  const cached = bloques.get(idioma);
  if (cached !== undefined) return cached;
  const nombre = NOMBRE_IDIOMA[idioma];
  const glosario = glosarioDe(idioma);
  const notas = (glosario.notas ?? '').trim();
  const lines = [
    `# Idioma de la historia`,
    `Estas instrucciones están en español, pero la historia va en ${nombre}. Todo lo que llega a los jugadores (narración, diálogos, preguntas, títulos, lugares, PNJ, misiones, notas, cuentas atrás, textos de las herramientas y sugerencias) se escribe en ${nombre} y solo en ese idioma, de forma natural y sin calcar el español.`,
    `Al jugador se le habla como dicen las notas del glosario de ${nombre}:`,
    notas,
    `Los diálogos llevan siempre la puntuación del ${nombre}, no la raya con verbo pegado del español${idioma === 'fr' || idioma === 'ru' ? '' : ' ni ninguna raya (—) antes de las comillas'}. Así: ${DIALOGO[idioma]}`,
    `Las claves, ids y valores fijos de las herramientas no se traducen.`,
    `Las líneas [Mesa], [Tirada] y [Escena] llegan en español porque son del programa: se entienden y no se copian.`,
    `Lo que estas instrucciones digan del español (tuteo, regionalismos, muletillas, ejemplos) vale como intención, no como texto.`,
    '',
    `Palabras del juego:`,
    ...palabrasDe(idioma),
  ];
  const bloque = lines.join('\n');
  bloques.set(idioma, bloque);
  return bloque;
}

/** Recordatorio de una línea para el final de cada mensaje. Vacío en español. */
export function recordatorioIdioma(idioma: Idioma): string {
  if (idioma === 'es') return '';
  const cached = recordatorios.get(idioma);
  if (cached !== undefined) return cached;
  const recordatorio = `Recuerda: narra y escribe todo lo que llega a los jugadores en ${NOMBRE_IDIOMA[idioma]} y solo en ese idioma, natural y sin calcar el español; las líneas [Mesa], [Tirada] y [Escena] se entienden y no se copian.`;
  recordatorios.set(idioma, recordatorio);
  return recordatorio;
}
