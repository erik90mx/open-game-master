// Generador del motor: textos y estilos que usa la web a partir de las piezas reutilizadas.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseSync } from "vite";
import postcss from "postcss";
import { descritos, puertos, MOTOR } from "../src/puertos/alias.mjs";
const R = path.resolve(import.meta.dirname, ".."), M = MOTOR, LISTA = path.join(R, "motor.lista"), P = puertos(), D = descritos();
const PREFIJO_MOTOR = `${path.relative(R, MOTOR).split(path.sep).join("/")}/`;
const EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const CSS_MOTOR = ["globals.css", ...["kit", "panels", "motion-app", "sheet", "session", "furniture", "menus", "board", "board-parts", "maps", "theme-ornaments", "rulebook", "account", "appearance"].map((h) => `styles/${h}.css`)];
// Solo los usan Ajustes y Panel: viajan con esas páginas.
const CSS_CUENTA = ["styles/harness.css", "styles/setup.css"];
// Arte que piden nuestros estilos: se compila con la web y no depende de que el 5e esté encendido.
const ARTE = [...["oak-grain-v1", "ivy-oak-frame-v2", "autumn-moonflower-corner-v2", "elderwood-canopy-v1"].map((h) => `themes/woodland/${h}`), "ui/parchment-body"].map((h) => `/public/assets/${h}.webp`);
// El libro del motor viene en cuero y tinta sangre; aquí se tiñe con las variables del bosque.
const TINTES = {
  "styles/kit.css": {
    esperanza: "#d4ab3a #e3c15c #ecd287 212,171,58 232,196,90",
    flor: "#f4e0a6 #fdf7e7 #fbf6e9 #fffdf7 255,252,244",
    "corteza-clara": "#a6842a 120,96,50",
    corteza: "#8a6514 #5a4410 60,40,10",
    "corteza-honda": "#2a1c05 #3d2a08 #000 4,2,12 0,0,0",
    noche: "#151029 10,7,20",
    linea: "107,99,148",
  },
  "styles/appearance.css": {
    "corteza-honda": "#0002",
  },
  "styles/account.css": {
    flor: "#fdf3d0 #f4e0a6 #fff4c2",
    marfil: "233,230,244 255,190,170",
    esperanza: "#f4d37a #d4ab3a #f5b942 212,171,58 245,185,66",
    "corteza-clara": "#a87a1e 120,113,108",
    corteza: "#5a3e0c",
    "corteza-honda": "4,2,12 40,12,10",
    noche: "#120d1f",
    estres: "#a5b4fc 129,140,248 99,102,241",
    otono: "#d9701c",
    "dado-esperanza-1": "#fdba74 249,115,22",
    sangre: "#fca5a5 200,70,60 239,68,68 220,80,60 160,40,30 200,60,40",
  },
  "styles/rulebook.css": {
    "tinta-papel": "#2b1d0e #3a1a0a #3a2a16 #3f2d18 #5a3e20",
    pino: "#5a150b #6e1b10 #4a1208 #5a1a0c 110,27,16 90,21,11",
    otono: "#8e2317 #7a1f14 #7a200d #922610 #7a2a18 #a3281a #9a2a1b 142,35,23 122,31,20 120,30,18",
    "tinta-suave": "#6b4e2c #7a5a36 #8a6a42 #7a5b35 #5c4326 #8f7552",
    "linea-papel": "#a4845a #b2946a 138,106,66 110,80,40 176,110,50 206,184,130",
    "corteza-clara": "#c9ad6a 212,171,58",
    corteza: "#6f5b38 #a38c60 80,50,20 70,40,12 50,28,8 60,36,14 112,72,26 60,30,8 40,20,5",
    "corteza-honda": "3,1,8 22,5,3 18,4,3 10,2,2 46,12,8 20,5,2 0,0,0",
    papel: "#fdf1d6 #fdf3dc #f6ecd3 255,248,230 248,240,217 239,226,194 255,220,170 244,224,166 255,255,255",
    marfil: "#fcf5e2 253,243,222 252,246,230 251,244,226 248,234,204",
    "papel-hondo": "#d9c89f #c3ab7c #eadcb8 #f1e5c7",
    hiedra: "226,168,52 168,118,42 176,140,70",
    flor: "#e3c15c #fdf4d8 #f4e0a6 #95761f",
  },
};
const IDIOMAS_MOTOR = ["fr", "de", "zh", "tr", "ru"];
const FIJOS = [
  "/LICENSE",
  "/scripts/lib/register-alias.mjs",
  "/scripts/lib/font-rem.mjs",
  "/scripts/postcss-font-rem.mjs",
  "/src/lib/i18n/es.json",
  "/src/lib/i18n/fr.json",
  "/src/lib/i18n/de.json",
  "/src/lib/i18n/zh.json",
  "/src/lib/i18n/tr.json",
  "/src/lib/i18n/ru.json",
  ...[...CSS_MOTOR, ...CSS_CUENTA].map((h) => `/src/app/${h}`),
  ...ARTE,
  "/src/types/dice-box-threejs.d.ts",
];
const correr = (args, opts = {}) => {
  const r = spawnSync(args[0], args.slice(1), { cwd: R, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) throw new Error(`Falló ${args.join(" ")}: ${(r.stderr || r.stdout || "").trim()}`);
  return r.stdout ?? "";
};
// Con `tipos`, lo que mira TypeScript; sin él, lo que de verdad se ejecuta.
function imports(archivo, codigo, tipos) {
  const deTipo = (entradas) => !tipos && entradas.length > 0 && entradas.every((x) => x.isType);
  const m = parseSync(archivo, codigo).module, out = (m?.staticImports ?? []).filter((i) => !deTipo(i.entries)).map((i) => i.moduleRequest.value);
  for (const e of m?.staticExports ?? []) for (const x of e.entries) if (x.moduleRequest && !deTipo([x])) out.push(x.moduleRequest.value);
  for (const d of m?.dynamicImports ?? []) { const s = codigo.slice(d.start, d.end).match(/^import\(\s*(["'])(.*?)\1\s*\)$/s); if (s) out.push(s[2]); }
  return out;
}
function listar(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "dist"].includes(e.name)) continue;
    const a = path.join(dir, e.name);
    if (e.isDirectory()) listar(a, out); else if (EXT.has(path.extname(e.name).toLowerCase())) out.push(path.relative(R, a).split(path.sep).join("/"));
  }
  return out;
}
const arbol = () => {
  if (!fs.existsSync(LISTA) || !fs.existsSync(path.join(M, ".git"))) return null;
  try { return new Set(correr(["git", "-C", M, "ls-tree", "-r", "--name-only", "HEAD"]).split("\n").filter(Boolean)); } catch { return null; }
};
const existe = (rel, a) => {
  if (a) return a.has(rel);
  try { return fs.statSync(path.join(M, rel)).isFile(); } catch { return false; }
};
function leerMotor(rel) {
  const abs = path.join(M, rel);
  if (fs.existsSync(abs)) return fs.readFileSync(abs, "utf8");
  try { return correr(["git", "-C", M, "show", `HEAD:${rel}`]); } catch { return null; }
}
function candidatos(base) {
  const out = [base];
  if (!path.posix.extname(base)) for (const e of [".ts", ".tsx", ".json", ".js", ".mjs", ".cjs", ".mts", ".cts"]) out.push(base + e);
  for (const e of [".ts", ".tsx", ".js", ".mjs", ".json"]) out.push(`${base}/index${e}`);
  return out;
}
function resolver(tipo, desde, spec, a, tipos) {
  const enMotor = (b) => { if (b.startsWith("../")) return null; for (const c of candidatos(b)) if (tipo === "m" ? existe(c, a) : fs.existsSync(path.join(R, c))) return [tipo, c]; return null; };
  if (spec.startsWith("@/")) { if (P.has(spec) || (tipos && D.has(spec))) return null; for (const c of candidatos(`src/${spec.slice(2)}`)) if (existe(c, a)) return ["m", c]; return null; }
  if (!spec.startsWith(".")) return null;
  const rel = path.posix.normalize(path.posix.join(path.posix.dirname(desde), spec));
  // Un puerto que envuelve el original por ruta relativa también lo cuenta como pieza del motor.
  if (tipo !== "m" && rel.startsWith(PREFIJO_MOTOR)) { const c = candidatos(rel.slice(PREFIJO_MOTOR.length)).find((x) => existe(x, a)); return c ? ["m", c] : null; }
  return enMotor(rel);
}
function recorrer(raices, tipos, fuera = []) {
  const a = arbol(), vistos = new Set([...raices, ...fuera].map((r) => `p:${r}`)), motor = new Set(), cola = raices.map((r) => ["p", r]);
  const meter = (t, r) => { const k = `${t}:${r}`; if (!vistos.has(k)) { vistos.add(k); cola.push([t, r]); } };
  while (cola.length) {
    const [tipo, rel] = cola.shift();
    if (tipo === "m") motor.add(rel);
    if (!EXT.has(path.posix.extname(rel).toLowerCase())) continue;
    const cod = tipo === "m" ? leerMotor(rel) : fs.readFileSync(path.join(R, rel), "utf8");
    if (cod !== null) for (const s of imports(rel, cod, tipos)) { const d = resolver(tipo, rel, s, a, tipos); if (d) meter(d[0], d[1]); }
  }
  return motor;
}
export function calcularLista() {
  const fuentes = ["src", "test", "tools"].flatMap((d) => listar(path.join(R, d))).filter((r) => !r.startsWith("src/web/motor/"));
  return [...new Set([...recorrer(fuentes, true), ...recorrer(fuentes, false)].map((r) => `/${r}`).concat(FIJOS))].sort();
}
// Un color sin tinte detiene la construcción. De paso, 13 px como mínimo y nada de mayúsculas espaciadas.
function tenir(css, tinte) {
  if (!tinte) return css;
  const tinta = new Map(Object.entries(tinte).flatMap(([v, colores]) => colores.split(" ").map((c) => [c, `var(--${v})`])));
  const de = (c) => { if (!tinta.has(c)) throw new Error(`[motor] color sin tinte: ${c}`); return tinta.get(c); };
  const raiz = postcss.parse(css);
  raiz.walkDecls((d) => {
    if (d.prop === "letter-spacing" || d.prop === "text-transform") { d.remove(); return; }
    if (d.prop === "font-size" && /^0?\.\d+rem$/.test(d.value) && parseFloat(d.value) < 0.8125) d.value = "var(--tam-13)";
    d.value = d.value.replace(/#[0-9a-f]{3,8}\b/gi, (c) => de(c.toLowerCase()))
      .replace(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g, (_, r, g, b, a) => `color-mix(in srgb, ${de(`${r},${g},${b}`)} ${+(a * 100).toFixed(1)}%, transparent)`);
  });
  return raiz.toString();
}
function recortarCss(css, usa) {
  const raiz = postcss.parse(css), movimientos = new Set();
  raiz.walkRules((regla) => {
    if (regla.parent?.type === "atrule" && /keyframes$/.test(regla.parent.name)) return;
    const s = regla.selectors.filter((q) => {
      const c = [...q.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
      // La píldora viajera usa atributos data-pill en lugar de clases; las pestañas
      // normales siguen fuera porque son globales y sí pueden ser nuestras.
      const pildora = /\[data-pill-/.test(q) && !/^\s*\[role="tablist"\]/.test(q);
      // Sin clase fuera de :not() la regla es global y alcanzaría lo nuestro. Las ventanas son siempre del motor.
      const suya = /\[role="dialog"\]/.test(q) || pildora || /\.-?[A-Za-z_]/.test(q.replace(/:not\([^()]*\)/g, ""));
      return suya && (pildora || c.length) && c.every(usa) && !/data-theme|data-lettering/.test(q);
    });
    if (s.length) regla.selectors = s; else regla.remove();
  });
  raiz.walkDecls(/^(animation|animation-name|--animate-.*)$/, (d) => d.value.split(/[\s,]+/).forEach((v) => movimientos.add(v)));
  raiz.walkAtRules((a) => {
    // Importar y decirle a Tailwind qué carpetas mirar son asunto de cada hoja principal.
    if (a.name === "import" || a.name === "source") a.remove();
    else if (/keyframes$/.test(a.name) && a.parent.type === "root" && !movimientos.has(a.params)) a.remove();
  });
  let n = 1;
  while (n) { n = 0; raiz.walkAtRules((a) => { if (a.nodes && !a.nodes.length && a.name !== "theme") { a.remove(); n++; } }); }
  return raiz.toString();
}
function variablesSinDefinir(css, fuente) {
  const usadas = new Set([...`${css}\n${fuente}`.matchAll(/var\(\s*--([A-Za-z0-9_-]+)/g)].map((m) => m[1]));
  const definidas = new Set([...css.matchAll(/--([A-Za-z0-9_-]+)\s*:/g)].map((m) => m[1]));
  const recoger = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const a = path.join(dir, e.name);
      if (e.isDirectory()) { if (!["node_modules", ".git"].includes(e.name)) recoger(a); }
      else if (e.name.endsWith(".css")) for (const m of fs.readFileSync(a, "utf8").matchAll(/--([A-Za-z0-9_-]+)\s*:/g)) definidas.add(m[1]);
    }
  };
  recoger(path.join(R, "src"));
  return [...usadas].filter((v) => !definidas.has(v)).sort();
}
function literales(codigo, archivo) {
  const salida = new Set();
  const programa = parseSync(archivo, codigo).program;
  const recorrer = (nodo) => {
    if (!nodo || typeof nodo !== "object") return;
    if (nodo.type === "Literal" && typeof nodo.value === "string") salida.add(nodo.value);
    else if (nodo.type === "StringLiteral" && typeof nodo.value === "string") salida.add(nodo.value);
    else if (nodo.type === "TemplateLiteral" && Array.isArray(nodo.expressions) && nodo.expressions.length === 0) {
      for (const parte of nodo.quasis ?? []) if (typeof parte?.value?.cooked === "string") salida.add(parte.value.cooked);
    }
    for (const [clave, valor] of Object.entries(nodo)) {
      if (clave === "loc" || clave === "start" || clave === "end" || clave === "extra") continue;
      if (Array.isArray(valor)) for (const hijo of valor) recorrer(hijo);
      else if (valor && typeof valor === "object") recorrer(valor);
    }
  };
  recorrer(programa);
  return salida;
}
// En DH la campaña es partida y el Director de juego, DJ. «Open Game Master» es el nombre del proyecto.
const conDJ = (texto) => texto.replace(/(?<!\bOpen )\bGame Master\b|\bGM\b|\bDirector de juego\b/gi, "DJ").replace(/\b([Cc])ampaña/g, (_, c) => (c === "C" ? "Partida" : "partida"));
function catalogoTraducido(es, codigoPorArchivo) {
  const claves = new Set();
  for (const [archivo, codigo] of codigoPorArchivo) for (const clave of literales(codigo, archivo)) claves.add(clave);
  const messages = {}, contexts = {}, plurals = {};
  for (const clave of [...claves].sort()) {
    if (Object.hasOwn(es.messages ?? {}, clave)) messages[clave] = conDJ(es.messages[clave]);
    if (Object.hasOwn(es.contexts ?? {}, clave)) {
      contexts[clave] = Object.fromEntries(Object.entries(es.contexts[clave]).map(([contexto, texto]) => [contexto, conDJ(texto)]));
    }
  }
  for (const [par, formas] of Object.entries(es.plurals ?? {})) {
    const [uno, otro] = par.split("\0");
    if (!claves.has(uno) && !claves.has(otro)) continue;
    plurals[par] = Array.isArray(formas) ? formas.map(conDJ) : Object.fromEntries(Object.entries(formas).map(([clave, texto]) => [clave, conDJ(texto)]));
  }
  const orden = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  return { messages: orden(messages), contexts: orden(contexts), plurals: orden(plurals) };
}
// Sin cambios no se reescribe: con fecha nueva, despliega.sh creería vieja la web ya compilada.
function escribe(ruta, texto) {
  if (fs.existsSync(ruta) && fs.readFileSync(ruta, "utf8") === texto) return;
  fs.writeFileSync(ruta, texto);
}

// Los textos que solo usa una página perezosa viajan con ella, no en la descarga inicial.
const PARTES = { mesa: "src/web/pages/Partida.tsx", cuenta: "src/web/pages/Cuenta.tsx" };
function reparte(es, codigoDe, todos) {
  const catalogo = (archivos) => catalogoTraducido(es, archivos.map(codigoDe).filter(([, codigo]) => codigo));
  const resta = (de, menos) => Object.fromEntries(Object.entries(de).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([c]) => !Object.hasOwn(menos[k], c)))]));
  const partes = Object.entries(PARTES).map(([nombre, raiz]) => [nombre, catalogo([...recorrer([raiz], false)])]);
  const inicial = catalogo([...recorrer(["src/web/main.tsx"], false, Object.values(PARTES))]);
  // Lo que no alcanza ni la entrada ni una parte se queda en el inicial: nunca falta un texto.
  const sueltos = partes.reduce((quedan, [, parte]) => resta(quedan, parte), catalogo(todos));
  for (const k of Object.keys(inicial)) inicial[k] = { ...sueltos[k], ...inicial[k] };
  return { inicial, partes: partes.map(([nombre, parte]) => [nombre, resta(parte, inicial)]) };
}
const vacio = () => ({ messages: {}, contexts: {}, plurals: {} });
const ordena = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));

