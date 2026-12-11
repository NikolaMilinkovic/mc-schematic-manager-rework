import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = ts.transpileModule(await readFile(new URL('../src/lib/schematicBatchUpload.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
  .replace(/import \{ waitForUploadVisibility \} from \"[^\"]+\";/, 'const waitForUploadVisibility = async () => {};')
  .replace(/import \{ retryAfterMs \} from \"[^\"]+\";/, 'const retryAfterMs = (value, fallback) => value ? Number(value) * 1000 : fallback;')
  .replace('import customFetch from "./custom_fetch";', 'const customFetch = (...args) => globalThis.__batchFetch(...args);')
  .replace('import { encodeToBlurHash } from "./imageUtils";', 'const encodeToBlurHash = async () => ({ blurHash: "hash", width: 16, height: 16 });')
  .replace(/import \{ schematicWriteError[^;]*;/, 'const schematicWriteError = (data, fallback) => data?.message || fallback;')
  .replace('import { useTagsStore } from "../store/tags_store";', 'const useTagsStore = { getState: () => ({ hasLoaded: true, tags: [{ _id: "tag", name: "Building" }] }) };');
const { uploadBatchItem } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
globalThis.FileReader = class {
  readAsDataURL(blob) {
    blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onload?.(); }, error => this.onerror?.(error));
  }
};
const file = new File(['schematic bytes'], 'building.schem');
const details = { name: 'Building', description: 'A stone building.', tag_ids: ['tag'] };
const signal = () => new AbortController().signal;
const collection = [{ collection_id: 'collection', collection_name: 'Forest' }];
let calls, captures;
const preview = {
  captureViews: async () => { captures++; return [1, 2, 3].map(() => new Blob(['view'], { type: 'image/jpeg' })); },
  captureImage: async () => new File(['thumbnail'], 'preview.png', { type: 'image/png' }),
};
beforeEach(() => {
  calls = []; captures = 0;
  globalThis.__batchFetch = async (path, method, body) => {
    calls.push({ path, method, body });
    return path.endsWith('generate-metadata') ? { status: 200, data: details } : { status: 201, data: { schematic_id: 'saved' } };
  };
});
test('batch sends existing upload fields and preserves explicit collection assignment', async () => {
  const result = await uploadBatchItem(file, preview, collection, signal(), () => {});
  assert.equal(result.schematic._id, 'saved');
  assert.equal(calls.length, 2);
  const form = calls[1].body;
  assert.equal(form.get('schematicFile').name, file.name);
  assert.equal(form.get('collectionsList'), JSON.stringify(collection));
  assert.equal(form.get('tag_ids'), '["tag"]');
  assert.equal(form.get('description'), details.description);
  assert.equal(result.schematic.image, undefined, 'Do not retain full thumbnail bytes in completed queue records');
});
for (const projectId of ['a'.repeat(24), null]) {
  test(`batch captures explicit project destination: ${projectId}`, async () => {
    const result = await uploadBatchItem(file, preview, [], signal(), () => {}, undefined, undefined, projectId);
    assert.equal(calls[1].body.get('project_id'), projectId ?? 'null');
    assert.equal(calls[1].body.get('collectionsList'), '[]');
    assert.equal(result.schematic.project_id, projectId);
    assert.equal(result.schematic.__v, 0);
  });
}
test('save retry reuses prepared form without another AI request or capture', async () => {
  const original = globalThis.__batchFetch;
  let fail = true;
  globalThis.__batchFetch = async (...args) => args[0] === '/schematics/upload' && fail
    ? { status: 500, data: { message: 'Failed save' } } : original(...args);
  let prepared;
  await assert.rejects(uploadBatchItem(file, preview, collection, signal(), () => {}), error => {
    prepared = error.prepared; return Boolean(prepared);
  });
  fail = false;
  const result = await uploadBatchItem(file, preview, collection, signal(), () => {}, undefined, prepared);
  assert.equal(result.schematic._id, 'saved');
  assert.equal(captures, 1);
  assert.equal(calls.filter(call => call.path.endsWith('generate-metadata')).length, 1);
});
test('known uncertain save is read before retry and recovered without duplicate POST', async () => {
  globalThis.__batchFetch = async (path, method) => {
    assert.equal(path, '/schematics/known'); assert.equal(method, 'GET');
    return { status: 200, data: { _id: 'known', name: 'Already saved' } };
  };
  const result = await uploadBatchItem(file, preview, collection, signal(), () => {}, 'known');
  assert.equal(result.schematic._id, 'known'); assert.equal(captures, 0);
  assert.ok(result.warnings.length);
});
test('unresolved prior save never blindly repeats upload', async () => {
  globalThis.__batchFetch = async () => ({ status: 503, data: {} });
  await assert.rejects(uploadBatchItem(file, preview, collection, signal(), () => {}, 'known'), /confirm the previous save/);
  assert.equal(captures, 0);
});
test('rate-limited generation carries Retry-After for the one allowed retry', async () => {
  globalThis.__batchFetch = async () => ({ status: 429, data: { message: 'Generation busy' }, headers: new Headers({ 'Retry-After': '12' }) });
  await assert.rejects(uploadBatchItem(file, preview, [], signal(), () => {}), error => error.retryAfterMs === 12000);
});
test('provider rate limit mapped to 503 preserves its longer retry delay', async () => {
  globalThis.__batchFetch = async () => ({ status: 503, data: { message: 'OpenAI rate limit reached.' }, headers: new Headers({ 'Retry-After': '90' }) });
  await assert.rejects(uploadBatchItem(file, preview, [], signal(), () => {}), error => error.retryAfterMs === 90000);
});
test('confirmed duplicate is terminal without marking the save uncertain', async () => {
  const original = globalThis.__batchFetch;
  globalThis.__batchFetch = async (...args) => args[0] === '/schematics/upload'
    ? { status: 400, data: { code: 'SCHEMATIC_DUPLICATE', message: 'This schematic already exists in this studio.' } }
    : original(...args);
  await assert.rejects(uploadBatchItem(file, preview, [], signal(), () => {}), error => {
    assert.equal(error.retryable, false);
    assert.equal(error.unconfirmed, false);
    assert.match(error.message, /already exists/);
    return true;
  });
});
for (const invalid of [{ ...details, name: '' }, { ...details, tag_ids: [] }, { ...details, tag_ids: ['missing'] }]) {
  test(`unusable AI details do not submit a file: ${JSON.stringify(invalid)}`, async () => {
    let requests = 0;
    globalThis.__batchFetch = async () => { requests++; return { status: 200, data: invalid }; };
    await assert.rejects(uploadBatchItem(file, preview, [], signal(), () => {}));
    assert.equal(requests, 1);
  });
}
test('aborted session cannot generate or upload', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(uploadBatchItem(file, preview, [], controller.signal, () => {}));
  assert.deepEqual(calls, []); assert.equal(captures, 0);
});
