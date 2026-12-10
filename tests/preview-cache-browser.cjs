const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");

const base = process.env.LIBRARY_PREVIEW_URL || "http://127.0.0.1:5178";
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/);
const fixture = join(__dirname, "fixtures/preview-blocks.schem");
let bytes = fs.readFileSync(fixture);
const id = "a".repeat(24),
  tag = "b".repeat(24);
const artifacts = fs.mkdtempSync(join(tmpdir(), "preview-cache-browser-"));

async function poisonAtlas(page) {
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("cubane-atlas-cache");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("atlases", "readwrite");
        const store = tx.objectStore("atlases");
        const request = store.getAll();
        request.onsuccess = () => {
          for (const entry of request.result) {
            entry.imageData = new Uint8ClampedArray(
              entry.width * entry.height * 4,
            );
            store.put(entry);
          }
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}

async function assertVisible(page, selector, name) {
  const result = await page.$eval(
    selector,
    async (canvas, name) => {
      const renderer = canvas.schematicRenderer;
      const schematic = renderer.schematicManager.getSchematic(name);
      const atlas = renderer.cubane.getAssetLoader().getTextureAtlas().image;
      // The test retains the native method solely to inspect our simulated
      // protected canvas. Application code never bypasses browser protection.
      const read =
        window.testNativeRead ||
        CanvasRenderingContext2D.prototype.getImageData;
      const pixels = read.call(
        atlas.getContext("2d"),
        0,
        0,
        atlas.width,
        atlas.height,
      ).data;
      return {
        blocks: schematic.schematicWrapper.get_block_count(),
        vertices: (await schematic.getMeshes()).reduce(
          (sum, mesh) => sum + mesh.geometry.attributes.position.count,
          0,
        ),
        visible: pixels.some((value, index) => index % 4 === 3 && value > 0),
      };
    },
    name,
  );
  assert.equal(result.blocks, 10);
  assert.ok(result.vertices >= 240);
  assert.equal(result.visible, true);
}

async function assertFloorSampling(page, selector, name) {
  const result = await page.$eval(
    selector,
    async (canvas, name) => {
      const renderer = canvas.schematicRenderer;
      const schematic = renderer.schematicManager.getSchematic(name);
      const atlas = renderer.cubane.getAssetLoader().getTextureAtlas().image;
      let samples = 0,
        onPadding = 0;
      for (const mesh of await schematic.getMeshes()) {
        const uv = mesh.geometry.attributes.uv?.array ?? [];
        for (let index = 0; index < uv.length; index++) {
          const texel = uv[index] * (index % 2 ? atlas.height : atlas.width);
          if (Math.abs(texel - Math.floor(texel) - 0.5) > 0.00001) onPadding++;
          samples++;
        }
      }
      return {
        blocks: schematic.schematicWrapper.get_block_count(),
        samples,
        onPadding,
      };
    },
    name,
  );
  assert.equal(result.blocks, 1600);
  assert.ok(result.samples > 0);
  assert.equal(
    result.onPadding,
    0,
    "Floor face corners must sample texel centers, not atlas padding",
  );
}

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(120000);
    await page.evaluateOnNewDocument(() => {
      const user = {
        _id: "c".repeat(24),
        role: "owner",
        permissions: {
          schematic: {
            upload_schematic: true,
            get_schematic: true,
            edit_schematic: true,
            download_schematic: true,
            remove_schematic: true,
          },
        },
      };
      localStorage.setItem("activeUser", JSON.stringify(user));
      localStorage.setItem(
        "user-store",
        JSON.stringify({ state: { activeUser: user }, version: 0 }),
      );
      localStorage.setItem("schematic-layout-mode", "rows");
      localStorage.setItem("app-color-scheme", "dark");
      document.cookie = "token=mock-preview-test; path=/";
    });
    let uploadedImage;
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      if (
        url.origin === new URL(base).origin ||
        ["blob:", "data:"].includes(url.protocol)
      )
        return request.continue();
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization,content-type",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      };
      if (request.method() === "OPTIONS")
        return request.respond({ status: 204, headers });
      if (url.pathname.endsWith("/file"))
        return request.respond({
          status: 200,
          headers,
          contentType: "application/octet-stream",
          body: bytes,
        });
      let body = {};
      if (url.pathname === "/schematics")
        body = {
          schematics: [
            { _id: id, name: "Canvas fixture", tags: ["Test"], tag_ids: [tag] },
          ],
          totalCount: 1,
          page: 1,
          pageSize: 100,
        };
      if (url.pathname === `/schematics/${id}`)
        body = { _id: id, name: "Canvas fixture", tags: ["Test"], tag_ids: [tag] };
      if (url.pathname === "/collections/tree")
        body = { studio_id: "c".repeat(24), collections: [] };
      if (url.pathname === "/get-collections-list") body = { collections: [] };
      if (url.pathname === "/tags")
        body = {
          tags: [{ _id: tag, name: "Test", version: 0 }],
          canManage: true,
        };
      if (url.pathname === "/schematics/upload") {
        uploadedImage = /name="image"\r\n\r\n([^\r]+)/.exec(
          await request.fetchPostData(),
        )?.[1];
        body = { schematic_id: id, warnings: [] };
      } else if (request.method() !== "GET") return request.abort();
      return request.respond({
        status: url.pathname === "/schematics/upload" ? 201 : 200,
        headers,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    });
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    const previewAction = await page.$eval(".schematic-row", row => {
      const button = row.querySelector('[aria-label="Open 3D demo"]');
      return { inActions: Boolean(button.closest(".schematic-row__actions")),
        inImage: Boolean(button.closest(".schematic-row__image-wrap")),
        width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height };
    });
    assert.equal(previewAction.inActions, true);
    assert.equal(previewAction.inImage, false);
    assert.ok(previewAction.width >= 30 && previewAction.height >= 28);
    for (let run = 0; run < 3; run++) {
      if (run === 1) await poisonAtlas(page);
      if (run === 2)
        await page.evaluate(() => {
          window.testNativeRead =
            CanvasRenderingContext2D.prototype.getImageData;
          CanvasRenderingContext2D.prototype.getImageData = function (
            x,
            y,
            width,
            height,
          ) {
            return new ImageData(width, height);
          };
          HTMLCanvasElement.prototype.toBlob = () => {
            throw new Error(
              "Canvas export must not be used for schematic image upload",
            );
          };
        });
      if (run === 0) {
        await page.focus('[aria-label="Open 3D demo"]');
        await page.keyboard.press("Enter");
      } else {
        await page.click('[aria-label="Open 3D demo"]');
      }
      await page.waitForFunction(
        () =>
          document.querySelector(".schematic-renderer-modal__canvas")
            ?.tabIndex === 0 ||
          document.querySelector(".schematic-renderer-modal__error"),
      );
      assert.equal(await page.$(".schematic-renderer-modal__error"), null);
      await assertVisible(page, ".schematic-renderer-modal__canvas", "demo");
      await page.screenshot({ path: join(artifacts, `saved-${run}.png`) });
      await page.click(".schematic-renderer-modal__close");
      await page.waitForSelector(".schematic-renderer-modal__canvas", {
        hidden: true,
      });
    }
    // Client navigation keeps simulated canvas restrictions in this document.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find(
        (el) => el.textContent.trim() === "Upload",
      );
      if (!button) throw new Error("Upload navigation button missing");
      button.click();
    });
    const input = await page.waitForSelector('.file-input input[type="file"]');
    await input.uploadFile(fixture);
    await page.waitForFunction(
      () =>
        !document.querySelector(".schematic-renderer-inline__overlay") ||
        document
          .querySelector(".schematic-renderer-inline__overlay")
          ?.textContent.includes("Preview failed"),
    );
    assert.equal(await page.$(".schematic-renderer-inline__overlay"), null);
    await assertVisible(page, ".schematic-renderer-inline__canvas", "preview");
    const imagePath = join(artifacts, "original.png");
    // Native browser screenshot supplies a valid test image without canvas export.
    await page.screenshot({ path: imagePath });
    await (await page.$('.img-input input[type="file"]')).uploadFile(imagePath);
    await page.type('input[placeholder="Enter a name..."]', "Canvas upload");
    await page.click(".tags-input input");
    await page.waitForSelector('[role="option"]');
    await page.click('[role="option"]');
    await page.click('button[type="submit"]');
    await page.waitForFunction(() =>
      document
        .querySelector(".Toastify")
        ?.textContent.includes("Schematic uploaded successfully"),
    );
    assert.ok(
      uploadedImage ===
        "data:image/png;base64," +
          fs.readFileSync(imagePath).toString("base64"),
      "Uploaded image must preserve original bytes",
    );

    const floor = join(__dirname, "fixtures/preview-floor.schem");
    await (await page.$('.file-input input[type="file"]')).uploadFile(floor);
    await page.waitForFunction(
      () => !document.querySelector(".schematic-renderer-inline__overlay"),
    );
    await assertFloorSampling(
      page,
      ".schematic-renderer-inline__canvas",
      "preview",
    );
    bytes = fs.readFileSync(floor);
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    await page.click('[aria-label="Open 3D demo"]');
    await page.waitForFunction(
      () =>
        document.querySelector(".schematic-renderer-modal__canvas")
          ?.tabIndex === 0,
    );
    await assertFloorSampling(
      page,
      ".schematic-renderer-modal__canvas",
      "demo",
    );
    await page.screenshot({ path: join(artifacts, "floor-sampling.png") });
    console.log(
      "Floor sampling regression passed in saved and upload previews.",
    );
    console.log(
      "Passed: fresh/corrupt/protected saved previews, protected upload preview, original image bytes preserved. Artifacts: " +
        artifacts,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
