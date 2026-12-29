// idiomas: no en este archivo
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import type { Campaign, Character, Message } from '../shared/types.ts';
import { rellenaMapas } from './relleno.ts';

export interface CampaignRow {
  id: string;
  code: string;
  owner_id: string;
  status: string;
  doc: string;
  version: number;
  deleted_at: string | null;
  updated_at: string;
}

export interface CharacterRow {
  id: string;
  user_id: string;
  campaign_id: string | null;
  doc: string;
  updated_at: string;
}

export interface SnapshotRow {
  id: string;
  campaignId: string;
  kind: string;
  seq: number;
  doc: unknown;
  at: string;
}

export interface Portrait {
  id: string;
  userId: string;
  mime: string;
  bytes: Uint8Array;
  at: string;
}

export interface PortraitSummary {
  id: string;
  userId: string;
  mime: string;
  at: string;
}

export interface UsageInput {
  campaignId?: string | null;
  purpose: string;
  model?: string | null;
  prompt?: number;
  completion?: number;
  promptTokens?: number;
  completionTokens?: number;
  ms?: number;
  at?: string;
}

export interface OpenOptions {
  path?: string;
  file?: string;
  dataDir?: string;
}

const MIGRATIONS: { version: number; sql: string; despues?: (raw: DatabaseSync) => void }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        owner_id TEXT NOT NULL,
        status TEXT NOT NULL,
        doc TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        deleted_at TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS campaigns_owner ON campaigns(owner_id);
      CREATE INDEX IF NOT EXISTS campaigns_code ON campaigns(code);

      CREATE TABLE IF NOT EXISTS members (
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        PRIMARY KEY (campaign_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS members_user ON members(user_id);

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
        doc TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS characters_user ON characters(user_id);
      CREATE INDEX IF NOT EXISTS characters_campaign ON characters(campaign_id);

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        doc TEXT NOT NULL,
        undone INTEGER NOT NULL DEFAULT 0,
        at TEXT NOT NULL,
        UNIQUE (campaign_id, seq)
      );
      CREATE INDEX IF NOT EXISTS messages_campaign_seq ON messages(campaign_id, seq);

      CREATE TABLE IF NOT EXISTS turns (
        campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        doc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS snapshots (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        seq INTEGER NOT NULL,
        doc TEXT NOT NULL,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS snapshots_campaign ON snapshots(campaign_id, kind, seq);

      CREATE TABLE IF NOT EXISTS usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id TEXT,
        purpose TEXT NOT NULL,
        model TEXT,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        ms INTEGER NOT NULL DEFAULT 0,
        at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE IF NOT EXISTS portraits (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS portraits_user_at ON portraits(user_id, at DESC);
    `,
  },
  {
    version: 3,
    sql: `
      CREATE TABLE IF NOT EXISTS campaign_notes (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        character_id TEXT,
        author_user_id TEXT NOT NULL,
        author_kind TEXT NOT NULL DEFAULT 'user',
        visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending')),
        pinned INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL,
        seq INTEGER NOT NULL,
        embedding BLOB,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_campaign_notes ON campaign_notes(campaign_id, seq);

      CREATE TABLE IF NOT EXISTS side_threads (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('dm', 'group')),
        title TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL,
        dm_key TEXT,
        next_seq INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_side_threads_dm
        ON side_threads(campaign_id, dm_key) WHERE dm_key IS NOT NULL;

      CREATE TABLE IF NOT EXISTS side_thread_members (
        thread_id TEXT NOT NULL REFERENCES side_threads(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        last_read_seq INTEGER NOT NULL DEFAULT 0,
        joined_at TEXT NOT NULL,
        PRIMARY KEY (thread_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS side_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL REFERENCES side_threads(id) ON DELETE CASCADE,
        author_user_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (thread_id, seq)
      );
    `,
    despues(raw: DatabaseSync): void {
      const viejo = '/dualidad/api/portraits/';
      const nuevo = '/dh/api/portraits/';
      for (const tabla of ['campaigns', 'characters', 'messages', 'snapshots', 'turns']) {
        const existe = raw
          .prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`)
          .get(tabla) as { ok?: number } | undefined;
        if (!existe?.ok) continue;
        const columnas = raw.prepare(`PRAGMA table_info("${tabla}")`).all() as Array<{
          name?: string;
          type?: string;
        }>;
        for (const columna of columnas) {
          if (!columna.name) continue;
          const tipo = (columna.type ?? '').toUpperCase();
          if (/BLOB|INT|REAL|FLOA|DOUB|NUM/.test(tipo)) continue;
          const col = `"${columna.name.replaceAll('"', '""')}"`;
          raw
            .prepare(
              `UPDATE "${tabla}" SET ${col} = replace(${col}, ?, ?) WHERE ${col} LIKE ?`,
            )
            .run(viejo, nuevo, `%${viejo}%`);
        }
      }
      rellenaMapas(raw);
    },
  },
];

function parseJson<T>(text: string): T {
  return JSON.parse(text) as T;
}

function resolvePath(input?: string | OpenOptions): string {
  if (typeof input === 'string') return input;
  if (!input) return ':memory:';
  if (input.path) return input.path;
  if (input.file) return input.file;
  if (input.dataDir) return join(input.dataDir, 'mesa.db');
  return ':memory:';
}

export class Database {
  readonly raw: DatabaseSync;
  readonly path: string;
  private depth = 0;
  private savepoint = 0;

  constructor(input?: string | OpenOptions) {
    this.path = resolvePath(input);
    if (this.path !== ':memory:') {
      mkdirSync(dirname(this.path), { recursive: true });
    }
    this.raw = new DatabaseSync(this.path, { enableForeignKeyConstraints: true });
    this.raw.exec('PRAGMA busy_timeout = 5000;');
    if (this.path !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
    }
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.raw.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);');
    const row = this.raw.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as
      | { value?: string }
      | undefined;
    let current = Number.parseInt(row?.value ?? '0', 10);
    if (!Number.isFinite(current)) current = 0;
    for (const migration of MIGRATIONS) {
      if (migration.version <= current) continue;
      this.raw.exec('BEGIN IMMEDIATE;');
      try {
        this.raw.exec(migration.sql);
        migration.despues?.(this.raw);
        this.raw
          .prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          .run('schema_version', String(migration.version));
        this.raw
          .prepare('INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)')
          .run(`migration:${migration.version}`, 'applied');
        this.raw.exec('COMMIT;');
        current = migration.version;
      } catch (error) {
        this.raw.exec('ROLLBACK;');
        throw error;
      }
    }
  }

  close(): void {
    try {
      this.raw.close();
    } catch {
      // Ya estaba cerrada.
    }
  }

  tx<T>(fn: () => T): T {
    const nested = this.depth > 0;
    const name = nested ? `dh_sp_${this.savepoint++}` : '';
    if (nested) this.raw.exec(`SAVEPOINT ${name};`);
    else this.raw.exec('BEGIN IMMEDIATE;');
    this.depth += 1;
    try {
      const result = fn();
      if (result && typeof (result as { then?: unknown }).then === 'function') {
        throw new Error('tx no admite funciones asíncronas.');
      }
      this.raw.exec(nested ? `RELEASE ${name};` : 'COMMIT;');
      return result;
    } catch (error) {
      try {
        this.raw.exec(nested ? `ROLLBACK TO ${name}; RELEASE ${name};` : 'ROLLBACK;');
      } catch {
        // Si la transacción ya se cerró, se conserva el error original.
      }
      throw error;
    } finally {
      this.depth -= 1;
    }
  }

  async backupTo(destination: string): Promise<void> {
    if (destination !== ':memory:') mkdirSync(dirname(destination), { recursive: true });
    await backup(this.raw, destination);
  }

  // ---------------------------------------------------------------- meta

  getMeta(key: string): string | null {
    const row = this.raw.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value?: string }
      | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.raw
      .prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  // ---------------------------------------------------------------- campaigns

  private campaignFromRow(row: CampaignRow): Campaign {
    const doc = parseJson<Campaign>(row.doc);
    doc.version = Number(row.version) || doc.version || 1;
    doc.updatedAt = row.updated_at || doc.updatedAt;
    if (!doc.language) doc.language = 'es';
    return doc;
  }

  getCampaignRow(id: string): CampaignRow | null {
    const row = this.raw.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
      | CampaignRow
      | undefined;
    return row ?? null;
  }

  getCampaign(id: string, includeDeleted = false): Campaign | null {
    const row = this.getCampaignRow(id);
    if (!row) return null;
    if (!includeDeleted && row.deleted_at) return null;
    return this.campaignFromRow(row);
  }

  getCampaignByCode(code: string, includeDeleted = false): Campaign | null {
    const row = this.raw
      .prepare('SELECT * FROM campaigns WHERE code = ? COLLATE NOCASE')
      .get(code) as CampaignRow | undefined;
    if (!row) return null;
    if (!includeDeleted && row.deleted_at) return null;
    return this.campaignFromRow(row);
  }

  listCampaignRowsForUser(userId: string, includeDeleted = false): CampaignRow[] {
    const sql = includeDeleted
      ? `SELECT c.* FROM campaigns c JOIN members m ON m.campaign_id = c.id
         WHERE m.user_id = ? ORDER BY c.updated_at DESC`
      : `SELECT c.* FROM campaigns c JOIN members m ON m.campaign_id = c.id
         WHERE m.user_id = ? AND c.deleted_at IS NULL ORDER BY c.updated_at DESC`;
    return this.raw.prepare(sql).all(userId) as unknown as CampaignRow[];
  }

  listCampaignsForUser(userId: string, includeDeleted = false): Campaign[] {
    return this.listCampaignRowsForUser(userId, includeDeleted).map((row) => this.campaignFromRow(row));
  }

  listAllCampaigns(includeDeleted = false): Campaign[] {
    const rows = (
      includeDeleted
        ? this.raw.prepare('SELECT * FROM campaigns ORDER BY updated_at ASC')
        : this.raw.prepare('SELECT * FROM campaigns WHERE deleted_at IS NULL ORDER BY updated_at ASC')
    ).all() as unknown as CampaignRow[];
    return rows.map((row) => this.campaignFromRow(row));
  }

  insertCampaign(campaign: Campaign): void {
    this.raw
      .prepare(
        `INSERT INTO campaigns(id, code, owner_id, status, doc, version, deleted_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        campaign.id,
        campaign.code,
        campaign.ownerId,
        campaign.status,
        JSON.stringify(campaign),
        campaign.version ?? 1,
        campaign.updatedAt,
      );
  }

  saveCampaign(campaign: Campaign): void {
    this.raw
      .prepare(
        `UPDATE campaigns SET code = ?, owner_id = ?, status = ?, doc = ?, version = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        campaign.code,
        campaign.ownerId,
        campaign.status,
        JSON.stringify(campaign),
        campaign.version ?? 1,
        campaign.updatedAt,
        campaign.id,
      );
  }

  hideCampaign(id: string, at: string): void {
    this.raw
      .prepare('UPDATE campaigns SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .run(at, at, id);
  }

  clearCampaignDeleted(id: string, at: string): void {
    this.raw
      .prepare('UPDATE campaigns SET deleted_at = NULL, updated_at = ? WHERE id = ?')
      .run(at, id);
  }

  purgeCampaigns(before: string): number {
    const result = this.raw
      .prepare('DELETE FROM campaigns WHERE deleted_at IS NOT NULL AND deleted_at < ?')
      .run(before);
    return Number(result.changes);
  }

  campaignCodeExists(code: string): boolean {
    const row = this.raw
      .prepare('SELECT 1 AS found FROM campaigns WHERE code = ? COLLATE NOCASE')
      .get(code) as { found?: number } | undefined;
    return Boolean(row?.found);
  }

  // ---------------------------------------------------------------- members

  addMember(campaignId: string, userId: string): void {
    this.raw
      .prepare('INSERT OR IGNORE INTO members(campaign_id, user_id) VALUES(?, ?)')
      .run(campaignId, userId);
  }

  removeMember(campaignId: string, userId: string): void {
    this.raw
      .prepare('DELETE FROM members WHERE campaign_id = ? AND user_id = ?')
      .run(campaignId, userId);
  }

  isMember(campaignId: string, userId: string): boolean {
    const row = this.raw
      .prepare('SELECT 1 AS found FROM members WHERE campaign_id = ? AND user_id = ?')
      .get(campaignId, userId) as { found?: number } | undefined;
    return Boolean(row?.found);
  }

  listMemberIds(campaignId: string): string[] {
    const rows = this.raw
      .prepare('SELECT user_id FROM members WHERE campaign_id = ? ORDER BY rowid ASC')
      .all(campaignId) as unknown as { user_id: string }[];
    return rows.map((row) => row.user_id);
  }

  // ---------------------------------------------------------------- characters

  private characterFromRow(row: CharacterRow): Character {
    const doc = parseJson<Character>(row.doc);
    if (row.campaign_id !== undefined) doc.campaignId = row.campaign_id;
    doc.updatedAt = row.updated_at || doc.updatedAt;
    return doc;
  }

  insertCharacter(character: Character): void {
    this.raw
      .prepare(
        `INSERT INTO characters(id, user_id, campaign_id, doc, updated_at)
         VALUES(?, ?, ?, ?, ?)`,
      )
      .run(
        character.id,
        character.userId,
        character.campaignId,
        JSON.stringify(character),
        character.updatedAt,
      );
  }

  saveCharacter(character: Character): void {
    this.raw
      .prepare(
        `UPDATE characters SET user_id = ?, campaign_id = ?, doc = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        character.userId,
        character.campaignId,
        JSON.stringify(character),
        character.updatedAt,
        character.id,
      );
  }

  upsertCharacter(character: Character): void {
    const changed = this.raw
      .prepare(
        `UPDATE characters SET user_id = ?, campaign_id = ?, doc = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        character.userId,
        character.campaignId,
        JSON.stringify(character),
        character.updatedAt,
        character.id,
      );
    if (Number(changed.changes) === 0) this.insertCharacter(character);
  }

  deleteCharacter(id: string): void {
    this.raw.prepare('DELETE FROM characters WHERE id = ?').run(id);
  }

  getCharacter(id: string): Character | null {
    const row = this.raw.prepare('SELECT * FROM characters WHERE id = ?').get(id) as
      | CharacterRow
      | undefined;
    return row ? this.characterFromRow(row) : null;
  }

  listCharactersByUser(userId: string): Character[] {
    const rows = this.raw
      .prepare('SELECT * FROM characters WHERE user_id = ? ORDER BY updated_at DESC, id ASC')
      .all(userId) as unknown as CharacterRow[];
    return rows.map((row) => this.characterFromRow(row));
  }

  listCharactersByCampaign(campaignId: string): Character[] {
    const rows = this.raw
      .prepare('SELECT * FROM characters WHERE campaign_id = ? ORDER BY rowid ASC')
      .all(campaignId) as unknown as CharacterRow[];
    return rows.map((row) => this.characterFromRow(row));
  }

  listParty(campaign: Campaign): Character[] {
    return campaign.party ?? this.listCharactersByCampaign(campaign.id);
  }

  // ---------------------------------------------------------------- portraits

  insertPortrait(portrait: Portrait): void {
    this.raw
      .prepare(
        `INSERT INTO portraits(id, user_id, mime, bytes, at)
         VALUES(?, ?, ?, ?, ?)`,
      )
      .run(
        portrait.id,
        portrait.userId,
        portrait.mime,
        portrait.bytes,
        portrait.at,
      );
  }

  getPortrait(id: string): Portrait | null {
    const row = this.raw
      .prepare('SELECT id, user_id, mime, bytes, at FROM portraits WHERE id = ?')
      .get(id) as
      | { id: string; user_id: string; mime: string; bytes: Uint8Array; at: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      mime: row.mime,
      bytes: new Uint8Array(row.bytes),
      at: row.at,
    };
  }

  listPortraits(userId: string): PortraitSummary[] {
    const rows = this.raw
      .prepare(
        `SELECT id, user_id, mime, at FROM portraits
         WHERE user_id = ? ORDER BY at DESC, rowid DESC`,
      )
      .all(userId) as unknown as {
      id: string;
      user_id: string;
      mime: string;
      at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      mime: row.mime,
      at: row.at,
    }));
  }

  countPortraits(userId: string): number {
    const row = this.raw
      .prepare('SELECT COUNT(*) AS count FROM portraits WHERE user_id = ?')
      .get(userId) as { count?: number } | undefined;
    return Number(row?.count ?? 0);
  }

  deletePortrait(id: string): void {
    this.raw.prepare('DELETE FROM portraits WHERE id = ?').run(id);
  }

  // ---------------------------------------------------------------- messages

  insertMessage(campaignId: string, message: Message, undone = false): void {
    this.raw
      .prepare(
        `INSERT INTO messages(id, campaign_id, seq, kind, doc, undone, at)
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        message.id,
        campaignId,
        message.seq,
        message.kind,
        JSON.stringify(message),
        undone ? 1 : 0,
        message.at,
      );
  }

  lastSeq(campaignId: string): number {
    const row = this.raw
      .prepare('SELECT MAX(seq) AS seq FROM messages WHERE campaign_id = ?')
      .get(campaignId) as { seq?: number | null } | undefined;
    return Number(row?.seq ?? 0) || 0;
  }

  listMessages(
    campaignId: string,
    options: { before?: number | null; limit?: number; includeUndone?: boolean; kind?: Message['kind'] } = {},
  ): Message[] {
    const limit = Math.max(1, Math.min(500, options.limit ?? 40));
    const includeUndone = options.includeUndone === true;
    const clauses = ['campaign_id = ?'];
    const params: (string | number)[] = [campaignId];
    if (!includeUndone) clauses.push('undone = 0');
    if (options.kind) {
      clauses.push('kind = ?');
      params.push(options.kind);
    }
    if (options.before !== undefined && options.before !== null) {
      clauses.push('seq < ?');
      params.push(options.before);
    }
    params.push(limit);
    const sql = `SELECT doc FROM messages WHERE ${clauses.join(' AND ')} ORDER BY seq DESC LIMIT ?`;
    const rows = this.raw.prepare(sql).all(...params) as unknown as { doc: string }[];
    return rows.map((row) => parseJson<Message>(row.doc)).reverse();
  }

  getMessage(campaignId: string, id: string, includeUndone = false): Message | null {
    const sql = includeUndone
      ? 'SELECT doc FROM messages WHERE campaign_id = ? AND id = ?'
      : 'SELECT doc FROM messages WHERE campaign_id = ? AND id = ? AND undone = 0';
    const row = this.raw.prepare(sql).get(campaignId, id) as { doc?: string } | undefined;
    if (!row?.doc) return null;
    return parseJson<Message>(row.doc);
  }

  listAllMessages(campaignId: string, includeUndone = false): Message[] {
    const sql = includeUndone
      ? 'SELECT doc FROM messages WHERE campaign_id = ? ORDER BY seq ASC'
      : 'SELECT doc FROM messages WHERE campaign_id = ? AND undone = 0 ORDER BY seq ASC';
    const rows = this.raw.prepare(sql).all(campaignId) as unknown as { doc: string }[];
    return rows.map((row) => parseJson<Message>(row.doc));
  }

  hasMessagesBefore(campaignId: string, seq: number): boolean {
    const row = this.raw
      .prepare('SELECT 1 AS found FROM messages WHERE campaign_id = ? AND undone = 0 AND seq < ? LIMIT 1')
      .get(campaignId, seq) as { found?: number } | undefined;
    return Boolean(row?.found);
  }

  pageMessages(
    campaignId: string,
    before?: number | null,
    limit = 40,
  ): { messages: Message[]; hasMore: boolean } {
    const messages = this.listMessages(campaignId, { before, limit });
    const oldest = messages[0]?.seq;
    const hasMore = oldest !== undefined ? this.hasMessagesBefore(campaignId, oldest) : false;
    return { messages, hasMore };
  }

  markMessagesUndoneAfter(campaignId: string, seq: number): number {
    const result = this.raw
      .prepare('UPDATE messages SET undone = 1 WHERE campaign_id = ? AND seq > ? AND undone = 0')
      .run(campaignId, seq);
    return Number(result.changes);
  }

  countMessages(campaignId: string, includeUndone = false): number {
    const sql = includeUndone
      ? 'SELECT COUNT(*) AS count FROM messages WHERE campaign_id = ?'
      : 'SELECT COUNT(*) AS count FROM messages WHERE campaign_id = ? AND undone = 0';
    const row = this.raw.prepare(sql).get(campaignId) as { count?: number } | undefined;
    return Number(row?.count ?? 0);
  }

  // ---------------------------------------------------------------- turns

  getTurn(campaignId: string): unknown | null {
    const row = this.raw
      .prepare('SELECT doc FROM turns WHERE campaign_id = ?')
      .get(campaignId) as { doc?: string } | undefined;
    if (!row?.doc) return null;
    try {
      return parseJson<unknown>(row.doc);
    } catch {
      return null;
    }
  }

  getTurnRaw(campaignId: string): string | null {
    const row = this.raw
      .prepare('SELECT doc FROM turns WHERE campaign_id = ?')
      .get(campaignId) as { doc?: string } | undefined;
    return row?.doc ?? null;
  }

  saveTurn(campaignId: string, doc: unknown | null): void {
    if (doc === null || doc === undefined) {
      this.raw.prepare('DELETE FROM turns WHERE campaign_id = ?').run(campaignId);
      return;
    }
    const text = typeof doc === 'string' ? doc : JSON.stringify(doc);
    this.raw
      .prepare(
        `INSERT INTO turns(campaign_id, doc) VALUES(?, ?)
         ON CONFLICT(campaign_id) DO UPDATE SET doc = excluded.doc`,
      )
      .run(campaignId, text);
  }

  deleteTurn(campaignId: string): void {
    this.raw.prepare('DELETE FROM turns WHERE campaign_id = ?').run(campaignId);
  }

  // ---------------------------------------------------------------- snapshots

  saveSnapshot(input: {
    id?: string;
    campaignId: string;
    kind: string;
    seq: number;
    doc: unknown;
    at: string;
  }): string {
    const snapshotId = input.id ?? randomUUID();
    this.raw
      .prepare(
        `INSERT INTO snapshots(id, campaign_id, kind, seq, doc, at)
         VALUES(?, ?, ?, ?, ?, ?)`,
      )
      .run(
        snapshotId,
        input.campaignId,
        input.kind,
        input.seq,
        JSON.stringify(input.doc),
        input.at,
      );
    return snapshotId;
  }

  getLatestSnapshot(campaignId: string, kind: string): SnapshotRow | null {
    const row = this.raw
      .prepare(
        `SELECT * FROM snapshots WHERE campaign_id = ? AND kind = ?
         ORDER BY seq DESC, rowid DESC LIMIT 1`,
      )
      .get(campaignId, kind) as
      | { id: string; campaign_id: string; kind: string; seq: number; doc: string; at: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      campaignId: row.campaign_id,
      kind: row.kind,
      seq: Number(row.seq),
      doc: parseJson<unknown>(row.doc),
      at: row.at,
    };
  }

  listSnapshots(campaignId: string, kind?: string): SnapshotRow[] {
    const rows = (
      kind
        ? this.raw
            .prepare(
              'SELECT * FROM snapshots WHERE campaign_id = ? AND kind = ? ORDER BY seq DESC, rowid DESC',
            )
            .all(campaignId, kind)
        : this.raw
            .prepare('SELECT * FROM snapshots WHERE campaign_id = ? ORDER BY seq DESC, rowid DESC')
            .all(campaignId)
    ) as unknown as {
      id: string;
      campaign_id: string;
      kind: string;
      seq: number;
      doc: string;
      at: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      campaignId: row.campaign_id,
      kind: row.kind,
      seq: Number(row.seq),
      doc: parseJson<unknown>(row.doc),
      at: row.at,
    }));
  }

  deleteSnapshot(id: string): void {
    this.raw.prepare('DELETE FROM snapshots WHERE id = ?').run(id);
  }

  pruneSnapshots(campaignId: string, kind?: string, keep = 40): void {
    if (kind) {
      const rows = this.raw
        .prepare(
          `SELECT id FROM snapshots WHERE campaign_id = ? AND kind = ?
           ORDER BY seq DESC, rowid DESC LIMIT -1 OFFSET ?`,
        )
        .all(campaignId, kind, keep) as unknown as { id: string }[];
      for (const row of rows) this.deleteSnapshot(row.id);
      return;
    }
    const rows = this.raw
      .prepare(
        `SELECT id FROM snapshots WHERE campaign_id = ?
         ORDER BY seq DESC, rowid DESC LIMIT -1 OFFSET ?`,
      )
      .all(campaignId, keep) as unknown as { id: string }[];
    for (const row of rows) this.deleteSnapshot(row.id);
  }

  // ---------------------------------------------------------------- usage

  recordUsage(input: UsageInput): void {
    this.raw
      .prepare(
        `INSERT INTO usage(campaign_id, purpose, model, prompt_tokens, completion_tokens, ms, at)
         VALUES(?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.campaignId ?? null,
        input.purpose,
        input.model ?? null,
        Math.trunc(input.prompt ?? input.promptTokens ?? 0),
        Math.trunc(input.completion ?? input.completionTokens ?? 0),
        Math.trunc(input.ms ?? 0),
        input.at ?? new Date().toISOString(),
      );
  }

  listUsage(campaignId?: string): unknown[] {
    if (campaignId) {
      return this.raw
        .prepare('SELECT * FROM usage WHERE campaign_id = ? ORDER BY id ASC')
        .all(campaignId) as unknown as unknown[];
    }
    return this.raw.prepare('SELECT * FROM usage ORDER BY id ASC').all() as unknown as unknown[];
  }
}

export function openDatabase(input?: string | OpenOptions): Database {
  return new Database(input);
}

export function tx<T>(database: Database, fn: () => T): T {
  return database.tx(fn);
}

export async function backupTo(
  database: Database | DatabaseSync,
  destination: string,
): Promise<void> {
  if (destination !== ':memory:') mkdirSync(dirname(destination), { recursive: true });
  const source = database instanceof Database ? database.raw : database;
  await backup(source, destination);
}
