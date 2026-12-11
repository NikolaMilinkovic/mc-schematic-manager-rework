import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
const url = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
globalThis.__queueUser = createStore(() => ({ activeUser: null, sessionEpoch: 0 }));
globalThis.__queueCredential = 'initial';
globalThis.__queueLibrary = createStore(() => ({ studioId: 'studio' }));
const source = compile(await readFile(new URL('../src/store/upload_queue_store.ts', import.meta.url), 'utf8'))
  .replace("from 'zustand'", `from ${JSON.stringify(import.meta.resolve('zustand'))}`)
  .replace("import { getAuthCredential } from '../lib/auth';", 'const getAuthCredential = () => globalThis.__queueCredential;')
  .replace("import { useLibraryStore } from './library_store';", 'const useLibraryStore = globalThis.__queueLibrary;')
  .replace("import { useUserStore } from './user_store';", 'const useUserStore = globalThis.__queueUser;')
  .replace("import { popupMessage } from '../lib/popupMessage';", 'const popupMessage = () => {};');
const queue = await import(url(source));
const state = () => queue.useUploadQueueStore.getState();
const files = (...names) => names.map(name => new File(['schematic'], name));
let serial = 0;
beforeEach(() => {
  globalThis.__queueCredential = `credential-${++serial}`;
  globalThis.__queueUser.setState({ activeUser: { _id: 'owner', role: 'owner', permissions: { schematic: { edit_schematic: true } } }, sessionEpoch: serial });
  queue.synchronizeUploadScope();
});
test('global FIFO, atomic claims and immutable destinations across batches', () => {
  const collections = [{ collection_id: 'forest', collection_name: 'Forest' }];
  assert.ok(queue.enqueueUploadBatch(files('one.schem', 'two.schem'), collections));
  collections[0].collection_id = 'changed';
  queue.enqueueUploadBatch(files('three.schem'), []);
  assert.equal(state().batches[0].collections[0].collection_id, 'forest');
  const first = queue.claimUpload();
  assert.equal(first.filename, 'one.schem');
  assert.equal(queue.claimUpload(), null);
  assert.equal(queue.startUploadExecution(first.id, first.attempt), true);
  assert.equal(queue.startUploadExecution(first.id, first.attempt), false);
  queue.finishUpload(first.id, first.attempt, { schematic: { _id: 'saved' } });
  assert.equal(queue.claimUpload().filename, 'two.schem');
});
test('project destination stays captured across later batches and navigation', () => {
  const project = 'a'.repeat(24);
  queue.enqueueUploadBatch(files('project.schem'), [], project);
  queue.enqueueUploadBatch(files('independent.schem'), [], null);
  queue.enqueueUploadBatch(files('legacy.schem'), []);
  const batches = state().batches;
  assert.equal(batches[0].projectId, project);
  assert.equal(batches[1].projectId, null);
  assert.equal(Object.hasOwn(batches[2], 'projectId'), false);
  const active = queue.claimUpload();
  assert.equal(state().batches.find(batch => batch.id === active.batchId).projectId, project);
  queue.finishUpload(active.id, active.attempt, { error: 'temporary', retryAfterMs: -1 });
  queue.claimUpload();
  assert.equal(state().batches[0].projectId, project);
});
test('one retry, stale callback rejection and terminal resource cleanup', () => {
  queue.enqueueUploadBatch(files('one.schem', 'later.schem'), []);
  const first = queue.claimUpload();
  queue.finishUpload(first.id, 1, { error: 'Failure', retryAfterMs: -1 });
  const retry = queue.claimUpload();
  assert.equal(retry.attempt, 2);
  queue.finishUpload(first.id, 1, { schematic: { _id: 'stale' } });
  assert.equal(state().activeId, first.id);
  queue.finishUpload(first.id, 2, { error: 'Permanent failure' });
  assert.equal(state().jobs[0].status, 'failed');
  assert.equal(queue.uploadRuntime(first.id), undefined);
  assert.equal(queue.claimUpload().filename, 'later.schem');
});
test('lost save outcome remains unconfirmed after failed duplicate retry', () => {
  queue.enqueueUploadBatch(files('uncertain.schem'), []);
  const first = queue.claimUpload();
  queue.finishUpload(first.id, 1, { error: 'Network lost', unconfirmed: true, retryAfterMs: -1 });
  queue.claimUpload();
  queue.finishUpload(first.id, 2, { error: 'Already exists' });
  assert.equal(state().jobs[0].status, 'unconfirmed');
  assert.equal(queue.uploadCounts(state().jobs).unconfirmed, 1);
  assert.equal(queue.uploadCounts(state().jobs).failed, 0);
});
test('confirmed duplicates skip retry, release their file and continue the queue', () => {
  queue.enqueueUploadBatch(files('duplicate.schem', 'next.schem'), []);
  const first = queue.claimUpload();
  queue.finishUpload(first.id, 1, { error: 'This schematic already exists in this studio.', retryable: false });
  assert.equal(state().jobs[0].status, 'failed');
  assert.equal(state().jobs[0].attempt, 1);
  assert.equal(queue.uploadRuntime(first.id), undefined);
  assert.equal(queue.claimUpload().filename, 'next.schem');
});
test('stop finishes active file, cancels snapshot pending IDs and permits later enqueue', () => {
  queue.enqueueUploadBatch(files('active.schem', 'old-pending.schem'), []);
  const active = queue.claimUpload();
  queue.stopPendingUploads();
  queue.enqueueUploadBatch(files('new.schem'), []);
  queue.finishUpload(active.id, 1, { schematic: { _id: 'saved' } });
  assert.equal(state().jobs[0].status, 'uploaded');
  assert.equal(state().jobs[1].status, 'canceled');
  assert.equal(queue.claimUpload().filename, 'new.schem');
});
test('logout intent and cookie-only replacement invalidate old callbacks and records', () => {
  queue.enqueueUploadBatch(files('secret.schem'), []);
  const active = queue.claimUpload();
  const controller = queue.uploadRuntime(active.id).controller;
  queue.invalidateUploadQueue();
  assert.ok(controller.signal.aborted);
  assert.equal(queue.enqueueUploadBatch(files('blocked.schem'), []), false);
  queue.finishUpload(active.id, 1, { schematic: { _id: 'late' } });
  assert.deepEqual(state().jobs, []);
  globalThis.__queueCredential = 'replacement';
  assert.ok(queue.enqueueUploadBatch(files('new.schem'), []));
  assert.equal(state().jobs.length, 1);
});
test('dismissal frees only completed batch records; closing presentation has no runtime effect', () => {
  queue.enqueueUploadBatch(files('one.schem'), []);
  const active = queue.claimUpload();
  queue.useUploadQueueStore.setState({ panelOpen: true });
  queue.useUploadQueueStore.setState({ panelOpen: false });
  queue.dismissUploadBatch(active.batchId);
  assert.ok(queue.uploadRuntime(active.id));
  queue.finishUpload(active.id, 1, { schematic: { _id: 'saved' } });
  queue.dismissUploadBatch(active.batchId);
  assert.deepEqual(state().jobs, []);
});
test('over-capacity enqueue is atomic and never discards accepted work', () => {
  queue.enqueueUploadBatch(files('accepted.schem'), []);
  assert.equal(queue.enqueueUploadBatch(Array.from({ length: 200 }, () => new File(['x'], 'new.schem')), []), false);
  assert.equal(state().jobs.length, 1);
});

