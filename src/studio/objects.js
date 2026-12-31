import {
  imageLimit,
  validImage,
  validObjectProject,
} from "../../shared/studio-objects.js";
import { studioLimit } from "../../shared/studio-contract.js";
import { studioRequest } from "./cloud.js";

async function hash(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
async function decode(source) {
  const match = /^data:(image\/(?:jpeg|png));base64,/.exec(source);
  if (!match) throw Error("이미지 형식을 확인해 주세요.");
  const encoded = source.slice(match[0].length);
  if (encoded.length > 4 * Math.ceil(imageLimit / 3))
    throw Error("이미지당 32MiB까지 동기화할 수 있어요.");
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const ref = { type: match[1], hash: await hash(bytes), bytes: bytes.length };
  if (!validImage(ref)) throw Error("이미지 크기를 확인해 주세요.");
  return { ref, bytes };
}
async function transfer(url, options) {
  if (!url || new URL(url).protocol !== "https:")
    throw Error("저장소 주소를 확인해 주세요.");
  return fetch(url, {
    ...options,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(90000),
  });
}

export function createObjectCloud(getToken, store) {
  const request = studioRequest(getToken, "/api/studio-r2");
  async function download(ref) {
    if (!validImage(ref)) throw Error("이미지 정보를 확인해 주세요.");
    const [url] = await request("objects=read", JSON.stringify([ref]));
    const res = await transfer(url);
    if (!res.ok || Number(res.headers.get("content-length")) !== ref.bytes)
      throw Error("이미지 다운로드 실패");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== ref.bytes || (await hash(bytes)) !== ref.hash)
      throw Error("이미지 원본과 일치하지 않아요.");
    let encoded = "";
    // Multiples of three avoid padding inside the data URL.
    for (let i = 0; i < bytes.length; i += 24576)
      encoded += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
    return "data:" + ref.type + ";base64," + encoded;
  }
  async function push(x) {
    const { id, name, modified, folder, task, deleted } = x;
    const files = new Map();
    async function stage(source) {
      const file = await decode(source);
      files.set(file.ref.hash, file);
      return file.ref;
    }
    const layers = [];
    for (const layer of x.doc.layers) {
      if (!layer?.src) {
        layers.push(layer);
        continue;
      }
      const { src, ...position } = layer;
      layers.push({ ...position, image: await stage(src) });
    }
    const data = {
      id,
      name,
      modified,
      folder,
      task,
      deleted,
      preview: await stage(x.preview),
      doc: { ...x.doc, layers },
    };
    if (!validObjectProject(data))
      throw Error("저장할 도식화를 확인해 주세요.");
    const body = JSON.stringify({ data, revision: x.remote });
    if (new Blob([body]).size > studioLimit)
      throw Error("편집 데이터 3MB 초과");
    const uploads = [...files.values()];
    const urls = await request(
      "objects=write",
      JSON.stringify(uploads.map((file) => file.ref)),
    );
    for (const [index, { ref, bytes }] of uploads.entries()) {
      if (urls[index] === null) continue;
      const response = await transfer(urls[index], {
        method: "PUT",
        body: bytes,
        headers: { "Content-Type": ref.type, "If-None-Match": "*" },
      });
      // Finish the PUT response before committing metadata, including a racing upload.
      await response.arrayBuffer();
      if (!response.ok && response.status !== 412)
        throw Error("이미지 전송 실패");
    }
    const { revision } = await request("id=" + id, body);
    if (revision !== x.remote + 1) throw Error("서버 응답을 확인해 주세요.");
    return store.save(
      { ...x, remote: revision, pending: false, status: "동기화됨" },
      x.version,
    );
  }
  async function pull(id, version) {
    const { data, revision } = await request("id=" + id);
    if (
      !validObjectProject(data) ||
      data.id !== id ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    )
      throw Error("서버 파일을 확인하세요.");
    const preview = await download(data.preview);
    return store.save(
      {
        ...data,
        preview,
        remote: revision,
        pending: false,
        status: "동기화됨",
      },
      version,
    );
  }
  // Opening a project is the only time its full-resolution images are needed.
  async function materialize(x) {
    if (!x.doc.layers.some((layer) => layer?.image)) return x;
    const layers = [];
    const cache = new Map();
    for (const layer of x.doc.layers) {
      if (!layer?.image) {
        layers.push(layer);
        continue;
      }
      const { image, ...position } = layer;
      if (!cache.has(image.hash)) cache.set(image.hash, await download(image));
      layers.push({ ...position, src: cache.get(image.hash) });
    }
    return store.save({ ...x, doc: { ...x.doc, layers } }, x.version);
  }
  async function sync() {
    const remote = await request();
    const local = await store.list();
    const byId = new Map(local.map((row) => [row.id, row]));
    let failed = 0;
    for (const row of remote) {
      const x = byId.get(row.id);
      if (x && (x.pending || x.remote >= row.revision)) continue;
      try {
        await pull(row.id, x?.version ?? 0);
      } catch {
        failed++;
      }
    }
    const errors = new Set();
    if (failed)
      errors.add(`작업 ${failed}개를 받지 못했어요. 동기화를 다시 시도하세요.`);
    for (const x of local.filter((x) => x.pending)) {
      try {
        await push(x);
      } catch (e) {
        errors.add(
          e.message?.includes("다른 기기")
            ? e.message
            : e.message?.includes("32MiB")
              ? "이미지당 32MiB 초과 · 기기에만 저장됨"
              : "기기에만 저장됨 · 동기화 재시도 필요",
        );
      }
    }
    return [...errors].join(" / ");
  }
  return { sync, pull, materialize };
}
