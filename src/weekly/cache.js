import { parseWeekly } from "../../shared/weekly-contract.js";

function parseEntry(raw) {
  const entry = JSON.parse(raw);
  if (
    !Number.isSafeInteger(entry.revision) ||
    entry.revision < 0 ||
    typeof entry.pending !== "boolean"
  ) {
    throw new Error("INVALID_CACHE");
  }
  parseWeekly(entry.data);
  if (entry.base) parseWeekly(entry.base);
  if (entry.sent) parseWeekly(entry.sent);
  return entry;
}

function writePending(store, slot, record, base, sent) {
  try {
    store.setItem(slot, JSON.stringify({ ...record, base, sent }));
  } catch {
    // Saving the edit takes priority over caching the common ancestor.
    store.setItem(slot, JSON.stringify(record));
  }
}

// Each page owns a separate outbox. A second tab may refresh its clean copy
// without overwriting unacknowledged changes made by the first tab.
export function weeklyCache(scope, storage) {
  const key = "hwa-weekly-account:v1:" + scope;
  const prefix = key + ":outbox:";
  const own = prefix + crypto.randomUUID();
  const db = () => storage ?? localStorage;
  const recovered = new Map();
  let keepLegacy = false;
  let author = crypto.randomUUID();
  try {
    const existing = db().getItem(key + ":device");
    if (existing && existing.length <= 128) author = existing;
    else db().setItem(key + ":device", author);
  } catch {}

  function read() {
    const entries = [];
    let clean = null;
    let damaged = false;
    try {
      const store = db();
      const keys = [key];
      for (let i = 0; i < store.length; i++) {
        const name = store.key(i);
        if (name?.startsWith(prefix)) keys.push(name);
      }
      for (const name of keys) {
        const raw = store.getItem(name);
        if (!raw) continue;
        try {
          const item = parseEntry(raw);
          if (item.pending) {
            entries.push(item);
            if (name !== own) recovered.set(name, raw);
          } else if (name === key) clean = item;
        } catch {
          damaged = true;
          if (name !== key) continue;
          // Preserve an unreadable legacy cache before replacing it.
          try {
            store.setItem(key + ":damaged:" + crypto.randomUUID(), raw);
          } catch {
            keepLegacy = true;
          }
        }
      }
    } catch {
      damaged = true;
    }
    return { clean, entries, damaged };
  }

  function acknowledge(store) {
    // A different tab may have typed more since recovery started.
    for (const [name, raw] of recovered) {
      if (store.getItem(name) === raw) store.removeItem?.(name);
    }
    recovered.clear();
  }

  function write(data, revision, pending, base, sent) {
    try {
      const store = db();
      const record = { data, revision, pending };
      // Minimal storage adapters without key enumeration use the legacy slot.
      const separate = typeof store.key === "function";
      if (pending) {
        writePending(store, separate ? own : key, record, base, sent);
        return true;
      }
      if (separate) store.removeItem(own);
      acknowledge(store);
      if (keepLegacy) return false;
      store.setItem(key, JSON.stringify(record));
      return true;
    } catch {
      return false;
    }
  }
  return { author, read, write };
}
