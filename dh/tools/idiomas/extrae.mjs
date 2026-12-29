// Encuentra las frases visibles del código y las cambia por _t(…) / _r(…).
// JS puro: lo usan la construcción (vite.mjs), las pruebas y `npm run idiomas`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '../..');
const CLIENTE = path.resolve(RAIZ, 'src/idiomas/cliente.ts');

const ATRIBUTOS_TEXTO = new Set([
  'title', 'placeholder', 'alt', 'label', 'aria-label', 'aria-description', 'aria-valuetext',
  'aria-roledescription', 'titulo', 'subtitulo', 'etiqueta', 'texto', 'ayuda', 'nota',
  'submitLabel', 'emptyText', 'error',
]);

const ATRIBUTOS_NO = new Set([
  'className', 'id', 'role', 'type', 'style', 'href', 'to', 'src', 'key',
  'aria-labelledby', 'aria-controls', 'aria-live', 'aria-relevant', 'rel', 'target',
  'autoComplete', 'inputMode', 'enterKeyHint', 'variante', 'tono', 'tipo', 'glifo', 'field',
]);

const METODOS_NO = new Set([
  'startsWith', 'endsWith', 'includes', 'indexOf', 'match', 'test', 'split', 'replace',
  'replaceAll', 'querySelector', 'querySelectorAll', 'closest', 'matches', 'getItem',
  'setItem', 'removeItem', 'addEventListener', 'removeEventListener', 'dispatchEvent',
  'getPropertyValue', 'setProperty', 'matchMedia', 'createElement', 'getElementById',
]);

