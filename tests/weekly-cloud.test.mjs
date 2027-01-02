import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createWeeklyHandler } from "../api/weekly.js";
import { createWeeklyRepository } from "../api/_planner-repository.js";
import { MAX_WEEKLY_BYTES } from "../shared/weekly-contract.js";
import { createWeeklySession } from "../src/weekly/cloud.js";
import { emptyList, emptyWeek } from "../src/weekly/week.js";

const empty = () => ({ weeks: {}, reminders: emptyList() });
function storage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index],
    removeItem: (key) => values.delete(key),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}
function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const repository = createWeeklyRepository(
    { TURSO_DATABASE_URL: "memory", TURSO_AUTH_TOKEN: "test" },
    () => ({
      run: async (sql, ...args) => db.prepare(sql).run(...args),
      get: async (sql, ...args) => db.prepare(sql).get(...args),
    }),
  );
  const handler = createWeeklyHandler({
    repository,
    authenticate: async (request) => {
      const userId = request.headers.get("authorization")?.slice(7);
      return userId ? { userId, isAllowed: userId !== "denied" } : null;
    },
  });
  const fetchImpl = (path, options) => {
    assert.equal(path, "/api/weekly");
    return handler(new Request("http://localhost" + path, options));
  };
  function connect(user, local = storage(), transport = fetchImpl) {
    const session = createWeeklySession({
      scope: user,
      storage: local,
      getToken: async () => user,
      fetchImpl: transport,
    });
    t.after(() => session.close());
    return session;
  }
  return { db, handler, fetchImpl, connect };
}
function record() {
  const week = emptyWeek();
  week.memo = "주간 메모";
  week.월memo = "월요일 메모";
  week.lists.월.items.push(
    { id: "done", title: "완료", done: true },
    { id: "open", title: "배송", done: false },
  );
  week.lists.화.draft = "입력 중";
  return {
    weeks: { "2026-12-28": week },
    reminders: {
      items: [{ id: "remind", title: "점검", done: true }],
      draft: "새 항목",
    },
  };
}

test("weekly API checks access and rejects malformed, oversized or foreign fields", async (t) => {
  const { handler, db } = setup(t);
  async function put(data, user = "user") {
    return handler(
      new Request("http://localhost/api/weekly", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + user,
        },
        body: JSON.stringify({ data, revision: 0 }),
      }),
    );
  }
  assert.equal(
    (await handler(new Request("http://localhost/api/weekly"))).status,
    401,
  );
  assert.equal((await put(record(), "denied")).status, 403);
  assert.equal((await put({ ...record(), userId: "other" })).status, 422);
  assert.equal(
    (await put({ ...empty(), weeks: { "2026-12-29": emptyWeek() } })).status,
    422,
  );
  const invalid = record();
  const duplicate = record();
  duplicate.reminders.items[0].id = "open";
  assert.equal((await put(duplicate)).status, 422);
  invalid.weeks["2026-12-28"].lists.월.items[0].done = 1;
  assert.equal((await put(invalid)).status, 422);
  const unknownCategory = record();
  unknownCategory.weeks["2026-12-28"].lists.월.items[0].categoryId = "missing";
  assert.equal((await put(unknownCategory)).status, 422);
  for (const categories of [
    [order, order],
    [{ ...order, name: "  " }],
    [{ ...order, color: "unsupported" }],
  ]) {
    assert.equal((await put({ ...record(), categories })).status, 422);
  }
  const invalidReminder = { ...record(), categories: [order] };
  invalidReminder.reminders.items[0].categoryId = order.id;
  assert.equal((await put(invalidReminder)).status, 422);
  const oversized = record();
  oversized.reminders.draft = "a".repeat(MAX_WEEKLY_BYTES);
  assert.equal((await put(oversized)).status, 413);
  assert.equal((await put(record())).status, 200);
  assert.equal((await put(record())).status, 409);
  assert.equal(
    db.prepare("select count(*) count from weekly_planner_state").get().count,
    1,
  );
  assert.equal(
    db
      .prepare(
        "select count(*) count from sqlite_master where name='planner_state'",
      )
      .get().count,
    0,
  );
});

