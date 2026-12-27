#!/usr/bin/env node
// Parche de arranque: acomoda la pantalla del juego cuando el teclado del
// celular está abierto; es el mismo cambio que
// https://github.com/Lebbitheplow/open-game-master/pull/1547 mientras el
// proyecto lo revisa. Corre antes de `node server.js` en cada arranque del
// contenedor: pone teclado.js y teclado.css en los trozos estáticos de un
// Next.js ya compilado. Todo se calcula en memoria y solo se escribe si todas
// las anclas cuadran. Sin dependencias.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const carpeta = path.resolve(process.argv[2] || "/app/.next");
const chunksDir = path.join(carpeta, "static", "chunks");
const marca = path.join(carpeta, "odm-teclado.json");

// Una sola línea de salida, siempre con código 0.
const salir = (texto) => {
  process.stdout.write("[teclado] " + texto + "\n");
  process.exit(0);
};
const fallo = (motivo) => salir("no se aplicó: " + motivo + "; el juego arranca sin el cambio");

const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Cita de un trozo: barra, nombre y fin de nombre.
const menciona = (texto, nombre) => {
  if (!texto.includes(nombre)) return false;
  return new RegExp("/" + escapar(nombre) + "(?![\\w.-])").test(texto);
};

// Citas de un nombre en un texto.
const contar = (texto, nombre) => {
  if (!texto.includes(nombre)) return 0;
  const re = new RegExp("/" + escapar(nombre) + "(?![\\w.-])", "g");
  return (texto.match(re) || []).length;
};

// Sustituye /viejo por /nuevo y cuenta las referencias.
const reemplazar = (texto, viejo, nuevo, contador) => {
  const re = new RegExp("/" + escapar(viejo) + "(?![\\w.-])", "g");
  return texto.replace(re, () => {
    if (contador) contador.n += 1;
    return "/" + nuevo;
  });
};

// Escritura por temporal + rename, conservando los permisos.
const escribir = (destino, contenido, modo) => {
  const tmp = path.join(
    path.dirname(destino),
    "." + path.basename(destino) + ".odm-" + process.pid + "-" + crypto.randomBytes(4).toString("hex"),
  );
  try {
    fs.writeFileSync(tmp, contenido, { mode: modo });
    fs.chmodSync(tmp, modo);
    fs.renameSync(tmp, destino);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // el temporal no llegó a existir
    }
    throw error;
  }
};

const nombreOdM = (nombre, contenido) => {
  const ext = path.extname(nombre);
  const base = nombre.slice(0, -ext.length);
  const hash = crypto.createHash("sha256").update(contenido).digest("hex").slice(0, 8);
  return base + "-odm" + hash + ext;
};

// Camina un árbol y junta los archivos que pasan el filtro.
const recorrer = (dir, filtro, salida) => {
  let entradas;
  try {
    entradas = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entrada of entradas) {
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) recorrer(ruta, filtro, salida);
    else if (entrada.isFile() && filtro(entrada.name)) salida.push(ruta);
  }
};

