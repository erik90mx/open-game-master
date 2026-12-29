import {
  requestCustomMessage,
  requestLocalMessage,
  type ChatMessage as MotorChatMessage,
} from '@/lib/model-client';
import { createDmJobControl, runInDmJob } from '@/lib/dm/job-control';
import { conMuestreo, getGlobalConfig } from '../puertos/ajustes.ts';
import type { Destino, PapelDestino } from './destino.ts';

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

export interface ChatOptions {
  tools?: ToolDef[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  effort?: string;
  purpose?: string;
  role?: PapelDestino;
  /** Si dice que no, el narrador no entra a suplir al modelo auxiliar. */
  permite?: (destino: Destino) => boolean;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  maxMs?: number;
}

export interface ChatUsage {
  prompt: number;
  completion: number;
}

export interface ChatResult {
  text: string;
  calls: ToolCall[];
  usage: ChatUsage;
  finish: string;
  ms: number;
  model?: string;
  backend?: string;
  pagado?: boolean;
}

export interface Llm {
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult>;
}

export class LlmError extends Error {
  retry: boolean;
  busy: boolean;
  limit: boolean;
  slow: boolean;
  status?: number;

  constructor(
    message: string,
    options: { retry?: boolean; busy?: boolean; limit?: boolean; slow?: boolean; status?: number } = {},
  ) {
    super(message);
    this.name = 'LlmError';
    this.retry = options.retry ?? false;
    this.busy = options.busy ?? false;
    this.limit = options.limit ?? false;
    this.slow = options.slow ?? false;
    this.status = options.status;
  }
}

export function retryEffort(effort: string | undefined, error: unknown): string | undefined {
  const slow =
    error instanceof LlmError
      ? error.slow
      : Boolean(
          error &&
            typeof error === 'object' &&
            (error as { slow?: unknown }).slow === true,
        );
  return effort === 'max' && slow ? 'high' : effort;
}

export const LIMIT_MESSAGE =
  'Se agotó la cuota de la IA. Se renueva sola en unas horas; la partida está guardada.';

const LIMIT_429 =
  /(?:usage[\s_-]+limit|quota|rate\s+limit\s+exceeded\s+for\s+the\s+(?:week|day|month)|(?:weekly|daily|monthly|session)\s+(?:usage\s+)?limit|limit\s+exceeded\s+for\s+the\s+(?:week|day|month)|credits?\s+(?:exhausted|exceeded|limit)|billing)/i;

export interface CompatLlmOptions {
  destino: (papel: PapelDestino) => Destino;
  connectDelays?: number[];
}
const DEFAULT_CONNECT_DELAYS = [250, 1000, 2500];
type Esfuerzo = 'none' | 'low' | 'medium' | 'high' | 'max';
function apiMessages(messages: ChatMessage[]): MotorChatMessage[] {
  return messages.map((message) => {
    const out: MotorChatMessage = { role: message.role, content: message.content };
    if (message.role === 'assistant' && message.toolCalls?.length) {
      out.tool_calls = message.toolCalls.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }));
    }
    if (message.role === 'tool') out.tool_call_id = message.toolCallId ?? '';
    return out;
  });
}
function apiTools(tools: ToolDef[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } }));
}
function pausa(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = (): void => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}
interface CuerpoError { error: string; detail: string; code: string }
async function leerError(response: Response): Promise<CuerpoError> {
  let raw = '';
  try { raw = await response.text(); } catch {}
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const text = (value: unknown): string => (typeof value === 'string' ? value : '');
    return { error: text(data.error), detail: text(data.detail), code: text(data.code) };
  } catch { return { error: raw, detail: '', code: '' }; }
}
type Upstream = Awaited<ReturnType<typeof requestCustomMessage>>;
function normalizar(result: Upstream, started: number, resuelto: Destino): ChatResult {
  const raw = Array.isArray(result.message?.tool_calls) ? result.message.tool_calls : [];
  const calls = raw.flatMap((entry, index) => {
    const call = entry as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const name = typeof call?.function?.name === 'string' ? call.function.name : '';
    if (!name) return [];
    const args = call?.function?.arguments;
    const id = typeof call?.id === 'string' && call.id ? call.id : `call_${index}`;
    const argumentsValue = typeof args === 'string' ? args || '{}' : args && typeof args === 'object' ? JSON.stringify(args) : '{}';
    return [{ id, name, arguments: argumentsValue }];
  });
  const content = result.message?.content;
  const text = typeof content === 'string' ? content : '';
  const finish = result.finishReason || (calls.length > 0 ? 'tool_calls' : 'stop');
  if (finish === 'length' && !text && calls.length === 0) throw new LlmError('El modelo tardó demasiado en terminar.', { retry: true, slow: true });
  return {
    text,
    calls,
    usage: { prompt: result.usage?.inputTokens ?? 0, completion: result.usage?.outputTokens ?? 0 },
    finish,
    ms: Math.max(0, Date.now() - started),
    model: result.usage?.model ?? resuelto.model,
    backend: result.usage?.backend ?? resuelto.proveedor,
    pagado: result.usage?.paid ?? resuelto.pagado,
  };
}
function errorHttp(status: number, data: CuerpoError): LlmError {
  if (status === 499 || data.code === 'stopped') return new LlmError('Se canceló la llamada al modelo.', { retry: false });
  if (status === 504) return new LlmError(/stalled/i.test(data.error) ? 'El modelo tardó demasiado en seguir respondiendo.' : 'El modelo tardó demasiado en responder.', { retry: true, status });
  if (status === 429) {
    if (LIMIT_429.test(`${data.error} ${data.detail}`)) return new LlmError(LIMIT_MESSAGE, { retry: false, busy: false, limit: true, status });
    return new LlmError('El modelo está ocupado; inténtalo de nuevo en un momento.', { retry: true, busy: true, status });
  }
  if (status >= 500) return new LlmError('El servicio del modelo no está disponible por ahora.', { retry: true, busy: false, status });
  return new LlmError('El modelo rechazó la solicitud; revisa la configuración.', { retry: false, busy: false, status });
}
const RANGO_ESFUERZO: Record<Esfuerzo, number> = { none: 0, low: 1, medium: 2, high: 3, max: 4 };
function leerEsfuerzo(valor: string | undefined): Esfuerzo | undefined {
  const limpio = (valor ?? '').trim();
  return ['none', 'low', 'medium', 'high', 'max'].includes(limpio) ? (limpio as Esfuerzo) : undefined;
}
function esfuerzoEfectivo(resuelto: Destino, pedido: string | undefined): Esfuerzo | undefined {
  const base = leerEsfuerzo(resuelto.esfuerzo);
  if (!base) return undefined;
  const inferior = leerEsfuerzo(pedido);
  if (!inferior) return base;
  return RANGO_ESFUERZO[inferior] < RANGO_ESFUERZO[base] ? inferior : base;
}
function temperaturaPropia(papel: PapelDestino, pedida: number | undefined): number | undefined {
  const sampling = getGlobalConfig().sampling;
  if (sampling.profile !== '' && sampling.profile !== 'default') return undefined;
  const delPanel = papel === 'utility' ? sampling.utility.temperature : sampling.story.temperature;
  if (delPanel !== undefined) return undefined;
  return pedida ?? 1;
}
function esCancelacion(error: unknown): boolean {
  if (error instanceof LlmError && error.message === 'Se canceló la llamada al modelo.') return true;
  const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : '';
  return name === 'AbortError' || name === 'CanceledError';
}
function mismoDestino(a: Destino, b: Destino): boolean {
  return a.proveedor === b.proveedor && a.baseUrl === b.baseUrl && a.model === b.model && a.apiKey === b.apiKey;
}
export function compatLlm(options: CompatLlmOptions): Llm {
  const connectDelays = options.connectDelays ?? DEFAULT_CONNECT_DELAYS;
  return {
    async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
      const started = Date.now();
      const papel: PapelDestino = opts.role === 'utility' ? 'utility' : 'story';
      const intentar = async (resuelto: Destino, papelLlamada: PapelDestino): Promise<ChatResult> => {
        // El motor capa la salida a 16 384 si falta; un plan real en max usó 23 071 tokens.
        if (!process.env.OPENROUTER_MAX_TOKENS) process.env.OPENROUTER_MAX_TOKENS = '65536';
        const control = createDmJobControl('', 'turn', () => {});
        let total = false;
        const timer = setTimeout(() => { total = true; control.controller.abort(); }, opts.maxMs ?? 240_000);
        const onAbort = (): void => control.controller.abort();
        if (opts.signal?.aborted) control.controller.abort();
        else opts.signal?.addEventListener('abort', onAbort, { once: true });
        try {
          return await runInDmJob(control, () => conMuestreo({ topP: opts.topP }, async () => {
            let textoSalio = false;
            const effort = esfuerzoEfectivo(resuelto, opts.effort);
            const temperatura = temperaturaPropia(papelLlamada, opts.temperature);
            const request = {
              tools: opts.tools?.length ? apiTools(opts.tools) : undefined,
              ...(temperatura !== undefined ? { temperature: temperatura } : {}),
              onDelta: (delta: string): void => {
                if (delta) textoSalio = true;
                try { opts.onText?.(delta); } catch {}
              },
              maxOutputTokens: opts.maxTokens,
              ...(effort ? { reasoningEffort: effort, effortKnown: true, thinking: effort !== 'none' } : {}),
              timeoutMs: 60_000,
              role: papelLlamada,
            };
            for (let attempt = 0; ; attempt += 1) {
              if (opts.signal?.aborted) throw new LlmError('Se canceló la llamada al modelo.', { retry: false });
              if (total) throw new LlmError('El modelo tardó demasiado en terminar.', { retry: true, slow: true });
              const result = resuelto.proveedor === 'local'
                ? await requestLocalMessage(resuelto.model, apiMessages(messages), request)
                : await requestCustomMessage(resuelto.baseUrl, resuelto.model, resuelto.apiKey, apiMessages(messages), request);
              if (!result.error) return normalizar(result, started, resuelto);
              const status = result.error.status;
              const data = await leerError(result.error);
              if (opts.signal?.aborted) throw new LlmError('Se canceló la llamada al modelo.', { retry: false });
              if (total) throw new LlmError('El modelo tardó demasiado en terminar.', { retry: true, slow: true });
              if (status === 502 && data.detail.startsWith('transport')) {
                if (!textoSalio && attempt < connectDelays.length) {
                  await pausa(connectDelays[attempt] ?? 0, control.controller.signal);
                  continue;
                }
                throw new LlmError('No se pudo contactar al servicio del modelo.', { retry: true });
              }
              throw errorHttp(status, data);
            }
          }));
        } finally {
          clearTimeout(timer);
          opts.signal?.removeEventListener('abort', onAbort);
        }
      };
      const inicial = options.destino(papel);
      try {
        return await intentar(inicial, papel);
      } catch (error) {
        if (papel !== 'utility' || opts.signal?.aborted || esCancelacion(error)) throw error;
        let narrador: Destino;
        try {
          narrador = options.destino('story');
        } catch {
          throw error;
        }
        if (mismoDestino(inicial, narrador) || opts.permite?.(narrador) === false) throw error;
        return await intentar(narrador, 'story');
      }
    },
  };
}
export interface ScriptedStep {
  text?: string;
  calls?: Array<{ id?: string; name: string; arguments?: string }>;
  usage?: Partial<ChatUsage>;
  finish?: string;
  error?: unknown;
  delay?: number;
  ms?: number;
  purpose?: string;
}