test("fresh devices load tasks, memos, drafts, reminders and atomic rollover without preview imports", async (t) => {
  const { connect } = setup(t);
  const local = storage();
  local.setItem(
    "hwa-weekly-preview:v1:reminders",
    JSON.stringify(record().reminders),
  );
  const a = connect("a", local);
  await a.open();
  assert.deepEqual(a.getSnapshot().data, empty());
  a.edit(record());
  await a.flush();
  assert.equal(a.getSnapshot().revision, 1);
  const b = connect("b", local);
  await b.open();
  assert.deepEqual(b.getSnapshot().data, empty());
  const second = connect("a");
  await second.open();
  assert.deepEqual(second.getSnapshot().data, record());
  second.rollover(new Date(2027, 0, 4));
  await second.flush();
  const third = connect("a");
  await third.open();
  const { data, revision } = third.getSnapshot();
  assert.equal(revision, 2);
  assert.deepEqual(
    data.weeks["2026-12-28"].lists.월.items.map((t) => t.id),
    ["done"],
  );
  assert.deepEqual(
    data.weeks["2027-01-04"].lists.월.items.map((t) => t.id),
    ["open"],
  );
  assert.equal(data.weeks["2026-12-28"].lists.화.draft, "입력 중");
  assert.deepEqual(data.reminders, record().reminders);
});

const order = { id: "order", name: "발주", color: "blue" };
const sample = { id: "sample", name: "샘플", color: "rose" };

test("draft category conflicts retain the typed title and can be resolved independently", async (t) => {
  const { connect } = setup(t);
  const a = connect("draft"),
    b = connect("draft");
  await a.open();
  const initial = { ...record(), categories: [order, sample] };
  a.edit(initial);
  await a.flush();
  await b.open();
  const left = structuredClone(initial),
    right = structuredClone(initial);
  left.weeks["2026-12-28"].lists.화.draftCategoryId = order.id;
  right.weeks["2026-12-28"].lists.화 = {
    ...right.weeks["2026-12-28"].lists.화,
    draft: "검수",
    draftCategoryId: sample.id,
  };
  a.edit(left);
  b.edit(right);
  await a.flush();
  await b.flush();
  const conflict = b.getSnapshot().data.conflicts[0];
  assert.equal(conflict.key, "draftCategory:2026-12-28/화");
  assert.equal(b.resolve(conflict, order.id, "custom", "other"), false);
  assert.ok(b.resolve(conflict, order.id, "alternative"));
  await b.flush();
  await a.refresh();
  assert.deepEqual(a.getSnapshot().data.weeks["2026-12-28"].lists.화, {
    items: [],
    draft: "검수",
    draftCategoryId: sample.id,
  });
});

test("categories are optional, account-scoped and preserved across concurrent edits and rollover", async (t) => {
  const { connect } = setup(t);
  const a = connect("owner"),
    b = connect("owner");
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  const left = record(),
    right = record();
  left.categories = [order];
  left.weeks["2026-12-28"].lists.월.items[1].categoryId = order.id;
  right.categories = [sample];
  right.weeks["2026-12-28"].lists.화.draftCategoryId = sample.id;
  right.weeks["2026-12-28"].lists.월.items[1].title = "배송일 확인";
  a.edit(left);
  b.edit(right);
  b.rollover(new Date(2027, 0, 2));
  await a.flush();
  await b.flush();
  const reopened = connect("owner");
  await reopened.open();
  const { data, phase } = reopened.getSnapshot();
  assert.equal(phase, "saved");
  assert.deepEqual(data.categories, [order, sample]);
  assert.equal(data.weeks["2026-12-28"].lists.화.draftCategoryId, sample.id);
  assert.deepEqual(data.weeks["2027-01-04"].lists.월.items, [
    { id: "open", title: "배송일 확인", done: false, categoryId: order.id },
  ]);
  const other = connect("other");
  await other.open();
  assert.deepEqual(other.getSnapshot().data, empty());
});

