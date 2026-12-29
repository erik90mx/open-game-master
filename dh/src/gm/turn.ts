import type { Game } from '../engine/game.ts';
import { anyStanding, emit } from '../engine/game.ts';
import type { LiveEvent, Message } from '../shared/types.ts';
import type { ChatMessage, ChatOptions, ChatResult, Llm, ToolCall } from './llm.ts';
import { LlmError, retryEffort } from './llm.ts';
import { cleanProse, dropEcho, spokenRoll } from './prose.ts';
import { idiomaDeCampana } from './idioma.ts';
import type { Idioma } from '../idiomas/idioma.ts';
import { tutear } from './tuteo.ts';
import { fit, historyMessages, systemPrompt, turnMessage, type NotaGrupo } from './context.ts';
import { runTool, toolDefs } from './tools.ts';
import type { RolledRoll, ToolOutcome } from './tools.ts';
import { INITIAL_PLAY } from './prepare.ts';
import { markMentions } from '../engine/gm-moves.ts';
import { updateMemory } from './memory.ts';
import { updateSuggestions } from './suggest.ts';
import { storyContextTokens, storyWindowAssumed } from '@/lib/model-client';
import { configuredDefaultStorySettings } from '@/lib/runtime-defaults';

export interface TurnDoc {
  messages: ChatMessage[];
  queue: ToolCall[];
  waiting: string | null;
  notes: string[];
  rounds: number;
  nudged: boolean;
  askRoll?: string | null;
  rollNudged?: boolean;
  input: string;
  upTo: number;
  rejectedAdjusts?: string[];
  rolled?: RolledRoll[];
}

export interface TurnConfig {
  effort?: string;
  budget?: number;
  delays?: { busy: number[]; fail: number[] };
  sleep?: (ms: number) => Promise<void>;
}

export interface TurnDeps {
  llm: Llm;
  update<T>(id: string, fn: (g: Game) => T): T | void;
  load(id: string): Game;
  messages(id: string): Message[];
  saveTurn(id: string, doc: TurnDoc | null): void;
  readTurn(id: string): TurnDoc | null;
  publish(id: string, event: LiveEvent): void;
  snapshot(id: string, kind: string): void;
  newId: () => string;
  publicNotes?: (id: string) => NotaGrupo[];
  onTurnClosed?: (id: string, info: { first: boolean }) => void;
  config?: TurnConfig;
}

