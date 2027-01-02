import { createProjectSync } from "./project-sync.js";
import { uploadImages, downloadImages } from "./assets.js";
import { studioLimit, validStudio } from "../../shared/studio-contract.js";
export function studioRequest(getToken, endpoint) {
  return async function request(query, body, method = body ? "PUT" : "GET") {
    const token = await getToken();
    if (!token) throw Error("로그인을 확인하세요.");
    const response = await fetch(endpoint + (query ? "?" + query : ""), {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const error = Error(
        response.status === 409
          ? "다른 기기의 변경 있음 · 복제 후 서버본 받기"
          : "기기에만 저장됨 · 동기화 재시도 필요",
      );
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
}
export function createCloud(getToken, store) {
  const request = studioRequest(getToken, "/api/studio");
  async function upload(x) {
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
    return revision;
  }
  return createProjectSync(request, store, upload, async (data) => {
    if (!validStudio(data)) throw Error("서버 파일을 확인하세요.");
    return { ...data, doc: await downloadImages(data.doc, request) };
  });
}
