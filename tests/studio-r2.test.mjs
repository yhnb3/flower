import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { objectHandler } from "../api/studio-r2.js";
import { createObjects } from "../api/_studio-objects.js";
import { createEditorSync } from "../src/studio/editor-sync.js";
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
    async get(id) {
      return structuredClone(rows.get(id));
    },
    async remove(id, expected) {
      assert.equal(rows.get(id)?.version, expected);
      rows.delete(id);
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
  const stats = { uploads: 0, downloads: 0, fail: false, offline: false };
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (stats.offline) throw Error("offline");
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
  const conflict = await stale.workspace.refresh();
  assert.match(conflict.error, /다른 기기/);
  assert.equal(conflict.items[0].conflict, true);
  assert.equal(conflict.items[0].remote, 0);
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

for (const mode of ["off", "new"]) {
  test(`editor autosync protects edits made during upload (${mode})`, async (t) => {
    const { device } = setup(t);
    const { workspace, local, r2 } = device(mode);
    const source = workspace.forNew;
    const store = source === "legacy" ? local : r2;
    const save = ({ source, version, ...row }) =>
      workspace.save(source, { ...row, pending: true }, version);
    const sync = createEditorSync(
      { ...project, source, version: 0 },
      workspace,
      save,
    );
    t.after(() => sync.close());
    const gate = Promise.withResolvers();
    const upload = workspace.upload;
    const sent = [];
    workspace.upload = async (row) => {
      sent.push([row.name, row.remote]);
      await gate.promise;
      return upload(row);
    };
    const edit = (name) =>
      sync.persist(
        { ...project.doc, name, modified: 2 },
        project.preview,
        () => {},
      );
    await edit("원본");
    const first = sync.flush();
    assert.equal(sync.flush(), first);
    await edit("수정본");
    assert.equal(store.rows.get(id).doc.name, "수정본");
    gate.resolve();
    await first;
    const saved = store.rows.get(id);
    assert.equal(saved.doc.name, "수정본");
    assert.equal(saved.pending, true);
    assert.equal(saved.remote, 1);
    await sync.flush();
    assert.deepEqual(sent, [
      ["원본", 0],
      ["수정본", 1],
    ]);
    assert.equal(store.rows.get(id).pending, false);
    const other = device(mode);
    const { items } = await other.workspace.refresh();
    assert.equal(items[0].doc.name, "수정본");
    assert.equal(items[0].remote, 2);
  });
}

for (const mode of ["off", "new"]) {
  test(`permanently deleting trash requires matching revision, account and trash state (${mode})`, async (t) => {
    const { device, db, stats } = setup(t);
    const { workspace } = device(mode);
    const source = workspace.forNew;
    const path = source === "r2" ? "/api/studio-r2" : "/api/studio";
    const table = source === "r2" ? "studio_r2_projects" : "studio_projects";
    const attempt = (revision, user = "alice") =>
      fetch(path + "?id=" + id + "&revision=" + revision, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + user },
      });
    await workspace.save(source, project, 0);
    const [active] = (await workspace.refresh()).items;
    await assert.rejects(workspace.purge(active));
    assert.equal((await attempt(active.remote)).status, 409);
    const pending = await workspace.save(
      source,
      { ...project, deleted: true, remote: active.remote },
      active.version,
    );
    await assert.rejects(workspace.purge(pending));
    const [trashed] = (await workspace.refresh()).items;
    assert.equal((await attempt(0)).status, 422);
    assert.equal((await attempt(trashed.remote, "bob")).status, 409);
    assert.equal((await attempt(active.remote)).status, 409);
    const second = device(mode).workspace;
    const old = (await second.refresh()).items[0];
    assert.equal(old.deleted, true);
    stats.offline = true;
    await assert.rejects(workspace.purge(trashed));
    assert.equal((await workspace.refresh()).items.length, 1);
    stats.offline = false;
    await second.save(
      source,
      { ...project, remote: old.remote, deleted: false },
      old.version,
    );
    await second.refresh();
    await assert.rejects(workspace.purge(trashed), { status: 409 });
    const [restored] = (await workspace.refresh()).items;
    assert.equal(restored.deleted, false);
    await workspace.save(
      source,
      { ...project, deleted: true, remote: restored.remote },
      restored.version,
    );
    const [current] = (await workspace.refresh()).items;
    await workspace.purge(current);
    const row = await db.get(
      "SELECT revision,payload FROM " + table + " WHERE user_id=? AND id=?",
      "alice",
      id,
    );
    assert.deepEqual(JSON.parse(row.payload), { purged: true });
    assert.equal(row.revision, current.remote + 1);
    assert.deepEqual((await workspace.refresh()).items, []);
    assert.deepEqual((await second.refresh()).items, []);
    assert.deepEqual((await device(mode).workspace.refresh()).items, []);
    await assert.rejects(
      workspace.upload({ ...current, deleted: false, remote: row.revision }),
      { status: 409 },
    );
    await assert.rejects(
      workspace.upload({ ...current, deleted: false, remote: 0 }),
      { status: 409 },
    );
  });

  test(`purge preserves an offline edit and lets it be copied to a new project (${mode})`, async (t) => {
    const { device } = setup(t);
    const a = device(mode).workspace,
      b = device(mode).workspace;
    const source = a.forNew;
    await a.save(source, project, 0);
    const [active] = (await a.refresh()).items;
    const [other] = (await b.refresh()).items;
    const name = "미전송 수정본";
    await b.save(
      source,
      { ...project, name, doc: { ...project.doc, name }, remote: other.remote },
      other.version,
    );
    await a.save(
      source,
      { ...project, remote: active.remote, deleted: true },
      active.version,
    );
    const [trash] = (await a.refresh()).items;
    await a.purge(trash);
    const { items, error } = await b.refresh();
    assert.match(error, /복사본/);
    assert.equal(items[0].purgedRemotely, true);
    assert.equal(items[0].pending, true);
    assert.equal(items[0].name, name);
    const copyId = crypto.randomUUID();
    await b.save(
      source,
      { ...project, name, id: copyId, doc: { ...items[0].doc, id: copyId } },
      0,
    );
    await b.pull(items[0]);
    assert.equal((await b.refresh()).error, "");
    const [copy] = (await a.refresh()).items;
    assert.equal(copy.name, name);
    assert.equal(copy.id, copyId);
    assert.equal((await a.open(copy)).doc.layers[0].src, src);
  });
}
test("purging R2 leaves the same legacy ID and shared image references intact", async (t) => {
  const { device } = setup(t);
  const { workspace } = device("new");
  const otherId = crypto.randomUUID();
  await workspace.save("legacy", project, 0);
  await workspace.save("r2", { ...project, deleted: true }, 0);
  await workspace.save(
    "r2",
    { ...project, id: otherId, doc: { ...project.doc, id: otherId } },
    0,
  );
  const { items } = await workspace.refresh();
  await workspace.purge(items.find((x) => x.deleted));
  const next = device("new").workspace;
  const result = await next.refresh();
  assert.equal(result.error, "");
  assert.equal(result.items.length, 2);
  assert.equal(result.items.find((x) => x.source === "legacy").id, id);
  const remaining = result.items.find((x) => x.source === "r2");
  assert.equal(remaining.id, otherId);
  assert.equal((await next.open(remaining)).doc.layers[0].src, src);
});
