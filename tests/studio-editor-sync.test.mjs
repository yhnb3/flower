import test from "node:test";
import assert from "node:assert/strict";
import { createEditorSync } from "../src/studio/editor-sync.js";

function setup(t, upload) {
  let current = { source: "legacy", version: 0, remote: 0 };
  const status = [];
  const workspace = {
    upload,
    async save(source, row, version) {
      if (current.version !== version) throw Error("다른 탭에서 수정했어요.");
      current = { ...row, source, version: version + 1 };
      return current;
    },
  };
  const save = (row) =>
    workspace.save(row.source, { ...row, pending: true }, row.version);
  const sync = createEditorSync(current, workspace, save, 10);
  t.after(() => sync.close());
  return {
    sync,
    status,
    read: () => current,
    edit: (name) =>
      sync.persist({ name }, "preview", (text) => status.push(text)),
    other: () => save({ ...current, name: "다른 탭" }),
  };
}

test("editing idle time uploads the latest version and never reports a failed save as synced", async (t) => {
  const sent = [];
  const done = Promise.withResolvers();
  const { sync, edit, read, status } = setup(t, async (row) => {
    sent.push(row.name);
    if (sent.length === 1) {
      done.resolve();
      throw Error("offline");
    }
    return 1;
  });
  await edit("초안");
  await edit("최종");
  await done.promise;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, ["최종"]);
  assert.equal(read().pending, true);
  assert.match(status.at(-1), /재시도/);
  await sync.flush();
  assert.equal(read().pending, false);
  assert.equal(status.at(-1), "동기화됨");
});

test("acknowledging a server upload cannot replace another tab's local document", async (t) => {
  const gate = Promise.withResolvers();
  const { sync, edit, other, read, status } = setup(t, () => gate.promise);
  await edit("편집 중");
  const flight = sync.flush();
  await other();
  gate.resolve(1);
  await flight;
  assert.equal(read().name, "다른 탭");
  assert.equal(read().pending, true);
  assert.notEqual(status.at(-1), "동기화됨");
});

test("closing while offline or in conflict keeps a recoverable local copy", async (t) => {
  const { sync, edit, read, status } = setup(t, async () => {
    throw Object.assign(Error("다른 기기의 변경 있음"), { status: 409 });
  });
  await edit("기기 복사본");
  await sync.flush();
  assert.match(status.at(-1), /복구/);
  await sync.close();
  assert.equal(read().pending, true);
  assert.equal(read().remote, 0);
  assert.equal(read().name, "기기 복사본");
});
