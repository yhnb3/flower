import { weekdays, isWeekDate } from "../../shared/weekly-contract.js";
export { weekdays };
// Keep the seven-day storage format so older records and backups round-trip.
export const workdays = weekdays.slice(0, 5);
export const pad = (n) => String(n).padStart(2, "0");
export const keyOf = (date) =>
  [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
export const dayOf = (date) => (date.getDay() + 6) % 7;
export const shift = (date, n) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12);
export const monday = (date) => shift(date, -dayOf(date));
export function workdayOnOrAfter(date) {
  const index = dayOf(date);
  return index < workdays.length ? date : shift(date, weekdays.length - index);
}

// Convert the old six weekly rows and hourly entries in memory on first load.
function convertRows(stored) {
  const lists = {};
  for (const day of ["week", ...weekdays]) {
    const items = [];
    const weekly = day === "week";
    for (let i = weekly ? 0 : 6; i <= (weekly ? 5 : 22); i++) {
      const id = (weekly ? "task" : day) + i;
      const title = stored[id] ?? "";
      const done = !!stored[id + "done"];
      if (title || done) items.push({ id, title, done });
      delete stored[id];
      delete stored[id + "done"];
    }
    lists[day] = { items, draft: "" };
  }
  return { ...stored, lists };
}

export const previewPrefix = "hwa-weekly-preview:v1:";
export const weekKey = (start) => previewPrefix + keyOf(start);
export const emptyList = () => ({ items: [], draft: "" });
export const emptyWeek = () => ({
  lists: Object.fromEntries(weekdays.map((day) => [day, emptyList()])),
});

export function previewDates(storage) {
  const dates = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(previewPrefix)) continue;
    const date = key.slice(previewPrefix.length);
    if (isWeekDate(date)) dates.push(date);
  }
  return dates;
}

export function readLists(stored) {
  if (!stored || typeof stored !== "object" || Array.isArray(stored))
    return null;
  const week = stored.lists ? stored : convertRows(stored);
  for (const day of weekdays) {
    const items = week.lists[day]?.items;
    if (
      !Array.isArray(items) ||
      items.some(
        (task) =>
          !task?.id ||
          typeof task.title !== "string" ||
          typeof task.done !== "boolean",
      )
    )
      return null;
  }
  return week;
}

function loadWeek(storage, key) {
  try {
    return readLists(JSON.parse(storage.getItem(key) ?? "{}"));
  } catch {
    return null;
  }
}

// Return only changed weeks. Account sync commits them together in one revision.
export function moveTasks(weeks, today) {
  const target = workdayOnOrAfter(today);
  const currentKey = keyOf(monday(target));
  const current = structuredClone(weeks[currentKey] ?? emptyWeek());
  const targetIndex = dayOf(target);
  const destination = current.lists[workdays[targetIndex]].items;
  const earlier = Object.keys(weeks)
    .filter((date) => date < currentKey)
    .sort();
  const sources = new Map();
  const pending = new Map();
  for (const key of [...earlier, currentKey]) {
    const week = key === currentKey ? current : structuredClone(weeks[key]);
    const days = key === currentKey ? workdays.slice(0, targetIndex) : weekdays;
    for (const day of days) {
      const list = week.lists[day];
      const remaining = [];
      for (const task of list.items) {
        // Old hourly rows used the same id (e.g. 월9) every week.
        const id = /^[월화수목금토일]\d+$/.test(task.id)
          ? key + ":" + task.id
          : task.id;
        // If a previous cleanup was interrupted, the newest copy wins.
        if (task.done || !task.title.trim()) {
          remaining.push(task);
          pending.delete(id);
        } else {
          pending.set(id, { ...task, id });
        }
      }
      if (remaining.length !== list.items.length) {
        list.items = remaining;
        sources.set(key, week);
      }
    }
  }

  if (!sources.size) return sources;
  for (const task of destination) pending.delete(task.id);
  for (const task of pending.values()) destination.push(task);
  sources.delete(currentKey);
  return new Map([[currentKey, current], ...sources]);
}

export function carryForward(storage, today) {
  const destination = keyOf(monday(workdayOnOrAfter(today)));
  const weeks = {};
  let failed = false;
  for (const date of previewDates(storage)) {
    if (date > destination) continue;
    const week = loadWeek(storage, previewPrefix + date);
    if (week) weeks[date] = week;
    else if (date === destination) throw new Error("Invalid destination week");
    else failed = true;
  }
  const saved = new Map();
  // Write the destination before cleaning up any earlier weeks.
  for (const [date, week] of moveTasks(weeks, today)) {
    const key = previewPrefix + date;
    try {
      storage.setItem(key, JSON.stringify(week));
      saved.set(key, week);
    } catch (error) {
      if (date === destination) throw error;
      failed = true;
    }
  }
  return { saved, failed };
}
