import React, { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import EditorSurface from "./EditorSurface.jsx";
import { createEditorSync } from "./editor-sync.js";
import { mountEditor } from "./engine.jsx";

export default function Editor({
  project,
  clipboard,
  workspace,
  save,
  leave,
  editorBack,
}) {
  const [root, setRoot] = React.useState(null);
  const [panel, setPanel] = React.useState(null);
  const [actions, setActions] = React.useState(null);
  const attach = React.useCallback((host) => {
    if (host) setRoot(host.shadowRoot ?? host.attachShadow({ mode: "open" }));
  }, []);
  const handlers = useRef();
  handlers.current = { save, leave };
  React.useImperativeHandle(
    editorBack,
    () => root && (() => root.querySelector("#back").click()),
    [root],
  );
  useLayoutEffect(() => {
    if (!root) return;
    const host = root.host;
    const header = host.parentElement.querySelector(".topbar");
    header.inert = true;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const sync = createEditorSync(project, workspace, (row) =>
      handlers.current.save(row),
    );
    window.addEventListener("online", sync.flush);
    function visibility() {
      if (document.hidden) sync.flush();
    }
    document.addEventListener("visibilitychange", visibility);
    const cleanup = mountEditor(
      root,
      project,
      sync.persist,
      () => handlers.current.leave(sync.close()),
      setActions,
      setPanel,
      clipboard,
    );
    return () => {
      cleanup();
      sync.close();
      window.removeEventListener("online", sync.flush);
      document.removeEventListener("visibilitychange", visibility);
      header.inert = false;
      document.body.style.overflow = overflow;
    };
  }, [project, root, workspace, clipboard]);
  return (
    <div ref={attach} aria-label="도식화 편집기" role="region">
      {root && createPortal(<EditorSurface />, root)}
      {panel && createPortal(panel, root.querySelector("#dialog-body"))}
      {actions && createPortal(actions, root.querySelector("#actions"))}
    </div>
  );
}
