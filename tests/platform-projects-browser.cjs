const assert = require("node:assert/strict");
const puppeteer = require("../../mc-schematic-manager-server/node_modules/puppeteer");
const base = process.env.PLATFORM_PREVIEW_URL || "http://127.0.0.1:5173";
assert.match(base, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const owner = "1".repeat(24),
  studio = "2".repeat(24),
  tag = "f".repeat(24);
const projectA = "a".repeat(24),
  projectB = "b".repeat(24),
  asset = "d".repeat(24);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let checks = 0;
const check = (value, message) => {
  assert.ok(value, message);
  checks++;
};
async function click(page, text, selector = "button") {
  for (let attempt = 0; attempt < 60; attempt++) {
    const target =
      selector === "button" && (await page.$('[role="dialog"]'))
        ? '[role="dialog"] button'
        : selector;
    for (const node of await page.$$(target)) {
      if (
        await node.evaluate(
          (node, text) =>
            node.textContent.trim() === text &&
            node.getClientRects().length &&
            !node.disabled,
          text,
        )
      ) {
        await node.click();
        return;
      }
    }
    await wait(50);
  }
  throw new Error(`Visible control missing: ${text}`);
}
async function setup(browser, mobile = false, supported = true, interceptRequest) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({
    width: mobile ? 390 : 1440,
    height: 960,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluateOnNewDocument(
    ({ owner }) => {
      // Use the app's Vite module URL, including any dev-server HMR timestamp.
      window.__testImport = (path) => {
        const loaded = performance
          .getEntriesByType("resource")
          .find((entry) => new URL(entry.name).pathname === path);
        if (!loaded) throw new Error(`App module not loaded: ${path}`);
        return import(loaded.name);
      };
      if (localStorage.getItem("activeUser")) return;
      const user = {
        _id: owner,
        role: "owner",
        permissions: {
          schematic: {
            get_schematic: true,
            edit_schematic: true,
            download_schematic: true,
            remove_schematic: true,
          },
          collection: {
            add_collection: true,
            edit_collection: true,
            remove_collection: true,
          },
          profile: { studio_user_manager: true },
        },
      };
      localStorage.setItem("activeUser", JSON.stringify(user));
      localStorage.setItem(
        "user-store",
        JSON.stringify({ state: { activeUser: user }, version: 0 }),
      );
      localStorage.setItem("schematic-layout-mode", "rows");
      document.cookie = "token=project-test; path=/";
    },
    { owner },
  );
  const row = (_id, name) => ({
    _id,
    studio_id: studio,
    name,
    description: `${name} description`,
    revision: 0,
    is_pinned: false,
    created_at: "2026-12-11T00:00:00Z",
    last_updated: "2026-12-11T00:00:00Z",
  });
  const state = {
    projects: [row(projectA, "Bone Kingdom"), row(projectB, "Dragon House")],
    assetProject: projectA,
    reads: [],
    creates: [],
    assignments: [],
    permissionWrites: [],
    failCreate: false,
    rejectEdit: false,
    holdA: null,
    missingA: false,
    failAssignment: false,
    favorite: false,
    personalRevision: 0,
    pinWrites: [],
    holdPin: null,
    failPinStatus: 0,
    holdSearchQuery: "",
    holdSearch: null,
    holdList: null,
    failListStatus: 0,
    newAccount: false,
    supported,
  };
  const keys = new Map();
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    if (interceptRequest && await interceptRequest(request)) return;
    const url = new URL(request.url()),
      path = url.pathname,
      method = request.method();
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        "authorization,content-type,idempotency-key",
      "Access-Control-Allow-Methods": "GET,PUT,POST,PATCH,DELETE,OPTIONS",
      "Content-Type": "application/json",
    };
    let body = {},
      status = 200;
    if (method === "OPTIONS") return request.respond({ status: 204, headers });
    if (!["fetch", "xhr"].includes(request.resourceType()))
      return request.continue();
    state.reads.push({ path, query: url.search, method });
    if (path === "/platform/capabilities")
      body = {
        contract_version: 1,
        features: {
          project_catalog: state.supported,
          projects: state.supported,
        },
      };
    else if (path === "/collections/tree")
      body = {
        studio_id: studio,
        collections: [],
        ordering_version: 1,
        layout_version: 0,
        root_sort_mode: "alphabetical",
      };
    else if (path === "/schematics/personal-capabilities")
      body = { personal_state_version: 1, retrieval_receipts_version: 1 };
    else if (path === "/schematics/upload-capabilities")
      body = { review_contract_version: 1, max_file_bytes: 10485760 };
    else if (path === "/projects" && method === "GET") {
      const query = (url.searchParams.get("search") || "").toLowerCase();
      const rows = state.newAccount
        ? []
        : state.projects
            .filter((row) =>
              `${row.name} ${row.description}`.toLowerCase().includes(query),
            )
            .sort(
              (a, b) =>
                Number(b.is_pinned) - Number(a.is_pinned) ||
                Date.parse(b.created_at) - Date.parse(a.created_at) ||
                b._id.localeCompare(a._id),
            );
      const limit = Number(url.searchParams.get("limit") || 50),
        pageNumber = Number(url.searchParams.get("page") || 1);
      body = {
        projects: rows.slice((pageNumber - 1) * limit, pageNumber * limit),
        total: rows.length,
      };
      if (!query && state.holdList) await state.holdList;
      if (!query && state.failListStatus) {
        status = state.failListStatus;
        state.failListStatus = 0;
        body = { message: "Could not load projects." };
      }
      if (query && query === state.holdSearchQuery && state.holdSearch)
        await state.holdSearch;
    } else if (path === "/projects" && method === "POST") {
      const input = JSON.parse(request.postData()),
        key = request.headers()["idempotency-key"];
      state.creates.push({ key, input });
      if (!keys.has(key)) {
        const created = {
          ...row("c".repeat(24), input.name),
          description: input.description,
        };
        state.projects.push(created);
        keys.set(key, created);
      }
      if (state.failCreate) {
        state.failCreate = false;
        status = 503;
        body = { message: "Save result unconfirmed." };
      } else {
        status = 201;
        body = { project: keys.get(key), replayed: state.creates.length > 1 };
      }
    } else if (path.startsWith("/projects/member-permissions/")) {
      const input = JSON.parse(request.postData());
      state.permissionWrites.push(input);
      body = {
        member_id: path.split("/").at(-1),
        permissions: input.permissions,
        revision: input.expected_revision + 1,
      };
    } else if (/^\/projects\/[a-f\d]{24}$/.test(path)) {
      const id = path.split("/")[2];
      const project = state.projects.find((row) => row._id === id);
      const oldAccount = state.newAccount;
      if (method === "GET" && id === projectA && state.holdA) await state.holdA;
      if (!project || oldAccount || (id === projectA && state.missingA)) {
        status = 404;
        body = { message: "Project unavailable." };
      } else if (method === "PATCH") {
        const input = JSON.parse(request.postData());
        const pin = Object.hasOwn(input, "is_pinned");
        if (pin) {
          state.pinWrites.push({ id, ...input });
          if (state.holdPin) await state.holdPin;
        }
        if (state.rejectEdit || input.expected_revision !== project.revision) {
          status = 409;
          body = { message: "Project changed. Reload before saving." };
        } else if (pin && state.failPinStatus === 403) {
          state.failPinStatus = 0;
          status = 403;
          body = { message: "Pin permission denied." };
        } else {
          if (Object.hasOwn(input, "name")) project.name = input.name;
          if (Object.hasOwn(input, "description"))
            project.description = input.description;
          if (pin) project.is_pinned = input.is_pinned;
          project.revision++;
          body = project;
          if (pin && state.failPinStatus) {
            status = state.failPinStatus;
            state.failPinStatus = 0;
            body = { message: "Pin result unconfirmed." };
          }
        }
      } else if (method === "DELETE") {
        if (id === state.assetProject) {
          status = 409;
          body = {
            message:
              "Move or remove project assets before deleting this project.",
          };
        } else {
          state.projects = state.projects.filter((row) => row._id !== id);
          body = {
            deleted: true,
            project_id: id,
            revision: project.revision + 1,
          };
        }
      } else body = project;
    } else if (path === "/schematics/projects" && method === "PUT") {
      const input = JSON.parse(request.postData());
      state.assignments.push(input);
      state.assetProject = input.project_id;
      if (state.failAssignment) {
        state.failAssignment = false;
        status = 503;
        body = { message: "Assignment result unconfirmed." };
      } else body = { outcome: "committed", schematics: input.schematics };
    } else if (path === "/schematics") {
      const scope = url.searchParams.get("project");
      const items =
        scope && scope !== "all" && scope !== state.assetProject
          ? []
          : [
              {
                _id: asset,
                name: "Dragon Tower",
                tags: ["Stone"],
                tag_ids: [tag],
                project_id: state.assetProject,
                __v: 4,
                created_at: "2026-12-11",
                image: {},
                is_favorite: state.favorite,
                favorited_at: state.favorite ? "2026-12-11T00:00:00Z" : null,
                retrieval_count: 0,
                last_retrieved_at: null,
                personal_revision: state.personalRevision,
              },
            ];
      body = {
        schematics: items,
        totalCount: items.length,
        page: 1,
        pageSize: 100,
      };
    } else if (path === `/schematics/${asset}/favorite` && method === "PUT") {
      state.favorite = JSON.parse(request.postData()).favorite;
      state.personalRevision++;
      body = {
        _id: asset,
        is_favorite: state.favorite,
        favorited_at: state.favorite ? "2026-12-11T00:00:00Z" : null,
        retrieval_count: 0,
        last_retrieved_at: null,
        personal_revision: state.personalRevision,
      };
    } else if (path === "/tags")
      body = { tags: [{ _id: tag, name: "Stone" }], canManage: true };
    else if (path === "/get-collections-list") body = { collectionsList: [] };
    else if (path === "/get-collections")
      body = { collections: [], totalCount: 0 };
    else if (path === "/get-all-studio-users")
      body = {
        studio: {
          users: [
            {
              _id: "6".repeat(24),
              custom_id: "member-six",
              username: "Builder",
              role: "studio_user",
              project_permission_revision: 0,
              permissions: {
                schematic: {},
                collection: {},
                profile: {},
                project: {
                  read: false,
                  create: false,
                  edit: false,
                  delete: false,
                },
              },
            },
          ],
        },
      };
    else if (path === "/get-user-data")
      body = {
        _id: owner,
        username: "Owner",
        role: "owner",
        permissions: {
          schematic: {
            get_schematic: true,
            edit_schematic: true,
            download_schematic: true,
            remove_schematic: true,
          },
          collection: {
            add_collection: true,
            edit_collection: true,
            remove_collection: true,
          },
          profile: { studio_user_manager: true },
        },
        studio: { name: "Test studio" },
      };
    else if (path === "/schematics/personal-state")
      body = { personalStates: [], unavailableIds: [] };
    try {
      await request.respond({ status, headers, body: JSON.stringify(body) });
    } catch {
      /* Aborted old navigation. */
    }
  });
  return { page, state, errors, context };
}

