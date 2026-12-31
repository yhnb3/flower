import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { studioHandler } from "../api/studio.js";
import { createCloud } from "../src/studio/cloud.js";

function setup() {
  const sqlite = new DatabaseSync(":memory:");
  const handler = studioHandler(
    async (r) =>
      r.headers.has("authorization")
        ? {
            userId: r.headers.get("authorization"),
            isAllowed: r.headers.get("authorization") !== "denied",
          }
        : null,
    () => ({
      run: async (sql, ...args) => sqlite.prepare(sql).run(...args),
      get: async (sql, ...args) => sqlite.prepare(sql).get(...args),
      all: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    }),
  );
  return (user, id = "", body) =>
    handler(
      new Request(
        "http://localhost/api/studio?" +
          (id.startsWith("asset=") ? id : "id=" + id),
        {
          method: body ? "PUT" : "GET",
          headers: {
            ...(user ? { authorization: user } : {}),
            "content-type": "application/json",
          },
          body: body && JSON.stringify(body),
        },
      ),
    );
}
const id = crypto.randomUUID();
const data = {
  id,
  modified: 1,
  name: "작업",
  preview: "data:image/jpeg;base64,AAAA",
  doc: {
    id,
    version: 3,
    name: "작업",
    layers: [null],
    notes: [],
    shapes: [],
    strokes: [],
  },
};
test("Studio account scope, limits and stale revision rejection", async () => {
  const call = setup();
  assert.equal((await call("")).status, 401);
  assert.equal((await call("denied")).status, 403);
  assert.equal(
    (await call("alice", id, { data: {}, revision: 0 })).status,
    422,
  );
  assert.equal(
    (await call("alice", id, { data: "a".repeat(3000000), revision: 0 }))
      .status,
    413,
  );
  assert.equal((await call("alice", id, { data, revision: 0 })).status, 200);
  assert.equal((await call("alice", id, { data, revision: 0 })).status, 409);
  assert.equal((await call("bob", id)).status, 404);
  assert.deepEqual(await (await call("bob")).json(), []);
  assert.deepEqual(await (await call("alice", id)).json(), {
    data,
    revision: 1,
  });
  assert.equal(
    (await call("alice", id, { data: { ...data, deleted: true }, revision: 1 }))
      .status,
    200,
  );
  assert.deepEqual(await (await call("alice")).json(), [{ id, revision: 2 }]);
});
test("Studio sync preserves concurrent device edits", async (t) => {
  const call = setup();
  t.mock.method(globalThis, "fetch", (url, options) =>
    call(
      options.headers.Authorization,
      url.includes("?asset=")
        ? url.split("?")[1]
        : new URL(url, "http://local").searchParams.get("id") || "",
      options.body && JSON.parse(options.body),
    ),
  );
  function client(row) {
    const store = {
      list: async () => (row ? [row] : []),
      save: async (x, version) => {
        assert.equal(version, row?.version ?? 0);
        return (row = { ...x, version: version + 1 });
      },
    };
    return {
      cloud: createCloud(async () => "user", store),
      read: () => row,
      edit: () => {
        row = { ...row, pending: true, version: row.version + 1 };
      },
    };
  }
  const src = "data:image/png;base64," + "A".repeat(3_600_000);
  const a = client({
      ...data,
      doc: { ...data.doc, layers: [{ src }] },
      remote: 0,
      pending: true,
      version: 1,
    }),
    b = client();
  await a.cloud.sync();
  await b.cloud.sync();
  assert.equal(b.read().remote, 1);
  assert.ok(b.read().doc.layers[0].src === src);
  a.edit();
  b.edit();
  await a.cloud.sync();
  assert.match(await b.cloud.sync(), /다른 기기/);
  assert.equal(b.read().pending, true);
  assert.equal(a.read().remote, 2);
});
