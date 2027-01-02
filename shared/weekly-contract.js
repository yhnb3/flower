export const weekdays = [..."월화수목금토일"];
export const MAX_WEEKLY_BYTES = 2_000_000;
export const categoryColors = [
  "blue",
  "green",
  "orange",
  "rose",
  "violet",
  "teal",
];
export const MAX_CATEGORY_NAME = 32;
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

export function checkCategories(categories) {
  requireValid(Array.isArray(categories));
  const ids = new Set();
  for (const category of categories) {
    checkKeys(category, ["id", "name", "color"]);
    const { id, name, color } = category;
    requireValid(
      typeof id === "string" &&
        id.trim() &&
        id.length <= 128 &&
        !ids.has(id) &&
        typeof name === "string" &&
        name.trim() &&
        name.length <= MAX_CATEGORY_NAME &&
        categoryColors.includes(color),
    );
    ids.add(id);
  }
  return ids;
}

function checkCategory(item, ids) {
  if ("categoryId" in item) requireValid(ids?.has(item.categoryId));
}

function checkList(list, ids, categories) {
  checkKeys(list, ["draft", "items", "draftCategoryId"]);
  requireValid(typeof list.draft === "string" && Array.isArray(list.items));
  if ("draftCategoryId" in list)
    requireValid(categories?.has(list.draftCategoryId));
  for (const item of list.items) {
    checkKeys(item, ["id", "title", "done", "categoryId"]);
    checkCategory(item, categories);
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

function checkConflict(entry, categories) {
  checkKeys(entry, ["id", "key", "author", "base", "alternative"]);
  for (const value of [entry.id, entry.author])
    requireValid(
      typeof value === "string" && value.length > 0 && value.length <= 128,
    );
  requireValid(typeof entry.key === "string");
  const kind = entry.key.split(":")[0];
  const field = entry.key.slice(kind.length + 1);
  requireValid(
    ["task", "memo", "draft", "draftCategory"].includes(kind) && field.trim(),
  );
  if (kind === "task") requireValid(field.length <= 128);
  else checkLocation(field, kind === "memo");
  for (const value of [entry.base, entry.alternative]) {
    if (value === null) continue;
    if (kind === "draftCategory")
      requireValid(field !== "reminders" && categories.has(value));
    else if (kind !== "task") requireValid(typeof value === "string");
    else {
      checkKeys(value, ["at", "title", "done", "categoryId"]);
      checkLocation(value.at);
      checkCategory(value, value.at === "reminders" ? null : categories);
      requireValid(
        typeof value.title === "string" && typeof value.done === "boolean",
      );
    }
  }
}

export function parseWeekly(data) {
  checkKeys(data, ["weeks", "reminders", "conflicts", "categories"]);
  const categories = checkCategories(
    "categories" in data ? data.categories : [],
  );
  if ("conflicts" in data) {
    requireValid(Array.isArray(data.conflicts));
    const ids = new Set();
    for (const entry of data.conflicts) {
      checkConflict(entry, categories);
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
    for (const day of weekdays) checkList(week.lists[day], taskIds, categories);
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