export interface ScriptedRequest {
  messages: ChatMessage[];
  opts?: ChatOptions;
}

export interface ScriptedLlm extends Llm {
  requests: ScriptedRequest[];
}

function cloneMessage(message: ChatMessage): ChatMessage {
  return {
    role: message.role,
    content: message.content,
    toolCalls: message.toolCalls?.map((call) => ({ ...call })),
    toolCallId: message.toolCallId,
  };
}

function normalizeCall(
  raw: { id?: string; name: string; arguments?: string },
  stepIndex: number,
  callIndex: number,
): ToolCall {
  return {
    id: raw.id || `call_${stepIndex}_${callIndex}`,
    name: raw.name,
    arguments: raw.arguments ?? '{}',
  };
}

export function scriptedLlm(steps: Array<ScriptedStep | Error>): ScriptedLlm {
  const requests: ScriptedRequest[] = [];
  let cursor = 0;

  return {
    requests,
    async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
      const started = Date.now();
      const next = steps[cursor];
      const isSuggestionStep =
        next !== undefined &&
        typeof next === 'object' &&
        (next as { purpose?: unknown }).purpose === 'sugerencias';
      if (opts.purpose === 'sugerencias' && !isSuggestionStep) {
        return {
          text: '',
          calls: [],
          usage: { prompt: 0, completion: 0 },
          finish: 'stop',
          ms: 0,
        };
      }
      requests.push({ messages: messages.map(cloneMessage), opts: { ...opts } });
      const step = steps[cursor];
      cursor += 1;
      if (step === undefined) {
        throw new LlmError('El guion de pruebas se quedó sin pasos.', { retry: false });
      }
      if (step instanceof Error) throw step;
      if (step.error !== undefined) throw step.error;
      if (step.delay) {
        await new Promise((resolve) => setTimeout(resolve, step.delay));
      }
      const text = typeof step.text === 'string' ? step.text : '';
      if (text) opts.onText?.(text);
      const calls = (step.calls ?? []).map((call, index) => normalizeCall(call, cursor - 1, index));
      return {
        text,
        calls,
        usage: {
          prompt: step.usage?.prompt ?? 0,
          completion: step.usage?.completion ?? 0,
        },
        finish: step.finish ?? (calls.length > 0 ? 'tool_calls' : 'stop'),
        ms: step.ms ?? Math.max(0, Date.now() - started),
      };
    },
  };
}

