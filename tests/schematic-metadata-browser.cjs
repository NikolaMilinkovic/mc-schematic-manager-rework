const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");

const base = process.env.LIBRARY_PREVIEW_URL || "http://127.0.0.1:5178";
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const artifacts = fs.mkdtempSync(join(tmpdir(), "schematic-metadata-browser-"));
const fixture = join(__dirname, "fixtures/preview-blocks.schem");
const floor = join(__dirname, "fixtures/preview-floor.schem");
const tag = "b".repeat(24), manualTag = "d".repeat(24);
const suggestion = { name: "Generated Tree", description: "A tree with layered foliage.", tag_ids: [tag], model: "gpt-6-luna" };
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization,content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
};
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitUntil(check, message) {
  const deadline = Date.now() + 120000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(message);
    await pause(50);
  }
}

async function setup(browser, modal, viewport = { width: 1440, height: 1100, deviceScaleFactor: 2 }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  page.setDefaultTimeout(120000);
  const state = { requests: [], uploads: [], errors: [] };
  page.on("pageerror", error => state.errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const user = { _id: "c".repeat(24), role: "owner", permissions: { schematic: { edit_schematic: true, get_schematic: true } } };
    localStorage.setItem("activeUser", JSON.stringify(user));
    localStorage.setItem("user-store", JSON.stringify({ state: { activeUser: user }, version: 0 }));
    document.cookie = "token=mock-metadata; path=/";
    // Deliver intentionally late responses even after cancellation, to exercise
    // client-side stale-result guards independently of network cancellation.
    const fetch = window.fetch;
    window.fetch = function (url, options) {
      if (String(url).endsWith("/schematics/generate-metadata")) {
        const { signal, ...rest } = options;
        return fetch.call(this, url, rest);
      }
      return fetch.call(this, url, options);
    };
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    window.analysisCameras = [];
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      if (type === "image/jpeg") {
        const renderer = document.querySelector(".schematic-renderer-inline__canvas")?.schematicRenderer;
        if (renderer) {
          const camera = renderer.cameraManager.activeCamera.camera;
          window.analysisCameras.push({ position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), projection: camera.projectionMatrix.toArray() });
        }
      }
      return toBlob.call(this, callback, type, quality);
    };
  });
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = new URL(request.url());
    if (url.origin === new URL(base).origin || ["blob:", "data:"].includes(url.protocol)) return request.continue();
    if (request.method() === "OPTIONS") return request.respond({ status: 204, headers });
    let body = {};
    if (url.pathname === "/schematics/generate-metadata") {
      state.requests.push({
        body: JSON.parse(await request.fetchPostData()),
        respond: (body = suggestion, status = 200) => request.respond({ status, headers, contentType: "application/json", body: JSON.stringify(body) }),
      });
      return;
    }
    if (url.pathname === "/schematics") body = { schematics: [], totalCount: 0, page: 1, pageSize: 100 };
    if (url.pathname === "/collections/tree") body = { studio_id: "c".repeat(24), collections: [{ _id: "f".repeat(24), name: "Fixture collection", parent_id: null, hierarchy_version: 0 }] };
    if (url.pathname.startsWith("/get-collection/")) body = { collection: { _id: "f".repeat(24), name: "Fixture collection", tags: [], tag_ids: [], image: {}, schematicCount: 0, schematics: [] }, totalCount: 0 };
    if (url.pathname === "/get-collections-list") body = { collections: [] };
    if (url.pathname === "/tags") body = { tags: [{ _id: tag, name: "Tree", version: 0 }, { _id: manualTag, name: "Manual", version: 0 }], canManage: true };
    if (url.pathname === "/schematics/upload") {
      const fields = {};
      for (const match of (await request.fetchPostData()).matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) fields[match[1]] = match[2];
      state.uploads.push(fields);
      body = { schematic_id: "a".repeat(24), warnings: [] };
    }
    return request.respond({ status: url.pathname === "/schematics/upload" ? 201 : 200, headers, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto(base + (modal ? "/library" : "/upload-schematic"), { waitUntil: "networkidle0" });
  if (modal === "drop-library" || modal === "drop-collection") {
    if (modal === "drop-collection") {
      await page.goto(base + "/library/collections/" + "f".repeat(24), { waitUntil: "networkidle0" });
    }
    await page.evaluate(bytes => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], "fixture.schem"));
      document.querySelector(".library__workspace").dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    }, [...fs.readFileSync(fixture)]);
  } else if (modal) await page.click(".browse-schematics__upload-button");
  const form = modal ? ".create-schematic-modal__form" : ".upload-schematic__form";
  await page.waitForSelector(`${form} input[placeholder="Enter a name..."]`, { visible: true });
  return { context, page, state, form };
}