function traduceParte(parteEs, idioma) {
  if (!idioma) return vacio();
  const messages = {};
  for (const clave of Object.keys(parteEs.messages ?? {})) {
    if (Object.hasOwn(idioma.messages ?? {}, clave)) messages[clave] = idioma.messages[clave];
  }
  const contexts = {};
  for (const [clave, propios] of Object.entries(parteEs.contexts ?? {})) {
    const delIdioma = idioma.contexts?.[clave];
    if (!delIdioma) continue;
    const contextos = {};
    for (const contexto of Object.keys(propios)) {
      if (Object.hasOwn(delIdioma, contexto)) contextos[contexto] = delIdioma[contexto];
    }
    if (Object.keys(contextos).length > 0) contexts[clave] = contextos;
  }
  const plurals = {};
  for (const clave of Object.keys(parteEs.plurals ?? {})) {
    if (Object.hasOwn(idioma.plurals ?? {}, clave)) plurals[clave] = idioma.plurals[clave];
  }
  return { messages: ordena(messages), contexts: ordena(contexts), plurals: ordena(plurals) };
}
function leeCorrecciones(idioma) {
  const ruta = path.join(R, "content/idiomas", `motor.${idioma}.json`);
  if (!fs.existsSync(ruta)) return null;
  return JSON.parse(fs.readFileSync(ruta, "utf8"));
}

