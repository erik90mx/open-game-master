// Base de datos del motor: adapta nuestro SQLite a prepare/transaction.
import { peticionActual } from './peticion.ts';

type Param = string | number | bigint | null | Uint8Array;

interface Resultado {
  changes: number;
}

interface Sentencia {
  run(...args: Param[]): Resultado;
  get<T = unknown>(...args: Param[]): T | undefined;
  all<T = unknown>(...args: Param[]): T[];
}

export function getDatabase(): {
  prepare(sql: string): Sentencia;
  transaction<T>(fn: () => T): () => T;
} {
  const db = peticionActual().db;
  return {
    prepare(sql: string): Sentencia {
      const stmt = db.raw.prepare(sql);
      return {
        run(...args: Param[]): Resultado {
          const info = stmt.run(...(args as never[]));
          return { changes: Number(info.changes) };
        },
        get<T = unknown>(...args: Param[]): T | undefined {
          return stmt.get(...(args as never[])) as T | undefined;
        },
        all<T = unknown>(...args: Param[]): T[] {
          return stmt.all(...(args as never[])) as T[];
        },
      };
    },
    transaction<T>(fn: () => T): () => T {
      return () => db.tx(fn);
    },
  };
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
