import { createStore } from "./storage.js";
import { createCloud } from "./cloud.js";

// The project source is assigned by the store, never by imported JSON.
export function createWorkspace(
  scope,
  getToken,
  mode = import.meta.env?.VITE_STUDIO_R2,
  openStore = createStore,
) {
  const legacy = openStore(scope);
  const legacyCloud = getToken && createCloud(getToken, legacy);
  const objects =
    getToken && ["new", "existing"].includes(mode)
      ? openStore(scope, true)
      : null;
  let objectCloud;
  async function getCloud(source) {
    if (source === "legacy") return legacyCloud;
    if (!objects || source !== "r2")
      throw Error("작업 저장 위치를 확인해 주세요.");
    if (!objectCloud) {
      const { createObjectCloud } = await import("./objects.js");
      objectCloud = createObjectCloud(getToken, objects);
    }
    return objectCloud;
  }
  const forNew = objects && mode === "new" ? "r2" : "legacy";
  function getStore(source) {
    if (source === "legacy") return legacy;
    if (source === "r2" && objects) return objects;
    throw Error("작업 저장 위치를 확인해 주세요.");
  }
  const tag = (row, source) => ({ ...row, source });
  return {
    forNew,
    async refresh() {
      const items = [],
        messages = [];
      for (const source of objects ? ["legacy", "r2"] : ["legacy"]) {
        const store = getStore(source);
        try {
          const cloud = await getCloud(source);
          if (cloud) messages.push(await cloud.sync());
        } catch {
          messages.push("동기화할 수 없어요. 이 기기의 작업을 표시합니다.");
        }
        try {
          items.push(...(await store.list()).map((row) => tag(row, source)));
        } catch {
          messages.push("기기 저장 공간을 확인해 주세요.");
        }
      }
      return {
        items: items.sort((a, b) => b.modified - a.modified),
        error: messages.filter(Boolean).join(" / "),
      };
    },
    async open({ source, ...row }) {
      const cloud = await getCloud(source);
      return cloud?.materialize
        ? tag(await cloud.materialize(row), source)
        : tag(row, source);
    },
    async save(source, row, version) {
      return tag(await getStore(source).save(row, version), source);
    },
    async pull(x) {
      return (await getCloud(x.source)).pull(x.id, x.version);
    },
    close() {
      legacy.close();
      objects?.close();
    },
  };
}