test("different category choices keep independent changes on both versions until resolved", async (t) => {
  const { connect } = setup(t);
  const a = connect("choices"),
    b = connect("choices");
  await a.open();
  const initial = { ...record(), categories: [order, sample] };
  a.edit(initial);
  await a.flush();
  await b.open();
  const left = structuredClone(initial),
    right = structuredClone(initial);
  Object.assign(left.weeks["2026-12-28"].lists.월.items[1], {
    categoryId: order.id,
    done: true,
  });
  Object.assign(right.weeks["2026-12-28"].lists.월.items[1], {
    categoryId: sample.id,
    title: "발송",
  });
  a.edit(left);
  b.edit(right);
  await a.flush();
  await b.flush();
  const { data } = b.getSnapshot();
  assert.equal(data.conflicts.length, 1);
  const expected = {
    at: "2026-12-28/월",
    title: "발송",
    done: true,
    categoryId: order.id,
  };
  assert.deepEqual(data.conflicts[0].alternative, {
    ...expected,
    categoryId: sample.id,
  });
  assert.ok(b.resolve(data.conflicts[0], expected, "both"));
  await b.flush();
  await a.refresh();
  const saved = a.getSnapshot().data;
  assert.deepEqual(saved.categories, [order, sample]);
  assert.deepEqual(
    saved.weeks["2026-12-28"].lists.월.items.map((x) => x.categoryId),
    [undefined, order.id, sample.id],
  );
});

test("edits during a pending write use the new server revision", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const gate = Promise.withResolvers();
  const session = connect("user", storage(), async (path, options) => {
    if (options.method === "PUT") await gate.promise;
    return fetchImpl(path, options);
  });
  await session.open();
  session.edit(record());
  const first = session.flush();
  session.edit({ ...record(), reminders: emptyList() });
  gate.resolve();
  await first;
  const second = connect("user");
  await second.open();
  assert.equal(second.getSnapshot().revision, 2);
  assert.deepEqual(second.getSnapshot().data.reminders, emptyList());
});

test("network interruptions retain a pending account copy and resume on reload", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const local = storage();
  const first = connect("user", local, (path, opts) => {
    if (opts.method === "PUT") throw Error("offline");
    return fetchImpl(path, opts);
  });
  await first.open();
  first.edit(record());
  await first.flush();
  assert.equal(first.getSnapshot().phase, "error");
  const reopened = connect("user", local);
  await reopened.open();
  assert.equal(reopened.getSnapshot().phase, "saved");
  assert.equal(reopened.getSnapshot().revision, 1);
  const remote = connect("user");
  await remote.open();
  assert.deepEqual(remote.getSnapshot().data, record());
});

test("a stale device cannot overwrite another device and a denied session does not display the cache", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const local = storage();
  const first = connect("user"),
    second = connect("user", local);
  await first.open();
  await second.open();
  first.edit(record());
  await first.flush();
  const other = record();
  other.weeks["2026-12-28"].memo = "다른 메모";
  second.edit(other);
  await second.flush();
  assert.equal(second.getSnapshot().phase, "conflict");
  const blocked = connect("user", local, (path, options) =>
    fetchImpl(path, {
      ...options,
      headers: { Authorization: "Bearer denied" },
    }),
  );
  await blocked.open();
  assert.equal(blocked.getSnapshot().phase, "denied");
  assert.equal(blocked.getSnapshot().data, null);
  const reopened = connect("user", local);
  await reopened.open();
  assert.equal(reopened.getSnapshot().phase, "conflict");
  const { conflicts, ...canonical } = reopened.getSnapshot().data;
  assert.deepEqual(canonical, record());
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].alternative, "다른 메모");
  assert.ok(reopened.resolve(conflicts[0], "주간 메모", "current"));
  await reopened.flush();
  assert.deepEqual(reopened.getSnapshot().data, record());
});

