import React from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { flushSync } from "react-dom";
import { Field } from "@base-ui/react/field";
import { resizePanel, LayersPanel } from "./panels.jsx";
import { pdf } from "./pdf.js";
import { knit } from "./templates.js";
import StudioSelect from "./StudioSelect.jsx";
import { uid } from "./storage.js";
export function mountEditor(
  root,
  initial,
  persist,
  leave,
  setActions,
  setPanel,
) {
  resizePanel(root);
  const controller = new AbortController(),
    signal = controller.signal;
  let revision = 0,
    queue = Promise.resolve(),
    dirty = false,
    stopped = false;
  const $ = (s) => root.querySelector(s),
    stage = $("#stage"),
    canvas = $("canvas"),
    dialog = $("dialog"),
    actions = $("#actions");
  const W = 1600,
    H = 960,
    orange = "#ee761c",
    clamp = (v, a, b) => Math.max(a, Math.min(v, b)),
    copy = (v) => JSON.parse(JSON.stringify(v));
  const images = new Map();
  let samples;
  function template(layer) {
    const color = doc.colorway ?? "#ffffff";
    if (samples?.color !== color) samples = { color };
    return (samples[layer.sample] ??= knit(
      layer.sample % 2 === 1,
      color,
      layer.sample >= 2,
    ));
  }

  function sheet(example = false) {
    return {
      version: 3,
      id: uid(),
      modified: Date.now(),
      shapes: [],
      name: example ? "후드 가디건 · 예시" : "새 도식화",
      example,
      layers: example
        ? [{ sample: 0, x: 520, y: 90, w: 560, h: 754, locked: true }]
        : [null],
      strokes: [],
      notes: example
        ? [
            {
              x: 230,
              y: 265,
              ax: 635,
              ay: 305,
              text: "헤라시",
              size: 32,
              bold: true,
            },
            {
              x: 1150,
              y: 180,
              ax: 913,
              ay: 154,
              text: "후드 중심선",
              size: 30,
            },
            {
              x: 1125,
              y: 654,
              ax: 920,
              ay: 650,
              text: "밑단 1×1 립",
              size: 30,
            },
            { x: 260, y: 792, ax: 575, ay: 798, text: "소맷단 립", size: 30 },
          ]
        : [],
    };
  }
  let doc = sheet(),
    mode = "select",
    sel = null,
    zoom = 1,
    scale = 1,
    dx = 0,
    dy = 0,
    undo = [],
    redo = [],
    drag = null,
    draft = null,
    points = new Map(),
    pinch = null;
  const selected = () =>
    sel &&
    (sel.s != null
      ? doc.shapes[sel.s]
      : sel.n != null
        ? doc.notes[sel.n]
        : doc.layers[sel.l]);
  function snapshot() {
    return {
      ...doc,
      layers: doc.layers.map((l) => l && { ...l }),
      shapes: copy(doc.shapes),
      notes: copy(doc.notes),
      strokes: doc.strokes.slice(),
    };
  }
  function layout() {
    let w = stage.clientWidth,
      h = stage.clientHeight;
    scale = Math.min((w - 8) / W, (h - 8) / H) * zoom;
    let a = W * scale,
      b = H * scale;
    dx = clamp(dx, -Math.max(0, (a - w) / 2), Math.max(0, (a - w) / 2));
    dy = clamp(dy, -Math.max(0, (b - h) / 2), Math.max(0, (b - h) / 2));
    Object.assign(canvas.style, {
      width: a + "px",
      height: b + "px",
      left: (w - a) / 2 + dx + "px",
      top: (h - b) / 2 + dy + "px",
    });
    $("#percent").textContent = Math.round(zoom * 100) + "%";
    draw();
  }
  function fit() {
    zoom = 1;
    dx = dy = 0;
    layout();
  }
  function font(g, n) {
    g.font = (n.bold ? "700 " : "500 ") + n.size + "px Han,sans-serif";
    g.textBaseline = "top";
  }
  function box(g, n) {
    font(g, n);
    return {
      x: n.x,
      y: n.y,
      w: Math.max(...n.text.split("\n").map((t) => g.measureText(t).width), 10),
      h: n.text.split("\n").length * n.size * 1.35,
    };
  }
  function bound(n) {
    let b = n.text ? box(canvas.getContext("2d"), n) : n;
    n.x = clamp(n.x, 0, W - b.w);
    n.y = clamp(n.y, 0, H - b.h);
  }
  function arrow(g, x, y, u, v, color = orange, width = 3.6) {
    const a = Math.atan2(y - v, x - u);
    g.save();
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(u, v);
    g.lineTo(x - 9 * Math.cos(a), y - 9 * Math.sin(a));
    g.stroke();
    g.translate(x, y);
    g.rotate(a);
    const k = Math.max(0.7, width / 4);
    g.scale(k, k);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-18, -8);
    g.lineTo(-18, 8);
    g.fill();
    g.restore();
  }
  // Scale fine line art in steps so small previews preserve narrow strokes.
  const thumbnails = new WeakMap();
  function previewImage(img, width) {
    if (img.width <= width * 2 || !width) return img;
    let small = thumbnails.get(img);
    if (!small) {
      small = document.createElement("canvas");
      small.width = Math.ceil(img.width / 2);
      small.height = Math.ceil(img.height / 2);
      small.getContext("2d").drawImage(img, 0, 0, small.width, small.height);
      thumbnails.set(img, small);
    }
    return previewImage(small, width);
  }
  function paint(c, notes = true, edit = false) {
    const g = c.getContext("2d");
    g.save();
    g.imageSmoothingQuality = "high";
    g.scale(c.width / W, c.height / H);
    g.fillStyle = "white";
    g.fillRect(0, 0, W, H);
    doc.layers.forEach((l, i) => {
      if (l && !l.hidden) {
        const img = l.src ? images.get(l.src) : template(l);
        if (img)
          g.drawImage(
            edit ? previewImage(img, Math.max(1, (l.w * c.width) / W)) : img,
            l.x,
            l.y,
            l.w,
            l.h,
          );
      }
    });
    for (const stroke of doc.strokes) {
      const l = doc.layers[stroke.layer],
        pts = stroke.points;
      if (l?.hidden) continue;
      g.save();
      if (l) {
        g.translate(l.x, l.y);
        g.scale(l.w / stroke.base, l.w / stroke.base);
      }
      g.strokeStyle = stroke.color;
      g.lineWidth = stroke.width;
      g.lineCap = g.lineJoin = "round";
      g.beginPath();
      g.moveTo(...pts[0]);
      g.lineTo(pts[0][0] + 0.001, pts[0][1]);
      for (const p of pts) g.lineTo(...p);
      g.stroke();
      g.restore();
    }
    if (notes) for (const n of doc.shapes) renderShape(g, n);
    if (notes)
      for (const n of doc.notes) {
        let b = box(g, n);
        if (n.ax != null) {
          let x = clamp(n.ax, b.x - 7, b.x + b.w + 7),
            y = clamp(n.ay, b.y - 7, b.y + b.h + 7);
          if (x !== n.ax || y !== n.ay)
            arrow(g, n.ax, n.ay, x, y, n.line, n.width);
        }

        g.fillStyle = n.color || "#34373f";
        g.textAlign = n.align || "left";
        const offset =
          n.align === "center" ? b.w / 2 : n.align === "right" ? b.w : 0;
        n.text
          .split("\n")
          .forEach((t, i) =>
            g.fillText(t, n.x + offset, n.y + i * n.size * 1.35),
          );
      }
    if (edit && draft) arrow(g, draft.x, draft.y, draft.u, draft.v);
    let n = edit && selected();
    if (n) {
      let b = n.kind ? shapeBounds(n) : n.text ? box(g, n) : n;
      g.strokeStyle = orange;
      g.lineWidth = 1.7 / scale;
      g.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
      function dot(x, y) {
        g.beginPath();
        g.fillStyle = "white";
        g.arc(x, y, 8 / scale, 0, 7);
        g.fill();
        g.stroke();
      }
      if (n.kind) {
        dot(n.x, n.y);
        dot(n.u, n.v);
      } else if (n.ax != null) dot(n.ax, n.ay);
      if (!n.kind && !n.text && !n.locked) dot(n.x + n.w, n.y + n.h);
    }
    g.restore();
  }
  canvas.width = 3200;
  canvas.height = 1920;
  function draw() {
    const width = Math.min(
      3200,
      Math.max(
        400,
        Math.round((W * scale * Math.max(devicePixelRatio, 1)) / 5) * 5,
      ),
    );
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = (width * 3) / 5;
    }
    paint(canvas, true, true);
  }
  let timer;
  function toast(msg) {
    let t = $("#toast");
    clearTimeout(timer);
    t.textContent = msg;
    t.hidden = false;
    timer = setTimeout(() => (t.hidden = true), 3000);
  }
  function refresh() {
    $("#title span").textContent = doc.name;
    $("#undo").disabled = !undo.length;
    $("#redo").disabled = !redo.length;
    root.querySelectorAll("[data-mode]").forEach((b) => {
      const active = mode === b.dataset.mode;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    const n = selected();
    const tools = [];
    function action(label, onClick, className) {
      tools.push(
        <Button key={label} className={className} onClick={onClick}>
          {label}
        </Button>,
      );
    }
    function hint(text) {
      tools.push(<span key="hint">{text}</span>);
    }
    if (n) {
      if (n.kind) {
        if (n.kind === "measure") action("실측 입력", () => measure(n));
        tools.push(lineTools(n));
        action("복제", duplicate);
      } else if (n.text) {
        action("글자 편집", () => edit(n));
        action("복제", duplicate);
        if (n.ax != null) tools.push(lineTools(n));
        else {
          action("작게", () => sizeBy(-2));
          action("크게", () => sizeBy(2));
        }
      } else {
        if (n.sample != null) {
          hint("템플릿 원단 색상");
          tools.push(
            <Input
              key="fabric"
              type="color"
              title="템플릿 원단 색상"
              value={doc.colorway ?? "#ffffff"}
              onValueChange={(value) =>
                change(() => {
                  doc.colorway = value;
                })
              }
            />,
          );
          action("색상표", async () => {
            const before = doc;
            try {
              const { default: Palette } =
                await import("../design-system/Palette.jsx");
              if (stopped || dialog.open || doc !== before) return;
              modal(
                "원단 색상",
                <div id="colors">
                  <Palette
                    initial={doc.colorway ?? "#ffffff"}
                    apply={(hex) => {
                      change(() => {
                        doc.colorway = hex;
                      });
                      dialog.close();
                    }}
                  />
                </div>,
                "닫기",
                () => {},
              );
              $("#ok").hidden = true;
            } catch {
              toast("색상표를 열 수 없어요. 기본 색상 선택을 이용하세요.");
            }
          });
        }
        action(n.locked ? "잠금 해제" : "잠그기", () =>
          change(() => (n.locked = !n.locked)),
        );
        if (!n.locked) {
          for (const k of [-1, 1])
            action(k < 0 ? "작게" : "크게", () =>
              change(() => {
                resizeLayer(n, n.w * (k < 0 ? 0.9 : 1.1));
                bound(n);
              }),
            );
          action("중앙", () =>
            change(() => {
              n.x = (W - n.w) / 2;
              n.y = (H - n.h) / 2;
            }),
          );
        }
      }
      if (!n.locked) action("삭제", remove, "danger");
      action("완료", () => tool("select"), "dark");
    } else if (["pen", "erase"].includes(mode)) {
      const pen = mode === "pen";
      hint(pen ? "펜 굵기" : "흰색 가리기");
      tools.push(
        <BrushControls
          key={mode}
          pen={pen}
          initialWidth={widths[mode]}
          color={penColor}
          onWidth={(value) => {
            widths[pen ? "pen" : "erase"] = value;
          }}
          onColor={(value) => {
            penColor = value;
          }}
        />,
      );
    } else
      hint(
        {
          shape: kinds[shapeType] + " · 드래그로 그리기",
          select: "그림이나 글자를 선택하세요 · 글자를 두 번 누르면 편집",
          text: "글자를 놓을 곳을 누르세요",
          arrow: "표시할 부위에서 글자를 놓을 곳까지 끌어주세요",
          pan: "확대한 화면을 끌어 이동하세요",
        }[mode],
      );
    setActions(tools);
    $("#hint").textContent = n?.kind
      ? "두 원으로 크기 조절 · 가운데를 끌어 이동"
      : n?.text
        ? n.ax != null
          ? "주황 원으로 화살촉 이동 · 글자는 따로 드래그"
          : "글자를 끌어 이동 · 두 번 눌러 편집"
        : n?.locked
          ? "그림 잠김 · 잠금 해제 후 이동 가능"
          : n
            ? "그림을 끌어 이동 · 모서리 원으로 크기 조절"
            : "두 손가락으로 확대 · 이동";
    draw();
  }
  let widths = { pen: 1.5, erase: 28 },
    penColor = "#34373f",
    lastTap = null;
  function duplicate() {
    const n = selected();
    if (n?.kind) {
      change(() => {
        const v = { ...n };
        moveShape(v, n, 36, 36);
        sel = { s: doc.shapes.push(v) - 1 };
      });
      return;
    }
    if (!n?.text) return;
    change(() => {
      const v = { ...n, x: n.x + 32, y: n.y + 54 };
      bound(v);
      if (n.ax != null) {
        v.ax = clamp(n.ax + 32, 0, W);
        v.ay = clamp(n.ay + 54, 0, H);
      }
      sel = { n: doc.notes.push(v) - 1 };
    });
  }
  function sizeBy(delta) {
    const n = selected(),
      size = clamp(n.size + delta, 10, 128),
      b = box(canvas.getContext("2d"), { ...n, size });
    if (b.w <= W && b.h <= H)
      change(() => {
        n.size = size;
        bound(n);
      });
  }
  function remove() {
    if (selected() && !selected().locked)
      change(() => {
        if (sel.s != null) doc.shapes.splice(sel.s, 1);
        else if (sel.n != null) doc.notes.splice(sel.n, 1);
        else {
          doc.layers[sel.l] = null;
          doc.strokes = doc.strokes.filter((s) => s.layer !== sel.l);
        }
        sel = null;
      });
  }
  function resizeLayer(n, w) {
    let ratio = n.h / n.w;
    n.w = clamp(w, Math.min(80, 80 / ratio), Math.min(W, H / ratio));
    n.h = n.w * ratio;
  }
  function commit(prev) {
    if (doc.example && prev.example) doc.example = false;
    undo.push(prev);
    if (undo.length > 35) undo.shift();
    redo = [];
    refresh();
    saveLocal();
    const keep = new Set(
      [...undo, doc].flatMap((d) => d.layers.map((l) => l?.src)),
    );
    for (const src of images.keys()) if (!keep.has(src)) images.delete(src);
  }
  function change(fn) {
    let old = snapshot();
    fn();
    commit(old);
  }
  function historyStep(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    doc = from.pop();
    tool("select");
    saveLocal();
  }
  function tool(m) {
    mode = m;
    sel = null;
    refresh();
  }
  for (const b of root.querySelectorAll("[data-mode]"))
    b.onclick = () => tool(b.dataset.mode);
  $("#undo").onclick = () => historyStep(undo, redo);
  $("#redo").onclick = () => historyStep(redo, undo);
  function magnify(f) {
    let z = clamp(zoom * f, 1, 12);
    dx *= z / zoom;
    dy *= z / zoom;
    zoom = z;
    layout();
  }
  $("#plus").onclick = () => magnify(1.25);
  $("#minus").onclick = () => magnify(0.8);
  $("#percent").onclick = $("#fit").onclick = () => fit();

  const observer = new ResizeObserver(layout);
  observer.observe(stage);
  let panelId = 0;
  function modal(title, content, label, fn) {
    dialog.setAttribute("aria-label", title);
    $("dialog h2").textContent = title;
    // Native showModal and the engine read the new form immediately.
    const id = ++panelId;
    flushSync(() =>
      setPanel(<React.Fragment key={id}>{content}</React.Fragment>),
    );
    $("#cancel").hidden = $("#ok").hidden = false;
    $("#ok").textContent = label;
    $("#cancel").onclick = () => dialog.close();
    $("#ok").onclick = () => {
      if (fn() !== false) dialog.close();
    };
    dialog.addEventListener(
      "close",
      () => {
        if (id === panelId && !stopped) setPanel(null);
      },
      { once: true },
    );
    dialog.showModal();
    keyboard();
  }
  function keyboard() {
    const v = window.visualViewport;
    if (v && dialog.open) {
      dialog.style.maxHeight = Math.max(160, v.height - 16) + "px";
      dialog.style.top = v.offsetTop + "px";
      dialog.style.bottom = innerHeight - v.height - v.offsetTop + "px";
    }
  }
  window.visualViewport?.addEventListener("resize", keyboard, { signal });
  window.visualViewport?.addEventListener("scroll", keyboard, { signal });

  let style = { size: 30, color: "#34373f", bold: false, align: "left" };
  function edit(n, create = false) {
    if (create) Object.assign(n, style);
    let alignment = n.align || "left";
    function read() {
      return {
        text: $("textarea").value.trim(),
        size: +$("#size").value,
        bold: $("#bold").checked,
        color: $("#ink").value,
        align: alignment,
      };
    }
    modal(
      create ? "텍스트 추가" : "텍스트 편집",
      <>
        <Field.Control
          render={<textarea />}
          rows={3}
          maxLength={1000}
          aria-label="텍스트"
          placeholder="내용 입력 · Enter 줄바꿈"
          defaultValue={n.text}
        />
        <div className="row">
          <label>
            크기{" "}
            <Input
              id="size"
              type="number"
              min="10"
              max="128"
              defaultValue={n.size}
            />
          </label>
          <label>
            <Input type="checkbox" id="bold" defaultChecked={!!n.bold} />
            굵게
          </label>
          <Input
            type="color"
            id="ink"
            aria-label="글자 색"
            defaultValue={n.color || "#34373f"}
          />
          <StudioSelect
            label="글자 정렬"
            container={dialog}
            defaultValue={alignment}
            items={[
              { value: "left", label: "왼쪽" },
              { value: "center", label: "가운데" },
              { value: "right", label: "오른쪽" },
            ]}
            onValueChange={(value) => {
              alignment = value;
              preview();
            }}
          />
        </div>
        <div id="sampleText" />
        <small id="warning" />
      </>,
      "적용",
      () => {
        const v = read(),
          b = box(canvas.getContext("2d"), { ...n, ...v });
        if (!v.text || v.size < 10 || v.size > 128 || b.w > W || b.h > H) {
          $("#warning").textContent =
            "글자 크기(10~128), 줄바꿈과 내용을 확인하세요.";
          return false;
        }
        const { text, ...format } = v;
        style = format;
        change(() => {
          Object.assign(n, v);
          bound(n);
          if (create) doc.notes.push(n);
          sel = { n: doc.notes.indexOf(n) };
          mode = "select";
        });
      },
    );
    function preview() {
      const v = read(),
        p = $("#sampleText");
      p.textContent = v.text || "가나다";
      Object.assign(p.style, {
        color: v.color,
        fontWeight: v.bold ? "700" : "500",
        fontSize: clamp(v.size, 10, 64) + "px",
        textAlign: v.align,
      });
    }
    dialog
      .querySelectorAll("input,textarea")
      .forEach((el) => (el.oninput = preview));
    preview();
    $("textarea").focus();
  }
  $("#title").onclick = () => {
    modal(
      "작업 이름",
      <Input
        type="text"
        defaultValue={doc.name}
        aria-label="작업 이름"
        maxLength={45}
      />,
      "변경",
      () =>
        change(
          () => (doc.name = $("dialog input").value.trim() || "새 도식화"),
        ),
    );
  };

  $("#help").onclick = () =>
    modal(
      "더탐나 도식화 Studio",
      <>
        <p>
          그림 불러오기로 PNG 또는 JPG를 넣고, 그림을 선택해 이동·크기 조절 후
          잠그세요.
        </p>
        <p>
          펜으로 덧그리거나 지우개로 흰색을 칠한 뒤 텍스트를 추가하세요.
          지시선은 표시할 부위에서 글자 쪽으로 끕니다. 글자는 두 번 눌러
          편집하세요.
        </p>
        <p>
          V 선택 · T 텍스트 · A 지시선 · P 펜 · E 지우개 · H 이동 · ⌘/Ctrl D
          복제 · Z 실행 취소 · Shift Z 다시 실행 · S 저장
        </p>
      </>,
      "닫기",
      () => {},
    );
  function pos(e) {
    let r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }
  function hit(p, b, m = 0) {
    return (
      p.x >= b.x - m &&
      p.y >= b.y - m &&
      p.x <= b.x + b.w + m &&
      p.y <= b.y + b.h + m
    );
  }
  function pair() {
    let [a, b] = points.values(),
      r = stage.getBoundingClientRect();
    return {
      d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
      x: (a.clientX + b.clientX) / 2 - r.left - r.width / 2,
      y: (a.clientY + b.clientY) / 2 - r.top - r.height / 2,
    };
  }
  function cancelDrag() {
    if (drag?.prev) doc = drag.prev;
    if (drag?.kind === "shape") sel = null;
    drag = draft = null;
    refresh();
  }
  stage.onpointerdown = (e) => {
    if (actions.contains(e.target) || e.button !== 0) return;
    stage.setPointerCapture(e.pointerId);
    points.set(e.pointerId, e);
    if (points.size >= 2) {
      cancelDrag();
      pinch = { ...pair(), zoom, dx, dy };
      return;
    }
    let p = pos(e),
      n = selected(),
      kind = mode;
    if (mode !== "pan" && !hit(p, { x: 0, y: 0, w: W, h: H })) return;
    if (mode === "select") {
      let near = (x, y) => Math.hypot(x - p.x, y - p.y) * scale < 22;
      if (
        n?.kind &&
        near(n.x, n.y) &&
        Math.hypot(n.x - p.x, n.y - p.y) < Math.hypot(n.u - p.x, n.v - p.y)
      )
        kind = "startPoint";
      else if (n?.kind && near(n.u, n.v)) kind = "endPoint";
      else if (n?.ax != null && near(n.ax, n.ay)) kind = "tip";
      else if (n && !n.locked && !n.text && near(n.x + n.w, n.y + n.h))
        kind = "resize";
      else {
        sel = null;
        for (let i = doc.notes.length - 1; i >= 0; i--)
          if (hit(p, box(canvas.getContext("2d"), doc.notes[i]), 12 / scale)) {
            sel = { n: i };
            break;
          }
        if (!sel)
          for (let i = doc.shapes.length - 1; i >= 0; i--)
            if (shapeHit(p, doc.shapes[i])) {
              sel = { s: i };
              break;
            }
        if (!sel)
          for (let i = doc.layers.length - 1; i >= 0; i--)
            if (
              doc.layers[i] &&
              !doc.layers[i].hidden &&
              hit(p, doc.layers[i])
            ) {
              sel = { l: i };
              break;
            }
        refresh();
        n = selected();
      }
    }
    drag = { p, kind, dx, dy, start: e, n: n && { ...n }, prev: snapshot() };

    if (kind === "shape") {
      const obj = {
        kind: shapeType,
        x: p.x,
        y: p.y,
        u: p.x,
        v: p.y,
        width: lineWidth,
        line: lineColor,
      };
      sel = { s: doc.shapes.push(obj) - 1 };
      drag.n = { ...obj };
    }
    if (kind === "pen" || kind === "erase") {
      let layer = -1;
      doc.layers.forEach((l, i) => {
        if (l && !l.hidden && hit(p, l)) layer = i;
      });
      const l = doc.layers[layer];
      const stroke = {
        layer,
        base: l?.w || 1,
        color: kind === "pen" ? penColor : "#ffffff",
        width: widths[kind],
        points: [],
      };
      doc.strokes.push(stroke);
      drag.stroke = stroke;
      addPoint(drag, p);
      draw();
    }
  };

  function addPoint(d, p) {
    const l = doc.layers[d.stroke.layer];
    d.stroke.points.push([p.x - (l?.x || 0), p.y - (l?.y || 0)]);
  }
  stage.onpointermove = (e) => {
    if (!points.has(e.pointerId)) return;
    points.set(e.pointerId, e);
    if (pinch && points.size >= 2) {
      let q = pair();
      zoom = clamp((pinch.zoom * q.d) / pinch.d, 1, 12);
      dx = q.x + ((pinch.dx - pinch.x) * zoom) / pinch.zoom;
      dy = q.y + ((pinch.dy - pinch.y) * zoom) / pinch.zoom;
      layout();
      return;
    }
    let d = drag;
    if (!d) return;

    if (d.stroke) {
      for (const t of e.getCoalescedEvents?.() || []) addPoint(d, pos(t));
      addPoint(d, pos(e));
      draw();
      return;
    }
    let x = e.clientX - d.start.clientX,
      y = e.clientY - d.start.clientY;
    if (!d.moved && Math.hypot(x, y) < 4) return;
    d.moved = true;
    if (d.kind === "pan") {
      dx = d.dx + x;
      dy = d.dy + y;
      layout();
      return;
    }
    x /= scale;
    y /= scale;
    let n = selected(),
      a = d.n;
    if (d.kind === "arrow") draft = { ...d.p, u: d.p.x + x, v: d.p.y + y };
    if (n?.kind) {
      if (d.kind === "shape" || d.kind === "endPoint")
        setEnd(n, pos(e), e.shiftKey);
      else if (d.kind === "startPoint") {
        n.x = clamp(a.x + x, 0, W);
        n.y = clamp(a.y + y, 0, H);
      } else moveShape(n, a, x, y);
    } else if (n && !n.locked) {
      if (d.kind === "tip") {
        n.ax = clamp(a.ax + x, 0, W);
        n.ay = clamp(a.ay + y, 0, H);
      } else if (d.kind === "resize") {
        resizeLayer(n, a.w + x);
        bound(n);
      } else {
        n.x = a.x + x;
        n.y = a.y + y;
        bound(n);
      }
    }
    draw();
  };
  stage.onpointercancel = (e) => {
    points.delete(e.pointerId);
    pinch = null;
    cancelDrag();
  };
  stage.onpointerup = (e) => {
    if (!points.has(e.pointerId)) return;
    points.delete(e.pointerId);
    pinch = null;
    let d = drag;
    drag = draft = null;
    draw();
    if (!d || d.kind === "pan") return;

    let p = pos(e),
      a = d.p;
    if (d.kind === "shape") {
      const n = selected();
      setEnd(
        n,
        d.moved
          ? p
          : {
              x: a.x + (a.x > W - 180 ? -160 : 160),
              y: a.y + (a.y > H - 160 ? -140 : 140),
            },
        e.shiftKey || !d.moved,
      );
      mode = "select";
      commit(d.prev);
      if (n.kind === "measure") measure(n);
      return;
    }
    if (d.stroke) {
      addPoint(d, p);
      commit(d.prev);
      return;
    }
    if (!d.moved && selected()?.text) {
      const now = performance.now();
      if (
        lastTap?.note === selected() &&
        now - lastTap.time < 430 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 22
      ) {
        lastTap = null;
        edit(selected());
        return;
      }
      lastTap = { time: now, x: e.clientX, y: e.clientY, note: selected() };
    } else lastTap = null;
    if (d.kind === "arrow") {
      if (d.moved)
        edit({ ax: a.x, ay: a.y, x: p.x, y: p.y, text: "", size: 26 }, true);
      else toast("부위에서 여백까지 끌어주세요");
    } else if (d.kind === "text") edit({ ...p, text: "", size: 26 }, true);
    else if (selected() && !selected().locked && d.moved) commit(d.prev);
  };
  stage.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-e.deltaY * 0.002));
  };
  const keydown = (e) => {
    if (
      e.isComposing ||
      drag ||
      e
        .composedPath()[0]
        .closest?.("#actions input, .studio-select, .studio-select-position")
    )
      return;
    if (dialog.open) {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !$("#ok").hidden)
        $("#ok").click();
      return;
    }
    let k = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey) {
      if (k === "d") {
        e.preventDefault();
        duplicate();
        return;
      }
      if (k === "z" || k === "s") {
        e.preventDefault();
        $(k === "s" ? "#save" : e.shiftKey ? "#redo" : "#undo").click();
      }
      return;
    }
    const delta = {
        arrowleft: [-1, 0],
        arrowright: [1, 0],
        arrowdown: [0, 1],
        arrowup: [0, -1],
      }[k],
      n = selected();
    if (delta && n && !n.locked) {
      e.preventDefault();
      const jump = e.shiftKey ? 10 : 1;
      change(() => {
        if (n.kind) return moveShape(n, n, delta[0] * jump, delta[1] * jump);
        n.x += delta[0] * jump;
        n.y += delta[1] * jump;
        bound(n);
      });
      return;
    }
    if (k === "delete" || k === "backspace") remove();
    if (k === "enter" && selected()?.text) edit(selected());
    let m = {
      v: "select",
      escape: "select",
      a: "arrow",
      t: "text",
      h: "pan",
      p: "pen",
      e: "erase",
    }[k];
    if (m) tool(m);
  };

  $("#picture").onclick = () => {
    if (
      (doc.layers.some(Boolean) || doc.strokes.length) &&
      !doc.example &&
      !confirm(
        "현재 그림과 펜·지우개 획을 새 그림으로 교체할까요? 글자와 지시선은 유지합니다.",
      )
    )
      return;
    $("#photo").click();
  };
  async function decode(src) {
    if (!/^data:image\/(png|jpeg);base64,/.test(src)) throw Error();
    if (images.has(src)) return images.get(src);
    const img = new Image();
    img.src = src;
    await img.decode();
    images.set(src, img);
    return img;
  }
  $("#pair").onclick = () => {
    if (
      (doc.layers.some(Boolean) || doc.strokes.length) &&
      !confirm("기존 그림과 펜 획을 앞뒷면 사진으로 교체할까요?")
    )
      return;
    toast("앞면과 뒷면 이미지 두 장을 선택하세요.");
    $("#pairFiles").click();
  };
  async function readLayer(f, i, count) {
    const src = await new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = no;
      r.readAsDataURL(f);
    });
    const img = await decode(src);
    const s = Math.min(1360 / count / img.width, 800 / img.height),
      w = img.width * s,
      h = img.height * s;
    return {
      src,
      w,
      h,
      x: (W / count - w) / 2 + (i * W) / count,
      y: (H - h) / 2,
    };
  }
  $("#pairFiles").onchange = $("#photo").onchange = async (e) => {
    const files = Array.from(e.target.files);
    e.target.value = "";
    if (!files.length) return;
    if (files.length !== (e.target.id === "pairFiles" ? 2 : 1))
      return toast("앞뒷면 이미지 두 장을 선택하세요.");
    const before = revision;
    try {
      const layers = await Promise.all(
        files.map((f, i) => readLayer(f, i, files.length)),
      );
      if (stopped || before !== revision || drag)
        return toast("작업이 변경됐어요. 이미지를 다시 선택하세요.");
      change(() => {
        if (doc.example) {
          doc.notes = [];
          doc.example = false;
        }
        doc.layers = layers;
        doc.strokes = [];
        sel = { l: 0 };
        mode = "select";
      });
      fit();
    } catch {
      toast("PNG 또는 JPG 파일을 확인하세요.");
    }
  };
  $("#layers").onclick = () => {
    tool("select");
    modal(
      "그림 레이어",
      <LayersPanel
        layers={doc.layers}
        change={change}
        select={(index) => {
          dialog.close();
          sel = { l: index };
          refresh();
        }}
      />,
      "닫기",
      () => {},
    );
    $("#cancel").hidden = true;
  };
  async function validate(d) {
    if (
      d.colorway != null &&
      (typeof d.colorway !== "string" || !/^#[a-f0-9]{6}$/i.test(d.colorway))
    )
      throw Error();
    // Preserve the five legacy fields when an older document is saved again.
    if (
      d.order &&
      (!Array.isArray(d.order) ||
        d.order.length !== 5 ||
        d.order.some((t) => typeof t !== "string" || t.length > 120))
    )
      throw Error();
    if (
      ![1, 3].includes(d.version) ||
      typeof d.name !== "string" ||
      !Array.isArray(d.layers) ||
      ![1, 2].includes(d.layers.length) ||
      !Array.isArray(d.notes)
    )
      throw Error();
    for (const l of d.layers)
      if (l) {
        if (
          ![l.x, l.y, l.w, l.h].every(Number.isFinite) ||
          l.w <= 0 ||
          l.h <= 0 ||
          l.text
        )
          throw Error();
        if (l.src) await decode(l.src);
        else if (![0, 1, 2, 3].includes(l.sample)) throw Error();
      }

    if (d.version === 1) {
      d.strokes = [];
      d.version = 3;
      d.example = false;
    }
    d.id = d.id || uid();
    d.shapes = d.shapes || [];
    for (const layer of d.layers)
      if (layer) {
        delete layer.asset;
        delete layer.count;
      }
    if (
      !Array.isArray(d.shapes) ||
      d.shapes.some(
        (n) =>
          !Object.hasOwn(kinds, n.kind) ||
          (n.label != null &&
            (typeof n.label !== "string" || n.label.length > 35)) ||
          ![n.x, n.y, n.u, n.v, n.width].every(Number.isFinite) ||
          !/^#[a-f0-9]{6}$/i.test(n.line),
      )
    )
      throw Error();
    if (!Array.isArray(d.strokes)) throw Error();
    for (const s of d.strokes)
      if (
        !Array.isArray(s.points) ||
        !s.points.length ||
        !s.points.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
        ) ||
        !Number.isFinite(s.base) ||
        s.base <= 0 ||
        !Number.isFinite(s.width) ||
        s.width <= 0 ||
        ![-1, 0, 1].includes(s.layer) ||
        !/^#[a-f0-9]{6}$/i.test(s.color)
      )
        throw Error();
    for (const n of d.notes)
      if (
        ![n.x, n.y, n.size].every(Number.isFinite) ||
        typeof n.text !== "string" ||
        !n.text ||
        n.text.length > 1000 ||
        n.size < 10 ||
        n.size > 128 ||
        (n.ax != null && ![n.ax, n.ay].every(Number.isFinite))
      )
        throw Error();
    return d;
  }
  function download(blob, ext) {
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = doc.name.replace(/[\/\\:*?"<>|]/g, "_") + ext;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  $("#save").onclick = () =>
    download(
      new Blob([JSON.stringify(doc)], { type: "application/json" }),
      ".edit.studio.json",
    );
  $("#export").onclick = () => {
    let format = "PNG";
    modal(
      "완성본 내보내기",
      <>
        <StudioSelect
          label="내보내기 형식"
          container={dialog}
          defaultValue={format}
          items={["PNG", "JPG", "PDF"].map((value) => ({
            value,
            label: value,
          }))}
          onValueChange={(value) => {
            format = value;
          }}
        />
        <label>
          <Input type="checkbox" defaultChecked />
          도형·지시선·텍스트 포함
        </label>
        <p>
          펜과 흰색 가리기는 항상 포함됩니다.
          <br />
          전체 도식 · 3200 × 1920 px
        </p>
      </>,
      "내보내기",
      () => {
        const output = document.createElement("canvas");
        output.width = 3200;
        output.height = 1920;
        paint(output, $('dialog input[type="checkbox"]').checked);
        if (format === "PNG")
          output.toBlob((b) => (b ? download(b, ".png") : toast("출력 실패")));
        else if (format === "JPG")
          output.toBlob(
            (b) => (b ? download(b, ".jpg") : toast("출력 실패")),
            "image/jpeg",
            0.98,
          );
        else download(pdf(output), ".pdf");
      },
    );
  };
  const kinds = {
    one: "단방향 화살표",
    both: "양방향 화살표",
    oval: "원 · 타원",
    rect: "사각형",
    measure: "치수선",
    seam: "봉제선",
    button: "단추",
  };
  let shapeType = "one",
    lineColor = "#ea721b",
    lineWidth = 4;
  $("#shape").onclick = () => {
    const symbols = {
      one: "⟶",
      both: "⟷",
      oval: "◯",
      rect: "□",
      measure: "↔",
      seam: "┄",
      button: "⊗",
    };
    modal(
      "도형 추가",
      <>
        <div id="types">
          {Object.entries(kinds).map(([key, label]) => (
            <Button
              key={key}
              data-kind={key}
              onClick={() => {
                shapeType = key;
                dialog.close();
                tool("shape");
              }}
            >
              {symbols[key]} {label}
            </Button>
          ))}
        </div>
        <p>
          원하는 도형을 선택하고 작업 화면에서 끌어 그리세요. Shift를 누르면
          정원과 정사각형으로 그릴 수 있습니다.
        </p>
      </>,
      "닫기",
      () => {},
    );
    $("#cancel").hidden = true;
  };
  function shapeBounds(n) {
    return {
      x: Math.min(n.x, n.u),
      y: Math.min(n.y, n.v),
      w: Math.abs(n.u - n.x),
      h: Math.abs(n.v - n.y),
    };
  }
  function moveShape(n, a, dx, dy) {
    const r = shapeBounds(a);
    dx = clamp(dx, -r.x, W - r.x - r.w);
    dy = clamp(dy, -r.y, H - r.y - r.h);
    Object.assign(n, { x: a.x + dx, y: a.y + dy, u: a.u + dx, v: a.v + dy });
  }
  function setEnd(n, p, square) {
    let x = clamp(p.x, 0, W),
      y = clamp(p.y, 0, H);
    if (square) {
      const r = Math.min(Math.abs(x - n.x), Math.abs(y - n.y));
      x = n.x + Math.sign(x - n.x) * r;
      y = n.y + Math.sign(y - n.y) * r;
    }
    n.u = x;
    n.v = y;
  }
  function shapeHit(p, n) {
    const m = 10 / scale + n.width / 2;
    if (["rect", "oval", "button"].includes(n.kind))
      return hit(p, shapeBounds(n), m);
    const dx = n.u - n.x,
      dy = n.v - n.y,
      t = clamp(
        ((p.x - n.x) * dx + (p.y - n.y) * dy) / (dx * dx + dy * dy || 1),
        0,
        1,
      );
    return Math.hypot(p.x - n.x - t * dx, p.y - n.y - t * dy) <= m;
  }
  function measure(n) {
    modal(
      "실측 입력",
      <Input
        id="length"
        type="text"
        aria-label="실측"
        maxLength={35}
        placeholder="예) 가슴 52 cm"
      />,
      "적용",
      () =>
        change(() => {
          n.label = $("#length").value.trim();
        }),
    );
    $("#length").value = n.label || "";
    $("#length").focus();
  }
  function renderShape(g, n) {
    const r = shapeBounds(n);
    g.save();
    g.strokeStyle = n.line;
    g.lineWidth = n.width;
    g.beginPath();
    if (n.kind === "seam") {
      g.setLineDash([10, 8]);
      g.moveTo(n.x, n.y);
      g.lineTo(n.u, n.v);
    } else if (n.kind === "button") {
      const cx = r.x + r.w / 2,
        cy = r.y + r.h / 2,
        radius = Math.min(r.w, r.h) / 2;
      g.arc(cx, cy, radius, 0, Math.PI * 2);
      for (const sign of [-1, 1]) {
        g.moveTo(cx + sign * radius * 0.35, cy - radius * 0.35);
        g.lineTo(cx - sign * radius * 0.35, cy + radius * 0.35);
      }
    } else if (n.kind === "oval")
      g.ellipse(
        r.x + r.w / 2,
        r.y + r.h / 2,
        r.w / 2,
        r.h / 2,
        0,
        0,
        2 * Math.PI,
      );
    else if (n.kind === "rect") g.rect(r.x, r.y, r.w, r.h);
    else {
      arrow(g, n.u, n.v, n.x, n.y, n.line, n.width);
      if (["both", "measure"].includes(n.kind))
        arrow(g, n.x, n.y, n.u, n.v, n.line, n.width);
      if (n.kind === "measure" && n.label) {
        g.font = "700 26px Han";
        g.textAlign = "center";
        g.textBaseline = "middle";
        const cx = (n.x + n.u) / 2,
          cy = (n.y + n.v) / 2;
        g.lineWidth = 7;
        g.strokeStyle = "white";
        g.strokeText(n.label, cx, cy);
        g.fillStyle = n.line;
        g.fillText(n.label, cx, cy);
      }
      g.restore();
      return;
    }
    g.stroke();
    g.restore();
  }
  function lineTools(n) {
    const widths = [
      ...new Set([1, 2, 3, 4, 5, 6, 8, 10, 12, 16, n.width || 3.6]),
    ].sort((a, b) => a - b);
    return (
      <React.Fragment key="line">
        <Input
          type="color"
          title="선 색상"
          value={n.line || orange}
          onValueChange={(value) =>
            change(() => {
              lineColor = n.line = value;
            })
          }
        />
        <StudioSelect
          label="선 굵기"
          container={root}
          value={n.width || 3.6}
          items={widths.map((value) => ({ value, label: value + " px" }))}
          onValueChange={(value) =>
            change(() => {
              lineWidth = n.width = value;
            })
          }
        />
      </React.Fragment>
    );
  }

  function saveLocal() {
    dirty = true;
    const seq = ++revision;
    doc.modified = Date.now();
    const data = snapshot();
    $("#saveState").textContent = "저장 중…";
    queue = queue
      .then(async () => {
        if (seq !== revision) return;
        const preview = document.createElement("canvas");
        preview.width = 480;
        preview.height = 288;
        paint(preview);
        const status = await persist(
          data,
          preview.toDataURL("image/jpeg", 0.86),
        );
        if (!stopped && seq === revision) {
          dirty = false;
          $("#saveState").textContent = status;
        }
      })
      .catch((error) => {
        if (stopped) return;
        toast(error.message);
        $("#saveState").textContent = "저장 실패 · JSON으로 백업하세요";
      });
  }
  function warn(e) {
    if (dirty || drag) {
      e.preventDefault();
      e.returnValue = "";
    }
  }
  window.addEventListener("beforeunload", warn, { signal });
  $("#back").onclick = async () => {
    await queue;
    if (
      !dirty ||
      confirm(
        "저장되지 않은 변경 사항을 버리고 나갈까요? 취소하면 파일로 백업할 수 있어요.",
      )
    )
      leave();
  };
  stage.inert = true;
  root
    .querySelectorAll("button:not(#back)")
    .forEach((b) => (b.disabled = true));
  async function start() {
    const data = initial.doc
      ? await validate(structuredClone(initial.doc))
      : sheet(!!initial.example);
    if (stopped) return;
    if (initial.pair) {
      data.layers = [0, 1].map((i) => ({
        sample: initial.tee ? i + 2 : i,
        x: 120 + i * 800,
        y: 90,
        w: 560,
        h: 754,
        locked: true,
      }));
      data.notes = [];
      data.name = initial.tee ? "반팔 티셔츠 앞뒷면" : "후드 가디건 앞뒷면";
      data.example = false;
    }
    doc = data;
    doc.name = doc.name.trim().slice(0, 150) || "새 도식화";
    doc.id = initial.id;
    if (initial.name) doc.name = initial.name;
    if (initial.imported) doc.example = false;
    stage.inert = false;
    root.querySelectorAll("button").forEach((b) => (b.disabled = false));
    window.addEventListener("keydown", keydown, { signal });
    refresh();
    fit();
    if (!initial.doc || initial.imported) saveLocal();
    else $("#saveState").textContent = initial.status;
    await document.fonts.load("500 30px Han").catch(() => {});
    if (!stopped) draw();
  }
  start().catch(() => {
    if (stopped) return;
    $("#saveState").textContent = "열기 실패";
    toast("도식화 파일을 확인해 주세요.");
  });
  return () => {
    stopped = true;
    controller.abort();
    observer.disconnect();
    clearTimeout(timer);
    images.clear();
  };
}

function BrushControls({ pen, initialWidth, color, onWidth, onColor }) {
  const [width, setWidth] = React.useState(initialWidth);
  return (
    <>
      <Input
        type="range"
        min={pen ? 0.5 : 4}
        max={pen ? 10 : 100}
        step={pen ? 0.5 : 2}
        value={width}
        aria-label="굵기"
        onValueChange={(value) => {
          setWidth(+value);
          onWidth(+value);
        }}
      />
      <span>{width} px</span>
      {pen && (
        <Input
          type="color"
          defaultValue={color}
          title="펜 색상"
          onValueChange={onColor}
        />
      )}
    </>
  );
}
