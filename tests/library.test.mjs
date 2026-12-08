import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStore } from 'zustand/vanilla';
import ts from 'typescript';
import { stubPersonalImports, membershipModuleURL } from './personal-store-stub.mjs';
const { schematicMembershipWrites } = await import(membershipModuleURL);

const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const load = js => import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const helperJs = compile(await readFile(new URL('../src/pages/library/libraryTree.ts', import.meta.url), 'utf8'));
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperJs).toString('base64')}`;
const { parseLibraryTree, collectionAncestors, collectionChildren, indexCollectionChildren, moveDestinations, libraryStorageKey, rememberedCollection, collectionPath } = await import(helperUrl);
const { collectionPlacement } = await load(compile(await readFile(new URL('../src/pages/library/collectionPlacement.ts', import.meta.url), 'utf8')));
globalThis.__libraryUserStore = createStore(() => ({ activeUser: null }));
const mockSource = source => stubPersonalImports(compile(source))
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

test('legacy moves send parent/version, commit without refetching, and roll back conflicts', async () => {
  await store.getState().fetchTree();
  const calls = [];
  globalThis.__libraryFetch = async (url, method, body) => {
    calls.push({ url, method, body: body && JSON.parse(body) });
    return method === 'PATCH' ? { status: 200, data: {} } : { status: 503, data: {} };
  };
  const result = await store.getState().moveCollection(child, null);
  assert.equal(result.success, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { url: `/collections/${child._id}/parent`, method: 'PATCH', body: { parent_id: null, version: 0 } });
  globalThis.__libraryFetch = async (url, method) => method === 'PATCH' ? { status: 409, data: { message: 'Moved elsewhere' } } : tree([root, { ...child, parent_id: null, hierarchy_version: 1 }]);
  const conflict = await store.getState().moveCollection(child, other._id);
  assert.equal(conflict.success, false); assert.equal(conflict.message, 'Moved elsewhere');
  assert.equal(store.getState().nodes[1].hierarchy_version, 1);
  assert.equal(store.getState().nodes[1].parent_id, null);
  assert.equal(store.getState().placementUncertain, true);
  assert.equal(store.getState().isMoving, false);
});

test('late moves cannot refresh or lock another account', async () => {
  await store.getState().fetchTree();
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

test('default alphabetical order is natural; manual modes apply only to the chosen sibling level', () => {
  const first = { ...node('a', 'Tree 10'), sort_order: 0, child_sort_mode: 'manual' };
  const second = { ...node('b', 'tree 2'), sort_order: 1 };
  const nested = [{ ...node('c', 'Z', 'a'), sort_order: 0 }, { ...node('d', 'A', 'a'), sort_order: 1 }];
  const nodes = [first, second, ...nested];
  assert.deepEqual(collectionChildren(nodes, null).map(value => value._id), [second._id, first._id]);
  assert.deepEqual(collectionChildren(nodes, null, 'manual').map(value => value._id), [first._id, second._id]);
  const index = indexCollectionChildren(nodes);
  assert.deepEqual(index.get(first._id).map(value => value.name), ['Z', 'A']);
});

test('collection placement resolves sibling anchors, root moves, cycles and no-ops', () => {
  const nodes = [root, child, other];
  const groups = indexCollectionChildren(nodes);
  const byId = new Map(nodes.map(value => [value._id, value]));
  assert.deepEqual(collectionPlacement(root, other, 'before', groups, byId), { parent: null, placement: { type: 'before', collection_id: other._id } });
  assert.equal(collectionPlacement(root, other, 'after', groups, byId), null);
  assert.equal(collectionPlacement(root, child, 'inside', groups, byId), null);
  assert.equal(collectionPlacement(root, child, 'after', groups, byId), null);
  assert.equal(collectionPlacement(root, null, 'inside', groups, byId), null);
  assert.deepEqual(collectionPlacement(child, null, 'inside', groups, byId), { parent: null, placement: { type: 'auto' } });
  assert.deepEqual(collectionPlacement(child, other, 'inside', groups, byId), { parent: other._id, placement: { type: 'auto' } });
});

const orderedTree = (version = 0) => ({ status: 200, data: { ...tree().data, ordering_version: 1, layout_version: version, root_sort_mode: 'alphabetical' } });
test('multiple pins sort first within each level in alphabetical and manual modes', () => {
  const nodes = [
    { ...root, name: 'Alpha', sort_order: 0 },
    { ...other, name: 'Zulu', is_pinned: true, sort_order: 1 },
    { ...node('e', 'Beta'), is_pinned: true, sort_order: 2 },
    { ...child, is_pinned: true, sort_order: 1 },
    { ...node('f', 'A child', 'a'), sort_order: 0 },
  ];
  assert.deepEqual(collectionChildren(nodes, null).map(n => n.name), ['Beta', 'Zulu', 'Alpha']);
  assert.deepEqual(collectionChildren(nodes, null, 'manual').map(n => n.name), ['Zulu', 'Beta', 'Alpha']);
  for (const mode of ['alphabetical', 'manual']) {
    const groups = indexCollectionChildren(nodes, mode);
    assert.deepEqual(groups.get(null), collectionChildren(nodes, null, mode));
    assert.deepEqual(groups.get(root._id).map(n => n.name), ['Child', 'A child']);
  }
  assert.deepEqual(collectionChildren(nodes.map(n => ({ ...n, is_pinned: false })), null).map(n => n.name), ['Alpha', 'Beta', 'Zulu']);
  assert.throws(() => parseLibraryTree(tree([{ ...root, is_pinned: 'true' }]).data));
  assert.equal(parseLibraryTree(tree(nodes).data).collections[1].is_pinned, true);
  const groups = indexCollectionChildren(nodes);
  const byId = new Map(nodes.map(n => [n._id, n]));
  assert.equal(collectionPlacement(nodes[0], nodes[1], 'before', groups, byId), null);
  assert.equal(collectionPlacement(nodes[1], nodes[0], 'after', groups, byId), null);
  assert.ok(collectionPlacement(nodes[1], nodes[0], 'inside', groups, byId));
});

test('pin writes commit layout version without refetching; conflicts roll back until reload', async () => {
  globalThis.__libraryFetch = async () => orderedTree(3);
  await store.getState().fetchTree();
  const writes = [];
  let pinned = false;
  globalThis.__libraryFetch = async (url, method, body) => {
    if (method === 'PATCH') {
      const payload = JSON.parse(body);
      writes.push({ url, payload });
      pinned = payload.is_pinned;
      return { status: 200, data: { layout_version: 4, message: pinned ? 'Collection pinned.' : 'Collection unpinned.' } };
    }
    return { ...orderedTree(4), data: { ...orderedTree(4).data, collections: [{ ...root, is_pinned: pinned }, child, other] } };
  };
  assert.equal((await store.getState().setPinned(root, true, 3)).success, true);
  assert.deepEqual(writes[0], { url: `/collections/${root._id}/pin`, payload: { is_pinned: true, layout_version: 3 } });
  assert.equal(store.getState().nodes[0].is_pinned, true);
  assert.equal((await store.getState().setPinned(root, false)).success, true);
  assert.equal(store.getState().nodes[0].is_pinned, false);
  globalThis.__libraryFetch = async (url, method) => method === 'PATCH'
    ? { status: 409, data: { message: 'Collection order changed.' } } : orderedTree(5);
  assert.equal((await store.getState().setPinned(root, true)).success, false);
  assert.equal(store.getState().layoutVersion, 4);
  assert.equal(store.getState().nodes[0].is_pinned, false);
  assert.equal(store.getState().placementUncertain, true);
  assert.equal(store.getState().isMoving, false);
});

test('ordering capability is explicit and an unsupported response cannot replace a known ordering tree', async () => {
  globalThis.__libraryFetch = async () => orderedTree(3);
  assert.equal(await store.getState().fetchTree(), true);
  assert.equal(store.getState().supportsOrdering, true);
  globalThis.__libraryFetch = async () => tree();
  assert.equal(await store.getState().fetchTree(), false);
  assert.equal(store.getState().layoutVersion, 3);
  assert.ok(store.getState().error.includes('every API process'));
});

test('placement freezes layout version and uncertain results block writes until a successful review read', async () => {
  globalThis.__libraryFetch = async () => orderedTree(4);
  await store.getState().fetchTree();
  const writes = [];
  globalThis.__libraryFetch = async (url, method, body) => {
    if (method === 'GET') return orderedTree(5);
    writes.push({ url, body: JSON.parse(body) });
    throw new Error('connection lost');
  };
  assert.equal((await store.getState().placeCollection(root, null, { type: 'end' }, 4)).success, false);
  assert.equal(store.getState().placementUncertain, true);
  await store.getState().resetOrder(null);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.layout_version, 4);
  await store.getState().fetchTree();
  assert.equal(store.getState().placementUncertain, false);
  globalThis.__libraryFetch = async (url, method) => method === 'GET' ? { status: 503, data: {} } : { status: 200, data: { layout_version: 6 } };
  const result = await store.getState().resetOrder(null, 5);
  assert.equal(result.success, true);
  assert.equal(store.getState().layoutVersion, 6);
});

test('pin and unpin update immediately, roll back errors, and explain missing server routes', async () => {
  globalThis.__libraryFetch = async () => orderedTree(2);
  await store.getState().fetchTree();
  const original = store.getState().nodes;
  let response = deferred();
  globalThis.__libraryFetch = () => response.promise;
  const pin = store.getState().setPinned(root, true);
  assert.equal(store.getState().nodes[0].is_pinned, true);
  assert.deepEqual(collectionChildren(store.getState().nodes, null).map(n => n._id), [root._id, other._id]);
  assert.equal(store.getState().isLoading, false);
  response.resolve({ status: 404, data: { message: 'Not Found' } });
  assert.match((await pin).message, /Restart or update the backend/);
  assert.equal(store.getState().nodes, original);
  assert.equal(store.getState().placementUncertain, false);
  response = deferred();
  const saved = store.getState().setPinned(root, true);
  response.resolve({ status: 200, data: { layout_version: 3 } });
  assert.equal((await saved).success, true);
  const pinned = store.getState().nodes;
  response = deferred();
  const unpin = store.getState().setPinned(root, false);
  assert.equal(store.getState().nodes[0].is_pinned, false);
  response.reject(new Error('offline'));
  assert.equal((await unpin).success, false);
  assert.equal(store.getState().nodes, pinned);
  assert.equal(store.getState().placementUncertain, true);
});

test('reorder, sort reset, and reparent apply before HTTP settles and restore complete layout on failure', async () => {
  const nodes = [{ ...root, sort_order: 0 }, { ...other, sort_order: 1 }, { ...child, child_sort_mode: 'manual' }];
  globalThis.__libraryFetch = async () => ({ ...orderedTree(4), data: { ...orderedTree(4).data, collections: nodes } });
  await store.getState().fetchTree();
  let response = deferred();
  globalThis.__libraryFetch = () => response.promise;
  const move = store.getState().placeCollection(other, null, { type: 'before', collection_id: root._id });
  assert.equal(store.getState().rootSortMode, 'alphabetical', 'no-op keeps sort mode');
  response.resolve({ status: 200, data: { layout_version: 4 } });
  await move;
  response = deferred();
  const reorder = store.getState().placeCollection(other, null, { type: 'end' });
  assert.equal(store.getState().rootSortMode, 'manual');
  assert.deepEqual(collectionChildren(store.getState().nodes, null, 'manual').map(n => n._id), [root._id, other._id]);
  response.resolve({ status: 403, data: { message: 'Denied' } });
  assert.equal((await reorder).success, false);
  assert.deepEqual(store.getState().nodes, nodes);
  assert.equal(store.getState().rootSortMode, 'alphabetical');
  response = deferred();
  const committed = store.getState().placeCollection(other, null, { type: 'end' });
  response.resolve({ status: 200, data: { layout_version: 5 } });
  await committed;
  const manual = store.getState().nodes;
  response = deferred();
  const sort = store.getState().resetOrder(null);
  assert.equal(store.getState().rootSortMode, 'alphabetical');
  assert.equal(store.getState().nodes[0].sort_order, undefined);
  response.resolve({ status: 500, data: {} });
  assert.equal((await sort).success, false);
  assert.equal(store.getState().nodes, manual);
  assert.equal(store.getState().rootSortMode, 'manual');
  store.setState({ placementUncertain: false });
  response = deferred();
  const reparent = store.getState().moveCollection(root, other._id);
  assert.equal(store.getState().nodes[0].parent_id, other._id);
  assert.equal(store.getState().nodes[0].hierarchy_version, 1);
  assert.equal(store.getState().nodes[0].sort_order, undefined);
  assert.equal(store.getState().nodes[2].parent_id, root._id, 'subtree stays intact');
  assert.equal(store.getState().nodes[1].sort_order, 0, 'manual source ranks compact');
  response.resolve({ status: 400, data: { message: 'Rejected' } });
  assert.equal((await reparent).success, false);
  assert.equal(store.getState().nodes, manual);
  assert.equal((await store.getState().moveCollection(root, child._id)).success, false, 'cycles rejected before HTTP');
});

test('tree reads wait for pending writes and account switches cannot restore optimistic snapshots', async () => {
  globalThis.__libraryFetch = async () => orderedTree(4);
  await store.getState().fetchTree();
  const write = deferred();
  let reads = 0;
  globalThis.__libraryFetch = (url, method) => {
    if (method === 'PATCH') return write.promise;
    reads++;
    return Promise.resolve({ ...orderedTree(5), data: { ...orderedTree(5).data, collections: [{ ...root, is_pinned: true }, child, other] } });
  };
  const pending = store.getState().setPinned(root, true);
  const reading = store.getState().fetchTree();
  assert.equal(reads, 0);
  assert.equal(store.getState().isLoading, false);
  assert.equal((await store.getState().setPinned(other, true)).success, false, 'writes serialize');
  write.resolve({ status: 200, data: { layout_version: 5 } });
  await pending;
  assert.equal(await reading, true);
  assert.equal(reads, 1);
  const stale = deferred();
  globalThis.__libraryFetch = () => stale.promise;
  const previous = store.getState().setPinned(other, true);
  globalThis.__libraryUserStore.setState({ activeUser: null });
  globalThis.__libraryUserStore.setState({ activeUser: { _id: 'next', role: 'owner' } });
  stale.resolve({ status: 403, data: {} });
  assert.equal((await previous).success, false);
  assert.deepEqual(store.getState().nodes, []);
  assert.equal(store.getState().placementUncertain, false);
});

test('waiting tree reads cannot slip between consecutive layout writes', async () => {
  globalThis.__libraryFetch = async () => orderedTree(0);
  await store.getState().fetchTree();
  const first = deferred(), second = deferred();
  let writes = 0, reads = 0, next;
  globalThis.__libraryFetch = (url, method) => {
    if (method === 'PATCH') return ++writes === 1 ? first.promise : second.promise;
    reads++;
    return Promise.resolve(orderedTree(2));
  };
  const pending = store.getState().setPinned(root, true);
  const reading = store.getState().fetchTree();
  const unsubscribe = store.subscribe((state, previous) => {
    if (previous.isMoving && !state.isMoving && !next)
      next = state.setPinned(other, true);
  });
  first.resolve({ status: 200, data: { layout_version: 1 } });
  await pending;
  unsubscribe();
  assert.equal(writes, 2);
  assert.equal(reads, 0);
  second.resolve({ status: 200, data: { layout_version: 2 } });
  await next;
  assert.equal(await reading, true);
  assert.equal(reads, 1);
});

test('schematic membership writes defer new listing reads and invalidate older replies', async () => {
  const old = deferred();
  globalThis.__libraryFetch = () => old.promise;
  const stale = schematicsStore.getState().fetchSchematics();
  const finish = schematicMembershipWrites.begin();
  let reads = 0;
  globalThis.__libraryFetch = async () => {
    reads++;
    return { status: 200, data: { schematics: [{ _id: 'current' }], totalCount: 1 } };
  };
  const fresh = schematicsStore.getState().fetchSchematics();
  assert.equal(reads, 0);
  old.resolve({ status: 200, data: { schematics: [{ _id: 'stale' }], totalCount: 1 } });
  assert.equal(await stale, false);
  finish();
  assert.equal(await fresh, true);
  assert.equal(reads, 1);
  assert.equal(schematicsStore.getState().schematics[0]._id, 'current');
});
