import type { JournalEntry } from '../shared/types.ts';
import { arte } from '../gm/context.ts';
import { mapPlaceholder, npcPlaceholder } from '@/lib/placeholders';

type Lamina = { key: string; path: string };

function normalizar(texto: string): string[] {
  return (
    texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  );
}

function raices(palabra: string): Set<string> {
  const out = new Set<string>();
  const agregar = (valor: string): void => {
    if (valor.length < 3) return;
    out.add(valor);
    if (/[aeo]$/.test(valor)) out.add(valor.slice(0, -1));
  };
  const base = palabra.endsWith('s') ? palabra.slice(0, -1) : palabra;
  for (const candidata of [palabra, base]) {
    agregar(candidata);
    if (candidata.endsWith('es')) agregar(candidata.slice(0, -2));
    if (candidata.endsWith('isa')) agregar(`${candidata.slice(0, -3)}e`);
  }
  return out;
}

function buscar(lista: readonly Lamina[], texto: string): Lamina | null {
  const palabras = normalizar(texto);
  if (palabras.length === 0) return null;
  const raicesTexto = palabras.map(raices);
  let mejor: { lamina: Lamina; largo: number; pos: number } | null = null;
  for (const lamina of lista) {
    const palabrasClave = normalizar(lamina.key);
    const filtradas =
      palabrasClave.length > 1
        ? palabrasClave.filter((palabra) => palabra.length > 3)
        : palabrasClave;
    const requeridas = filtradas.length > 0 ? filtradas : palabrasClave;
    let pos = Infinity;
    let completa = true;
    for (const [indice, palabra] of requeridas.entries()) {
      const raiz = raices(palabra);
      const encontrada = raicesTexto.findIndex((candidata) =>
        [...raiz].some((valor) => candidata.has(valor)),
      );
      if (encontrada < 0) {
        completa = false;
        break;
      }
      if (indice === 0) pos = encontrada;
    }
    if (!completa) continue;
    const largo = palabrasClave.join(' ').length;
    if (!mejor || largo > mejor.largo || (largo === mejor.largo && pos < mejor.pos)) {
      mejor = { lamina, largo, pos };
    }
  }
  return mejor?.lamina ?? null;
}

export function laminaDePersona(
  entry: Pick<JournalEntry, 'title' | 'role' | 'portrait'>,
): string {
  if (entry.portrait) return entry.portrait;
  const lamina = buscar(arte().pnj, entry.role ?? '');
  if (lamina) return lamina.path;
  return npcPlaceholder('', entry.title);
}

export function laminaDeLugar(
  entry: Pick<JournalEntry, 'title' | 'text' | 'portrait'>,
): string {
  if (entry.portrait) return entry.portrait;
  const porTitulo = buscar(arte().escenas, entry.title);
  if (porTitulo) return porTitulo.path;
  const porTexto = buscar(arte().escenas, entry.text ?? '');
  if (porTexto) return porTexto.path;
  return mapPlaceholder({}, entry.title);
}