async function importFile(page, file = fixture) {
  await (await page.$('.file-input input[type="file"]')).uploadFile(file);
}

async function chooseTag(page, form, name) {
  await page.click(`${form} input[placeholder="Select studio tags"]`);
  await page.waitForFunction((name) => [...document.querySelectorAll('[role="option"]')].some(option => option.textContent.trim() === name && option.getClientRects().length), {}, name);
  await page.$$eval('[role="option"]', (options, name) => options.find(option => option.textContent.trim() === name && option.getClientRects().length).click(), name);
}

async function fields(page, form) {
  return page.$eval(form, (form) => ({
    name: form.querySelector('input[placeholder="Enter a name..."]').value,
    description: form.querySelector('textarea').value,
    tags: [...form.querySelectorAll('.tags-input .mantine-Pill-label')].map(pill => pill.textContent),
  }));
}

async function assertViews(page, request, mode) {
  assert.equal(request.body.images.length, 3);
  assert.equal(new Set(request.body.images).size, 3, "Views must show different angles");
  for (let i = 0; i < 3; i++) {
    const image = request.body.images[i];
    assert.match(image, /^data:image\/jpeg;base64,/);
    const result = await page.evaluate(async (image) => {
      const img = new Image(); img.src = image; await img.decode();
      const canvas = document.createElement("canvas"); canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext("2d"); ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let colored = 0;
      for (let pixel = 0; pixel < data.length; pixel += 4) if (Math.max(data[pixel], data[pixel + 1], data[pixel + 2]) > 45) colored++;
      return { width: img.width, height: img.height, colored };
    }, image);
    assert.ok(result.width <= 512 && result.height <= 512 && result.colored > 100, "Each fitted view must contain visible geometry");
    fs.writeFileSync(join(artifacts, `${mode}-view-${i}.jpg`), Buffer.from(image.split(",")[1], "base64"));
  }
  const cameras = await page.evaluate(() => window.analysisCameras.slice(-3));
  assert.equal(cameras.length, 3);
  assert.deepEqual(cameras[0], cameras[1]);
  assert.deepEqual(cameras[1], cameras[2], "Analysis must preserve the user's camera and projection");
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    for (const modal of [false, true]) {
      const { context, page, state, form } = await setup(browser, modal);
      if (!modal) await page.type(`${form} input[placeholder="Enter a name..."]`, "Existing name");
      await importFile(page);
      await waitUntil(() => state.requests.length === 1, "Automatic generation did not start");
      await assertViews(page, state.requests[0], modal ? "modal" : "page");
      if (modal) await chooseTag(page, form, "Manual");
      else await page.type(`${form} textarea`, "Typed during generation");
      await state.requests[0].respond();
      await page.waitForFunction((form) => document.querySelector(form)?.textContent.includes("Details generated."), {}, form);
      assert.deepEqual(await fields(page, form), modal
        ? { name: suggestion.name, description: suggestion.description, tags: ["Manual"] }
        : { name: "Existing name", description: "Typed during generation", tags: ["Tree"] });
      assert.equal(state.requests.length, 1, "Editing fields must not trigger another paid request");
      assert.equal(state.uploads.length, 0, "Generation only fills a draft");
      await page.screenshot({ path: join(artifacts, `${modal ? "modal" : "page"}-generated.png`) });
      await page.$eval(form, form => form.requestSubmit());
      await waitUntil(() => state.uploads.length === 1, "Generated details did not save");
      assert.equal(state.uploads[0].schematicName, modal ? suggestion.name : "Existing name");
      assert.equal(state.uploads[0].description, modal ? suggestion.description : "Typed during generation");
      assert.equal(state.uploads[0].tag_ids, JSON.stringify([modal ? manualTag : tag]));
      assert.match(state.uploads[0].image, /^data:image\/png;base64,/);
      await page.waitForFunction(() => document.querySelector(".Toastify")?.textContent.includes("Schematic uploaded successfully"));
      assert.deepEqual(state.errors, []);
      await context.close();
      console.log(`${modal ? "Modal" : "Page"}: automatic fields, three views, camera preservation and save passed.`);
    }

    for (const mode of [false, "drop-library", "drop-collection"]) {
      const { context, page, state, form } = await setup(browser, mode, { width: 985, height: 1000, deviceScaleFactor: 1 });
      if (!mode) await importFile(page);
      await waitUntil(() => state.requests.length >= 1, "Drop generation did not start");
      const sizes = await page.evaluate(async images => Promise.all(images.map(async src => {
        const img = new Image(); img.src = src; await img.decode(); return [img.width, img.height];
      })), state.requests[0].body.images);
      assert.equal(sizes.length, 3);
      assert.ok(sizes.every(([width, height]) => width <= 512 && height <= 512),
        "Page and global-drop AI images must stay within the same 512px budget");
      await assertViews(page, state.requests[0], mode || "page-small");
      console.log(JSON.stringify({ mode: mode || "page", requests: state.requests.length, sizes }));
      await state.requests[0].respond();
      await page.waitForFunction(form => document.querySelector(form)?.textContent.includes("Details generated."), {}, form);
      await pause(800);
      assert.equal(state.requests.length, 1, "Each dropped file must generate once, without retries");
      assert.equal(state.uploads.length, 0);
      await context.close();
    }

    const { context, page, state, form } = await setup(browser, false);
    await importFile(page);
    await waitUntil(() => state.requests.length === 1, "First generation did not start");
    await importFile(page, floor);
    // The shared request gate must release the old request before starting its replacement.
    await state.requests[0].respond({ ...suggestion, name: "Stale name" });
    await waitUntil(() => state.requests.length === 2, "Replacement generation did not start");
    await pause(200);
    assert.deepEqual(await fields(page, form), { name: "", description: "", tags: [] });
    await state.requests[1].respond({ message: "Provider unavailable" }, 503);
    await page.waitForFunction(() => document.body.textContent.includes("Automatic details unavailable"));
    assert.equal(state.requests.length, 2);
    await page.type(`${form} input[placeholder="Enter a name..."]`, "Retry keeps this");
    await page.$$eval("button", buttons => buttons.find(button => button.textContent.trim() === "Retry generation").click());
    await waitUntil(() => state.requests.length === 3, "Explicit retry did not start");
    await state.requests[2].respond();
    await page.waitForFunction((form) => document.querySelector(form)?.textContent.includes("Details generated."), {}, form);
    assert.deepEqual(await fields(page, form), { name: "Retry keeps this", description: suggestion.description, tags: ["Tree"] });
    assert.deepEqual(state.errors, []);
    await context.close();
    console.log("Stale file responses, failure recovery and explicit retry passed.");

    const closed = await setup(browser, true);
    await importFile(closed.page);
    await waitUntil(() => closed.state.requests.length === 1, "Modal generation did not start");
    await closed.page.click(".create-schematic-modal__close-button");
    await closed.page.waitForSelector(closed.form, { hidden: true });
    await closed.state.requests[0].respond({ ...suggestion, name: "Closed draft" });
    await closed.page.click(".browse-schematics__upload-button");
    await closed.page.waitForSelector(`${closed.form} textarea`, { visible: true });
    await pause(200);
    assert.deepEqual(await fields(closed.page, closed.form), { name: "", description: "", tags: [] });
    assert.deepEqual(closed.state.errors, []);
    await closed.context.close();
    console.log("Closed modal rejects late generated data. Artifacts: " + artifacts);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