test("concurrent completion, title, reminders, different weeks and rollover merge by id", async (t) => {
  const { connect } = setup(t);
  const a = connect("pair"),
    b = connect("pair");
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  const right = record();
  right.weeks["2026-12-28"].lists.월.items[1].title = "배송 수정";
  right.weeks["2027-01-04"] = { ...emptyWeek(), memo: "다음 주" };
  b.edit(right);
  const left = record();
  left.weeks["2026-12-28"].lists.월.items[1].done = true;
  left.reminders.items.push({ id: "extra", title: "새 항목", done: false });
  a.edit(left);
  await a.flush();
  await b.flush();
  assert.equal(b.getSnapshot().phase, "saved");
  const c = connect("pair");
  await c.open();
  const { weeks, reminders } = c.getSnapshot().data;
  assert.deepEqual(weeks["2026-12-28"].lists.월.items[1], {
    id: "open",
    title: "배송 수정",
    done: true,
  });
  assert.equal(weeks["2027-01-04"].memo, "다음 주");
  assert.equal(reminders.items.length, 2);
});

test("Saturday and Sunday devices roll over to Monday only once, including a concurrent title edit", async (t) => {
  const { connect } = setup(t);
  const a = connect("roll"),
    b = connect("roll");
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  const local = record();
  local.weeks["2026-12-28"].lists.월.items[1].title = "택배";
  b.edit(local);
  a.rollover(new Date(2027, 0, 2));
  b.rollover(new Date(2027, 0, 3));
  await Promise.all([a.flush(), b.flush()]);
  const c = connect("roll");
  await c.open();
  assert.equal(c.getSnapshot().phase, "saved");
  const weeks = c.getSnapshot().data.weeks;
  assert.deepEqual(weeks["2027-01-04"].lists.월.items, [
    { id: "open", title: "택배", done: false },
  ]);
  assert.equal(weeks["2026-12-28"].lists.월.items.length, 1);
});

test("a conflict is durable across devices, other edits save and both task variants can be kept", async (t) => {
  const { connect } = setup(t);
  const a = connect("pair"),
    b = connect("pair"),
    c = connect("pair");
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  const first = record(),
    second = record();
  first.reminders.items[0].title = "PC";
  second.reminders.items[0].title = "모바일";
  second.reminders.items[0].done = false;
  a.edit(first);
  await a.flush();
  b.edit(second);
  await b.flush();
  await c.open();
  const data = c.getSnapshot().data;
  assert.equal(data.conflicts.length, 1);
  assert.equal(data.reminders.items[0].title, "PC");
  assert.equal(data.reminders.items[0].done, false);
  assert.equal(data.conflicts[0].alternative.title, "모바일");
  c.edit({ ...data, reminders: { ...data.reminders, draft: "별도 수정" } });
  await c.flush();
  await a.refresh();
  assert.equal(a.getSnapshot().data.reminders.draft, "별도 수정");
  const current = { at: "reminders", title: "PC", done: false };
  assert.equal(
    a.resolve(data.conflicts[0], { ...current, title: "stale" }, "alternative"),
    false,
  );
  assert.equal(a.resolve(data.conflicts[0], current, "both"), true);
  await a.flush();
  await b.refresh();
  const result = b.getSnapshot().data;
  assert.equal(result.conflicts, undefined);
  assert.deepEqual(
    result.reminders.items.map((t) => t.title),
    ["PC", "모바일"],
  );
  assert.equal(new Set(result.reminders.items.map((t) => t.id)).size, 2);
});

test("deleting on one device never erases an offline edit and backup snapshots remain scoped to the account", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const a = connect("a"),
    store = storage();
  await a.open();
  a.edit(record());
  await a.flush();
  const b = connect("a", store, (path, options) => {
    if (options.method === "PUT") throw Error("offline");
    return fetchImpl(path, options);
  });
  await b.open();
  const update = record();
  update.reminders.items[0].title = "오프라인";
  b.edit(update);
  await b.flush();
  a.edit({ ...record(), reminders: emptyList() });
  await a.flush();
  const c = connect("a", store);
  await c.open();
  const conflict = c.getSnapshot().data.conflicts[0];
  assert.equal(conflict.alternative.title, "오프라인");
  assert.equal(c.resolve(conflict, null, "alternative"), true);
  await c.flush();
  await a.refresh();
  assert.equal(a.getSnapshot().data.reminders.items[0].title, "오프라인");
  assert.deepEqual(
    (await a.history()).map((x) => x.revision),
    [3, 2, 1],
  );
  assert.equal((await a.history(3)).conflicts[0].alternative.title, "오프라인");
  assert.deepEqual(await a.history(1), record());
  const other = connect("other");
  assert.deepEqual(await other.history(), []);
  await assert.rejects(() => other.history(1), { status: 404 });
  await assert.rejects(() => connect("denied").history(), { status: 403 });
});

