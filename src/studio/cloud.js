import { uploadImages, downloadImages } from "./assets.js";
import { studioLimit, validStudio } from "../../shared/studio-contract.js";
export function studioRequest(getToken, endpoint) {
  return async function request(query, body) {
    const token = await getToken();
    if (!token) throw Error("로그인을 확인하세요.");
    const response = await fetch(endpoint + (query ? "?" + query : ""), {
      method: body ? "PUT" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok)
      throw Error(
        response.status === 409
          ? "다른 기기의 변경 있음 · 복제 후 서버본 받기"
          : "기기에만 저장됨 · 동기화 재시도 필요",
      );
    return response.json();
  };
}
export function createCloud(getToken, store) {
  const request = studioRequest(getToken, "/api/studio");
  async function pull(id, version) {
    const { data, revision } = await request("id=" + id);
    if (!validStudio(data) || data.id !== id || !Number.isSafeInteger(revision))
      throw Error("서버 파일을 확인하세요.");
    const doc = await downloadImages(data.doc, request);
    return store.save(
      { ...data, doc, remote: revision, pending: false, status: "동기화됨" },
      version,
    );
  }
  async function push(x) {
    const { id, doc, name, modified, folder, task, deleted, preview } = x;
    const body = JSON.stringify({
      data: {
        id,
        doc: await uploadImages(doc, request),
        name,
        modified,
        folder,
        task,
        deleted,
        preview,
      },
      revision: x.remote,
    });
    if (new Blob([body]).size > studioLimit)
      throw Error("이미지를 제외한 편집 데이터 3MB 초과 · 기기에만 저장됨");
    const { revision } = await request("id=" + id, body);
    if (revision !== x.remote + 1) throw Error("서버 응답을 확인하세요.");
    return store.save(
      { ...x, remote: revision, pending: false, status: "동기화됨" },
      x.version,
    );
  }
  async function sync() {
    const remote = await request();
    const local = await store.list();
    const byId = new Map(local.map((x) => [x.id, x]));
    const errors = new Set();
    for (const r of remote) {
      const x = byId.get(r.id);
      if (!x || (!x.pending && x.remote < r.revision)) {
        try {
          await pull(r.id, x?.version ?? 0);
        } catch {
          errors.add("일부 작업을 받지 못했어요. 동기화를 다시 시도하세요.");
        }
      }
    }
    for (const x of local.filter((x) => x.pending)) {
      try {
        await push(x);
      } catch (e) {
        errors.add(e.message);
      }
    }
    return [...errors].join(" / ");
  }
  return { sync, push, pull };
}
