// Lo que el servidor manda ya armado en español ("Kael marca 2 de Estrés."), en el idioma de quien lee.
import { etiquetaDe, type Idioma } from './idioma.ts';
import { enLista, plantilla, rellena, type Catalogo } from './texto.ts';

/** Nombres del contenido: en el idioma de la mesa, y en el de quien lee. */
export type Nombres = ReadonlyMap<string, string>;

export interface Lector {
  /** Una línea o varias frases seguidas; lo que no reconoce se queda como está. */
  linea(texto: string): string;
  /** Un nombre, una etiqueta o un valor suelto. */
  valor(texto: string): string;
  /** Un nombre o un texto del contenido, exacto; lo demás lo escribió alguien y no se toca. */
  nombre(texto: string): string;
}

interface Patron {
  clave: string;
  fijas: number;
  regex: RegExp | null;
  grupos: number[];
}

interface Resultado {
  ok: boolean;
  valor: string;
}

const MAX_CACHE = 2000;
const HUECO = /\{(\d+)\}/g;

function cuentaFijas(clave: string): number {
  let n = 0;
  for (const c of clave.replace(HUECO, '')) if (/\p{L}/u.test(c)) n += 1;
  return n;
}

function escapaRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilaPatron(patron: Patron): Patron {
  if (patron.regex) return patron;
  const trozos: string[] = [];
  const grupos: number[] = [];
  let ultimo = 0;
  for (const m of patron.clave.matchAll(HUECO)) {
    const en = m.index ?? 0;
    if (en > ultimo) trozos.push(escapaRegex(patron.clave.slice(ultimo, en)));
    trozos.push('(.+?)');
    grupos.push(Number(m[1]));
    ultimo = en + m[0].length;
  }
  if (ultimo < patron.clave.length) trozos.push(escapaRegex(patron.clave.slice(ultimo)));
  patron.regex = new RegExp(`^${trozos.join('')}$`, 'su');
  patron.grupos = grupos;
  return patron;
}

function recuerda<T>(cache: Map<string, T>, clave: string, valor: T): void {
  if (!cache.has(clave) && cache.size >= MAX_CACHE) {
    const primero = cache.keys().next().value;
    if (primero !== undefined) cache.delete(primero);
  }
  cache.set(clave, valor);
}

const SEPARADORES_PIEZA = new Set([': ', ' (', ')', '; ', ' · ', ' — ', ' ×']);
const RE_PIEZAS = /(: | \(|\)|; | · | — | ×)/u;

function porPiezas(texto: string, traduce: (pieza: string) => Resultado): string | null {
  const tokens = texto.split(RE_PIEZAS);
  if (tokens.length === 1) return null;
  let alguna = false;
  const salida = tokens
    .map((token) => {
      if (!token || SEPARADORES_PIEZA.has(token)) return token;
      const r = traduce(token);
      if (r.ok) {
        alguna = true;
        return r.valor;
      }
      return token;
    })
    .join('');
  return alguna ? salida : null;
}

function divideFrases(texto: string): Array<{ texto: string; sep: string }> {
  const partes: Array<{ texto: string; sep: string }> = [];
  let inicio = 0;
  let i = 0;
  while (i < texto.length) {
    if (
      texto[i] === '.' &&
      texto[i + 1] === ' ' &&
      i + 2 < texto.length &&
      /[\p{Lu}¿¡]/u.test(texto[i + 2]!)
    ) {
      partes.push({ texto: texto.slice(inicio, i + 1), sep: ' ' });
      inicio = i + 2;
      i = inicio;
      continue;
    }
    if (texto[i] === '。' && i + 1 < texto.length) {
      partes.push({ texto: texto.slice(inicio, i + 1), sep: '' });
      inicio = i + 1;
      i = inicio;
      continue;
    }
    i += 1;
  }
  if (partes.length === 0) return [{ texto, sep: '' }];
  if (inicio < texto.length) partes.push({ texto: texto.slice(inicio), sep: '' });
  return partes;
}

