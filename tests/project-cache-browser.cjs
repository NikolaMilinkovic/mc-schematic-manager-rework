const assert = require("node:assert/strict");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const { setup } = require("./platform-projects-browser.cjs");
const base = process.env.PLATFORM_PREVIEW_URL || "http://127.0.0.1:5173";
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lists = (state) => state.reads.filter(
  ({ path, method, query }) => path === "/projects" && method === "GET" &&
    !new URLSearchParams(query).has("search"),
);
async function ready(page, failed = false) {
  await page.waitForSelector('nav[aria-label="Studio assets"]');
  await page.waitForFunction(async (failed) => {
    const { usePlatformStore } = await window.__testImport("/src/store/platform_store.ts");
    const state = usePlatformStore.getState();
    return !state.loading && (failed ? Boolean(state.error) : state.page > 0);
  }, {}, failed);
}
async function load(page, more = false, force = false) {
  await page.evaluate(async (more, force) => {
    const { loadProjects } = await window.__testImport("/src/store/platform_store.ts");
    await loadProjects(more, force);
  }, more, force);
}
async function focus(page) {
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) {
      dispatchEvent(new Event("blur"));
      dispatchEvent(new Event("focus"));
    }
  });
  await wait(150);
}
async function navigate(page, path) {
  await page.evaluate((path) => {
    history.pushState({}, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}
async function waitForLists(state, count) {
  for (let i = 0; i < 100 && lists(state).length < count; i++) await wait(25);
  assert.equal(lists(state).length, count);
}

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const { page, state, errors, context } = await setup(browser);
    for (let i = 0; i < 101; i++) state.projects.push({
      ...state.projects[0],
      _id: (10000 + i).toString(16).padStart(24, "0"),
      name: `Archive ${i}`,
      description: "",
      created_at: "2025-01-01T00:00:00Z",
    });
    let release;
    state.holdList = new Promise((resolve) => { release = resolve; });
    await page.goto(base + "/library");
    await page.waitForFunction(async () => {
      const { usePlatformStore } = await window.__testImport("/src/store/platform_store.ts");
      return usePlatformStore.getState().loading;
    });
    assert.equal(await page.evaluate(async () => {
      const { loadProjects } = await window.__testImport("/src/store/platform_store.ts");
      const pending = loadProjects();
      window.__projectLoads = Promise.all(Array.from({ length: 10 }, () => loadProjects()));
      return pending === loadProjects();
    }), true, "concurrent consumers share the initial request promise");
    await focus(page);
    assert.equal(lists(state).length, 1, "focus bursts do not duplicate the pending initial read");
    state.holdList = null;
    release();
    await page.evaluate(() => window.__projectLoads);
    await ready(page);
    await load(page);
    await focus(page);
    assert.equal(lists(state).length, 1, "loaded catalog is reused on focus and repeated reads");

    await page.evaluate(async () => {
      const { loadProjects } = await window.__testImport("/src/store/platform_store.ts");
      await Promise.all(Array.from({ length: 10 }, () => loadProjects(true)));
    });
    assert.equal(lists(state).length, 2, "concurrent load-more requests fetch only one next page");
    assert.equal(new URLSearchParams(lists(state)[1].query).get("page"), "2");
    await focus(page);
    await load(page);
    await load(page, true);
    assert.deepEqual(await page.evaluate(async () => {
      const { usePlatformStore } = await window.__testImport("/src/store/platform_store.ts");
      const { page, projects } = usePlatformStore.getState();
      return { page, count: projects.length };
    }), { page: 2, count: 103 }, "focus and cache reads preserve all loaded pages");
    assert.equal(lists(state).length, 2, "fully loaded catalogs do not request another page");

    await navigate(page, "/upload-schematic");
    await page.waitForFunction(() => !document.querySelector('nav[aria-label="Studio assets"]'));
    await navigate(page, "/library");
    await ready(page);
    assert.equal(lists(state).length, 2, "route remounts reuse the cached catalog");
    await page.type('input[aria-label="Search projects"]', "Bone Kingdom");
    await page.waitForFunction(() =>
      document.querySelectorAll(".platform-nav__branch[data-project-id]").length === 1,
    );
    const reads = state.reads.filter(({ path }) => path === "/projects").length;
    await focus(page);
    assert.equal(state.reads.filter(({ path }) => path === "/projects").length, reads,
      "focus does not refetch active project searches");
    await page.click('button[aria-label="Clear project search"]');
    await load(page, false, true);
    assert.equal(lists(state).length, 3, "explicit refresh bypasses the cache");
    assert.deepEqual(errors, []);
    await context.close();

    const empty = await setup(browser);
    empty.state.projects = [];
    await empty.page.goto(base + "/library");
    await ready(empty.page);
    await load(empty.page);
    await load(empty.page, true);
    await focus(empty.page);
    assert.equal(lists(empty.state).length, 1, "empty successful catalogs are cached");
    assert.deepEqual(empty.errors, []);
    await empty.context.close();

    const failed = await setup(browser);
    failed.state.failListStatus = 503;
    await failed.page.goto(base + "/library");
    await ready(failed.page, true);
    await load(failed.page);
    await ready(failed.page);
    await load(failed.page);
    assert.equal(lists(failed.state).length, 2, "failed reads remain retryable, successful retries are cached");

    let releaseOld, releaseNew;
    failed.state.holdList = new Promise((resolve) => { releaseOld = resolve; });
    await failed.page.evaluate(async () => {
      const { loadProjects } = await window.__testImport("/src/store/platform_store.ts");
      window.__oldProjectRead = loadProjects(false, true);
    });
    await waitForLists(failed.state, 3);
    failed.state.newAccount = true;
    failed.state.holdList = new Promise((resolve) => { releaseNew = resolve; });
    await failed.page.evaluate(async () => {
      const { useUserStore } = await window.__testImport("/src/store/user_store.ts");
      const { loadPlatformCapabilities, loadProjects } = await window.__testImport("/src/store/platform_store.ts");
      document.cookie = "token=another-account; path=/";
      useUserStore.getState().handleSetActiveUser({
        _id: "9".repeat(24),
        role: "studio_user",
        parent_user_id: "8".repeat(24),
        permissions: { schematic: { get_schematic: true }, project: { read: true } },
      });
      window.__newProjectRead = loadPlatformCapabilities().then(() => loadProjects());
    });
    await waitForLists(failed.state, 4);
    releaseOld();
    await failed.page.evaluate(() => window.__oldProjectRead);
    await failed.page.evaluate(async () => {
      const { loadProjects } = await window.__testImport("/src/store/platform_store.ts");
      window.__joiningProjectRead = loadProjects();
    });
    await wait(150);
    assert.equal(lists(failed.state).length, 4,
      "account changes discard old pending reads without clearing the new account's pending read");
    failed.state.holdList = null;
    releaseNew();
    await failed.page.evaluate(() => Promise.all([window.__newProjectRead, window.__joiningProjectRead]));
    await ready(failed.page);
    assert.equal(await failed.page.evaluate(async () => {
      const { usePlatformStore } = await window.__testImport("/src/store/platform_store.ts");
      return Object.keys(usePlatformStore.getState().byId).length;
    }), 0, "old account results cannot populate the new account cache");
    assert.deepEqual(failed.errors, []);
    await failed.context.close();
    console.log("Project cache browser checks passed");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
