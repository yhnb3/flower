// Serialize local commits and server acknowledgements, never a network wait.
// A slow upload must not block saving the next edit on this device.
export function createEditorSync(project, workspace, save, delay = 1500) {
  let current = project;
  let local = Promise.resolve();
  let inFlight;
  let timer;
  let closed = false;
  let report = () => {};

  function enqueue(action) {
    const next = local.then(action);
    local = next.catch(() => {});
    return next;
  }

  function schedule() {
    clearTimeout(timer);
    if (!closed && current.pending) timer = setTimeout(flush, delay);
  }

  function persist(doc, preview, onStatus) {
    report = onStatus;
    return enqueue(async () => {
      current = await save({
        ...current,
        doc,
        name: doc.name,
        preview,
        modified: doc.modified,
      });
      schedule();
      return current.status;
    });
  }

  function flush() {
    if (closed || !current.pending) return;
    if (inFlight) return inFlight;
    clearTimeout(timer);
    const sent = current;
    report("동기화 중");
    inFlight = workspace
      .upload(sent)
      .then((remote) =>
        enqueue(async () => {
          // Save the acknowledged revision on the latest local document. The
          // store's expected version still guards against a different tab.
          const pending = current !== sent;
          const { source, ...row } = current;
          current = await workspace.save(
            source,
            {
              ...row,
              remote,
              pending,
              status: pending ? "기기에 저장됨 · 동기화 대기" : "동기화됨",
            },
            row.version,
          );
          if (!closed) report(current.status);
        }),
      )
      .catch((error) => {
        if (!closed)
          report(
            error.status === 409
              ? "다른 기기에서 수정됨 · 작업실에서 복구"
              : "기기에 저장됨 · 동기화 재시도 필요",
          );
      })
      .finally(() => {
        inFlight = null;
        if (!closed && current !== sent && current.pending) schedule();
      });
    return inFlight;
  }

  function close() {
    closed = true;
    clearTimeout(timer);
    return inFlight;
  }
  return { persist, flush, close };
}
