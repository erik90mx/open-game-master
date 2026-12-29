// Una frase en español, en el idioma del catálogo. Puro: lo usan la web, el servidor y las pruebas.
import { etiquetaDe, type Idioma } from './idioma.ts';

/** Frase que cambia con un número (ruso): una forma por categoría del valor `{n}`. */
export type Formas = { n: number } & Partial<Record<Intl.LDMLPluralRule, string>>;
export type Frases = Record<string, string | Formas>;

/**
 * `mesa`: lo que escriben el motor de reglas, el servidor y el DJ; también llega ya armado
 * ("Kael marca 2 de Estrés.") y `lineas.ts` lo reconoce. `web`: lo que solo dicen las pantallas.
 */
export interface Catalogo {
  mesa: Frases;
  web: Frases;
}
export const SIN_CATALOGO: Catalogo = { mesa: {}, web: {} };

const reglas = new Map<Idioma, Intl.PluralRules>();

function forma(formas: Formas, idioma: Idioma, valores: readonly unknown[]): string | undefined {
  let regla = reglas.get(idioma);
  if (!regla) reglas.set(idioma, (regla = new Intl.PluralRules(idioma)));
  return formas[regla.select(Number(valores[formas.n]))] ?? formas.other ?? formas.many;
}

/** `{0}`, `{1}`… son los valores, en el orden en que aparecen en la frase en español. */
export function rellena(texto: string, valores: readonly unknown[] = []): string {
  if (valores.length === 0) return texto;
  return texto.replace(/\{(\d+)\}/g, (hueco, i: string) => (Number(i) < valores.length ? String(valores[Number(i)]) : hueco));
}

/** La frase traducida, todavía con sus huecos; sin traducción, la misma clave. */
export function plantilla(clave: string, catalogo: Catalogo, idioma: Idioma, valores: readonly unknown[] = []): string {
  const hallada = Object.hasOwn(catalogo.web, clave)
    ? catalogo.web[clave]
    : Object.hasOwn(catalogo.mesa, clave)
      ? catalogo.mesa[clave]
      : undefined;
  if (hallada === undefined) return clave;
  return typeof hallada === 'string' ? hallada : (forma(hallada, idioma, valores) ?? clave);
}

/** «a, b y c» o «a, b o c», como se escribe en cada idioma. */
export function enLista(valores: readonly string[], idioma: Idioma, tipo: 'y' | 'o' = 'y'): string {
  if (idioma === 'es') {
    // Igual que siempre, sin la «e» ni la «u» que pondría Intl.
    return valores.length < 2 ? (valores[0] ?? '') : `${valores.slice(0, -1).join(', ')} ${tipo} ${valores.at(-1)}`;
  }
  return new Intl.ListFormat(etiquetaDe(idioma), { type: tipo === 'y' ? 'conjunction' : 'disjunction' }).format(valores);
}
