import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import { createStore } from 'zustand/vanilla';
import { resolveMembershipImports } from './personal-store-stub.mjs';
import {
  emptySelection,
  addSelectionPage,
  selectSchematic,
  frozenSelection,
  currentDialog,
  currentDrop,
  frozenDragSelection,
} from "../src/pages/browse_schematics/components/selectionState.ts";

const item = (id) => ({ _id: String(id), name: `Item ${id}` });
test("Select checks once; toggling last item automatically exits selection mode", () => {
  let state = selectSchematic(emptySelection("scope"), item(1), false);
  state = selectSchematic(state, item(1), false);
  assert.equal(state.items.size, 1);
  assert.equal(state.active, true);
  state = selectSchematic(state, item(1), true);
  assert.equal(state.items.size, 0);
  assert.equal(state.active, false);
});
test("500-item cap rejects page additions atomically but always allows deselection", () => {
  let state = emptySelection("scope");
  state.items = addSelectionPage(
    state.items,
    Array.from({ length: 499 }, (_, i) => item(i)),
  );
  assert.equal(addSelectionPage(state.items, [item(499), item(500)]), null);
  assert.equal(state.items.size, 499);
  state = selectSchematic(state, item(499), true);
  assert.equal(state.items.size, 500);
  assert.equal(selectSchematic(state, item(500), true), state);
  state = selectSchematic(state, item(0), true);
  state = selectSchematic(state, item(500), true);
  assert.equal(state.items.size, 500);
  assert.ok(state.items.has("500"));
});
test("off-page IDs survive adding a new page and frozen confirmation targets never drift", () => {
  let state = selectSchematic(emptySelection("scope"), item("off-page"), false);
  const dialog = frozenSelection(state, "move", "source", "Source");
  state = { ...state, dialog };
  state = {
    ...state,
    items: addSelectionPage(state.items, [item("page-two")]),
  };
  assert.deepEqual([...state.items.keys()], ["off-page", "page-two"]);
  assert.deepEqual(dialog.ids, ["off-page"]);
  assert.equal(currentDialog(state, dialog, false), true);
  assert.equal(currentDialog(state, dialog, true), false);
  assert.equal(currentDialog({ ...state, dialog: null }, dialog, false), false);
  assert.equal(
    currentDialog(
      { ...state, generation: state.generation + 1 },
      dialog,
      false,
    ),
    false,
  );
  assert.equal(
    currentDialog({ ...state, scope: "other" }, dialog, false),
    false,
  );
});
test("dialog, busy and unknown states cannot change selected IDs", () => {
  const state = selectSchematic(emptySelection("scope"), item(1), false);
  for (const locked of [
    { ...state, dialog: frozenSelection(state, "delete") },
    { ...state, busy: true },
    { ...state, unknown: true },
  ]) {
    assert.equal(selectSchematic(locked, item(2), true), locked);
  }
});

test("drops freeze the whole selection and reject same-folder, stale or locked selection", () => {
  const state = {
    ...emptySelection("collection"),
    items: new Map([["1", item(1)], ["off-page", item("off-page")]]),
  };
  const snapshot = frozenSelection(state, "move", "source");
  assert.equal(currentDrop(state, snapshot, false, "destination"), true);
  assert.equal(currentDrop(state, snapshot, false, "source"), false);
  assert.equal(currentDrop(state, snapshot, false, ""), false);
  assert.equal(currentDrop(state, snapshot, true, "destination"), false);
  for (const changed of [
    { ...state, scope: "other" },
    { ...state, generation: 1 },
    { ...state, busy: true },
    { ...state, unknown: true },
    { ...state, dialog: snapshot },
    { ...state, items: new Map([["1", item(1)]]) },
    { ...state, items: new Map([["1", item(1)], ["2", item(2)]]) },
  ]) assert.equal(currentDrop(changed, snapshot, false, "destination"), false);
  assert.equal(currentDrop(state, frozenSelection(state, "delete"), false, "destination"), false);
  assert.equal(currentDrop(state, frozenSelection(state, "add"), false, "destination"), true);
});

test("dragging unselected items freezes just that item without changing existing selection", () => {
  const empty = emptySelection("scope");
  const single = frozenDragSelection(empty, "single", "source");
  assert.deepEqual(single.ids, ["single"]);
  assert.equal(currentDrop(empty, single, false, "target"), true);
  const state = selectSchematic(empty, item("other"), false);
  const snapshot = frozenDragSelection(state, "single", "source");
  assert.deepEqual(snapshot.ids, ["single"]);
  assert.deepEqual(snapshot.selectionIds, ["other"]);
  assert.equal(currentDrop(state, snapshot, false, "target"), true);
  assert.equal(currentDrop(selectSchematic(state, item("new"), false), snapshot, false, "target"), false);
  assert.deepEqual(frozenDragSelection(state, "other", "source").ids, ["other"]);
});


const compile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2023,
    },
  }).outputText;