test("failed SQL archive aborts the write and leaves the previous revision intact", async (t) => {
  const { db, connect } = setup(t);
  const session = connect("a");
  await session.open();
  session.edit(record());
  await session.flush();
  db.exec(
    "CREATE TRIGGER fail_archive BEFORE INSERT ON weekly_planner_history BEGIN SELECT RAISE(ABORT,'full'); END;",
  );
  session.edit(empty());
  await session.flush();
  assert.equal(session.getSnapshot().phase, "error");
  assert.equal(session.getSnapshot().pending, true);
  const other = connect("a");
  await other.open();
  assert.deepEqual(other.getSnapshot().data, record());
  assert.equal(other.getSnapshot().revision, 1);
});

test("idle checks transfer no document, defer the focused field and do not replace ongoing composition", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const a = connect("a");
  const reads = [];
  const b = connect("a", storage(), async (...args) => {
    const response = await fetchImpl(...args);
    reads.push(await response.clone().json());
    return response;
  });
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  await b.refresh();
  assert.deepEqual(reads.at(-1), { revision: 1, unchanged: true });
  b.protect("memo:2026-12-28/");
  const edit = record();
  edit.weeks["2026-12-28"].memo = "바뀜";
  a.edit(edit);
  await a.flush();
  await b.refresh();
  assert.equal(b.getSnapshot().phase, "waiting");
  assert.deepEqual(b.getSnapshot().data, record());
  b.composition(true);
  b.protect(null);
  await b.refresh();
  assert.equal(reads.length, 3);
  b.composition(false);
  await b.refresh();
  assert.deepEqual(b.getSnapshot().data, edit);
});

test("response lost after commit does not duplicate, even after a reload", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const store = storage();
  const first = connect("a", store, async (...args) => {
    const response = await fetchImpl(...args);
    if (args[1].method === "PUT") throw Error("lost reply");
    return response;
  });
  await first.open();
  first.edit(record());
  await first.flush();
  assert.equal(first.getSnapshot().pending, true);
  const next = connect("a", store);
  await next.open();
  assert.equal(next.getSnapshot().revision, 1);
  assert.deepEqual(next.getSnapshot().data, record());
  assert.equal(next.getSnapshot().pending, false);
});

test("a slow GET reconciles with edits made while the read is in flight", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const gate = Promise.withResolvers();
  const a = connect("a"),
    b = connect("a", storage(), async (path, o) => {
      if (o.headers["X-Weekly-Revision"]) await gate.promise;
      return fetchImpl(path, o);
    });
  await a.open();
  await b.open();
  a.edit(record());
  await a.flush();
  const slow = b.refresh();
  b.edit({
    ...empty(),
    weeks: { "2027-01-04": { ...emptyWeek(), memo: "입력 중" } },
  });
  gate.resolve();
  await slow;
  await a.refresh();
  assert.equal(a.getSnapshot().data.weeks["2027-01-04"].memo, "입력 중");
  assert.deepEqual(a.getSnapshot().data.reminders, record().reminders);
});

test("two offline tabs survive another offline restart and reconnect together", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const shared = storage();
  let offline = false;
  function transport(...args) {
    if (offline) throw Error("offline");
    return fetchImpl(...args);
  }
  const a = connect("a", shared, transport),
    b = connect("a", shared, transport);
  await a.open();
  await b.open();
  offline = true;
  a.edit({ ...empty(), reminders: record().reminders });
  b.edit({ ...empty(), weeks: record().weeks });
  await Promise.all([a.flush(), b.flush()]);
  a.close();
  b.close();
  const reopened = connect("a", shared, transport);
  await reopened.open();
  offline = false;
  await reopened.refresh();
  const remote = connect("a");
  await remote.open();
  assert.deepEqual(remote.getSnapshot().data, record());
});

