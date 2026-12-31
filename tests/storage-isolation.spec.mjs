import assert from "node:assert/strict";
import { browserType } from "./e2e-browser.mjs";

// The real IndexedDB implementation runs in a disposable browser profile.
// Never pass through to either deployed API or an external bucket.
const browser = await browserType.launch();
try {
  const page = await browser.newPage();
  const paths = [];
  await page.route("**/api/studio**", async (route) => {
    const url = new URL(route.request().url());
    paths.push(url.pathname);
    if (url.pathname === "/api/studio-r2")
      return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: [] });
  });
  await page.goto(process.env.APP_URL);
  const result = await page.evaluate(async () => {
    const { createWorkspace } = await import("/src/studio/workspace.js");
    const { createStore } = await import("/src/studio/storage.js");
    const scope = "fixture-" + crypto.randomUUID();
    const initial = createStore(scope);
    const id = crypto.randomUUID();
    const row = await initial.save(
      {
        id,
        name: "기존 작업",
        modified: 1,
        remote: 3,
        pending: false,
        doc: {
          id,
          order: ["", "", "단추", "", ""],
          layers: [{ src: "data:image/png;base64,AA==" }],
        },
      },
      0,
    );
    initial.close();
    const getToken = async () => "fixture";
    const next = createWorkspace(scope, getToken, "new");
    await next.save(
      next.forNew,
      { id, name: "새 작업", modified: 2, pending: true, remote: 0 },
      0,
    );
    const mixed = await next.refresh();
    next.close();
    const rollback = createWorkspace(scope, getToken, "off");
    const old = await rollback.refresh();
    rollback.close();
    const legacy = createStore(scope);
    const [stored] = await legacy.list();
    legacy.close();
    const r2 = createStore(scope, true);
    const [pending] = await r2.list();
    r2.close();
    return {
      row,
      stored,
      pending,
      mixed: mixed.items.map((x) => x.source),
      warning: !!mixed.error,
      old: old.items.map((x) => x.name),
    };
  });
  assert.deepEqual(result.stored, result.row);
  assert.equal(result.pending.pending, true);
  assert.deepEqual(result.mixed, ["r2", "legacy"]);
  assert.equal(result.warning, true);
  assert.deepEqual(result.old, ["기존 작업"]);
  assert.deepEqual(paths, ["/api/studio", "/api/studio-r2", "/api/studio"]);
} finally {
  await browser.close();
}
