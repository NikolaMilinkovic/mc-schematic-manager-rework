const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const {
  ZipFile,
} = require("../../mc-schematic-manager-server/node_modules/yazl");
const base = process.env.SELECTION_PREVIEW_URL || "http://127.0.0.1:5194";
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const a = "a".repeat(24),
  b = "b".repeat(24),
  studio = "d".repeat(24),
  tag = "e".repeat(24);
const nodes = [
  { _id: a, name: "Forest", parent_id: null, hierarchy_version: 0 },
  { _id: b, name: "Trees", parent_id: a, hierarchy_version: 0 },
];
const all = Array.from({ length: 105 }, (_, i) => ({
  _id: String(i + 100).padStart(24, "0"),
  name: `Asset ${i}`,
  tags: ["Tree"],
  tag_ids: [tag],
  created_at: "2026-01-01T00:00:00.000Z",
  original_file_name: `asset-${i}.schem`,
}));
const artifacts = fs.mkdtempSync(
  join(tmpdir(), "schematic-selection-browser-"),
);
const errors = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function clickText(page, text, selector = "button") {
  await page.waitForFunction(
    (text, selector) =>
      [...document.querySelectorAll(selector)].some(
        (el) =>
          el.textContent.trim() === text &&
          !el.disabled &&
          el.getClientRects().length,
      ),
    {},
    text,
    selector,
  );
  for (const handle of await page.$$(selector)) {
    if (
      await handle.evaluate(
        (el, text) =>
          el.textContent.trim() === text &&
          !el.disabled &&
          el.getClientRects().length,
        text,
      )
    ) {
      await handle.click();
      return;
    }
  }
  throw new Error(`Missing visible control: ${text}`);
}
async function selectFirst(page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector(".schematic-card__primary")
        ?.getAttribute("aria-disabled") === "false",
  );
  const box = await (await page.$(".schematic-card__primary")).boundingBox();
  const x = box.x + 30,
    y = box.y + 35;
  await page.mouse.click(x, y, { button: "right" });
  await page.waitForSelector('[role="menu"]');
  await sleep(200);
  const menu = await page.$eval('[role="menu"]', (el) => ({
    x: el.getBoundingClientRect().x,
    y: el.getBoundingClientRect().y,
    items: [...el.querySelectorAll('[role="menuitem"]')].map((item) =>
      item.textContent.trim(),
    ),
    title: Boolean(el.querySelector(".mantine-Menu-label")),
  }));
  assert.ok(
    Math.abs(menu.x - x) <= 1 && Math.abs(menu.y - y) <= 1,
    JSON.stringify({ expected: { x, y }, menu }),
  );
  assert.equal(menu.items[0], "Select");
  assert.ok(!menu.items.includes("Copy schematic"));
  assert.equal(menu.title, false);
  await clickText(page, "Select", '[role="menuitem"]');
  await page.waitForSelector(".schematic-card--selected");
  await page.waitForFunction(() => !document.querySelector('[role="menu"]'));
}
async function count(page, expected) {
  await page.waitForFunction(
    (expected) =>
      expected === 0
        ? !document.querySelector(".schematic-selection")
        : document
          .querySelector(".schematic-selection")
          ?.textContent.includes(`Selected: ${expected}`),
    {},
    expected,
  );
}
async function archiveBytes() {
  const zip = new ZipFile(),
    chunks = [];
  const done = new Promise((resolve, reject) => {
    zip.outputStream.on("data", (chunk) => chunks.push(chunk));
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
    zip.outputStream.on("error", reject);
  });
  zip.addBuffer(Buffer.from("original"), "asset.schem");
  zip.end();
  return done;
}
async function setup(browser, canCopy = true, mobile = false) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const state = {
    nodes: nodes.map(node => ({ ...node })),
    layoutVersion: 0,
    orderingEnabled: true,
    rootMode: "alphabetical",
    reads: [],
    deleted: new Set(),
    members: new Map([
      [a, new Set(all.map((row) => row._id))],
      [b, new Set()],
    ]),
    mutations: [],
    copyDelay: 0,
    failure: null,
    downloads: 0,
  };
  const zip = await archiveBytes();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewport(
    mobile
      ? { width: 390, height: 844, isMobile: true, hasTouch: true }
      : { width: 1440, height: 900 },
  );
  await page.evaluateOnNewDocument((canCopy) => {
    const user = {
      _id: "f".repeat(24),
      role: "owner",
      permissions: {
        schematic: {
          get_schematic: canCopy,
          edit_schematic: true,
          download_schematic: true,
          remove_schematic: true,
        },
        collection: {
          add_collection: true,
          edit_collection: true,
          remove_collection: true,
        },
      },
    };
    localStorage.setItem("activeUser", JSON.stringify(user));
    localStorage.setItem(
      "user-store",
      JSON.stringify({ state: { activeUser: user }, version: 0 }),
    );
    localStorage.setItem("schematic-layout-mode", "cards");
    localStorage.setItem("collection-details-layout-mode", "cards");
    localStorage.setItem("app-color-scheme", "dark");
    document.cookie = "token=selection-test; path=/";
    window.__copies = [];
    window.__downloads = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.__copies.push(value);
        },
      },
    });
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.href.startsWith("blob:")) window.__downloads++;
      else originalClick.call(this);
    };
  }, canCopy);
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Expose-Headers": "Content-Length,Content-Disposition",
    };
    try {
      if (request.method() === "OPTIONS")
        return request.respond({ status: 204, headers });
      if (
        !["fetch", "xhr"].includes(request.resourceType()) ||
        new URL(request.url()).origin === base
      )
        return request.continue();
      const url = new URL(request.url()),
        path = url.pathname;
      state.reads.push(path);
      let post = {};
      if (request.postData()) {
        if ((request.headers()["content-type"] || "").includes("application/json")) post = JSON.parse(request.postData());
        else for (const match of request.postData().matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) post[match[1]] = match[2];
      }
      if (request.method() !== "GET" && state.beforeWrite)
        await state.beforeWrite(path);
      let status = 200,
        body = {};
      if (path === "/collections/tree")
        body = { studio_id: studio, collections: state.nodes, ...(state.orderingEnabled ? { ordering_version: 1, layout_version: state.layoutVersion, root_sort_mode: state.rootMode } : {}) };
      else if (path === "/get-collections")
        body = {
          collections: state.nodes.map((node) => ({
            ...node,
            tags: [],
            tag_ids: [],
            schematicCount: state.members.get(node._id).size,
            image: { publicId: "x", url: "" },
          })),
          totalCount: state.nodes.length,
          page: 1,
          pageSize: 100,
        };
      else if (path === "/get-collections-list")
        body = {
          collections: state.nodes.map((node) => ({
            collection_id: node._id,
            collection_name: node.name,
          })),
        };
      else if (path === "/tags")
        body = {
          tags: [{ _id: tag, name: "Tree", version: 0 }],
          canManage: true,
        };
      else if (path === "/schematics" || path.startsWith("/get-collection/")) {
        const collectionId = path.startsWith("/get-collection/")
          ? path.split("/").at(-1)
          : null;
        const search = (url.searchParams.get("search") || "").toLowerCase();
        const filtered = all.filter(
          (row) =>
            !state.deleted.has(row._id) &&
            (!collectionId || state.members.get(collectionId)?.has(row._id)) &&
            (!url.searchParams.get("collections") || url.searchParams.get("collections").split(",").some(id => state.members.get(id)?.has(row._id))) &&
            row.name.toLowerCase().includes(search),
        );
        const pageNumber = Number(url.searchParams.get("page") || 1);
        const rows = filtered.slice((pageNumber - 1) * 100, pageNumber * 100).map(row => ({ ...row, isInCollection: state.members.get(url.searchParams.get("membershipCollectionId"))?.has(row._id) ?? false }));
        body = {
          schematics: rows,
          totalCount: filtered.length,
          page: pageNumber,
          pageSize: 100,
        };
        if (collectionId)
          body.collection = {
            ...state.nodes.find((node) => node._id === collectionId),
            tags: [],
            tag_ids: [],
            schematicCount: state.members.get(collectionId).size,
            image: { publicId: "x", url: "" },
            schematics: rows,
          };
      } else if (request.method() === "PATCH" && path.endsWith("/pin")) {
        state.mutations.push({ path, post });
        if (state.failure === "network") return request.abort("failed");
        if (state.failure === "missing") { status = 404; body = { message: "Not Found" }; }
        else if (post.layout_version !== state.layoutVersion || state.failure === "rejected") {
          status = 409; body = { message: "Collection order changed." };
        } else {
          const node = state.nodes.find(node => node._id === path.split("/").at(-2));
          node.is_pinned = post.is_pinned;
          state.layoutVersion++;
          body = { layout_version: state.layoutVersion, message: post.is_pinned ? "Collection pinned." : "Collection unpinned." };
        }
      } else if (request.method() === "PATCH" && (path.endsWith("/placement") || path === "/collections/order")) {
        state.mutations.push({ path, post });
        if (state.failure === "network") return request.abort("failed");
        if (post.layout_version !== state.layoutVersion || state.failure === "rejected") { status = 409; body = { message: "Collection order changed." }; }
        else {
          const parent = post.parent_id;
          const parentNode = state.nodes.find(node => node._id === parent);
          if (path === "/collections/order") {
            if (parent === null) state.rootMode = "alphabetical"; else parentNode.child_sort_mode = "alphabetical";
            for (const node of state.nodes.filter(node => node.parent_id === parent)) delete node.sort_order;
          } else {
            const id = path.split("/").at(-2);
            const node = state.nodes.find(node => node._id === id);
            const mode = parent === null ? state.rootMode : parentNode.child_sort_mode;
            const siblings = state.nodes.filter(value => value.parent_id === parent && value._id !== id).sort((a,b) => Number(b.is_pinned === true) - Number(a.is_pinned === true) || (mode === "manual" ? (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) : 0) || a.name.localeCompare(b.name));
            node.parent_id = parent; node.hierarchy_version++;
            if (post.placement.type !== "auto" || mode === "manual") {
              const index = post.placement.type === "before" ? siblings.findIndex(value => value._id === post.placement.collection_id) : siblings.length;
              siblings.splice(index, 0, node);
              siblings.forEach((value, i) => { value.sort_order = i; });
              if (parent === null) state.rootMode = "manual"; else parentNode.child_sort_mode = "manual";
            } else delete node.sort_order;
          }
          state.layoutVersion++;
          body = { layout_version: state.layoutVersion, message: "Collection order saved." };
        }
      } else if (path.startsWith("/update-collection/")) {
        state.mutations.push({ path, post });
        const node = state.nodes.find(node => node._id === path.split("/").at(-1));
        node.name = post.name; state.layoutVersion++;
        body = { message: "Collection saved." };
      } else if (path.startsWith("/remove-collection/")) {
        state.mutations.push({ path, post });
        const id = path.split("/").at(-1);
        if (state.nodes.some(node => node.parent_id === id)) { status=409; body={message:"Move child collections first."}; }
        else { state.nodes = state.nodes.filter(node => node._id !== id); state.members.delete(id); state.layoutVersion++; body={message:"Collection deleted."}; }
      } else if (path.endsWith("/fawe-string")) {
        if (state.copyDelay) await sleep(state.copyDelay);
        return request.respond({
          status: 200,
          headers,
          contentType: "text/plain",
          body: "//schematic load test",
        });
      } else if (path.endsWith("/file"))
        return request.respond({
          status: 200,
          headers,
          contentType: "application/octet-stream",
          body: fs.readFileSync(
            join(__dirname, "fixtures/preview-floor.schem"),
          ),
        });
      else if (path === "/schematics/bulk-download") {
        state.downloads++;
        return request.respond({
          status: 200,
          headers: { ...headers, "Content-Length": String(zip.length) },
          contentType: "application/zip",
          body: zip,
        });
      } else if (
        request.method() === "POST" &&
        (path.startsWith("/schematics/bulk-") ||
          path.startsWith("/add-schematics-to-collection/"))
      ) {
        state.mutations.push({ path, post });
        if (state.failure === "network") return request.abort("failed");
        const ids = post.schematicIds || [
          ...post.addedSchematicIds,
          ...post.removedSchematicIds,
        ];
        if (state.failure === "rejected") {
          status = 409;
          body = {
            outcome: "rejected",
            succeededIds: [],
            failed: ids.map((id) => ({ id, code: "BATCH_REJECTED" })),
            unknownIds: [],
            warnings: [],
            message: "Rejected for review.",
          };
        } else {
          if (path.endsWith("bulk-delete"))
            for (const id of ids) {
              state.deleted.add(id);
              for (const members of state.members.values()) members.delete(id);
            }
          else if (path.endsWith("bulk-move"))
            for (const id of ids) {
              state.members.get(post.sourceCollectionId).delete(id);
              state.members.get(post.destinationCollectionId).add(id);
            }
          else {
            const members = state.members.get(path.split("/").at(-1));
            for (const id of post.addedSchematicIds) members.add(id);
            for (const id of post.removedSchematicIds) members.delete(id);
          }
          body = {
            outcome: "committed",
            succeededIds: ids,
            failed: [],
            unknownIds: [],
            warnings: [],
            message: "Saved.",
          };
        }
      }
      return request.respond({
        status,
        headers,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (!request.isInterceptResolutionHandled())
        await request.abort().catch(() => { });
      if (
        !/Invalid InterceptionId|Target closed|Session closed/.test(
          error.message,
        )
      )
        errors.push(error.message);
    }
  });
  return { context, page, state };
}
module.exports = { setup, selectFirst, count, clickText, base, a, b, all, errors };

