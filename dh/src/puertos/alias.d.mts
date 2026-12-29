export const MOTOR: string;
export function leerPaths(): Record<string, string[]>;
export function puertos(): Map<string, string>;
export function descritos(): Set<string>;
export function aliasVite(): Array<{ find: RegExp; replacement: string }>;