const TECLAS = new Set(['Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'Home', 'End']);
const METODOS_HTTP = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const NOMBRES_ERROR = new Set(['Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'AggregateError', 'AbortError', 'ApiError']);
const PALABRA = /^[¿¡]?[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+[.…:!?]?$/u;
/** Siglas que sí cambian con el idioma: PV, HP, LP… */
const SIGLAS = new Set(['PV']);
const CON_LETRA = /\p{L}/u;

const CAMPOS_TIPO = new Set([
  'typeAnnotation', 'typeParameters', 'typeArguments', 'superTypeParameters', 'superTypeArguments',
  'returnType', 'implements', 'typeParams', 'predicate', 'asserts', 'accessibility', 'override',
  'declare', 'abstract', 'definite', 'optional', 'readonly', 'static', 'computed', 'shorthand',
  'method', 'kind', 'operator', 'prefix', 'async', 'generator', 'delegate',
  'tail', 'raw', 'regex', 'bigint', 'decorators',
]);

const DECLARACIONES = new Set([
  'VariableDeclaration', 'FunctionDeclaration', 'ClassDeclaration', 'ExportNamedDeclaration',
  'ExportDefaultDeclaration', 'Property', 'ObjectProperty', 'PropertyDefinition',
  'MethodDefinition', 'TSPropertySignature', 'TSTypeAliasDeclaration', 'TSInterfaceDeclaration',
  'TSEnumDeclaration',
]);

function escaparCadena(texto) {
  let out = "'";
  for (const ch of texto) {
    if (ch === '\\') out += '\\\\';
    else if (ch === "'") out += "\\'";
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\v') out += '\\v';
    else if (ch === '\0') out += '\\0';
    else if (ch === '\u2028') out += '\\u2028';
    else if (ch === '\u2029') out += '\\u2029';
    else out += ch;
  }
  return `${out}'`;
}

function decodificaEntidades(texto) {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/giu, (todo, cuerpo) => {
    const c = String(cuerpo).toLowerCase();
    if (c === 'amp') return '&';
    if (c === 'lt') return '<';
    if (c === 'gt') return '>';
    if (c === 'quot') return '"';
    if (c === 'apos') return "'";
    if (c === 'nbsp') return '\u00a0';
    if (c.startsWith('#x')) return String.fromCodePoint(parseInt(c.slice(2), 16));
    if (c.startsWith('#')) return String.fromCodePoint(parseInt(c.slice(1), 10));
    return todo;
  });
}

// Reglas de espacios de JSX (las mismas que aplica el transformador de React).
function limpiaTextoJsx(valor) {
  const lineas = decodificaEntidades(valor).split(/\r\n|\n|\r/);
  let ultimaNoVacia = 0;
  for (let i = 0; i < lineas.length; i += 1) {
    if (/[^ \t]/.test(lineas[i])) ultimaNoVacia = i;
  }
  let out = '';
  for (let i = 0; i < lineas.length; i += 1) {
    const linea = lineas[i];
    const primera = i === 0;
    const ultima = i === lineas.length - 1;
    const esUltimaNoVacia = i === ultimaNoVacia;
    let limpia = linea.replace(/\t/g, ' ');
    if (!primera) limpia = limpia.replace(/^ +/, '');
    if (!ultima) limpia = limpia.replace(/ +$/, '');
    if (limpia) {
      if (!esUltimaNoVacia) limpia += ' ';
      out += limpia;
    }
  }
  return out;
}

function tieneLetra(texto) {
  return CON_LETRA.test(texto);
}

function desenvuelve(node) {
  let n = node;
  for (let i = 0; i < 20 && n; i += 1) {
    if (n.type === 'ParenthesizedExpression' || n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression' || n.type === 'TSTypeAssertion') {
      n = n.expression;
    } else {
      return n;
    }
  }
  return n;
}

function esNodoJsx(node) {
  return Boolean(node && (node.type === 'JSXElement' || node.type === 'JSXFragment'));
}

function esLiteralTexto(node) {
  return Boolean(node && (node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string');
}

function esPlantilla(node) {
  return Boolean(node && node.type === 'TemplateLiteral');
}

function esRamaTexto(node) {
  const n = desenvuelve(node);
  return esLiteralTexto(n) || esPlantilla(n);
}

function esComparacion(op) {
  return op === '===' || op === '!==' || op === '==' || op === '!=' || op === 'in';
}

function esNombreBooleano(nombre) {
  if (/^(?:activo|activa|visible|abierto|abierta|cerrado|cerrada|cargando|listo|lista|valido|válido|valida|válida|vacio|vacío|vacia|vacía|lleno|llena|enabled|disabled|open|closed|loading|ready|active|hidden|show|mostrar|oculto|oculta|hay|tiene|puede|debe|son|es)$/i.test(nombre)) return true;
  return /^(?:es|son|hay|tiene|tienen|puede|pueden|debe|deben|esta|está|estan|están|fue|sera|será|seria|sería)[A-ZÁÉÍÓÚ]/.test(nombre);
}

function esBooleanoEvidente(node) {
  const n = desenvuelve(node);
  if (!n) return false;
  if (n.type === 'Literal') return typeof n.value === 'boolean';
  if (n.type === 'UnaryExpression') return n.operator === '!' || (n.operator === 'typeof' && false);
  if (n.type === 'BinaryExpression') return ['===', '!==', '==', '!=', '<', '<=', '>', '>=', 'instanceof', 'in'].includes(n.operator);
  if (n.type === 'LogicalExpression') return esBooleanoEvidente(n.left) && esBooleanoEvidente(n.right);
  if (n.type === 'Identifier') return esNombreBooleano(n.name);
  if (n.type === 'CallExpression' || n.type === 'NewExpression') {
    const cal = n.callee;
    if (cal?.type === 'Identifier' && (cal.name === 'Boolean' || esNombreBooleano(cal.name))) return true;
    if (cal?.type === 'MemberExpression') {
      const prop = cal.property?.name ?? cal.property?.value;
      if (typeof prop === 'string' && ['includes', 'startsWith', 'endsWith', 'has', 'some', 'every', 'isArray', 'isNaN', 'isFinite'].includes(prop)) return true;
    }
  }
  return false;
}

function esListaClases(texto) {
  const trozos = texto.trim().split(/\s+/u).filter(Boolean);
  return trozos.some((t) => {
    if (/[A-ZÁÉÍÓÚÜÑ]/.test(t) || /[ÁÉÍÓÚÜÑáéíóúüñ]/.test(t)) return false;
    if (t.includes('__') || t.includes('--') || t.includes('[')) return true;
    if (t.includes('-')) return true;
    const i = t.indexOf(':');
    return i >= 0 && i < t.length - 1;
  });
}

function esCss(texto) {
  const t = texto.trim();
  if (!t) return false;
  if (/\{[^{}]*:[^{}]*\}/.test(t) || /[a-z-]+\s*:\s*[^;]+;/i.test(t)) return true;
  if (/(?:^|[\s,(])(?:var|rgb|rgba|hsl|hsla|calc|url|linear-gradient|radial-gradient|conic-gradient|translate[XYZ]?|rotate|scale|matrix|blur|drop-shadow|minmax|repeat|cubic-bezier|color-mix)\(/i.test(t)) return true;
  if (/(?:^|\s)--[a-z0-9-]+/.test(t)) return true;
  if (/#[0-9a-f]{3,8}\b/i.test(t)) return true;
  if (/\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|svh|dvh|%|fr|s|ms|deg)\b/i.test(t)) return true;
  if (/@(?:media|keyframes|supports|import)\b/i.test(t) || /!important\b/i.test(t)) return true;
  if (/^[a-z-]+\s*:\s*.+$/i.test(t) && !t.includes('://')) return true;
  return false;
}

function empiezaFrase(texto) {
  return /^(?:(?:[¿¡«"(]+)|(?:-\s+))?\p{Lu}\p{Ll}/u.test(texto.trimStart());
}

function esSql(texto) {
  return /^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|PRAGMA|WITH|BEGIN|COMMIT|ROLLBACK|VACUUM|ANALYZE|REPLACE|ATTACH|DETACH|REINDEX|SAVEPOINT|RELEASE)\b/.test(texto.trim());
}

function soloMayusculasSueltas(texto) {
  const sinHuecos = texto.replace(/\{\d+\}/g, ' ');
  const runs = sinHuecos.match(/\p{L}+/gu);
  if (!runs || runs.length === 0) return false;
  return runs.every(
    (run) => run.length === 1 && run === run.toUpperCase() && run !== run.toLowerCase(),
  );
}

function esPalabraMinusculaSinAcento(texto) {
  return /^[a-z]+$/u.test(texto.trim());
}

function esRuta(texto) {
  const t = texto.trim();
  return /^(?:\/|\.{1,2}\/|https?|data:|mailto:|blob:)/i.test(t) || /https?:\/\//i.test(t);
}

function esNombreError(texto) {
  const t = texto.trim();
  return t === 'Error' || NOMBRES_ERROR.has(t) || /^[A-Z][A-Za-z0-9]*(?:Error|Exception)$/.test(t);
}

function valorBloqueado(texto) {
  const t = texto.trim();
  if (!t) return true;
  if (esSql(t)) return true;
  if (soloMayusculasSueltas(t)) return true;
  if (esRuta(t)) return true;
  if (TECLAS.has(t)) return true;
  if (METODOS_HTTP.has(t.toUpperCase())) return true;
  if (esNombreError(t)) return true;
  if (!empiezaFrase(t)) {
    if (esListaClases(texto)) return true;
    if (esCss(texto)) return true;
  }
  return false;
}

function permiteClave(texto, force) {
  const t = texto.trim();
  if (!t || !tieneLetra(t)) return false;
  if (esSql(t)) return false;
  if (force) return true;
  if (valorBloqueado(t)) return false;
  const partes = t.split(/\s+/u).filter(Boolean);
  if (partes.length >= 2) return true;
  return SIGLAS.has(t) || PALABRA.test(t);
}

function permitePosicionTexto(texto, force) {
  const t = texto.trim();
  if (!t || !tieneLetra(t)) return false;
  if (esSql(t)) return false;
  if (force) return true;
  return !valorBloqueado(t);
}

function nombreAtributo(name) {
  if (!name) return '';
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXNamespacedName') return `${name.namespace?.name ?? ''}:${name.name?.name ?? ''}`;
  if (name.type === 'JSXMemberExpression') return `${nombreAtributo(name.object)}.${nombreAtributo(name.property)}`;
  return '';
}

function esNodoTipo(node) {
  if (!node || typeof node.type !== 'string') return false;
  if (node.type.startsWith('TS')) {
    if (['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression'].includes(node.type)) return false;
    return true;
  }
  return false;
}

function recolectaHijos(node, omitir = new Set()) {
  const out = [];
  for (const [campo, valor] of Object.entries(node)) {
    if (campo === 'type' || campo === 'start' || campo === 'end' || campo === 'loc' || campo === 'range' || campo === 'raw' || campo === 'extra') continue;
    if (CAMPOS_TIPO.has(campo)) continue;
    if (omitir.has(campo)) continue;
    if (valor && typeof valor === 'object') {
      if (Array.isArray(valor)) {
        for (const item of valor) {
          if (item && typeof item === 'object' && typeof item.type === 'string' && typeof item.start === 'number' && typeof item.end === 'number' && !esNodoTipo(item)) out.push(item);
        }
      } else if (typeof valor.type === 'string' && typeof valor.start === 'number' && typeof valor.end === 'number' && !esNodoTipo(valor)) {
        out.push(valor);
      }
    }
  }
  return out;
}

function aplicaLocal(codigo, inicio, fin, reps) {
  if (!reps.length) return codigo.slice(inicio, fin);
  let out = codigo.slice(inicio, fin);
  const orden = reps
    .filter((r) => r.start >= inicio && r.end <= fin)
    .sort((a, b) => b.start - a.start || b.end - a.end);
  for (const r of orden) {
    out = out.slice(0, r.start - inicio) + r.text + out.slice(r.end - inicio);
  }
  return out;
}

function parteTexto(partes, texto) {
  if (!texto) return;
  const ultima = partes[partes.length - 1];
  if (ultima && ultima.kind === 'text') ultima.value += texto;
  else partes.push({ kind: 'text', value: texto });
}

function partesDePlantilla(node) {
  const partes = [];
  const quasis = node.quasis ?? [];
  const exprs = node.expressions ?? [];
  for (let i = 0; i < quasis.length; i += 1) {
    const q = quasis[i];
    const valor = typeof q.value?.cooked === 'string' ? q.value.cooked : (q.value?.raw ?? '');
    parteTexto(partes, valor);
    if (i < exprs.length) {
      const expr = exprs[i];
      partes.push({ kind: 'hole', expr, isJsx: esNodoJsx(desenvuelve(expr)) });
    }
  }
  return partes;
}

function clonaPartes(partes) {
  return partes.map((p) => (p.kind === 'text' ? { ...p } : { ...p }));
}

function combinaPartes(partes) {
  const out = [];
  for (const p of partes) {
    if (p.kind === 'text') parteTexto(out, p.value);
    else out.push(p);
  }
  return out;
}

export function analiza(codigo, archivo = 'archivo.tsx') {
  const fuente = codigo;
  const ast = parseSync(archivo, fuente);
  const lineas = [0];
  for (let i = 0; i < fuente.length; i += 1) {
    if (fuente[i] === '\n') lineas.push(i + 1);
  }
  const lineaDe = (pos) => {
    let lo = 0;
    let hi = lineas.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineas[mid] <= pos) lo = mid + 1;
      else hi = mid - 1;
    }
    return hi + 1;
  };

  if (/(^|\/)vite-motor\.mjs$/i.test(archivo.replaceAll('\\', '/'))) {
    const frases = [];
    const re = /\b_t\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')\s*\)/g;
    const desescapa = (texto) =>
      texto
        .replace(/\\(['"\\])/g, '$1')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t');
    const extrae = (texto, base) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(texto))) {
        const clave = desescapa(m[1] ?? m[2] ?? '');
        frases.push({ clave, valores: [], linea: lineaDe(base + m.index), tipo: 'cadena' });
      }
    };
    const visitar = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) {
        for (const x of n) visitar(x);
        return;
      }
      if ((n.type === 'Literal' || n.type === 'StringLiteral') && typeof n.value === 'string' && typeof n.start === 'number') {
        const antes = frases.length;
        extrae(fuente.slice(n.start, n.end), n.start);
        if (frases.length === antes && n.value.includes('_t(')) extrae(n.value, n.start);
      } else if (n.type === 'TemplateElement' && typeof n.start === 'number') {
        extrae(fuente.slice(n.start, n.end), n.start);
      }
      for (const [k, v] of Object.entries(n)) {
        if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range' || k === 'raw') continue;
        if (v && typeof v === 'object') visitar(v);
      }
    };
    visitar(ast.program);
    return { frases, codigo: fuente };
  }

  const primerComentario = (ast.comments ?? [])[0];
  if (primerComentario && String(primerComentario.value ?? '').trim() === 'idiomas: no en este archivo') {
    return { frases: [], codigo: fuente };
  }

  const comentarios = new Map();
  for (const c of ast.comments ?? []) {
    const texto = String(c.value ?? '').trim();
    if (/^idiomas\s*:\s*no\s+en\s+este\s+archivo$/u.test(texto)) continue;
    const m = /^idiomas\s*:\s*(textos|no)\b/u.exec(texto);
    if (!m) continue;
    const fin = typeof c.end === 'number' ? c.end : c.start + 1;
    const lineaComentario = lineaDe(Math.max(c.start, fin - 1));
    comentarios.set(lineaComentario, { tipo: m[1], fin });
  }

  const frases = [];
  const estado = { usaT: false, usaR: false };
  const esArchivoIdiomas = /(?:^|\/)src\/idiomas\//.test(archivo.replaceAll('\\', '/'));

  const raw = (node) => fuente.slice(node.start, node.end);

  function directivaDe(node) {
    if (!node || typeof node.start !== 'number') return null;
    if (!DECLARACIONES.has(node.type)) return null;
    const linea = lineaDe(node.start);
    const c = comentarios.get(linea - 1);
    if (!c) return null;
    const entre = fuente.slice(c.fin, node.start);
    if (!/^\s*$/u.test(entre)) return null;
    return c.tipo;
  }

  function concatBorde(expr, lead, trail) {
    let out = expr;
    if (lead) out = `${escaparCadena(lead)} + ${out}`;
    if (trail) out = `${out} + ${escaparCadena(trail)}`;
    return out;
  }

  function expresionFrase(clave, valores, usaR, lead, trail) {
    if (usaR) estado.usaR = true;
    else estado.usaT = true;
    const nombre = usaR ? '_r' : '_t';
    const args = valores.length
      ? `${escaparCadena(clave)}, [${valores.join(', ')}]`
      : escaparCadena(clave);
    return concatBorde(`${nombre}(${args})`, lead, trail);
  }

  function registraFrase(clave, valores, linea, tipo) {
    frases.push({ clave, valores, linea, tipo });
  }

  function fraseSimple(texto, node, ctx, tipoForzado) {
    const force = ctx.directive === 'textos';
    const tipo = tipoForzado ?? ctx.tipo;
    if (!fuerzaTexto(ctx) && tipo === 'atributo:error' && esPalabraMinusculaSinAcento(texto)) return null;
    const ok = ctx.textPos || fuerzaTexto(ctx)
      ? permitePosicionTexto(texto, force)
      : permiteClave(texto, force);
    if (!ok) return null;
    const lead = (texto.match(/^\s*/u) ?? [''])[0];
    const trail = (texto.match(/\s*$/u) ?? [''])[0];
    const clave = texto.slice(lead.length, texto.length - trail.length);
    if (!tieneLetra(clave)) return null;
    registraFrase(clave, [], lineaDe(node.start), tipo);
    const code = expresionFrase(clave, [], false, lead, trail);
    return code;
  }

  function fuerzaTexto(ctx) {
    return ctx.directive === 'textos' || ctx.forzarTexto === true;
  }

  function transformaCadena(node, ctx) {
    const original = raw(node);
    if (ctx.allow === false) return original;
    const texto = node.value;
    if (typeof texto !== 'string' || !texto) return original;
    const code = fraseSimple(texto, node, ctx);
    return code === null ? original : code;
  }

  function esCandidatoCondicional(expr) {
    const n = desenvuelve(expr);
    if (!n) return null;
    if (n.type === 'ConditionalExpression') {
      if (esRamaTexto(n.consequent) || esRamaTexto(n.alternate)) {
        return { test: n.test, verdadero: n.consequent, falso: n.alternate };
      }
      return null;
    }
    if (n.type === 'LogicalExpression' && n.operator === '&&') {
      if (esBooleanoEvidente(n.left) && esRamaTexto(n.right)) {
        return { test: n.left, verdadero: n.right, falso: null };
      }
    }
    return null;
  }

  function ramaAPartes(expr, esJsxFrase) {
    if (expr === null) return [];
    const n = desenvuelve(expr);
    if (esLiteralTexto(n)) {
      const valor = n.value;
      return valor ? [{ kind: 'text', value: valor }] : [];
    }
    if (esPlantilla(n)) {
      return partesDePlantilla(n);
    }
    if (esJsxFrase && n && n.type === 'Literal' && (n.value === null || n.value === undefined || n.value === false)) {
      return [];
    }
    return [{ kind: 'hole', expr, isJsx: esNodoJsx(n) }];
  }

  function expandeCondiciones(partesInicio, esJsxFrase) {
    let casos = [{ parts: clonaPartes(partesInicio), assign: {} }];
    const condiciones = [];
    const condPorNodo = new Map();
    const busca = (caso) => {
      for (let i = 0; i < caso.parts.length; i += 1) {
        const p = caso.parts[i];
        if (p.kind !== 'hole') continue;
        const info = esCandidatoCondicional(p.expr);
        if (info) return { indice: i, info };
      }
      return null;
    };
    // Se abre un nivel entero cada vez: todas las condiciones de la misma
    // ronda se expanden o ninguna, para no dejar casos a medias.
    while (casos.length < 8) {
      const frontera = casos.slice();
      const hallados = frontera.map((caso) => busca(caso));
      const cuantos = hallados.filter(Boolean).length;
      if (cuantos === 0 || casos.length + cuantos > 8) break;
      for (let ci = 0; ci < frontera.length; ci += 1) {
        const hallado = hallados[ci];
        if (!hallado) continue;
        const caso = frontera[ci];
        const { indice, info } = hallado;
        const nodo = desenvuelve(caso.parts[indice].expr);
        const claveNodo = `${nodo.start}:${nodo.end}`;
        let cond = condPorNodo.get(claveNodo);
        if (!cond) {
          cond = { id: condiciones.length, test: info.test, code: null };
          condPorNodo.set(claveNodo, cond);
          condiciones.push(cond);
        }
        const antes = caso.parts.slice(0, indice);
        const despues = caso.parts.slice(indice + 1);
        const ramaTrue = ramaAPartes(info.verdadero, esJsxFrase);
        const ramaFalse = ramaAPartes(info.falso, esJsxFrase);
        const partesTrue = combinaPartes([...antes, ...ramaTrue, ...despues]);
        const partesFalse = combinaPartes([...antes, ...ramaFalse, ...despues]);
        const asignTrue = { ...caso.assign, [cond.id]: true };
        const asignFalse = { ...caso.assign, [cond.id]: false };
        const pos = casos.indexOf(caso);
        casos.splice(pos, 1, { parts: partesTrue, assign: asignTrue }, { parts: partesFalse, assign: asignFalse });
      }
    }
    return { casos, condiciones };
  }

  function codigoCondicion(cond, ctx) {
    if (cond.code !== null) return cond.code;
    cond.code = transformaNodo(cond.test, { ...ctx, textPos: false, forzarTexto: false }).trim();
    return cond.code;
  }

  function construyeSeleccion(casos, condiciones, ctx, fraseDeCaso) {
    if (!condiciones.length) return fraseDeCaso(casos[0]);
    // Los casos sin asignación para una condición vienen de una rama anterior donde no se evalúa.
    const elige = (sub, inicio) => {
      if (sub.length === 1) return fraseDeCaso(sub[0]);
      for (let i = inicio; i < condiciones.length; i += 1) {
        const id = condiciones[i].id;
        const todos = sub.every((c) => c.assign[id] !== undefined);
        if (!todos) continue;
        const hayTrue = sub.some((c) => c.assign[id] === true);
        const hayFalse = sub.some((c) => c.assign[id] === false);
        if (!hayTrue || !hayFalse) continue;
        const t = sub.filter((c) => c.assign[id] === true);
        const f = sub.filter((c) => c.assign[id] === false);
        const test = codigoCondicion(condiciones[i], ctx);
        return `(${test}) ? ${elige(t, i + 1)} : ${elige(f, i + 1)}`;
      }
      return fraseDeCaso(sub[0]);
    };
    return elige(casos, 0);
  }

  function transformaPartesEnFrase(casos, condiciones, ctx, tipo, esJsxFrase, linea) {
    const force = ctx.directive === 'textos';
    const procesados = new Map();
    const procesaHueco = (p) => {
      if (!p.kind || p.kind !== 'hole') return { code: '', fuente: '' };
      const cacheKey = `${p.expr?.start}:${p.expr?.end}:${ctx.directive ?? ''}:${tipo}`;
      if (procesados.has(cacheKey)) return procesados.get(cacheKey);
      const ctxHueco = {
        ...ctx,
        textPos: true,
        tipo: tipo === 'jsx' ? 'cadena' : tipo,
        forzarTexto: force,
      };
      const code = transformaNodo(p.expr, ctxHueco).trim();
      const fuente = p.expr && typeof p.expr.start === 'number' ? raw(p.expr).trim() : '';
      const resultado = { code, fuente };
      procesados.set(cacheKey, resultado);
      return resultado;
    };

    const armaEstructura = (caso) => {
      let clave = '';
      const huecos = [];
      for (const p of caso.parts) {
        if (p.kind === 'text') clave += p.value;
        else {
          clave += `{${huecos.length}}`;
          huecos.push(p);
        }
      }
      const lead = (clave.match(/^\s*/u) ?? [''])[0];
      const trail = (clave.match(/\s*$/u) ?? [''])[0];
      const core = clave.slice(lead.length, clave.length - trail.length);
      const usaR = huecos.some((h) => Boolean(h.isJsx));
      return { clave: core, lead, trail, usaR, huecos };
    };

    const estructuras = casos.map((caso) => ({ caso, ...armaEstructura(caso) }));

    // ¿Es una frase? En posición de texto basta una letra; fuera, las reglas de siempre.
    let esFrase = true;
    let hayAlgo = false;
    for (const dato of estructuras) {
      if (!dato.clave) continue;
      hayAlgo = true;
      const enTexto = ctx.textPos || esJsxFrase;
      const ok = enTexto
        ? (esJsxFrase ? tieneLetra(dato.clave) : permitePosicionTexto(dato.clave, force))
        : permiteClave(dato.clave, force);
      if (!ok || (!force && tipo === 'atributo:error' && esPalabraMinusculaSinAcento(dato.clave))) {
        esFrase = false;
        break;
      }
    }
    if (!hayAlgo) esFrase = false;
    // Las frases JSX exigen letras en su texto (salvo que una condición las ponga en una rama).
    if (esJsxFrase && !estructuras.some((dato) => tieneLetra(dato.clave))) esFrase = false;
    if (!esFrase) return null;

    // Solo ahora se procesan los huecos (y se registran las frases que llevan dentro).
    for (const dato of estructuras) {
      const leidos = dato.huecos.map((p) => procesaHueco(p));
      dato.codigos = leidos.map((x) => x.code);
      dato.valores = leidos.map((x) => x.fuente);
    }

    const fraseDeCaso = (caso) => {
      const dato = estructuras.find((d) => d.caso === caso);
      if (!dato.clave) return escaparCadena(`${dato.lead}${dato.trail}`);
      registraFrase(dato.clave, dato.valores, linea, tipo);
      return expresionFrase(dato.clave, dato.codigos, dato.usaR, dato.lead, dato.trail);
    };

    if (estructuras.length === 1 && !condiciones.length) {
      return { code: fraseDeCaso(estructuras[0].caso), condicional: estructuras[0].lead !== '' || estructuras[0].trail !== '' };
    }
    return {
      code: construyeSeleccion(casos, condiciones, ctx, fraseDeCaso),
      condicional: true,
    };
  }

  function transformaPlantilla(node, ctx) {
    const original = raw(node);
    if (ctx.allow === false) return original;
    const inicial = partesDePlantilla(node);
    const expandido = expandeCondiciones(inicial, false);
    const tipo = ctx.tipo;
    const frase = transformaPartesEnFrase(expandido.casos, expandido.condiciones, ctx, tipo, false, lineaDe(node.start));
    if (frase) return ctx.paren && frase.condicional ? `(${frase.code})` : frase.code;

    // No es frase: se conserva la plantilla y se procesan sus huecos.
    const reps = [];
    for (const expr of node.expressions ?? []) {
      const nuevo = transformaNodo(expr, ctx);
      if (nuevo !== raw(expr)) reps.push({ start: expr.start, end: expr.end, text: nuevo });
    }
    return aplicaLocal(fuente, node.start, node.end, reps);
  }

  function transformaAtributoTexto(valor, nombre, ctx) {
    const tipo = `atributo:${nombre}`;
    const ctxAttr = { ...ctx, textPos: true, tipo };
    if (valor.type === 'Literal' || valor.type === 'StringLiteral') {
      if (typeof valor.value !== 'string') return null;
      const code = fraseSimple(valor.value, valor, ctxAttr, tipo);
      if (code === null) return null;
      return { start: valor.start, end: valor.end, text: `{${code}}` };
    }
    if (valor.type === 'JSXExpressionContainer') {
      const expr = valor.expression;
      if (!expr || expr.type === 'JSXEmptyExpression') return null;
      const nuevo = transformaNodo(expr, ctxAttr);
      if (nuevo === raw(expr)) return null;
      return { start: expr.start, end: expr.end, text: nuevo };
    }
    const nuevo = transformaNodo(valor, ctxAttr);
    if (nuevo === raw(valor)) return null;
    return { start: valor.start, end: valor.end, text: nuevo };
  }

  function transformaJsx(node, ctx) {
    const original = raw(node);
    if (ctx.allow === false) return original;
    const reps = [];

    if (node.type === 'JSXElement') {
      for (const attr of node.openingElement?.attributes ?? []) {
        if (attr.type === 'JSXSpreadAttribute') {
          const nuevo = transformaNodo(attr.argument, { ...ctx, textPos: false });
          if (nuevo !== raw(attr.argument)) reps.push({ start: attr.argument.start, end: attr.argument.end, text: nuevo });
          continue;
        }
        if (attr.type !== 'JSXAttribute') continue;
        const nombre = nombreAtributo(attr.name);
        if (!attr.value) continue;
        if (ATRIBUTOS_NO.has(nombre) || nombre.startsWith('data-')) continue;
        if (ATRIBUTOS_TEXTO.has(nombre)) {
          const rep = transformaAtributoTexto(attr.value, nombre, ctx);
          if (rep) reps.push(rep);
          continue;
        }
        // Atributo normal: no es posición de texto, pero sus expresiones pueden tener frases.
        const valor = attr.value;
        if (valor.type === 'JSXExpressionContainer') {
          const expr = valor.expression;
          if (!expr || expr.type === 'JSXEmptyExpression') continue;
          const nuevo = transformaNodo(expr, { ...ctx, textPos: false, tipo: 'cadena' });
          if (nuevo !== raw(expr)) reps.push({ start: expr.start, end: expr.end, text: nuevo });
        } else if (valor.type === 'JSXElement' || valor.type === 'JSXFragment') {
          const nuevo = transformaNodo(valor, { ...ctx, textPos: false, tipo: 'cadena' });
          if (nuevo !== raw(valor)) reps.push({ start: valor.start, end: valor.end, text: nuevo });
        } else if (valor.type === 'Literal' || valor.type === 'StringLiteral') {
          if (typeof valor.value !== 'string') continue;
          const ctxAttr = { ...ctx, textPos: false, tipo: 'cadena' };
          const code = fraseSimple(valor.value, valor, ctxAttr);
          if (code !== null) reps.push({ start: valor.start, end: valor.end, text: `{${code}}` });
        }
      }
    }

    const children = node.children ?? [];
    if (children.length) {
      const infos = children.map((child) => {
        if (child.type === 'JSXText') {
          const valor = limpiaTextoJsx(child.value ?? '');
          return { kind: 'text', value: valor, fromText: true, child };
        }
        if (child.type === 'JSXExpressionContainer') {
          const expr = child.expression;
          if (!expr || expr.type === 'JSXEmptyExpression') return { kind: 'empty', child };
          if ((esLiteralTexto(expr)) && /^\s+$/u.test(expr.value)) {
            return { kind: 'text', value: expr.value, fromText: false, child };
          }
          return { kind: 'hole', expr, isJsx: esNodoJsx(expr), child };
        }
        if (child.type === 'JSXElement' || child.type === 'JSXFragment') {
          return { kind: 'hole', expr: child, isJsx: true, child };
        }
        if (child.type === 'JSXSpreadChild') {
          return { kind: 'hole', expr: child.expression, isJsx: false, isSpread: true, child };
        }
        return { kind: 'empty', child };
      });
      const tieneLetras = infos.some((info) => info.kind === 'text' && info.fromText && tieneLetra(info.value));
      if (tieneLetras) {
        const partes = [];
        for (const info of infos) {
          if (info.kind === 'text') parteTexto(partes, info.value);
          else if (info.kind === 'hole') partes.push({ kind: 'hole', expr: info.expr, isJsx: info.isJsx, isSpread: info.isSpread });
        }
        const expandido = expandeCondiciones(partes, true);
        const frase = transformaPartesEnFrase(expandido.casos, expandido.condiciones, ctx, 'jsx', true, lineaDe(children[0].start));
        if (frase) {
          const inicio = children[0].start;
          const fin = children[children.length - 1].end;
          reps.push({ start: inicio, end: fin, text: `{${frase.code}}` });
        } else {
          // No debería pasar, pero si una condición deja un caso sin letras se procesan los hijos por separado.
          for (const info of infos) {
            if (info.kind !== 'hole') continue;
            const nuevo = transformaNodo(info.expr, { ...ctx, textPos: true, tipo: 'cadena' });
            if (nuevo !== raw(info.expr)) reps.push({ start: info.expr.start, end: info.expr.end, text: nuevo });
          }
        }
      } else {
        for (const info of infos) {
          if (info.kind === 'hole') {
            const nuevo = transformaNodo(info.expr, { ...ctx, textPos: true, tipo: 'cadena' });
            if (nuevo !== raw(info.expr)) reps.push({ start: info.expr.start, end: info.expr.end, text: nuevo });
          } else if ((info.kind === 'empty' || info.kind === 'text') && info.child && (info.child.type === 'JSXElement' || info.child.type === 'JSXFragment')) {
            const nuevo = transformaNodo(info.child, { ...ctx, textPos: false, tipo: 'cadena' });
            if (nuevo !== raw(info.child)) reps.push({ start: info.child.start, end: info.child.end, text: nuevo });
          }
        }
      }
    }

    return aplicaLocal(fuente, node.start, node.end, reps);
  }

  function transformaPropiedad(node, ctx) {
    const reps = [];
    const valor = node.value;
    if (valor && typeof valor === 'object' && typeof valor.type === 'string' && typeof valor.start === 'number' && !esNodoTipo(valor)) {
      const nuevo = transformaNodo(valor, ctx);
      if (nuevo !== raw(valor)) reps.push({ start: valor.start, end: valor.end, text: nuevo });
    }
    // En métodos y campos de clase, el valor puede estar en `value` (función) o no.
    if (!valor && node.value === undefined && node.body) {
      const nuevo = transformaNodo(node.body, ctx);
      if (nuevo !== raw(node.body)) reps.push({ start: node.body.start, end: node.body.end, text: nuevo });
    }
    return aplicaLocal(fuente, node.start, node.end, reps);
  }

  function transformaGeneric(node, ctx, omitirCampos = new Set()) {
    const original = raw(node);
    const reps = [];
    for (const child of recolectaHijos(node, omitirCampos)) {
      const nuevo = transformaNodo(child, ctx);
      if (nuevo !== raw(child)) reps.push({ start: child.start, end: child.end, text: nuevo });
    }
    return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
  }

  function infoLlamada(callee) {
    const n = desenvuelve(callee);
    if (!n) return { nombre: null, objeto: null };
    if (n.type === 'Identifier') return { nombre: n.name, objeto: null };
    if (n.type === 'MemberExpression') {
      const prop = n.property && (n.property.name ?? n.property.value);
      const obj = n.object;
      const objNombre = obj?.type === 'Identifier' ? obj.name : null;
      return { nombre: typeof prop === 'string' ? prop : null, objeto: objNombre };
    }
    return { nombre: null, objeto: null };
  }

  function claveDePlantillaEtiqueta(quasi) {
    const quasis = quasi?.quasis ?? [];
    const exprs = quasi?.expressions ?? [];
    let clave = '';
    for (let i = 0; i < quasis.length; i += 1) {
      const q = quasis[i];
      clave += typeof q.value?.cooked === 'string' ? q.value.cooked : (q.value?.raw ?? '');
      if (i < exprs.length) clave += `{${i}}`;
    }
    return { clave, exprs };
  }

  function buscaEnHuecos(exprs, ctx) {
    for (const expr of exprs) {
      if (!expr || typeof expr.start !== 'number') continue;
      const antesT = estado.usaT;
      const antesR = estado.usaR;
      transformaNodo(expr, { ...ctx, textPos: true, tipo: 'cadena', paren: false });
      estado.usaT = antesT;
      estado.usaR = antesR;
    }
  }

  function transformaEtiqueta(node, ctx) {
    const original = raw(node);
    const tag = desenvuelve(node.tag);
    if (!tag || tag.type !== 'Identifier' || tag.name !== 't') return original;
    const { clave, exprs } = claveDePlantillaEtiqueta(node.quasi);
    const valores = exprs.map((expr) => raw(expr).trim());
    registraFrase(clave, valores, lineaDe(node.start), 'cadena');
    buscaEnHuecos(exprs, ctx);
    return original;
  }

  function transformaTraductor(node, ctx) {
    const original = raw(node);
    const args = node.arguments ?? [];
    const primero = args[0] ? desenvuelve(args[0]) : null;
    if (!esLiteralTexto(primero)) return null;
    const clave = primero.value;
    const valores = [];
    const huecos = [];
    const segundo = args[1] ? desenvuelve(args[1]) : null;
    if (segundo && segundo.type === 'ArrayExpression') {
      for (const elem of segundo.elements ?? []) {
        if (!elem) continue;
        valores.push(raw(elem).trim());
        huecos.push(elem);
      }
    }
    registraFrase(clave, valores, lineaDe(node.start), 'cadena');
    buscaEnHuecos(huecos, ctx);
    return original;
  }

  function transformaLlamada(node, ctx) {
    const original = raw(node);
    const info = infoLlamada(node.callee);
    if (info.nombre === '_t' || info.nombre === '_r') return original;
    if (node.type === 'CallExpression' && info.objeto === null && info.nombre === 't') {
      const especial = transformaTraductor(node, ctx);
      if (especial !== null) return especial;
    }
    if (info.objeto === 'console') return original;
    if (node.type === 'NewExpression' && info.nombre === 'RegExp') return original;
    if (node.callee?.type === 'Identifier' && node.callee.name === 'RegExp') return original;

    const excluyeArgs = info.nombre !== null && METODOS_NO.has(info.nombre);
    const reps = [];
    const callee = node.callee;
    // El callee puede contener expresiones con frases (no en los métodos excluidos).
    if (callee && (!excluyeArgs || callee.type === 'Identifier')) {
      const nuevoCal = transformaNodo(callee, { ...ctx, textPos: false, paren: true });
      if (nuevoCal !== raw(callee)) reps.push({ start: callee.start, end: callee.end, text: nuevoCal });
    }
    if (!excluyeArgs) {
      for (const arg of node.arguments ?? []) {
        const nuevo = transformaNodo(arg, { ...ctx, textPos: false, paren: false });
        if (nuevo !== raw(arg)) reps.push({ start: arg.start, end: arg.end, text: nuevo });
      }
    }
    return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
  }

  function transformaNodo(node, ctx) {
    if (!node || typeof node.type !== 'string' || typeof node.start !== 'number') return '';
    const original = raw(node);
    if (ctx.allow === false) return original;

    const dir = directivaDe(node);
    if (dir === 'no') return original;
    let c = ctx;
    if (dir === 'textos') c = { ...ctx, directive: 'textos' };

    switch (node.type) {
      case 'Program':
        return transformaGeneric(node, c);
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'ImportExpression':
        return original;
      case 'TaggedTemplateExpression':
        return transformaEtiqueta(node, c);
      case 'ExportNamedDeclaration': {
        if (!node.declaration) return original;
        const nuevo = transformaNodo(node.declaration, c);
        if (nuevo === raw(node.declaration)) return original;
        return aplicaLocal(fuente, node.start, node.end, [{ start: node.declaration.start, end: node.declaration.end, text: nuevo }]);
      }
      case 'ExportDefaultDeclaration': {
        if (!node.declaration) return original;
        const nuevo = transformaNodo(node.declaration, c);
        if (nuevo === raw(node.declaration)) return original;
        return aplicaLocal(fuente, node.start, node.end, [{ start: node.declaration.start, end: node.declaration.end, text: nuevo }]);
      }
      case 'Literal':
      case 'StringLiteral':
        return transformaCadena(node, c);
      case 'TemplateLiteral':
        return transformaPlantilla(node, c);
      case 'JSXElement':
      case 'JSXFragment':
        return transformaJsx(node, c);
      case 'JSXExpressionContainer': {
        const expr = node.expression;
        if (!expr || expr.type === 'JSXEmptyExpression') return original;
        const nuevo = transformaNodo(expr, c);
        if (nuevo === raw(expr)) return original;
        return aplicaLocal(fuente, node.start, node.end, [{ start: expr.start, end: expr.end, text: nuevo }]);
      }
      case 'BinaryExpression':
        if (esComparacion(node.operator) || node.operator === '===' || node.operator === '!==' || node.operator === '==' || node.operator === '!=') return original;
        return transformaGeneric(node, { ...c, paren: true });
      case 'SwitchCase': {
        if (!node.test) return transformaGeneric(node, c);
        const reps = [];
        for (const cons of node.consequent ?? []) {
          const nuevo = transformaNodo(cons, c);
          if (nuevo !== raw(cons)) reps.push({ start: cons.start, end: cons.end, text: nuevo });
        }
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'AssignmentExpression': {
        const izquierda = node.left;
        if (izquierda?.type === 'MemberExpression') {
          const prop = izquierda.property;
          const nombre = prop && (prop.name ?? prop.value);
          if (nombre === 'name' || nombre === 'className') return original;
        }
        return transformaGeneric(node, c);
      }
      case 'LogicalExpression':
        return transformaGeneric(node, { ...c, paren: true });
      case 'UnaryExpression':
      case 'AwaitExpression':
      case 'YieldExpression':
        return transformaGeneric(node, { ...c, paren: true });
      case 'TSAsExpression':
      case 'TSSatisfiesExpression':
      case 'TSNonNullExpression':
      case 'TSTypeAssertion':
      case 'ParenthesizedExpression': {
        const reps = [];
        if (node.expression) {
          const nuevo = transformaNodo(node.expression, { ...c, paren: true });
          if (nuevo !== raw(node.expression)) reps.push({ start: node.expression.start, end: node.expression.end, text: nuevo });
        }
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'CallExpression':
      case 'NewExpression':
        return transformaLlamada(node, c);
      case 'ConditionalExpression': {
        const reps = [];
        const test = transformaNodo(node.test, { ...c, textPos: false, forzarTexto: false });
        if (test !== raw(node.test)) reps.push({ start: node.test.start, end: node.test.end, text: test });
        const cons = transformaNodo(node.consequent, c);
        if (cons !== raw(node.consequent)) reps.push({ start: node.consequent.start, end: node.consequent.end, text: cons });
        const alt = transformaNodo(node.alternate, c);
        if (alt !== raw(node.alternate)) reps.push({ start: node.alternate.start, end: node.alternate.end, text: alt });
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'Property':
      case 'ObjectProperty':
      case 'MethodDefinition':
      case 'PropertyDefinition':
      case 'TSPropertySignature':
        return transformaPropiedad(node, c);
      case 'MemberExpression': {
        const reps = [];
        if (node.object) {
          const nuevo = transformaNodo(node.object, { ...c, paren: true });
          if (nuevo !== raw(node.object)) reps.push({ start: node.object.start, end: node.object.end, text: nuevo });
        }
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'ArrowFunctionExpression': {
        const reps = [];
        for (const p of node.params ?? []) {
          const nuevo = transformaNodo(p, { ...c, textPos: false });
          if (nuevo !== raw(p)) reps.push({ start: p.start, end: p.end, text: nuevo });
        }
        const ctxBody = node.body?.type === 'BlockStatement' ? { ...c, textPos: false } : c;
        const cuerpo = transformaNodo(node.body, ctxBody);
        if (cuerpo !== raw(node.body)) reps.push({ start: node.body.start, end: node.body.end, text: cuerpo });
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'FunctionExpression':
      case 'FunctionDeclaration': {
        const reps = [];
        for (const p of node.params ?? []) {
          const nuevo = transformaNodo(p, { ...c, textPos: false });
          if (nuevo !== raw(p)) reps.push({ start: p.start, end: p.end, text: nuevo });
        }
        if (node.body) {
          const cuerpo = transformaNodo(node.body, { ...c, textPos: false });
          if (cuerpo !== raw(node.body)) reps.push({ start: node.body.start, end: node.body.end, text: cuerpo });
        }
        return reps.length ? aplicaLocal(fuente, node.start, node.end, reps) : original;
      }
      case 'JSXSpreadChild': {
        if (!node.expression) return original;
        const nuevo = transformaNodo(node.expression, c);
        if (nuevo === raw(node.expression)) return original;
        return aplicaLocal(fuente, node.start, node.end, [{ start: node.expression.start, end: node.expression.end, text: nuevo }]);
      }
      default:
        if (esNodoTipo(node)) return original;
        return transformaGeneric(node, c);
    }
  }

  const ctxInicial = { textPos: false, directive: null, tipo: 'cadena', allow: true, forzarTexto: false, paren: false };
  let transformado = transformaNodo(ast.program, ctxInicial);
  if (transformado === fuente) transformado = fuente;

  if ((estado.usaT || estado.usaR) && !esArchivoIdiomas) {
    const usados = [];
    if (estado.usaT) usados.push('_t');
    if (estado.usaR) usados.push('_r');
    const importLine = `import { ${usados.join(', ')} } from ${escaparCadena(CLIENTE)};`;
    if (transformado.startsWith('#!')) {
      const fin = transformado.indexOf('\n');
      if (fin < 0) transformado = `${transformado}\n${importLine}\n`;
      else transformado = `${transformado.slice(0, fin + 1)}${importLine}\n${transformado.slice(fin + 1)}`;
    } else {
      transformado = `${importLine}\n${transformado}`;
    }
  }

  return { frases, codigo: transformado };
}

function extensionValida(nombre) {
  const n = nombre.toLowerCase();
  if (n.endsWith('.d.ts') || n.endsWith('.d.mts') || n.endsWith('.d.cts')) return false;
  return ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].some((ext) => n.endsWith(ext));
}

function recorreArchivos(dir, out) {
  if (!fs.existsSync(dir)) return;
  const entradas = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entradas) {
    if (['node_modules', '.git', 'dist'].includes(e.name)) continue;
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) recorreArchivos(ruta, out);
    else if (extensionValida(e.name)) out.push(ruta);
  }
}

export function frases(raiz) {
  const raizAbs = path.resolve(raiz);
  const grupos = [
    ['web', ['src/web', 'src/puertos']],
    ['mesa', ['src/engine', 'src/shared', 'src/server', 'src/gm']],
  ];
  const archivos = [];
  for (const [, dirs] of grupos) {
    for (const dir of dirs) recorreArchivos(path.join(raizAbs, dir), archivos);
  }
  const porClave = new Map();
  for (const archivo of archivos) {
    const rel = path.relative(raizAbs, archivo).split(path.sep).join('/');
    if (rel.startsWith('src/web/motor/')) continue;
    const grupo = (rel.startsWith('src/web/') || rel.startsWith('src/puertos/')) ? 'web' : 'mesa';
    const codigo = fs.readFileSync(archivo, 'utf8');
    let resultado;
    try {
      resultado = analiza(codigo, archivo);
    } catch (error) {
      throw new Error(`${rel}: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const f of resultado.frases) {
      const donde = `${rel}:${f.linea}`;
      let entrada = porClave.get(f.clave);
      if (!entrada) {
        entrada = {
          clave: f.clave,
          grupo,
          donde: [donde],
          valores: [...f.valores],
          tipo: f.tipo,
        };
        porClave.set(f.clave, entrada);
      } else {
        if (grupo === 'mesa' && entrada.grupo !== 'mesa') {
          entrada.grupo = 'mesa';
          entrada.valores = [...f.valores];
          entrada.tipo = f.tipo;
        }
        if (!entrada.donde.includes(donde)) entrada.donde.push(donde);
      }
    }
  }
  return [...porClave.values()].sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
}
