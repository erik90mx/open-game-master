import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ajusta, envuelve } from "./esfuerzo.mjs";

test("ajusta: agrega nivel, respeta none, filtra modelo y no muta", () => {
  const recibido = { model: "gpt-5", messages: [{ role: "user", content: "hola" }] };
  const copia = structuredClone(recibido);
  const nuevo = ajusta(recibido, { nivel: "high", familia: "gpt-5" });

  assert.deepEqual(nuevo, { ...copia, reasoning_effort: "high" });
  assert.notStrictEqual(nuevo, recibido);
  assert.deepEqual(recibido, copia);

  assert.equal(
    ajusta({ ...recibido, reasoning_effort: "none" }, { nivel: "high", familia: "gpt-5" }),
    null,
  );
  assert.equal(ajusta({ model: "otro", messages: [] }, { nivel: "high", familia: "gpt-5" }), null);
  assert.equal(ajusta({ model: "gpt-50", messages: [] }, { nivel: "high", familia: "gpt-5" }), null);
  assert.equal(ajusta({ model: 123 }, { nivel: "high", familia: "gpt-5" }), null);

  assert.deepEqual(ajusta({ model: "gpt-5:1214" }, { nivel: "low", familia: "gpt-5" }), {
    model: "gpt-5:1214",
    reasoning_effort: "low",
  });
});

test("ajusta: amplía topes de salida dentro del rango", () => {
  const base = { model: "gpt-5:1214" };
  const con = (campo, valor) =>
    ajusta({ ...base, [campo]: valor }, { nivel: "max", familia: "gpt-5" })[campo];

  for (const campo of ["max_tokens", "max_completion_tokens"]) {
    assert.equal(con(campo, 450), 33218);
    assert.equal(con(campo, 16), 16);
    assert.equal(con(campo, 1), 1);
    assert.equal(con(campo, 16384), 49152);
    assert.equal(con(campo, 60000), 65536);
    assert.equal(con(campo, 65536), 65536);
  }

  const sinTope = ajusta(base, { nivel: "max", familia: "gpt-5" });
  assert.equal("max_tokens" in sinTope, false);
  assert.equal("max_completion_tokens" in sinTope, false);
});

function espia() {
  const llamadas = [];
  const fetchOriginal = (input, init) => {
    llamadas.push({ input, init });
    return Promise.resolve("ok");
  };
  return { llamadas, fetchOriginal };
}

test("envuelve: deja pasar lo que no aplica con los mismos objetos", async () => {
  const base = "http://127.0.0.1:4321/v1";
  const url = `${base}/chat/completions`;
  const cuerpoOk = JSON.stringify({ model: "gpt-5", messages: [] });
  const { llamadas, fetchOriginal } = espia();
  const f = envuelve(fetchOriginal, { base, nivel: "high", familia: "gpt-5", avisa: () => {} });

  const otro = `${base}/otra`;
  const initOtro = { method: "POST", body: cuerpoOk };
  await f(otro, initOtro);
  assert.strictEqual(llamadas[0].input, otro);
  assert.strictEqual(llamadas[0].init, initOtro);

  const initGet = { method: "GET", body: cuerpoOk };
  await f(url, initGet);
  assert.strictEqual(llamadas[1].input, url);
  assert.strictEqual(llamadas[1].init, initGet);

  const peticion = new Request(url, { method: "POST", body: cuerpoOk });
  const initReq = { redirect: "manual" };
  await f(peticion, initReq);
  assert.strictEqual(llamadas[2].input, peticion);
  assert.strictEqual(llamadas[2].init, initReq);

  const initBinario = { method: "POST", body: new Uint8Array([1, 2, 3]) };
  await f(url, initBinario);
  assert.strictEqual(llamadas[3].input, url);
  assert.strictEqual(llamadas[3].init, initBinario);

  const initRoto = { method: "POST", body: "{roto" };
  await f(url, initRoto);
  assert.strictEqual(llamadas[4].input, url);
  assert.strictEqual(llamadas[4].init, initRoto);

  const initNone = {
    method: "POST",
    body: JSON.stringify({ model: "gpt-5", reasoning_effort: "none" }),
  };
  await f(url, initNone);
  assert.strictEqual(llamadas[5].input, url);
  assert.strictEqual(llamadas[5].init, initNone);
});

