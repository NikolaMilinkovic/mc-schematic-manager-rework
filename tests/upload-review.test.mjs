import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const url = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const asset = 'a'.repeat(24), tag = 'b'.repeat(24), folder = 'c'.repeat(24);
globalThis.__reviewQueue = createStore(() => ({ version: 0, jobs: [], batches: [], reviewId: null, reviewContract: 1, committingBatchId: null, lockedBatches: [] }));
globalThis.__reviewUser = createStore(() => ({ activeUser: { permissions: { schematic: { edit_schematic: true, remove_schematic: true } } } }));
globalThis.__reviewScope = true;
const source = compile(await readFile(new URL('../src/store/upload_review_store.ts', import.meta.url), 'utf8'))
  .replace("from 'zustand'", 'from ' + JSON.stringify(import.meta.resolve('zustand')))
  .replace("import customFetch from '../lib/custom_fetch';", 'const customFetch = (...args) => globalThis.__reviewFetch(...args);')
  .replace("import { popupMessage } from '../lib/popupMessage';", 'const popupMessage = () => {};')
  .replace("import { schematicMembershipWrites } from '../lib/schematicMembershipWrites';", 'const schematicMembershipWrites = { begin: () => { globalThis.__barriers++; return () => globalThis.__barriers--; } };')
  .replace("import { markReviewMutationDirty } from '../lib/uploadWorkspaceRefresh';", 'const markReviewMutationDirty = id => globalThis.__mutations.push(id);')
  .replace("import { useUserStore } from './user_store';", 'const useUserStore = globalThis.__reviewUser;')
  .replace(/import \{ dismissUploadBatch, releaseUploadSources[^;]+;/, 'const useUploadQueueStore = globalThis.__reviewQueue; const uploadScopeCurrent = () => globalThis.__reviewScope; const uploadTerminal = job => !["queued","running","retry"].includes(job.status); const releaseUploadSources = id => globalThis.__released.push(id); const dismissUploadBatch = id => { const state = useUploadQueueStore.getState(); useUploadQueueStore.setState({ batches: state.batches.filter(batch => batch.id !== id), jobs: state.jobs.filter(job => job.batchId !== id), reviewId: state.reviewId === id ? null : state.reviewId }); };');
const review = await import(url(source));
const queue = globalThis.__reviewQueue, state = () => review.useUploadReviewStore.getState();
let records, memberships, calls, serial = 0;
const member = { collection_id: folder, collection_name: 'Forest' };
const value = id => ({ _id: id, name: 'Name &amp; arch', description: 'Original', tags: ['Building'], tag_ids: [tag], created_at: '', __v: 0 });
const job = (id, batchId = 'batch') => ({ id, batchId, filename: id + '.schem', status: 'uploaded', schematic: value(id) });
const response = (data, status = 200) => ({ data, status });
const hydrate = id => review.loadReviewItem(id, new AbortController().signal);
const finish = () => review.finishReview('batch', review.prepareReviewFinish('batch').revision, true);
const tick = () => new Promise(resolve => setImmediate(resolve));
beforeEach(() => {
  globalThis.__reviewScope = true; globalThis.__barriers = 0; globalThis.__mutations = []; globalThis.__released = [];
  globalThis.__reviewUser.setState({ activeUser: { role: 'owner', permissions: { schematic: { edit_schematic: true, remove_schematic: true } } } });
  records = { [asset]: value(asset), second: value('second') }; memberships = { [asset]: [], second: [] }; calls = [];
  queue.setState({ version: ++serial, jobs: [job(asset), job('second')], batches: [{ id: 'batch' }], reviewId: 'batch', reviewContract: 1, committingBatchId: null, lockedBatches: [] });
  globalThis.__reviewFetch = async (path, method, body, _headers, _signal, options = {}) => {
    calls.push({ path, method, body }); options.onStarted?.();
    const id = path.split('/')[2];
    if (method === 'GET') return path.endsWith('/collections') ? response({ currentCollections: memberships[id], schematic_version: records[id]?.__v }) : response(records[id], records[id] ? 200 : 404);
    if (method === 'DELETE') { delete records[id]; return response({ outcome: 'committed', succeededIds: [id], unknownIds: [], warnings: [] }, 201); }
    assert.equal(Number(body.get('expectedVersion')), records[id].__v);
    const next = records[id] = { ...records[id], name: body.get('schematicName'), description: body.get('description'), tag_ids: JSON.parse(body.get('tag_ids')), __v: records[id].__v + 1 };
    if (body.has('expectedCollectionIds')) memberships[id] = JSON.parse(body.get('updatedCollections')).map(item => member);
    return response({ schematic_id: id, name: next.name, description: next.description, tags: next.tags, tag_ids: next.tag_ids, version: next.__v, currentCollections: memberships[id] });
  };
});
test('drafts persist across selection/close and Finish PATCHes only dirty existing records', async () => {
  await hydrate(asset); await hydrate('second');
  review.editReviewItem(asset, { description: '' });
  review.selectReviewItem('batch', 'second'); queue.setState({ reviewId: null }); queue.setState({ reviewId: 'batch' });
  assert.equal(state().items[asset].draft.description, '');
  assert.equal(calls.filter(call => call.method !== 'GET').length, 0);
  await finish();
  const writes = calls.filter(call => call.method === 'PATCH');
  assert.equal(writes.length, 1); assert.equal(writes[0].body.get('schematicName'), 'Name &amp; arch');
  assert.equal(writes[0].body.get('expectedVersion'), '0'); assert.equal(writes[0].body.has('updatedCollections'), false);
  assert.equal(records[asset].__v, 1); assert.deepEqual(queue.getState().batches, []); assert.deepEqual(state().items, {});
  assert.equal(globalThis.__barriers, 0);
});
test('validation prevents every write, deletion skips PATCH and sends its expected version', async () => {
  await hydrate(asset); await hydrate('second'); review.editReviewItem(asset, { name: '' });
  assert.match(review.prepareReviewFinish('batch').error, /Name/); await finish();
  assert.equal(calls.filter(call => call.method !== 'GET').length, 0);
  review.editReviewItem(asset, { name: 'Edited' }); review.toggleReviewDelete(asset);
  assert.equal(calls.filter(call => call.method === 'DELETE').length, 0);
  await finish();
  const writes = calls.filter(call => call.method !== 'GET'); assert.equal(writes.length, 1); assert.equal(writes[0].method, 'DELETE');
  assert.deepEqual(JSON.parse(writes[0].body), { expectedVersion: 0 }); assert.equal(records[asset], undefined); assert.deepEqual(queue.getState().jobs, []);
});
test('lost PATCH response is reconciled without another write', async () => {
  await hydrate(asset); review.editReviewItem(asset, { name: 'Recovered' });
  const fetch = globalThis.__reviewFetch;
  globalThis.__reviewFetch = async (...args) => { const result = await fetch(...args); return args[1] === 'PATCH' ? response({ code: 'SCHEMATIC_SAVE_UNCERTAIN' }, 503) : result; };
  await finish(); assert.equal(calls.filter(call => call.method === 'PATCH').length, 1);
  assert.equal(records[asset].name, 'Recovered'); assert.equal(state().commit.failed, 0); assert.deepEqual(queue.getState().batches, []);
});
test('unknown old-state read keeps the original guard for explicit Finish retry', async () => {
  await hydrate(asset); review.editReviewItem(asset, { description: 'Desired' });
  const fetch = globalThis.__reviewFetch; let lose = true;
  globalThis.__reviewFetch = async (...args) => {
    if (args[1] === 'PATCH' && lose) { args[5].onStarted(); calls.push({ method: 'PATCH', body: args[2] }); return response({ code: 'SCHEMATIC_SAVE_UNCERTAIN' }, 503); }
    return fetch(...args);
  };
  await finish(); assert.equal(state().items[asset].outcome, 'unknown'); assert.equal(state().items[asset].intent.expectedVersion, 0);
  assert.equal(review.discardReviewChanges('batch'), false);
  lose = false; await finish();
  assert.deepEqual(calls.filter(call => call.method === 'PATCH').map(call => call.body.get('expectedVersion')), ['0', '0']);
  assert.equal(records[asset].__v, 1);
});
test('partial Finish retains only failed intents; successful rows never repeat', async () => {
  await hydrate(asset); await hydrate('second'); review.editReviewItem(asset, { description: 'First' }); review.editReviewItem('second', { name: 'Second' });
  const fetch = globalThis.__reviewFetch; let reject = true;
  globalThis.__reviewFetch = async (...args) => args[1] === 'PATCH' && args[0].endsWith('/second') && reject
    ? response({ code: 'TAG_REQUIRED', message: 'Choose tags' }, 400) : fetch(...args);
  await finish(); assert.equal(state().commit.failed, 1); assert.equal(review.reviewDirty(state().items[asset]), false); assert.equal(review.reviewDirty(state().items.second), true);
  reject = false; await finish(); assert.equal(calls.filter(call => call.method === 'PATCH' && call.path.endsWith('/' + asset)).length, 1);
});
test('membership drafts include a complete expected set/delta; failed membership read cannot clear links', async () => {
  await hydrate(asset); review.editReviewItem(asset, { collections: [member] }); await finish();
  const body = calls.find(call => call.method === 'PATCH').body;
  assert.deepEqual(JSON.parse(body.get('expectedCollectionIds')), []);
  assert.deepEqual(JSON.parse(body.get('updatedCollections')), [{ collection_id: folder }]);
  assert.deepEqual(JSON.parse(body.get('removedCollections')), []);
});
test('old API and role-only permission do not enable review writes', async () => {
  await hydrate(asset); review.editReviewItem(asset, { description: 'Changed' }); queue.setState({ reviewContract: 0 });
  assert.match(review.prepareReviewFinish('batch').error, /backend/); await finish();
  queue.setState({ reviewContract: 1 }); globalThis.__reviewUser.setState({ activeUser: { role: 'owner', permissions: {} } });
  assert.match(review.prepareReviewFinish('batch').error, /permission/); assert.equal(calls.filter(call => call.method !== 'GET').length, 0);
});
test('closing/switching review during Finish preserves new review and prevents a duplicate commit', async () => {
  await hydrate(asset); review.editReviewItem(asset, { description: 'Changed' });
  const fetch = globalThis.__reviewFetch; let release;
  globalThis.__reviewFetch = async (...args) => { if (args[1] === 'PATCH') await new Promise(resolve => { release = resolve; }); return fetch(...args); };
  const finishing = finish(); await tick(); assert.equal(queue.getState().committingBatchId, 'batch');
  queue.setState({ reviewId: 'new-batch' }); await finish(); release(); await finishing;
  assert.equal(queue.getState().reviewId, 'new-batch'); assert.equal(calls.filter(call => call.method === 'PATCH').length, 1);
});
test('scope invalidation during pending Finish drops old drafts and ignores late completion', async () => {
  await hydrate(asset); review.editReviewItem(asset, { description: 'Changed' });
  let release; const fetch = globalThis.__reviewFetch;
  globalThis.__reviewFetch = async (...args) => { if (args[1] === 'PATCH') await new Promise(resolve => { release = resolve; }); return fetch(...args); };
  const pending = finish(); await tick(); queue.setState({ version: ++serial, jobs: [], batches: [], committingBatchId: null }); release(); await pending;
  assert.deepEqual(state().items, {}); assert.equal(state().commit, null); assert.equal(globalThis.__barriers, 0);
});
test('late membership hydration preserves typing performed while loading', async () => {
  await hydrate(asset);
  review.useUploadReviewStore.setState(current => ({ items: { ...current.items, [asset]: { ...current.items[asset], membershipError: 'Try again' } } }));
  const fetch = globalThis.__reviewFetch; let release;
  globalThis.__reviewFetch = async (...args) => { if (args[0].endsWith('/collections')) await new Promise(resolve => { release = resolve; }); return fetch(...args); };
  const pending = hydrate(asset); await tick(); review.editReviewItem(asset, { name: 'Typed during load' }); release(); await pending;
  assert.equal(state().items[asset].draft.name, 'Typed during load');
});
test('conflict comparison and explicit reapply preserve untouched current fields', async () => {
  await hydrate(asset); review.editReviewItem(asset, { name: 'My rename' });
  records[asset] = { ...records[asset], description: 'Someone else changed this', __v: 1 };
  await review.loadReviewItem(asset, new AbortController().signal, 'compare');
  assert.equal(state().items[asset].draft.name, 'My rename');
  review.resolveReviewConflict(asset, true);
  assert.equal(state().items[asset].draft.description, 'Someone else changed this'); assert.equal(records[asset].__v, 1);
  await finish(); assert.equal(records[asset].name, 'My rename'); assert.equal(records[asset].description, 'Someone else changed this');
});
test('discarding an unavailable item leaves other drafts untouched', async () => {
  await hydrate(asset); await hydrate('second'); review.editReviewItem(asset, { name: 'First edit' }); review.editReviewItem('second', { description: 'Keep me' });
  review.discardReviewItem(asset);
  assert.equal(review.reviewDirty(state().items[asset]), false); assert.equal(state().items.second.draft.description, 'Keep me');
});
test('Finish clears acknowledged results including failed uploads but preserves other batches', async () => {
  queue.setState({ jobs: [job(asset), { ...job('second', 'other'), status: 'failed' }], batches: [{ id: 'batch' }, { id: 'other' }] });
  await finish();
  assert.deepEqual(queue.getState().batches.map(batch => batch.id), ['other']);
  assert.equal(queue.getState().jobs.length, 1);
  await review.finishReview('other', review.prepareReviewFinish('other').revision);
  assert.deepEqual(queue.getState().batches, []); assert.deepEqual(queue.getState().jobs, []);
});
