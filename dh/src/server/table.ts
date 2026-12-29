import { randomUUID } from 'node:crypto';
import { webRng } from '../engine/formula.ts';
import type { Rng } from '../engine/formula.ts';
import type { ContentIndex } from '../engine/content.ts';
import type { Game } from '../engine/game.ts';
import { leave } from '../engine/leave.ts';
import { viewOf } from '../engine/view.ts';
import type {
  Campaign,
  CampaignView,
  Character,
  CharacterView,
  LiveEvent,
  Message,
  Pending,
} from '../shared/types.ts';
import type { Idioma } from '../idiomas/idioma.ts';
import type { LoadedContent } from './content.ts';
import type { Database } from './db.ts';
import { HttpError } from './http.ts';
import type { LiveHub } from './live.ts';

export interface TableDeps {
  db: Database;
  content?: LoadedContent;
  contentFor?: (idioma: Idioma) => LoadedContent;
  live: LiveHub;
  now?: () => string;
  newId?: () => string;
  rng?: Rng | (() => Rng);
}

type PatchEvent = Extract<LiveEvent, { type: 'patch' }>;

interface SnapshotDoc {
  campaign: Campaign;
  characters: Character[];
  seq?: number;
  turn?: unknown | null;
}

interface PendingPatch {
  view: CampaignView;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface UndoResult {
  view: CampaignView;
  messages: Message[];
  hasMore: boolean;
}

export interface TableApi {
  loadTable(id: string): Game | null;
  updateTable<T>(id: string, fn: (g: Game) => T): T;
  requireMember(id: string, userId: string): Campaign;
  requireOwner(id: string, userId: string): Campaign;
  view(id: string): CampaignView | null;
  publishView(id: string): CampaignView | null;
  snapshot(id: string, kind: string): string | null;
  hasSnapshot(id: string, kind: string): boolean;
  restore(id: string, kind: string): UndoResult | null;
  undo(id: string): UndoResult;
  pageMessages(
    id: string,
    before?: number | null,
    limit?: number,
  ): { messages: Message[]; hasMore: boolean };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function diffView(previous: CampaignView | undefined, current: CampaignView): PatchEvent | null {
  if (!previous) {
    return { type: 'patch', set: { ...current } as Partial<CampaignView> };
  }
  const set: Partial<CampaignView> = {};
  const previousCharacters = previous.characters ?? [];
  const currentCharacters = current.characters ?? [];
  const sameList =
    previousCharacters.length === currentCharacters.length &&
    previousCharacters.every(
      (entry, index) => entry.character.id === currentCharacters[index]?.character.id,
    );

  const keys = Object.keys(current) as (keyof CampaignView)[];
  if (!sameList) {
    for (const key of keys) {
      if (key === 'characters') {
        set.characters = currentCharacters;
      } else if (!sameJson(previous[key], current[key])) {
        (set as Record<string, unknown>)[key] = current[key];
      }
    }
    return { type: 'patch', set };
  }

  for (const key of keys) {
    if (key === 'characters') continue;
    if (!sameJson(previous[key], current[key])) {
      (set as Record<string, unknown>)[key] = current[key];
    }
  }

  const changed: CharacterView[] = [];
  for (let index = 0; index < currentCharacters.length; index += 1) {
    const next = currentCharacters[index]!;
    const before = previousCharacters[index]!;
    if (!sameJson(before, next)) changed.push(next);
  }
  if (Object.keys(set).length === 0 && changed.length === 0) return null;
  return changed.length > 0
    ? { type: 'patch', set, characters: changed }
    : { type: 'patch', set };
}

export function createTable(deps: TableDeps): TableApi {
  const { db, live } = deps;
  const contentFor =
    deps.contentFor ??
    (() => {
      if (!deps.content) throw new Error('createTable necesita contentFor o content.');
      return deps.content;
    });
  const ixFor = (campaign: Pick<Campaign, 'language'>): ContentIndex =>
    contentFor(campaign.language ?? 'es').ix as ContentIndex;
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID());
  const makeRng = (): Rng => {
    if (!deps.rng) return webRng();
    return typeof deps.rng === 'function' ? deps.rng() : deps.rng;
  };
  const lastPublished = new Map<string, CampaignView>();
  const pendingPatches = new Map<string, PendingPatch>();

