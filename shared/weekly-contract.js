export const weekdays = [..."월화수목금토일"];
export const MAX_WEEKLY_BYTES = 2_000_000;
const fields = ["lists", "memo", ...weekdays.map((day) => day + "memo")];

function requireValid(condition) {
  if (!condition) throw new TypeError("INVALID_WEEKLY_PLANNER");
}

function checkKeys(value, allowed) {
  requireValid(value && typeof value === "object" && !Array.isArray(value));
  requireValid(Object.keys(value).every((key) => allowed.includes(key)));
}

export function isWeekDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return date.getUTCDay() === 1 && date.toISOString().slice(0, 10) === value;
}

function checkList(list, ids) {
  checkKeys(list, ["draft", "items"]);
  requireValid(typeof list.draft === "string" && Array.isArray(list.items));
  for (const item of list.items) {
    checkKeys(item, ["id", "title", "done"]);
    requireValid(
      typeof item.id === "string" &&
        item.id.trim() &&
        item.id.length <= 128 &&
        !ids.has(item.id) &&
        typeof item.title === "string" &&
        typeof item.done === "boolean",
    );
    ids.add(item.id);
  }
}

function checkLocation(at, memo = false) {
  if (at === "reminders" && !memo) return;
  requireValid(typeof at === "string");
  const parts = at.split("/");
  requireValid(
    parts.length === 2 &&
      isWeekDate(parts[0]) &&
      (weekdays.includes(parts[1]) || (memo && parts[1] === "")),
  );
}

function checkConflict(entry) {
  checkKeys(entry, ["id", "key", "author", "base", "alternative"]);
  for (const value of [entry.id, entry.author])
    requireValid(
      typeof value === "string" && value.length > 0 && value.length <= 128,
    );
  requireValid(typeof entry.key === "string");
  const kind = entry.key.split(":")[0];
  const field = entry.key.slice(kind.length + 1);
  requireValid(["task", "memo", "draft"].includes(kind) && field.trim());
  if (kind === "task") requireValid(field.length <= 128);
  else checkLocation(field, kind === "memo");
  for (const value of [entry.base, entry.alternative]) {
    if (value === null) continue;
    if (kind !== "task") requireValid(typeof value === "string");
    else {
      checkKeys(value, ["at", "title", "done"]);
      checkLocation(value.at);
      requireValid(
        typeof value.title === "string" && typeof value.done === "boolean",
      );
    }
  }
}

export function parseWeekly(data) {
  checkKeys(data, ["weeks", "reminders", "conflicts"]);
  if ("conflicts" in data) {
    requireValid(Array.isArray(data.conflicts));
    const ids = new Set();
    for (const entry of data.conflicts) {
      checkConflict(entry);
      requireValid(!ids.has(entry.id));
      ids.add(entry.id);
    }
  }
  // IDs identify tasks across all dates, including moves between weeks.
  const taskIds = new Set();
  checkList(data.reminders, taskIds);
  requireValid(
    data.weeks && typeof data.weeks === "object" && !Array.isArray(data.weeks),
  );
  for (const [date, week] of Object.entries(data.weeks)) {
    requireValid(isWeekDate(date));
    checkKeys(week, fields);
    checkKeys(week.lists, weekdays);
    for (const day of weekdays) checkList(week.lists[day], taskIds);
    for (const key of Object.keys(week)) {
      if (key !== "lists") requireValid(typeof week[key] === "string");
    }
  }
  return data;
}

export function serializeWeekly(data) {
  const payload = JSON.stringify(parseWeekly(data));
  if (new TextEncoder().encode(payload).byteLength > MAX_WEEKLY_BYTES)
    throw new RangeError("PLANNER_TOO_LARGE");
  return payload;
}
