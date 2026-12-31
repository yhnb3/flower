import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { objectHandler } from "../api/studio-r2.js";
import { createObjects } from "../api/_studio-objects.js";
import { createWorkspace } from "../src/studio/workspace.js";
import { studioHandler } from "../api/studio.js";

const id = crypto.randomUUID();
const src =
  "data:image/png;base64," + Buffer.alloc(1100000, 17).toString("base64");
const project = {
  id,
  preview: "data:image/jpeg;base64,AAAA",
  modified: 1,
  name: "샘플",
  pending: true,
  remote: 0,
  doc: {
    id,
    name: "샘플",
    version: 3,
    layers: [
      { src, x: 0, y: 0 },
      { src, x: 30, y: 0 },
    ],
    shapes: [],
    notes: [],
    strokes: [],
  },
};
function storage() {
  const rows = new Map();
  return {
    rows,
    close() {},
    async list() {
      return structuredClone([...rows.values()]);
    },
    async save(x, version) {
      assert.equal(rows.get(x.id)?.version ?? 0, version);
      const saved = structuredClone({ ...x, version: version + 1 });
      rows.set(x.id, saved);
      return structuredClone(saved);
    },
  };
}
function setup(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  const db = {
    run: async (s, ...args) => sqlite.prepare(s).run(...args),
    get: async (s, ...args) => sqlite.prepare(s).get(...args),
    all: async (s, ...args) => sqlite.prepare(s).all(...args),
  };
  const authenticate = async (r) => ({
    userId: r.headers.get("authorization")?.replace(/^Bearer /, ""),
    isAllowed: true,
  });
  const legacy = studioHandler(authenticate, () => db);
  const files = new Map();
  const url = (user, ref) =>
    "https://storage.test/" + encodeURIComponent(user) + "/" + ref.hash;
  const adapter = {
    exists: async (user, ref) =>
      files.get(url(user, ref))?.length === ref.bytes,
    sign: async (user, ref, write) =>
      write && files.has(url(user, ref)) ? null : url(user, ref),
  };
  const handler = objectHandler(
    authenticate,
    () => db,
    () => adapter,
  );
  const stats = { uploads: 0, downloads: 0, fail: false };
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path.startsWith("/api/")) {
      const req = new Request("https://app.test" + path, options);
      return path.startsWith("/api/studio-r2") ? handler(req) : legacy(req);
    }
    assert.ok(path.startsWith("https://storage.test/"));
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers?.Authorization, undefined);
    if (options.method === "PUT") {
      if (stats.fail) return new Response(null, { status: 503 });
      assert.equal(options.headers["If-None-Match"], "*");
      stats.uploads++;
      files.set(path, options.body.slice());
      return new Response(null);
    }
    stats.downloads++;
    const bytes = files.get(path);
    return bytes
      ? new Response(bytes, {
          headers: { "Content-Length": String(bytes.length) },
        })
      : new Response(null, { status: 404 });
  });
  function device(mode, user = "alice") {
    const local = storage(),
      r2 = storage();
    const workspace = createWorkspace(
      user,
      async () => user,
      mode,
      (_, objects) => (objects ? r2 : local),
    );
    return { workspace, local, r2 };
  }
  return { db, device, stats, files, handler };
}

test("opt-in does not migrate existing pending projects or change their images, including same IDs", async (t) => {
  const { db, device, stats } = setup(t);
  const old = device("off");
  assert.equal(old.workspace.forNew, "legacy");
  await old.workspace.save("legacy", project, 0);
  assert.equal((await old.workspace.refresh()).error, "");
  const snapshot = async () =>
    JSON.stringify([
      await db.all("select * from studio_projects"),
      await db.all("select * from studio_images"),
    ]);
  const before = await snapshot();
  const { workspace } = device("new");
  assert.equal(workspace.forNew, "r2");
  const existing = await workspace.refresh();
  assert.equal(existing.items[0].source, "legacy");
  assert.equal(existing.items[0].doc.layers[0].src, src);
  assert.equal(stats.uploads, 0);
  await workspace.save(workspace.forNew, project, 0);
  const result = await workspace.refresh();
  assert.equal(result.error, "");
  assert.equal(result.items.length, 2);
  assert.equal(stats.uploads, 2);
  assert.equal(await snapshot(), before);
  const { payload } = await db.get("select payload from studio_r2_projects");
  assert.ok(!payload.includes("base64"));
  assert.equal(JSON.parse(payload).doc.layers[0].image.bytes, 1100000);
  const other = device("existing");
  assert.equal(other.workspace.forNew, "legacy");
  const rows = await other.workspace.refresh();
  assert.equal(stats.downloads, 1);
  const remote = rows.items.find((x) => x.source === "r2");
  assert.equal(remote.doc.layers[0].src, undefined);
  const opened = await other.workspace.open(remote);
  assert.deepEqual(opened.doc, project.doc);
  assert.deepEqual(opened.preview, project.preview);
  const reads = stats.downloads;
  await other.workspace.open(opened);
  assert.equal(stats.downloads, reads);
  await other.workspace.save("r2", { ...project, remote: 1 }, opened.version);
  assert.equal((await other.workspace.refresh()).error, "");
  assert.equal(stats.uploads, 2);
  assert.equal(await snapshot(), before);
  assert.deepEqual((await device("new", "bob").workspace.refresh()).items, []);
  assert.equal((await device("off").workspace.refresh()).items.length, 1);
});