const gate = await import(url(compile(await readFile(new URL('../src/lib/schematicOperationGate.ts', import.meta.url), 'utf8'))));
test('foreground operations take next permit, waiting aborts cleanly, and no overlap occurs', async () => {
  let release;
  const order = [];
  const first = gate.withSchematicOperation(async () => { order.push('active'); await new Promise(resolve => { release = resolve; }); }, { background: true });
  await Promise.resolve(); await Promise.resolve();
  const background = gate.withSchematicOperation(async () => order.push('background'), { background: true });
  const controller = new AbortController();
  const aborted = gate.withSchematicOperation(async () => order.push('must-not-start'), { signal: controller.signal });
  const rejected = assert.rejects(aborted);
  const foreground = gate.withSchematicOperation(async () => order.push('edit'));
  controller.abort(); release();
  await Promise.all([first, background, foreground, rejected]);
  assert.deepEqual(order, ['active', 'edit', 'background']);
});
test('Retry-After accepts long delays and dates without shortening server advice', () => {
  assert.equal(gate.retryAfterMs('120'), 120000);
  assert.ok(gate.retryAfterMs(new Date(Date.now() + 90000).toUTCString()) >= 88000);
});
test('generation cooldown does not block a foreground edit permit', async () => {
  gate.deferSchematicOperations(60000, 'generation');
  let edited = false;
  await gate.withSchematicOperation(async () => { edited = true; }, { kind: 'write' });
  assert.equal(edited, true);
});

