// Contexto por petición del servidor del motor: usuario, partida, base y live.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { User } from '../shared/types.ts';
import type { Database } from '../server/db.ts';
import type { LiveHub } from '../server/live.ts';

export interface Peticion {
  user: User | null;
  campaignId: string | null;
  db: Database;
  live: LiveHub | null;
  request?: Request;
}

const almacen = new AsyncLocalStorage<Peticion>();

export function conPeticion<T>(peticion: Peticion, fn: () => T): T {
  return almacen.run(peticion, fn);
}

export function peticionActual(): Peticion {
  const actual = almacen.getStore();
  if (!actual) throw new Error('No hay una petición activa.');
  return actual;
}
