import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';

const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const url = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
globalThis.__retrievalUser = createStore(() => ({ activeUser: null, sessionEpoch: 0 }));
globalThis.__retrievalTree = createStore(() => ({ studioId: 'studio', accountEpoch: 0 }));
globalThis.__retrievalCredential = 'initial';
globalThis.__retrievalMessages = [];
const popup = 'const popupMessage = (message, type) => globalThis.__retrievalMessages.push({ message, type });';
const personalURL = url(compile(await readFile(new URL('../src/store/schematic_personal_store.ts', import.meta.url), 'utf8'))
  .replace(/import \{[^}]*\} from "\.\.\/lib\/auth";/, 'const getApiUrl = path => "https://retrieval.test" + path; const getAuthCredential = () => globalThis.__retrievalCredential;')
  .replace('import { useUserStore } from "./user_store";', 'const useUserStore = globalThis.__retrievalUser;')
  .replace('import { useLibraryStore } from "./library_store";', 'const useLibraryStore = globalThis.__retrievalTree;')
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`));
const personal = await import(personalURL);
const store = personal.useSchematicPersonalStore;
const recordingURL = url(compile(await readFile(new URL('../src/lib/schematicRetrievals.ts', import.meta.url), 'utf8'))
  .replace('import { popupMessage } from "./popupMessage";', popup)
  .replace('from "../store/schematic_personal_store"', `from ${JSON.stringify(personalURL)}`));
const { recordSchematicRetrieval, RETRIEVAL_RECEIPT_LIFETIME_MS } = await import(recordingURL);
const { copySchematicStringAction } = await import(url(compile(await readFile(new URL('../src/pages/browse_schematics/components/methods/schematic-card-methods.ts', import.meta.url), 'utf8'))
  .replace(/import \{ beginUploadAwareCopy \} from \"[^\"]+\";/, 'const beginUploadAwareCopy = () => () => {};')
  .replace('import customFetch from "../../../../lib/custom_fetch";', 'const customFetch = () => { throw new Error("Copy must use captured credentials without auth side effects"); };')
  .replace('import { popupMessage } from "../../../../lib/popupMessage";', popup)
  .replace('from "../../../../lib/schematicRetrievals"', `from ${JSON.stringify(recordingURL)}`)
  .replace('from "../../../../store/schematic_personal_store"', `from ${JSON.stringify(personalURL)}`)));

const id = 'a'.repeat(24), receipt = 'a'.repeat(43), nextReceipt = 'b'.repeat(43);
const metadata = (revision = 1, count = 1) => ({ schematic_id: id, is_favorite: false, favorited_at: null,
  retrieval_count: count, last_retrieved_at: '2026-12-08T00:00:00Z', personal_revision: revision });
const json = (data = metadata(), status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const command = (token = receipt, body = '//schematic load test', status = 200) => new Response(body, {
  status, headers: { 'Content-Type': 'text/plain', ...(token ? { 'X-Schematic-Retrieval-Receipt': token } : {}) },
});
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const drain = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const warnings = () => globalThis.__retrievalMessages.filter(item => item.type === 'warning').map(item => item.message);
let serial = 0, calls, copies;
beforeEach(() => {
  globalThis.__retrievalCredential = `credential-${++serial}`;
  globalThis.__retrievalUser.setState({ activeUser: { _id: `owner-${serial}`, role: 'owner' }, sessionEpoch: serial });
  globalThis.__retrievalTree.setState({ studioId: 'studio', accountEpoch: serial });
  personal.syncPersonalScope(); store.setState({ capability: 'supported' });
  globalThis.__retrievalMessages = []; calls = []; copies = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async value => { copies.push(value); } } } });
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    return path.endsWith('/fawe-string') ? command() : json();
  };
});

test('each deliberate copy fetches uncached command/receipt and records with the captured credential', async () => {
  let issued = 0;
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    return path.endsWith('/fawe-string') ? command(issued++ ? nextReceipt : receipt) : json(metadata(issued, issued));
  };
  for (let i = 0; i < 2; i++) { assert.equal(await copySchematicStringAction(id), true); await drain(); }
  assert.equal(copies.length, 2);
  assert.deepEqual(calls.filter(call => call.options.method === 'POST').map(call => JSON.parse(call.options.body)), [{ receipt }, { receipt: nextReceipt }]);
  assert.ok(calls.every(call => call.options.cache === 'no-store' && call.options.headers.authorization === globalThis.__retrievalCredential));
  assert.equal(store.getState().metadata[id].retrieval_count, 2);
  assert.deepEqual(warnings(), []);
});

test('recording never holds copy completion or uses its visual abort signal', async () => {
  const gate = deferred(), controller = new AbortController(); let recordingSignal;
  globalThis.fetch = async (path, options) => {
    if (path.endsWith('/fawe-string')) return command();
    recordingSignal = options.signal; return gate.promise;
  };
  assert.equal(await copySchematicStringAction(id, { signal: controller.signal }), true);
  controller.abort();
  assert.equal(recordingSignal.aborted, false);
  assert.equal(store.getState().metadata[id], undefined);
  gate.resolve(json()); await drain();
  assert.equal(store.getState().metadata[id].retrieval_count, 1);
});

for (const cancel of ['route/selection', 'abort/unmount']) test(`clipboard completion still records after ${cancel} changes during writeText`, async () => {
  const gate = deferred(), controller = new AbortController(); let current = true;
  navigator.clipboard.writeText = async value => { copies.push(value); await gate.promise; };
  const copying = copySchematicStringAction(id, { signal: controller.signal, isCurrent: () => current });
  await drain(); assert.equal(copies.length, 1);
  if (cancel === 'route/selection') current = false; else controller.abort();
  gate.resolve(); assert.equal(await copying, true); await drain();
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
  assert.equal(globalThis.__retrievalMessages.some(item => item.type === 'success'), false);
});

for (const failure of ['pre-abort', 'stale before clipboard', 'GET', 'empty command', 'clipboard']) test(`${failure} failure/cancellation never acknowledges`, async () => {
  const controller = new AbortController(); let current = true;
  if (failure === 'pre-abort') controller.abort();
  if (failure === 'clipboard') navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (failure === 'stale before clipboard') current = false;
    return command(receipt, failure === 'empty command' ? '  ' : '//schematic load test', failure === 'GET' ? 500 : 200);
  };
  assert.equal(await copySchematicStringAction(id, { signal: controller.signal, isCurrent: () => current }), false);
  assert.equal(calls.some(call => call.options.method === 'POST'), false);
  assert.equal(copies.length, 0);
});

test('same-user login during clipboard completion suppresses recording and all old feedback', async () => {
  const gate = deferred(); navigator.clipboard.writeText = async () => gate.promise;
  const copying = copySchematicStringAction(id); await drain();
  globalThis.__retrievalUser.setState({ sessionEpoch: ++serial });
  gate.resolve(); assert.equal(await copying, true); await drain();
  assert.equal(calls.some(call => call.options.method === 'POST'), false);
  assert.deepEqual(globalThis.__retrievalMessages, []);
});

for (const status of [400, 401, 403, 404, 410]) test(`recording ${status} never retries or changes auth`, async () => {
  const credential = globalThis.__retrievalCredential;
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return json({}, status); };
  await recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, Date.now() + 600000);
  assert.equal(calls.length, 1); assert.equal(globalThis.__retrievalCredential, credential);
  assert.deepEqual(warnings(), ['Copied. Usage could not be recorded.']);
  assert.equal(store.getState().metadata[id], undefined);
});

for (const failure of ['network', 429, 503]) test(`${failure} retries once after 500ms with exactly the same receipt`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (calls.length === 1) { if (failure === 'network') throw new Error('lost response'); return json({}, failure); }
    return json();
  };
  const recording = recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, 601000);
  await drain(); t.mock.timers.tick(499); await drain(); assert.equal(calls.length, 1);
  t.mock.timers.tick(1); await recording;
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => JSON.parse(call.options.body)), [{ receipt }, { receipt }]);
  assert.equal(store.getState().metadata[id].retrieval_count, 1); assert.deepEqual(warnings(), []);
});

test('5-second attempt timeouts stop after two attempts and keep successful copies free of success popups', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options }); if (path.endsWith('/fawe-string')) return command();
    return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true }));
  };
  assert.equal(await copySchematicStringAction(id), true);
  assert.equal(globalThis.__retrievalMessages.some(item => item.type === 'success'), false);
  t.mock.timers.tick(4999); await drain(); assert.deepEqual(warnings(), []);
  t.mock.timers.tick(1); await drain(); t.mock.timers.tick(500); await drain();
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 2);
  t.mock.timers.tick(5000); await drain(); t.mock.timers.tick(60000); await drain();
  assert.equal(calls.length, 3);
  assert.deepEqual(warnings(), ['Copied. Usage recording could not be confirmed.']);
  assert.equal(copies.length, 1);
});

test('429 exhaustion is definite; an ambiguous first attempt remains uncertain after later rejection', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  for (const ambiguous of [false, true]) {
    globalThis.__retrievalUser.setState({ sessionEpoch: ++serial }); store.setState({ capability: 'supported' });
    globalThis.__retrievalMessages = []; calls = [];
    globalThis.fetch = async (path, options) => { calls.push({ path, options });
      if (ambiguous && calls.length === 1) throw new Error('lost commit response');
      return json({}, ambiguous ? 401 : 429);
    };
    const recording = recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, Date.now() + 600000);
    await drain(); t.mock.timers.tick(500); await recording;
    assert.equal(calls.length, 2);
    assert.deepEqual(warnings(), [ambiguous ? 'Copied. Usage recording could not be confirmed.' : 'Copied. Usage could not be recorded.']);
  }
});

test('missing/malformed receipts warn once per supported session; unsupported servers keep normal copies', async () => {
  for (const token of [null, 'invalid']) {
    globalThis.fetch = async () => command(token);
    assert.equal(await copySchematicStringAction(id), true);
  }
  assert.deepEqual(warnings(), ['Copied. Usage could not be recorded.']);
  globalThis.__retrievalUser.setState({ sessionEpoch: ++serial }); store.setState({ capability: 'unavailable' });
  globalThis.__retrievalMessages = []; globalThis.fetch = async () => command(null);
  assert.equal(await copySchematicStringAction(id), true);
  assert.deepEqual(warnings(), []); assert.equal(copies.length, 3);
});

test('expiry before clipboard completion or retry prevents dispatch without another GET/copy', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const gate = deferred(); navigator.clipboard.writeText = async value => { copies.push(value); await gate.promise; };
  const copying = copySchematicStringAction(id); await drain(); t.mock.timers.tick(RETRIEVAL_RECEIPT_LIFETIME_MS);
  gate.resolve(); assert.equal(await copying, true); await drain();
  assert.equal(calls.length, 1); assert.equal(copies.length, 1);
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return json({}, 503); };
  await recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, Date.now() + 499);
  assert.equal(calls.length, 2);
});

for (const change of ['actor', 'studio', 'login', 'credential']) test(`${change} change blocks delayed response installation, feedback and retries`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const gate = deferred(); let signal;
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); signal = options.signal; return gate.promise; };
  const recording = recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, 601000);
  if (change === 'actor') globalThis.__retrievalUser.setState({ activeUser: { _id: 'next', role: 'studio_user', parent_user_id: 'other' } });
  if (change === 'studio') globalThis.__retrievalTree.setState({ studioId: 'next' });
  if (change === 'login') globalThis.__retrievalUser.setState({ sessionEpoch: ++serial });
  if (change === 'credential') globalThis.__retrievalCredential = 'next';
  if (change !== 'credential') assert.equal(signal.aborted, true);
  gate.resolve(json()); await recording; t.mock.timers.tick(1000); await drain();
  assert.equal(calls.length, 1); assert.deepEqual(store.getState().metadata, {});
  assert.deepEqual(globalThis.__retrievalMessages, []);
});

test('credential/login changes during retry delay never recapture the new cookie', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  for (const change of ['credential', 'login']) {
    personal.syncPersonalScope(); store.setState({ capability: 'supported' }); calls = [];
    globalThis.fetch = async (path, options) => { calls.push({ path, options }); return json({}, 503); };
    const recording = recordSchematicRetrieval(personal.syncPersonalScope(), id, receipt, Date.now() + 600000);
    await drain();
    if (change === 'credential') globalThis.__retrievalCredential = 'next-cookie';
    else globalThis.__retrievalUser.setState({ sessionEpoch: ++serial });
    t.mock.timers.tick(500); await recording;
    assert.equal(calls.length, 1); assert.deepEqual(warnings(), []);
  }
});

test('malformed successful acknowledgment stays uncertain without replay or stale revision merge', async () => {
  const session = personal.syncPersonalScope();
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return json({ invalid: true }); };
  await recordSchematicRetrieval(session, id, receipt, Date.now() + 600000);
  assert.equal(calls.length, 1); assert.deepEqual(warnings(), ['Copied. Usage recording could not be confirmed.']);
  store.getState().merge([{ ...metadata(9, 8), is_favorite: true }]);
  globalThis.fetch = async () => json(metadata(2, 1));
  await recordSchematicRetrieval(session, id, nextReceipt, Date.now() + 600000);
  assert.equal(store.getState().metadata[id].personal_revision, 9);
  assert.equal(store.getState().metadata[id].retrieval_count, 8);
  assert.equal(store.getState().metadata[id].is_favorite, true);
});
