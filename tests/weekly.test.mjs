import assert from "node:assert/strict";
import test from "node:test";
import { carryForward, readLists } from "../src/weekly/week.js";

const prefix = "hwa-weekly-preview:v1:";
const previous = prefix + "2026-12-21";
const current = prefix + "2026-12-28";
const next = prefix + "2027-01-04";
const today = new Date(2027, 0, 1, 0, 1);
function memoryStorage(entries) {
  const records = new Map(
    Object.entries(entries).map(([key, data]) => [key, JSON.stringify(data)]),
  );
  return {
    get length() {
      return records.size;
    },
    key(index) {
      return [...records.keys()][index];
    },
    getItem(key) {
      return records.get(key) ?? null;
    },
    setItem(key, value) {
      records.set(key, value);
    },
    read(key) {
      return JSON.parse(this.getItem(key));
    },
  };
}

test("moves older tasks in date order, including matching legacy slot ids, only once", () => {
  const storage = memoryStorage({
    [current]: {
      금9: "기존 일정",
      월9: "월요일",
      토10: "미래 일정",
      memo: "주간 메모",
    },
    [previous]: { 월9: "월요일", 일6: "일요일", 월memo: "일지" },
    [prefix + "2026-12-14"]: { 화9: "오래된 일" },
    [prefix + "2027-01-04"]: { 월9: "다음 주" },
    [prefix + "reminders"]: {
      items: [{ title: "확인", done: false }],
      draft: "",
    },
    "flower-planner-state": { tasks: [] },
  });
  const before = storage.getItem(prefix + "reminders");
  assert.equal(carryForward(storage, today).failed, false);
  const week = storage.read(current);
  const items = week.lists.금.items;
  assert.deepEqual(
    items.map((t) => t.title),
    ["기존 일정", "오래된 일", "월요일", "일요일", "월요일"],
  );
  assert.equal(new Set(items.map((t) => t.id)).size, 5);
  assert.equal(week.lists.월.items.length, 0);
  assert.equal(storage.read(previous).lists.일.items.length, 0);
  assert.equal(week.lists.토.items[0].title, "미래 일정");
  assert.equal(week.memo, "주간 메모");
  assert.equal(storage.read(previous).월memo, "일지");
  assert.equal(storage.getItem(prefix + "reminders"), before);
  assert.deepEqual(storage.read("flower-planner-state"), { tasks: [] });
  assert.deepEqual(storage.read(prefix + "2027-01-04"), { 월9: "다음 주" });
  assert.equal(carryForward(storage, today).saved.size, 0);
});

test("keeps completed tasks, drafts and hidden weekly entries on their original dates", () => {
  const week = readLists({ 월6: "출근", task1: "주간 할 일" });
  week.lists.월.items[0].done = true;
  week.lists.화.draft = "작성중";
  const storage = memoryStorage({ [previous]: week });
  assert.equal(carryForward(storage, today).saved.size, 0);
  assert.deepEqual(storage.read(previous), week);
  assert.equal(storage.getItem(current), null);
});

test("never removes a source on destination failure and retries cleanup without duplicates", () => {
  const storage = memoryStorage({ [previous]: { 월9: "미완료" } });
  const write = storage.setItem;
  let failKey = current;
  storage.setItem = (key, value) => {
    if (key === failKey) throw new Error("quota");
    write(key, value);
  };
  assert.throws(() => carryForward(storage, today), /quota/);
  assert.deepEqual(storage.read(previous), { 월9: "미완료" });
  failKey = previous;
  assert.equal(carryForward(storage, today).failed, true);
  assert.deepEqual(storage.read(previous), { 월9: "미완료" });
  const saved = storage.read(current);
  saved.lists.금.items[0].done = true;
  write(current, JSON.stringify(saved));
  failKey = null;
  assert.equal(carryForward(storage, today).failed, false);
  assert.deepEqual(storage.read(current), saved);
  assert.equal(storage.read(previous).lists.월.items.length, 0);
});

test("skips unreadable historical records without overwriting them", () => {
  const storage = memoryStorage({ [current]: { 화6: "업무" } });
  storage.setItem(previous, "{");
  assert.equal(carryForward(storage, today).failed, true);
  assert.equal(storage.getItem(previous), "{");
  assert.equal(storage.read(current).lists.금.items[0].title, "업무");
});

test("a stale copy cannot reopen a task completed before the next midnight", () => {
  const storage = memoryStorage({ [previous]: { 월9: "발송" } });
  carryForward(storage, today);
  const week = storage.read(current);
  week.lists.금.items[0].done = true;
  storage.setItem(current, JSON.stringify(week));
  storage.setItem(previous, JSON.stringify({ 월9: "발송" }));
  carryForward(storage, new Date(2027, 0, 2));
  assert.deepEqual(storage.read(current), week);
  assert.equal(storage.read(previous).lists.월.items.length, 0);
});

test("Friday rolls straight into Monday, preserving weekend history and Monday plans", () => {
  const week = readLists({
    금9: "견적",
    금10: "확인",
    금10done: true,
    토11: "기존 이월",
    일8: "완료한 주말 일정",
    일8done: true,
    일memo: "주말 기록",
  });
  week.lists.토.draft = "작성 중";
  const storage = memoryStorage({
    [current]: week,
    [next]: { 월7: "기존 약속", 화7: "다음 날", memo: "다음 주 메모" },
  });
  assert.equal(
    carryForward(storage, new Date(2027, 0, 1, 23, 59)).saved.size,
    0,
  );
  const saturday = carryForward(storage, new Date(2027, 0, 2));
  assert.deepEqual([...saturday.saved.keys()], [next, current]);
  const monday = storage.read(next);
  assert.deepEqual(
    monday.lists.월.items.map((task) => task.title),
    ["기존 약속", "견적", "기존 이월"],
  );
  assert.equal(monday.memo, "다음 주 메모");
  assert.equal(monday.lists.화.items[0].title, "다음 날");
  const old = storage.read(current);
  assert.deepEqual(old.lists.금.items, [week.lists.금.items[1]]);
  assert.deepEqual(old.lists.토, { items: [], draft: "작성 중" });
  assert.deepEqual(old.lists.일, week.lists.일);
  assert.equal(old.일memo, "주말 기록");
  for (const day of [2, 3, 4]) {
    assert.equal(carryForward(storage, new Date(2027, 0, day)).saved.size, 0);
    assert.deepEqual(storage.read(next), monday);
  }
});

test("a failed Monday write never clears Friday or overwrites a broken destination", () => {
  const storage = memoryStorage({ [current]: { 금8: "배송" } });
  const sunday = new Date(2027, 0, 3);
  storage.setItem(next, "{");
  assert.throws(() => carryForward(storage, sunday));
  assert.equal(storage.getItem(next), "{");
  storage.setItem(next, "{}");
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === next) throw new Error("quota");
    write(key, value);
  };
  assert.throws(() => carryForward(storage, sunday), /quota/);
  assert.deepEqual(storage.read(current), { 금8: "배송" });
});
