// El idioma de la web: los textos del motor (los mismos de Open Game Master) y la elección
// compartida con 5e. Las frases de nuestras pantallas las traduce la construcción.
import { useSyncExternalStore } from 'react';
import { IDIOMA } from '../idiomas/cliente.ts';
import { esIdioma, type Idioma } from '../idiomas/idioma.ts';
import { installCatalog, interpolate, translate, translatePlural } from '@/lib/i18n/translate';
import { LOCALE_COOKIE } from '@/lib/i18n/locale';
import { readStored, writeStored } from '@/lib/safe-storage';
import ours from './textos.json';

type Vars = Record<string, string | number> & { context?: string };
export type Catalog = {
  messages: Record<string, string>;
  contexts: Record<string, Record<string, string>>;
  plurals: Record<string, string[] | Record<string, string>>;
};

const catalogo: Catalog = { messages: {}, contexts: {}, plurals: {} };
const VACIO: Catalog = { messages: {}, contexts: {}, plurals: {} };

function agregaPropios(): void {
  if (IDIOMA !== 'es') return;
  const propios = ours as Catalog;
  Object.assign(catalogo.messages, propios.messages);
  Object.assign(catalogo.plurals, propios.plurals);
  for (const [clave, contextos] of Object.entries(propios.contexts)) {
    catalogo.contexts[clave] = { ...catalogo.contexts[clave], ...contextos };
  }
}

/** Suma los textos de una página que viajan con ella; los nuestros siguen mandando. */
export function agregaTextos(parte: Catalog): void {
  Object.assign(catalogo.messages, parte.messages);
  Object.assign(catalogo.plurals, parte.plurals);
  for (const [clave, contextos] of Object.entries(parte.contexts)) {
    catalogo.contexts[clave] = { ...catalogo.contexts[clave], ...contextos };
  }
  agregaPropios();
  installCatalog(IDIOMA, catalogo);
}

const sufijo = IDIOMA === 'es' ? '' : `.${IDIOMA}`;
let modulos: Record<string, () => Promise<{ default: Catalog }>> = {};
try {
  modulos = import.meta.glob<{ default: Catalog }>('../web/motor/textos*.gen.json');
} catch {
  // Node sin Vite: los textos se cargan por ruta más abajo.
}

export async function cargaTextos(nombre: string): Promise<Catalog> {
  const cargar = modulos[`../web/motor/${nombre}${sufijo}.gen.json`];
  if (cargar) return (await cargar()).default ?? VACIO;
  try {
    const ruta = new URL(`../web/motor/${nombre}${sufijo}.gen.json`, import.meta.url).href;
    const modulo = (await import(/* @vite-ignore */ ruta, { with: { type: 'json' } })) as {
      default?: Catalog;
    };
    return modulo.default ?? VACIO;
  } catch {
    return VACIO;
  }
}

const generado = await cargaTextos('textos');
agregaTextos(generado);

function traduceMotor(clave: string, vars?: Vars): string {
  if (IDIOMA === 'en') {
    const hallada =
      (vars?.context ? catalogo.contexts[clave]?.[vars.context] : undefined) ?? catalogo.messages[clave];
    if (hallada !== undefined) return interpolate(hallada, vars);
    return translate(IDIOMA, clave, vars);
  }
  return translate(IDIOMA, clave, vars);
}

function traducePluralMotor(
  uno: string,
  otro: string,
  vars: Vars & { count: number },
): string {
  if (IDIOMA === 'en') {
    const formas = catalogo.plurals[`${uno}\0${otro}`];
    if (Array.isArray(formas)) return interpolate(vars.count === 1 ? formas[0]! : formas[1]!, vars);
    if (formas && typeof formas === 'object') {
      const elegida =
        formas[new Intl.PluralRules(IDIOMA).select(vars.count)] ?? formas.other;
      if (elegida !== undefined) return interpolate(elegida, vars);
    }
    return translatePlural(IDIOMA, uno, otro, vars);
  }
  return translatePlural(IDIOMA, uno, otro, vars);
}

// Siempre las mismas funciones: el motor las pone en las dependencias de sus efectos,
// y una nueva en cada pintada volvía a pedir los datos sin parar.
const traduce = Object.assign((clave: string, vars?: Vars) => traduceMotor(clave, vars), {
  locale: IDIOMA,
});
const traducePlural = (
  uno: string,
  otro: string,
  vars: Vars & { count: number },
) => traducePluralMotor(uno, otro, vars);

export function useT() {
  return traduce;
}

export function useLocale() {
  return IDIOMA;
}

export type LocaleChoice = 'auto' | Idioma;
const LOCALE_KEY = 'odm.locale';

let serverDefault: Idioma | null = null;
const oyentes = new Set<() => void>();

function emite(): void {
  for (const oyente of [...oyentes]) oyente();
}

function suscribe(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

function recarga(): void {
  if (typeof window === 'undefined') return;
  const ventana = window as { location?: { reload?: () => void } };
  ventana.location?.reload?.();
}

export function readLocaleChoice(): LocaleChoice {
  const guardado = readStored(LOCALE_KEY);
  return esIdioma(guardado) ? guardado : 'auto';
}

export function useLocaleChoice(): LocaleChoice {
  return useSyncExternalStore(suscribe, readLocaleChoice, () => 'auto' as LocaleChoice);
}

export function writeLocaleChoice(choice: LocaleChoice): void {
  if (choice === 'auto') {
    writeStored(LOCALE_KEY, null);
    if (typeof document !== 'undefined') {
      document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
    }
  } else {
    writeStored(LOCALE_KEY, choice);
    if (typeof document !== 'undefined') {
      document.cookie = `${LOCALE_COOKIE}=${choice}; path=/; max-age=31536000; SameSite=Lax`;
    }
  }
  emite();
  recarga();
}

export function setServerLocale(locale: unknown): void {
  const siguiente = esIdioma(locale) ? locale : null;
  if (siguiente === serverDefault) return;
  serverDefault = siguiente;
  if (typeof window === 'undefined') return;
  if (readLocaleChoice() === 'auto') recarga();
}

export function odmLocaleHeaders(): Record<string, string> {
  const choice = readLocaleChoice();
  return choice === 'auto' ? {} : { 'X-Odm-Locale': choice };
}

export function useTp() {
  return traducePlural;
}
