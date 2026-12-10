import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import {
  waitForPreviewDelay,
  waitForPreviewFrame,
  waitForPreviewMeshes,
  waitForPreviewTask,
} from "../src/components/schematicRendererModal/preview-lifecycle.ts";
import {
  DEFAULT_RESOURCE_PACK_PATH,
  ensurePreviewTextures,
  insetPreviewAtlasUVs,
  loadVanillaPreviewPack,
} from "../src/components/schematicRendererModal/preview-resources.ts";

test("atlas face corners sample texel centers without mutating cached rectangles", () => {
  const uv = { u: 0.25, v: 0.5, width: 16 / 2048, height: 16 / 1024 };
  const original = { ...uv };
  const loader = {
    getTextureAtlas: () => ({ image: { width: 2048, height: 1024 } }),
    getTextureUV: () => uv,
  };
  insetPreviewAtlasUVs(loader);
  const result = loader.getTextureUV("block/stone");
  assert.deepEqual(uv, original);
  assert.equal(result.u * 2048, 512.5);
  assert.equal((result.u + result.width) * 2048, 527.5);
  assert.equal(result.v * 1024, 512.5);
  assert.equal((result.v + result.height) * 1024, 527.5);
});

test("atlas sampling is installed once and follows rebuilt atlas dimensions", () => {
  let size = 2048;
  const loader = {
    getTextureAtlas: () => ({ image: { width: size, height: size } }),
    getTextureUV: () => ({ u: 0, v: 0, width: 0.5, height: 0.5 }),
  };
  insetPreviewAtlasUVs(loader);
  const first = loader.getTextureUV("block/stone");
  insetPreviewAtlasUVs(loader);
  assert.deepEqual(loader.getTextureUV("block/stone"), first);
  size = 4096;
  assert.equal(loader.getTextureUV("block/stone").u, 0.5 / 4096);
});

test("missing atlas or texture keeps original lookup behavior", () => {
  const uv = { u: 0, v: 0, width: 1, height: 1 };
  const loader = {
    getTextureAtlas: () => null,
    getTextureUV: (path) => (path === "missing" ? null : uv),
  };
  insetPreviewAtlasUVs(loader);
  assert.equal(loader.getTextureUV("missing"), null);
  assert.equal(loader.getTextureUV("block/stone"), uv);
});

test("one-pixel atlas regions sample their center without negative dimensions", () => {
  const loader = {
    getTextureAtlas: () => ({ image: { width: 32, height: 32 } }),
    getTextureUV: () => ({ u: 0, v: 0, width: 1 / 32, height: 1 / 32 }),
  };
  insetPreviewAtlasUVs(loader);
  assert.deepEqual(loader.getTextureUV("tiny"), {
    u: 0.5 / 32,
    v: 0.5 / 32,
    width: 0,
    height: 0,
  });
});

function atlasFixture(initialPixels) {
  let pixels = initialPixels;
  const calls = [];
  const loader = {
    getTextureAtlas: () =>
      pixels === null
        ? null
        : {
            image: {
              width: 1,
              height: 1,
              getContext: () => ({
                getImageData: () => ({ data: new Uint8ClampedArray(pixels) }),
              }),
            },
          },
    disableCache: () => {
      calls.push("disable-pixel-cache");
    },
    clearAtlasCache: async () => {
      calls.push("clear-derived-atlases");
    },
  };
  const renderer = {
    cubane: { getAssetLoader: () => loader },
    packs: {
      rebuildPackAtlas: async () => {
        calls.push("rebuild-loaded-packs");
        pixels = [1, 2, 3, 255];
      },
    },
  };
  return { renderer, loader, calls };
}

test("healthy cached textures are reused, including black opaque pixels", async () => {
  const { renderer, calls } = atlasFixture([0, 0, 0, 255]);
  await ensurePreviewTextures(renderer, new AbortController().signal, true);
  assert.deepEqual(calls, []);
});

