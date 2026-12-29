// idiomas: no en este archivo
import type { Idioma } from '../idiomas/idioma.ts';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/gu;

const TOOL_NAMES = [
  'pedir_tirada',
  'atacar',
  'usar_rasgo',
  'iniciar_combate',
  'activar_adversario',
  'ataque_en_grupo',
  'mover',
  'terminar_combate',
  'danar',
  'ajustar',
  'condicion',
  'gastar_miedo',
  'cuenta_regresiva',
  'escena',
  'dar',
  'anotar',
  'ofrecer_descanso',
  'subir_nivel',
  'cerrar_capitulo',
  'buscar_adversarios',
  'sugerir',
  'entregar_personaje',
  'entregar_plan',
];

function findBlockEnd(text: string, start: number, open: string, close: string): number | null {
  let depth = 1;
  let inString = false;
  let escaped = false;
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return null;
}

function removeBlocks(text: string, open: string, close: string, partial: boolean): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === open) {
      const end = findBlockEnd(text, i, open, close);
      if (end !== null) {
        i = end + 1;
        continue;
      }
      if (partial) return out;
      // En el texto final un delimitador sin cerrar no borra lo que sigue.
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function acomodarLinea(line: string, idioma: Idioma): string {
  let out = line.replace(/[ \t]+/g, ' ');
  out =
    idioma === 'fr'
      ? out.replace(/ +([,.])/g, '$1')
      : out.replace(/ +([,.;:!?])/g, '$1');
  return out.trim();
}

export function cleanProse(
  text: string,
  options: { partial?: boolean; idioma?: Idioma } = {},
): string {
  if (typeof text !== 'string') return '';
  const partial = Boolean(options.partial);
  const idioma = options.idioma ?? 'es';
  const es = idioma === 'es';
  let out = text.replace(/\r\n?/g, '\n');

  // Bloques de código y etiquetas.
  out = out.replace(/```[\s\S]*?```/g, ' ');
  out = out.replace(/<[^>\n]*>/g, ' ');
  out = out.replace(/\[\/?(?:tool_call|tool|function|assistant|system)[^\]]*\]/giu, ' ');

  // Bloques de mesa: se quita la cabecera [MESA …] y las líneas de tabla que la siguen.
  const keptLines: string[] = [];
  let afterMesa = false;
  const tableLine =
    /^\s*(?:PV|Estrés|Estres|Esperanza|Armadura|Evasión|Evasion|umbrales|Capítulo|Capitulo|Sesión|Sesion|Miedo|Foco|Activaciones|Escena|Adversario|Entorno|Cuentas|Nombres)\b/i;
  for (const line of out.split('\n')) {
    if (/^\s*\[MESA/i.test(line)) {
      afterMesa = true;
      continue;
    }
    if (es && afterMesa && tableLine.test(line)) continue;
    afterMesa = false;
    keptLines.push(line.replace(/\[MESA[^\]]*\]/giu, ' '));
  }
  out = keptLines.join('\n');

  // Llamadas a herramientas escritas como texto.
  const names = TOOL_NAMES.join('|');
  out = out.replace(new RegExp(`\\b(?:functions\\.)?(?:${names})\\([^)]*\\)`, 'giu'), ' ');
  out = out.replace(/\b(?:functions\.)?[a-z_][a-z0-9_]*\s*\(\s*\{[\s\S]*?\}\s*\)/giu, ' ');

  // JSON y otros bloques entre llaves o corchetes.
  out = removeBlocks(out, '{', '}', partial);
  out = removeBlocks(out, '[', ']', partial);
  out = out.replace(/\{\s*"[^"]+"\s*:[\s\S]*$/gu, ' ');

  // Restos de razonamiento o caracteres asiáticos (salvo cuando la historia va en chino).
  out = out.replace(/\b(?:reasoning|reasoning_content|analysis)\s*:\s*[^\n]*/giu, ' ');
  if (idioma !== 'zh') out = out.replace(CJK, '');

  out = out
    .split('\n')
    .map((rawLine) => {
      let line = acomodarLinea(rawLine, idioma);
      if (!es) {
        line = acomodarLinea(tidyAsterisks(line), idioma);
      }
      return line;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

  return out;
}

interface WordToken {
  raw: string;
  key: string;
}

const TRAITS = ['agilidad', 'fuerza', 'destreza', 'instinto', 'presencia', 'conocimiento'];
const TRAIT_SET = new Set<string>(TRAITS);
const RULE1_VERBS = new Set(['tira', 'tiren', 'tires', 'tirar']);
const RULE1_SHORT = new Set([
  'con',
  'los',
  'las',
  'dos',
  'todos',
  'ambos',
  'una',
  'de',
  'por',
  'tu',
  'su',
  'tambien',
  'ahora',
]);
const RULE2_VERBS = new Set([
  'haz',
  'hazme',
  'hagan',
  'haces',
  'necesito',
  'pido',
  'quiero',
  'requiere',
  'exige',
  'toca',
]);
const CONDITION_BLOCKERS = new Set(['tu', 'su', 'la', 'esa', 'esta', 'aquella', 'cada']);

function wordsIn(text: string): WordToken[] {
  const out: WordToken[] = [];
  const wordPattern =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+/gu;
  for (const match of text.matchAll(wordPattern)) {
    const raw = match[0];
    out.push({
      raw,
      key: raw
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase(),
    });
  }
  return out;
}

function isCapitalized(raw: string): boolean {
  return /^\p{Lu}/u.test(raw);
}

function asksRoll(phrase: string): boolean {
  const tokens = wordsIn(phrase);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (RULE1_VERBS.has(token.key)) {
      let j = i + 1;
      let between = 0;
      while (j < tokens.length && between < 3 && RULE1_SHORT.has(tokens[j]!.key)) {
        j += 1;
        between += 1;
      }
      const next = tokens[j];
      if (next && isCapitalized(next.raw) && TRAIT_SET.has(next.key)) return true;
    }
    if (RULE2_VERBS.has(token.key)) {
      for (let j = i + 1; j + 2 < tokens.length && j + 2 <= i + 4; j += 1) {
        const word = tokens[j]!;
        if (
          (word.key === 'prueba' || word.key === 'chequeo') &&
          tokens[j + 1]?.key === 'de' &&
          tokens[j + 2] &&
          TRAIT_SET.has(tokens[j + 2]!.key)
        ) {
          return true;
        }
      }
    }
    if (
      token.key === 'tirada' &&
      tokens[i + 1]?.key === 'de' &&
      tokens[i + 2] &&
      TRAIT_SET.has(tokens[i + 2]!.key)
    ) {
      const prev = tokens[i - 1];
      if (!prev || !CONDITION_BLOCKERS.has(prev.key)) return true;
    }
    if (
      isCapitalized(token.raw) &&
      TRAIT_SET.has(token.key) &&
      tokens[i + 1]?.key === 'dificultad' &&
      tokens[i + 2] &&
      /^\d+$/u.test(tokens[i + 2]!.raw)
    ) {
      return true;
    }
  }
  return false;
}

function splitPhrases(line: string): string[] {
  const phrases: string[] = [];
  let start = 0;
  const re = /[.!?…]+[*»”"')\]]*(?=\s|$)/gu;
  for (const match of line.matchAll(re)) {
    const end = (match.index ?? 0) + match[0].length;
    phrases.push(line.slice(start, end));
    start = end;
  }
  if (start < line.length) phrases.push(line.slice(start));
  if (phrases.length === 0) phrases.push(line);
  return phrases;
}

function preservedBeforeColon(phrase: string): string | null {
  const colons: number[] = [];
  for (let i = 0; i < phrase.length; i += 1) {
    if (phrase[i] === ':') colons.push(i);
  }
  for (let k = colons.length - 1; k >= 0; k -= 1) {
    const index = colons[k]!;
    if (!asksRoll(phrase.slice(index + 1))) continue;
    const prefix = phrase.slice(0, index).trim();
    if (!prefix) return null;
    const words = wordsIn(prefix);
    if (words.length < 4) return null;
    if (words.some((word) => word.key === 'dado' || word.key === 'dados')) return null;
    return /[.!?…]$/u.test(prefix) ? prefix : `${prefix}.`;
  }
  return null;
}

function tidyAsterisks(line: string): string {
  let out = line.replace(/\*\*\s*\*\*/gu, ' ');
  out = out.replace(/(^|\s)\*{1,2}(?=\s|$)/gu, ' ');
  const doubles = out.match(/\*\*/gu)?.length ?? 0;
  if (doubles % 2 === 1) {
    const last = out.lastIndexOf('**');
    if (last >= 0) out = `${out.slice(0, last)}${out.slice(last + 2)}`;
  }
  const singles = out.replace(/\*\*/gu, '').match(/\*/gu)?.length ?? 0;
  if (singles % 2 === 1) {
    const last = out.lastIndexOf('*');
    if (last >= 0) out = `${out.slice(0, last)}${out.slice(last + 1)}`;
  }
  return out;
}

export function spokenRoll(
  text: string,
): { text: string; asked: boolean; phrases: string[] } {
  if (typeof text !== 'string') return { text: '', asked: false, phrases: [] };
  let asked = false;
  const removedPhrases: string[] = [];
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
  const keptLines: string[] = [];
  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      keptLines.push('');
      continue;
    }
    const phrases = splitPhrases(rawLine);
    const kept: string[] = [];
    let changed = false;
    for (const phrase of phrases) {
      const leading = /^\s*/u.exec(phrase)?.[0] ?? '';
      if (asksRoll(phrase)) {
        asked = true;
        changed = true;
        const cleanPhrase = phrase.replace(/\*/gu, '').replace(/\s+/g, ' ').trim();
        if (cleanPhrase) removedPhrases.push(cleanPhrase);
        const preserved = preservedBeforeColon(phrase);
        if (preserved) kept.push(`${leading}${preserved}`);
      } else {
        kept.push(phrase);
      }
    }
    let outLine = kept.join('');
    if (changed) {
      outLine = tidyAsterisks(outLine)
        .replace(/[ \t]+/g, ' ')
        .replace(/ +([,.;:!?])/gu, '$1')
        .replace(/^[;,:]\s*/u, '')
        .trim();
    } else {
      outLine = outLine.trim();
    }
    if (outLine) keptLines.push(outLine);
  }
  const out = keptLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return { text: out, asked, phrases: removedPhrases };
}

function containsWordSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (haystack[start + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function dropEcho(text: string, input: string): string {
  if (typeof text !== 'string' || typeof input !== 'string' || !text.trim() || !input.trim()) {
    return text;
  }
  const inputWords = wordsIn(input).map((token) => token.key);
  if (inputWords.length < 8) return text;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  let dropped = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const echo = (() => {
      if (!trimmed) return false;
      if (!/^(?:[-\u2010-\u2015\u2212]|["'\u201c\u201d\u2018\u2019\u00ab\u00bb]|;)/u.test(trimmed)) {
        return false;
      }
      const words = wordsIn(trimmed).map((token) => token.key);
      if (words.length < 8) return false;
      return containsWordSequence(inputWords, words);
    })();
    if (echo) {
      dropped = true;
      continue;
    }
    kept.push(line);
  }
  if (!dropped) return text;
  const result = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
  if (!result.trim()) return text;
  return result;
}
