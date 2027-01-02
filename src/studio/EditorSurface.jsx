import React from "react";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import {
  ArrowLeft,
  Columns2,
  Pencil,
  Undo2,
  Redo2,
  Save,
  Upload,
  ImagePlus,
  ZoomIn,
  ZoomOut,
  Maximize,
  Layers,
  CircleHelp,
  MousePointer2,
  Type,
  MoveUpRight,
  Shapes,
  PenLine,
  Eraser,
  Hand,
} from "lucide-react";
import css from "./editor.css?raw";
import selectCss from "./select.css?raw";
import buttonCss from "./buttons.css?raw";

const modes = [
  ["select", "선택", MousePointer2],
  ["text", "텍스트", Type],
  ["arrow", "지시선", MoveUpRight],
  ["shape", "도형", Shapes],
  ["pen", "펜", PenLine],
  ["erase", "지우개", Eraser],
  ["pan", "이동", Hand],
];

// The canvas engine owns zoom, selection and history state on these stable nodes.
export default React.memo(function EditorSurface() {
  return (
    <>
      <style>{css + selectCss + buttonCss}</style>
      <header>
        <Button id="back" title="작업실로 돌아가기">
          <ArrowLeft aria-hidden="true" /> 작업실
        </Button>
        <Button id="title" aria-label="작업 이름 변경">
          <span />
          <Pencil />
        </Button>
        <div className="group push">
          <Button id="undo" title="실행 취소">
            <Undo2 />
          </Button>
          <Button id="redo" title="다시 실행">
            <Redo2 />
          </Button>
        </div>
        <Button id="save" aria-label="저장" title="저장">
          <Save />
          <span>저장</span>
        </Button>
        <Button
          id="export"
          className="dark"
          aria-label="내보내기"
          title="내보내기"
        >
          <Upload />
          <span>내보내기</span>
        </Button>
      </header>
      <nav>
        <div className="group">
          <Button id="picture">
            <ImagePlus />
            그림 불러오기
          </Button>
          <Button id="pair" title="앞뒷면 함께 불러오기">
            <Columns2 aria-hidden="true" /> 앞뒷면
          </Button>
        </div>
        <div className="group" id="zoom">
          <Button id="minus" title="축소">
            <ZoomOut />
          </Button>
          <Button id="percent" title="전체 보기" />
          <Button id="plus" title="확대">
            <ZoomIn />
          </Button>
          <Button id="fit" title="전체 보기">
            <Maximize />
          </Button>
        </div>
        <Button id="layers" title="그림 레이어">
          <Layers />
        </Button>
        <Button id="help" title="도움말">
          <CircleHelp />
        </Button>
      </nav>
      <main>
        <aside aria-label="편집 도구">
          {modes.map(([mode, label, Icon]) => (
            <Button
              key={mode}
              id={mode === "shape" ? mode : undefined}
              data-mode={mode}
            >
              <Icon />
              {label}
            </Button>
          ))}
        </aside>
        <div id="stage">
          <canvas aria-label="도식화 캔버스" />
        </div>
        <div
          id="resize-panel"
          tabIndex={0}
          role="separator"
          aria-controls="actions"
          aria-label="도구 옵션 너비"
          aria-orientation="vertical"
          aria-valuemin="180"
          aria-valuemax="360"
          aria-valuenow="220"
        />
        <div id="actions" />
      </main>
      <footer>
        <span id="hint" />
        <span className="push" id="saveState" role="status" />
      </footer>
      <dialog>
        <h2 />
        <div id="dialog-body" style={{ display: "contents" }} />
        <div className="row">
          <Button className="push" id="cancel">
            취소
          </Button>
          <Button className="dark" id="ok" />
        </div>
      </dialog>
      <Input
        hidden
        type="file"
        id="pairFiles"
        multiple
        accept="image/png,image/jpeg"
      />
      <Input hidden type="file" id="photo" accept="image/png,image/jpeg" />
      <div hidden id="toast" role="alert" />
    </>
  );
});