if (require.main === module) (async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
  });
  try {
    const { page, state } = await setup(browser);
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    await page.waitForSelector(".schematic-card__primary");
    assert.equal(
      await page.$$(".schematic-card__actions").then((items) => items.length),
      0,
    );
    await page.click(".schematic-card__primary");
    await page.waitForSelector(".schematic-copy-success");
    assert.equal(await page.evaluate(() => window.__copies.length), 1);
    await sleep(1400);
    assert.equal(await page.$(".schematic-copy-success"), null);
    state.copyDelay = 900;
    await page.click(".schematic-card__primary");
    await selectFirst(page);
    await count(page, 1);
    await sleep(1400);
    assert.equal(
      await page.evaluate(() => window.__copies.length),
      1,
      "late copy must be invalidated",
    );
    state.copyDelay = 0;
    assert.equal(
      await page
        .$$('.schematic-card input[type="checkbox"]')
        .then((items) => items.length),
      0,
    );
    assert.ok(
      await page.$(
        ".schematic-card--selected .schematic-copy-success--persistent",
      ),
    );
    assert.equal(
      await page.$eval(
        ".schematic-card--selected",
        (el) => getComputedStyle(el).borderColor,
      ),
      "rgb(52, 211, 153)",
    );
    await page.screenshot({ path: join(artifacts, "selected-desktop.png") });
    await page.click(".schematic-card__title");
    await count(page, 0);
    await page.click(".schematic-card__image-placeholder");
    await page.waitForFunction(() => window.__copies.length === 2);
    await sleep(1700);
    await count(page, 0);
    const dragBox = await (
      await page.$(".schematic-card__primary")
    ).boundingBox();
    await page.mouse.move(dragBox.x + 40, dragBox.y + 100);
    await page.mouse.down();
    await sleep(180);
    await page.mouse.move(dragBox.x + 60, dragBox.y + 100);
    await sleep(1200);
    await page.mouse.up();
    await count(page, 0);
    assert.equal(await page.evaluate(() => window.__copies.length), 2);
    const holdBox = await (
      await page.$(".schematic-card__primary")
    ).boundingBox();
    await page.mouse.move(holdBox.x + 30, holdBox.y + holdBox.height / 2);
    await page.mouse.down();
    await sleep(180);
    await count(page, 0);
    await sleep(320);
    await count(page, 1);
    await page.mouse.up();
    await count(page, 1);
    assert.equal(await page.evaluate(() => window.__copies.length), 2);
    await page.click(".schematic-card__primary", { offset: { x: 7, y: 7 } });
    await count(page, 0);
    await selectFirst(page);
    await page.hover(".schematic-card__demo-button");
    await sleep(250);
    await page.click(".schematic-card__demo-button");
    await page.waitForSelector('[role="dialog"]');
    await count(page, 1);
    assert.equal(await page.evaluate(() => window.__copies.length), 2);
    await page.keyboard.press("Escape");
    await sleep(400);
    await page.click(
      '.browse-schematics__header-actions button[aria-label="Next page"]',
    );
    await page.waitForFunction(
      () =>
        document.querySelector(".schematic-card__title")?.textContent ===
        "Asset 100",
    );
    await page.click(".schematic-card__primary");
    await count(page, 2);
    await page.click(
      '.browse-schematics__header-actions button[aria-label="Previous page"]',
    );
    await page.waitForSelector(".schematic-card--selected");
    await clickText(page, "Download ZIP");
    await page.waitForFunction(() => window.__downloads === 1);
    await count(page, 2);
    await clickText(page, "Delete", ".schematic-selection button");
    await page.waitForFunction(() =>
      document
        .querySelector('[role="dialog"]')
        ?.textContent.includes("2 schematics"),
    );
    assert.ok(await page.$('.action-confirm-modal__content'));
    await sleep(300);
    await page.screenshot({ path: join(artifacts, 'bulk-delete-confirmation.png') });
    await clickText(page, "Cancel");
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
    );
    await count(page, 2);
    state.failure = "rejected";
    await clickText(page, "Delete", ".schematic-selection button");
    await clickText(page, "Delete 2");
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
    );
    await count(page, 2);
    state.failure = null;
    await clickText(page, "Add to collection");
    await page.waitForSelector('input[placeholder="Choose collection"]');
    await page.click('input[placeholder="Choose collection"]');
    await clickText(page, "Forest / Trees", '[role="option"]');
    assert.ok(await page.$('.create-schematic-modal__header'));
    assert.ok(await page.$('input.create-schematic-modal__field-input'));
    await page.screenshot({ path: join(artifacts, 'bulk-add-collection.png') });
    await clickText(page, "Add 2");
    await count(page, 0);
    assert.ok(state.members.get(b).has(all[0]._id));
    assert.ok(state.members.get(b).has(all[100]._id));
    await selectFirst(page);
    await clickText(page, "Delete", ".schematic-selection button");
    const mutationCount = state.mutations.length;
    await page.evaluate((id) => {
      history.pushState({}, "", "/library/collections/" + id);
      dispatchEvent(new PopStateEvent("popstate"));
    }, a);
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
    );
    assert.equal(state.mutations.length, mutationCount);
    await page.waitForSelector(".schematic-card__primary");
    await selectFirst(page);
    await clickText(page, "Move to collection");
    await page.waitForSelector('input[placeholder="Choose collection"]');
    await page.click('input[placeholder="Choose collection"]');
    await clickText(page, "Forest / Trees", '[role="option"]');
    await clickText(page, "Move 1");
    await count(page, 0);
    assert.ok(!state.members.get(a).has(all[0]._id));
    assert.ok(state.members.get(b).has(all[0]._id));
    await selectFirst(page);
    await clickText(
      page,
      "Remove from collection",
      ".schematic-selection button",
    );
    await clickText(page, "Remove 1");
    await count(page, 0);
    assert.ok(!state.deleted.has(all[1]._id));
    assert.ok(!state.members.get(a).has(all[1]._id));
    await selectFirst(page);
    state.failure = "network";
    await clickText(page, "Delete", ".schematic-selection button");
    await clickText(page, "Delete 1");
    await page.waitForFunction(() =>
      document
        .querySelector(".schematic-selection")
        ?.textContent.includes("Result uncertain"),
    );
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await clickText(page, "Clear selection");
    await page.waitForFunction(() => document.querySelector(".schematic-selection")?.textContent.includes("Result uncertain") && !document.querySelector(".schematic-selection")?.textContent.includes("Selected:"));
    state.failure = null;
    await page.reload({ waitUntil: "networkidle0" });
    await selectFirst(page);
    await clickText(page, "Delete", ".schematic-selection button");
    await clickText(page, "Delete 1");
    await count(page, 0);
    assert.ok(state.deleted.has(all[2]._id));
    await selectFirst(page);
    await page.click(".schematic-card__primary", { button: "right" });
    await clickText(page, "Delete", '[role="menuitem"]');
    await clickText(page, "Delete", '[role="dialog"] button');
    await count(page, 0);
    assert.ok(state.deleted.has(all[3]._id));
    await page.waitForFunction(() =>
      document.activeElement?.matches(
        ".schematic-card__primary, [data-schematic-list]",
      ),
    );
    await selectFirst(page);
    const heapBefore = (await page.metrics()).JSHeapUsedSize;
    await clickText(page, "Select page");
    await count(page, 100);
    await sleep(500);
    const selectedPageHeapIncrease =
      (await page.metrics()).JSHeapUsedSize - heapBefore;
    assert.equal(
      await page
        .$$(".schematic-card--selected .schematic-copy-success--persistent")
        .then((items) => items.length),
      100,
    );
    await page.type(
      'input[placeholder="Search schematics or tags"]',
      "Asset 104",
    );
    await page.waitForFunction(
      () =>
        !document.querySelector(".schematic-selection") &&
        document.querySelector(".schematic-card__title")?.textContent ===
        "Asset 104",
    );
    await page.click('button[aria-label="Show schematics as rows"]');
    await page.waitForFunction(
      () => !document.querySelector(".schematic-card"),
    );
    await page.click('button[aria-label="Show schematics as cards"]');
    await page.waitForSelector(".schematic-card__primary");
    assert.equal(await page.$(".schematic-selection"), null);
    const readOnly = await setup(browser, false);
    await readOnly.page.goto(base + "/library", { waitUntil: "networkidle0" });
    await readOnly.page.focus(".schematic-card__primary");
    await readOnly.page.keyboard.down("Shift");
    await readOnly.page.keyboard.press("F10");
    await readOnly.page.keyboard.up("Shift");
    await clickText(readOnly.page, "Select", '[role="menuitem"]');
    await count(readOnly.page, 1);
    await readOnly.page.focus(".schematic-card__primary");
    await readOnly.page.keyboard.press("Space");
    await count(readOnly.page, 0);
    await readOnly.page.keyboard.press("Enter");
    await clickText(readOnly.page, "Select", '[role="menuitem"]');
    await count(readOnly.page, 1);
    await readOnly.page.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    assert.equal(
      await readOnly.page.$eval(
        ".schematic-card--selected .schematic-copy-success__check path",
        (path) => getComputedStyle(path).strokeDashoffset,
      ),
      "0px",
    );
    assert.ok(
      await readOnly.page.$eval(".schematic-card", (card) => {
        const primary = card.querySelector(".schematic-card__primary");
        const preview = card.querySelector(".schematic-card__demo-button");
        return (
          primary.parentElement === preview.parentElement &&
          !primary.contains(preview)
        );
      }),
    );
    const mobile = await setup(browser, true, true);
    await mobile.page.goto(base + "/library", { waitUntil: "networkidle0" });
    const button = await mobile.page.$(".schematic-card__primary");
    const box = await button.boundingBox();
    const client = await mobile.page.createCDPSession();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await sleep(950);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await count(mobile.page, 1);
    assert.equal(await mobile.page.evaluate(() => window.__copies.length), 0);
    await sleep(1200);
    await mobile.page.screenshot({
      path: join(artifacts, "selected-mobile.png"),
    });
    const rows = await setup(browser);
    await rows.page.goto(base + "/library", { waitUntil: "networkidle0" });
    await rows.page.click('button[aria-label="Show as rows"]');
    await rows.page.waitForSelector(".schematic-row__checkbox input");
    assert.ok(
      await rows.page.$eval(".schematic-row__actions", (actions) =>
        actions.lastElementChild.classList.contains("schematic-row__checkbox"),
      ),
    );
    await rows.page.click(".schematic-row__checkbox input");
    await count(rows.page, 1);
    assert.equal(await rows.page.evaluate(() => window.__copies.length), 0);
    assert.ok(await rows.page.$(".schematic-row--selected"));
    await rows.page.focus(".schematic-row__checkbox input");
    await rows.page.keyboard.press("Space");
    await count(rows.page, 0);
    await rows.page.click(".schematic-row__primary");
    await rows.page.waitForFunction(() => window.__copies.length === 1);
    await rows.page.waitForFunction(
      () => document.querySelector(".schematic-row__primary")?.getAttribute("aria-disabled") === "false",
    );
    const rowBox = await (
      await rows.page.$(".schematic-row__primary")
    ).boundingBox();
    await rows.page.mouse.move(rowBox.x + 90, rowBox.y + 20);
    await rows.page.mouse.down();
    await sleep(950);
    await rows.page.mouse.up();
    await count(rows.page, 1);
    assert.equal(await rows.page.evaluate(() => window.__copies.length), 1);
    const secondRow = (await rows.page.$$(".schematic-row__primary"))[1];
    const secondBox = await secondRow.boundingBox();
    await rows.page.mouse.move(
      secondBox.x + 90,
      secondBox.y + secondBox.height / 2,
    );
    await rows.page.mouse.down();
    await sleep(950);
    await count(rows.page, 2);
    await rows.page.mouse.up();
    await count(rows.page, 2);
    const toolbar = await rows.page.$eval(".schematic-selection", (el) => {
      const controls = el.querySelector(".schematic-selection__controls");
      return {
        text: el.textContent,
        wrap: getComputedStyle(controls).flexWrap,
        background: getComputedStyle(el).backgroundColor,
        y: [...controls.children].map(
          (child) => child.getBoundingClientRect().top,
        ),
        variants: [...controls.querySelectorAll("button")].map(
          (button) => button.dataset.variant,
        ),
      };
    });
    assert.equal(toolbar.wrap, "nowrap");
    assert.ok(!toolbar.text.includes("Done"));
    assert.ok(!toolbar.text.includes("across pages"));
    assert.ok(toolbar.variants.every((variant) => variant === "default"));
    assert.ok(toolbar.background.includes("0.65"), toolbar.background);
    await clickText(rows.page, "Clear selection");
    await count(rows.page, 0);
    await rows.page.click(".schematic-row__primary");
    await rows.page.waitForFunction(() => window.__copies.length === 2);
    await rows.page.waitForFunction(
      () => document.querySelector(".schematic-row__primary")?.getAttribute("aria-disabled") === "false",
    );
    await rows.page.click(".schematic-row__checkbox input");
    await count(rows.page, 1);
    await clickText(rows.page, "Delete", ".schematic-selection button");
    await clickText(rows.page, "Delete 1");
    await count(rows.page, 0);
    assert.ok(rows.state.deleted.has(all[0]._id));
    await rows.page.screenshot({ path: join(artifacts, "rows-desktop.png") });
    const memoryClient = await page.createCDPSession();
    await memoryClient.send("HeapProfiler.collectGarbage");
    const browserClient = await browser.target().createCDPSession();
    async function processRss() {
      const { processInfo } = await browserClient.send(
        "SystemInfo.getProcessInfo",
      );
      let total = 0;
      for (const info of processInfo) {
        try {
          const status = fs.readFileSync(`/proc/${info.id}/status`, "utf8");
          total +=
            Number(/^VmRSS:\s+(\d+)\s+kB/m.exec(status)?.[1] || 0) * 1024;
        } catch {
          /* Processes can exit while sampling. */
        }
      }
      assert.ok(total > 0, "Chromium process RSS is unavailable.");
      return total;
    }
    const memoryBefore = await processRss();
    let memoryPeak = memoryBefore;
    let memoryDone = false;
    const memoryDownload = page
      .evaluate(async () => {
        const { downloadSchematicArchive } =
          await import("/src/lib/schematicBulkActions.ts");
        const originalFetch = window.fetch;
        window.fetch = async (url, options) => {
          if (!String(url).endsWith("/schematics/bulk-download"))
            return originalFetch(url, options);
          let remaining = 64 * 1024 * 1024;
          return new Response(
            new ReadableStream({
              async pull(controller) {
                await new Promise((resolve) => setTimeout(resolve, 3));
                if (!remaining) {
                  controller.close();
                  return;
                }
                const size = Math.min(1024 * 1024, remaining);
                remaining -= size;
                controller.enqueue(new Uint8Array(size));
              },
            }),
            {
              headers: {
                "Content-Length": String(64 * 1024 * 1024),
                "Content-Type": "application/zip",
              },
            },
          );
        };
        try {
          await downloadSchematicArchive(
            ["memory-fixture"],
            new AbortController().signal,
          );
        } finally {
          window.fetch = originalFetch;
        }
      })
      .finally(() => {
        memoryDone = true;
      });
    while (!memoryDone) {
      memoryPeak = Math.max(memoryPeak, await processRss());
      await sleep(10);
    }
    await memoryDownload;
    const archiveProcessRssIncreaseMiB = Math.round(
      (memoryPeak - memoryBefore) / 1024 / 1024,
    );
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({
        passed: true,
        cases: [
          "copy timeout/cancellation",
          "whole-card toggle",
          "persistent overlay/border",
          "3D exception",
          "cross-page selection",
          "ZIP",
          "rejection retention",
          "add/move/remove/delete",
          "stale dialog",
          "uncertain outcome",
          "keyboard without copy",
          "reduced motion",
          "cursor-aligned menu order",
          "automatic selection exit",
          "translucent single-row toolbar",
          "row checkbox and bulk actions",
          "0.4-second mouse/touch hold",
          "hold movement/release cancellation",
        ],
        archiveProcessRssIncreaseMiB,
        selectedPageHeapIncreaseMiB: Math.round(
          selectedPageHeapIncrease / 1024 / 1024,
        ),
        artifacts,
      }),
    );
  } catch (error) {
    for (const page of await browser.pages())
      await page
        .screenshot({ path: join(artifacts, `failure-${Date.now()}.png`) })
        .catch(() => { });
    console.error("Browser artifacts:", artifacts);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
