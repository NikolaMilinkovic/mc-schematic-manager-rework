import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';
const compiled = ts.transpileModule(await readFile(new URL('../src/lib/uploadWorkspaceRefresh.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023 } }).outputText;
let coordinator, reads, forgotten, serial = 0;
beforeEach(async () => {
  reads = []; forgotten = [];
  globalThis.HTMLElement = class {};
  globalThis.document = { querySelector: () => null, activeElement: null };
  globalThis.window = new EventTarget(); window.location = { pathname: '/library/favorites' };
  globalThis.__refreshUser = createStore(() => ({ sessionEpoch: 1, activeUser: { _id: 'owner' } }));
  const row = { _id: 'asset', name: 'Old', description: 'Before', tags: ['Building'], tag_ids: ['tag'], is_favorite: true, retrieval_count: 7 };
  globalThis.__refreshRoot = createStore((set, get) => ({ active: true, view: 'favorites', isLoading: false, schematics: [row], totalCount: 1,
    updateSchematicLocal: (id, fields) => set({ schematics: get().schematics.map(row => row._id === id ? { ...row, ...fields } : row) }),
    removeSchematicLocal: id => set({ schematics: get().schematics.filter(row => row._id !== id), totalCount: get().totalCount - 1 }),
    fetchSchematics: async (...args) => { reads.push({ view: get().view, args }); return false; },
  }));
  globalThis.__refreshCollections = createStore(() => ({ isDetailLoading: false, activeCollection: null, activeCollectionTotalCount: 0 }));
  globalThis.__refreshLibrary = createStore(() => ({ studioId: 'studio', isLoading: false, fetchTree: async () => true }));
  globalThis.__refreshPersonal = { getState: () => ({ forget: ids => forgotten.push(...ids) }) };
  const source = compiled
    .replace(/import \{ useSchematicsStore \}[^;]+;/, 'const useSchematicsStore = globalThis.__refreshRoot;')
    .replace(/import \{ useCollectionsStore \}[^;]+;/, 'const useCollectionsStore = globalThis.__refreshCollections;')
    .replace(/import \{ useLibraryStore \}[^;]+;/, 'const useLibraryStore = globalThis.__refreshLibrary;')
    .replace(/import \{ useUserStore \}[^;]+;/, 'const useUserStore = globalThis.__refreshUser;')
    .replace(/import \{ useSchematicPersonalStore \}[^;]+;/, 'const useSchematicPersonalStore = globalThis.__refreshPersonal;');
  coordinator = await import('data:text/javascript;base64,' + Buffer.from(source + '\n// instance ' + ++serial).toString('base64'));
});
test('review edit waits for copy, then merges canonical fields without losing personal data even if listing read fails', async () => {
  const endCopy = coordinator.beginUploadAwareCopy();
  coordinator.markReviewMutationDirty(undefined, { _id: 'asset', name: 'Saved', description: '', tags: ['House'], tag_ids: ['other'] });
  await coordinator.refreshUploadsIfSafe(); assert.equal(reads.length, 0); assert.equal(globalThis.__refreshRoot.getState().schematics[0].name, 'Old');
  endCopy(); await coordinator.refreshUploadsIfSafe();
  assert.equal(reads.length, 1); assert.equal(reads[0].view, 'favorites');
  const row = globalThis.__refreshRoot.getState().schematics[0];
  assert.equal(row.name, 'Saved'); assert.equal(row.description, ''); assert.equal(row.is_favorite, true); assert.equal(row.retrieval_count, 7);
});
test('confirmed deletion waits for dialog safety, removes personal metadata and refreshes ranked view', async () => {
  globalThis.document.querySelector = () => ({});
  coordinator.markReviewMutationDirty('asset'); await coordinator.refreshUploadsIfSafe(); assert.equal(forgotten.length, 0);
  globalThis.document.querySelector = () => null;
  await coordinator.refreshUploadsIfSafe(); assert.deepEqual(forgotten, ['asset']); assert.equal(globalThis.__refreshRoot.getState().schematics.length, 0); assert.equal(reads[0].view, 'favorites');
});
test('scope invalidation drops pending canonical changes rather than installing them in a replacement session', async () => {
  await coordinator.refreshUploadsIfSafe();
  coordinator.markReviewMutationDirty(undefined, { _id: 'asset', name: 'Old scope', tags: [], tag_ids: [] });
  window.dispatchEvent(new Event('upload-operations-invalidated'));
  globalThis.__refreshUser.setState({ sessionEpoch: 2 });
  await coordinator.refreshUploadsIfSafe(); assert.equal(reads.length, 0); assert.equal(globalThis.__refreshRoot.getState().schematics[0].name, 'Old');
});
