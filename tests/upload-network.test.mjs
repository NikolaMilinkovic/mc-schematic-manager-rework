import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const url = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const gateURL = url(compile(await readFile(new URL('../src/lib/schematicOperationGate.ts', import.meta.url), 'utf8')));
globalThis.__networkUser = createStore(() => ({ sessionEpoch: 1 }));
globalThis.document = { cookie: 'token=network-test' };
globalThis.window = new EventTarget();
window.location = { pathname: '/library', replace() {} };
window.localStorage = { removeItem() {} };
const source = compile(await readFile(new URL('../src/lib/custom_fetch.ts', import.meta.url), 'utf8'))
 .replace('import.meta.env.VITE_BACKEND_URL', '"https://upload.test"')
 .replace('from "./schematicOperationGate"', `from ${JSON.stringify(gateURL)}`)
 .replace('import { useUserStore } from "../store/user_store";', 'const useUserStore = globalThis.__networkUser;');
const { default: request } = await import(url(source));
test('actual fetch paths serialize upload, foreground PATCH, then queued background generation', async () => {
 const calls = []; let release;
 globalThis.fetch = async (path, options) => {
  calls.push(options.method + ':' + path.split('/').at(-1));
  if (path.endsWith('/upload')) await new Promise(resolve => { release = resolve; });
  return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
 };
 const upload = request('/schematics/upload', 'POST', new FormData(), {}, undefined, { background: true });
 await Promise.resolve(); await Promise.resolve();
 const generation = request('/schematics/generate-metadata', 'POST', '{}', {}, undefined, { background: true });
 const edit = request('/schematics/asset', 'PATCH', new FormData());
 release(); await Promise.all([upload, generation, edit]);
 assert.deepEqual(calls, ['POST:upload', 'PATCH:asset', 'POST:generate-metadata']);
});
test('network timeout covers a stalled JSON body after response headers arrive', async () => {
 globalThis.fetch = async (_path, options) => new Response(new ReadableStream({
  start(controller) {
   options.signal.addEventListener('abort', () => controller.error(new DOMException('body aborted', 'AbortError')), { once: true });
  },
 }), { headers: { 'Content-Type': 'application/json' } });
 await assert.rejects(request('/schematics/upload', 'POST', new FormData(), {}, undefined, { timeoutMs: 15 }), /body aborted/);
});
test('foreground DELETE shares the same network permit as uploads and generation', async () => {
 const calls = []; let release;
 globalThis.fetch = async (path, options) => {
  calls.push(options.method);
  if (path.endsWith('/upload')) await new Promise(resolve => { release = resolve; });
  return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
 };
 const upload = request('/schematics/upload', 'POST', new FormData(), {}, undefined, { background: true });
 while (!release) await new Promise(resolve => setTimeout(resolve, 5));
 const generation = request('/schematics/generate-metadata', 'POST', '{}', {}, undefined, { background: true });
 const deletion = request('/schematics/asset', 'DELETE', JSON.stringify({ expectedVersion: 0 }));
 release(); await Promise.all([upload, deletion, generation]);
 assert.deepEqual(calls, ['POST', 'DELETE', 'POST']);
});
