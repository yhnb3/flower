import { createPlannerApi, isPlannerVersionConflict } from "../planner-api.js";
import { parseWeekly } from "../../shared/weekly-contract.js";
import { moveTasks } from "./week.js";
import {
  emptyDocument,
  equal,
  fieldsOf,
  mergeWeekly,
  resolveWeekly,
} from "./merge.js";
import { weeklyCache } from "./cache.js";

const SAVE_DELAY_MS = 600;
const MAX_CONFLICT_RETRIES = 4;

function accessDenied(error) {
  return (
    error.status === 401 || error.status === 403 || error.code === "NO_SESSION"
  );
}

function savedPhase(data) {
  return data.conflicts?.length ? "conflict" : "saved";
}

function canReplay(snapshot, remote, revision) {
  if (snapshot.revision === revision)
    return !snapshot.base || equal(snapshot.base, remote);
  // A lost reply may hide a successful write. Preserve edits made after it,
  // including an explicit undo back to the original value.
  return revision === snapshot.revision + 1 && equal(snapshot.sent, remote);
}

export function createWeeklySession({
  scope,
  userId,
  getToken,
  fetchImpl,
  storage,
}) {
  const api = createPlannerApi({
    getToken,
    fetchImpl,
    endpoint: "/api/weekly",
    parse: parseWeekly,
    expectedAccount: userId,
  });
  const cache = weeklyCache(scope, storage);
  const listeners = new Set();
  let state = { phase: "loading", data: null, revision: 0, pending: false };
  let base = null;
  let sent;
  let timer;
  let running;
  let closed = false;
  let composing = false;
  let protectedField = null;
  let deferred = false;
  let denied = null;

  function publish(patch) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  function store(data, revision, pending) {
    const cached = cache.write(data, revision, pending, base, sent);
    const phase = pending ? "saving" : savedPhase(data);
    publish({ data, revision, pending, cached, phase });
  }

  function schedule() {
    clearTimeout(timer);
    if (!composing) timer = setTimeout(flush, SAVE_DELAY_MS);
  }

  function edit(data) {
    if (closed || !state.data) return;
    store(data, state.revision, true);
    schedule();
  }

  function reject(error) {
    if (accessDenied(error)) {
      if (!denied || state.data) denied = state;
      publish({ phase: "denied", data: null, pending: false });
    } else {
      publish({ phase: error.status === 413 ? "large" : "error" });
    }
  }

  // Replay a pending record directly only against its own server version.
  // Once another tab has contributed edits, merge every remaining record.
  function reconcile(entries, initial, revision) {
    let next = initial;
    for (const entry of entries) {
      if (entry.revision > revision) throw new Error("OLDER_SERVER_REVISION");
      if (!entry.pending || equal(entry.data, next)) continue;
      next =
        next === initial && canReplay(entry, initial, revision)
          ? entry.data
          : mergeWeekly(entry.base, entry.data, next, cache.author);
    }
    return next;
  }

  function restoreOffline(clean, entries) {
    const newest = entries[0];
    const local =
      newest && (!clean || newest.revision > clean.revision) ? newest : clean;
    if (!local) return;

    base = local.pending ? local.base : local.data;
    sent = local.sent;
    const data = reconcile(entries, base ?? local.data, local.revision);
    // Leave every tab's outbox intact until the server acknowledges the merge.
    publish({
      data,
      revision: local.revision,
      pending: entries.length > 0,
      cached: true,
    });
  }

  function acceptRemote(remote, revision, entries) {
    const next = reconcile(entries, remote, revision);
    base = remote;
    sent = undefined;
    denied = null;
    deferred = false;
    store(next, revision, !equal(next, remote));
  }

  async function initialize() {
    const { entries, clean, damaged } = cache.read();
    if (damaged) publish({ damaged: true });
    if (denied?.pending && !denied.cached)
      entries.push({ ...denied, base, sent });
    entries.sort((a, b) => b.revision - a.revision);
    let remote;
    try {
      remote = await api.load();
    } catch (error) {
      if (!closed && !denied && !accessDenied(error))
        restoreOffline(clean, entries);
      throw error;
    }
    if (closed) return;
    if (clean && clean.revision > remote.revision) {
      publish({ damaged: true });
      throw new Error("OLDER_SERVER_REVISION");
    }
    acceptRemote(remote.data ?? emptyDocument(), remote.revision, entries);
  }

  async function pull() {
    const response = await api.load(state.revision);
    if (closed || composing) return false;
    if (!response) {
      if (!state.pending && state.phase === "error")
        publish({ phase: savedPhase(state.data) });
      return true;
    }
    const remote = response.data ?? emptyDocument();
    // Never replace the text under a cursor with a background response.
    if (
      protectedField &&
      !state.pending &&
      !equal(
        fieldsOf(state.data).get(protectedField),
        fieldsOf(remote).get(protectedField),
      )
    ) {
      deferred = true;
      publish({ phase: "waiting" });
      return false;
    }
    acceptRemote(remote, response.revision, [{ ...state, base, sent }]);
    return true;
  }

  async function savePending() {
    let retries = 0;
    while (!closed && state.pending && !composing) {
      const { data, revision } = state;
      try {
        sent ??= data;
        const response = await api.save(data, revision);
        if (closed) return;
        sent = undefined;
        base = data;
        // A newer local edit may have arrived while this write was in flight.
        store(state.data, response.revision, state.data !== data);
        retries = 0;
      } catch (error) {
        if (!isPlannerVersionConflict(error) || retries >= MAX_CONFLICT_RETRIES)
          throw error;
        retries++;
        if (!(await pull())) return;
      }
    }
  }

  async function synchronize(readFirst) {
    try {
      if (!state.data) await initialize();
      else if (readFirst && !(await pull())) return;
      await savePending();
    } catch (error) {
      if (!closed) reject(error);
    }
  }

  // Serialize reads and writes. Never replace an active request on a timer tick.
  function run(readFirst) {
    if (closed || composing || running) return running;
    running = synchronize(readFirst).finally(() => {
      running = null;
      if (!closed && state.phase === "saving" && state.pending) schedule();
    });
    return running;
  }
  function flush() {
    clearTimeout(timer);
    if (state.pending) return run(false);
    return running;
  }
  function refresh() {
    if (state.phase === "denied" || state.phase === "large") return;
    return run(true);
  }
  function archived(conflict) {
    return Boolean(base?.conflicts?.some((c) => equal(c, conflict)));
  }

  return {
    author: cache.author,
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open: () => run(true),
    history: api.history,
    archived,
    refresh,
    flush,
    edit,
    protect(field) {
      protectedField = field;
      if (!field && deferred) refresh();
    },
    composition(active) {
      composing = active;
      if (!active && state.pending) schedule();
    },
    resolve(conflict, expected, choice, text) {
      if (!state.data || !archived(conflict)) return false;
      const next = resolveWeekly(state.data, conflict, expected, choice, text);
      if (!next) return false;
      edit(next);
      return true;
    },
    rollover(today) {
      const { data } = state;
      if (!data || composing) return;
      const changes = moveTasks(data.weeks, today);
      if (changes.size)
        edit({
          ...data,
          weeks: { ...data.weeks, ...Object.fromEntries(changes) },
        });
    },
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}