function ponCorrecciones(partes, duenos, correcciones) {
  if (!correcciones) return;
  for (const campo of ["messages", "contexts", "plurals"]) {
    for (const [clave, valor] of Object.entries(correcciones[campo] ?? {})) {
      const nombre = duenos[campo].get(clave) ?? "textos";
      const parte = partes.get(nombre) ?? partes.get("textos");
      if (campo === "contexts" && valor && typeof valor === "object" && !Array.isArray(valor)) {
        parte.contexts[clave] = { ...(parte.contexts[clave] ?? {}), ...valor };
      } else {
        parte[campo][clave] = valor;
      }
    }
  }
}

function escribeIdiomas(dir, esPartes) {
  const duenos = { messages: new Map(), contexts: new Map(), plurals: new Map() };
  for (const [nombre, parte] of esPartes) {
    for (const campo of ["messages", "contexts", "plurals"]) {
      for (const clave of Object.keys(parte[campo] ?? {})) {
        if (!duenos[campo].has(clave)) duenos[campo].set(clave, nombre);
      }
    }
  }
  for (const idioma of ["en", ...IDIOMAS_MOTOR]) {
    const propio = idioma === "en" ? null : JSON.parse(leerMotor(`src/lib/i18n/${idioma}.json`) ?? "{}");
    const partes = new Map();
    for (const [nombre, parteEs] of esPartes) {
      // Inglés es la fuente: solo lleva las correcciones de su archivo.
      partes.set(nombre, idioma === "en" ? vacio() : traduceParte(parteEs, propio));
    }
    ponCorrecciones(partes, duenos, leeCorrecciones(idioma));
    for (const parte of partes.values()) {
      parte.messages = ordena(parte.messages);
      parte.contexts = ordena(parte.contexts);
      parte.plurals = ordena(parte.plurals);
    }
    for (const [nombre, parte] of partes) {
      escribe(path.join(dir, `${nombre}.${idioma}.gen.json`), `${JSON.stringify(parte, null, 2)}\n`);
    }
  }
}