test("failed R2 write retains local pending copy, retry and conflict preserve original", async (t) => {
  const { db, device, stats } = setup(t);
  const { workspace, r2 } = device("new");
  await workspace.save("r2", project, 0);
  stats.fail = true;
  assert.ok((await workspace.refresh()).error);
  assert.deepEqual(r2.rows.get(id), { ...project, version: 1 });
  assert.equal(await db.get("select * from studio_r2_projects"), undefined);
  assert.equal(await db.get("select * from studio_projects"), undefined);
  stats.fail = false;
  assert.equal((await workspace.refresh()).error, "");
  const stale = device("new");
  await stale.workspace.save("r2", project, 0);
  assert.match((await stale.workspace.refresh()).error, /다른 기기/);
  assert.deepEqual(stale.r2.rows.get(id), { ...project, version: 1 });
  assert.equal(
    (await db.get("select revision from studio_r2_projects")).revision,
    1,
  );
});

test("damaged bytes do not replace a cached project and absent objects cannot be committed", async (t) => {
  const { device, files, db, handler } = setup(t);
  const first = device("new");
  await first.workspace.save("r2", project, 0);
  await first.workspace.refresh();
  const other = device("new");
  const { items } = await other.workspace.refresh();
  const cached = structuredClone(other.r2.rows.get(id));
  for (const bytes of files.values()) bytes[0] ^= 1;
  await assert.rejects(other.workspace.open(items[0]), /원본/);
  assert.deepEqual(other.r2.rows.get(id), cached);
  files.clear();
  const data = JSON.parse(
    (await db.get("select payload from studio_r2_projects")).payload,
  );
  const response = await handler(
    new Request("https://app.test/api/studio-r2?id=" + id, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "alice" },
      body: JSON.stringify({ data, revision: 1 }),
    }),
  );
  assert.equal(response.status, 422);
  assert.equal(
    (await db.get("select revision from studio_r2_projects")).revision,
    1,
  );
});

test("R2 signing scopes private objects to each account and only permits conditional uploads", async (t) => {
  t.mock.method(globalThis, "fetch", async (req) => {
    assert.equal(req.method, "HEAD");
    return new Response(null, { status: 404 });
  });
  const adapter = createObjects({
    R2_ACCOUNT_ID: "a".repeat(32),
    R2_BUCKET: "test-bucket",
    R2_ACCESS_KEY_ID: "test",
    R2_SECRET_ACCESS_KEY: "example",
  });
  const ref = { type: "image/jpeg", bytes: 3, hash: "b".repeat(64) };
  const put = new URL(await adapter.sign("alice", ref, true));
  const get = new URL(await adapter.sign("bob", ref, false));
  assert.notEqual(put.pathname, get.pathname);
  assert.equal(put.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(
    put.searchParams.get("X-Amz-SignedHeaders"),
    "content-length;content-type;host;if-none-match",
  );
  assert.equal(get.searchParams.get("X-Amz-SignedHeaders"), "host");
});

test("a missing remote file does not block unrelated pending uploads", async (t) => {
  const { device, db } = setup(t);
  const { workspace } = device("new");
  await workspace.refresh();
  const badId = crypto.randomUUID();
  await db.run(
    "INSERT INTO studio_projects VALUES (?,?,1,?)",
    "alice",
    badId,
    "{}",
  );
  await workspace.save("legacy", project, 0);
  assert.match((await workspace.refresh()).error, /받지 못했어요/);
  assert.equal(
    (await db.get("select revision from studio_projects where id=?", id))
      .revision,
    1,
  );
  assert.equal(
    (await db.get("select payload from studio_projects where id=?", badId))
      .payload,
    "{}",
  );
});

test("local-only Studio never creates or accesses an R2 store", async () => {
  const calls = [];
  const workspace = createWorkspace("local", null, "new", (_, objects) => {
    calls.push(!!objects);
    return storage();
  });
  assert.equal(workspace.forNew, "legacy");
  await workspace.refresh();
  assert.deepEqual(calls, [false]);
  await assert.rejects(workspace.save("r2", project, 0));
});

test("a previously pending edit stays on the legacy route after opt-in", async (t) => {
  const { db, device, stats } = setup(t);
  const { workspace, local } = device("new");
  await local.save({ ...project, status: "기기에 저장됨" }, 0);
  const result = await workspace.refresh();
  assert.equal(result.error, "");
  assert.equal(result.items[0].source, "legacy");
  assert.equal(result.items[0].pending, false);
  assert.equal(result.items[0].remote, 1);
  assert.equal(stats.uploads, 0);
  assert.equal(await db.get("select * from studio_r2_projects"), undefined);
  const saved = await db.get(
    "select payload from studio_projects where id=?",
    id,
  );
  assert.ok(JSON.parse(saved.payload).doc.layers[0].asset);
});