export interface Turns {
  begin(id: string, input: string, upTo?: number): Promise<void>;
  answer(id: string, guide: string, upTo?: number): Promise<void>;
  resume(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
  isBusy(id: string): boolean;
}

const NUDGE_TEXT =
  '[Mesa] Con ese resultado el foco es tuyo y nadie actuó. Activa a un adversario o aplica una consecuencia con tus herramientas. No repitas lo ya narrado.';
const TABLE_APPLIED = 'La mesa ya aplicó todo esto: solo nárralo.';

function withTableGuide(text: string): string {
  return text ? `${text}\n${TABLE_APPLIED}` : TABLE_APPLIED;
}

const MAX_ROUNDS = 8;
const DELAYS_5XX = [2000, 6000];
const DELAYS_429 = [2000, 4000, 8000, 15000, 25000];

function cloneDoc(doc: TurnDoc): TurnDoc {
  return {
    messages: doc.messages.map((message) => ({
      role: message.role,
      content: message.content,
      toolCalls: message.toolCalls?.map((call) => ({ ...call })),
      toolCallId: message.toolCallId,
    })),
    queue: doc.queue.map((call) => ({ ...call })),
    waiting: doc.waiting,
    notes: [...doc.notes],
    rounds: doc.rounds,
    nudged: doc.nudged,
    askRoll: typeof doc.askRoll === 'string' ? doc.askRoll : null,
    rollNudged: Boolean(doc.rollNudged),
    input: doc.input,
    upTo: doc.upTo,
    rejectedAdjusts: doc.rejectedAdjusts ? [...doc.rejectedAdjusts] : [],
    rolled: doc.rolled ? doc.rolled.map((entry) => ({ ...entry })) : [],
  };
}

function recentTextFrom(messages: Message[]): string {
  return messages
    .filter((message) => message.kind !== 'aside')
    .filter((message) => !(message as Message & { undone?: boolean }).undone)
    .slice(-12)
    .map((message) => message.text || '')
    .join('\n')
    .slice(-4000);
}

function narrativesFrom(messages: Message[]): string[] {
  return messages
    .filter((message) => message.kind === 'gm')
    .map((message) => message.text || '')
    .filter((text) => text.trim().length > 0)
    .slice(-12);
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function fakeTimersActive(): boolean {
  const fn = globalThis.setTimeout as unknown as { clock?: unknown; _isMockFunction?: boolean };
  return Boolean(fn?.clock || fn?._isMockFunction);
}

function sleepFor(config: TurnConfig | undefined, ms: number): Promise<void> {
  if (typeof config?.sleep === 'function') {
    return Promise.resolve(config.sleep(ms));
  }
  if (ms > 0 && process.env.VITEST && !fakeTimersActive()) return Promise.resolve();
  return defaultSleep(ms);
}

function errorMessage(error: unknown): string {
  if (error instanceof LlmError) return error.message;
  return 'El modelo no respondió. Puedes continuar el turno cuando quieras.';
}

function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name;
  return name === 'AbortError' || name === 'CanceledError';
}

function turnActed(doc: TurnDoc): boolean {
  const results = new Map<string, string>();
  for (const message of doc.messages) {
    if (message.role === 'tool' && message.toolCallId) {
      results.set(message.toolCallId, message.content || '');
    }
  }
  const acting = new Set(['activar_adversario', 'ataque_en_grupo', 'danar', 'condicion', 'cuenta_regresiva']);
  for (const message of doc.messages) {
    if (message.role !== 'assistant') continue;
    for (const call of message.toolCalls ?? []) {
      if (!acting.has(call.name)) continue;
      const result = results.get(call.id) ?? '';
      if (result.trim().startsWith('{') && result.includes('"error"')) continue;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.arguments) as Record<string, unknown>;
      } catch {
        args = {};
      }
      if (call.name === 'condicion') {
        const poner = args.poner;
        if (poner === false || poner === 'false' || poner === 'no' || poner === 0) continue;
      }
      if (call.name === 'cuenta_regresiva') {
        const action = String(args.hacer ?? '').toLowerCase();
        if (!/avanzar|advance|bajar|tick/.test(action)) continue;
      }
      return true;
    }
  }
  return false;
}

class DeltaStreamer {
  private readonly publish: (event: LiveEvent) => void;
  readonly id: string;
  private pending = '';
  private lastAt = 0;
  private started = false;
  private closed = false;

  constructor(publish: (event: LiveEvent) => void, id: string) {
    this.publish = publish;
    this.id = id;
  }

  hasContent(): boolean {
    return this.started || this.pending.length > 0;
  }

  private emit(text: string): void {
    if (!text || this.closed) return;
    this.publish({ type: 'delta', id: this.id, text });
    this.lastAt = Date.now();
    this.started = true;
  }

  push(text: string): void {
    if (!text || this.closed) return;
    this.pending += text;
    const now = Date.now();
    if (!this.started || now - this.lastAt >= 60) {
      const chunk = this.pending;
      this.pending = '';
      this.emit(chunk);
    }
  }

  reset(): void {
    const had = this.hasContent();
    this.pending = '';
    this.lastAt = 0;
    this.started = false;
    if (had) this.publish({ type: 'delta', id: this.id, text: '', reset: true });
  }

  async finish(): Promise<void> {
    if (this.closed) return;
    if (this.pending) {
      const elapsed = Date.now() - this.lastAt;
      if (this.started && elapsed < 60) await defaultSleep(60 - elapsed);
      const chunk = this.pending;
      this.pending = '';
      this.emit(chunk);
    }
    if (this.started) this.publish({ type: 'deltaEnd', id: this.id });
    this.closed = true;
  }

  end(): void {
    if (this.closed) return;
    this.pending = '';
    if (this.started) this.publish({ type: 'deltaEnd', id: this.id });
    this.closed = true;
  }
}

