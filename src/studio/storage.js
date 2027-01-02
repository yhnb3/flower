export const uid = () => crypto.randomUUID();
export function createStore(scope, objects = false) {
  const ready = new Promise((resolve, reject) => {
    const req = indexedDB.open(
      (objects ? "hwa-studio-r2:" : "hwa-studio:") + scope,
      1,
    );
    req.onupgradeneeded = () =>
      req.result.createObjectStore("projects", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () =>
      reject(Error("브라우저 저장 공간에 접근할 수 없어요."));
  });
  async function run(mode, fn) {
    const db = await ready;
    return new Promise((resolve, reject) => {
      const tx = db.transaction("projects", mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(Error("저장 공간을 확인하고 JSON으로 백업하세요."));
      fn(
        tx.objectStore("projects"),
        (v) => (result = v),
        (reason) => {
          reject(Error(reason));
          tx.abort();
        },
      );
    });
  }
  return {
    close() {
      ready.then(
        (db) => db.close(),
        () => {},
      );
    },

    list() {
      return run("readonly", (s, done) => {
        s.getAll().onsuccess = (e) =>
          done(e.target.result.sort((a, b) => b.modified - a.modified));
      });
    },
    get(id) {
      return run("readonly", (s, done) => {
        s.get(id).onsuccess = (e) => done(e.target.result);
      });
    },
    remove(id, expected) {
      return run("readwrite", (s, done, fail) => {
        s.get(id).onsuccess = (e) => {
          const previous = e.target.result;
          if (!previous) return done();
          if (previous.version !== expected)
            return fail("다른 탭에서 수정했어요. 목록을 다시 확인해 주세요.");
          s.delete(id);
          done();
        };
      });
    },
    save(data, expected) {
      return run("readwrite", (s, done, fail) => {
        s.get(data.id).onsuccess = (e) => {
          const previous = e.target.result;
          if ((previous?.version ?? 0) !== expected)
            return fail(
              "다른 탭에서 수정했어요. JSON으로 백업하고 다시 열어 주세요.",
            );
          const row = { ...data, version: expected + 1 };
          s.put(row);
          done(row);
        };
      });
    },
  };
}
