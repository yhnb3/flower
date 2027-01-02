import {
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { checkCategories } from "../../shared/weekly-contract.js";
import {
  carryForward,
  emptyList,
  emptyWeek,
  previewPrefix,
  readLists,
} from "./week.js";

const REFRESH_INTERVAL_MS = 5000;
const noSession = () => null;
const noSubscription = () => () => {};

export function useWeeklySync(session) {
  const sync = useSyncExternalStore(
    session?.subscribe ?? noSubscription,
    session?.getSnapshot ?? noSession,
  );

  useEffect(() => {
    if (!session) return;
    session.open();

    function check() {
      if (!document.hidden && navigator.onLine !== false) session.refresh();
    }
    function visibility() {
      if (document.hidden) session.flush();
      else check();
    }
    function warn(event) {
      const { pending, cached } = session.getSnapshot();
      if (pending && !cached) {
        event.preventDefault();
        event.returnValue = true;
      }
    }

    const interval = setInterval(check, REFRESH_INTERVAL_MS);
    const events = [
      [document, "visibilitychange", visibility],
      [window, "online", check],
      [window, "focus", check],
      [window, "pageshow", check],
      [window, "pagehide", session.flush],
      [window, "beforeunload", warn],
    ];
    for (const [target, type, listener] of events)
      target.addEventListener(type, listener);

    return () => {
      clearInterval(interval);
      for (const [target, type, listener] of events)
        target.removeEventListener(type, listener);
      session.protect(null);
      session.composition(false);
      session.flush();
    };
  }, [session]);

  return sync;
}

function readReminders(stored) {
  if (!Object.keys(stored).length) return emptyList();
  if (!Array.isArray(stored.items) || typeof stored.draft !== "string")
    return null;
  return stored;
}

function loadPreview(key, read) {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (stored && typeof stored === "object" && !Array.isArray(stored))
      return read(stored);
  } catch {}
  return null;
}

// A null key keeps the account session completely separate from preview data.
function usePreview(key, read) {
  const [data, setData] = useState(() => (key ? loadPreview(key, read) : null));
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!key || error) return;
    function sync(event) {
      if (event.key === key && event.storageArea === localStorage)
        setData(loadPreview(key, read));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, read, error]);

  function save(next, { keepOnFailure = true } = {}) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setData(next);
      setError(false);
      return true;
    } catch {
      if (keepOnFailure) setData(next);
      setError(true);
      return false;
    }
  }
  return { data, save, error, setData };
}

function readCategories(stored) {
  if (!Object.keys(stored).length) return { categories: [] };
  checkCategories(stored.categories);
  return stored;
}

export function useCategories(session) {
  const preview = usePreview(
    session ? null : previewPrefix + "categories",
    readCategories,
  );
  const entries = session
    ? (session.getSnapshot().data?.categories ?? [])
    : preview.data?.categories;
  return {
    entries,
    error: preview.error,
    add(category) {
      // Don't offer a label that couldn't be stored alongside the local tasks.
      if (!session)
        return preview.save(
          { categories: [...entries, category] },
          { keepOnFailure: false },
        );
      const current = session.getSnapshot().data;
      session.edit({
        ...current,
        categories: [...(current.categories ?? []), category],
      });
      return true;
    },
  };
}

export function useReminders(session) {
  const preview = usePreview(
    session ? null : previewPrefix + "reminders",
    readReminders,
  );
  if (!session) return preview;
  return {
    data: session.getSnapshot().data?.reminders,
    save(reminders) {
      session.edit({ ...session.getSnapshot().data, reminders });
    },
  };
}

export function useWeekData(session, dateKey, today) {
  const key = session ? null : previewPrefix + dateKey;
  const { data, save, error, setData } = usePreview(key, readLists);
  const [carryError, setCarryError] = useState(false);

  useLayoutEffect(() => {
    if (session) return session.rollover(today);
    if (error) return;
    try {
      const { saved, failed } = carryForward(localStorage, today);
      if (saved.has(key)) setData(saved.get(key));
      setCarryError(failed);
    } catch {
      setCarryError(true);
    }
  }, [session, key, dateKey, today, error, setData]);

  if (!session) return { data, save, error, carryError };
  return {
    data: session.getSnapshot().data?.weeks[dateKey] ?? emptyWeek(),
    save(week) {
      const current = session.getSnapshot().data;
      session.edit({
        ...current,
        weeks: { ...current.weeks, [dateKey]: week },
      });
    },
  };
}
