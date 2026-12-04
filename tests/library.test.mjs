import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStore } from 'zustand/vanilla';
import ts from 'typescript';

const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const load = js => import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const helperJs = compile(await readFile(new URL('../src/pages/library/libraryTree.ts', import.meta.url), 'utf8'));
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperJs).toString('base64')}`;
const { parseLibraryTree, collectionAncestors, collectionChildren, moveDestinations, libraryStorageKey, rememberedCollection, collectionPath } = await import(helperUrl);
globalThis.__libraryUserStore = createStore(() => ({ activeUser: null }));
const mockSource = source => compile(source)
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`)
  .replace('import customFetch from "../lib/custom_fetch";', 'const customFetch = (...args) => globalThis.__libraryFetch(...args);')
  .replace('import { useUserStore } from "./user_store";', 'const useUserStore = globalThis.__libraryUserStore;')
  .replace('from "../pages/library/libraryTree"', `from ${JSON.stringify(helperUrl)}`);
const { useLibraryStore: store } = await load(mockSource(await readFile(new URL('../src/store/library_store.ts', import.meta.url), 'utf8')));
const { useSchematicsStore: schematicsStore } = await load(mockSource(await readFile(new URL('../src/store/schematic_store.ts', import.meta.url), 'utf8')));
const node = (id, name, parent_id = null, hierarchy_version = 0) => ({ _id: id.repeat(24), name, parent_id: parent_id?.repeat(24) ?? null, hierarchy_version });
const root = node('a', 'Root'), child = node('b', 'Child', 'a'), other = node('c', 'Other');
const tree = (collections = [root, child, other]) => ({ status: 200, data: { studio_id: 'd'.repeat(24), collections } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
let serial = 0;
beforeEach(() => {
  globalThis.__libraryUserStore.setState({ activeUser: { _id: `owner-${++serial}`, role: 'owner' } });
  globalThis.__libraryFetch = async () => tree();
});

test('tree validates input, ancestry, cycles, missing parents and depth', () => {
  assert.equal(parseLibraryTree(tree().data).collections.length, 3);
  for (const data of [{}, { studio_id: 'invalid', collections: [] }, tree([root, root]).data, tree([{ ...root, parent_id: 2 }]).data, tree([{ ...root, hierarchy_version: -1 }]).data, tree([{ ...root, parent_id: child._id }, child]).data, tree([child]).data]) {
    assert.throws(() => parseLibraryTree(data));
  }
  const deep = Array.from({ length: 65 }, (_, i) => ({ _id: String(i).padStart(24, '0'), name: 'Folder', parent_id: i ? String(i - 1).padStart(24, '0') : null, hierarchy_version: 0 }));
  assert.throws(() => parseLibraryTree(tree(deep).data), /64 levels/);
  assert.deepEqual(collectionAncestors([other, child, root], child._id), [root, child]);
  assert.deepEqual(collectionChildren([root, child, other], null), [other, root]);
  assert.deepEqual(moveDestinations([root, child, other], root._id), [other]);
});

test('remembered folders are validated and scoped by actor/studio; root stays explicit', () => {
  assert.deepEqual(rememberedCollection(JSON.stringify(child._id), [root, child]), { id: child._id, unavailable: false });
  assert.deepEqual(rememberedCollection(JSON.stringify(other._id), [root, child]), { id: null, unavailable: true });
  assert.deepEqual(rememberedCollection('bad JSON', []), { id: null, unavailable: true });
  assert.deepEqual(rememberedCollection('null', []), { id: null, unavailable: false });
  assert.notEqual(libraryStorageKey('owner:a', 'studio'), libraryStorageKey('member:a', 'studio'));
  assert.notEqual(libraryStorageKey('owner:a', 'studio'), libraryStorageKey('owner:a', 'another'));
  assert.equal(collectionPath(null), '/library');
  assert.equal(collectionPath(child._id), `/library/collections/${child._id}`);
});

test('failed or malformed tree reads preserve validated cache and allow retry', async () => {
  assert.equal(await store.getState().fetchTree(), true);
  globalThis.__libraryFetch = async () => ({ status: 503, data: { message: 'Unavailable' } });
  assert.equal(await store.getState().fetchTree(), false);
  assert.deepEqual(store.getState().nodes, [root, child, other]);
  assert.equal(store.getState().error, 'Unavailable');
  globalThis.__libraryFetch = async () => ({ status: 200, data: {} });
  assert.equal(await store.getState().fetchTree(), false);
  assert.deepEqual(store.getState().nodes, [root, child, other]);
  globalThis.__libraryFetch = async () => tree([root]);
  assert.equal(await store.getState().fetchTree(), true);
  assert.equal(store.getState().error, null);
});

test('older tree responses cannot overwrite newer reads or cross logout/login ABA', async () => {
  const old = deferred(); globalThis.__libraryFetch = () => old.promise;
  const pending = store.getState().fetchTree();
  globalThis.__libraryFetch = async () => tree([other]);
  await store.getState().fetchTree(); old.resolve(tree()); await pending;
  assert.deepEqual(store.getState().nodes, [other]);
  const account = globalThis.__libraryUserStore.getState().activeUser;
  const stale = deferred(); globalThis.__libraryFetch = () => stale.promise;
  const previousAccount = store.getState().fetchTree();
  globalThis.__libraryUserStore.setState({ activeUser: null });
  globalThis.__libraryUserStore.setState({ activeUser: account });
  stale.resolve(tree()); assert.equal(await previousAccount, false);
  assert.deepEqual(store.getState().nodes, []);
  assert.equal(store.getState().hasLoaded, false);
  assert.equal(store.getState().studioId, null);
});

test('moves send parent/version, preserve confirmed saves through refresh failure, and refresh conflicts', async () => {
  const calls = [];
  globalThis.__libraryFetch = async (url, method, body) => {
    calls.push({ url, method, body: body && JSON.parse(body) });
    return method === 'PATCH' ? { status: 200, data: {} } : { status: 503, data: {} };
  };
  const result = await store.getState().moveCollection(child, null);
  assert.equal(result.success, true); assert.equal(result.refreshFailed, true);
  assert.deepEqual(calls[0], { url: `/collections/${child._id}/parent`, method: 'PATCH', body: { parent_id: null, version: 0 } });
  globalThis.__libraryFetch = async (url, method) => method === 'PATCH' ? { status: 409, data: { message: 'Moved elsewhere' } } : tree([root, { ...child, parent_id: null, hierarchy_version: 1 }]);
  const conflict = await store.getState().moveCollection(child, other._id);
  assert.equal(conflict.success, false); assert.equal(conflict.message, 'Moved elsewhere');
  assert.equal(store.getState().nodes[1].hierarchy_version, 1);
  assert.equal(store.getState().isMoving, false);
});

test('late moves cannot refresh or lock another account', async () => {
  const pendingResponse = deferred(); let reads = 0;
  globalThis.__libraryFetch = (url, method) => { if (method === 'GET') reads++; return pendingResponse.promise; };
  const pending = store.getState().moveCollection(child, null);
  globalThis.__libraryUserStore.setState({ activeUser: null });
  globalThis.__libraryUserStore.setState({ activeUser: { _id: 'next', role: 'owner' } });
  pendingResponse.resolve({ status: 200, data: {} });
  assert.equal((await pending).success, false);
  assert.equal(reads, 0); assert.equal(store.getState().isMoving, false);
});

test('schematic reads reject out-of-order responses and clear cache across accounts', async () => {
  const old = deferred(); globalThis.__libraryFetch = () => old.promise;
  const pending = schematicsStore.getState().fetchSchematics();
  globalThis.__libraryFetch = async () => ({ status: 200, data: { schematics: [{ _id: 'new' }], totalCount: 1 } });
  await schematicsStore.getState().fetchSchematics();
  old.resolve({ status: 200, data: { schematics: [{ _id: 'old' }], totalCount: 1 } }); await pending;
  assert.equal(schematicsStore.getState().schematics[0]._id, 'new');
  const stale = deferred(); globalThis.__libraryFetch = () => stale.promise;
  const previous = schematicsStore.getState().fetchSchematics();
  globalThis.__libraryUserStore.setState({ activeUser: null });
  stale.resolve({ status: 200, data: { schematics: [{ _id: 'old' }], totalCount: 1 } }); await previous;
  assert.deepEqual(schematicsStore.getState().schematics, []);
});

test('schematic deletion refresh clamps an emptied page with one corrective read', async () => {
  const reads = [];
  globalThis.__libraryFetch = async url => {
    reads.push(url);
    return { status: 200, data: { schematics: url.includes('page=2&') ? [{ _id: 'last-page' }] : [], totalCount: 101 } };
  };
  assert.equal(await schematicsStore.getState().fetchSchematics(3), true);
  assert.equal(reads.length, 2); assert.match(reads[0], /page=3&/); assert.match(reads[1], /page=2&/);
  assert.equal(schematicsStore.getState().currentPage, 2);
  assert.equal(schematicsStore.getState().schematics[0]._id, 'last-page');
});
test('failed corrective schematic read reports refresh failure instead of success', async () => {
  let calls = 0;
  globalThis.__libraryFetch = async () => ++calls === 1
    ? { status: 200, data: { schematics: [], totalCount: 0 } }
    : { status: 503, data: { message: 'Unavailable' } };
  assert.equal(await schematicsStore.getState().fetchSchematics(3), false);
  assert.ok(schematicsStore.getState().error);
});
test('account change during corrective page read cannot repopulate previous account', async () => {
  const lastPage = deferred(); let calls = 0;
  globalThis.__libraryFetch = async () => ++calls === 1
    ? { status: 200, data: { schematics: [], totalCount: 0 } } : lastPage.promise;
  const pending = schematicsStore.getState().fetchSchematics(3);
  await Promise.resolve();
  globalThis.__libraryUserStore.setState({ activeUser: null });
  lastPage.resolve({ status: 200, data: { schematics: [{ _id: 'old' }], totalCount: 1 } });
  assert.equal(await pending, false);
  assert.deepEqual(schematicsStore.getState().schematics, []);
});