test("blank, missing, or malformed atlases rebuild once from existing packs", async () => {
  for (const pixels of [[255, 255, 255, 0], null, [1, 2, 3]]) {
    const { renderer, calls } = atlasFixture(pixels);
    await ensurePreviewTextures(renderer, new AbortController().signal, true);
    assert.deepEqual(calls, ["clear-derived-atlases", "rebuild-loaded-packs"]);
    await ensurePreviewTextures(renderer, new AbortController().signal, true);
    assert.equal(calls.length, 2);
  }
});

test("unreadable cached canvas recovers without deleting resource packs", async () => {
  const { renderer, loader, calls } = atlasFixture([0, 0, 0, 0]);
  const original = loader.getTextureAtlas;
  loader.getTextureAtlas = () => {
    if (calls.length === 0) throw new Error("Unreadable canvas");
    return original();
  };
  await ensurePreviewTextures(renderer, new AbortController().signal, true);
  assert.deepEqual(calls, ["clear-derived-atlases", "rebuild-loaded-packs"]);
});

test("failed texture recovery rejects instead of reporting a blank preview ready", async () => {
  const { renderer, calls } = atlasFixture([0, 0, 0, 0]);
  renderer.packs.rebuildPackAtlas = async () => {
    calls.push("rebuild");
  };
  await assert.rejects(
    ensurePreviewTextures(renderer, new AbortController().signal, true),
    /Preview textures could not be loaded/,
  );
  assert.deepEqual(calls, ["clear-derived-atlases", "rebuild"]);
});

test("closing during cache cleanup prevents a late pack rebuild", async () => {
  const { renderer, loader, calls } = atlasFixture(null);
  const controller = new AbortController();
  let complete;
  loader.clearAtlasCache = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const task = ensurePreviewTextures(renderer, controller.signal, true);
  controller.abort();
  await assert.rejects(task, { name: "AbortError" });
  complete();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, []);
});

test("already closed previews never touch texture caches", async () => {
  const { renderer, calls } = atlasFixture(null);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    ensurePreviewTextures(renderer, controller.signal, true),
    {
      name: "AbortError",
    },
  );
  assert.deepEqual(calls, []);
});

