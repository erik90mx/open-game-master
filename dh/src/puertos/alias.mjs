// Lee tsconfig.json una sola vez para Node, Vite, Vitest y las herramientas.
import fs from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(import.meta.dirname, "../..");

export function leerPaths() {
  return JSON.parse(fs.readFileSync(path.join(RAIZ, "tsconfig.json"), "utf8")).compilerOptions?.paths ?? {};
}

// Carpeta absoluta del motor. En este repositorio es `motor/`; exportado al
// proyecto original, `paths["@/*"]` apunta a `../src/*` y sale la raíz vecina.
const destinoMotor = leerPaths()["@/*"]?.[0] ?? "./motor/src/*";
export const MOTOR = path.resolve(RAIZ, destinoMotor.slice(0, -"/src/*".length));

// Un destino .d.ts solo lo mira TypeScript: describe una pieza del motor sin obligarlo a
// revisar todo lo que ella importa. Al correr se carga la pieza de verdad.
const soloTipos = (destinos) => destinos[0].endsWith(".d.ts");

export function puertos() {
  const mapa = new Map();
  for (const [clave, destinos] of Object.entries(leerPaths())) {
    if (!clave.includes("*") && !soloTipos(destinos)) mapa.set(clave, path.resolve(RAIZ, destinos[0]));
  }
  return mapa;
}

export function descritos() {
  return new Set(Object.entries(leerPaths()).filter(([, destinos]) => soloTipos(destinos)).map(([clave]) => clave));
}

function escapar(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function aliasVite() {
  const entradas = Object.entries(leerPaths()).filter(([, destinos]) => !soloTipos(destinos));
  const ordenadas = [
    ...entradas.filter(([clave]) => !clave.includes("*")),
    ...entradas.filter(([clave]) => clave.includes("*")),
  ];
  return ordenadas.map(([clave, destinos]) => {
    const destino = path.resolve(RAIZ, destinos[0]);
    if (!clave.includes("*")) return { find: new RegExp(`^${escapar(clave)}$`), replacement: destino };
    const [antes, despues] = clave.split("*");
    return {
      find: new RegExp(`^${escapar(antes)}(.*)${escapar(despues)}$`),
      replacement: destino.replace("*", "$1"),
    };
  });
}