let source = compile(
  await readFile(
    new URL("../src/lib/schematicBulkActions.ts", import.meta.url),
    "utf8",
  ),
)
  .replace(
    'import customFetch from "./custom_fetch";',
    "const customFetch = (...args) => globalThis.__selectionFetch(...args);",
  )
  .replace(
    'import { useSchematicsStore } from "../store/schematic_store";',
    "const useSchematicsStore = globalThis.__selectionRoot;",
  )
  .replace(
    'import { useCollectionsStore } from "../store/collections_store";',
    "const useCollectionsStore = globalThis.__selectionCollections;",
  )
  .replace(
    /import\s+\{[^}]+\}\s+from "\.\.\/store\/library_store";/,
    "const libraryAccountKey = () => globalThis.__selectionAccount; const useLibraryStore = { getState: () => ({ fetchTree: async () => true }) };",
  );
globalThis.__selectionRoot = createStore(() => ({}));
globalThis.__selectionCollections = createStore(() => ({}));
source = resolveMembershipImports(source).replace(/import \{[^}]*\} from "\.\.\/store\/schematic_personal_store";/,
  'const capturePersonalRead = () => ({ session: null }); const personalReadScopeCurrent = () => true; const personalSessionCurrent = () => true; const useSchematicPersonalStore = { getState: () => ({ forget() {} }) };');