function esNombreConAposicion(texto: string): boolean {
  const t = texto.trim();
  const coma = t.indexOf(', ');
  if (coma <= 0) return false;
  const izquierda = t.slice(0, coma);
  const derecha = t.slice(coma + 2);
  if (!/^\p{Lu}/u.test(izquierda)) return false;
  return /^(?:\p{Ll}[\p{L}\p{M}'’-]*\s*)+$/u.test(derecha);
}

function minusculaInicial(texto: string): string {
  return texto.replace(/\p{L}/u, (letra) => letra.toLowerCase());
}

function ajustaInicial(original: string, traducido: string, idioma: Idioma): string {
  if (idioma === 'zh') return traducido;
  const enOriginal = /\p{L}/u.exec(original);
  if (!enOriginal) return traducido;
  const letraOriginal = enOriginal[0];
  const esMayuscula = letraOriginal !== letraOriginal.toLowerCase();
  const enTraducido = /\p{L}/u.exec(traducido);
  if (!enTraducido) return traducido;
  const letra = enTraducido[0];
  const etiqueta = etiquetaDe(idioma);
  let nueva;
  if (esMayuscula) nueva = letra.toLocaleUpperCase(etiqueta);
  else if (idioma === 'de') nueva = letra;
  else nueva = letra.toLocaleLowerCase(etiqueta);
  const i = enTraducido.index;
  return `${traducido.slice(0, i)}${nueva}${traducido.slice(i + letra.length)}`;
}

export function creaLector(idioma: Idioma, catalogo: Catalogo, nombres: Nombres = new Map()): Lector {
  const clavesMesa = Object.keys(catalogo.mesa);
  const clavesWeb = Object.keys(catalogo.web);
  const patrones: Patron[] = clavesMesa
    .filter((clave) => /\{\d+\}/.test(clave))
    .map((clave) => ({ clave, fijas: cuentaFijas(clave), regex: null, grupos: [] }))
    .filter((p) => p.fijas >= 3)
    .sort((a, b) => b.fijas - a.fijas);

  const cacheValor = new Map<string, Resultado>();
  const cacheLinea = new Map<string, string>();
  const iniciales = new Map<string, string>();
  for (const clave of [...clavesMesa, ...clavesWeb]) {
    const normal = minusculaInicial(clave);
    if (!iniciales.has(normal)) iniciales.set(normal, clave);
  }

  function tieneClave(clave: string): boolean {
    return Object.hasOwn(catalogo.mesa, clave) || Object.hasOwn(catalogo.web, clave);
  }

  function traduceExacta(clave: string): string {
    const valores: unknown[] = [];
    return rellena(plantilla(clave, catalogo, idioma, valores), valores);
  }

  function buscaInicial(texto: string): { clave: string; valor: string } | null {
    const clave = iniciales.get(minusculaInicial(texto));
    if (!clave || clave === texto) return null;
    return { clave, valor: ajustaInicial(texto, traduceExacta(clave), idioma) };
  }

  function coincidenciaPatron(texto: string, pila: Set<string>): { clave: string; valores: unknown[] } | null {
    for (const patron of patrones) {
      compilaPatron(patron);
      const m = patron.regex!.exec(texto);
      if (!m) continue;
      const valores: unknown[] = [];
      const vistos = new Set<number>();
      let max = -1;
      for (let i = 0; i < patron.grupos.length; i += 1) {
        const num = patron.grupos[i];
        if (num > max) max = num;
      }
      for (let i = 0; i <= max; i += 1) valores[i] = '';
      for (let i = 0; i < patron.grupos.length; i += 1) {
        const num = patron.grupos[i];
        const crudo = m[i + 1] ?? '';
        if (vistos.has(num)) continue;
        vistos.add(num);
        const leido = valorConPila(crudo, pila);
        valores[num] = leido.valor;
      }
      return { clave: patron.clave, valores };
    }
    return null;
  }

  function ultimaConjuncion(texto: string): { idx: number; tipo: 'y' | 'o' } | null {
    const iy = texto.lastIndexOf(' y ');
    const io = texto.lastIndexOf(' o ');
    if (iy < 0 && io < 0) return null;
    return io > iy ? { idx: io, tipo: 'o' } : { idx: iy, tipo: 'y' };
  }

  function esConocidoPieza(texto: string): boolean {
    const t = texto.trim();
    if (!t) return false;
    if (nombres.has(t) || tieneClave(t)) return true;
    const clave = iniciales.get(minusculaInicial(t));
    return Boolean(clave && clave !== t && !clave.includes('{'));
  }

  function parteLista(texto: string): { items: string[]; tipo: 'y' | 'o' } | null {
    if (RE_PIEZAS.test(texto)) return null;
    const sep = ultimaConjuncion(texto);
    if (!sep || sep.idx <= 0) return null;
    if (/[.!?]\s*$/u.test(texto) && !texto.includes(', ')) return null;
    const izquierda = texto.slice(0, sep.idx);
    const derecha = texto.slice(sep.idx + 3);
    if (!izquierda || !derecha) return null;
    let items: string[];
    if (izquierda.includes(', ')) {
      const trozos = izquierda.split(', ');
      const aposicion = trozos
        .slice(1)
        .some((t) => /^(?:el|la|los|las|un|una|de|del|que|hijo|hija)\b/u.test(t.trim()));
      if (esConocidoPieza(izquierda) || aposicion) items = [izquierda];
      else items = trozos;
    } else {
      items = [izquierda];
    }
    items.push(derecha);
    const limpios = items.map((item) => item.trim());
    if (limpios.length < 2 || limpios.some((item) => !item)) return null;
    return { items: limpios, tipo: sep.tipo };
  }

  function puntoFinalDe(texto: string): { cuerpo: string; punto: string } | null {
    if (texto.endsWith('。')) return { cuerpo: texto.slice(0, -1), punto: '。' };
    if (texto.endsWith('.')) return { cuerpo: texto.slice(0, -1), punto: idioma === 'zh' ? '。' : '.' };
    return null;
  }

  function valorConPila(texto: string, pila: Set<string>): Resultado {
    const cacheado = cacheValor.get(texto);
    if (cacheado) return cacheado;
    if (pila.has(texto)) return { ok: false, valor: texto };
    pila.add(texto);
    try {
      const resultado = valorSinCache(texto, pila);
      recuerda(cacheValor, texto, resultado);
      return resultado;
    } finally {
      pila.delete(texto);
    }
  }

  function nombreDe(texto: string): string | undefined {
    const directo = nombres.get(texto);
    if (directo !== undefined) return directo;
    // Los adversarios repetidos llevan su número: «Bandido 2».
    const numerado = /^(.+) (\d+)$/u.exec(texto);
    const base = numerado ? nombres.get(numerado[1]!) : undefined;
    return numerado && base !== undefined ? `${base} ${numerado[2]}` : undefined;
  }

  function valorSinCache(texto: string, pila: Set<string>): Resultado {
    // 1. Nombre exacto del contenido.
    const nombre = nombreDe(texto);
    if (nombre !== undefined) return { ok: true, valor: nombre };

    // 2. Clave exacta del catálogo.
    if (tieneClave(texto)) return { ok: true, valor: traduceExacta(texto) };

    // 3. La misma frase cambiando solo la mayúscula inicial (se conserva la del texto).
    const inicial = buscaInicial(texto);
    if (inicial) return { ok: true, valor: inicial.valor };

    // 4. Listas: A, B y C / A, B o C, por partes, con enLista.
    const lista = parteLista(texto);
    if (lista) {
      const leidas = lista.items.map((parte) => valorConPila(parte, pila).valor);
      return { ok: true, valor: enLista(leidas, idioma, lista.tipo) };
    }

    // 5. Plantilla de las claves de mesa con huecos.
    const coincidencia = esNombreConAposicion(texto) ? null : coincidenciaPatron(texto, pila);
    if (coincidencia) {
      const valores = coincidencia.valores;
      const traducida = rellena(plantilla(coincidencia.clave, catalogo, idioma, valores), valores);
      return { ok: true, valor: traducida };
    }

    // 6. Punto final opcional.
    const punto = puntoFinalDe(texto);
    if (punto) {
      const interno = valorConPila(punto.cuerpo, pila);
      if (interno.ok) return { ok: true, valor: interno.valor + punto.punto };
    }

    // 7. Líneas hechas de piezas sin letras fijas propias.
    const piezas = porPiezas(texto, (token) => valorConPila(token, pila));
    if (piezas !== null) return { ok: true, valor: piezas };

    return { ok: false, valor: texto };
  }

  function valor(texto: string): string {
    return valorConPila(texto, new Set()).valor;
  }

  function exactaOPlantilla(texto: string, pila: Set<string>): Resultado {
    if (tieneClave(texto)) return { ok: true, valor: traduceExacta(texto) };
    const coincidencia = coincidenciaPatron(texto, pila);
    if (coincidencia) {
      const valores = coincidencia.valores;
      const traducida = rellena(plantilla(coincidencia.clave, catalogo, idioma, valores), valores);
      return { ok: true, valor: traducida };
    }
    return { ok: false, valor: texto };
  }

  function lineaSimple(texto: string): string {
    const directo = exactaOPlantilla(texto, new Set());
    if (directo.ok) return directo.valor;
    const punto = puntoFinalDe(texto);
    const base = punto ? punto.cuerpo : texto;
    if (punto) {
      const sinPunto = exactaOPlantilla(base, new Set());
      if (sinPunto.ok) return sinPunto.valor + punto.punto;
    }
    const piezas = porPiezas(base, (token) => valorConPila(token, new Set()));
    if (piezas !== null) return piezas + (punto ? punto.punto : '');
    return texto;
  }

  function lineaInterno(texto: string): string {
    const directo = exactaOPlantilla(texto, new Set());
    if (directo.ok) return directo.valor;
    const partes = divideFrases(texto);
    if (partes.length > 1) {
      return partes
        .map((parte, i) => {
          const traducido = lineaSimple(parte.texto);
          if (i === partes.length - 1) return traducido;
          return traducido + (idioma === 'zh' ? '' : parte.sep);
        })
        .join('');
    }
    return lineaSimple(texto);
  }

  function linea(texto: string): string {
    const cacheado = cacheLinea.get(texto);
    if (cacheado !== undefined) return cacheado;
    const resultado = lineaInterno(texto);
    recuerda(cacheLinea, texto, resultado);
    return resultado;
  }

  return { valor, linea, nombre: (texto) => nombreDe(texto) ?? texto };
}
