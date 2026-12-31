import { emptyList, emptyWeek, weekdays } from "./week.js";

export const emptyDocument = () => ({ weeks: {}, reminders: emptyList() });
export const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const taskKey = (id) => "task:" + id;
export const draftKey = (at) => "draft:" + at;
export const memoKey = (date, day = "") => "memo:" + date + "/" + day;

// A task's identity survives rollover. Location, checkbox and title can change
// independently. Map order preserves the server order, appending new local IDs.
export function fieldsOf(data) {
  const result = new Map();
  function addList(list, at) {
    if (list.draft) result.set(draftKey(at), list.draft);
    for (const { id, title, done } of list.items) {
      const key = taskKey(id);
      if (result.has(key)) throw new Error("DUPLICATE_WEEKLY_ID");
      result.set(key, { at, title, done });
    }
  }
  addList(data.reminders, "reminders");
  for (const [date, week] of Object.entries(data.weeks)) {
    if (week.memo) result.set(memoKey(date), week.memo);
    for (const day of weekdays) {
      if (week[day + "memo"])
        result.set(memoKey(date, day), week[day + "memo"]);
      addList(week.lists[day], date + "/" + day);
    }
  }
  return result;
}

function documentOf(fields, conflicts) {
  const data = emptyDocument();
  if (conflicts.length) data.conflicts = conflicts;
  for (const [key, value] of fields) {
    if (value === null || value === "") continue;
    const task = key.startsWith("task:");
    const at = task ? value.at : key.slice(key.indexOf(":") + 1);
    const [date, day] = at.split("/");
    const week = at === "reminders" ? null : (data.weeks[date] ??= emptyWeek());
    if (key.startsWith("memo:")) {
      week[day + "memo"] = value;
    } else {
      const list = week ? week.lists[day] : data.reminders;
      if (task)
        list.items.push({
          id: key.slice(5),
          title: value.title,
          done: value.done,
        });
      else list.draft = value;
    }
  }
  return data;
}

function pick(base, local, remote) {
  if (equal(local, remote) || equal(local, base)) return remote;
  if (equal(remote, base)) return local;
  return undefined;
}

// Only combine independent line edits. Ambiguous insertions or rewrites
// require a decision so two versions can never silently erase each other.
function mergeLines(base, local, remote) {
  if (!base || !local || !remote) return;
  const lines = base.split("\n"),
    left = local.split("\n"),
    right = remote.split("\n");
  if (lines.length !== left.length || lines.length !== right.length) return;
  const merged = lines.map((line, i) => pick(line, left[i], right[i]));
  if (!merged.includes(undefined)) return merged.join("\n");
}

function mergeTask(base, local, remote) {
  const title = pick(base.title, local.title, remote.title);
  const done = pick(base.done, local.done, remote.done);
  // A completion on the original day wins over automatic rollover.
  const completedAtSource =
    !base.done &&
    ((local.done && local.at === base.at) ||
      (remote.done && remote.at === base.at));
  const at = completedAtSource ? base.at : pick(base.at, local.at, remote.at);
  if (at !== undefined && title !== undefined)
    return { value: { at, title, done } };

  // Keep independent checkbox and location changes on both choices.
  return {
    value: { ...remote, at: at ?? remote.at, done },
    alternative: { ...local, at: at ?? local.at, done },
  };
}

// null is a deletion. undefined means there is no trusted common ancestor.
function mergeField(key, base, local, remote) {
  const value = pick(base, local, remote);
  if (value !== undefined) return { value };
  if (key.startsWith("task:") && base && local && remote)
    return mergeTask(base, local, remote);
  if (key.startsWith("memo:")) {
    const memo = mergeLines(base, local, remote);
    if (memo !== undefined) return { value: memo };
  }
  return { value: remote, alternative: local };
}

function mergeConflicts(base = [], local = [], remote = []) {
  const ids = (entries) => new Set(entries.map((entry) => entry.id));
  const original = ids(base);
  const left = ids(local);
  const right = ids(remote);
  const resolvedByBoth = new Set();
  for (const { id, key } of base) {
    if (!left.has(id) && !right.has(id)) resolvedByBoth.add(key);
  }

  // Preserve server order. Two clients can report the same alternative with
  // different IDs, so index both identities instead of rescanning the queue.
  const conflicts = [];
  const seenIds = new Set();
  const seenValues = new Set();
  function preserve(entry) {
    const value = JSON.stringify([entry.key, entry.alternative]);
    if (seenIds.has(entry.id) || seenValues.has(value)) return;
    seenIds.add(entry.id);
    seenValues.add(value);
    conflicts.push(entry);
  }

  for (const entry of remote) {
    if (!original.has(entry.id) || left.has(entry.id)) preserve(entry);
  }
  for (const entry of local) {
    if (!original.has(entry.id) || right.has(entry.id)) preserve(entry);
  }
  return { conflicts, preserve, resolvedByBoth };
}

export function mergeWeekly(base, local, remote, author) {
  const before = base && fieldsOf(base);
  const left = fieldsOf(local);
  const right = fieldsOf(remote);
  const { conflicts, preserve, resolvedByBoth } = mergeConflicts(
    base?.conflicts,
    local.conflicts,
    remote.conflicts,
  );
  const result = new Map();
  for (const key of new Set([...right.keys(), ...left.keys()])) {
    const original = before?.get(key) ?? null;
    // Competing resolutions and legacy records without a baseline need review
    // whenever the devices disagree, even if one chose the original value.
    const ancestor = before && !resolvedByBoth.has(key) ? original : undefined;
    const { value, alternative } = mergeField(
      key,
      ancestor,
      left.get(key) ?? null,
      right.get(key) ?? null,
    );
    result.set(key, value);
    if (alternative !== undefined) {
      preserve({
        id: crypto.randomUUID(),
        author,
        key,
        base: original,
        alternative,
      });
    }
  }
  return documentOf(result, conflicts);
}

export function resolveWeekly(data, conflict, expected, choice, text) {
  const fields = fieldsOf(data);
  const { id, key, alternative } = conflict;
  const current = fields.get(key) ?? null;
  if (
    !data.conflicts?.some((c) => equal(c, conflict)) ||
    !equal(current, expected)
  )
    return null;
  if (choice === "alternative") fields.set(key, alternative);
  else if (
    choice === "both" &&
    key.startsWith("task:") &&
    current &&
    alternative
  ) {
    const copy = taskKey(id);
    if (fields.has(copy)) return null;
    fields.set(copy, alternative);
  } else if (
    choice === "custom" &&
    !key.startsWith("task:") &&
    typeof text === "string"
  ) {
    fields.set(key, text);
  } else if (choice !== "current") return null;
  return documentOf(
    fields,
    data.conflicts.filter((c) => c.id !== id),
  );
}