const { runSchematicBulkAction, downloadSchematicArchive } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`
);
let serial = 0,
  calls,
  links;
beforeEach(() => {
  globalThis.__selectionRoot.setState({ active: false, schematics: [], selectedCollectionIds: [], totalCount: 0 });
  globalThis.__selectionCollections.setState({ activeCollection: null, activeCollectionPage: 1, activeCollectionSearchTerm: '', activeCollectionTotalCount: 0 });
  globalThis.__selectionAccount = `account-${++serial}`;
  calls = [];
  links = [];
  globalThis.__selectionFetch = async (...args) => {
    calls.push(args);
    return {
      status: 200,
      data: {
        outcome: "committed",
        succeededIds: ["1"],
        failed: [],
        unknownIds: [],
        warnings: [],
        message: "Saved.",
      },
    };
  };
});
test("move sends source/destination and the entire selected batch to the atomic endpoint", async () => {
  const state = {
    ...emptySelection("scope"),
    items: new Map([["1", item(1)], ["off-page", item("off-page")]]),
  };
  globalThis.__selectionFetch = async (...args) => {
    calls.push(args);
    return { status: 200, data: {
      outcome: "committed", succeededIds: ["1", "off-page"],
      failed: [], unknownIds: [], warnings: [], message: "Moved.",
    } };
  };
  assert.equal((await runSchematicBulkAction(frozenSelection(state, "move", "source"), "target")).outcome, "committed");
  assert.equal(calls[0][0], "/schematics/bulk-move");
  assert.deepEqual(JSON.parse(calls[0][2]), {
    schematicIds: ["1", "off-page"], sourceCollectionId: "source", destinationCollectionId: "target",
  });
});

test("membership adapter preserves all-or-nothing rejection and sends only explicit deltas", async () => {
  globalThis.__selectionFetch = async (...args) => {
    calls.push(args);
    return {
      status: 409,
      data: {
        outcome: "rejected",
        succeededIds: [],
        failed: [
          { id: "1", code: "BATCH_REJECTED" },
          { id: "2", code: "UNAVAILABLE" },
        ],
        unknownIds: [],
        warnings: [],
        message: "Unavailable.",
      },
    };
  };
  const dialog = frozenSelection(
    {
      ...emptySelection("scope"),
      items: new Map([
        ["1", item(1)],
        ["2", item(2)],
      ]),
    },
    "add",
  );
  const result = await runSchematicBulkAction(dialog, "destination");
  assert.equal(result.outcome, "rejected");
  assert.deepEqual(result.succeededIds, []);
  assert.equal(calls[0][0], "/add-schematics-to-collection/destination");
  assert.deepEqual(JSON.parse(calls[0][2]), {
    addedSchematicIds: ["1", "2"],
    removedSchematicIds: [],
  });
});
test("malformed or lost mutation response blocks blind retries across selection scopes", async () => {
  const dialog = frozenSelection(
    selectSchematic(emptySelection("scope"), item(1), false),
    "delete",
  );
  globalThis.__selectionFetch = async () => {
    calls.push(1);
    throw new Error("connection lost");
  };
  assert.equal((await runSchematicBulkAction(dialog)).outcome, "unknown");
  assert.equal(
    (await runSchematicBulkAction({ ...dialog, scope: "new-scope" })).outcome,
    "unknown",
  );
  assert.equal(calls.length, 1);
});
test("untrustworthy success ID partition is treated as uncertain", async () => {
  const dialog = frozenSelection(
    selectSchematic(emptySelection("scope"), item(2), false),
    "delete",
  );
  assert.equal((await runSchematicBulkAction(dialog)).outcome, "unknown");
});
function downloadResponse(chunks, length) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const bytes of chunks) controller.enqueue(new Uint8Array(bytes));
        controller.close();
      },
    }),
    {
      headers: {
        ...(length === undefined ? {} : { "Content-Length": String(length) }),
        "Content-Type": "application/zip",
      },
    },
  );
}
test("ZIP creates a link only after exact bounded byte count and retains no blob URLs", async () => {
  globalThis.window = {
    setTimeout(callback) {
      callback();
      return 0;
    },
  };
  globalThis.document = {
    body: { appendChild() {} },
    createElement() {
      return {
        click() {
          links.push(this.download);
        },
        remove() {},
      };
    },
  };
  globalThis.__selectionFetch = async () => ({
    status: 200,
    data: downloadResponse([[1, 2], [3]], 3),
  });
  await downloadSchematicArchive(["1"], new AbortController().signal);
  assert.deepEqual(links, ["schematics.zip"]);
});
test("ZIP rejects missing length, truncated/excess bytes, oversize declaration and more than 50 IDs", async () => {
  for (const [chunks, length] of [
    [[[1]], undefined],
    [[[1]], 2],
    [[[1, 2]], 1],
    [[[1]], 66 * 1024 * 1024],
  ]) {
    globalThis.__selectionFetch = async () => ({
      status: 200,
      data: downloadResponse(chunks, length),
    });
    await assert.rejects(
      downloadSchematicArchive(["1"], new AbortController().signal),
    );
  }
  await assert.rejects(
    downloadSchematicArchive(Array(51).fill("1"), new AbortController().signal),
  );
  assert.deepEqual(links, []);
});
test("ZIP cancellation cannot trigger a download link", async () => {
  const controller = new AbortController();
  controller.abort();
  globalThis.__selectionFetch = async () => ({
    status: 200,
    data: downloadResponse([[1]], 1),
  });
  await assert.rejects(downloadSchematicArchive(["1"], controller.signal));
  assert.deepEqual(links, []);
});

test("a rejected response cannot report partially succeeded IDs", async () => {
  const state = {
    ...emptySelection("scope"),
    items: new Map([
      ["1", item(1)],
      ["2", item(2)],
    ]),
  };
  const dialog = frozenSelection(state, "delete");
  globalThis.__selectionFetch = async () => ({
    status: 409,
    data: {
      outcome: "rejected",
      succeededIds: ["1"],
      failed: [{ id: "2", code: "BATCH_REJECTED" }],
      unknownIds: [],
      warnings: [],
      message: "Rejected.",
    },
  });
  assert.equal((await runSchematicBulkAction(dialog)).outcome, "unknown");
});

test('moves preview rows and counts before HTTP resolves, then roll back rejection or retain success', async () => {
  const root = globalThis.__selectionRoot, collections = globalThis.__selectionCollections;
  const rows = [item(1), item(2)];
  const detail = { _id: 'source', schematicCount: 3, schematics: rows };
  collections.setState({ activeCollection: detail, activeCollectionTotalCount: 3 });
  root.setState({ active: true, schematics: rows, selectedCollectionIds: ['source'], totalCount: 3 });
  let finish;
  globalThis.__selectionFetch = () => new Promise(resolve => { finish = resolve; });
  const dialog = { ...frozenSelection(emptySelection('scope'), 'move', 'source'), ids: ['1'] };
  const pending = runSchematicBulkAction(dialog, 'target');
  assert.deepEqual(collections.getState().activeCollection.schematics, [rows[1]]);
  assert.equal(collections.getState().activeCollection.schematicCount, 2);
  assert.deepEqual(root.getState().schematics, [rows[1]]);
  finish({ status: 403, data: { outcome: 'rejected', succeededIds: [], failed: [{ id: '1', code: 'DENIED' }], unknownIds: [], message: 'Denied' } });
  assert.equal((await pending).outcome, 'rejected');
  assert.equal(collections.getState().activeCollection, detail);
  assert.equal(root.getState().schematics, rows);
  const saved = runSchematicBulkAction(dialog, 'target');
  finish({ status: 200, data: { outcome: 'committed', succeededIds: ['1'], failed: [], unknownIds: [], message: 'Moved' } });
  assert.equal((await saved).outcome, 'committed');
  assert.deepEqual(collections.getState().activeCollection.schematics, [rows[1]]);
});

test('failed moves preserve unfiltered Library and never restore another account snapshot', async () => {
  const root = globalThis.__selectionRoot, collections = globalThis.__selectionCollections;
  const rows = [item(1)];
  root.setState({ active: true, schematics: rows, totalCount: 1 });
  collections.setState({ activeCollection: { _id: 'source', schematicCount: 1, schematics: rows }, activeCollectionTotalCount: 1 });
  let reject;
  globalThis.__selectionFetch = () => new Promise((_, fail) => { reject = fail; });
  const pending = runSchematicBulkAction({ ...frozenSelection(emptySelection('scope'), 'move', 'source'), ids: ['1'] }, 'target');
  assert.equal(root.getState().schematics, rows);
  globalThis.__selectionAccount = 'different-account';
  collections.setState({ activeCollection: null });
  reject(new Error('offline'));
  assert.equal((await pending).outcome, 'unknown');
  assert.equal(collections.getState().activeCollection, null);
});
