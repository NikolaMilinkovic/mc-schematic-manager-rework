import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { stubPersonalImports } from './personal-store-stub.mjs';
import { createStore } from 'zustand/vanilla';

globalThis.__collectionUserStore = createStore(() => ({ activeUser: null }));

// Run the actual store with only its HTTP boundary mocked; no browser or new dependency.
const source = await readFile(new URL('../src/store/collections_store.ts', import.meta.url), 'utf8');
const js = stubPersonalImports(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText)
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`)
  .replace('import customFetch from "../lib/custom_fetch";', 'const customFetch = (...args) => globalThis.__collectionFetch(...args);')
  .replace('import { useUserStore } from "./user_store";', 'const useUserStore = globalThis.__collectionUserStore;');
const { useCollectionsStore: store } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const summary = (id = 'a', count = 250) => ({ _id: id, name: id, tags: [], tag_ids: [], image: { publicId: 'x', url: 'x' }, schematicCount: count, blur_hash: undefined });
const detail = (id = 'a', count = 250, total = count, page = 1) => ({ status: 200, data: { collection: { ...summary(id, count), schematics: [{ _id: 's' }] }, totalCount: total, page, pageSize: 100 } });
const list = (items = [summary()]) => ({ status: 200, data: { collections: items, totalCount: items.length, page: 1, pageSize: 100 } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
beforeEach(() => {
  store.getState().clearActiveCollection();
  store.setState({ collections: [summary()], collectionsSearchTerm: '', collectionsPage: 1, collectionsPageSize: 100, error: null, isLoading: false });
  globalThis.__collectionFetch = async url => url.startsWith('/get-collections?') ? list() : detail();
});
test('list normalization strips page arrays and private fields; invalid counts retain known cache', async () => {
  globalThis.__collectionFetch = async () => list([{ ...summary(), schematics: ['secret'], secret: true }]);
  await store.getState().fetchCollections();
  assert.deepEqual(store.getState().collections, [summary()]);
  for (const count of [undefined, null, -1, 1.5, '250']) {
    globalThis.__collectionFetch = async () => list([{ ...summary(), schematicCount: count }]);
    await store.getState().fetchCollections();
    assert.deepEqual(store.getState().collections, [summary()]);
    assert.match(store.getState().error, /count missing or invalid/);
  }
});
test('detail pages/search keep overall count and never insert absent entries into list', async () => {
  globalThis.__collectionFetch = async () => detail('b', 250, 3);
  await store.getState().fetchCollection('b', { search: 'match' });
  assert.deepEqual(store.getState().collections, [summary()]);
  assert.equal(store.getState().activeCollection.schematicCount, 250);
  assert.equal(store.getState().activeCollectionTotalCount, 3);
  globalThis.__collectionFetch = async () => detail('a', 249, 0);
  await store.getState().fetchCollection('a', { search: 'missing' });
  assert.deepEqual(store.getState().collections, [summary('a', 249)]);
  assert.equal(store.getState().activeCollectionTotalCount, 0);
});
test('empty final page clamps before publishing and overall count remains independent', async () => {
  let calls = 0;
  globalThis.__collectionFetch = async url => {
    calls++;
    assert.ok(url.includes(`page=${calls === 1 ? 3 : 2}`));
    return detail('a', 199, 199, calls === 1 ? 3 : 2);
  };
  await store.getState().fetchCollection('a', { page: 3 });
  assert.equal(calls, 2); assert.equal(store.getState().activeCollectionPage, 2);
  assert.deepEqual(store.getState().collections, [summary('a', 199)]);
});
test('pre-write list and detail replies cannot restore stale counts after refresh', async () => {
  const oldList = deferred(), oldDetail = deferred();
  globalThis.__collectionFetch = url => url.startsWith('/get-collections?') ? oldList.promise : oldDetail.promise;
  const pendingList = store.getState().fetchCollections({ search: 'a' });
  const pendingDetail = store.getState().fetchCollection('a');
  globalThis.__collectionFetch = async url => url.startsWith('/get-collections?') ? list([summary('a', 249)]) : detail('a', 249);
  await store.getState().refreshCollectionsAfterWrite('a');
  oldList.resolve(list()); oldDetail.resolve(detail());
  await Promise.all([pendingList, pendingDetail]);
  assert.equal(store.getState().collections[0].schematicCount, 249);
  assert.equal(store.getState().activeCollection.schematicCount, 249);
  assert.equal(store.getState().collectionsSearchTerm, 'a');
});
test('successful membership write refreshes summaries without a UI callback', async () => {
  const old = deferred(); globalThis.__collectionFetch = () => old.promise;
  const pending = store.getState().fetchCollections();
  globalThis.__collectionFetch = async (url, method) => method === 'POST' ? { status: 200, data: {} } : list([summary('a', 249)]);
  assert.equal((await store.getState().updateCollectionMembership({ collectionId: 'a', addedSchematicIds: [], removedSchematicIds: ['s'] })).success, true);
  old.resolve(list([summary('a', 99)])); await pending;
  assert.equal(store.getState().collections[0].schematicCount, 249);
  assert.equal(store.getState().isLoading, false);
});
test('repeat removal callbacks refresh authoritative counts without double decrement', async () => {
  await store.getState().fetchCollection('a');
  globalThis.__collectionFetch = async url => url.startsWith('/get-collections?') ? list([summary('a', 249)]) : detail('a', 249);
  await store.getState().removeSchematicFromActiveCollection('s');
  await store.getState().removeSchematicFromActiveCollection('s');
  assert.equal(store.getState().activeCollection.schematicCount, 249);
  assert.equal(store.getState().activeCollectionTotalCount, 249);
  assert.equal(store.getState().collections[0].schematicCount, 249);
});
test('failed refresh preserves known counts and warns; successful write stays successful', async () => {
  await store.getState().fetchCollection('a');
  globalThis.__collectionFetch = async (url, method) => method === 'POST' ? { status: 200, data: {} } : { status: 503, data: {} };
  const result = await store.getState().updateCollection('a', new FormData());
  assert.equal(result.success, true); assert.match(result.message, /Saved; reload/);
  assert.equal(store.getState().activeCollection.schematicCount, 250);
  assert.equal(store.getState().activeCollectionTotalCount, 250);
  assert.equal(store.getState().collections[0].schematicCount, 250);
  assert.match(store.getState().detailError, /Saved; reload/);
});
test('creation refresh accepts zero, and failed list refresh keeps successful creation', async () => {
  globalThis.__collectionFetch = async (url, method) => method === 'POST' ? { status: 201, data: { collection: summary('new', 0) } } : list([summary('new', 0)]);
  const result = await store.getState().createCollection(new FormData());
  assert.equal(result.success, true); assert.equal(result.data.schematicCount, 0);
  assert.deepEqual(store.getState().collections, [summary('new', 0)]);
  globalThis.__collectionFetch = async (url, method) => method === 'POST' ? { status: 201, data: { collection: summary('next', 0) } } : { status: 503, data: {} };
  const failedRefresh = await store.getState().createCollection(new FormData());
  assert.equal(failedRefresh.success, true); assert.match(failedRefresh.message, /Saved; reload/);
  assert.deepEqual(store.getState().collections, [summary('new', 0)]);
});
test('late detail reply after leaving page cannot repopulate active details', async () => {
  const old = deferred(); globalThis.__collectionFetch = () => old.promise;
  const pending = store.getState().fetchCollection('a'); store.getState().clearActiveCollection();
  old.resolve(detail()); await pending; assert.equal(store.getState().activeCollection, null);
});
test('superseded refresh failure cannot overwrite a newer successful refresh warning state', async () => {
  await store.getState().fetchCollection('a');
  const oldList = deferred(), oldDetail = deferred();
  globalThis.__collectionFetch = url => url.startsWith('/get-collections?') ? oldList.promise : oldDetail.promise;
  const oldRefresh = store.getState().refreshCollectionsAfterWrite('a');
  globalThis.__collectionFetch = async url => url.startsWith('/get-collections?') ? list([summary('a', 249)]) : detail('a', 249);
  await store.getState().refreshCollectionsAfterWrite('a');
  oldList.resolve({ status: 503, data: {} }); oldDetail.resolve({ status: 503, data: {} }); await oldRefresh;
  assert.equal(store.getState().detailError, null);
  assert.equal(store.getState().activeCollection.schematicCount, 249);
});
test('post-write refresh preserves active detail search and filtered pagination', async () => {
  globalThis.__collectionFetch = async () => detail('a', 250, 3);
  await store.getState().fetchCollection('a', { search: 'match' });
  const requests = [];
  globalThis.__collectionFetch = async url => { requests.push(url); return url.startsWith('/get-collections?') ? list([summary('a', 249)]) : detail('a', 249, 2); };
  await store.getState().removeSchematicFromActiveCollection('s');
  assert.ok(requests.some(url => url.startsWith('/get-collection/') && url.includes('search=match')));
  assert.equal(store.getState().activeCollection.schematicCount, 249);
  assert.equal(store.getState().activeCollectionTotalCount, 2);
});
test('membership save finishing after navigation does not cancel another collection load', async () => {
  await store.getState().fetchCollection('a');
  const write = deferred(), bRead = deferred(); const requests = [];
  globalThis.__collectionFetch = (url, method) => {
    requests.push(url);
    if (method === 'POST') return write.promise;
    if (url.startsWith('/get-collection/b?')) return bRead.promise;
    if (url.startsWith('/get-collection/a?')) throw new Error('Background save must not reopen a');
    return Promise.resolve(list([summary('a', 249), summary('b', 4)]));
  };
  const save = store.getState().updateCollectionMembership({ collectionId: 'a', addedSchematicIds: [], removedSchematicIds: ['s'] });
  store.getState().clearActiveCollection();
  const loadingB = store.getState().fetchCollection('b');
  write.resolve({ status: 200, data: {} });
  const result = await save;
  assert.equal(result.success, true); assert.equal(result.refreshWarning, false);
  assert.equal(store.getState().isDetailLoading, true);
  bRead.resolve(detail('b', 4)); await loadingB;
  assert.equal(store.getState().activeCollection._id, 'b');
  assert.equal(store.getState().detailError, null);
  assert.equal(requests.filter(url => url.startsWith('/get-collection/')).length, 1);
});
test('metadata save finishing after navigation cannot replace b with a', async () => {
  await store.getState().fetchCollection('a');
  const write = deferred(), bRead = deferred();
  globalThis.__collectionFetch = (url, method) => method === 'POST' ? write.promise : url.startsWith('/get-collections?') ? Promise.resolve(list()) : bRead.promise;
  const save = store.getState().updateCollection('a', new FormData());
  store.getState().clearActiveCollection();
  const loadingB = store.getState().fetchCollection('b');
  write.resolve({ status: 200, data: {} }); await save;
  assert.equal(store.getState().isDetailLoading, true);
  bRead.resolve(detail('b', 4)); await loadingB;
  assert.equal(store.getState().activeCollection._id, 'b');
});
test('creation and deletion invalidate list reads without cancelling unrelated detail reads', async () => {
  const bRead = deferred();
  globalThis.__collectionFetch = (url, method) => method === 'POST' ? Promise.resolve({ status: 201, data: { collection: summary('new', 0) } }) : url.startsWith('/get-collections?') ? Promise.resolve(list()) : bRead.promise;
  const loadingB = store.getState().fetchCollection('b');
  await store.getState().createCollection(new FormData());
  store.getState().removeCollectionLocal('a');
  assert.equal(store.getState().isDetailLoading, true);
  bRead.resolve(detail('b', 4)); await loadingB;
  assert.equal(store.getState().activeCollection._id, 'b');
});
test('failed page/search reads clear old rows while preserving overall count; retry recovers', async () => {
  for (const query of [{ page: 2, search: '' }, { page: 1, search: 'new filter' }]) {
    globalThis.__collectionFetch = async () => detail('a');
    await store.getState().fetchCollection('a', { page: 1, search: '' });
    store.getState().setActiveCollectionPage(query.page);
    globalThis.__collectionFetch = async () => { throw new Error('Read unavailable'); };
    await store.getState().fetchCollection('a', query);
    assert.equal(store.getState().activeCollection.schematicCount, 250);
    assert.deepEqual(store.getState().activeCollection.schematics, []);
    assert.equal(store.getState().detailError, 'Read unavailable');
    globalThis.__collectionFetch = async () => detail('a', 250, 250, query.page);
    await store.getState().fetchCollection('a', query);
    assert.equal(store.getState().activeCollection.schematics.length, 1);
    assert.equal(store.getState().detailError, null);
  }
});
test('list-only refresh failure returns warning while retaining refreshed detail and cached peers', async () => {
  await store.getState().fetchCollection('a');
  store.setState({ collections: [summary(), summary('b', 40)] });
  globalThis.__collectionFetch = async (url, method) => method === 'POST' ? { status: 200, data: {} } : url.startsWith('/get-collections?') ? { status: 503, data: {} } : detail('a', 249);
  const result = await store.getState().updateCollectionMembership({ collectionId: 'a', addedSchematicIds: [], removedSchematicIds: ['s'] });
  assert.equal(result.success, true); assert.equal(result.refreshWarning, true);
  assert.match(result.message, /Saved; reload/);
  assert.match(store.getState().detailError, /Saved; reload/);
  assert.equal(store.getState().activeCollection.schematicCount, 249);
  assert.equal(store.getState().collections[1].schematicCount, 40);
});

test('account switch clears collection caches and rejects late details, lists and options', async () => {
  globalThis.__collectionUserStore.setState({ activeUser: { _id: 'account-a', role: 'owner' } });
  const old = deferred();
  globalThis.__collectionFetch = () => old.promise;
  const detailRead = store.getState().fetchCollection('a');
  const listRead = store.getState().fetchCollections();
  const optionsRead = store.getState().fetchCollectionOptions();
  globalThis.__collectionUserStore.setState({ activeUser: null });
  globalThis.__collectionUserStore.setState({ activeUser: { _id: 'account-a', role: 'owner' } });
  old.resolve({ status: 200, data: { ...detail().data, ...list().data } });
  await Promise.all([detailRead, listRead, optionsRead]);
  assert.deepEqual(store.getState().collections, []);
  assert.deepEqual(store.getState().collectionOptions, []);
  assert.equal(store.getState().activeCollection, null);
});

test('late collection mutation cannot remove another account cache or trigger refresh', async () => {
  const old = deferred(); let reads = 0;
  globalThis.__collectionFetch = (url, method) => { if (method === 'GET') reads++; return old.promise; };
  const pending = store.getState().removeCollection('a');
  globalThis.__collectionUserStore.setState({ activeUser: { _id: 'account-b', role: 'owner' } });
  store.setState({ collections: [summary('a')] });
  old.resolve({ status: 200, data: {} });
  assert.equal((await pending).success, false);
  assert.equal(reads, 0);
  assert.equal(store.getState().collections.length, 1);
  assert.equal(store.getState().isSubmitting, false);
});

test('old route cleanup cannot clear or cancel a newer collection read', async () => {
  await store.getState().fetchCollection('a');
  const next = deferred();
  globalThis.__collectionFetch = () => next.promise;
  const reading = store.getState().fetchCollection('b');
  store.getState().clearActiveCollection('a');
  next.resolve(detail('b'));
  assert.equal((await reading)._id, 'b');
  assert.equal(store.getState().activeCollection._id, 'b');
});