export function genera() {
  if (!fs.existsSync(path.join(M, "src"))) throw new Error("Falta el motor: npm run motor");
  const dir = path.join(R, "src/web/motor");
  fs.mkdirSync(dir, { recursive: true });
  const raices = listar(path.join(R, "src/web")).filter((r) => !r.startsWith("src/web/motor/"));
  const alcanzados = [...recorrer(raices, false)];
  const codigoPorArchivo = alcanzados.map((r) => [r, leerMotor(r) ?? ""]).filter(([, codigo]) => codigo.length > 0);
  const fuente = codigoPorArchivo.map(([, codigo]) => codigo).join("\n");
  const es = JSON.parse(leerMotor("src/lib/i18n/es.json") ?? "{}");
  const codigos = new Map(codigoPorArchivo);
  const { inicial: catalogo, partes } = reparte(es, (r) => [r, codigos.get(r) ?? ""], alcanzados);
  const textos = [["textos", catalogo], ...partes.map(([nombre, parte]) => [`textos-${nombre}`, parte])];
  for (const [nombre, parte] of textos) escribe(path.join(dir, `${nombre}.gen.json`), `${JSON.stringify(parte, null, 2)}\n`);
  escribeIdiomas(dir, new Map(textos.map(([nombre, parte]) => [nombre.startsWith("textos-") ? nombre : "textos", parte])));
  // Cuentan también las clases del motor que nombran nuestras pantallas.
  const nuestro = raices.map((r) => fs.readFileSync(path.join(R, r), "utf8")).join("\n");
  const usadas = new Set([...`${fuente}\n${nuestro}`.matchAll(/["`]([^"`\n]*)["`]/g)].flatMap((m) => m[1].split(/\s+/)));
  // Clases armadas con plantilla (`rb-h${n}`): vale cualquiera que empiece igual.
  const prefijos = [...usadas].map((u) => u.match(/^([\w-]*-[\w-]*)\$\{/)?.[1] ?? "").filter((p) => p.length > 3);
  const usa = (k) => usadas.has(k) || prefijos.some((p) => k.startsWith(p));
  const viste = (hojas) => hojas.map((h) => tenir(recortarCss(leerMotor(`src/app/${h}`) ?? "", usa), TINTES[h])).join("\n");
  const css = viste(CSS_MOTOR), deCuenta = viste(CSS_CUENTA);
  escribe(path.join(dir, "estilos.gen.css"), `${css}\n`);
  escribe(path.join(dir, "estilos-cuenta.gen.css"), `${deCuenta}\n`);
  const sinDefinir = variablesSinDefinir(`${css}\n${deCuenta}`, fuente);
  if (sinDefinir.length) console.warn(`[motor] variables sin definir: ${sinDefinir.join(", ")}`);
  return { textos: textos.map(([nombre, parte]) => `${nombre} ${Object.keys(parte.messages).length}`).join(", "), contextos: Object.keys(catalogo.contexts).length, plurales: Object.keys(catalogo.plurals).length, estilos: css.length, sinDefinir };
}
const principal = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (principal) {
  const orden = process.argv[2] ?? "genera";
  if (orden === "genera") { const r = genera(); console.log(`${r.textos}; estilos: ${r.estilos} bytes.`); }
  else { console.error("Uso: node tools/genera.mjs [genera]"); process.exitCode = 1; }
}
