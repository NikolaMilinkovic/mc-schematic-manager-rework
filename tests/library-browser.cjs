const assert = require("node:assert/strict");
const fs = require("node:fs");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const artifacts = fs.mkdtempSync(join(tmpdir(), "library-browser-"));
const base = process.env.LIBRARY_PREVIEW_URL || "http://127.0.0.1:5178";
assert.match(
  base,
  /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/,
  "Use a local frontend preview.",
);
const a = "a".repeat(24),
  b = "b".repeat(24),
  c = "c".repeat(24),
  studio = "d".repeat(24),
  tag = "e".repeat(24);
let nodes = [
  { _id: a, name: "Forest", parent_id: null, hierarchy_version: 0 },
  { _id: b, name: "Trees", parent_id: a, hierarchy_version: 0 },
  { _id: c, name: "Terrain", parent_id: null, hierarchy_version: 0 },
];
let failTree = false,
  conflictMove = false,
  createdParent,
  deleted = 0,
  moved = 0,
  assetDeletes = 0;
const treeReadDelays = [];
const schematics = Array.from({ length: 35 }, (_, i) => ({
  _id: String(i + 100).padStart(24, "0"),
  name: "Asset " + i,
  tags: ["Tree"],
  tag_ids: [tag],
  created_at: "2026-01-01T00:00:00.000Z",
  original_file_name: "tree.schem",
}));
const errors = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function clickText(page, text, scope = "body") {
  if (scope !== "body") await sleep(300);
  await page.waitForFunction(
    (text, scope) =>
      [...document.querySelectorAll(scope)].some((root) =>
        [...root.querySelectorAll("button")].some(
          (el) => el.textContent.trim() === text && !el.disabled,
        ),
      ),
    {},
    text,
    scope,
  );
  const buttons = await page.$$(scope + " button");
  for (const el of buttons) {
    if (
      (await el.evaluate((el, text) => el.textContent.trim() === text, text)) &&
      (await el.evaluate((el) => el.getClientRects().length > 0))
    ) {
      await el.click();
      return;
    }
  }
  throw new Error("Visible button missing: " + text);
}
async function waitPath(page, path) {
  await page
    .waitForFunction((path) => location.pathname === path, {}, path)
    .catch(async (error) => {
      console.log(
        "Route failure",
        await page.evaluate(() => ({
          path: location.pathname,
          notice: document.querySelector(".library__notice")?.textContent,
          prefs: Object.entries(localStorage).filter(([key]) =>
            key.startsWith("library:last-collection:"),
          ),
        })),
      );
      throw error;
    });
  await page.waitForSelector(
    ".library__body .browse-schematics, .library__body .collection-details__schematics-card",
  );
}
async function selectParent(page, label) {
  await page.click('[role="dialog"] input[aria-haspopup="listbox"]');
  await page.waitForSelector('[role="option"]');
  const options = await page.$$('[role="option"]');
  for (const el of options) {
    if (await el.evaluate((el, label) => el.textContent === label, label)) {
      await el.click();
      return;
    }
  }
  throw new Error("Parent option missing: " + label);
}
async function assertTypography(page) {
  const report = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts]
      .filter((face) => face.status === "loaded")
      .map((face) => face.family.replaceAll('"', ""));
    const unexpected = [...document.querySelectorAll("body *")]
      .filter((el) => {
        if (
          !el.getClientRects().length ||
          el.closest("code, pre, kbd, samp, svg")
        )
          return false;
        const hasText = [...el.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
        );
        if (!hasText && !el.matches("input, button, textarea, select"))
          return false;
        return !/^(?:"?Inter Tight"?|"?Sora"?)(?:,|$)/.test(
          getComputedStyle(el).fontFamily,
        );
      })
      .map((el) => ({
        tag: el.tagName,
        className: el.className,
        font: getComputedStyle(el).fontFamily,
      }));
    return { loaded, unexpected };
  });
  assert.ok(
    report.loaded.includes("Inter Tight"),
    "Body font must load locally",
  );
  assert.ok(report.loaded.includes("Sora"), "Heading font must load locally");
  assert.deepEqual(report.unexpected, []);
}
async function setup(browser, role = "owner") {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewport({ width: 1440, height: 900 });
  await page.evaluateOnNewDocument((role) => {
    const user = {
      _id: "phase2-" + role,
      role,
      permissions: {
        schematic: {
          get_schematic: true,
          edit_schematic: role === "owner",
          download_schematic: true,
          remove_schematic: role === "owner",
        },
        collection: {
          add_collection: role === "owner",
          edit_collection: role === "owner",
          remove_collection: role === "owner",
        },
      },
    };
    localStorage.setItem("activeUser", JSON.stringify(user));
    localStorage.setItem(
      "user-store",
      JSON.stringify({ state: { activeUser: user }, version: 0 }),
    );
    localStorage.setItem("app-color-scheme", "dark");
    localStorage.setItem("schematic-layout-mode", "rows");
    localStorage.setItem("collection-details-layout-mode", "rows");
    document.cookie = "token=phase2-test; path=/";
  }, role);
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    };
    if (request.method() === "OPTIONS")
      return request.respond({ status: 204, headers });
    if (!["fetch", "xhr"].includes(request.resourceType()))
      return request.continue();
    const path = new URL(request.url()).pathname;
    let status = 200,
      body = {};
    if (path === "/collections/tree") {
      const delay = treeReadDelays.shift();
      if (delay) await sleep(delay);
      status = failTree ? 503 : 200;
      body = failTree
        ? { message: "Tree temporarily unavailable" }
        : { studio_id: studio, collections: nodes };
    } else if (request.method() === "PATCH" && /^\/collections\//.test(path)) {
      const id = path.split("/")[2],
        node = nodes.find((n) => n._id === id),
        input = JSON.parse(request.postData());
      moved++;
      if (conflictMove) {
        conflictMove = false;
        node.hierarchy_version++;
        status = 409;
        body = {
          code: "COLLECTION_MOVE_CONFLICT",
          message:
            "This collection moved. Reload the tree and choose its parent again.",
        };
      } else if (node.hierarchy_version !== input.version) {
        status = 409;
        body = { message: "Stale move" };
      } else {
        node.parent_id = input.parent_id;
        node.hierarchy_version++;
        body = { collection: node, message: "Collection moved." };
      }
    } else if (request.method() === "POST" && path === "/add-new-collection") {
      const value = (name) =>
        new RegExp('name="' + name + '"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--').exec(
          request.postData(),
        )?.[1];
      createdParent = value("parent_id");
      assert.ok(createdParent !== undefined, "Create must include parent");
      const node = {
        _id: "9".repeat(24),
        name: value("collection_name"),
        parent_id: createdParent || null,
        hierarchy_version: 0,
      };
      nodes.push(node);
      status = 201;
      body = {
        collection: {
          ...node,
          tags: [],
          tag_ids: [],
          schematicCount: 0,
          image: { publicId: "x", url: "" },
        },
      };
    } else if (
      request.method() === "POST" &&
      path.startsWith("/remove-collection/")
    ) {
      const id = path.split("/").at(-1);
      if (nodes.some((n) => n.parent_id === id)) {
        status = 409;
        body = {
          message:
            "Move or remove child collections before deleting this collection.",
        };
      } else {
        nodes = nodes.filter((n) => n._id !== id);
        deleted++;
        body = { message: "Collection removed successfully." };
      }
    } else if (
      request.method() === "DELETE" &&
      path.startsWith("/schematics/")
    ) {
      assetDeletes++;
      body = { message: "Schematic deleted." };
    } else if (path.startsWith("/get-collection/")) {
      const node = nodes.find((n) => n._id === path.split("/").at(-1));
      if (!node) {
        status = 404;
        body = { message: "Collection not found" };
      } else
        body = {
          collection: {
            ...node,
            schematics,
            tags: ["Tree"],
            tag_ids: [tag],
            schematicCount: 35,
            image: { publicId: "x", url: "" },
          },
          totalCount: 35,
          page: 1,
          pageSize: 100,
        };
    } else if (path === "/get-collections") {
      const query = (
        new URL(request.url()).searchParams.get("search") || ""
      ).toLowerCase();
      const matches = nodes.filter(
        (node) =>
          node.name.toLowerCase().includes(query) ||
          (query === "tree" && node._id === a),
      );
      body = {
        collections: matches.map((node) => ({
          ...node,
          tags: [],
          tag_ids: [],
          schematicCount: 35,
          image: { publicId: "x", url: "" },
        })),
        totalCount: matches.length,
        page: 1,
        pageSize: 100,
      };
    } else if (path === "/get-collections-list")
      body = {
        collections: nodes.map((n) => ({
          collection_id: n._id,
          collection_name: n.name,
        })),
      };
    else if (path === "/tags")
      body = {
        tags: [{ _id: tag, name: "Tree", version: 0 }],
        canManage: role === "owner",
      };
    else if (path === "/schematics")
      body = { schematics, totalCount: 35, page: 1, pageSize: 100 };
    else if (request.method() !== "GET")
      throw new Error(
        "Unexpected mocked write " + request.method() + " " + path,
      );
    return request.respond({
      status,
      headers,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  return page;
}
(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await setup(browser);
    await page.goto(base + "/collections/" + b, { waitUntil: "networkidle0" });
    await waitPath(page, "/library/collections/" + b);
    await assertTypography(page);
    assert.equal(await page.$(".library__folders"), null);
    assert.equal(
      await page.$eval("body", (el) =>
        el.textContent.includes("No child collections."),
      ),
      false,
    );
    assert.deepEqual(
      await page.$$eval(".library__breadcrumbs a", (els) =>
        els.map((el) => el.textContent),
      ),
      ["Library", "Forest", "Trees"],
    );
    assert.ok(
      await page.$(
        `.library__sidebar a[href="/library/collections/${b}"][aria-current="page"]`,
      ),
    );
    await page.goto(base + "/", { waitUntil: "networkidle0" });
    await waitPath(page, "/library/collections/" + b);
    await page.click('.library__breadcrumbs a[href="/library"]');
    await waitPath(page, "/library");
    assert.equal(
      await page.$eval("body", (el) =>
        el.textContent.includes("Browse Schematics"),
      ),
      false,
    );
    assert.equal(
      await page.$eval("body", (el) =>
        el.textContent.includes("Refresh collections"),
      ),
      false,
    );
    assert.equal(await page.$(".browse-filters__toggle--active"), null);
    await page.click(".browse-filters__toggle");
    await page.waitForSelector(
      '.browse-filters__drawer input[placeholder="Search name or tags"]',
    );
    await page.type(
      '.browse-filters__drawer input[placeholder="Search name or tags"]',
      "Asset",
    );
    await page.waitForSelector(".browse-filters__toggle--active");
    await page.click('[aria-label="Close filters"]');
    await page.waitForSelector(".browse-filters__drawer", { hidden: true });
    const activeFilterColors = await page.$eval(
      ".browse-filters__toggle",
      (el) => {
        const style = getComputedStyle(el);
        return {
          color: style.color,
          border: style.borderTopColor,
          background: style.backgroundColor,
        };
      },
    );
    assert.equal(activeFilterColors.color, "rgb(34, 197, 94)");
    assert.equal(activeFilterColors.border, "rgb(22, 101, 52)");
    assert.notEqual(activeFilterColors.background, "rgba(0, 0, 0, 0)");
    await page.click('[aria-label="Clear schematic filters"]');
    await page.waitForSelector(".browse-filters__toggle--active", {
      hidden: true,
    });
    assert.equal(await page.$('[aria-label="Clear schematic filters"]'), null);
    assert.equal(
      await page.$eval(".library__folders", (el) =>
        Boolean(el.querySelector(".library__section-label")),
      ),
      false,
    );
    assert.equal(
      await page.$eval(
        ".library__folder-tile",
        (el) => el.querySelectorAll("svg").length,
      ),
      1,
    );
    assert.ok(
      await page.$eval(
        ".library__folder-tile",
        (el) => el.getBoundingClientRect().height <= 42,
      ),
    );
    assert.equal(
      await page.$$(".library__folder-tile").then((x) => x.length),
      2,
    );
    await page.click(`.library__folder-tile[href="/library/collections/${a}"]`);
    await waitPath(page, "/library/collections/" + a);
    await page.click(`.library__folder-tile[href="/library/collections/${b}"]`);
    await waitPath(page, "/library/collections/" + b);
    await page.goBack({ waitUntil: "networkidle0" });
    await waitPath(page, "/library/collections/" + a);
    await page.goForward({ waitUntil: "networkidle0" });
    await waitPath(page, "/library/collections/" + b);
    await page.reload({ waitUntil: "networkidle0" });
    await waitPath(page, "/library/collections/" + b);
    await page.screenshot({ path: join(artifacts, "library-desktop.png") });
    await page.click('[aria-label="Collapse collections"]');
    await page.waitForFunction(
      () =>
        Math.round(
          document.querySelector(".library__sidebar").getBoundingClientRect()
            .width,
        ) === 64,
    );
    assert.equal(
      await page.$eval(".library__folder-browser", (el) => el.inert),
      true,
    );
    await page.click('[aria-label="Expand collections"]');
    await page.waitForFunction(
      () =>
        Math.round(
          document.querySelector(".library__sidebar").getBoundingClientRect()
            .width,
        ) === 280,
    );
    const forest = '.library__sidebar a[href="/library/collections/' + a + '"]';
    await page.click(forest);
    await waitPath(page, "/library/collections/" + a);
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute("aria-current") === "page", {}, forest);
    assert.equal(await page.$eval(forest, el => el.getAttribute("aria-expanded")), "true");
    const historyBeforeToggle = await page.evaluate(() => history.length);
    await page.click(forest);
    await page.waitForSelector(
      '.library__sidebar a[href="/library/collections/' + b + '"]',
      { hidden: true },
    );
    await page.click(forest);
    await page.waitForSelector('.library__sidebar a[href="/library/collections/' + b + '"]');
    assert.equal(await page.evaluate(() => history.length), historyBeforeToggle);
    assert.equal(await page.$('.library__tree-toggle'), null);
    await page.focus(forest);
    await page.keyboard.press("Space");
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute("aria-expanded") === "false", {}, forest);
    await page.keyboard.press("Enter");
    await page.waitForFunction(selector => document.querySelector(selector)?.getAttribute("aria-expanded") === "true", {}, forest);
    await page.click('.library__sidebar a[href="/library/collections/' + b + '"]');
    await waitPath(page, "/library/collections/" + b);
    console.log(
      "Navigation passed: legacy redirect, collapsible sidebar/folders, breadcrumbs, history, reload, last folder.",
    );

    await page.type(
      '.library__sidebar input[aria-label="Search collections"]',
      "Tree",
    );
    await page.waitForFunction(
      () =>
        document
          .querySelector('nav[aria-label="Collection search results"]')
          ?.querySelectorAll("a").length === 2,
    );
    assert.deepEqual(
      await page.$$eval(
        'nav[aria-label="Collection search results"] a',
        (els) => els.map((el) => el.getAttribute("href")).sort(),
      ),
      ["/library/collections/" + a, "/library/collections/" + b],
    );
    await page.click('[aria-label="Clear collection search"]');
    await page.waitForSelector(
      '.library__sidebar nav[aria-label="Collection folders"]',
    );
    console.log(
      "Existing collection name/tag search retained in the folder rail.",
    );

    await clickText(page, "New collection");
    await page.waitForSelector(
      '[role="dialog"] input[placeholder="Enter collection name"]',
    );
    await page.type(
      '[role="dialog"] input[placeholder="Enter collection name"]',
      "Saplings",
    );
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 40;
      c.height = 40;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#166534";
      ctx.fillRect(0, 0, 40, 40);
      return c.toDataURL("image/png").split(",")[1];
    });
    fs.writeFileSync(
      join(artifacts, "collection-cover.png"),
      Buffer.from(png, "base64"),
    );
    await (
      await page.$('[role="dialog"] .img-input input[type="file"]')
    ).uploadFile(join(artifacts, "collection-cover.png"));
    await clickText(page, "Add Collection", '[role="dialog"]');
    await waitPath(page, "/library/collections/" + "9".repeat(24));
    assert.equal(createdParent, b);
    console.log("Nested collection creation passed.");

    await page.goto(base + "/library/collections/" + b, {
      waitUntil: "networkidle0",
    });
    await waitPath(page, "/library/collections/" + b);
    await page.click('[aria-label="Move collection"]');
    await page.waitForSelector('[role="dialog"]');
    await selectParent(page, "Terrain");
    conflictMove = true;
    await clickText(page, "Move", '[role="dialog"]');
    await page.waitForFunction(() =>
      document
        .querySelector('[role="dialog"]')
        ?.textContent.includes("This collection moved"),
    );
    await clickText(page, "Reload current location", '[role="dialog"]');
    await selectParent(page, "Terrain");
    await clickText(page, "Move", '[role="dialog"]');
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    await page.waitForFunction(() =>
      document
        .querySelector(".library__breadcrumbs")
        ?.textContent.includes("Terrain"),
    );
    assert.equal(nodes.find((n) => n._id === b).parent_id, c);
    assert.equal(moved, 2);
    console.log("Move conflict recovery and subtree move passed.");

    await clickText(page, "Details");
    await page.waitForSelector(
      '[role="dialog"] input[placeholder="Collection name"]',
    );
    await assertTypography(page);
    await clickText(page, "Remove", '[role="dialog"]');
    await page.waitForSelector(".action-confirm-modal__content");
    await clickText(page, "Remove", ".action-confirm-modal__content");
    await page.waitForSelector(".action-confirm-modal__error");
    assert.equal(deleted, 0);
    await clickText(page, "Cancel", ".action-confirm-modal__content");
    await page.waitForSelector(".action-confirm-modal__content", {
      hidden: true,
    });
    await page.click('[aria-label="Close collection details"]');
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    await page.goto(base + "/library/collections/" + "9".repeat(24), {
      waitUntil: "networkidle0",
    });
    await waitPath(page, "/library/collections/" + "9".repeat(24));
    await clickText(page, "Details");
    await page.waitForSelector(
      '[role="dialog"] input[placeholder="Collection name"]',
    );
    await clickText(page, "Remove", '[role="dialog"]');
    await page.waitForSelector(".action-confirm-modal__content");
    await clickText(page, "Remove", ".action-confirm-modal__content");
    await waitPath(page, "/library/collections/" + b);
    assert.equal(deleted, 1);
    console.log("Shared delete confirmation and child protection passed.");

    await clickText(page, "Details");
    await page.waitForSelector(
      '[role="dialog"] input[placeholder="Collection name"]',
    );
    await page.$eval(
      '[role="dialog"] input[placeholder="Collection name"]',
      (el) => el.focus(),
    );
    await page.keyboard.down("Control");
    await page.keyboard.press("A");
    await page.keyboard.up("Control");
    await page.keyboard.type("Unsaved collection draft");
    failTree = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(() =>
      document
        .querySelector(".library__notice")
        ?.textContent.includes("Tree temporarily unavailable"),
    );
    assert.equal(
      await page.$eval(
        '[role="dialog"] input[placeholder="Collection name"]',
        (el) => el.value,
      ),
      "Unsaved collection draft",
    );
    failTree = false;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(
      () => !document.querySelector(".library__notice")?.textContent.includes("Tree temporarily unavailable"),
    );
    assert.equal(
      await page.$eval(
        '[role="dialog"] input[placeholder="Collection name"]',
        (el) => el.value,
      ),
      "Unsaved collection draft",
    );
    await page.click('[aria-label="Close collection details"]');
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    console.log(
      "Focus refresh preserves unsaved collection draft through failure/retry.",
    );
    await page.waitForFunction(
      (id) =>
        Object.entries(localStorage).some(
          ([key, value]) =>
            key.startsWith("library:last-collection:") &&
            value === JSON.stringify(id),
        ),
      {},
      b,
    );
    const savedBefore = await page.evaluate(
      () =>
        Object.entries(localStorage).find(([key]) =>
          key.startsWith("library:last-collection:"),
        )[1],
    );
    failTree = true;
    await page.goto(base + "/", { waitUntil: "networkidle0" });
    await page.waitForFunction(() =>
      document.body.textContent.includes("Tree temporarily unavailable"),
    );
    assert.equal(
      await page.evaluate(
        () =>
          Object.entries(localStorage).find(([key]) =>
            key.startsWith("library:last-collection:"),
          )[1],
      ),
      savedBefore,
    );
    failTree = false;
    await clickText(page, "Retry collections");
    await waitPath(page, "/library/collections/" + b);
    await page.goto(base + "/library/collections/" + "8".repeat(24), {
      waitUntil: "networkidle0",
    });
    await waitPath(page, "/library");
    assert.ok(
      await page.evaluate(() =>
        document.body.textContent.includes("no longer available"),
      ),
    );
    await page.goto(base + "/", { waitUntil: "networkidle0" });
    await waitPath(page, "/library");
    console.log(
      "Failed tree retry, preference retention, missing collection fallback, explicit root passed.",
    );

    treeReadDelays.push(250, 0);
    await page.click(`.library__folder-tile[href="/library/collections/${a}"]`);
    await page.evaluate(async () => {
      const { useLibraryStore } = await import("/src/store/library_store.ts");
      await useLibraryStore.getState().fetchTree();
    });
    await sleep(350);
    await waitPath(page, "/library/collections/" + a);
    assert.ok(await page.$(".collection-details__schematics-card"));
    console.log("Overlapping tree reads keep the new route usable.");

    await page.setViewport({ width: 390, height: 844 });
    await page.goto(base + "/library/collections/" + b, {
      waitUntil: "networkidle0",
    });
    await waitPath(page, "/library/collections/" + b);
    await page.click('[aria-label="Open collections"]');
    await page.waitForSelector(
      '[role="dialog"] nav[aria-label="Collection folders"]',
    );
    await sleep(350);
    await page.click(`[role="dialog"] a[href="/library/collections/${a}"]`);
    await waitPath(page, "/library/collections/" + a);
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Mobile horizontal overflow",
    );
    const scroll = await page.evaluate(() => {
      const list = document.querySelector(
          ".collection-details__schematics-body",
        ),
        header = document.querySelector(".library__header"),
        y = header.getBoundingClientRect().y;
      list.scrollTop = 300;
      return {
        scrolled: list.scrollTop > 0,
        fixed: header.getBoundingClientRect().y === y,
      };
    });
    assert.deepEqual(scroll, { scrolled: true, fixed: true });
    await page.screenshot({ path: join(artifacts, "library-mobile.png") });
    assert.ok(
      await page.$eval(
        ".schematic-row",
        (el) => el.scrollWidth <= el.clientWidth,
      ),
      "Mobile row actions must stay within the row.",
    );
    await page.setViewport({ width: 1280, height: 480 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    console.log(
      "Mobile drawer, list scrolling, short-window and overflow checks passed.",
    );

    const member = await setup(browser, "studio_user");
    await member.goto(base + "/library/collections/" + b, {
      waitUntil: "networkidle0",
    });
    await waitPath(member, "/library/collections/" + b);
    assert.equal(await member.$('[aria-label="Move collection"]'), null);
    assert.ok(
      !(await member.evaluate(() =>
        [...document.querySelectorAll("button")].some(
          (el) => el.textContent.trim() === "New collection",
        ),
      )),
    );
    await clickText(member, "Details");
    await member.waitForSelector(
      '[role="dialog"] input[placeholder="Collection name"]',
    );
    assert.equal(
      await member.$eval(
        '[role="dialog"] input[placeholder="Collection name"]',
        (el) => el.disabled,
      ),
      true,
    );

    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(base + "/library", { waitUntil: "networkidle0" });
    await waitPath(page, "/library");
    await page.click(".schematic-row__button--danger");
    await page.waitForSelector(".action-confirm-modal__content");
    await clickText(page, "Cancel", ".action-confirm-modal__content");
    await page.waitForSelector(".action-confirm-modal__content", {
      hidden: true,
    });
    assert.equal(assetDeletes, 0);
    await page.click(".schematic-row__button--danger");
    await page.waitForSelector(".action-confirm-modal__content");
    await clickText(page, "Delete", ".action-confirm-modal__content");
    await page.waitForSelector(".action-confirm-modal__content", {
      hidden: true,
    });
    assert.equal(assetDeletes, 1);
    console.log("Existing schematic delete confirmation still works.");
    const tagsOwner = await setup(browser);
    await tagsOwner.goto(base + "/settings/tags", {
      waitUntil: "networkidle0",
    });
    await tagsOwner.waitForSelector(".tag-settings__row");
    await assertTypography(tagsOwner);
    assert.deepEqual(
      await tagsOwner.evaluate(() => {
        const panel = document.querySelector(".tag-settings__create-panel");
        const form = panel.querySelector("form").getBoundingClientRect();
        const search = panel
          .querySelector('input[aria-label="Search tags"]')
          .getBoundingClientRect();
        return {
          below: search.top > form.bottom,
          fullWidth: search.width >= form.width - 2,
        };
      }),
      { below: true, fullWidth: true },
    );
    const rowBorder = await tagsOwner.$eval(
      ".tag-settings__row",
      (el) => getComputedStyle(el).borderColor,
    );
    await tagsOwner.hover(".tag-settings__row .tag-settings__button--danger");
    await sleep(250);
    assert.equal(
      await tagsOwner.$eval(
        ".tag-settings__row",
        (el) => getComputedStyle(el).borderColor,
      ),
      rowBorder,
    );
    const tagsMember = await setup(browser, "member");
    await tagsMember.goto(base + "/settings/tags", {
      waitUntil: "networkidle0",
    });
    await tagsMember.waitForSelector(
      '.tag-settings__create-panel input[aria-label="Search tags"]',
    );
    assert.equal(await tagsMember.$(".tag-settings__create-panel form"), null);
    console.log(
      "Tags search panel and isolated delete hover passed for owner/member.",
    );
    const upload = await setup(browser);
    await upload.goto(base + "/upload-schematic", {
      waitUntil: "networkidle0",
    });
    await assertTypography(upload);
    console.log(
      "Locally loaded typography consistent across Library, portal drawer, Tags and Upload.",
    );
    assert.deepEqual(errors, []);
    console.log("Read-only member checks passed; no browser page errors.");
    console.log("Browser artifacts: " + artifacts);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
