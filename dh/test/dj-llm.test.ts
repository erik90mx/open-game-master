import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { describe, expect, test, vi } from 'vitest';
import { compatLlm, LIMIT_MESSAGE, LlmError, scriptedLlm } from '../src/gm/llm.ts';
import { cleanProse } from '../src/gm/prose.ts';
import type { Destino } from '../src/gm/destino.ts';

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>;

interface LocalServer {
  baseUrl: string;
  close: () => Promise<void>;
}

function fijo(args: {
  baseUrl: string;
  model: string;
  apiKey: string;
  connectDelays?: number[];
  esfuerzo?: string;
}): { destino: () => Destino; connectDelays?: number[] } {
  const esfuerzo = 'esfuerzo' in args ? args.esfuerzo : 'max';
  return {
    destino: () => ({
      proveedor: 'custom',
      baseUrl: args.baseUrl,
      model: args.model,
      apiKey: args.apiKey,
      esfuerzo,
      pagado: false,
    }),
    ...(args.connectDelays !== undefined ? { connectDelays: args.connectDelays } : {}),
  };
}

async function localServer(handler: Handler, port = 0): Promise<LocalServer> {
  const sockets = new Set<Socket>();
  const server = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => { body += chunk; });
    req.on('end', () => {
      void Promise.resolve(handler(req, res, body)).catch((error: unknown) => {
        res.statusCode = 500;
        res.end(String(error));
      });
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function sseParts(res: ServerResponse, parts: string[], status = 200): Promise<void> {
  res.writeHead(status, { 'content-type': 'text/event-stream' });
  for (const part of parts) {
    res.write(part);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  res.end();
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('cliente compatible del modelo', () => {
  test('lee SSE partido, ignora razonamiento, junta tool_calls por index y argumentos en trozos', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"reasoning_content":"pensando"}}]}\n\ndata: {"choices":[{"delta":{"content":"Ho',
      'la "}}]}\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"pedir_","arguments":"{\\"personajes\\":["}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"tirada","arguments":"\\"Kael\\"]}"}}]}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
      'data: {"usage":{"prompt_tokens":10,"completion_tokens":5},"choices":[]}\n\ndata: [DONE]\n\n',
    ];
    let seenBody: Record<string, unknown> = {};
    let seenUrl = '';
    const server = await localServer(async (req, res, body) => {
      seenUrl = req.url ?? '';
      seenBody = JSON.parse(body) as Record<string, unknown>;
      await sseParts(res, chunks);
    });
    const fetchOriginal = globalThis.fetch;
    const pedidas: string[] = [];
    globalThis.fetch = (async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const entrada = args[0];
      const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
      pedidas.push(url);
      return fetchOriginal(...args);
    }) as typeof fetch;
    try {
      const llm = compatLlm(fijo({
        baseUrl: `${server.baseUrl}/`,
        apiKey: 'clave-secreta',
        model: 'modelo-prueba',
      }));
      const received: string[] = [];
      const result = await llm.chat([{ role: 'user', content: 'Hola' }], {
        effort: 'max',
        temperature: 0.1,
        topP: 0.95,
        maxTokens: 200,
        onText: (chunk) => received.push(chunk),
      });
      expect(seenUrl).toBe('/v1/chat/completions');
      expect(seenBody.model).toBe('modelo-prueba');
      expect(seenBody.stream).toBe(true);
      expect(seenBody.stream_options).toEqual({ include_usage: true });
      expect(seenBody.reasoning_effort).toBe('max');
      expect(seenBody.temperature).toBe(0.1);
      expect(seenBody.top_p).toBe(0.95);
      expect(seenBody.max_tokens).toBe(200);
      expect(seenBody.chat_template_kwargs).toEqual({ enable_thinking: true });
      expect(result.text).toBe('Hola ');
      expect(received.join('')).toBe('Hola ');
      expect(result.calls).toEqual([
        { id: 'call_1', name: 'pedir_tirada', arguments: '{"personajes":["Kael"]}' },
      ]);
      expect(result.usage).toEqual({ prompt: 10, completion: 5 });
      expect(result.finish).toBe('tool_calls');
      expect(result.ms).toBeGreaterThanOrEqual(0);
      expect(pedidas.length).toBeGreaterThan(0);
      for (const url of pedidas) expect(new URL(url).origin).toBe(new URL(server.baseUrl).origin);
    } finally {
      globalThis.fetch = fetchOriginal;
      await server.close();
    }
  });

  test('cada nivel de esfuerzo llega tal cual, también low y none', async () => {
    const vistos: unknown[] = [];
    const server = await localServer(async (_req, res, body) => {
      vistos.push((JSON.parse(body) as Record<string, unknown>).reasoning_effort);
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, model: 'modelo-prueba', apiKey: 'secreto' }));
      const niveles = ['none', 'low', 'medium', 'high', 'max'];
      for (const effort of niveles) await llm.chat([{ role: 'user', content: 'Hola' }], { effort });
      expect(vistos).toEqual(niveles);
    } finally {
      await server.close();
    }
  });

  test('omite reasoning_effort vacío y convierte mensajes y herramientas', async () => {
    let seenBody: Record<string, unknown> = {};
    const server = await localServer(async (_req, res, body) => {
      seenBody = JSON.parse(body) as Record<string, unknown>;
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      const llm = compatLlm(fijo({
        baseUrl: server.baseUrl,
        apiKey: 'clave',
        model: 'm',
        esfuerzo: undefined,
      }));
      await llm.chat(
        [
          { role: 'system', content: 's' },
          { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'anotar', arguments: '{}' }] },
          { role: 'tool', content: 'hecho', toolCallId: 'c1' },
        ],
        {
          effort: '',
          tools: [{ name: 'anotar', description: 'Anota', parameters: { type: 'object', properties: {} } }],
        },
      );
      expect('reasoning_effort' in seenBody).toBe(false);
      expect(seenBody.temperature).toBe(1);
      const messages = seenBody.messages as Array<Record<string, unknown>>;
      expect(messages[1]!.tool_calls).toEqual([
        { id: 'c1', type: 'function', function: { name: 'anotar', arguments: '{}' } },
      ]);
      expect(messages[2]!.tool_call_id).toBe('c1');
      expect(seenBody.tools).toEqual([
        {
          type: 'function',
          function: { name: 'anotar', description: 'Anota', parameters: { type: 'object', properties: {} } },
        },
      ]);
    } finally {
      await server.close();
    }
  });

  test('por omisión manda max_tokens 65536 y respeta OPENROUTER_MAX_TOKENS', async () => {
    const previous = process.env.OPENROUTER_MAX_TOKENS;
    const bodies: Array<Record<string, unknown>> = [];
    const server = await localServer(async (_req, res, raw) => {
      bodies.push(JSON.parse(raw) as Record<string, unknown>);
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      delete process.env.OPENROUTER_MAX_TOKENS;
      const llmDefault = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      await llmDefault.chat([{ role: 'user', content: 'hola' }]);
      expect(bodies[0]!.max_tokens).toBe(65536);

      process.env.OPENROUTER_MAX_TOKENS = '2048';
      const llmCustom = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      await llmCustom.chat([{ role: 'user', content: 'hola' }]);
      expect(bodies[1]!.max_tokens).toBe(2048);
    } finally {
      await server.close();
      if (previous === undefined) delete process.env.OPENROUTER_MAX_TOKENS;
      else process.env.OPENROUTER_MAX_TOKENS = previous;
    }
  });

  test('length vacío lanza slow reintentable', async () => {
    const server = await localServer(async (_req, res) => {
      await sseParts(res, [
        'data: {"choices":[{"delta":{"reasoning_content":"pensando"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
      ]);
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      let caught: unknown;
      try {
        await llm.chat([{ role: 'user', content: 'hola' }]);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(LlmError);
      const llmError = caught as LlmError;
      expect(llmError.message).toBe('El modelo tardó demasiado en terminar.');
      expect(llmError.retry).toBe(true);
      expect(llmError.slow).toBe(true);
    } finally {
      await server.close();
    }
  });

  test('length con texto se entrega', async () => {
    const server = await localServer(async (_req, res) => {
      await sseParts(res, [
        'data: {"choices":[{"delta":{"content":"parcial"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
      ]);
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      const result = await llm.chat([{ role: 'user', content: 'hola' }]);
      expect(result.text).toBe('parcial');
      expect(result.calls).toEqual([]);
      expect(result.finish).toBe('length');
    } finally {
      await server.close();
    }
  });

  test('un consumidor de texto roto no corta la respuesta', async () => {
    const server = await localServer(async (_req, res) => {
      await sseParts(res, [
        'data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"la"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      ]);
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      const result = await llm.chat([{ role: 'user', content: 'hola' }], {
        onText: () => {
          throw new Error('consumidor roto');
        },
      });
      expect(result.text).toBe('Hola');
      expect(result.finish).toBe('stop');
    } finally {
      await server.close();
    }
  });

  test('clasifica errores sin filtrar clave ni cuerpo', async () => {
    const cases = [
      {
        status: 401,
        retry: false,
        busy: false,
        message: 'El modelo rechazó la solicitud; revisa la configuración.',
      },
      {
        status: 429,
        retry: true,
        busy: true,
        message: 'El modelo está ocupado; inténtalo de nuevo en un momento.',
      },
      {
        status: 500,
        retry: true,
        busy: false,
        message: 'El servicio del modelo no está disponible por ahora.',
      },
      {
        status: 504,
        retry: true,
        busy: false,
        message: 'El modelo tardó demasiado en responder.',
      },
    ];
    for (const item of cases) {
      const server = await localServer((_req, res) => {
        res.writeHead(item.status, { 'content-type': 'text/plain' });
        res.end('cuerpo-secreto-abc');
      });
      try {
        const llm = compatLlm(fijo({
          baseUrl: server.baseUrl,
          apiKey: 'clave-secreta-xyz',
          model: 'm',
        }));
        let caught: unknown;
        try {
          await llm.chat([{ role: 'user', content: 'hola' }]);
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(LlmError);
        const llmError = caught as LlmError;
        expect(llmError.retry).toBe(item.retry);
        expect(llmError.busy).toBe(item.busy);
        expect(llmError.limit).toBe(false);
        expect(llmError.slow).toBe(false);
        expect(llmError.status).toBe(item.status);
        expect(llmError.message).toBe(item.message);
        expect(llmError.message).not.toContain('clave-secreta-xyz');
        expect(llmError.message).not.toContain('cuerpo-secreto-abc');
      } finally {
        await server.close();
      }
    }
  });

  test('429 de cuota usa LIMIT_MESSAGE y no se marca ocupado', async () => {
    const server = await localServer((_req, res) => {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'usage limit exceeded for the week' } }));
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      let caught: unknown;
      try {
        await llm.chat([{ role: 'user', content: 'hola' }]);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(LlmError);
      const llmError = caught as LlmError;
      expect(llmError.retry).toBe(false);
      expect(llmError.busy).toBe(false);
      expect(llmError.limit).toBe(true);
      expect(llmError.status).toBe(429);
      expect(llmError.message).toBe(LIMIT_MESSAGE);
    } finally {
      await server.close();
    }
  });

  test('scriptedLlm guarda lo recibido y entrega pasos', async () => {
    const llm = scriptedLlm([{ text: 'hola', calls: [{ name: 'sugerir', arguments: JSON.stringify({ opciones: ['a', 'b', 'c'] }) }] }]);
    const result = await llm.chat([{ role: 'user', content: 'x' }], { effort: 'low' });
    expect(result.text).toBe('hola');
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]!.arguments).toContain('opciones');
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]!.messages[0]!.content).toBe('x');
    expect(llm.requests[0]!.opts?.effort).toBe('low');
  });

  test('reintenta conexión rechazada y luego buena', async () => {
    const port = await freePort();
    let server: LocalServer | undefined;
    const llm = compatLlm(fijo({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'k',
      model: 'm',
      connectDelays: [250, 0, 0],
    }));
    const received: string[] = [];
    const running = llm.chat([{ role: 'user', content: 'hola' }], {
      onText: (chunk) => received.push(chunk),
    });
    await sleep(40);
    server = await localServer(async (_req, res) => {
      await sseParts(res, [
        'data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"la"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      ]);
    }, port);
    try {
      const result = await running;
      expect(result.text).toBe('Hola');
      expect(received.join('')).toBe('Hola');
    } finally {
      await server.close();
    }
  });

  test('agota los reintentos de conexión y conserva el error reintentable', async () => {
    const port = await freePort();
    const llm = compatLlm(fijo({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'k',
      model: 'm',
      connectDelays: [0, 0, 0],
    }));
    let caught: unknown;
    try {
      await llm.chat([{ role: 'user', content: 'hola' }]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LlmError);
    const llmError = caught as LlmError;
    expect(llmError.retry).toBe(true);
    expect(llmError.message).toBe('No se pudo contactar al servicio del modelo.');
  });

  test('cancela de inmediato durante la espera entre intentos', async () => {
    const port = await freePort();
    const llm = compatLlm(fijo({
      baseUrl: `http://127.0.0.1:${port}/v1`,
      apiKey: 'k',
      model: 'm',
      connectDelays: [60_000],
    }));
    const controller = new AbortController();
    const running = llm.chat([{ role: 'user', content: 'hola' }], { signal: controller.signal });
    await sleep(20);
    controller.abort();
    let caught: unknown;
    try {
      await running;
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LlmError);
    const llmError = caught as LlmError;
    expect(llmError.retry).toBe(false);
    expect(llmError.message).toBe('Se canceló la llamada al modelo.');
  });

  test('no reintenta respuestas HTTP 500 ni 429', async () => {
    for (const status of [500, 429]) {
      let calls = 0;
      const server = await localServer((_req, res) => {
        calls += 1;
        res.writeHead(status, { 'content-type': 'text/plain' });
        res.end('fallo');
      });
      try {
        const llm = compatLlm(fijo({
          baseUrl: server.baseUrl,
          apiKey: 'k',
          model: 'm',
          connectDelays: [0, 0, 0],
        }));
        await expect(llm.chat([{ role: 'user', content: 'hola' }])).rejects.toBeInstanceOf(LlmError);
        expect(calls).toBe(1);
      } finally {
        await server.close();
      }
    }
  });
});

describe('limpieza de prosa', () => {
  test('quita restos ajenos a la narración y respeta el texto', () => {
    const entrada = [
      'La puerta cruje. 你好 <tag>',
      '[MESA AHORA]',
      'PV 3/6 secreto',
      '',
      'Kael respira. pedir_tirada({"personajes":["Kael"]})',
      '{"error":"no"}',
      '   al final   ',
    ].join('\n');
    const salida = cleanProse(entrada);
    expect(salida).toContain('La puerta cruje.');
    expect(salida).toContain('Kael respira.');
    expect(salida).toContain('al final');
    expect(salida).not.toMatch(/你好|<tag>|MESA|pedir_tirada|\{"error"/);
    expect(salida).not.toContain('PV 3/6');
    expect(salida).not.toMatch(/ {2,}/);
    expect(cleanProse('Texto con acentos y ñ.')).toBe('Texto con acentos y ñ.');
  });
});

describe('limpieza parcial y opciones', () => {
  test('un delimitador sin cerrar no borra lo que sigue en el texto final y se oculta en parcial', () => {
    expect(cleanProse('Hola {mundo')).toContain('mundo');
    expect(cleanProse('Hola [mundo')).toContain('mundo');
    expect(cleanProse('Hola {mundo', { partial: true })).toBe('Hola');
    expect(cleanProse('Hola [mundo', { partial: true })).toBe('Hola');
    expect(cleanProse('Hola {"a":1} mundo', { partial: true })).toBe('Hola mundo');
  });

  test('topP se envía como top_p', async () => {
    let body: Record<string, unknown> = {};
    const server = await localServer(async (_req, res, raw) => {
      body = JSON.parse(raw) as Record<string, unknown>;
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      await llm.chat([{ role: 'user', content: 'hola' }], { topP: 0.95, temperature: 0.85 });
      expect(body.top_p).toBe(0.95);
      expect(body.temperature).toBe(0.85);
    } finally {
      await server.close();
    }
  });

  test('si el auxiliar falla usa el narrador una vez', async () => {
    let auxCalls = 0;
    let narradorCalls = 0;
    const aux = await localServer(async (_req, res) => {
      auxCalls += 1;
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('caído');
    });
    const narrador = await localServer(async (_req, res) => {
      narradorCalls += 1;
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"narrador"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      const llm = compatLlm({
        destino: (papel): Destino =>
          papel === 'utility'
            ? { proveedor: 'custom', baseUrl: aux.baseUrl, model: 'aux', apiKey: '', esfuerzo: 'max', pagado: false }
            : { proveedor: 'custom', baseUrl: narrador.baseUrl, model: 'narrador', apiKey: '', esfuerzo: 'max', pagado: false },
        connectDelays: [0, 0, 0],
      });
      const result = await llm.chat([{ role: 'user', content: 'hola' }], { role: 'utility' });
      expect(result.text).toBe('narrador');
      expect(result.model).toBe('narrador');
      expect(auxCalls).toBe(1);
      expect(narradorCalls).toBe(1);
      await expect(
        llm.chat([{ role: 'user', content: 'hola' }], { role: 'utility', permite: () => false }),
      ).rejects.toThrow();
      expect(auxCalls).toBe(2);
      expect(narradorCalls).toBe(1);
    } finally {
      await aux.close();
      await narrador.close();
    }
  });

  test('si cancelan al auxiliar no llama al narrador', async () => {
    let narradorCalls = 0;
    let pedido!: () => void;
    const visto = new Promise<void>((resolve) => { pedido = resolve; });
    const aux = await localServer(() => { pedido(); });
    const narrador = await localServer(async (_req, res) => {
      narradorCalls += 1;
      await sseParts(res, ['data: {"choices":[{"delta":{"content":"narrador"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
    });
    try {
      const controller = new AbortController();
      const llm = compatLlm({
        destino: (papel): Destino =>
          papel === 'utility'
            ? { proveedor: 'custom', baseUrl: aux.baseUrl, model: 'aux', apiKey: '', esfuerzo: 'max', pagado: false }
            : { proveedor: 'custom', baseUrl: narrador.baseUrl, model: 'narrador', apiKey: '', esfuerzo: 'max', pagado: false },
        connectDelays: [0, 0, 0],
      });
      const running = llm.chat([{ role: 'user', content: 'hola' }], {
        role: 'utility',
        signal: controller.signal,
      });
      await visto;
      controller.abort();
      await expect(running).rejects.toBeInstanceOf(LlmError);
      expect(narradorCalls).toBe(0);
    } finally {
      await aux.close();
      await narrador.close();
    }
  });
});

describe('withRetry y maxMs (07c)', () => {
  test('reintenta 429 con las esperas del turno y respeta signal', async () => {
    const { withRetry, LlmError } = await import('../src/gm/llm.ts');
    const sleeps: number[] = [];
    const busy = () => new LlmError('ocupado', { retry: true, busy: true });
    const llm = scriptedLlm([
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { error: busy() },
      { text: 'ok' },
    ]);
    const wrapped = withRetry(llm, { sleep: async (ms) => { sleeps.push(ms); } });
    const result = await wrapped.chat([{ role: 'user', content: 'x' }]);
    expect(result.text).toBe('ok');
    expect(sleeps).toEqual([2000, 4000, 8000, 15000, 25000]);
    expect(llm.requests).toHaveLength(6);

    const failSleeps: number[] = [];
    const failing = scriptedLlm([
      { error: new LlmError('corte', { retry: true }) },
      { error: new LlmError('corte', { retry: true }) },
      { text: 'bien' },
    ]);
    const wrappedFail = withRetry(failing, { sleep: async (ms) => { failSleeps.push(ms); } });
    expect((await wrappedFail.chat([{ role: 'user', content: 'x' }])).text).toBe('bien');
    expect(failSleeps).toEqual([2000, 6000]);

    const noRetry = scriptedLlm([{ error: new LlmError('mal', { retry: false }) }]);
    const wrappedNo = withRetry(noRetry, { sleep: async () => { throw new Error('no debe dormir'); } });
    await expect(wrappedNo.chat([{ role: 'user', content: 'x' }])).rejects.toThrow('mal');
    expect(noRetry.requests).toHaveLength(1);

    let release!: () => void;
    const pendingSleep = new Promise<void>((resolve) => { release = resolve; });
    const one = scriptedLlm([{ error: busy() }, { text: 'no' }]);
    let startedSleep = false;
    const wrappedAbort = withRetry(one, {
      sleep: () => { startedSleep = true; return pendingSleep; },
    });
    const controller = new AbortController();
    const running = wrappedAbort.chat([{ role: 'user', content: 'x' }], { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(startedSleep).toBe(true);
    controller.abort();
    release();
    await expect(running).rejects.toThrow(/cancel/i);
    expect(one.requests).toHaveLength(1);
  });

  test('compatLlm usa maxMs para el tope total', async () => {
    const server = await localServer(() => {});
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      await expect(
        llm.chat([{ role: 'user', content: 'x' }], { maxMs: 120 }),
      ).rejects.toBeInstanceOf(LlmError);
    } finally {
      await server.close();
    }
  });

  test('retryEffort baja a high solo cuando max se corta por tiempo total', async () => {
    const { retryEffort } = await import('../src/gm/llm.ts');
    const slow = new LlmError('El modelo tardó demasiado en terminar.', { retry: true, slow: true });
    const idle = new LlmError('El modelo tardó demasiado en responder.', { retry: true });
    const server = new LlmError('El servicio del modelo no está disponible por ahora.', {
      retry: true,
      status: 503,
    });
    const busy = new LlmError('El modelo está ocupado; inténtalo de nuevo en un momento.', {
      retry: true,
      busy: true,
      status: 429,
    });
    expect(slow.slow).toBe(true);
    expect(idle.slow).toBe(false);
    expect(server.slow).toBe(false);
    expect(busy.slow).toBe(false);
    expect(retryEffort('max', slow)).toBe('high');
    expect(retryEffort('high', slow)).toBe('high');
    expect(retryEffort('low', slow)).toBe('low');
    expect(retryEffort('max', idle)).toBe('max');
    expect(retryEffort('max', server)).toBe('max');
    expect(retryEffort('max', busy)).toBe('max');
    expect(retryEffort(undefined, slow)).toBeUndefined();
  });

  test('silencio de 60s da error reintentable y no slow', async () => {
    let requestSeen!: () => void;
    const seen = new Promise<void>((resolve) => { requestSeen = resolve; });
    const server = await localServer(() => { requestSeen(); });
    try {
      vi.useFakeTimers();
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      let caught: unknown;
      const running = llm
        .chat([{ role: 'user', content: 'x' }], { maxMs: 600_000 })
        .catch((error) => { caught = error; });
      await seen;
      await vi.advanceTimersByTimeAsync(60_000);
      await running;
      expect(caught).toBeInstanceOf(LlmError);
      const llmError = caught as LlmError;
      expect(llmError.message).toBe('El modelo tardó demasiado en responder.');
      expect(llmError.retry).toBe(true);
      expect(llmError.slow).toBe(false);
    } finally {
      vi.useRealTimers();
      await server.close();
    }
  });

  test('compatLlm marca slow solo en el corte por tiempo total', async () => {
    const server = await localServer(() => {});
    try {
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      let caught: unknown;
      try {
        await llm.chat([{ role: 'user', content: 'x' }], { maxMs: 120 });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(LlmError);
      const llmError = caught as LlmError;
      expect(llmError.slow).toBe(true);
      expect(llmError.retry).toBe(true);
      expect(llmError.message).toBe('El modelo tardó demasiado en terminar.');
    } finally {
      await server.close();
    }
  });

  test('cancela a media respuesta', async () => {
    const server = await localServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"Ho"}}]}\n\n');
    });
    try {
      const controller = new AbortController();
      const llm = compatLlm(fijo({ baseUrl: server.baseUrl, apiKey: 'k', model: 'm' }));
      const running = llm.chat([{ role: 'user', content: 'hola' }], {
        signal: controller.signal,
        onText: () => controller.abort(),
      });
      let caught: unknown;
      try {
        await running;
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(LlmError);
      const llmError = caught as LlmError;
      expect(llmError.retry).toBe(false);
      expect(llmError.message).toBe('Se canceló la llamada al modelo.');
    } finally {
      await server.close();
    }
  });

  test('withRetry con max pasa a high tras tiempo total y sigue en high tras un 5xx', async () => {
    const { withRetry } = await import('../src/gm/llm.ts');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const total = () =>
        new LlmError('El modelo tardó demasiado en terminar.', { retry: true, slow: true });
      const server = () =>
        new LlmError('El servicio del modelo no está disponible por ahora.', {
          retry: true,
          status: 503,
        });
      const llm = scriptedLlm([{ error: total() }, { error: server() }, { text: 'ok' }]);
      const wrapped = withRetry(llm, { sleep: async () => undefined });
      const opts = { effort: 'max', temperature: 0.2, purpose: 'plan' };
      const result = await wrapped.chat([{ role: 'user', content: 'x' }], opts);
      expect(result.text).toBe('ok');
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'high', 'high']);
      expect(llm.requests.map((request) => request.opts?.temperature)).toEqual([0.2, 0.2, 0.2]);
      expect(llm.requests.map((request) => request.opts?.purpose)).toEqual(['plan', 'plan', 'plan']);
      expect(opts).toEqual({ effort: 'max', temperature: 0.2, purpose: 'plan' });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toBe(
        'El modelo se pasó de tiempo en max (plan); sigue en high.',
      );
    } finally {
      warn.mockRestore();
    }
  });

  test('withRetry con max mantiene max tras silencio, 5xx o 429', async () => {
    const { withRetry } = await import('../src/gm/llm.ts');
    const failures = [
      new LlmError('El modelo tardó demasiado en responder.', { retry: true }),
      new LlmError('El servicio del modelo no está disponible por ahora.', {
        retry: true,
        status: 503,
      }),
      new LlmError('El modelo está ocupado; inténtalo de nuevo en un momento.', {
        retry: true,
        busy: true,
        status: 429,
      }),
    ];
    for (const failure of failures) {
      const llm = scriptedLlm([{ error: failure }, { text: 'ok' }]);
      const wrapped = withRetry(llm, { sleep: async () => undefined });
      await wrapped.chat([{ role: 'user', content: 'x' }], { effort: 'max', purpose: 'plan' });
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual(['max', 'max']);
    }
  });

  test('withRetry con high o low repite su esfuerzo tras tiempo total', async () => {
    const { withRetry } = await import('../src/gm/llm.ts');
    for (const effort of ['high', 'low']) {
      const llm = scriptedLlm([
        {
          error: new LlmError('El modelo tardó demasiado en terminar.', {
            retry: true,
            slow: true,
          }),
        },
        { text: 'ok' },
      ]);
      const wrapped = withRetry(llm, { sleep: async () => undefined });
      await wrapped.chat([{ role: 'user', content: 'x' }], { effort, purpose: 'plan' });
      expect(llm.requests.map((request) => request.opts?.effort)).toEqual([effort, effort]);
    }
  });
});