const main = () => {
  // La marca dice que este .next ya se parcheó.
  if (fs.existsSync(marca)) return salir("ya estaba puesto");

  const tecladoJs = fs.readFileSync(path.join(AQUI, "teclado.js"), "utf8");
  const tecladoCss = fs.readFileSync(path.join(AQUI, "teclado.css"), "utf8");

  // Trozos originales: se ignoran los que ya salieron de este parche.
  let nombres;
  try {
    nombres = fs.readdirSync(chunksDir);
  } catch {
    return fallo("no existe " + chunksDir);
  }
  const trozos = new Map();
  for (const nombre of nombres) {
    if (!/\.(js|css)$/.test(nombre) || /-odm[0-9a-f]{8}\.(js|css)$/.test(nombre)) continue;
    trozos.set(nombre, {
      nombre,
      ext: path.extname(nombre).slice(1),
      contenido: fs.readFileSync(path.join(chunksDir, nombre), "utf8"),
    });
  }
  const js = [...trozos.values()].filter((t) => t.ext === "js");
  const css = [...trozos.values()].filter((t) => t.ext === "css");

  // Una versión que ya trae el cambio no se toca.
  for (const trozo of trozos.values()) {
    if (trozo.contenido.includes("data-keyboard")) {
      return salir("esta versión ya trae el cambio; no se toca nada");
    }
  }

  // Ancla única sumando todos los trozos.
  const unico = (lista, fuente, nombre) => {
    const re = new RegExp(fuente, "g");
    const hallados = [];
    for (const trozo of lista) {
      let m;
      while ((m = re.exec(trozo.contenido)) !== null) {
        hallados.push({ trozo, indice: m.index, grupos: m });
        if (m.index === re.lastIndex) re.lastIndex += 1;
      }
    }
    if (hallados.length !== 1) {
      fallo(
        hallados.length === 0
          ? "falta el ancla " + nombre
          : "el ancla " + nombre + " aparece " + hallados.length + " veces",
      );
    }
    return hallados[0];
  };

  const unicoEn = (texto, fuente, nombre) => {
    const re = new RegExp(fuente, "g");
    const hallados = [...texto.matchAll(re)];
    if (hallados.length !== 1) {
      fallo(
        hallados.length === 0
          ? "falta el ancla " + nombre
          : "el ancla " + nombre + " aparece " + hallados.length + " veces",
      );
    }
    return hallados[0];
  };

  // Ediciones por trozo; los índices son sobre el contenido original.
  const ediciones = new Map();
  const anadir = (trozo, indice, borrar, texto) => {
    if (!ediciones.has(trozo.nombre)) ediciones.set(trozo.nombre, []);
    ediciones.get(trozo.nombre).push({ indice, borrar, texto });
  };

  // (a) Caja del compositor: data-keyboard con el hook del teclado.
  const caja = unico(
    js,
    '"form",\\{onSubmit:([\\w$]+),className:"glass session-desk cine-desk',
    '"form",{onSubmit:…,className:"glass session-desk cine-desk',
  );
  const idEnvio = caja.grupos[1];
  const reNombres = /\{text:[\w$]+,setText:[\w$]+,field:([\w$]+),choices:\(0,([\w$]+)\.useMemo\)/g;
  let nombresHook = null;
  let mn;
  while ((mn = reNombres.exec(caja.trozo.contenido)) !== null && mn.index < caja.indice) {
    nombresHook = mn;
  }
  if (!nombresHook) return fallo("falta el ancla de nombres antes de la caja");
  // Tan cerca de la caja que solo puede ser la del mismo componente.
  if (caja.indice - nombresHook.index > 400) {
    return fallo("el ancla de nombres está a " + (caja.indice - nombresHook.index) + " caracteres de la caja");
  }
  const campo = nombresHook[1];
  const react = nombresHook[2];
  const prefijo = '"form",{onSubmit:' + idEnvio + ",";
  const posCaja = caja.trozo.contenido.indexOf(prefijo, caja.indice);
  if (posCaja < 0) return fallo("falta el ancla de la caja");
  anadir(
    caja.trozo,
    posCaja + prefijo.length,
    0,
    `"data-keyboard":globalThis.odmTeclado(${react},${campo})?"":void 0,`,
  );

  // (b) Crónica: la barra de desplazamiento y la altura del panel.
  const cronica = unico(js, 'className:"session-transcript flex-1 overflow-y-auto"', 'className:"session-transcript flex-1 overflow-y-auto"');
  const textoCronica = cronica.trozo.contenido;
  const inicioH = textoCronica.lastIndexOf("onScroll:function(){", cronica.indice);
  if (inicioH < 0) return fallo("falta el ancla onScroll:function(){ antes de la crónica");
  const H = textoCronica.slice(inicioH, cronica.indice);
  const guarda = unicoEn(H, "([\\w$]+)\\.scrollTop<([\\w$]+)\\.current-1&&", "E.scrollTop<TOP.current-1&&");
  const elemento = guarda[1];
  const tope = guarda[2];

  const asignacion = unicoEn(
    H,
    escapar(tope) + "\\.current=" + escapar(elemento) + "\\.scrollTop",
    tope + ".current=" + elemento + ".scrollTop",
  );
  // La altura del panel se guarda en el propio elemento: sin ref nueva.
  anadir(cronica.trozo, inicioH + guarda.index, guarda[0].length,
    "(" + elemento + ".odmPane||0)===" + elemento + ".clientHeight&&" + guarda[0]);
  anadir(cronica.trozo, inicioH + asignacion.index, asignacion[0].length,
    asignacion[0] + "," + elemento + ".odmPane=" + elemento + ".clientHeight");

  // El ResizeObserver de la crónica: ancla única, mismo trozo y antes de H.
  const obs = unico(
    js,
    "new ResizeObserver\\(\\(\\)=>\\{([\\w$]+)\\.current&&\\(([\\w$]+)\\.scrollTop=\\2\\.scrollHeight\\)\\}\\)",
    "new ResizeObserver(()=>{A.current&&(E.scrollTop=E.scrollHeight)})",
  );
  if (obs.trozo !== cronica.trozo || obs.indice >= inicioH) {
    return fallo("el ancla new ResizeObserver(...) no está antes de la crónica en el mismo trozo");
  }
  const cerca = obs.grupos[1];
  const elemento2 = obs.grupos[2];
  anadir(cronica.trozo, obs.indice, obs.grupos[0].length,
    "new ResizeObserver(()=>{" + cerca + ".current&&(" + elemento2 + ".scrollTop=" +
      elemento2 + ".scrollHeight)," + elemento2 + ".odmPane=" + elemento2 + ".clientHeight})");

  // (c) CSS: el hueco bajo la última línea y los bloques del teclado.
  const cssNth = unico(
    css,
    "\\.cine-chat:has\\(\\.hand\\)>\\.session-transcript>div>:nth-last-child\\(2\\)\\{margin-bottom:0\\}",
    ".cine-chat:has(.hand)>.session-transcript>div>:nth-last-child(2){margin-bottom:0}",
  );
  const cssRail = unico(css, "@keyframes hand-rail-in\\{", "@keyframes hand-rail-in{");
  anadir(cssNth.trozo, cssNth.indice, 0, ".cine-chat:has(.hand)>.session-transcript>div{padding-bottom:.5rem}");
  anadir(cssRail.trozo, cssRail.indice, 0, tecladoCss);

  // Contenido nuevo de cada trozo tocado, con las ediciones aplicadas.
  const aplicar = (texto, lista) => {
    const orden = [...lista].sort((a, b) => a.indice - b.indice);
    let limite = 0;
    for (const e of orden) {
      if (e.indice < limite) throw new Error("ediciones solapadas en el trozo");
      limite = e.indice + e.borrar;
    }
    let salida = texto;
    for (let i = orden.length - 1; i >= 0; i -= 1) {
      const e = orden[i];
      salida = salida.slice(0, e.indice) + e.texto + salida.slice(e.indice + e.borrar);
    }
    return salida;
  };

  const base = new Map();
  for (const [nombre, lista] of ediciones) {
    base.set(nombre, aplicar(trozos.get(nombre).contenido, lista));
  }
  // El hook va al principio del trozo de la caja.
  base.set(caja.trozo.nombre, tecladoJs + "\n" + base.get(caja.trozo.nombre));

  // (e) Nombres nuevos y cadena de trozos que citan a los cambiados.
  const tocados = new Set(base.keys());
  let nombresNuevos = new Map();
  for (const nombre of tocados) nombresNuevos.set(nombre, nombreOdM(nombre, base.get(nombre)));

  let finales = null;
  let archivos = null;
  for (let vuelta = 1; ; vuelta += 1) {
    if (vuelta > 100) return fallo("ciclo al renombrar los trozos");

    // Trozos intactos que citan algún nombre viejo: entran en la cadena.
    let crecio = false;
    for (const trozo of js) {
      if (tocados.has(trozo.nombre)) continue;
      let cita = false;
      for (const nombre of tocados) {
        if (menciona(trozo.contenido, nombre)) {
          cita = true;
          break;
        }
      }
      if (cita) {
        tocados.add(trozo.nombre);
        base.set(trozo.nombre, trozo.contenido);
        crecio = true;
      }
    }

    const contenidos = new Map();
    for (const nombre of tocados) {
      let texto = base.get(nombre);
      for (const [viejo, nuevo] of nombresNuevos) {
        if (viejo === nombre) continue; // una cita a sí mismo no converge
        texto = reemplazar(texto, viejo, nuevo, null);
      }
      contenidos.set(nombre, texto);
    }

    const siguientes = new Map();
    for (const nombre of tocados) siguientes.set(nombre, nombreOdM(nombre, contenidos.get(nombre)));

    const estable =
      !crecio &&
      siguientes.size === nombresNuevos.size &&
      [...siguientes].every(([nombre, nuevo]) => nombresNuevos.get(nombre) === nuevo);
    if (estable) {
      finales = contenidos;
      archivos = siguientes;
      break;
    }
    nombresNuevos = siguientes;
  }

  // (d) Sintaxis de cada JS cambiado.
  for (const [viejo, contenido] of finales) {
    if (path.extname(viejo) !== ".js") continue;
    try {
      new vm.Script(contenido);
    } catch (error) {
      return fallo("el trozo " + archivos.get(viejo) + " no compila: " + error.message);
    }
  }

  // (f) Los manifiestos y páginas del servidor apuntan a los nombres nuevos.
  const servidor = [];
  recorrer(
    path.join(carpeta, "server", "app"),
    (nombre) => nombre.endsWith("_client-reference-manifest.js") || /\.(html|rsc|body)$/.test(nombre),
    servidor,
  );
  for (const entrada of fs.readdirSync(path.join(carpeta, "server"), { withFileTypes: true })) {
    if (entrada.isFile() && /\.(js|json)$/.test(entrada.name)) servidor.push(path.join(carpeta, "server", entrada.name));
  }
  for (const entrada of fs.readdirSync(carpeta, { withFileTypes: true })) {
    if (entrada.isFile() && entrada.name.endsWith(".json") && entrada.name !== "odm-teclado.json") {
      servidor.push(path.join(carpeta, entrada.name));
    }
  }

  const referencias = { n: 0 };
  const citadosPorServidor = new Set();
  const cambiosServidor = new Map();
  // Cuenta las citas nuevas también en lo que ya estaba a medias: una corrida
  // cortada y completada después da el mismo número.
  for (const ruta of new Set(servidor)) {
    let texto;
    try {
      texto = fs.readFileSync(ruta, "utf8");
    } catch {
      continue;
    }
    let nuevoTexto = texto;
    for (const [viejo, nuevo] of archivos) {
      nuevoTexto = reemplazar(nuevoTexto, viejo, nuevo, null);
    }
    for (const [, nuevo] of archivos) {
      const citas = contar(nuevoTexto, nuevo);
      if (citas === 0) continue;
      citadosPorServidor.add(nuevo);
      referencias.n += citas;
    }
    if (nuevoTexto !== texto) cambiosServidor.set(ruta, nuevoTexto);
  }

  // Cada trozo nuevo debe citarlo otro trozo o algún archivo del servidor.
  const contenidoFinal = new Map();
  for (const trozo of js) {
    contenidoFinal.set(trozo.nombre, finales.has(trozo.nombre) ? finales.get(trozo.nombre) : trozo.contenido);
  }
  for (const [viejo, nuevo] of archivos) {
    let citado = false;
    for (const [nombre, contenido] of contenidoFinal) {
      if (nombre !== viejo && menciona(contenido, nuevo)) {
        citado = true;
        break;
      }
    }
    if (!citado && !citadosPorServidor.has(nuevo)) {
      return fallo("nadie cita el trozo " + nuevo);
    }
  }

  // (g) Primero estáticos, luego servidor y al final la marca.
  for (const [viejo, nuevo] of archivos) {
    const modo = fs.statSync(path.join(chunksDir, viejo)).mode & 0o777;
    escribir(path.join(chunksDir, nuevo), finales.get(viejo), modo);
  }
  for (const [ruta, texto] of cambiosServidor) {
    escribir(ruta, texto, fs.statSync(ruta).mode & 0o777);
  }
  escribir(
    marca,
    JSON.stringify({ archivos: Object.fromEntries(archivos), referencias: referencias.n }, null, 2) + "\n",
    0o644,
  );

  return salir(
    "puesto: " + archivos.size + " archivos nuevos, " + referencias.n + " referencias",
  );
};

try {
  main();
} catch (error) {
  salir("no se aplicó: " + (error && error.message ? error.message : String(error)) + "; el juego arranca sin el cambio");
}
