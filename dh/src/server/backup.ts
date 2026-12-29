import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from './db.ts';

export const BACKUP_INTERVAL_MS = 60 * 60 * 1000;
export const BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const BACKUP_KEEP = 14;

export interface BackupOptions {
  db: Database;
  dataDir: string;
  now?: () => number;
  maxAgeMs?: number;
  keep?: number;
}

function backupFiles(dir: string): { path: string; name: string; mtime: number }[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => /^mesa-\d{4}-\d{2}-\d{2}\.db$/.test(name))
    .map((name) => {
      const path = join(dir, name);
      try {
        return { path, name, mtime: statSync(path).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is { path: string; name: string; mtime: number } => Boolean(entry))
    .sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
}

export async function backupIfDue(options: BackupOptions): Promise<string | null> {
  const now = (options.now ?? Date.now)();
  const maxAge = options.maxAgeMs ?? BACKUP_MAX_AGE_MS;
  const keep = options.keep ?? BACKUP_KEEP;
  const dir = join(options.dataDir, 'respaldos');
  mkdirSync(dir, { recursive: true });
  const files = backupFiles(dir);
  const newest = files[0];
  if (newest) {
    const dateEnd = Date.parse(`${newest.name.slice(-13, -3)}T23:59:59.999Z`);
    const ageByMtime = now - newest.mtime;
    const ageByDate = Number.isFinite(dateEnd) ? now - dateEnd : Infinity;
    if (ageByMtime < maxAge && ageByDate < maxAge) return null;
  }
  const date = new Date(now).toISOString().slice(0, 10);
  const destination = join(dir, `mesa-${date}.db`);
  await options.db.backupTo(destination);
  const after = backupFiles(dir);
  for (const extra of after.slice(keep)) {
    try {
      unlinkSync(extra.path);
    } catch {
      // Si ya no está, nada que hacer.
    }
  }
  return destination;
}

export function startBackupLoop(options: BackupOptions & { intervalMs?: number }): () => void {
  const interval = options.intervalMs ?? BACKUP_INTERVAL_MS;
  void backupIfDue(options).catch(() => undefined);
  const timer = setInterval(() => {
    void backupIfDue(options).catch(() => undefined);
  }, interval);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
