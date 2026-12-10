import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { resolveMembershipImports } from './personal-store-stub.mjs';
import { createStore } from 'zustand/vanilla';

const compile = source => resolveMembershipImports(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText);
const url = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
globalThis.__personalUser = createStore(() => ({ activeUser: null, sessionEpoch: 0 }));
globalThis.__personalTree = createStore(() => ({ studioId: 'studio', accountEpoch: 0 }));
globalThis.__personalCredential = 'initial';
const userImport = 'const useUserStore = globalThis.__personalUser;';
const storeSource = compile(await readFile(new URL('../src/store/schematic_personal_store.ts', import.meta.url), 'utf8'))
  .replace(/import \{[^}]*\} from "\.\.\/lib\/auth";/, 'const getApiUrl = path => "https://personal.test" + path; const getAuthCredential = () => globalThis.__personalCredential;')
  .replace('import { useUserStore } from "./user_store";', userImport)
  .replace('import { useLibraryStore } from "./library_store";', 'const useLibraryStore = globalThis.__personalTree;')
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`);
const personalURL = url(storeSource);
const personal = await import(personalURL);
const store = personal.useSchematicPersonalStore;
const loadListing = async path => import(url(compile(await readFile(new URL(path, import.meta.url), 'utf8'))
  .replace('from "zustand"', `from ${JSON.stringify(import.meta.resolve('zustand'))}`)
  .replace('import customFetch from "../lib/custom_fetch";', 'const customFetch = (...args) => globalThis.__personalListingFetch(...args);')
  .replace('import { useUserStore } from "./user_store";', userImport)
  .replace('from "./schematic_personal_store"', `from ${JSON.stringify(personalURL)}`)));
const { useSchematicsStore: root } = await loadListing('../src/store/schematic_store.ts');
const { useCollectionsStore: collections } = await loadListing('../src/store/collections_store.ts');
globalThis.__personalRoot = root; globalThis.__personalCollections = collections;
const { refreshSchematicWorkspace } = await import(url(compile(await readFile(new URL('../src/lib/schematicBulkActions.ts', import.meta.url), 'utf8'))
  .replace('import customFetch from "./custom_fetch";', 'const customFetch = (...args) => globalThis.__personalListingFetch(...args);')
  .replace('import { useSchematicsStore } from "../store/schematic_store";', 'const useSchematicsStore = globalThis.__personalRoot;')
  .replace('import { useCollectionsStore } from "../store/collections_store";', 'const useCollectionsStore = globalThis.__personalCollections;')
  .replace(/import \{[^}]*\} from "\.\.\/store\/library_store";/, 'const libraryAccountKey = () => String(globalThis.__personalUser.getState().activeUser?._id); const useLibraryStore = { getState: () => ({ fetchTree: async () => true }) };')
  .replace('from "../store/schematic_personal_store"', `from ${JSON.stringify(personalURL)}`)));
const helperURL = url(compile(await readFile(new URL('../src/pages/library/libraryTree.ts', import.meta.url), 'utf8')));
const { rememberedLibraryLocation } = await import(url(compile(await readFile(new URL('../src/pages/library/libraryLocation.ts', import.meta.url), 'utf8'))
  .replace('from "./libraryTree"', `from ${JSON.stringify(helperURL)}`)));
const { default: foregroundFetch } = await import(url(compile(await readFile(new URL('../src/lib/custom_fetch.ts', import.meta.url), 'utf8'))
  .replace(/import \{[^}]*\} from \"\.\/schematicOperationGate\";/, 'const withSchematicOperation = fn => fn(); const deferSchematicOperations = () => {}; const retryAfterMs = () => 2000;')
  .replace('import.meta.env.VITE_BACKEND_URL', '"https://personal.test"')
  .replace('import { useUserStore } from "../store/user_store";', userImport)));

const id = 'a'.repeat(24), secondId = 'b'.repeat(24);
const metadata = (revision = 0, favorite = false) => ({ is_favorite: favorite, favorited_at: favorite ? '2026-12-08T00:00:00Z' : null,
  retrieval_count: 0, last_retrieved_at: null, personal_revision: revision });
const item = (assetId = id, revision = 0, favorite = false) => ({ _id: assetId, name: assetId, ...metadata(revision, favorite) });
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const page = (items = [item()], count = items.length, page = 1) => ({ status: 200, data: { schematics: items, totalCount: count, page } });
const detail = (items = [item()]) => ({ status: 200, data: { collection: {
  _id: 'collection', name: 'Collection', tags: [], tag_ids: [], image: {}, schematicCount: items.length, schematics: items,
}, totalCount: items.length, pageSize: 100 } });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
const tick = () => new Promise(done => setTimeout(done, 0));
let serial = 0;
beforeEach(() => {
  globalThis.__personalCredential = `credential-${++serial}`;
  globalThis.__personalUser.setState({ activeUser: { _id: `owner-${serial}`, role: 'owner' }, sessionEpoch: serial });
  globalThis.__personalTree.setState({ studioId: 'studio', accountEpoch: serial });
  personal.syncPersonalScope();
  store.setState({ capability: 'supported', workspaceBlocked: false });
  store.getState().merge([item(), item(secondId)]);
  root.setState({ view: 'library', active: false, currentPage: 1, searchTerm: '', selectedTags: [], selectedCollectionIds: [] });
  globalThis.__personalListingFetch = async () => page();
  globalThis.fetch = async () => response({ ...metadata(1, true), schematic_id: id });
});

test('focus coalesces metadata reads and preserves Frequently Used order', async () => {
  root.getState().setView('frequently-used'); root.setState({ schematics: [item(secondId), item()], totalCount: 2 });
  const gate = deferred(); let reads = 0;
  globalThis.fetch = async () => { reads++; return gate.promise; };
  const a = refreshSchematicWorkspace(undefined, 'focus'), b = refreshSchematicWorkspace(undefined, 'focus');
  assert.equal(a, b); assert.equal(reads, 1);
  gate.resolve(response({ personalStates: [item(id, 3, true)], unavailableIds: [] })); await a;
  assert.deepEqual(root.getState().schematics.map(row => row._id), [secondId, id]);
  assert.equal(store.getState().metadata[id].is_favorite, true);
});

test('delayed focus completion cannot refetch a newly navigated empty view', async () => {
  root.getState().setView('library'); root.setState({ schematics: [item()], totalCount: 1 });
  const gate = deferred(); let reads = 0;
  globalThis.fetch = () => gate.promise;
  globalThis.__personalListingFetch = async () => { reads++; return page(); };
  const focus = refreshSchematicWorkspace(undefined, 'focus');
  root.getState().setView('frequently-used');
  gate.resolve(response({ personalStates: [], unavailableIds: [id] })); await focus;
  assert.equal(reads, 0);
});

test('focus refreshes Favorites once and prunes unavailable visible metadata without resurrecting it', async () => {
  root.getState().setView('favorites'); let reads = 0;
  globalThis.__personalListingFetch = async () => { reads++; return page([item()]); };
  await refreshSchematicWorkspace(undefined, 'focus'); assert.equal(reads, 1);
  root.getState().setView('library'); root.setState({ schematics: [item(), item(secondId)], totalCount: 2 });
  globalThis.fetch = async () => response({ personalStates: [item(secondId)], unavailableIds: [id] });
  await refreshSchematicWorkspace(undefined, 'focus');
  assert.deepEqual(root.getState().schematics.map(row => row._id), [secondId]);
  store.getState().merge([item(id, 99, true)]); assert.equal(store.getState().metadata[id], undefined);
});

test('write reconciliation keeps ranked IDs in original order, intersects filters and preserves page', async () => {
  root.getState().setView('frequently-used');
  root.setState({ schematics: [item(secondId), item()], currentPage: 3, totalCount: 250, searchTerm: 'Tree', selectedTags: ['tag'], selectedCollectionIds: ['folder'] });
  let path;
  globalThis.__personalListingFetch = async value => { path = value; return page([item(id, 2), item(secondId, 2)], 2); };
  assert.equal(await root.getState().fetchSchematics(undefined, true), true);
  const query = new URL(path, 'https://test').searchParams;
  assert.equal(query.get('ids'), `${secondId},${id}`); assert.equal(query.get('page'), '1');
  assert.equal(query.get('search'), 'Tree'); assert.equal(query.get('tag_ids'), 'tag'); assert.equal(query.get('collections'), 'folder');
  assert.equal(root.getState().currentPage, 3); assert.equal(root.getState().totalCount, 250);
  assert.deepEqual(root.getState().schematics.map(row => row._id), [secondId, id]);
});

test('ranked write reconciliation prunes nonmatching IDs and fills only when page becomes empty', async () => {
  root.getState().setView('frequently-used'); root.setState({ schematics: [item(), item(secondId)], totalCount: 2 });
  let reads = 0;
  globalThis.__personalListingFetch = async () => { reads++; return page([item(secondId)]); };
  await root.getState().fetchSchematics(undefined, true);
  assert.equal(reads, 1); assert.deepEqual(root.getState().schematics.map(row => row._id), [secondId]);
  globalThis.__personalListingFetch = async path => { reads++; return path.includes('ids=') ? page([]) : page([item()]); };
  await root.getState().fetchSchematics(undefined, true);
  assert.equal(reads, 3); assert.deepEqual(root.getState().schematics.map(row => row._id), [id]);
});

test('revision high-water state ignores older responses and never merges asset fields', () => {
  store.getState().merge([{ ...item(id, 9, true), name: 'new asset' }]);
  store.getState().merge([item(id, 2, false)]);
  assert.equal(store.getState().metadata[id].personal_revision, 9);
  assert.equal(store.getState().metadata[id].is_favorite, true);
  assert.equal(store.getState().metadata[id].name, undefined);
  store.getState().merge([{ ...item(id, 10), retrieval_count: -1 }]);
  assert.equal(store.getState().metadata[id].personal_revision, 9);
});

test('favorite requests are serialized per asset, confirmed-state only, and never toggle blindly', async () => {
  const gate = deferred(); const calls = [];
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return gate.promise; };
  const write = store.getState().setFavorite(id, true);
  assert.equal(store.getState().metadata[id].is_favorite, false);
  assert.equal(personal.personalAssetLocked(id), true);
  assert.equal((await store.getState().setFavorite(id, true)).success, false);
  gate.resolve(response({ ...metadata(1, true), schematic_id: id }));
  assert.equal((await write).success, true);
  assert.deepEqual(JSON.parse(calls[0].options.body), { favorite: true });
  assert.equal(store.getState().metadata[id].is_favorite, true);
  assert.equal(store.getState().pending.size, 0);
});

test('unknown outcomes remain blocked across failed reads and reconcile only with authoritative metadata', async () => {
  globalThis.fetch = async () => { throw new Error('lost response'); };
  assert.equal((await store.getState().setFavorite(id, true)).success, false);
  assert.equal(store.getState().uncertain.has(id), true);
  assert.equal(await store.getState().refreshMetadata([id]), false);
  assert.equal(store.getState().uncertain.has(id), true);
  globalThis.fetch = async () => response({ personalStates: [{ ...metadata(0), schematic_id: id }], unavailableIds: [] });
  assert.equal(await store.getState().refreshMetadata([id]), true);
  assert.equal(store.getState().uncertain.has(id), false);
});

test('account, studio, same-user login and credential changes discard old results and feedback', async () => {
  for (const change of [
    () => globalThis.__personalUser.setState({ sessionEpoch: ++serial }),
    () => globalThis.__personalTree.setState({ studioId: `studio-${++serial}` }),
    () => { globalThis.__personalCredential = `replacement-${++serial}`; },
  ]) {
    personal.syncPersonalScope(); store.setState({ capability: 'supported' }); store.getState().merge([item()]);
    const gate = deferred(); globalThis.fetch = () => gate.promise;
    const write = store.getState().setFavorite(id, true);
    change();
    gate.resolve(response({ message: 'old session rejected' }, 401));
    const result = await write;
    assert.equal(result.message, undefined);
    personal.syncPersonalScope();
    assert.deepEqual(store.getState().metadata, {});
    assert.equal(store.getState().pending.size, 0);
  }
});

test('capability requests coalesce and unsupported APIs never enable controls', async () => {
  store.setState({ capability: 'idle' });
  const gate = deferred(); let count = 0;
  globalThis.fetch = async () => { count++; return gate.promise; };
  const a = store.getState().loadCapabilities(), b = store.getState().loadCapabilities();
  assert.equal(count, 1); gate.resolve(response({}, 404)); await Promise.all([a, b]);
  assert.equal(store.getState().capability, 'unavailable');
  globalThis.fetch = async () => response({ personal_state_version: 1, retrieval_receipts_version: 1 });
  await store.getState().loadCapabilities(true);
  assert.equal(store.getState().capability, 'supported');
});

test('a newer private revision wins over a delayed favorite response', async () => {
  const gate = deferred(); globalThis.fetch = () => gate.promise;
  const write = store.getState().setFavorite(id, true);
  store.getState().merge([item(id, 9, false)]);
  gate.resolve(response({ ...metadata(1, true), schematic_id: id }));
  assert.equal((await write).success, true);
  assert.equal(store.getState().metadata[id].personal_revision, 9);
  assert.equal(store.getState().lastFavorite.favorite, false);
});

test('authoritatively unavailable assets clear uncertain metadata without replay', async () => {
  store.setState({ uncertain: new Set([id]) });
  globalThis.fetch = async () => response({ personalStates: [], unavailableIds: [id] });
  assert.equal(await store.getState().refreshMetadata([id]), true);
  assert.equal(store.getState().metadata[id], undefined);
  assert.equal(store.getState().uncertain.has(id), false);
});

for (const listing of ['root', 'collection']) test(`${listing} stale reads cannot reinstall pre-mutation metadata; one replacement follows`, async () => {
  const gate = deferred(); const writeGate = deferred(); let reads = 0;
  if (listing === 'root') root.getState().setView('library');
  globalThis.__personalListingFetch = async () => {
    reads++;
    if (reads === 1) return gate.promise;
    return listing === 'root' ? page([item(id, 1, true)]) : detail([item(id, 1, true)]);
  };
  const reading = listing === 'root' ? root.getState().fetchSchematics() : collections.getState().fetchCollection('collection');
  globalThis.fetch = () => writeGate.promise;
  const writing = store.getState().setFavorite(id, true);
  gate.resolve(listing === 'root' ? page() : detail()); await reading;
  assert.equal(reads, 1);
  writeGate.resolve(response({ ...metadata(1, true), schematic_id: id })); await writing; await tick();
  assert.equal(reads, 2);
  assert.equal(store.getState().metadata[id].is_favorite, true);
});

test('Frequently Used favorite changes patch metadata without reranking/fetching the current page', async () => {
  root.getState().setView('frequently-used');
  root.setState({ schematics: [item(secondId), item()], totalCount: 2 });
  let reads = 0; globalThis.__personalListingFetch = async () => { reads++; return page(); };
  await store.getState().setFavorite(id, true); await tick();
  assert.equal(reads, 0);
  assert.deepEqual(root.getState().schematics.map(row => row._id), [secondId, id]);
});

test('favorite completion replaces the newest requested page rather than the last installed page', async () => {
  root.getState().setView('favorites');
  const readingGate = deferred(), writingGate = deferred(); let reads = 0;
  const paths = [];
  globalThis.__personalListingFetch = async path => {
    paths.push(path);
    if (++reads === 1) return readingGate.promise;
    return page([item(id, 1, true)], 301, 3);
  };
  const reading = root.getState().fetchSchematics(3);
  globalThis.fetch = () => writingGate.promise;
  const writing = store.getState().setFavorite(id, true);
  readingGate.resolve(page([], 301, 3)); await reading;
  writingGate.resolve(response({ ...metadata(1, true), schematic_id: id })); await writing; await tick();
  assert.equal(paths.length, 2);
  assert.ok(paths.every(path => path.includes('page=3&')));
  assert.equal(root.getState().currentPage, 3);
});

test('concurrent favorite completions coalesce into one Favorites read after all pending writes settle', async () => {
  root.getState().setView('favorites');
  const a = deferred(), b = deferred(); let reads = 0;
  globalThis.fetch = path => path.includes(id) ? a.promise : b.promise;
  globalThis.__personalListingFetch = async () => { reads++; return page([item(id, 1, true), item(secondId, 1, true)]); };
  const first = store.getState().setFavorite(id, true), second = store.getState().setFavorite(secondId, true);
  a.resolve(response({ ...metadata(1, true), schematic_id: id })); await first; await tick();
  assert.equal(reads, 0);
  b.resolve(response({ ...metadata(1, true), schematic_id: secondId })); await second; await tick();
  assert.equal(reads, 1);
});

test('Favorites removes confirmed unstar, clamps from server page and preserves filters', async () => {
  root.getState().setView('favorites');
  root.setState({ schematics: [item(id, 1, true)], currentPage: 2, totalCount: 101, searchTerm: 'tree', selectedTags: ['tag'] });
  store.getState().merge([item(id, 1, true)]);
  globalThis.fetch = async () => response({ ...metadata(2, false), schematic_id: id });
  const calls = [];
  globalThis.__personalListingFetch = async path => { calls.push(path); return page([item(secondId, 3, true)], 100, 1); };
  await store.getState().setFavorite(id, false); await tick();
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('view=favorites') && calls[0].includes('search=tree'));
  assert.equal(root.getState().currentPage, 1);
  assert.deepEqual(root.getState().selectedTags, ['tag']);
});

test('clearing filters retains personal view; blocked workspaces cannot start favorite writes', async () => {
  root.getState().setView('favorites');
  globalThis.__personalListingFetch = async path => { assert.ok(path.includes('view=favorites')); return page(); };
  root.getState().clearFilters(); await tick();
  store.setState({ workspaceBlocked: true });
  assert.equal((await store.getState().setFavorite(id, true)).success, false);
  assert.equal(store.getState().pending.size, 0);
});

test('remembered locations accept legacy collection IDs and tagged personal views', () => {
  const nodes = [{ _id: id }];
  assert.equal(rememberedLibraryLocation(JSON.stringify(id), nodes).path, `/library/collections/${id}`);
  for (const view of ['favorites', 'frequently-used']) assert.equal(rememberedLibraryLocation(JSON.stringify({ view }), nodes).path, `/library/${view}`);
  assert.deepEqual(rememberedLibraryLocation(JSON.stringify(secondId), nodes), { path: '/library', unavailable: true });
});

test('foreground 401 retains current auth behavior but cannot clear another credential or login epoch', async () => {
  const redirects = [], removed = [];
  globalThis.window = { location: { pathname: '/library', replace: path => redirects.push(path) }, localStorage: { removeItem: key => removed.push(key) } };
  try {
    for (const changedCookie of [true, false]) {
      globalThis.document = { cookie: 'token=old' };
      const gate = deferred(); globalThis.fetch = () => gate.promise;
      const pending = foregroundFetch('/test', 'GET');
      if (changedCookie) globalThis.document.cookie = 'token=new';
      else globalThis.__personalUser.setState({ sessionEpoch: ++serial });
      gate.resolve(response({ message: 'Expired' }, 401)); await pending;
      assert.equal(redirects.length, 0); assert.equal(removed.length, 0);
    }
    globalThis.document = { cookie: 'token=current' };
    globalThis.fetch = async () => response({ message: 'Expired' }, 401);
    await foregroundFetch('/test', 'GET');
    assert.deepEqual(redirects, ['/login']);
    assert.deepEqual(removed.sort(), ['activeUser', 'user-store']);
  } finally { delete globalThis.window; delete globalThis.document; }
});

test('background upload refresh keeps rows mounted and drops installation if interaction starts', async () => {
  const old = item();
  root.setState({ active: true, view: 'library', schematics: [old], isLoading: false, totalCount: 1 });
  const gate = deferred();
  globalThis.__personalListingFetch = async () => gate.promise;
  let safe = true;
  const reading = root.getState().fetchSchematics(1, false, { background: true, canInstall: () => safe });
  assert.equal(root.getState().isLoading, false);
  assert.deepEqual(root.getState().schematics, [old]);
  safe = false;
  gate.resolve(page([item(secondId)]));
  assert.equal(await reading, false);
  assert.deepEqual(root.getState().schematics, [old]);
  assert.equal(root.getState().isLoading, false);
});