test("competing choices made from the same conflict remain recoverable", async (t) => {
  const { connect } = setup(t);
  const a = connect("a"),
    b = connect("a");
  await a.open();
  await b.open();
  const data = record();
  data.weeks["2026-12-28"].memo = "메모 B";
  a.edit(record());
  await a.flush();
  b.edit(data);
  await b.flush();
  await a.refresh();
  const conflict = b.getSnapshot().data.conflicts[0];
  assert.ok(a.resolve(conflict, "주간 메모", "custom", "선택 A"));
  assert.ok(b.resolve(conflict, "주간 메모", "custom", "선택 B"));
  await a.flush();
  await b.flush();
  const c = connect("a");
  await c.open();
  assert.equal(c.getSnapshot().data.weeks["2026-12-28"].memo, "선택 A");
  assert.equal(c.getSnapshot().data.conflicts[0].alternative, "선택 B");
});

test("the history rotation retains exactly the most recent 30 prior revisions per account", async (t) => {
  const { connect } = setup(t);
  const a = connect("a");
  await a.open();
  for (let i = 0; i < 33; i++) {
    const data = record();
    data.reminders.draft = String(i);
    a.edit(data);
    await a.flush();
  }
  const versions = await a.history();
  assert.equal(versions.length, 30);
  assert.equal(versions.at(0).revision, 32);
  assert.equal(versions.at(-1).revision, 3);
  assert.equal((await a.history(3)).reminders.draft, "2");
  await assert.rejects(() => a.history(2), { status: 404 });
});

test("a later edit that reverts an unacknowledged PUT survives losing the reply and reopening", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const shared = storage();
  const gate = Promise.withResolvers();
  const issued = Promise.withResolvers();
  const a = connect("a", shared, async (path, o) => {
    const result = await fetchImpl(path, o);
    if (o.method === "PUT") {
      issued.resolve();
      await gate.promise;
      throw Error("connection closed");
    }
    return result;
  });
  await a.open();
  a.edit({ ...empty(), reminders: { items: [], draft: "잘못 입력한 초안" } });
  const sent = a.flush();
  await issued.promise;
  a.edit(empty());
  gate.resolve();
  await sent;
  a.close();
  const b = connect("a", shared);
  await b.open();
  assert.deepEqual(b.getSnapshot().data, empty());
  assert.equal(b.getSnapshot().pending, false);
  const check = connect("a");
  await check.open();
  assert.deepEqual(check.getSnapshot().data, empty());
});

test("an account switch while a PUT is queued cannot write the old user's document to a new account", async (t) => {
  const { fetchImpl, connect } = setup(t);
  const shared = storage();
  let current = "a";
  const session = createWeeklySession({
    scope: "a",
    userId: "a",
    storage: shared,
    fetchImpl,
    getToken: async () => current,
  });
  t.after(() => session.close());
  await session.open();
  session.edit(record());
  current = "b";
  await session.flush();
  assert.equal(session.getSnapshot().phase, "denied");
  assert.equal(session.getSnapshot().data, null);
  const other = connect("b");
  await other.open();
  assert.deepEqual(other.getSnapshot().data, empty());
  current = "a";
  await session.open();
  assert.deepEqual(session.getSnapshot().data, record());
});

test("a storage quota error with offline writes is never shown as a confirmed save", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const store = storage();
  let offline = true;
  const a = connect("a", store, (path, o) => {
    if (o.method === "PUT" && offline) throw Error("offline");
    return fetchImpl(path, o);
  });
  await a.open();
  store.setItem = () => {
    throw Error("quota");
  };
  a.edit(record());
  await a.flush();
  assert.equal(a.getSnapshot().cached, false);
  assert.equal(a.getSnapshot().pending, true);
  assert.equal(a.getSnapshot().phase, "error");
  assert.deepEqual(a.getSnapshot().data, record());
  offline = false;
  await a.refresh();
  assert.equal(a.getSnapshot().phase, "saved");
  const b = connect("a");
  await b.open();
  assert.deepEqual(b.getSnapshot().data, record());
});

