// Sustituye la tabla app_settings de SQLite por memoria y guarda los ajustes
// comunes que comparte esta mesa con Open Game Master a través del puente.
import { AsyncLocalStorage } from "node:async_hooks";
import { globalConfigSchema, type GlobalConfig } from "@/lib/schemas/global-config";
import { parseKeepingValid } from "@/lib/schemas/parse-keeping-valid";

const MEMORIA = new Map<string, unknown>();
const MUESTREO = new AsyncLocalStorage<{ topP?: number }>();

export interface AjustesComunes {
  config: Record<string, unknown> | null;
  env: Record<string, string>;
  admins?: readonly string[];
  bloqueos: ReadonlyArray<readonly string[]>;
}

let comunes: { env: Record<string, string>; bloqueos: Set<string> } | null = null;
let propias: Record<string, string> = {};
let crudoActual: string | undefined;
let configActual: GlobalConfig = parseKeepingValid(globalConfigSchema, null);

function claveBloqueo(a: string, b: string): string {
  return a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

export function ponAjustesComunes(datos: AjustesComunes | null): void {
  if (!datos) {
    comunes = null;
    crudoActual = "null";
    configActual = parseKeepingValid(globalConfigSchema, null);
    return;
  }
  comunes = {
    env: { ...datos.env },
    bloqueos: new Set(datos.bloqueos.map(([a, b]) => claveBloqueo(a, b))),
  };
  const texto = JSON.stringify(datos.config ?? null);
  if (texto !== crudoActual) {
    crudoActual = texto;
    configActual = parseKeepingValid(globalConfigSchema, datos.config ?? null);
  }
}

export function ponPropias(env: Record<string, string>): void {
  propias = { ...env };
}

export function variableComun(nombre: string): string {
  const enComun = comunes?.env;
  if (enComun && Object.prototype.hasOwnProperty.call(enComun, nombre)) {
    const valor = enComun[nombre];
    if (valor) return valor;
  }
  if (Object.prototype.hasOwnProperty.call(propias, nombre)) {
    const valor = propias[nombre];
    if (valor) return valor;
  }
  return "";
}

export function estanBloqueados(a: string, b: string): boolean {
  if (!comunes || comunes.bloqueos.size === 0) return false;
  return comunes.bloqueos.has(claveBloqueo(String(a), String(b)));
}

export function conMuestreo<T>(ajustes: { topP?: number }, fn: () => T): T {
  const actual = MUESTREO.getStore() ?? {};
  const siguiente = { ...actual };
  if (ajustes.topP !== undefined) siguiente.topP = ajustes.topP;
  return MUESTREO.run(siguiente, fn);
}

export function getGlobalConfig(): GlobalConfig {
  const topP = MUESTREO.getStore()?.topP;
  if (topP === undefined) return configActual;
  const perfil = configActual.sampling.profile;
  if (perfil !== "" && perfil !== "default") return configActual;
  const story = configActual.sampling.story;
  const utility = configActual.sampling.utility;
  const nuevoStory = story.top_p === undefined ? { ...story, top_p: topP } : story;
  const nuevaUtility = utility.top_p === undefined ? { ...utility, top_p: topP } : utility;
  if (nuevoStory === story && nuevaUtility === utility) return configActual;
  return {
    ...configActual,
    sampling: {
      ...configActual.sampling,
      story: nuevoStory,
      utility: nuevaUtility,
    },
  };
}

export function getAppSetting<T>(clave: string, porOmision: T): T {
  return MEMORIA.has(clave) ? (MEMORIA.get(clave) as T) : porOmision;
}

export function setAppSetting(clave: string, valor: unknown): void {
  MEMORIA.set(clave, valor);
}
