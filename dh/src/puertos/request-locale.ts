// Textos del motor en el idioma de quien pide, con nuestras correcciones encima.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { idiomaDe } from '../idiomas/servidor.ts';
import type { Idioma } from '../idiomas/idioma.ts';
import { installCatalog, interpolate, translate, type TranslateVars } from '@/lib/i18n/translate';

type Catalog = {
  messages: Record<string, string>;
  contexts: Record<string, Record<string, string>>;
  plurals: Record<string, string[] | Record<string, string>>;
};

const vacio = (): Catalog => ({ messages: {}, contexts: {}, plurals: {} });
const traductores = new Map<Idioma, ((clave: string, vars?: TranslateVars) => string) & { locale: Idioma }>();

function aplicar(base: Catalog, extra: Partial<Catalog> | null): Catalog {
  if (!extra) return base;
  if (extra.messages) Object.assign(base.messages, extra.messages);
  if (extra.contexts) {
    for (const [clave, contextos] of Object.entries(extra.contexts)) {
      base.contexts[clave] = { ...base.contexts[clave], ...contextos };
    }
  }
  if (extra.plurals) Object.assign(base.plurals, extra.plurals);
  return base;
}

function catalogoDe(idioma: Idioma): Catalog {
  const rutaMotor = fileURLToPath(
    new URL(`../../../src/lib/i18n/${idioma}.json`, import.meta.url),
  );
  const base = existsSync(rutaMotor)
    ? (JSON.parse(readFileSync(rutaMotor, 'utf8')) as Catalog)
    : vacio();
  const rutaCorrecciones = fileURLToPath(
    new URL(`../../content/idiomas/motor.${idioma}.json`, import.meta.url),
  );
  const correcciones = existsSync(rutaCorrecciones)
    ? (JSON.parse(readFileSync(rutaCorrecciones, 'utf8')) as Partial<Catalog>)
    : null;
  return aplicar(base, correcciones);
}

export function requestT(request?: Request) {
  const idioma: Idioma = request ? idiomaDe(request) : 'es';
  let hecho = traductores.get(idioma);
  if (!hecho) {
    const catalogo = catalogoDe(idioma);
    if (idioma !== 'en') installCatalog(idioma, catalogo);
    const base = (clave: string, vars?: TranslateVars): string => {
      if (idioma === 'en') {
        const hallada =
          (vars?.context ? catalogo.contexts[clave]?.[vars.context] : undefined) ??
          catalogo.messages[clave];
        return hallada !== undefined ? interpolate(hallada, vars) : translate(idioma, clave, vars);
      }
      return translate(idioma, clave, vars);
    };
    hecho = Object.assign(base, { locale: idioma });
    traductores.set(idioma, hecho);
  }
  return hecho;
}