  function loadTable(id: string): Game | null {
    const campaign = db.getCampaign(id);
    if (!campaign) return null;
    const pcs = new Map<string, Character>();
    for (const character of db.listParty(campaign)) {
      pcs.set(character.id, character);
    }
    return {
      c: campaign,
      pcs,
      ix: ixFor(campaign),
      rng: makeRng(),
      now: now(),
      newId,
      out: [],
    };
  }

  function syncMembers(campaign: Campaign): void {
    const wanted = new Set(campaign.members.map((member) => member.userId));
    for (const userId of wanted) db.addMember(campaign.id, userId);
    for (const userId of db.listMemberIds(campaign.id)) {
      if (!wanted.has(userId)) db.removeMember(campaign.id, userId);
    }
  }

  function requireMember(id: string, userId: string): Campaign {
    const campaign = db.getCampaign(id);
    if (!campaign || !db.isMember(id, userId)) {
      throw new HttpError(404, 'La partida no existe.');
    }
    return campaign;
  }

  function requireOwner(id: string, userId: string): Campaign {
    const campaign = requireMember(id, userId);
    if (campaign.ownerId !== userId) {
      throw new HttpError(403, 'Solo quien creó la partida puede hacer esto.');
    }
    return campaign;
  }

  function flushPatch(id: string): void {
    const pending = pendingPatches.get(id);
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    pendingPatches.delete(id);
    const event = diffView(lastPublished.get(id), pending.view);
    lastPublished.set(id, pending.view);
    if (event) live.publish(id, event);
  }

  function schedulePatch(id: string, current: CampaignView): void {
    const pending = pendingPatches.get(id);
    if (pending) {
      pending.view = current;
      return;
    }
    const timer = setTimeout(() => flushPatch(id), 40);
    if (typeof timer.unref === 'function') timer.unref();
    pendingPatches.set(id, { view: current, timer });
  }

  function cancelPendingPatch(id: string): void {
    const pending = pendingPatches.get(id);
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    pendingPatches.delete(id);
  }

  function updateTable<T>(id: string, fn: (g: Game) => T): T {
    const messages: Message[] = [];
    let view: CampaignView | null = null;
    let result: T;

    result = db.tx(() => {
      const g = loadTable(id);
      if (!g) throw new HttpError(404, 'La partida no existe.');
      const idiomaTabla = g.c.language ?? 'es';
      const hadParty = Array.isArray(g.c.party);
      const originalPcs = new Map<string, string>();
      for (const [pcId, pc] of g.pcs) originalPcs.set(pcId, JSON.stringify(pc));
      const previousVersion = g.c.version ?? 1;
      const value = fn(g);
      if (value && typeof (value as { then?: unknown }).then === 'function') {
        throw new Error('updateTable no admite funciones asíncronas.');
      }
      const stamp = g.now || now();
      g.c.version = previousVersion + 1;
      g.c.updatedAt = stamp;
      g.c.turn = g.c.turn ?? {
        spotlight: 'players',
        status: 'idle',
        pending: null,
        queue: [],
        freeMoves: 0,
        activated: [],
        suggestions: [],
        error: null,
      };
      g.c.turn.queue = g.c.turn.queue ?? [];
      db.saveCampaign(g.c);
      syncMembers(g.c);

      if (!hadParty) {
        for (const [pcId, pc] of g.pcs) {
          const before = originalPcs.get(pcId);
          const after = JSON.stringify(pc);
          if (before === after) continue;
          pc.updatedAt = stamp;
          db.upsertCharacter(pc);
        }
      }

      let seq = db.lastSeq(id);
      for (const draft of g.out) {
        seq += 1;
        const message: Message = {
          ...draft,
          id: newId(),
          seq,
          at: stamp,
        };
        db.insertMessage(id, message);
        messages.push(message);
      }
      const viewIx = (g.c.language ?? 'es') === idiomaTabla ? g.ix : ixFor(g.c);
      view = viewOf(g.c, g.pcs, viewIx);
      return value;
    });

    if (messages.length > 0) {
      if (view) {
        const pending = pendingPatches.get(id);
        if (pending) pending.view = view;
        else pendingPatches.set(id, { view, timer: null });
        flushPatch(id);
      }
      for (const message of messages) {
        live.publish(id, { type: 'message', message });
      }
    } else if (view) {
      schedulePatch(id, view);
    }
    return result;
  }

