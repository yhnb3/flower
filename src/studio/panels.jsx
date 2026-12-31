import React, { useState } from "react";
import { Button } from "@base-ui/react/button";
export function resizePanel(root) {
  const handle = root.querySelector("#resize-panel");
  const set = (width) => {
    width = Math.min(360, Math.max(180, Math.round(width)));
    handle.setAttribute("aria-valuenow", width);
    root
      .querySelector("main")
      .style.setProperty("--options-width", width + "px");
  };
  handle.onpointerdown = (e) => handle.setPointerCapture(e.pointerId);
  handle.onpointermove = (e) => {
    if (handle.hasPointerCapture(e.pointerId))
      set(handle.parentElement.getBoundingClientRect().right - 22 - e.clientX);
  };
  handle.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    set(
      Number(handle.getAttribute("aria-valuenow")) +
        (e.key === "ArrowLeft" ? 12 : -12),
    );
  };
}

export function LayersPanel({ layers, select, change }) {
  return (
    <div id="layer-list">
      {!layers.some(Boolean) &&
        "그림을 불러오면 여기에서 표시와 잠금을 관리할 수 있어요."}
      {layers.map(
        (layer, index) =>
          layer && (
            <LayerRow
              key={index}
              layer={layer}
              index={index}
              select={select}
              change={change}
            />
          ),
      )}
    </div>
  );
}
function LayerRow({ layer, index, select, change }) {
  const [hidden, setHidden] = useState(!!layer.hidden);
  const [locked, setLocked] = useState(!!layer.locked);
  const name =
    layer.sample == null
      ? "그림 " + (index + 1)
      : layer.sample % 2
        ? "뒷면"
        : "앞면";
  return (
    <div className="row">
      <Button disabled={hidden} onClick={() => select(index)}>
        {name}
      </Button>
      <Button
        onClick={() => {
          change(() => {
            layer.hidden = !hidden;
          });
          setHidden(!hidden);
        }}
      >
        {hidden ? "표시" : "숨기기"}
      </Button>
      <Button
        onClick={() => {
          change(() => {
            layer.locked = !locked;
          });
          setLocked(!locked);
        }}
      >
        {locked ? "잠금 해제" : "잠그기"}
      </Button>
    </div>
  );
}
