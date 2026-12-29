// idiomas: no en este archivo
const STOPWORDS = new Set([
  // Artículos y determinantes
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'lo', 'al', 'del',
  'este', 'esta', 'estos', 'estas', 'ese', 'esa', 'esos', 'esas',
  'aquel', 'aquella', 'aquellos', 'aquellas', 'mi', 'mis', 'tu', 'tus',
  'su', 'sus', 'nuestro', 'nuestra', 'nuestros', 'nuestras',
  // Preposiciones
  'a', 'ante', 'bajo', 'con', 'contra', 'de', 'desde', 'durante', 'en',
  'entre', 'hacia', 'hasta', 'mediante', 'para', 'por', 'segun', 'sin',
  'sobre', 'tras',
  // Pronombres y conjunciones átonas
  'yo', 'tu', 'el', 'ella', 'nosotros', 'nosotras', 'vosotros', 'vosotras',
  'ellos', 'ellas', 'ustedes', 'me', 'te', 'se', 'nos', 'os', 'le', 'les',
  'que', 'quien', 'quienes', 'cual', 'cuales', 'mio', 'mia', 'tuyo', 'tuya',
  'suyo', 'suya', 'esto', 'eso', 'aquello', 'algo', 'alguien', 'nada', 'nadie',
  'todo', 'toda', 'todos', 'todas', 'otro', 'otra', 'otros', 'otras',
  // Ser, estar y haber
  'ser', 'soy', 'eres', 'es', 'somos', 'sois', 'son', 'era', 'eras',
  'eramos', 'eran', 'fui', 'fuiste', 'fue', 'fuimos', 'fuisteis', 'fueron',
  'sea', 'seas', 'seamos', 'seais', 'sean', 'sido', 'siendo',
  'estar', 'estoy', 'estas', 'esta', 'estamos', 'estais', 'estan',
  'estaba', 'estabas', 'estabamos', 'estabais', 'estaban', 'estuve',
  'estuviste', 'estuvo', 'estuvimos', 'estuvisteis', 'estuvieron',
  'este', 'estes', 'estemos', 'esteis', 'esten', 'estado', 'estando',
  'haber', 'he', 'has', 'ha', 'hemos', 'habeis', 'han', 'habia', 'habias',
  'habiamos', 'habiais', 'habian', 'hube', 'hubiste', 'hubo', 'hubimos',
  'hubisteis', 'hubieron', 'haya', 'hayas', 'hayamos', 'hayais', 'hayan',
  'hay', 'habido', 'habiendo', 'habra', 'habran', 'habria', 'habrian',
  'hubiera', 'hubieran', 'hubiese', 'hubiesen',
  'sera', 'seran', 'seria', 'serian', 'fuese', 'fuesen', 'fuera', 'fueran',
  'seria', 'serian', 'estara', 'estaran', 'estaria', 'estarian',
  'estuviera', 'estuvieran', 'estuviese', 'estuviesen', 'este', 'esteis',
]);

interface Word {
  raw: string;
  norm: string;
  start: number;
  end: number;
}

function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  const re = /[\p{L}\p{N}]+/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = match[0];
    const norm = raw
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase();
    out.push({ raw, norm, start: match.index, end: match.index + raw.length });
  }
  return out;
}

function normTokens(text: string): string[] {
  return wordsOf(text).map((word) => word.norm);
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let ok = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

interface Candidate {
  tokens: string[];
  count: number;
  lastText: number;
  lastStart: number;
  lastEnd: number;
  length: number;
}

function isUseful(tokens: string[], ignored: string[][]): boolean {
  if (tokens.length === 0) return false;
  if (tokens.every((token) => STOPWORDS.has(token))) return false;
  if (ignored.some((name) => containsSequence(tokens, name))) return false;
  return true;
}

export function repeated(texts: string[], ignore: string[]): string[] {
  const recent = texts.slice(-12);
  if (recent.length < 3) return [];
  const ignored = ignore.map((name) => normTokens(name)).filter((tokens) => tokens.length > 0);
  const words = recent.map((text) => wordsOf(text));
  const normalized = words.map((list) => list.map((word) => word.norm));
  const candidates = new Map<string, Candidate>();

  const offer = (
    tokens: string[],
    textIndex: number,
    startToken: number,
    endToken: number,
  ): void => {
    if (!isUseful(tokens, ignored)) return;
    const key = `${tokens.length}:${tokens.join(' ')}`;
    const existing = candidates.get(key);
    if (existing) {
      existing.count += 1;
      if (textIndex >= existing.lastText) {
        existing.lastText = textIndex;
        existing.lastStart = startToken;
        existing.lastEnd = endToken;
      }
    } else {
      candidates.set(key, {
        tokens: [...tokens],
        count: 1,
        lastText: textIndex,
        lastStart: startToken,
        lastEnd: endToken,
        length: tokens.length,
      });
    }
  };

  for (let messageIndex = 0; messageIndex < normalized.length; messageIndex += 1) {
    const tokens = normalized[messageIndex]!;
    for (let size = 3; size <= 7; size += 1) {
      if (tokens.length < size) break;
      const seen = new Set<string>();
      for (let start = 0; start + size <= tokens.length; start += 1) {
        const slice = tokens.slice(start, start + size);
        const key = slice.join(' ');
        if (seen.has(key)) continue;
        seen.add(key);
        offer(slice, messageIndex, start, start + size - 1);
      }
    }
  }

  // Arranque repetido: tres de las últimas seis narraciones empiezan igual.
  const lastSixStart = Math.max(0, normalized.length - 6);
  const openings = new Map<string, { count: number; textIndex: number }>();
  for (let messageIndex = lastSixStart; messageIndex < normalized.length; messageIndex += 1) {
    const tokens = normalized[messageIndex]!;
    if (tokens.length < 2) continue;
    const key = `${tokens[0]} ${tokens[1]}`;
    const current = openings.get(key) ?? { count: 0, textIndex: messageIndex };
    current.count += 1;
    current.textIndex = messageIndex;
    openings.set(key, current);
  }
  for (const [key, info] of openings) {
    if (info.count < 3) continue;
    const [first, second] = key.split(' ');
    const tokens = [first!, second!];
    if (!isUseful(tokens, ignored)) continue;
    const candidateKey = `${tokens.length}:${tokens.join(' ')}`;
    const existing = candidates.get(candidateKey);
    if (existing) {
      existing.count = Math.max(existing.count, info.count);
      if (info.textIndex >= existing.lastText) {
        existing.lastText = info.textIndex;
        existing.lastStart = 0;
        existing.lastEnd = 1;
      }
    } else {
      candidates.set(candidateKey, {
        tokens,
        count: info.count,
        lastText: info.textIndex,
        lastStart: 0,
        lastEnd: 1,
        length: 2,
      });
    }
  }

  const valid = [...candidates.values()].filter((candidate) => candidate.count >= 3);
  // Si una frase está contenida en otra más larga, se queda la más larga.
  valid.sort((a, b) => b.length - a.length || b.count - a.count);
  const kept: Candidate[] = [];
  for (const candidate of valid) {
    if (kept.some((entry) => containsSequence(entry.tokens, candidate.tokens))) continue;
    kept.push(candidate);
  }
  kept.sort((a, b) => b.count - a.count || b.length - a.length || b.lastText - a.lastText);

  return kept.slice(0, 4).map((candidate) => {
    const list = words[candidate.lastText]!;
    const first = list[candidate.lastStart];
    const last = list[candidate.lastEnd];
    if (!first || !last) return candidate.tokens.join(' ');
    return recent[candidate.lastText]!.slice(first.start, last.end);
  });
}
