// La web en el idioma elegido. `_t` y `_r` los pone la construcción (tools/idiomas/vite.mjs):
// en el código las frases se escriben en español, como siempre.
import { createElement, Fragment, type ReactNode } from 'react';
import { readStored } from '@/lib/safe-storage';
import { localeOfTag } from '@/lib/i18n/locale';
import { esIdioma, etiquetaDe, type Idioma } from './idioma.ts';
import { creaLector, type Nombres } from './lineas.ts';
import { plantilla, rellena, SIN_CATALOGO, type Catalogo } from './texto.ts';

/** El de esta visita. Cambiarlo recarga la página: también cambian las constantes de los módulos. */
const guardado = typeof document === 'undefined' ? null : readStored('odm.locale');
export const IDIOMA: Idioma = esIdioma(guardado)
  ? guardado
  : typeof document === 'undefined'
    ? 'es'
    : localeOfTag(document.documentElement.lang) ?? 'es';

if (typeof document !== 'undefined') document.documentElement.lang = etiquetaDe(IDIOMA);

let catalogo: Catalogo = SIN_CATALOGO;
if (IDIOMA !== 'es') {
  const direcciones = import.meta.glob('../../content/idiomas/??.json', {
    query: '?url',
    import: 'default',
    eager: true,
  }) as Record<string, string>;
  try {
    const entrada = Object.entries(direcciones).find(([ruta]) => ruta.endsWith(`/${IDIOMA}.json`));
    if (entrada) {
      const respuesta = await fetch(entrada[1]);
      if (respuesta.ok) {
        const cargado = (await respuesta.json()) as Partial<Catalogo>;
        catalogo = { mesa: cargado.mesa ?? {}, web: cargado.web ?? {} };
      }
    }
  } catch {
    catalogo = SIN_CATALOGO;
  }
}

export function _t(clave: string, valores: readonly unknown[] = []): string {
  return rellena(plantilla(clave, catalogo, IDIOMA, valores), valores);
}

/** Como `_t`, cuando algún valor es un elemento de React. */
export function _r(clave: string, valores: readonly ReactNode[]): ReactNode {
  if (valores.every((valor) => valor === null || typeof valor !== 'object')) {
    return _t(clave, valores.map((valor) => (valor === null || valor === undefined || typeof valor === 'boolean' ? '' : valor)));
  }
  const piezas = plantilla(clave, catalogo, IDIOMA, valores).split(/\{(\d+)\}/);
  return createElement(Fragment, null, ...piezas.map((pieza, i) => (i % 2 ? valores[Number(pieza)] : pieza)));
}

let lector = creaLector(IDIOMA, catalogo);
let mesa: Idioma = 'es';

/** La mesa abierta juega en otro idioma: sus nombres, en el de quien lee. */
export function ponNombres(idiomaDeLaMesa: Idioma, nombres: Nombres): void {
  mesa = idiomaDeLaMesa;
  lector = creaLector(IDIOMA, catalogo, nombres);
}
/** Falso en lo normal, español leyendo español: no hay nada que tocar. */
export const hayQueLeer = (): boolean => IDIOMA !== 'es' || mesa !== 'es';
export const leeLinea = (texto: string): string => (hayQueLeer() ? lector.linea(texto) : texto);
export const leeNombre = (texto: string): string => (hayQueLeer() ? lector.nombre(texto) : texto);
export const leeValor = (texto: string): string => (hayQueLeer() ? lector.valor(texto) : texto);