test('studio replacement clears old files and retained summaries', () => {
  queue.enqueueUploadBatch(files('old-studio.schem'), []);
  const active = queue.claimUpload();
  const controller = queue.uploadRuntime(active.id).controller;
  globalThis.__queueLibrary.setState({ studioId: 'different-studio' });
  assert.ok(controller.signal.aborted);
  assert.deepEqual(state().jobs, []);
});

test('manual retry appends behind new batches, has one attempt and rejects old callbacks', async () => {
  queue.enqueueUploadBatch(files('old.schem'), []);
  const old = queue.claimUpload();
  queue.finishUpload(old.id, 1, { error: 'Retry me', retryAfterMs: -1 });
  queue.claimUpload(); queue.finishUpload(old.id, 2, { error: 'Failed again', retryAfterMs: -1 });
  queue.enqueueUploadBatch(files('new.schem'), []);
  assert.equal(await queue.retryUploadJob(old.id), null);
  const next = queue.claimUpload(); assert.equal(next.filename, 'new.schem');
  queue.finishUpload(next.id, next.attempt, { schematic: { _id: 'saved-new' } });
  const manual = queue.claimUpload(); assert.equal(manual.id, old.id); assert.equal(manual.attempt, 3);
  queue.finishUpload(old.id, 1, { schematic: { _id: 'stale' } }); assert.equal(state().activeId, old.id);
  queue.finishUpload(old.id, 3, { error: 'Manual failed', retryAfterMs: -1 });
  assert.equal(state().jobs[0].status, 'failed'); assert.equal(queue.claimUpload(), null);
  assert.equal(state().work.filter(work => work.cycle === state().cycle).length, 2);
});
test('retained source fingerprint rejects different bytes and permits the original after Finish release', async () => {
  const original = new File(['original bytes'], 'same.schem');
  queue.enqueueUploadBatch([original], []); const job = queue.claimUpload();
  await queue.fingerprintUpload(job.id, 1);
  queue.finishUpload(job.id, 1, { error: 'Failed', retryAfterMs: -1 }); queue.claimUpload(); queue.finishUpload(job.id, 2, { error: 'Failed again', retryAfterMs: -1 });
  assert.equal(queue.hasUploadSource(job.id), true); queue.releaseUploadSources(job.batchId); assert.equal(queue.hasUploadSource(job.id), false);
  assert.match(await queue.retryUploadJob(job.id, new File(['different data'], 'same.schem')), /different file/);
  assert.equal(await queue.retryUploadJob(job.id, original), null);
});
test('stopped sources remain explicitly retryable and old stop flags cannot cancel a manual retry', async () => {
  queue.enqueueUploadBatch(files('stopped.schem'), []); const id = state().jobs[0].id;
  queue.stopPendingUploads(); assert.equal(queue.hasUploadSource(id), true);
  assert.equal(await queue.retryUploadJob(id), null); const manual = queue.claimUpload(); assert.equal(manual.filename, 'stopped.schem'); assert.equal(manual.stopRequested, false);
  queue.finishUpload(id, manual.attempt, { schematic: { _id: 'saved' } }); assert.equal(state().jobs[0].status, 'uploaded');
});
test('manual retry retains the provider deadline and cannot claim before it', async () => {
  queue.enqueueUploadBatch(files('limited.schem'), []); const job = queue.claimUpload();
  queue.finishUpload(job.id, 1, { error: 'Limited', retryAfterMs: -1 }); queue.claimUpload(); queue.finishUpload(job.id, 2, { error: 'Still limited', retryAfterMs: 60000 });
  assert.equal(await queue.retryUploadJob(job.id), null); assert.equal(queue.claimUpload(), null); assert.ok(state().jobs[0].retryAt > Date.now());
});