async function navigate(page, path) {
  await page.evaluate((path) => {
    history.pushState({}, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

async function contextAction(page, label, action) {
  await waitDialogClosed(page);
  await page
    .locator(`button[aria-label="${label}"]`)
    .click({ button: "right" });
  await page.waitForSelector('[role="menu"]');
  await click(page, action, '[role="menuitem"]');
  await waitDialogEntered(page);
}
async function waitDialogEntered(page) {
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const style = getComputedStyle(dialog);
    return (
      style.opacity === "1" &&
      (style.transform === "none" || new DOMMatrix(style.transform).isIdentity)
    );
  });
}
async function waitDialogClosed(page) {
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
}
module.exports = { setup };

if (require.main === module)
  (async () => {
    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox"],
    });
    try {
      const { page, state, errors } = await setup(browser);
      await page.goto(base + "/library");
      await page.waitForSelector('nav[aria-label="Studio assets"]');
      await page.waitForFunction(() =>
        document.body.textContent.includes("Dragon Tower"),
      );
      check(
        !(await page.$('input[aria-label="Filter by project"]')),
        "global project filter removed",
      );
      check(!(await page.$('a[href$="/overview"]')), "no overview links");
      check(
        !(await page.$('.platform-nav [aria-label^="Actions for"]')),
        "sidebar ellipsis controls removed",
      );
      check(
        await page.$eval(
          'button[aria-label="Projects"]',
          (el) =>
            Math.abs(
              el.getBoundingClientRect().right -
                el.parentElement.getBoundingClientRect().right,
            ) < 1,
        ),
        "project heading fills row width",
      );
      const rail = await page.$eval(".platform-nav", (el) => {
        const rect = el.getBoundingClientRect();
        return { x: rect.left + 20, y: rect.bottom - 20 };
      });
      await page.mouse.click(rail.x, rail.y, { button: "right" });
      await page.waitForSelector('[role="menu"]');
      await click(page, "New Project", '[role="menuitem"]');
      await waitDialogEntered(page);
      check(
        await page.$eval('[role="dialog"]', (el) =>
          el.textContent.includes("Create project"),
        ),
        "blank sidebar context opens New Project",
      );
      await click(page, "Cancel");
      await waitDialogClosed(page);
      await page.focus(".platform-nav");
      await page.keyboard.down("Shift");
      await page.keyboard.press("F10");
      await page.keyboard.up("Shift");
      await page.waitForSelector('[role="menu"]');
      check(
        await page.evaluate(() =>
          [...document.querySelectorAll('[role="menuitem"]')].some(
            (el) => el.textContent === "New Project",
          ),
        ),
        "sidebar context also supports keyboard menu",
      );
      await page.keyboard.press("Escape");
      await page.mouse.click(rail.x, rail.y, { button: "right" });
      await click(page, "Collapse all", '[role="menuitem"]');
      await page.waitForFunction(
        () =>
          !document
            .querySelector(".platform-nav__scroll")
            ?.innerText.includes("Schematics"),
      );
      check(
        await page.$$eval(
          ".platform-nav__scroll button[aria-expanded]",
          (nodes) =>
            nodes
              .filter((node) => node.getClientRects().length > 0)
              .every((node) => node.getAttribute("aria-expanded") === "false"),
        ),
        "Collapse all closes every navigation section",
      );
      check(
        await page.evaluate(() => location.pathname === "/library"),
        "Collapse all preserves current page",
      );
      await page.click('button[aria-label="Projects"]');
      await page.waitForSelector('button[aria-label="Bone Kingdom"]');
      await wait(260);
      check(
        await page.$$eval(".platform-nav__branch[data-project-id]", (nodes) =>
          nodes.every((node) => node.getAttribute("aria-expanded") === "false"),
        ),
        "reopening Projects keeps each project collapsed",
      );
      await page.click('button[aria-label="Bone Kingdom"]');
      await page.waitForFunction(
        () =>
          document
            .querySelector('button[aria-label="Bone Kingdom"]')
            ?.getAttribute("aria-expanded") === "true",
      );
      await page.waitForSelector(
        'a[href="/projects/' + projectA + '/schematics"]',
      );
      check(
        !(await page.evaluate(() =>
          [...document.querySelectorAll("button")].some(
            (el) => el.textContent.trim() === "New project",
          ),
        )),
        "project create lives in context menu",
      );

      check(
        await page.$eval(
          '.navbar-modern__nav-button[aria-current="page"]',
          (el) => el.textContent.trim() === "Library",
        ),
        "Library navbar active for global workspace",
      );
      check(
        await page.$eval(
          ".platform-nav__projects",
          (el) =>
            el.firstElementChild.querySelector(
              'input[aria-label="Search projects"]',
            ) !== null,
        ),
        "project search sits above separated Projects heading",
      );
      const projectOrder = () =>
        page.$$eval(".platform-nav__branch[data-project-id]", (nodes) =>
          nodes.map((node) => node.dataset.projectId),
        );
      let releasePin;
      state.holdPin = new Promise((resolve) => {
        releasePin = resolve;
      });
      await page
        .locator('button[aria-label="Bone Kingdom"]')
        .click({ button: "right" });
      await click(page, "Pin to top", '[role="menuitem"]');
      await page.waitForSelector(
        'button[aria-label="Bone Kingdom"] [aria-label="Pinned project"]',
      );
      check(
        (await projectOrder())[0] === projectA,
        "pin moves project immediately before server response",
      );
      releasePin();
      state.holdPin = null;
      await page.waitForFunction(async () => {
        const { usePlatformStore } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        return usePlatformStore.getState().pendingPins.size === 0;
      });
      check(
        state.pinWrites[0].expected_revision === 0 &&
          state.pinWrites[0].is_pinned === true,
        "pin sends captured revision and strict value",
      );
      await page.reload();
      await page.waitForSelector(
        'button[aria-label="Bone Kingdom"] [aria-label="Pinned project"]',
      );
      check(
        (await projectOrder())[0] === projectA,
        "saved project pin survives reload",
      );
      state.failPinStatus = 403;
      await page
        .locator('button[aria-label="Bone Kingdom"]')
        .click({ button: "right" });
      await click(page, "Unpin project", '[role="menuitem"]');
      await page.waitForFunction(async () => {
        const { usePlatformStore } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        const store = usePlatformStore.getState();
        return !store.pendingPins.size && store.byId["a".repeat(24)]?.is_pinned;
      });
      check(
        state.projects.find((row) => row._id === projectA).is_pinned,
        "rejected unpin restores pinned position",
      );
      state.failPinStatus = 503;
      await page
        .locator('button[aria-label="Bone Kingdom"]')
        .click({ button: "right" });
      await click(page, "Unpin project", '[role="menuitem"]');
      await page.waitForFunction(async () => {
        const { usePlatformStore } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        return usePlatformStore.getState().uncertainPins.has("a".repeat(24));
      });
      await page
        .locator('button[aria-label="Bone Kingdom"]')
        .click({ button: "right" });
      check(
        await page.$$eval('[role="menuitem"]', (nodes) =>
          nodes.some(
            (el) =>
              /^(Unpin project|Pin to top)$/.test(el.textContent.trim()) &&
              el.hasAttribute("data-disabled"),
          ),
        ),
        "unknown pin result blocks another toggle",
      );
      await click(page, "Reload project", '[role="menuitem"]');
      await page.waitForFunction(async () => {
        const { usePlatformStore } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        const state = usePlatformStore.getState();
        return (
          !state.uncertainPins.size &&
          state.byId["a".repeat(24)]?.is_pinned === false
        );
      });
      check(true, "explicit reload reconciles unknown pin result");

      let releaseSearch;
      state.holdSearchQuery = "bone";
      state.holdSearch = new Promise((resolve) => {
        releaseSearch = resolve;
      });
      await page.type('input[aria-label="Search projects"]', "Bone");
      for (
        let i = 0;
        i < 100 &&
        !state.reads.some(
          (row) =>
            row.path === "/projects" && row.query.includes("search=Bone"),
        );
        i++
      )
        await wait(25);
      await page.click('input[aria-label="Search projects"]', {
        clickCount: 3,
      });
      await page.type('input[aria-label="Search projects"]', "Dragon House");
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".platform-nav__branch[data-project-id]")
            .length === 1 &&
          document
            .querySelector(".platform-nav__branch[data-project-id]")
            ?.textContent.includes("Dragon House"),
      );
      releaseSearch();
      state.holdSearch = null;
      await wait(100);
      check(
        (await projectOrder()).join() === projectB,
        "late old search cannot replace latest results",
      );
      check(
        await page.evaluate(async () => {
          const { usePlatformStore } = await window.__testImport(
            "/src/store/platform_store.ts",
          );
          return usePlatformStore.getState().projects.length === 2;
        }),
        "sidebar search does not filter upload destination catalog",
      );
      await page.click('button[aria-label="Clear project search"]');
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".platform-nav__branch[data-project-id]")
            .length === 2,
      );

      await page.type(
        'input[aria-label="Search projects"]',
        "No matching project",
      );
      await page.waitForFunction(() =>
        document.body.textContent.includes("No matching projects."),
      );
      check(
        (await projectOrder()).length === 0,
        "empty search does not display unrelated or current projects",
      );
      await page.click('button[aria-label="Clear project search"]');
      await page.waitForFunction(
        () =>
          document.querySelectorAll(".platform-nav__branch[data-project-id]")
            .length === 2,
      );

      const originals = [...state.projects];
      for (let i = 0; i < 101; i++)
        state.projects.push({
          _id: (10000 + i).toString(16).padStart(24, "0"),
          studio_id: studio,
          name: `Archive ${i}`,
          description: "",
          is_pinned: false,
          revision: 0,
          created_at: "2025-01-01T00:00:00Z",
          last_updated: "2025-01-01T00:00:00Z",
        });
      state.projects.push({
        _id: "e".repeat(24),
        studio_id: studio,
        name: "Beyond catalog",
        description: "",
        is_pinned: false,
        revision: 0,
        created_at: "2020-01-01T00:00:00Z",
        last_updated: "2020-01-01T00:00:00Z",
      });
      await page.evaluate(async () => {
        const { loadProjects } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        await loadProjects(false, true);
      });
      check(
        !(await projectOrder()).includes("e".repeat(24)),
        "large catalog target starts beyond loaded page",
      );
      await page.type('input[aria-label="Search projects"]', "Beyond catalog");
      await page.waitForSelector('button[aria-label="Beyond catalog"]');
      check(true, "project search finds results beyond first loaded page");
      await page.click('button[aria-label="Clear project search"]');
      await page.click('button[aria-label="Collapse navigation"]');
      await wait(360);
      check(
        await page.$eval('.platform-nav[data-collapsed="true"]', (rail) => {
          const r = rail.getBoundingClientRect();
          const toggle = rail
            .querySelector('button[aria-label="Expand navigation"]')
            .getBoundingClientRect();
          const icon = rail
            .querySelector('button[aria-label="Expand navigation"] svg')
            .getBoundingClientRect();
          return (
            toggle.left >= r.left &&
            toggle.right <= r.right &&
            icon.left >= r.left &&
            icon.right <= r.right &&
            Math.abs((toggle.left + toggle.right - r.left - r.right) / 2) < 1 &&
            Math.abs((icon.left + icon.right - r.left - r.right) / 2) < 1
          );
        }),
        "closed rail chevron is centered and stays inside the rail",
      );
      await page.hover('button[aria-label="Projects"]');
      await page.waitForSelector(".platform-nav__flyout [data-sub-menu-item]");
      check(
        await page.$eval(
          '.platform-nav__flyout [role="menuitem"]',
          (el) => el.textContent.trim() === "New Project",
        ),
        "New Project is first in long collapsed menu",
      );
      check(
        await page.$eval(".platform-nav__flyout", (menu) => {
          const create = menu.querySelector('[role="menuitem"]');
          const divider = menu.querySelector(".mantine-Menu-divider");
          const project = menu.querySelector("[data-sub-menu-item]");
          return (
            create &&
            divider &&
            project &&
            Boolean(
              create.compareDocumentPosition(divider) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            ) &&
            Boolean(
              divider.compareDocumentPosition(project) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            )
          );
        }),
        "creation control remains separated from project rows",
      );
      await page.keyboard.press("Escape");
      await page.click('button[aria-label="Expand navigation"]');
      await wait(360);
      state.projects = originals;
      await page.evaluate(async () => {
        const { loadProjects } = await window.__testImport(
          "/src/store/platform_store.ts",
        );
        await loadProjects(false, true);
      });

      const branch = 'button[aria-label="Projects"]';
      await page.click(branch);
      check(
        await page.$eval(
          branch,
          (el) => el.getAttribute("aria-expanded") === "false",
        ),
        "Projects click collapses branch",
      );
      check(
        await page.evaluate(() => location.pathname === "/library"),
        "Projects heading does not navigate",
      );
      await page.click(branch);
      await wait(260);
      check(
        await page.$eval(
          branch + " .platform-nav__chevron",
          (el) => getComputedStyle(el).transform !== "none",
        ),
        "expanded chevron rotates",
      );
      await page.click('button[aria-label="Bone Kingdom"]');
      check(
        await page.evaluate(() => location.pathname === "/library"),
        "project heading only toggles children",
      );
      if (
        await page.$eval(
          'button[aria-label="Bone Kingdom"]',
          (node) => node.getAttribute("aria-expanded") !== "true",
        )
      ) {
        await page.click('button[aria-label="Bone Kingdom"]');
      }
      await wait(260);
      await click(
        page,
        "Schematics",
        `a[href="/projects/${projectA}/schematics"]`,
      );
      await page.waitForFunction(
        () =>
          document.body.textContent.includes("Dragon Tower") &&
          document
            .querySelector(".library__breadcrumbs")
            ?.textContent.includes("Bone Kingdom") &&
          location.pathname.startsWith("/projects/"),
      );
      check(
        !(await page.$('a[href="/projects/' + projectA + '"]')),
        "project has no overview link",
      );
      await page.waitForFunction(() => {
        const el = document.querySelector(
          ".library__breadcrumbs .library__crumb",
        );
        if (!el?.isConnected) return false;
        const sample = document.createElement("span");
        sample.style.color = "var(--mantine-color-emerald-5)";
        document.body.append(sample);
        const matches =
          getComputedStyle(el).color === getComputedStyle(sample).color;
        sample.remove();
        return matches;
      });
      check(true, "breadcrumbs use primary green");
      check(
        await page.$eval(
          '.navbar-modern__nav-button[aria-current="page"]',
          (el) => el.textContent.trim() === "Library",
        ),
        "Library navbar remains active on project route",
      );

      await page.evaluate(() => {
        window.__modalMotionSamples = { upload: [], project: [] };
        window.__modalMotionObserver = new MutationObserver(() => {
          for (const [kind, selector] of [
            ["upload", ".create-schematic-modal__content"],
            ["project", ".app-modal__content"],
          ]) {
            const el = document.querySelector(selector);
            if (!el) continue;
            const style = getComputedStyle(el);
            window.__modalMotionSamples[kind].push({
              opacity: Number(style.opacity),
              transform: style.transform,
            });
          }
        });
        window.__modalMotionObserver.observe(document.body, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["style"],
        });
      });
      await click(page, "Upload Schematic");
      await page.waitForSelector('[role="dialog"] input[aria-label="Project"]');
      await waitDialogEntered(page);
      const uploadTransition = await page.$eval(
        '[role="dialog"]',
        (el) => getComputedStyle(el).transitionDuration,
      );
      check(
        await page.evaluate(() =>
          window.__modalMotionSamples.upload.some(
            (sample) => sample.opacity < 1 && sample.transform !== "none",
          ),
        ),
        "reference Upload modal has an animated entrance",
      );
      check(
        await page.$eval(
          '[role="dialog"] input[aria-label="Project"]',
          (el) => el.value === "Bone Kingdom",
        ),
        "upload captures project destination",
      );
      check(
        await page.$eval(
          ".create-schematic-modal__preview-column",
          (el) => el.querySelector(".project-destination") !== null,
        ),
        "project picker sits under preview",
      );
      check(
        !(await page.$(".create-schematic-modal__fields .project-destination")),
        "project picker removed from left fields",
      );
      await page.keyboard.press("Escape");
      await waitDialogClosed(page);

      await page.waitForSelector("[data-schematic-favorite]:not(:disabled)");
      await page.click("[data-schematic-favorite]");
      await page.waitForSelector(
        '[data-schematic-favorite][aria-pressed="true"]',
      );
      check(
        await page.$eval(
          "[data-schematic-favorite]",
          (el) => getComputedStyle(el).borderStyle === "solid",
        ),
        "row favorite has outlined button style",
      );
      check(
        await page.$eval(
          "[data-schematic-favorite] svg",
          (el) => el.getAttribute("fill") === "currentColor",
        ),
        "favorite star fills yellow",
      );

      await page.click('input[type="checkbox"][aria-label*="Select"]');
      await click(page, "Assign project");
      await page.waitForSelector('[role="dialog"] input[aria-label="Project"]');
      await page.click('[role="dialog"] input[aria-label="Project"]');
      await click(page, "Dragon House", '[role="option"]');
      state.failAssignment = true;
      await click(page, "Assign project");
      await page.waitForFunction(
        () =>
          document.querySelector('[role="dialog"] input[aria-label="Project"]')
            ?.disabled,
      );
      await click(page, "Assign project");
      await waitDialogClosed(page);
      check(
        JSON.stringify(state.assignments[0]) ===
          JSON.stringify(state.assignments[1]),
        "unknown assignment retries same versions/destination",
      );

      state.failCreate = true;
      await contextAction(page, "Projects", "New Project");
      await page.type('[role="dialog"] input', "New Realm");
      check(
        await page.$('[role="dialog"] .app-modal__field-input'),
        "project editor uses shared styled fields",
      );
      await click(page, "Save project");
      await page.waitForSelector('[role="alert"]');
      await click(page, "Cancel");
      await waitDialogClosed(page);
      await contextAction(page, "Projects", "New Project");
      await click(page, "Save project");
      await page.waitForFunction(
        () => location.pathname === `/projects/${"c".repeat(24)}/schematics`,
      );
      check(
        state.creates.length === 2 &&
          state.creates[0].key === state.creates[1].key,
        "unknown creation keeps idempotency key",
      );
      await page.evaluate(() => {
        window.__modalMotionSamples.project = [];
      });
      await contextAction(page, "New Realm", "Edit");
      check(
        await page.evaluate(() =>
          window.__modalMotionSamples.project.some(
            (sample) => sample.opacity < 1 && sample.transform !== "none",
          ),
        ),
        "Edit Project visibly fades/slides into view",
      );
      check(
        await page.$eval(
          '[role="dialog"]',
          (el, duration) =>
            getComputedStyle(el).transitionDuration === duration,
          uploadTransition,
        ),
        "Edit Project uses Upload entrance timing",
      );
      state.rejectEdit = true;
      await page.click('[role="dialog"] input', { clickCount: 3 });
      await page.type('[role="dialog"] input', "Draft stays");
      await click(page, "Save project");
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="alert"]')].some((el) =>
          el.textContent.includes("Project changed"),
        ),
      );
      check(
        await page.$eval(
          '[role="dialog"] input',
          (el) => el.value === "Draft stays",
        ),
        "edit conflict keeps draft",
      );
      await click(page, "Cancel");
      await waitDialogClosed(page);
      await contextAction(page, "New Realm", "Delete");
      check(
        await page.$(".action-confirm-modal__content"),
        "project deletion uses shared confirmation modal",
      );
      await click(page, "Delete project");
      await page.waitForFunction(() => location.pathname === "/library");
      check(
        !state.projects.some((row) => row._id === "c".repeat(24)),
        "empty project deletion returns to Library",
      );
      state.assetProject = projectA;
      await contextAction(page, "Bone Kingdom", "Delete");
      await click(page, "Delete project");
      await page.waitForSelector(".action-confirm-modal__error");
      check(
        state.projects.some((row) => row._id === projectA),
        "nonempty delete leaves project intact",
      );
      await click(page, "Cancel");
      await waitDialogClosed(page);

      await page.click('button[aria-label="Collapse navigation"]');
      await wait(360);
      await page.hover('button[aria-label="Library"]');
      await page.waitForSelector('[role="menu"]');
      check(
        await page.$('[role="menuitem"] a, a[role="menuitem"]'),
        "collapsed rail exposes child leaf menu",
      );
      await page.keyboard.press("Escape");
      await page.hover('button[aria-label="Projects"]');
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="menuitem"]')].some((el) =>
          el.textContent.includes("Bone Kingdom"),
        ),
      );
      await page.hover(`[data-sub-menu-item][data-project-id="${projectA}"]`);
      await page.waitForFunction(
        (id) => {
          const target = document.querySelector(
            `[data-sub-menu-item][data-project-id="${id}"]`,
          );
          const popup = document.getElementById(
            target?.getAttribute("aria-controls") || "",
          );
          return Boolean(popup?.querySelector('a[role="menuitem"]'));
        },
        {},
        projectA,
      );
      const projectPopup = await page.$eval(
        `[data-sub-menu-item][data-project-id="${projectA}"]`,
        (target) => `[id="${target.getAttribute("aria-controls")}"]`,
      );
      check(true, "collapsed Projects opens nested project asset menu");
      check(
        await page.$$eval(
          `${projectPopup} [role="menuitem"]`,
          (items) =>
            items
              .slice(0, 2)
              .map((item) => item.textContent.trim())
              .join(",") === "Edit,Delete",
        ),
        "project flyout puts Edit/Delete first",
      );
      check(
        await page.$eval(projectPopup, (menu) => {
          const divider = menu.querySelector(".mantine-Menu-divider");
          const asset = menu.querySelector('a[role="menuitem"]');
          const controls = [
            ...menu.querySelectorAll('button[role="menuitem"]'),
          ];
          return (
            divider &&
            asset &&
            controls.length > 0 &&
            controls.every((control) =>
              Boolean(
                control.compareDocumentPosition(divider) &
                  Node.DOCUMENT_POSITION_FOLLOWING,
              ),
            ) &&
            Boolean(
              divider.compareDocumentPosition(asset) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            )
          );
        }),
        "project controls are separated from asset types by a divider",
      );
      await page.waitForFunction(
        (selector) => {
          const parent = document
            .querySelector(".platform-nav__flyout:has([data-sub-menu-item])")
            ?.getBoundingClientRect();
          const child = document
            .querySelector(selector)
            ?.getBoundingClientRect();
          return (
            parent &&
            child &&
            parent.width > 0 &&
            child.width > 0 &&
            child.height > 0 &&
            (child.left >= parent.right + 1 || child.right <= parent.left - 1)
          );
        },
        {},
        projectPopup,
      );
      check(true, "project submenu opens beside parent without overlap");
      await page.hover(`${projectPopup} a[role="menuitem"]`);
      await click(page, "Schematics", `${projectPopup} a[role="menuitem"]`);
      await page.waitForFunction(
        () =>
          location.pathname === `/projects/${"a".repeat(24)}/schematics` &&
          document
            .querySelector(".library__breadcrumbs")
            ?.textContent.includes("Bone Kingdom"),
      );
      check(
        true,
        "pointer can enter submenu and navigate to project schematics",
      );
      await page.keyboard.press("Escape");
      await page.click('button[aria-label="Expand navigation"]');
      await wait(360);
      await click(page, "Show previous schematic view");
      await page.waitForFunction(
        () => !document.querySelector('nav[aria-label="Studio assets"]'),
      );
      await page.waitForSelector(".library__rail-title");
      check(
        await page.$(".library__rail-title"),
        "reference toggle shows original collection sidebar",
      );
      await click(page, "Show experimental workspace");
      await page.waitForSelector('nav[aria-label="Studio assets"]');
      check(true, "reference toggle returns to experimental view");
      await wait(350);
      await page.screenshot({
        path: "/tmp/platform-ui-desktop.png",
        fullPage: true,
      });

      await navigate(page, `/profile/${owner}`);
      await click(page, "View projects", "label");
      const permissionsSaved = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          new URL(response.url()).pathname.startsWith(
            "/projects/member-permissions/",
          ),
      );
      await click(page, "Save project access for Builder");
      await permissionsSaved;
      check(
        state.permissionWrites.length === 1 &&
          state.permissionWrites[0].expected_revision === 0,
        "project grants keep dedicated guarded save",
      );

      state.missingA = true;
      await navigate(page, `/projects/${projectA}/schematics`);
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="alert"]')].some((el) =>
          el.textContent.includes("Project unavailable"),
        ),
      );
      await navigate(page, `/projects/${projectB}/schematics`);
      await page.waitForFunction(
        (id) =>
          document
            .querySelector(".library__breadcrumbs")
            ?.textContent.includes("Dragon House") &&
          location.pathname.includes(id),
        {},
        projectB,
      );
      check(
        !(await page.$('[role="alert"]')),
        "old project error does not block new route",
      );
      state.missingA = false;
      let release;
      state.holdA = new Promise((resolve) => {
        release = resolve;
      });
      const before = state.reads.length;
      await navigate(page, `/projects/${projectA}/schematics`);
      for (
        let i = 0;
        i < 100 &&
        !state.reads
          .slice(before)
          .some((row) => row.path === `/projects/${projectA}`);
        i++
      )
        await wait(25);
      state.newAccount = true;
      await page.evaluate(async () => {
        const { useUserStore } = await window.__testImport(
          "/src/store/user_store.ts",
        );
        document.cookie = "token=another-account; path=/";
        useUserStore.getState().handleSetActiveUser({
          _id: "9".repeat(24),
          role: "studio_user",
          parent_user_id: "8".repeat(24),
          permissions: {
            schematic: { get_schematic: true },
            project: { read: true },
          },
        });
      });
      await navigate(page, "/library");
      release();
      state.holdA = null;
      await page.waitForFunction(() =>
        document.body.textContent.includes("No projects yet."),
      );
      check(
        await page.evaluate(async () => {
          const { usePlatformStore } = await window.__testImport(
            "/src/store/platform_store.ts",
          );
          return Object.keys(usePlatformStore.getState().byId).length === 0;
        }),
        "old-account replies cannot populate current cache",
      );
      check(errors.length === 0, errors.join("\n"));
      await page.close();

      const mobile = await setup(browser, true);
      await mobile.page.goto(base + `/projects/${projectB}/schematics`);
      await mobile.page.waitForSelector('button[aria-label="Open navigation"]');
      await mobile.page.click('button[aria-label="Open navigation"]');
      await mobile.page.waitForSelector(
        '[role="dialog"] nav[aria-label="Studio assets"]',
      );
      await wait(350);
      check(
        await mobile.page.$('[role="dialog"] button[aria-label="Projects"]'),
        "mobile uses same expandable navigation",
      );
      await mobile.page.screenshot({
        path: "/tmp/platform-ui-mobile.png",
        fullPage: true,
      });
      await mobile.page.close();

      const reduced = await setup(browser);
      await reduced.page.emulateMediaFeatures([
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);
      await reduced.page.goto(base + "/library");
      await reduced.page.waitForSelector('button[aria-label="Bone Kingdom"]');
      await contextAction(reduced.page, "Bone Kingdom", "Edit");
      check(
        await reduced.page.$eval(
          '[role="dialog"]',
          (el) => getComputedStyle(el).transitionDuration === "0s",
        ),
        "project entrance honors reduced motion",
      );
      await reduced.page.close();

      const legacy = await setup(browser, false, false);
      await legacy.page.goto(base + "/library");
      await legacy.page.waitForFunction(() =>
        document.body.textContent.includes("Dragon Tower"),
      );
      check(
        !(await legacy.page.$('nav[aria-label="Studio assets"]')),
        "unsupported APIs still use original workspace",
      );
      await legacy.page.close();
      console.log(`${checks} Project UI browser checks passed.`);
    } catch (error) {
      for (const page of await browser.pages()) {
        if (page.url().startsWith(base)) {
          console.error(
            "UI at failure:",
            await page.$eval("body", (el) => el.innerText.slice(-1800)),
          );
          await page
            .screenshot({
              path: "/tmp/platform-ui-failure.png",
              fullPage: true,
            })
            .catch(() => {});
        }
      }
      throw error;
    } finally {
      await browser.close();
    }
  })().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
