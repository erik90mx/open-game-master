import { createHash } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { User } from '../shared/types.ts';
import { HttpError } from './http.ts';

export interface AppEnv {
  Variables: {
    user: User | null;
  };
}

export type SessionResolver = (c: Context) => Promise<User | null> | User | null;

export interface AuthOptions {
  gameUrl: string;
  fetch?: typeof fetch;
  ttlMs?: number;
  now?: () => number;
  resolve?: SessionResolver;
}

export interface AuthService {
  resolve(c: Context): Promise<User | null>;
  clearCache(): void;
  attach: MiddlewareHandler<AppEnv>;
  requireUser: MiddlewareHandler<AppEnv>;
}

interface CacheEntry {
  user: User | null;
  expires: number;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const cut = part.indexOf('=');
    if (cut < 0) continue;
    const key = part.slice(0, cut).trim();
    if (key !== name) continue;
    let value = part.slice(cut + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    return value || null;
  }
  return null;
}

/** La sesión de quien pide, lista para reenviarla al otro juego; null si no trae ninguna. */
export function sesionDe(c: Context): Record<string, string> | null {
  const cookie = readCookie(c.req.header('cookie'), 'odm_session');
  if (cookie) return { cookie: `odm_session=${cookie}` };
  const authorization = c.req.header('authorization')?.trim();
  return authorization ? { authorization } : null;
}

function normalizeAvatar(raw: unknown): string | null {
  if (typeof raw === 'string') return raw || null;
  const url = (raw as { url?: unknown } | null | undefined)?.url;
  return typeof url === 'string' ? url || null : null;
}

function canCreateFrom(record: Record<string, unknown>): boolean | undefined {
  if ('canCreateCampaigns' in record) return record.canCreateCampaigns !== false;
  if (typeof record.canCreate === 'boolean') return record.canCreate;
  return undefined;
}

function deletionDueAtFrom(record: Record<string, unknown>): string | null | undefined {
  if (!('deletionDueAt' in record)) return undefined;
  return typeof record.deletionDueAt === 'string' ? record.deletionDueAt : null;
}

function normalizeSessionUser(raw: unknown): User | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.id === undefined || record.id === null) return null;
  const name =
    typeof record.name === 'string'
      ? record.name
      : typeof record.username === 'string'
        ? record.username
        : '';
  const user: User = {
    id: String(record.id),
    name,
    avatar: normalizeAvatar(record.avatar),
    isAdmin: Boolean(record.isAdmin ?? record.admin ?? false),
  };
  const deletionDueAt = deletionDueAtFrom(record);
  if (deletionDueAt !== undefined) user.deletionDueAt = deletionDueAt;
  const canCreate = canCreateFrom(record);
  if (canCreate !== undefined) user.canCreate = canCreate;
  return user;
}

function normalizeGameUser(raw: unknown): User | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.id === undefined || record.id === null) return null;
  return {
    id: String(record.id),
    name: typeof record.username === 'string' ? record.username : '',
    avatar: normalizeAvatar(record.avatar),
    isAdmin: Boolean(record.isAdmin ?? false),
    deletionDueAt: deletionDueAtFrom(record) ?? null,
    canCreate: canCreateFrom(record) ?? true,
    mustChangePassword: record.mustChangePassword === true,
  };
}

export function createAuth(options: AuthOptions): AuthService {
  const cache = new Map<string, CacheEntry>();
  const ttl = options.ttlMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const gameUrl = options.gameUrl.replace(/\/+$/, '');
  const downMessage = 'No se pudo revisar tu sesión: el sitio de 5e no contesta.';

  async function resolve(c: Context): Promise<User | null> {
    if (options.resolve) {
      const custom = await options.resolve(c);
      return custom ? normalizeSessionUser(custom) : null;
    }
    const headers = sesionDe(c);
    if (!headers) return null;

    const token = headers.cookie ?? headers.authorization!;
    const key = createHash('sha256').update(token).digest('hex');
    const cached = cache.get(key);
    // Al salir de Ajustes se pide `/me?fresco=1`: el nombre o la foto acaban de cambiar.
    const fresco = c.req.query('fresco') === '1' && c.req.path.endsWith('/me');
    if (cached && cached.expires > now() && !fresco) return cached.user;

    let response: Response;
    try {
      response = await fetchImpl(`${gameUrl}/api/auth/me`, { method: 'GET', headers });
    } catch {
      throw new HttpError(503, downMessage);
    }
    if (response.status === 401 || response.status === 403) {
      cache.set(key, { user: null, expires: now() + ttl });
      return null;
    }
    if (!response.ok) throw new HttpError(503, downMessage);

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new HttpError(503, downMessage);
    }
    const rawUser =
      body && typeof body === 'object' && !Array.isArray(body) && 'user' in body
        ? (body as { user?: unknown }).user
        : body;
    const user = normalizeGameUser(rawUser);
    cache.set(key, { user, expires: now() + ttl });
    return user;
  }

  const attach: MiddlewareHandler<AppEnv> = async (c, next) => {
    const user = await resolve(c);
    c.set('user', user);
    await next();
  };

  const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (!c.get('user')) return c.json({ error: 'Necesitas iniciar sesión.' }, 401);
    await next();
  };

  return {
    resolve,
    clearCache: () => cache.clear(),
    attach,
    requireUser,
  };
}
