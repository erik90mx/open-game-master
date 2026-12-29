// Download the licensed content listed in content/fuente.json, or copy it
// from a local content folder passed as the first argument.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'content');
const MANIFEST_FILE = path.join(CONTENT_DIR, 'fuente.json');
const CONCURRENCY = 8;
const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function safeTarget(relative) {
  if (typeof relative !== 'string' || relative.length === 0) {
    throw new Error(`Invalid content path: ${JSON.stringify(relative)}`);
  }
  if (relative.includes('\\') || relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) {
    throw new Error(`Path leaves content/: ${relative}`);
  }
  const segments = relative.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Path leaves content/: ${relative}`);
  }
  const normalized = path.posix.normalize(relative);
  if (normalized !== relative) throw new Error(`Path leaves content/: ${relative}`);
  const target = path.resolve(CONTENT_DIR, ...segments);
  const base = path.resolve(CONTENT_DIR) + path.sep;
  if (!target.startsWith(base)) throw new Error(`Path leaves content/: ${relative}`);
  return target;
}

async function fileHash(file) {
  try {
    const info = await stat(file);
    if (!info.isFile()) return null;
    const data = await readFile(file);
    return sha256(data);
  } catch {
    return null;
  }
}

async function writeVerified(target, data, expected) {
  if (sha256(data) !== expected) {
    throw new Error('SHA-256 mismatch');
  }
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  await writeFile(temporary, data);
  try {
    await rename(temporary, target);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

async function download(url, expected) {
  let lastError = new Error('download failed');
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (sha256(data) !== expected) throw new Error('SHA-256 mismatch');
      return data;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError;
}

function localSource(input, relative) {
  const direct = path.resolve(input, ...relative.split('/'));
  if (existsSync(direct)) return direct;
  const nested = path.resolve(input, 'content', ...relative.split('/'));
  if (existsSync(nested)) return nested;
  throw new Error(`Missing local file: ${relative}`);
}

async function main() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(MANIFEST_FILE, 'utf8'));
  } catch (error) {
    console.error(`Could not read content/fuente.json: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }
  const repository = manifest?.repositorio;
  const commit = manifest?.commit;
  const files = manifest?.archivos;
  if (typeof repository !== 'string' || typeof commit !== 'string' || !files || typeof files !== 'object' || Array.isArray(files)) {
    console.error('Invalid content/fuente.json');
    process.exitCode = 1;
    return;
  }
  const inputs = Object.entries(files).map(([relative, expected]) => ({ relative, expected }));
  for (const { relative, expected } of inputs) {
    try {
      safeTarget(relative);
      if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/i.test(expected)) {
        throw new Error(`Invalid SHA-256 for ${relative}`);
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return;
    }
  }

  const localInput = process.argv[2] ? path.resolve(process.argv[2]) : null;
  let downloaded = 0;
  let already = 0;
  const failures = [];
  let next = 0;

  async function worker() {
    while (next < inputs.length) {
      const item = inputs[next];
      next += 1;
      const target = safeTarget(item.relative);
      try {
        if ((await fileHash(target)) === item.expected) {
          already += 1;
          continue;
        }
        let data;
        if (localInput) {
          const source = localSource(localInput, item.relative);
          data = await readFile(source);
        } else {
          const encodedRepository = repository.split('/').map(encodeURIComponent).join('/');
          const encoded = item.relative.split('/').map(encodeURIComponent).join('/');
          const url = `https://raw.githubusercontent.com/${encodedRepository}/${encodeURIComponent(commit)}/content/${encoded}`;
          data = await download(url, item.expected);
        }
        await writeVerified(target, data, item.expected);
        downloaded += 1;
      } catch (error) {
        failures.push({ relative: item.relative, error: error instanceof Error ? error.message : String(error) });
        console.error(`Failed ${item.relative}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, inputs.length) }, () => worker()));
  if (failures.length > 0) {
    console.error(`Failed files: ${failures.map((entry) => entry.relative).join(', ')}`);
    process.exitCode = 1;
    return;
  }
  console.log(`${downloaded} downloaded, ${already} already present.`);
}

await main();
