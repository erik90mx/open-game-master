import { isMainThread } from "node:worker_threads";

const NIVELES = new Set(["low", "high", "max"]);
const MARCA = Symbol.for("ogm.esfuerzo");
const TOPE = 65536;
const MARGEN = 32768;

// Devuelve una copia ajustada para no alterar el cuerpo que ya tiene la app.
export function ajusta(cuerpo, { nivel, familia } = {}) {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) return null;
  if (typeof cuerpo.model !== "string") return null;
  if (cuerpo.model.split(":")[0] !== familia) return null;
  // La app manda "none" cuando de verdad no quiere razonamiento.
  if (cuerpo.reasoning_effort !== undefined) return null;

  const nuevo = { ...cuerpo, reasoning_effort: nivel };
  for (const campo of ["max_tokens", "max_completion_tokens"]) {
    const valor = nuevo[campo];
    // 16 o menos es el calentamiento de caché y se deja tal cual.
    if (typeof valor === "number" && Number.isFinite(valor) && valor > 16 && valor < TOPE) {
      nuevo[campo] = Math.min(TOPE, valor + MARGEN);
    }
  }
  return nuevo;
}

export function envuelve(fetchOriginal, { base, nivel, familia, avisa }) {
  const raiz = typeof base === "string" ? base.replace(/\/+$/, "") : "";
  const objetivo = `${raiz}/chat/completions`;
  let avisado = false;

  return function fetchConEsfuerzo(input, init) {
    let nuevo = null;
    let modelo;

    try {
      const esTexto = typeof input === "string";
      const esUrl = input instanceof URL;
      const url = esTexto ? input : esUrl ? input.href : null;
      const aplica =
        url === objetivo &&
        init !== null &&
        typeof init === "object" &&
        typeof init.method === "string" &&
        init.method.toUpperCase() === "POST" &&
        typeof init.body === "string";

      if (aplica) {
        const cuerpo = JSON.parse(init.body);
        nuevo = ajusta(cuerpo, { nivel, familia });
        if (nuevo) modelo = cuerpo.model;
      }
    } catch {
      nuevo = null;
    }

    if (!nuevo) return fetchOriginal(input, init);

    let initNuevo;
    try {
      initNuevo = { ...init, body: JSON.stringify(nuevo) };
    } catch {
      return fetchOriginal(input, init);
    }

    if (!avisado) {
      avisado = true;
      try {
        if (typeof avisa === "function") {
          avisa(`[esfuerzo] primera petición a ${modelo} en ${nivel}`);
        }
      } catch {
        // Un fallo del aviso no debe tumbar la petición.
      }
    }

    return fetchOriginal(input, initNuevo);
  };
}

function activa() {
  const nivel = String(process.env.OGM_ESFUERZO ?? "").trim().toLowerCase();
  const base = process.env.OPENAI_COMPAT_BASE_URL;
  const modelo = process.env.OPENAI_COMPAT_MODEL;

  if (!NIVELES.has(nivel) || !base || !modelo) {
    if (isMainThread) console.log("[esfuerzo] sin nivel válido: todo sigue igual");
    return;
  }

  const familia = modelo.split(":")[0];
  const original = globalThis.fetch;
  if (typeof original !== "function") throw new Error("fetch no disponible");

  if (!original[MARCA]) {
    const envuelto = envuelve(original, {
      base,
      nivel,
      familia,
      avisa(texto) {
        if (isMainThread) console.log(texto);
      },
    });
    envuelto[MARCA] = true;
    globalThis.fetch = envuelto;
  }

  if (isMainThread) console.log(`[esfuerzo] puesto: ${familia} en ${nivel}`);
}

const previa = globalThis.fetch;
try {
  activa();
} catch {
  // Ante cualquier fallo dejamos fetch exactamente como estaba.
  try {
    globalThis.fetch = previa;
  } catch {
    // Nada más que hacer.
  }
  if (isMainThread) {
    try {
      console.log("[esfuerzo] fallo al cargar: todo sigue igual");
    } catch {
      // Evita lanzar también al avisar.
    }
  }
}