  function view(id: string): CampaignView | null {
    const g = loadTable(id);
    if (!g) return null;
    return viewOf(g.c, g.pcs, g.ix);
  }

  function publishView(id: string): CampaignView | null {
    const current = view(id);
    if (current) schedulePatch(id, current);
    return current;
  }

  function snapshot(id: string, kind: string): string | null {
    const g = loadTable(id);
    if (!g) return null;
    const seq = db.lastSeq(id);
    const doc: SnapshotDoc = {
      campaign: g.c,
      characters: [...g.pcs.values()].map((pc) => ({ ...pc })),
      seq,
      turn: db.getTurn(id),
    };
    const snapshotId = db.tx(() =>
      db.saveSnapshot({
        campaignId: id,
        kind,
        seq,
        doc,
        at: g.now || now(),
      }),
    );
    db.pruneSnapshots(id, kind, 40);
    return snapshotId;
  }

  function hasSnapshot(id: string, kind: string): boolean {
    return db.getLatestSnapshot(id, kind) !== null;
  }

  function restore(id: string, kind: string): UndoResult | null {
    let result: UndoResult | null = null;

    db.tx(() => {
      const latest = db.getLatestSnapshot(id, kind);
      if (!latest) return;
      const raw = latest.doc as Partial<SnapshotDoc> & {
        c?: Campaign;
        pcs?: Character[] | Record<string, Character>;
        turn?: unknown | null;
      };
      let campaign: Campaign | undefined;
      let characters: Character[] = [];
      if (raw?.campaign && Array.isArray(raw.characters)) {
        campaign = raw.campaign;
        characters = raw.characters;
      } else if (raw?.c) {
        campaign = raw.c;
        if (Array.isArray(raw.pcs)) characters = raw.pcs;
        else if (raw.pcs && typeof raw.pcs === 'object') characters = Object.values(raw.pcs);
      }
      if (!campaign) {
        db.deleteSnapshot(latest.id);
        return;
      }

      const stamp = now();
      const current = db.getCampaign(id);
      if (!current) throw new HttpError(404, 'La partida no existe.');
      const row = db.getCampaignRow(id);
      const currentVersion = Number(row?.version ?? campaign.version ?? 1);
      const restored: Campaign = {
        ...campaign,
        id,
        version: currentVersion + 1,
        updatedAt: stamp,
        members: current.members.map((member) => ({ ...member })),
      };
      const restoredIx = ixFor(restored);

      const currentCharacterIds = new Set(
        db.listCharactersByCampaign(id).map((character) => character.id),
      );
      for (const snapshotCharacter of characters) {
        if (!currentCharacterIds.has(snapshotCharacter.id)) continue;
        const existing = db.getCharacter(snapshotCharacter.id);
        if (!existing || existing.campaignId !== id) continue;
        db.upsertCharacter({
          ...snapshotCharacter,
          userId: existing.userId,
          portrait: existing.portrait,
          campaignId: id,
          updatedAt: stamp,
        });
      }

      for (const member of restored.members) {
        if (!member.characterId) continue;
        const character = db.getCharacter(member.characterId);
        if (!character || character.campaignId !== id) member.characterId = null;
      }

      let restoredTurn: unknown = 'turn' in raw ? raw.turn : null;
      if (
        restored.turn &&
        (restored.turn.status === 'thinking' || restored.turn.status === 'writing')
      ) {
        restored.turn = { ...restored.turn, status: 'idle', error: null };
        restoredTurn = null;
      }

      const pcs = new Map(
        db.listCharactersByCampaign(id).map((character) => [character.id, character]),
      );
      const referenced = new Set<string>();
      const addPending = (pending: Pending | null | undefined): void => {
        if (!pending) return;
        if ('characterId' in pending) referenced.add(pending.characterId);
        if (pending.type === 'roll' && pending.group) {
          referenced.add(pending.group.leaderId);
        }
        if (pending.type === 'rest') {
          for (const [ownerId, moves] of Object.entries(pending.choices)) {
            referenced.add(ownerId);
            for (const move of moves ?? []) {
              if ('targetId' in move) referenced.add(move.targetId);
            }
          }
        }
      };
      if (restored.turn) {
        addPending(restored.turn.pending);
        for (const pending of restored.turn.queue ?? []) addPending(pending);
      }
      for (const adversary of restored.scene.adversaries) {
        for (const engagedId of adversary.engaged ?? []) referenced.add(engagedId);
      }
      if (referenced.size > 0) {
        const undoGame: Game = {
          c: restored,
          pcs,
          ix: restoredIx,
          rng: makeRng(),
          now: stamp,
          newId,
          out: [],
        };
        const beforeLeave = new Map(
          [...pcs].map(([pcId, pc]) => [pcId, JSON.stringify(pc)]),
        );
        for (const goneId of referenced) {
          if (!pcs.has(goneId)) leave(undoGame, goneId);
        }
        for (const [pcId, pc] of pcs) {
          if (JSON.stringify(pc) === beforeLeave.get(pcId)) continue;
          pc.updatedAt = stamp;
          db.upsertCharacter(pc);
        }
      }
      if (
        restored.turn &&
        restored.turn.status === 'waiting' &&
        restored.turn.pending === null &&
        (restored.turn.queue?.length ?? 0) === 0
      ) {
        restored.turn = { ...restored.turn, status: 'idle', error: null };
        restoredTurn = null;
      }

      db.saveCampaign(restored);
      syncMembers(restored);

      if (restoredTurn === null || restoredTurn === undefined) db.deleteTurn(id);
      else db.saveTurn(id, restoredTurn);

      const cutSeq = Math.max(Number(latest.seq) || 0, Number(raw.seq) || 0);
      db.markMessagesUndoneAfter(id, cutSeq);
      db.deleteSnapshot(latest.id);
      db.pruneSnapshots(id, kind, 40);

      const restoredView = viewOf(restored, pcs, restoredIx);
      const page = db.pageMessages(id, null, 40);
      result = { view: restoredView, messages: page.messages, hasMore: page.hasMore };
    });

    if (!result) return null;
    const done = result as UndoResult;
    cancelPendingPatch(id);
    lastPublished.set(id, done.view);
    live.publish(id, {
      type: 'reset',
      view: done.view,
      messages: done.messages,
      hasMore: done.hasMore,
    });
    return done;
  }

  function undo(id: string): UndoResult {
    const restored = restore(id, 'input');
    if (restored) return restored;
    const current = view(id);
    if (!current) throw new HttpError(404, 'La partida no existe.');
    const page = db.pageMessages(id, null, 40);
    return { view: current, messages: page.messages, hasMore: page.hasMore };
  }

  return {
    loadTable,
    updateTable,
    requireMember,
    requireOwner,
    view,
    publishView,
    snapshot,
    hasSnapshot,
    restore,
    undo,
    pageMessages: (id, before, limit) => db.pageMessages(id, before, limit),
  };
}
