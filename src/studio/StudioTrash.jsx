import React, { useRef, useState } from "react";
import { Button } from "@base-ui/react/button";
import { RotateCcw, Trash2 } from "lucide-react";
import { Dialog } from "../design-system/controls.jsx";

export default function StudioTrash({
  items,
  filtering,
  container,
  restore,
  purge,
  recovery,
}) {
  const [selected, setSelected] = useState(new Set());
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const available = items.filter((item) => !item.pending);
  const chosen = available.filter((item) => selected.has(item));
  const all = available.length > 0 && chosen.length === available.length;
  const pending = available.length !== items.length;

  function toggle(item) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(item)) next.delete(item);
      else next.add(item);
      return next;
    });
  }
  async function confirm() {
    if (running.current || !confirmation) return;
    running.current = true;
    setBusy(true);
    try {
      await purge(confirmation.rows);
    } finally {
      setBusy(false);
      setConfirmation(null);
      setSelected(new Set());
      running.current = false;
    }
  }

  return (
    <>
      <div className="trash-actions">
        <label>
          <input
            type="checkbox"
            checked={all}
            ref={(node) => {
              if (node) node.indeterminate = chosen.length > 0 && !all;
            }}
            disabled={!available.length}
            onChange={() => setSelected(new Set(all ? [] : available))}
          />
          {filtering ? "검색 결과 선택" : "전체 선택"}
        </label>
        <small role="status">
          {chosen.length} / {items.length}개 선택
        </small>
        <div>
          <Button
            disabled={!chosen.length}
            onClick={() => setConfirmation({ rows: chosen, all: false })}
          >
            선택 삭제
          </Button>
          {!filtering && (
            <Button
              className="danger"
              disabled={pending}
              onClick={() => setConfirmation({ rows: items, all: true })}
            >
              <Trash2 aria-hidden="true" />
              전체 삭제
            </Button>
          )}
        </div>
      </div>
      {pending && (
        <p className="trash-pending">
          동기화 대기 중인 작업은 동기화하거나 기기 복사본을 보관한 뒤 삭제할 수
          있어요.
        </p>
      )}
      <div className="studio-grid">
        {items.map((item) => (
          <article
            key={item.source + ":" + item.id}
            className="trash-item"
            data-selected={selected.has(item)}
          >
            <label className="studio-preview">
              <input
                type="checkbox"
                aria-label={item.name + " 선택"}
                checked={selected.has(item)}
                disabled={item.pending}
                onChange={() => toggle(item)}
              />
              <img src={item.preview} alt="" />
              <strong>{item.name}</strong>
            </label>
            <div className="studio-card-info">
              <small>
                {new Date(item.modified).toLocaleString("ko-KR")} ·{" "}
                {item.status}
              </small>
              <Button onClick={() => restore(item)}>
                <RotateCcw aria-hidden="true" />
                복원
              </Button>
            </div>
            {recovery(item)}
          </article>
        ))}
      </div>
      <Dialog
        open={!!confirmation}
        onClose={() => {
          if (!running.current) setConfirmation(null);
        }}
        container={container}
        className="action-dialog trash-confirm"
        title={
          confirmation?.all
            ? "휴지통을 비울까요?"
            : "선택한 도식화를 삭제할까요?"
        }
        aria-describedby="trash-warning"
      >
        {confirmation && (
          <>
            <p id="trash-warning">
              {confirmation.all ? "휴지통에 있는 도식화 전체" : "선택한 도식화"}{" "}
              <strong>{confirmation.rows.length}개</strong>를 영구 삭제합니다.
              삭제하면 복원할 수 없습니다.
            </p>
            <ul>
              {confirmation.rows.map((item) => (
                <li key={item.source + ":" + item.id}>{item.name}</li>
              ))}
            </ul>
            <div className="dialog-actions">
              <Button disabled={busy} onClick={() => setConfirmation(null)}>
                취소
              </Button>
              <Button className="danger" disabled={busy} onClick={confirm}>
                {busy ? "삭제 중…" : "영구 삭제"}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
