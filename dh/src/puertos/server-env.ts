// Variables del servidor: las comunes del puente mandan, luego las propias de
// esta mesa, luego el entorno del proceso y, por último, el valor por omisión.
import { variableComun } from "./ajustes.ts";

export function serverEnv(k: string, fallback = ""): string {
  return variableComun(k) || process.env[k] || fallback;
}

export function isDeviceWorld(): boolean {
  return false;
}