const DELAYS_BUSY = [2000, 4000, 8000, 15000, 25000];
const DELAYS_FAIL = [2000, 6000];

export interface WithRetryOptions {
  delays?: { busy: number[]; fail: number[] };
  sleep?: (ms: number) => Promise<void> | void;
}

function abortError(): LlmError {
  return new LlmError('Se canceló la llamada al modelo.', { retry: false });
}

function isAbort(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name;
  return name === 'AbortError' || name === 'CanceledError';
}

function fakeTimers(): boolean {
  const fn = globalThis.setTimeout as unknown as { clock?: unknown; _isMockFunction?: boolean };
  return Boolean(fn?.clock || fn?._isMockFunction);
}

function wait(ms: number, sleep: WithRetryOptions['sleep'], signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError());
  const runSleep = (): Promise<void> => {
    if (typeof sleep === 'function') return Promise.resolve(sleep(ms)).then(() => undefined);
    if (ms <= 0 || (process.env.VITEST && !fakeTimers())) return Promise.resolve();
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  };
  if (!signal) return runSleep();
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    runSleep().then(
      () => {
        signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        resolve();
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });
}

export function withRetry(llm: Llm, options: WithRetryOptions = {}): Llm {
  const busyDelays = options.delays?.busy ?? DELAYS_BUSY;
  const failDelays = options.delays?.fail ?? DELAYS_FAIL;
  return {
    async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
      let busyRetries = 0;
      let failRetries = 0;
      let effort = opts.effort;
      for (;;) {
        if (opts.signal?.aborted) throw abortError();
        const attemptOpts = effort === opts.effort ? opts : { ...opts, effort };
        try {
          const result = await llm.chat(messages, attemptOpts);
          if (opts.signal?.aborted) throw abortError();
          return result;
        } catch (error) {
          if (opts.signal?.aborted || isAbort(error)) {
            if (opts.signal?.aborted) throw abortError();
            throw error;
          }
          if (error instanceof LlmError && error.limit) throw error;
          const busy = error instanceof LlmError && error.busy;
          const retryable = error instanceof LlmError ? error.retry : true;
          if (!retryable) throw error;
          const list = busy ? busyDelays : failDelays;
          const used = busy ? busyRetries : failRetries;
          if (used >= list.length) throw error;
          if (busy) busyRetries += 1;
          else failRetries += 1;
          const nextEffort = retryEffort(effort, error);
          if (nextEffort !== effort) {
            effort = nextEffort;
            console.warn(
              `El modelo se pasó de tiempo en max (${opts.purpose ?? 'desconocido'}); sigue en high.`,
            );
          }
          await wait(list[used] ?? 0, options.sleep, opts.signal);
        }
      }
    },
  };
}