test("completed tasks release abort listeners", async () => {
  const { signal } = new AbortController();
  assert.equal(
    await waitForPreviewTask(Promise.resolve(42), signal, 20000),
    42,
  );
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("task failures preserve their original error", async () => {
  const { signal } = new AbortController();
  const error = new Error("Fixture failed");
  await assert.rejects(
    waitForPreviewTask(Promise.reject(error), signal),
    error,
  );
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("closing cancels a pending task and observes its later rejection", async () => {
  const controller = new AbortController();
  let rejectTask;
  const task = new Promise((_, reject) => {
    rejectTask = reject;
  });
  const waiting = waitForPreviewTask(task, controller.signal, 20000);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  rejectTask(new Error("Task failed after close"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});

test("already closed previews still observe rejected tasks", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    waitForPreviewTask(
      Promise.reject(new Error("Late failure")),
      controller.signal,
    ),
    { name: "AbortError" },
  );
  await new Promise((resolve) => setImmediate(resolve));
});

test("timeouts release listeners and preserve the stage-specific message", async () => {
  const { signal } = new AbortController();
  await assert.rejects(
    waitForPreviewTask(new Promise(() => {}), signal, 1, "Fixture timed out"),
    { name: "TimeoutError", message: "Fixture timed out" },
  );
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("closing interrupts a long polling delay", async () => {
  const controller = new AbortController();
  const waiting = waitForPreviewDelay(20000, controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});

test("closing cancels a queued animation frame", async (context) => {
  const controller = new AbortController();
  const canceled = [];
  const request = Object.getOwnPropertyDescriptor(
    globalThis,
    "requestAnimationFrame",
  );
  const cancel = Object.getOwnPropertyDescriptor(
    globalThis,
    "cancelAnimationFrame",
  );
  Object.defineProperty(globalThis, "requestAnimationFrame", {
    configurable: true,
    value: () => 123,
  });
  Object.defineProperty(globalThis, "cancelAnimationFrame", {
    configurable: true,
    value: (frame) => canceled.push(frame),
  });
  context.after(() => {
    if (request)
      Object.defineProperty(globalThis, "requestAnimationFrame", request);
    else delete globalThis.requestAnimationFrame;
    if (cancel)
      Object.defineProperty(globalThis, "cancelAnimationFrame", cancel);
    else delete globalThis.cancelAnimationFrame;
  });
  const waiting = waitForPreviewFrame(controller.signal);
  controller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  assert.deepEqual(canceled, [123]);
});

test("resource pack cache retries failures and cancellation, then reuses a completed download", async (context) => {
  let mode = "network-failure";
  let requests = 0;
  const canceled = new AbortController();
  context.mock.method(globalThis, "fetch", async (url, options) => {
    requests++;
    assert.equal(url, DEFAULT_RESOURCE_PACK_PATH);
    assert.ok(options.signal instanceof AbortSignal);
    if (mode === "network-failure") throw new Error("Fixture network failure");
    if (mode === "http-failure") return new Response(null, { status: 404 });
    if (mode === "cancel-body") {
      return {
        ok: true,
        blob: async () => {
          canceled.abort();
          return new Blob(["canceled pack"]);
        },
      };
    }
    return new Response(new Blob(["complete pack"]));
  });

  const { signal } = new AbortController();
  await assert.rejects(
    loadVanillaPreviewPack(signal),
    /Fixture network failure/,
  );
  mode = "http-failure";
  await assert.rejects(loadVanillaPreviewPack(signal), /HTTP 404/);
  mode = "cancel-body";
  await assert.rejects(loadVanillaPreviewPack(canceled.signal), {
    name: "AbortError",
  });
  mode = "success";
  const blob = await loadVanillaPreviewPack(signal);
  assert.equal(await blob.text(), "complete pack");
  assert.equal(await loadVanillaPreviewPack(signal), blob);
  assert.equal(requests, 4);
  await assert.rejects(loadVanillaPreviewPack(AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(requests, 4);
});

test("malformed HTTP-200 pack is downloaded again after renderer validation fails", async (context) => {
  const { loadVanillaPreviewPack, loadPreviewPack } = await import(
    "../src/components/schematicRendererModal/preview-resources.ts?malformed-pack"
  );
  let requests = 0;
  context.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        ++requests === 1
          ? "<html>Temporary fallback page</html>"
          : "valid pack fixture",
      ),
  );
  const validationError = new Error("Invalid ZIP");
  const packs = {
    loadPackFromBlob: async (blob, name) => {
      assert.equal(name, "local-vanilla");
      if ((await blob.text()).startsWith("<html>")) throw validationError;
      return "valid-pack-id";
    },
  };
  const { signal } = new AbortController();
  const invalid = await loadVanillaPreviewPack(signal);
  await assert.rejects(loadPreviewPack(packs, invalid), validationError);
  const replacement = await loadVanillaPreviewPack(signal);
  assert.notEqual(replacement, invalid);
  assert.equal(await loadPreviewPack(packs, replacement), "valid-pack-id");
  assert.equal(await loadVanillaPreviewPack(signal), replacement);
  assert.equal(requests, 2);
});

test("late pack failure cannot evict a newer cached replacement", async (context) => {
  const { loadVanillaPreviewPack, loadPreviewPack } = await import(
    "../src/components/schematicRendererModal/preview-resources.ts?late-pack-failure"
  );
  let requests = 0;
  context.mock.method(
    globalThis,
    "fetch",
    async () => new Response(`pack fixture ${++requests}`),
  );
  const { signal } = new AbortController();
  const oldBlob = await loadVanillaPreviewPack(signal);
  const failure = new Error("Old pack failed validation");
  let rejectLate;
  const lateLoad = loadPreviewPack(
    {
      loadPackFromBlob: () =>
        new Promise((_, reject) => {
          rejectLate = reject;
        }),
    },
    oldBlob,
  );
  const lateRejection = assert.rejects(lateLoad, failure);
  await assert.rejects(
    loadPreviewPack(
      {
        loadPackFromBlob: async () => {
          throw failure;
        },
      },
      oldBlob,
    ),
    failure,
  );
  const replacement = await loadVanillaPreviewPack(signal);
  rejectLate(failure);
  await lateRejection;
  assert.equal(await loadVanillaPreviewPack(signal), replacement);
  assert.equal(requests, 2);
});

test("completed empty mesh build resolves without retrying", async () => {
  let builds = 0;
  const meshes = await waitForPreviewMeshes(
    {
      getMeshes: async () => {
        builds++;
        return [];
      },
    },
    new AbortController().signal,
  );
  assert.deepEqual(meshes, []);
  assert.equal(builds, 1);
});

test("partial scene contents do not finish or restart a slow mesh build", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let completeBuild;
  let calls = 0;
  let finished = false;
  const partialMesh = { name: "first chunk" };
  const schematic = {
    group: { children: [partialMesh] },
    getMeshes: () => {
      calls++;
      return new Promise((resolve) => {
        completeBuild = resolve;
      });
    },
  };
  const waiting = waitForPreviewMeshes(schematic, new AbortController().signal);
  waiting.then(() => {
    finished = true;
  });
  context.mock.timers.tick(21000);
  await Promise.resolve();
  assert.equal(finished, false);
  assert.equal(calls, 1);
  const complete = [partialMesh, { name: "last chunk" }];
  completeBuild(complete);
  assert.deepEqual(await waiting, complete);
  assert.equal(calls, 1);
});

test("mesh failures preserve the original error without retrying", async () => {
  const failure = new Error("Mesh worker failed");
  let calls = 0;
  await assert.rejects(
    waitForPreviewMeshes(
      {
        getMeshes: async () => {
          calls++;
          throw failure;
        },
      },
      new AbortController().signal,
    ),
    failure,
  );
  assert.equal(calls, 1);
});

test("stalled mesh build times out once and observes a late failure", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { signal } = new AbortController();
  let rejectBuild;
  let calls = 0;
  const waiting = waitForPreviewMeshes(
    {
      getMeshes: () => {
        calls++;
        return new Promise((_, reject) => {
          rejectBuild = reject;
        });
      },
    },
    signal,
  );
  const timeout = assert.rejects(waiting, {
    name: "TimeoutError",
    message:
      "Building the 3D preview took longer than 2 minutes. Try a smaller schematic.",
  });
  context.mock.timers.tick(120000);
  await timeout;
  assert.equal(calls, 1);
  assert.equal(getEventListeners(signal, "abort").length, 0);
  rejectBuild(new Error("Worker failed after timeout"));
  await new Promise((resolve) => setImmediate(resolve));
});

// Pixel reads may be denied even though drawing and WebGL texture upload work.
test("blocked canvas reads bypass derived pixel caches and do not reject live textures", async () => {
  const { renderer, calls } = atlasFixture([0, 0, 0, 0]);
  renderer.packs.rebuildPackAtlas = async () => {
    calls.push("rebuild-without-readback");
  };
  await ensurePreviewTextures(renderer, new AbortController().signal, false);
  assert.deepEqual(calls, [
    "disable-pixel-cache",
    "clear-derived-atlases",
    "rebuild-without-readback",
  ]);
});

test("background render deadline pauses during hidden-tab time and resumes once visible", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  globalThis.document = doc;
  try {
    const controller = new AbortController();
    const task = waitForPreviewTask(new Promise(() => {}), controller.signal, 1000, "render expired", true);
    const rejected = assert.rejects(task, /render expired/);
    t.mock.timers.tick(400);
    doc.visibilityState = "hidden"; doc.dispatchEvent(new Event("visibilitychange"));
    t.mock.timers.tick(50000);
    doc.visibilityState = "visible"; doc.dispatchEvent(new Event("visibilitychange"));
    t.mock.timers.tick(600);
    await rejected;
  } finally { delete globalThis.document; }
});