export function createTurns(deps: TurnDeps): Turns {
  const active = new Set<string>();
  const promises = new Map<string, Promise<void>>();
  const controllers = new Map<string, AbortController>();
  const suggestionControllers = new Map<string, AbortController>();
  const generations = new Map<string, number>();
  const streams = new Map<string, DeltaStreamer>();
  const lastCallDocs = new Map<string, TurnDoc>();

  const bumpGeneration = (id: string): number => {
    const next = (generations.get(id) ?? 0) + 1;
    generations.set(id, next);
    return next;
  };

  const alive = (id: string, gen: number): boolean => generations.get(id) === gen;

  const abortSuggestions = (id: string): void => {
    const controller = suggestionControllers.get(id);
    if (!controller) return;
    suggestionControllers.delete(id);
    controller.abort();
  };

  const mutate = <T,>(id: string, fn: (g: Game) => T): T => {
    let value!: T;
    deps.update(id, (g) => {
      value = fn(g);
      return value;
    });
    return value;
  };

  const setStatus = (
    id: string,
    status: Game['c']['turn']['status'],
    error: string | null = null,
  ): void => {
    mutate(id, (g) => {
      g.c.turn.status = status;
      g.c.turn.error = status === 'error' ? error : null;
    });
  };

  const save = (id: string, doc: TurnDoc | null): void => {
    deps.saveTurn(id, doc ? cloneDoc(doc) : null);
  };

  const startDoc = (id: string, input: string, upTo: number): TurnDoc => {
    const g = deps.load(id);
    const history = deps.messages(id).filter((message) => message.seq <= upTo);
    const recentText = recentTextFrom(history);
    const narratives = narrativesFrom(history);
    const doc: TurnDoc = {
      messages: [turnMessage(g, input, recentText, narratives)],
      queue: [],
      waiting: null,
      notes: [],
      rounds: 0,
      nudged: false,
      askRoll: null,
      rollNudged: false,
      input,
      upTo,
      rejectedAdjusts: [],
      rolled: [],
    };
    save(id, doc);
    return doc;
  };

  const beginTurn = (id: string, input: string, gen: number, upTo: number): Promise<void> => {
    mutate(id, (g) => {
      g.c.turn.status = 'thinking';
      g.c.turn.error = null;
      g.c.turn.suggestions = [];
    });
    const doc = startDoc(id, input, upTo);
    return runTurn(id, doc, gen);
  };

  const continueQueued = async (
    id: string,
    doc: TurnDoc,
    calls: ToolCall[],
    gen: number,
  ): Promise<'continue' | 'stop' | 'end'> => {
    const ordered = [...calls.filter((call) => call.name !== 'sugerir'), ...calls.filter((call) => call.name === 'sugerir')];
    for (let index = 0; index < ordered.length; index += 1) {
      if (!alive(id, gen)) return 'stop';
      const call = ordered[index]!;
      let outcome: ToolOutcome | undefined;
      try {
        const toolContext = {
          input: doc.input,
          results: doc.messages
            .filter((message) => message.role === 'tool')
            .map((message) => message.content ?? ''),
          rejected: doc.rejectedAdjusts ?? (doc.rejectedAdjusts = []),
          rolled: doc.rolled ?? (doc.rolled = []),
        };
        mutate(id, (g) => {
          outcome = runTool(g, call, toolContext);
          if (outcome.failed) {
            throw new Error(outcome.result);
          }
          return outcome;
        });
      } catch {
        if (!alive(id, gen)) return 'stop';
        if (!outcome) {
          outcome = { result: JSON.stringify({ error: 'No se pudo aplicar; sigue sin ella.' }), failed: true };
        }
      }
      if (!alive(id, gen)) return 'stop';
      const result = outcome ?? { result: JSON.stringify({ error: 'No se pudo aplicar; sigue sin ella.' }), failed: true };
      if (result.failed) {
        doc.messages.push({
          role: 'tool',
          content: result.result,
          toolCallId: call.id,
        });
        save(id, doc);
        await Promise.resolve();
        if (!alive(id, gen)) return 'stop';
        continue;
      }
      if (result.waits) {
        doc.askRoll = null;
        doc.waiting = call.id;
        const rest = ordered.slice(index + 1);
        doc.queue = [...rest, ...doc.queue];
        if (!alive(id, gen)) return 'stop';
        mutate(id, (g) => {
          g.c.turn.status = 'waiting';
          g.c.turn.error = null;
        });
        save(id, doc);
        return 'stop';
      }
      doc.messages.push({
        role: 'tool',
        content: result.result,
        toolCallId: call.id,
      });
      save(id, doc);
      if (result.end) {
        doc.queue = [];
        doc.waiting = null;
        return 'end';
      }
      await Promise.resolve();
      if (!alive(id, gen)) return 'stop';
    }
    return 'continue';
  };

  const needNudge = (id: string, doc: TurnDoc): boolean => {
    if (doc.nudged) return false;
    const g = deps.load(id);
    const inCombat =
      g.c.scene.kind === 'combat' ||
      g.c.scene.adversaries.some((entry) => !entry.defeated && entry.hp > 0);
    if (!inCombat) return false;
    if (g.c.turn.spotlight !== 'gm' || g.c.turn.freeMoves <= 0 || g.c.turn.activated.length > 0) return false;
    return !turnActed(doc);
  };

  const nudgeAndContinue = (id: string, doc: TurnDoc, gen: number): boolean => {
    if (!needNudge(id, doc)) return false;
    if (!alive(id, gen)) return false;
    doc.nudged = true;
    doc.messages.push({ role: 'user', content: NUDGE_TEXT });
    save(id, doc);
    return true;
  };

  const askRollAndContinue = (id: string, doc: TurnDoc, gen: number): boolean => {
    if (!doc.askRoll) return false;
    if (doc.rounds >= MAX_ROUNDS - 1) return false;
    if (doc.rollNudged) return false;
    if (!alive(id, gen)) return false;
    doc.rollNudged = true;
    doc.messages.push({
      role: 'user',
      content: `[Mesa] Escribiste «${doc.askRoll}» y así nadie puede lanzar los dados. Llama a \`pedir_tirada\` con eso. No repitas lo ya narrado.`,
    });
    save(id, doc);
    return true;
  };

  const scheduleMemory = (id: string): void => {
    void updateMemory(deps, id).catch(() => {});
  };

  const closeTurn = (id: string, gen: number, doc: TurnDoc): void => {
    if (!alive(id, gen)) return;
    mutate(id, (g) => {
      g.c.turn.status = 'idle';
      g.c.turn.error = null;
      g.c.turn.spotlight = 'players';
      g.c.turn.freeMoves = 0;
      g.c.turn.activated = [];
    });
    save(id, null);
    streams.delete(id);
    if (typeof deps.onTurnClosed === 'function') {
      try {
        deps.onTurnClosed(id, { first: doc.input === INITIAL_PLAY });
      } catch {
        // Un gancho de novedades nunca puede tumbar el turno.
      }
    }
    let needsSuggestions = false;
    try {
      const g = deps.load(id);
      needsSuggestions =
        g.c.turn.status === 'idle' && g.c.turn.suggestions.length === 0 && anyStanding(g);
    } catch {
      needsSuggestions = false;
    }
    if (needsSuggestions) {
      abortSuggestions(id);
      const controller = new AbortController();
      suggestionControllers.set(id, controller);
      void updateSuggestions(
        { ...deps, effort: deps.config?.effort },
        id,
        () => alive(id, gen) && deps.load(id).c.turn.status === 'idle',
        controller.signal,
      )
        .finally(() => {
          if (suggestionControllers.get(id) === controller) suggestionControllers.delete(id);
        })
        .catch(() => {});
    }
    scheduleMemory(id);
  };

  const callLlm = async (
    id: string,
    messages: ChatMessage[],
    options: ChatOptions,
    gen: number,
    streamer: DeltaStreamer,
    idioma: Idioma,
  ): Promise<ChatResult | null> => {
    const config = deps.config;
    let retries5xx = 0;
    let retries429 = 0;
    let currentEffort = config?.effort && config.effort.trim() ? config.effort : options.effort;
    let partialRaw = '';
    let publishedClean = '';
    const resetPartial = (): void => {
      partialRaw = '';
      publishedClean = '';
      streamer.reset();
    };

    for (;;) {
      if (!alive(id, gen)) return null;
      const controller = new AbortController();
      controllers.set(id, controller);
      let writingSet = false;
      const opts: ChatOptions = {
        ...options,
        signal: controller.signal,
        onText: (chunk: string) => {
          if (!alive(id, gen) || controller.signal.aborted) return;
          partialRaw += chunk;
          const clean = cleanProse(partialRaw, { partial: true, idioma });
          if (clean.startsWith(publishedClean)) {
            const addition = clean.slice(publishedClean.length);
            if (addition) {
              if (!writingSet) {
                writingSet = true;
                setStatus(id, 'writing');
              }
              streamer.push(addition);
              publishedClean = clean;
            }
          }
        },
      };
      if (currentEffort !== undefined) opts.effort = currentEffort;
      try {
        const result = await deps.llm.chat(messages, opts);
        if (!alive(id, gen) || controller.signal.aborted) return null;
        return result;
      } catch (error) {
        if (!alive(id, gen) || controller.signal.aborted || isAbortLike(error)) return null;
        if (error instanceof LlmError && error.limit) throw error;
        const busy = error instanceof LlmError && error.busy;
        const retryable = error instanceof LlmError ? error.retry : true;
        if (!retryable) throw error;
        const delays = busy
          ? config?.delays?.busy ?? DELAYS_429
          : config?.delays?.fail ?? DELAYS_5XX;
        const used = busy ? retries429 : retries5xx;
        if (used >= delays.length) throw error;
        if (busy) retries429 += 1;
        else retries5xx += 1;
        const nextEffort = retryEffort(currentEffort, error);
        if (nextEffort !== currentEffort) {
          currentEffort = nextEffort;
          console.warn(
            `El modelo se pasó de tiempo en max (${options.purpose ?? 'desconocido'}); sigue en high.`,
          );
        }
        resetPartial();
        setStatus(id, 'thinking');
        await sleepFor(config, delays[used] ?? 0);
        if (!alive(id, gen)) return null;
      } finally {
        if (controllers.get(id) === controller) controllers.delete(id);
      }
    }
  };

  const runTurn = async (id: string, doc: TurnDoc, gen: number): Promise<void> => {
    let emptyRetried = false;
    try {
      for (;;) {
        if (!alive(id, gen)) return;
        if (doc.queue.length > 0) {
          const queued = doc.queue.splice(0);
          const queuedOutcome = await continueQueued(id, doc, queued, gen);
          if (!alive(id, gen)) return;
          if (queuedOutcome === 'stop') return;
          if (queuedOutcome === 'end') {
            if (askRollAndContinue(id, doc, gen)) continue;
            if (nudgeAndContinue(id, doc, gen)) continue;
            closeTurn(id, gen, doc);
            return;
          }
          continue;
        }
        if (doc.rounds >= MAX_ROUNDS) {
          closeTurn(id, gen, doc);
          return;
        }
        const g = deps.load(id);
        const idioma = idiomaDeCampana(g.c);
        const history = deps.messages(id).filter((message) => message.seq <= doc.upTo);
        const system = systemPrompt(g, deps.publicNotes?.(id));
        const hist = historyMessages(history, g);
        const ajustes = configuredDefaultStorySettings();
        const budget =
          deps.config?.budget ??
          (storyWindowAssumed(ajustes)
            ? 60_000
            : Math.min(60_000, 0.6 * storyContextTokens(ajustes)));
        const messages = fit({ system, history: hist, turn: doc.messages, budget });
        const lastRound = doc.rounds === MAX_ROUNDS - 1;
        const tools = lastRound ? undefined : toolDefs(g);

        setStatus(id, 'thinking');
        save(id, doc);
        lastCallDocs.set(id, cloneDoc(doc));
        if (typeof deps.snapshot === 'function') deps.snapshot(id, 'llm');

        const streamer = new DeltaStreamer((event) => {
          if (alive(id, gen)) deps.publish(id, event);
        }, deps.newId());
        streams.set(id, streamer);
        let result: ChatResult | null;
        try {
          result = await callLlm(
            id,
            messages,
            { tools, temperature: 0.85, topP: 0.95, purpose: 'turno' },
            gen,
            streamer,
            idioma,
          );
        } catch (error) {
          if (!alive(id, gen)) return;
          streamer.reset();
          streamer.end();
          streams.delete(id);
          if (!alive(id, gen)) return;
          setStatus(id, 'error', errorMessage(error));
          save(id, doc);
          return;
        }
        if (!alive(id, gen) || result === null) return;
        streams.delete(id);
        const base = cleanProse(result.text ?? '', { idioma });
        const spoken =
          idioma === 'es'
            ? spokenRoll(tutear(base))
            : { text: base, asked: false, phrases: [] as string[] };
        const clean = dropEcho(spoken.text, doc.input);
        if (clean && !streamer.hasContent()) streamer.push(clean);
        await streamer.finish();
        if (!alive(id, gen)) return;
        doc.rounds += 1;

        const calls = lastRound ? [] : result.calls ?? [];
        if (spoken.asked) {
          const quoted = spoken.phrases.join(' ').replace(/\s+/g, ' ').trim().slice(0, 240).trim();
          doc.askRoll = quoted || null;
        }
        if (clean || calls.length > 0) {
          const assistant: ChatMessage = { role: 'assistant', content: clean };
          if (calls.length > 0) assistant.toolCalls = calls;
          doc.messages.push(assistant);
        }
        if (clean) {
          if (!alive(id, gen)) return;
          setStatus(id, 'writing');
          mutate(id, (fresh) => {
            emit(fresh, {
              kind: 'gm',
              userId: null,
              characterId: null,
              text: clean,
              data: null,
            });
            markMentions(fresh, clean);
          });
        }
        save(id, doc);

        if (calls.length > 0) {
          const outcome = await continueQueued(id, doc, calls, gen);
          if (!alive(id, gen)) return;
          if (outcome === 'stop') return;
          if (outcome === 'end') {
            if (askRollAndContinue(id, doc, gen)) continue;
            if (nudgeAndContinue(id, doc, gen)) continue;
            closeTurn(id, gen, doc);
            return;
          }
          continue;
        }

        if (!clean) {
          if (!emptyRetried && !spoken.asked) {
            emptyRetried = true;
            save(id, doc);
            continue;
          }
          if (askRollAndContinue(id, doc, gen)) continue;
          closeTurn(id, gen, doc);
          return;
        }

        if (askRollAndContinue(id, doc, gen)) continue;
        if (nudgeAndContinue(id, doc, gen)) continue;
        closeTurn(id, gen, doc);
        return;
      }
    } catch (error) {
      if (!alive(id, gen)) return;
      setStatus(id, 'error', errorMessage(error));
      save(id, doc);
    } finally {
      if (alive(id, gen)) {
        active.delete(id);
        promises.delete(id);
        streams.delete(id);
        controllers.delete(id);
      }
    }
  };

  const start = (id: string): number => {
    const gen = bumpGeneration(id);
    abortSuggestions(id);
    active.add(id);
    return gen;
  };

  const wrap = (id: string, promise: Promise<void>): Promise<void> => {
    promises.set(id, promise);
    return promise.finally(() => {
      if (promises.get(id) === promise) promises.delete(id);
    });
  };

  const begin = (id: string, input: string, upTo = 0): Promise<void> => {
    if (active.has(id)) return Promise.resolve();
    // Un documento con la mesa en reposo o en error quedó de un turno que no cerró: se reemplaza.
    if (deps.readTurn(id) !== null && !['idle', 'error'].includes(deps.load(id).c.turn.status)) return Promise.resolve();
    const gen = start(id);
    if (input !== INITIAL_PLAY) {
      mutate(id, (g) => {
        g.c.chapter.plays = (g.c.chapter.plays ?? 0) + 1;
      });
    }
    return wrap(id, beginTurn(id, input, gen, upTo));
  };

  const answer = (id: string, guide: string, upTo = 0): Promise<void> => {
    if (active.has(id)) return Promise.resolve();
    const g = deps.load(id);
    const pending = g.c.turn.pending !== null || (g.c.turn.queue?.length ?? 0) > 0;
    const stored = deps.readTurn(id);
    if (!stored) {
      if (pending) return Promise.resolve();
      const gen = start(id);
      return wrap(id, beginTurn(id, withTableGuide(guide), gen, upTo));
    }
    const doc = cloneDoc(stored);
    doc.notes.push(guide);
    if (pending) {
      mutate(id, (fresh) => {
        fresh.c.turn.status = 'waiting';
        fresh.c.turn.error = null;
      });
      save(id, doc);
      return Promise.resolve();
    }
    if (doc.waiting !== null) {
      const waitingId = doc.waiting;
      const content = withTableGuide(doc.notes.join('\n'));
      doc.messages.push({
        role: 'tool',
        content,
        toolCallId: waitingId,
      });
      doc.waiting = null;
      doc.notes = [];
      save(id, doc);
      const gen = start(id);
      mutate(id, (fresh) => {
        fresh.c.turn.status = 'thinking';
        fresh.c.turn.error = null;
      });
      return wrap(id, runTurn(id, doc, gen));
    }
    const input = withTableGuide(doc.notes.join('\n'));
    const gen = start(id);
    return wrap(id, beginTurn(id, input, gen, upTo));
  };

  const resume = (id: string): Promise<void> => {
    if (active.has(id)) return Promise.resolve();
    const stored = deps.readTurn(id);
    if (!stored) return Promise.resolve();
    const doc = cloneDoc(stored);
    const g = deps.load(id);
    const pending = g.c.turn.pending !== null || (g.c.turn.queue?.length ?? 0) > 0;
    if (doc.waiting !== null && pending) {
      mutate(id, (fresh) => {
        fresh.c.turn.status = 'waiting';
        fresh.c.turn.error = null;
      });
      return Promise.resolve();
    }
    const gen = start(id);
    mutate(id, (fresh) => {
      fresh.c.turn.status = 'thinking';
      fresh.c.turn.error = null;
    });
    return wrap(id, runTurn(id, doc, gen));
  };

  const retry = (id: string): Promise<void> => {
    if (active.has(id)) return Promise.resolve();
    const stored = deps.readTurn(id);
    const cached = lastCallDocs.get(id);
    const source = stored ?? cached;
    if (!source) return Promise.resolve();
    const doc = cloneDoc(source);
    doc.waiting = null;
    doc.notes = [];
    const gen = start(id);
    mutate(id, (fresh) => {
      fresh.c.turn.status = 'thinking';
      fresh.c.turn.error = null;
    });
    return wrap(id, runTurn(id, doc, gen));
  };

  const cancel = async (id: string): Promise<void> => {
    const wasActive = active.has(id);
    const stored = deps.readTurn(id);
    const streamer = streams.get(id);
    const hadSuggestions = suggestionControllers.has(id);
    if (!wasActive && !stored && !streamer && !hadSuggestions) return;
    if (streamer) {
      streamer.reset();
      streamer.end();
    }
    streams.delete(id);
    bumpGeneration(id);
    abortSuggestions(id);
    controllers.get(id)?.abort();
    save(id, null);
    try {
      mutate(id, (g) => {
        g.c.turn.status = 'idle';
        g.c.turn.error = null;
        g.c.turn.spotlight = 'players';
        g.c.turn.freeMoves = 0;
        g.c.turn.activated = [];
      });
    } catch {
      // Si la partida ya no existe, no hay nada que limpiar.
    }
    const running = promises.get(id);
    if (running) await Promise.race([running.catch(() => {}), Promise.resolve()]);
    active.delete(id);
    promises.delete(id);
    controllers.delete(id);
  };

  return {
    begin,
    answer,
    resume,
    retry,
    cancel,
    isBusy: (id: string) => active.has(id),
  };
}