test("different lines of a memo merge while overlapping changes remain reviewable", async (t) => {
  const { connect } = setup(t);
  const original = record();
  original.weeks["2026-12-28"].memo = "첫 줄\n둘째 줄";
  const a = connect("pair"),
    b = connect("pair");
  await a.open();
  a.edit(original);
  await a.flush();
  await b.open();
  const first = record(),
    second = record();
  first.weeks["2026-12-28"].memo = "변경 A\n둘째 줄";
  second.weeks["2026-12-28"].memo = "첫 줄\n변경 B";
  a.edit(first);
  b.edit(second);
  await a.flush();
  await b.flush();
  assert.equal(b.getSnapshot().phase, "saved");
  assert.equal(b.getSnapshot().data.weeks["2026-12-28"].memo, "변경 A\n변경 B");
});

test("a lagging device that made no edit never clears another device's new items", async (t) => {
  const { connect } = setup(t);
  const a = connect("pair"),
    b = connect("pair");
  await a.open();
  await b.open();
  a.edit(record());
  await a.flush();
  b.edit(empty());
  await b.flush();
  assert.deepEqual(b.getSnapshot().data, record());
  const c = connect("pair");
  await c.open();
  assert.deepEqual(c.getSnapshot().data, record());
});

test("a task completed on the previous day stays there when another device rolls forward", async (t) => {
  const { connect } = setup(t);
  const a = connect("a"),
    b = connect("a");
  await a.open();
  a.edit(record());
  await a.flush();
  await b.open();
  const completed = record();
  completed.weeks["2026-12-28"].lists.월.items[1].done = true;
  b.edit(completed);
  a.rollover(new Date(2027, 0, 4));
  await a.flush();
  await b.flush();
  await a.refresh();
  assert.deepEqual(
    a.getSnapshot().data.weeks["2026-12-28"].lists.월.items,
    completed.weeks["2026-12-28"].lists.월.items,
  );
});

test("unreadable account data is not overwritten if the backup cannot be written", async (t) => {
  const { connect } = setup(t);
  const local = storage();
  const key = "hwa-weekly-account:v1:a";
  const broken = '{"data":';
  local.setItem(key, broken);
  const write = local.setItem;
  local.setItem = (name, value) => {
    if (name.startsWith(key + ":damaged:")) throw Error("quota");
    write(name, value);
  };

  const session = connect("a", local);
  await session.open();
  assert.equal(session.getSnapshot().damaged, true);
  assert.equal(session.getSnapshot().cached, false);
  assert.equal(local.getItem(key), broken);
});

test("acknowledging a recovered tab leaves subsequent edits in its outbox", async (t) => {
  const { connect, fetchImpl } = setup(t);
  const local = storage();
  const first = connect("a", local);
  await first.open();
  first.edit(record());
  const outbox = Array.from({ length: local.length }, (_, i) =>
    local.key(i),
  ).find((key) => key.includes(":outbox:"));

  const recovering = connect("a", local, (path, options) => {
    if (options.method === "PUT") {
      const newer = record();
      newer.reminders.draft = "저장 중 추가한 초안";
      first.edit(newer);
      first.close();
    }
    return fetchImpl(path, options);
  });
  await recovering.open();
  assert.equal(recovering.getSnapshot().phase, "saved");
  const pending = JSON.parse(local.getItem(outbox));
  assert.equal(pending.pending, true);
  assert.equal(pending.data.reminders.draft, "저장 중 추가한 초안");
});

test("identical alternatives from different devices keep a single review entry", async (t) => {
  const { connect } = setup(t);
  const first = connect("a"),
    second = connect("a"),
    third = connect("a");
  await Promise.all([first.open(), second.open(), third.open()]);
  first.edit(record());
  await first.flush();
  const other = record();
  other.weeks["2026-12-28"].memo = "같은 수정";
  second.edit(other);
  await second.flush();
  const saved = second.getSnapshot().data.conflicts;
  assert.equal(saved.length, 1);
  third.edit(other);
  await third.flush();
  assert.deepEqual(third.getSnapshot().data.conflicts, saved);
});