test("envuelve: ajusta la buena petición y conserva opciones", async () => {
  const base = "http://127.0.0.1:4321/v1/";
  const url = "http://127.0.0.1:4321/v1/chat/completions";
  const { llamadas, fetchOriginal } = espia();
  const avisos = [];
  const f = envuelve(fetchOriginal, {
    base,
    nivel: "max",
    familia: "gpt-5",
    avisa: (texto) => avisos.push(texto),
  });

  const cuerpo = JSON.stringify({ model: "gpt-5:1214", max_tokens: 450, messages: [] });
  const headers = { authorization: "Bearer x", "content-type": "application/json" };
  const signal = new AbortController().signal;
  const init = { method: "post", body: cuerpo, headers, signal, redirect: "manual" };

  await f(url, init);

  assert.equal(llamadas.length, 1);
  assert.strictEqual(llamadas[0].input, url);
  const recibido = llamadas[0].init;
  assert.notStrictEqual(recibido, init);
  assert.strictEqual(recibido.headers, headers);
  assert.strictEqual(recibido.signal, signal);
  assert.equal(recibido.redirect, "manual");
  assert.equal(recibido.method, "post");
  assert.deepEqual(JSON.parse(recibido.body), {
    model: "gpt-5:1214",
    max_tokens: 33218,
    messages: [],
    reasoning_effort: "max",
  });
  assert.equal(init.body, cuerpo);
  assert.deepEqual(avisos, ["[esfuerzo] primera petición a gpt-5:1214 en max"]);
});

test("envuelve: avisa una sola vez y acepta URL", async () => {
  const base = "http://127.0.0.1:4321/v1/";
  const url = "http://127.0.0.1:4321/v1/chat/completions";
  const { llamadas, fetchOriginal } = espia();
  const avisos = [];
  const f = envuelve(fetchOriginal, {
    base,
    nivel: "low",
    familia: "gpt-5",
    avisa: (texto) => avisos.push(texto),
  });

  await f(url, { method: "POST", body: JSON.stringify({ model: "gpt-5" }) });
  const urlObj = new URL(url);
  await f(urlObj, { method: "POST", body: JSON.stringify({ model: "gpt-5:2" }) });

  assert.equal(llamadas.length, 2);
  assert.strictEqual(llamadas[1].input, urlObj);
  assert.equal(JSON.parse(llamadas[0].init.body).reasoning_effort, "low");
  assert.equal(JSON.parse(llamadas[1].init.body).reasoning_effort, "low");
  assert.deepEqual(avisos, ["[esfuerzo] primera petición a gpt-5 en low"]);
});

test("de punta a punta: --import añade el nivel y sin variable no cambia nada", async () => {
  const recibidos = [];
  const servidor = http.createServer((req, res) => {
    let datos = "";
    req.setEncoding("utf8");
    req.on("data", (parte) => {
      datos += parte;
    });
    req.on("end", () => {
      recibidos.push({ metodo: req.method, url: req.url, cuerpo: datos });
      res.writeHead(200, { "content-type": "application/json", connection: "close" });
      res.end("{}");
    });
  });

  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const { port } = servidor.address();
  const base = `http://127.0.0.1:${port}/v1`;
  const modelo = "gpt-5:1214";
  const cuerpoOriginal = JSON.stringify({
    model: modelo,
    messages: [{ role: "user", content: "hola" }],
    max_tokens: 450,
  });
  const modulo = new URL("./esfuerzo.mjs", import.meta.url).href;
  const codigo = `
    const url = process.env.OPENAI_COMPAT_BASE_URL + "/chat/completions";
    const res = await fetch(url, {
      method: "POST",
      body: process.env.OGM_TEST_BODY,
      headers: { "content-type": "application/json" },
      signal: new AbortController().signal,
      redirect: "manual",
    });
    await res.text();
    if (!res.ok) throw new Error("HTTP " + res.status);
  `;
  const ejecutar = async (env) => {
    await promisify(execFile)(
      process.execPath,
      ["--import", modulo, "--input-type=module", "-e", codigo],
      { env, timeout: 15000 },
    );
  };

  const envBase = {
    ...process.env,
    OPENAI_COMPAT_BASE_URL: base,
    OPENAI_COMPAT_MODEL: modelo,
    OGM_TEST_BODY: cuerpoOriginal,
  };

  try {
    await ejecutar({ ...envBase, OGM_ESFUERZO: "max" });
    assert.equal(recibidos.length, 1);
    assert.equal(recibidos[0].metodo, "POST");
    assert.equal(recibidos[0].url, "/v1/chat/completions");
    assert.deepEqual(JSON.parse(recibidos[0].cuerpo), {
      ...JSON.parse(cuerpoOriginal),
      reasoning_effort: "max",
      max_tokens: 33218,
    });

    const sinNivel = { ...envBase };
    delete sinNivel.OGM_ESFUERZO;
    await ejecutar(sinNivel);
    assert.equal(recibidos.length, 2);
    assert.equal(recibidos[1].cuerpo, cuerpoOriginal);
  } finally {
    servidor.closeAllConnections?.();
    await new Promise((resolve) => servidor.close(resolve));
  }
});
