import type { Character, ContentPack, LiveEvent, Message } from '../src/shared/types.ts';
import type { Game } from '../src/engine/game.ts';
import { indexContent } from '../src/engine/content.ts';
import { makePartidaGame } from './motor-partida-fixture.ts';
import type { TurnDoc, TurnDeps } from '../src/gm/turn.ts';

interface Snapshot {
  kind: string;
  campaign: Game['c'];
  pcs: Array<[string, Character]>;
  messages: Message[];
  turn: TurnDoc | null;
  seq: number;
  msgCounter: number;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export interface FakeBase extends TurnDeps {
  game: Game;
  list: Message[];
  events: LiveEvent[];
  getTurn(): TurnDoc | null;
  snapshots: Snapshot[];
  restoreLast(kind: string): boolean;
}

export function createFakeBase(game: Game, config: Record<string, unknown> = {}): FakeBase {
  let turn: TurnDoc | null = null;
  let seq = 0;
  let msgCounter = 0;
  let idCounter = 0;
  const messages: Message[] = [];
  const events: LiveEvent[] = [];
  const snapshots: Snapshot[] = [];

  const flush = (): void => {
    const existingMax = messages.reduce((max, message) => Math.max(max, message.seq), 0);
    if (existingMax > seq) seq = existingMax;
    for (const draft of game.out) {
      seq += 1;
      msgCounter += 1;
      messages.push({
        ...clone(draft),
        id: `m${msgCounter}`,
        seq,
        at: 'now',
      });
    }
    game.out = [];
  };

  const base: FakeBase = {
    game,
    list: messages,
    events,
    snapshots,
    config: {
      delays: { busy: [0, 0, 0, 0, 0], fail: [0, 0] },
      sleep: async () => {},
      ...config,
    },
    llm: { chat: async () => { throw new Error('Sin modelo'); } },
    load: () => game,
    messages: () => messages,
    update: (_id, fn) => {
      const beforeCampaign = clone(game.c);
      const beforePcs = [...game.pcs.entries()].map(([key, pc]) => [key, clone(pc)] as const);
      const beforeMessages = clone(messages);
      const beforeSeq = seq;
      const beforeMsgCounter = msgCounter;
      try {
        const value = fn(game);
        flush();
        return value;
      } catch (error) {
        game.c = beforeCampaign;
        game.pcs = new Map(beforePcs.map(([key, pc]) => [key, pc]));
        game.out = [];
        messages.splice(0, messages.length, ...beforeMessages);
        seq = beforeSeq;
        msgCounter = beforeMsgCounter;
        throw error;
      }
    },
    saveTurn: (_id, doc) => {
      turn = doc ? clone(doc) : null;
    },
    readTurn: () => (turn ? clone(turn) : null),
    publish: (_id, event) => {
      events.push(clone(event));
    },
    snapshot: (_id, kind) => {
      snapshots.push({
        kind,
        campaign: clone(game.c),
        pcs: [...game.pcs.entries()].map(([key, pc]) => [key, clone(pc)]),
        messages: clone(messages),
        turn: turn ? clone(turn) : null,
        seq,
        msgCounter,
      });
    },
    newId: () => `n${++idCounter}`,
    getTurn: () => (turn ? clone(turn) : null),
    restoreLast: (kind: string) => {
      const index = snapshots.map((entry) => entry.kind).lastIndexOf(kind);
      if (index < 0) return false;
      const snap = snapshots[index]!;
      game.c = clone(snap.campaign);
      game.pcs = new Map(snap.pcs.map(([key, pc]) => [key, clone(pc)]));
      game.out = [];
      messages.splice(0, messages.length, ...clone(snap.messages));
      turn = snap.turn ? clone(snap.turn) : null;
      seq = snap.seq;
      msgCounter = snap.msgCounter;
      return true;
    },
  };
  return base;
}

export function gameWith(
  pcs: Character[],
  rngValues: number[] = [],
  options: { fear?: number; pack?: ContentPack } = {},
): Game {
  const game = makePartidaGame(pcs, rngValues, options.fear ?? 3);
  if (options.pack) game.ix = indexContent(options.pack);
  return game;
}
