const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");

const base = process.env.LIBRARY_PREVIEW_URL || "http://127.0.0.1:5178";
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const fixture = join(__dirname, "fixtures/preview-blocks.schem");
const artifacts = fs.mkdtempSync(join(tmpdir(), "preview-image-browser-"));
const tag = "b".repeat(24);
const canvasSelector = ".schematic-renderer-inline__canvas";

async function setup(browser, modal) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 });
  const errors = [];
  const uploads = [];
  const metadataRequests = [];
  let heldPack;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    const user = { _id: "c".repeat(24), role: "owner" };
    localStorage.setItem("activeUser", JSON.stringify(user));
    localStorage.setItem("user-store", JSON.stringify({ state: { activeUser: user }, version: 0 }));
    document.cookie = "token=mock-preview-image; path=/";
  });
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/vendor/vanilla-resource-pack.zip") {
      heldPack = request;
      return;
    }
    if (url.origin === new URL(base).origin || ["blob:", "data:"].includes(url.protocol)) {
      return request.continue();
    }
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    };
    if (request.method() === "OPTIONS") return request.respond({ status: 204, headers });
    let body = {};
    if (url.pathname === "/schematics/generate-metadata") metadataRequests.push(request);
    if (url.pathname === "/schematics") body = { schematics: [], totalCount: 0, page: 1, pageSize: 100 };
    if (url.pathname === "/collections/tree") body = { studio_id: "c".repeat(24), collections: [] };
    if (url.pathname === "/get-collections-list") body = { collections: [] };
    if (url.pathname === "/tags") body = { tags: [{ _id: tag, name: "Test", version: 0 }], canManage: true };
    if (url.pathname === "/schematics/upload") {
      const fields = {};
      for (const match of (await request.fetchPostData()).matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) {
        fields[match[1]] = match[2];
      }
      uploads.push(fields);
      body = { schematic_id: "a".repeat(24), warnings: [] };
    }
    return request.respond({
      status: url.pathname === "/schematics/upload" ? 201 : 200,
      headers,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.goto(base + (modal ? "/library" : "/upload-schematic"), { waitUntil: "networkidle0" });
  if (modal) await page.click(".browse-schematics__upload-button");
  const form = modal ? ".create-schematic-modal__form" : ".upload-schematic__form";
  await page.waitForSelector(`${form} input[placeholder="Enter a name..."]`, { visible: true });
  await page.type(`${form} input[placeholder="Enter a name..."]`, "Preview capture");
  await page.type(`${form} textarea`, "Manual description");
  await page.screenshot({ path: join(artifacts, `${modal ? "modal" : "page"}-form.png`) });
  await page.click(`${form} input[placeholder="Select studio tags"]`);
  await page.waitForFunction(() => [...document.querySelectorAll('[role="option"]')].some((option) => option.getClientRects().length));
  await page.$$eval('[role="option"]', (options) => options.find((option) => option.getClientRects().length).click());
  await (await page.$('.file-input input[type="file"]')).uploadFile(fixture);
  return { context, page, uploads, errors, metadataRequests, releasePack: () => heldPack.continue() };
}

async function submit(page) {
  await page.$eval(".file-input", (input) => input.closest("form").requestSubmit());
}

async function waitForMessage(page, text) {
  await page.waitForFunction((text) => document.querySelector(".Toastify")?.textContent.includes(text), {}, text);
}

async function ready(page) {
  await page.waitForFunction(() => {
    const overlay = document.querySelector(".schematic-renderer-inline__overlay");
    return !overlay || overlay.dataset.status === "error";
  });
  assert.equal(await page.$(".schematic-renderer-inline__overlay"), null, "Preview must render successfully");
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    for (const modal of [false, true]) {
      const { context, page, uploads, errors, metadataRequests, releasePack } = await setup(browser, modal);
      await page.waitForFunction(() => document.querySelector(".schematic-renderer-inline__overlay")?.textContent.includes("loading-resource-pack"));
      await submit(page);
      await waitForMessage(page, "The 3D preview is not ready");
      assert.equal(uploads.length, 0, "Loading preview must never be saved as an image");
      await releasePack();
      await ready(page);

      // Change the actual camera with pointer controls, then capture its current frame.
      const before = await page.$eval(canvasSelector, (canvas) => canvas.schematicRenderer.cameraManager.activeCamera.camera.position.toArray());
      const box = await (await page.$(canvasSelector)).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 12 });
      await page.mouse.up();
      const after = await page.$eval(canvasSelector, (canvas) => canvas.schematicRenderer.cameraManager.activeCamera.camera.position.toArray());
      assert.notDeepEqual(after, before, "User can position the preview camera");

      // A failed export leaves the form intact and sends no write.
      await page.evaluate(() => {
        window.nativeToBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
      });
      await submit(page);
      await waitForMessage(page, "Could not capture the 3D preview");
      assert.equal(uploads.length, 0);
      assert.equal(await page.$eval('input[placeholder="Enter a name..."]', (input) => input.value), "Preview capture");

      // Guard blocked canvas readback; explicit uploaded images remain usable.
      await page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = window.nativeToBlob;
        window.nativeGetImageData = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = (_x, _y, width, height) => new ImageData(width, height);
      });
      await submit(page);
      await waitForMessage(page, "Browser privacy settings prevent preview capture");
      assert.equal(uploads.length, 0);
      await page.evaluate(() => {
        CanvasRenderingContext2D.prototype.getImageData = window.nativeGetImageData;
      });

      // Uploaded override can be removed to return to automatic capture.
      const manualPath = join(artifacts, `${modal ? "modal" : "page"}-manual.png`);
      await page.screenshot({ path: manualPath });
      await (await page.$('.img-input input[type="file"]')).uploadFile(manualPath);
      await page.$$eval(".img-input button", (buttons) => buttons.find((button) => button.textContent === "Use 3D preview instead").click());
      assert.equal(await page.$(".img-input__preview-bar"), null);

      await page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
          if (this.matches(".schematic-renderer-inline__canvas")) {
            window.capturedFrame = this.toDataURL("image/png");
            window.capturedDimensions = [this.width, this.height];
          }
          return window.nativeToBlob.call(this, callback, ...args);
        };
      });
      await submit(page);
      await waitForMessage(page, "Schematic uploaded successfully");
      assert.equal(uploads.length, 1);
      const captured = await page.evaluate(() => ({ image: window.capturedFrame, dimensions: window.capturedDimensions }));
      assert.equal(uploads[0].image, captured.image, "Stored image must match the current rendered canvas exactly");
      assert.deepEqual([Number(uploads[0].blurHashWidth), Number(uploads[0].blurHashHeight)], captured.dimensions);
      assert.ok(uploads[0].blurHash.length > 0);
      assert.equal(uploads[0].schematicName, "Preview capture");
      assert.equal(uploads[0].description, "Manual description");
      assert.equal(metadataRequests.length, 0, "Completed fields must skip paid generation");
      assert.equal(uploads[0].tag_ids, JSON.stringify([tag]));
      const pixels = await page.evaluate(async (image) => {
        const img = new Image();
        img.src = image;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const colors = new Set();
        let visible = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] > 0) {
            visible++;
            colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
          }
        }
        return { visible, colors: colors.size };
      }, uploads[0].image);
      assert.ok(pixels.visible > 100 && pixels.colors > 10, "Captured schematic image must contain visible geometry");
      fs.writeFileSync(join(artifacts, `${modal ? "modal" : "page"}-captured.png`), Buffer.from(uploads[0].image.split(",")[1], "base64"));
      if (modal) await page.waitForSelector(".create-schematic-modal__form", { hidden: true });
      else assert.equal(await page.$eval('input[placeholder="Enter a name..."]', (input) => input.value), "");
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`${modal ? "Modal" : "Page"}: automatic capture passed.`);

      // Explicit images bypass preview readiness and canvas export entirely.
      const manual = await setup(browser, modal);
      await (await manual.page.$('.img-input input[type="file"]')).uploadFile(manualPath);
      await manual.page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = () => { throw new Error("Explicit images must not use canvas export"); };
        CanvasRenderingContext2D.prototype.getImageData = (_x, _y, width, height) => new ImageData(width, height);
      });
      await submit(manual.page);
      await waitForMessage(manual.page, "Schematic uploaded successfully");
      assert.equal(manual.uploads.length, 1);
      assert.equal(manual.uploads[0].image, "data:image/png;base64," + fs.readFileSync(manualPath).toString("base64"), "Explicit upload must preserve original image bytes");
      assert.deepEqual(manual.errors, []);
      await manual.context.close();
      console.log(`${modal ? "Modal" : "Page"}: original image override passed.`);
    }
    console.log("Passed: page/modal preview capture, camera framing, readiness, export failure, privacy guard, original image override/removal, BlurHash, and reset. Artifacts: " + artifacts);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
