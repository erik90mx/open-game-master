// Las tarjetas de compartir devuelven lo mismo que reciben: aquí solo se comparte texto.
type Entrada = Record<string, unknown>;

export function chapterCard<T extends Entrada>(input: T): T {
  return input;
}

export function mapCard<T extends Entrada>(input: T): T {
  return input;
}

export function passageCard<T extends Entrada>(input: T): T {
  return input;
}

export const pictureCard = passageCard;

export function isGeneratedPicture(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.startsWith('/generated/');
}

export function capitalized(text: string): string {
  const first = Array.from(text)[0] ?? '';
  return first ? first.toUpperCase() + text.slice(first.length) : text;
}

export function plainPassage(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function hookOf(text: string | null | undefined, max = 220): string {
  const plain = (text ?? '').replace(/\s+/g, ' ').trim();
  if (plain.length <= max) return plain;
  return `${plain.slice(0, max).replace(/\s+\S*$/, '')}…`;
}
