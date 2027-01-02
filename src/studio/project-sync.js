import { validStudioId } from "../../shared/studio-contract.js";

function isPurged(row, id) {
  return (
    row.purged === true &&
    row.id === id &&
    validStudioId(id) &&
    Number.isSafeInteger(row.revision) &&
    row.revision > 1 &&
    row.data == null
  );
}

// Both image backends use the same project revisions and deletion rules.
export function createProjectSync(request, store, upload, decode) {
  async function pull(id, version) {
    const response = await request("id=" + id);
    if (isPurged(response, id)) {
      // A purge can win the race between listing a project and opening it.
      if (version) await store.remove(id, version);
      return;
    }
    const { data, revision } = response;
    if (data?.id !== id || !Number.isSafeInteger(revision) || revision < 1)
      throw Error("서버 파일을 확인하세요.");
    const row = await decode(data);
    return store.save(
      { ...row, remote: revision, pending: false, status: "동기화됨" },
      version,
    );
  }
  async function push(x) {
    const revision = await upload(x);
    return store.save(
      { ...x, remote: revision, pending: false, status: "동기화됨" },
      x.version,
    );
  }
  async function purge(x) {
    if (
      !validStudioId(x.id) ||
      !Number.isSafeInteger(x.remote) ||
      x.remote < 1 ||
      x.deleted !== true ||
      x.pending
    )
      throw Error("휴지통을 먼저 동기화해 주세요.");
    const result = await request(
      "id=" + x.id + "&revision=" + x.remote,
      undefined,
      "DELETE",
    );
    if (!isPurged(result, x.id) || result.revision !== x.remote + 1)
      throw Error("서버 응답을 확인하세요.");
  }
  async function sync(onConflict) {
    const remote = await request();
    const local = await store.list();
    const byId = new Map(local.map((row) => [row.id, row]));
    const purged = new Set();
    const errors = new Set();
    let failed = 0;
    for (const row of remote) {
      const x = byId.get(row.id);
      try {
        if (isPurged(row, row.id)) {
          if (!x) continue;
          purged.add(row.id);
          if (x.pending) {
            // Keep unsent edits available for explicit recovery under a new ID.
            onConflict?.(row.id, true);
            errors.add(
              "다른 기기에서 삭제한 작업에 저장되지 않은 변경이 있어요. 기기 복사본을 보관해 주세요.",
            );
          } else if (x.remote < row.revision) {
            await store.remove(x.id, x.version);
          }
        } else if (!x || (!x.pending && x.remote < row.revision)) {
          await pull(row.id, x?.version ?? 0);
        }
      } catch {
        failed++;
      }
    }
    if (failed)
      errors.add(`작업 ${failed}개를 받지 못했어요. 동기화를 다시 시도하세요.`);
    for (const x of local) {
      if (!x.pending || purged.has(x.id)) continue;
      try {
        await push(x);
      } catch (e) {
        if (e.status === 409) onConflict?.(x.id, false);
        errors.add(
          e.message?.includes("기기")
            ? e.message
            : e.message?.includes("32MiB")
              ? "이미지당 32MiB 초과 · 기기에만 저장됨"
              : "기기에만 저장됨 · 동기화 재시도 필요",
        );
      }
    }
    return [...errors].join(" / ");
  }
  return { sync, push, pull, upload, purge };
}
