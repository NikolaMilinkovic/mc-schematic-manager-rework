import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStore } from 'zustand/vanilla';
import ts from 'typescript';

// Exercise the real store; replace only HTTP and adjacent account/asset stores.
globalThis.__tagUserStore = createStore(() => ({ activeUser: null }));
let refreshes = 0;
globalThis.__tagSchematicsStore = {
  getState: () => ({ fetchSchematics: async () => { refreshes++; } }),
  setState: () => {},
};
globalThis.__tagCollectionsStore = { getState: () => ({ fetchCollections: async () => { refreshes++; } }) };
const source = await readFile(new URL('../src/store/tags_store.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`)
  .replace('import customFetch from "../lib/custom_fetch";', 'const customFetch = (...args) => globalThis.__tagsFetch(...args);')
  .replace('import { useUserStore } from "./user_store";', 'const useUserStore = globalThis.__tagUserStore;')
  .replace('import { useSchematicsStore } from "./schematic_store";', 'const useSchematicsStore = globalThis.__tagSchematicsStore;')
  .replace('import { useCollectionsStore } from "./collections_store";', 'const useCollectionsStore = globalThis.__tagCollectionsStore;');
const { useTagsStore: store } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const tag = { _id: 'a'.repeat(24), name: 'Tree', version: 0 };
const list = (tags = [tag]) => ({ status: 200, data: { tags, canManage: true } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
let accountNumber = 0;

beforeEach(() => {
  globalThis.__tagUserStore.setState({ activeUser: { _id: `owner-${++accountNumber}`, role: 'owner' } });
  refreshes = 0;
  globalThis.__tagsFetch = async () => list();
});

test('loads unused vocabulary and preserves cached choices after fetch failure', async () => {
  assert.equal(await store.getState().fetchTags(), true);
  assert.deepEqual(store.getState().tags, [tag]);
  globalThis.__tagsFetch = async () => ({ status: 503, data: { message: 'Temporarily unavailable' } });
  assert.equal(await store.getState().fetchTags(), false);
  assert.deepEqual(store.getState().tags, [tag]);
  assert.equal(store.getState().error, 'Temporarily unavailable');
});

test('late fetch cannot overwrite newer vocabulary or error state', async () => {
  const old = deferred(); globalThis.__tagsFetch = () => old.promise;
  const pending = store.getState().fetchTags();
  globalThis.__tagsFetch = async () => list([{ ...tag, name: 'Oak', version: 1 }]);
  await store.getState().fetchTags();
  old.resolve({ status: 503, data: { message: 'Old failure' } }); await pending;
  assert.equal(store.getState().tags[0].name, 'Oak');
  assert.equal(store.getState().error, null);
});

test('logout/account switch clears vocabulary and rejects previous-account responses, including A-B-A', async () => {
  const original = globalThis.__tagUserStore.getState().activeUser;
  const old = deferred(); globalThis.__tagsFetch = () => old.promise;
  const pending = store.getState().fetchTags();
  globalThis.__tagUserStore.setState({ activeUser: { _id: 'other', role: 'owner' } });
  globalThis.__tagUserStore.setState({ activeUser: original });
  old.resolve(list()); assert.equal(await pending, false);
  assert.deepEqual(store.getState().tags, []); assert.equal(store.getState().hasLoaded, false);
  globalThis.__tagUserStore.setState({ activeUser: null });
  assert.equal(await store.getState().fetchTags(), false);
});

test('CRUD sends names and stable versions; confirmed save remains successful if refresh fails', async () => {
  const calls = [];
  globalThis.__tagsFetch = async (url, method, body) => {
    calls.push({ url, method, body: body ? JSON.parse(body) : null });
    return method === 'GET' ? { status: 503, data: {} } : { status: method === 'DELETE' ? 204 : 200, data: {} };
  };
  const result = await store.getState().renameTag(tag, 'Oak');
  assert.equal(result.success, true); assert.equal(result.refreshFailed, true);
  assert.deepEqual(calls[0], { url: `/tags/${tag._id}`, method: 'PATCH', body: { name: 'Oak', version: 0 } });
  assert.equal(refreshes, 2);
  const removal = await store.getState().deleteTag({ ...tag, version: 1 });
  assert.equal(removal.success, true);
  assert.deepEqual(calls.find(call => call.method === 'DELETE').body, { version: 1 });
});

test('in-use and stale errors retain vocabulary and do not report a save', async () => {
  await store.getState().fetchTags();
  globalThis.__tagsFetch = async () => ({ status: 409, data: { code: 'TAG_IN_USE', message: 'Tag is used.' } });
  const result = await store.getState().deleteTag(tag);
  assert.equal(result.success, false); assert.equal(result.message, 'Tag is used.');
  assert.deepEqual(store.getState().tags, [tag]); assert.equal(refreshes, 0);
});

test('late mutation responses cannot refresh another account, including a switch back', async () => {
  const original = globalThis.__tagUserStore.getState().activeUser;
  const old = deferred(); globalThis.__tagsFetch = () => old.promise;
  const pending = store.getState().createTag('New');
  globalThis.__tagUserStore.setState({ activeUser: null });
  globalThis.__tagUserStore.setState({ activeUser: original });
  old.resolve({ status: 201, data: {} });
  assert.equal((await pending).success, false); assert.equal(refreshes, 0);
});
