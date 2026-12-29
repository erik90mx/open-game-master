// El servidor en el idioma de quien pregunta, o en el de una mesa.
import { existsSync, readFileSync } from 'node:fs';
import { getGlobalConfig } from '@/lib/db/app-settings';
import { localeOfServerLanguage, resolveRequestLocale } from '@/lib/i18n/locale';
import { esIdioma, type Idioma } from './idioma.ts';
import { creaLector } from './lineas.ts';
import { plantilla, rellena, SIN_CATALOGO, type Catalogo } from './texto.ts';

/** `t('Fuerza')`, `t('A {0} casillas', [3])` o, con la frase a la vista, t`A ${3} casillas`. */
export interface Traductor {
  (clave: string, valores?: readonly unknown[]): string;
  (partes: TemplateStringsArray, ...valores: unknown[]): string;
  readonly idioma: Idioma;
  /** Una línea ya armada en español (un aviso, un rechazo). */
  linea(texto: string): string;
}

const traductores = new Map<Idioma, Traductor>();

export function creaTraductor(idioma: Idioma, catalogo: Catalogo): Traductor {
  const lector = creaLector(idioma, catalogo);
  const t = (clave: string | TemplateStringsArray, ...resto: unknown[]): string => {
    const enPlantilla = typeof clave !== 'string';
    const frase = enPlantilla ? clave.reduce((todo, parte, i) => `${todo}{${i - 1}}${parte}`) : clave;
    const valores = enPlantilla ? resto : ((resto[0] as readonly unknown[] | undefined) ?? []);
    return rellena(plantilla(frase, catalogo, idioma, valores), valores);
  };
  return Object.assign(t, { idioma, linea: (texto: string) => (idioma === 'es' ? texto : lector.linea(texto)) }) as Traductor;
}

export function traductorDe(idioma: Idioma): Traductor {
  let hecho = traductores.get(idioma);
  if (!hecho) {
    const ruta = new URL(`../../content/idiomas/${idioma}.json`, import.meta.url);
    let catalogo: Catalogo = SIN_CATALOGO;
    if (idioma !== 'es') {
      try {
        if (existsSync(ruta)) catalogo = JSON.parse(readFileSync(ruta, 'utf8')) as Catalogo;
      } catch {
        catalogo = SIN_CATALOGO;
      }
    }
    traductores.set(idioma, (hecho = creaTraductor(idioma, catalogo)));
  }
  return hecho;
}

/**
 * El idioma de una petición, con el mismo orden que Open Game Master: lo elegido (cabecera o
 * cookie), el del servidor (`serverLanguage`, que llega por el puente) y el del navegador.
 */
export function idiomaDe(request: Request, serverLanguage: string = getGlobalConfig().serverLanguage): Idioma {
  const elegido = request.headers.get('x-odm-locale');
  if (esIdioma(elegido)) return elegido;
  // Sin nada que lo diga (una herramienta, una prueba), el de siempre.
  if (!request.headers.has('accept-language')) return resolveRequestLocale(request, null, localeOfServerLanguage(serverLanguage) ?? 'es');
  return resolveRequestLocale(request, null, localeOfServerLanguage(serverLanguage));
}
