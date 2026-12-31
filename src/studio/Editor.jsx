import React, { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import EditorSurface from "./EditorSurface.jsx";
import { mountEditor } from "./engine.jsx";

export default function Editor({ project, save, leave, editorBack }) {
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
    let current = project;
    const cleanup = mountEditor(
      root,
      project,
      async (doc, preview) => {
        current = await handlers.current.save({
          ...current,
          doc,
          name: doc.name,
          preview,
          modified: doc.modified,
        });
        return current.status;
      },
      () => handlers.current.leave(),
      setActions,
      setPanel,
    );
    return () => {
      cleanup();
      header.inert = false;
      document.body.style.overflow = overflow;
    };
  }, [project, root]);
  return (
    <div ref={attach} aria-label="도식화 편집기" role="region">
      {root && createPortal(<EditorSurface />, root)}
      {panel && createPortal(panel, root.querySelector("#dialog-body"))}
      {actions && createPortal(actions, root.querySelector("#actions"))}
    </div>
  );
}
