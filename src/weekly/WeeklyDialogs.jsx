import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, History, X } from "lucide-react";
import { fieldsOf } from "./merge.js";
import { shift, weekdays } from "./week.js";

export function downloadWeekly(data, name = "weekly-backup") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.download = name + ".json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function Modal({ title, close, children }) {
  const dialog = useRef(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="weekly-modal"
      aria-labelledby="weekly-dialog-title"
      onCancel={close}
    >
      <header>
        <h2 id="weekly-dialog-title">{title}</h2>
        <button onClick={close} aria-label="닫기">
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function location(at) {
  if (at === "reminders") return "잊지 말 것";
  const [date, day] = at.split("/");
  if (!day) return date + " 주간";
  const target = shift(new Date(date + "T12:00:00"), weekdays.indexOf(day));
  return (
    target.getFullYear() +
    "년 " +
    (target.getMonth() + 1) +
    "월 " +
    target.getDate() +
    "일 " +
    day +
    "요일"
  );
}

function Review({ item, current, session, close, next, pager }) {
  // A draft in the review dialog must survive paging, dismissal and reload.
  const draftKey = "hwa-weekly-review:" + session.author + ":" + item.id;
  const [draft] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey);
    } catch {
      return null;
    }
  });
  const [choice, choose] = useState(draft !== null ? "custom" : "");
  const [draftError, setDraftError] = useState(false);
  const [stale, setStale] = useState(false);
  const task = item.key.startsWith("task:");
  const memo = item.key.startsWith("memo:");
  const category = item.key.startsWith("draftCategory:");
  const categories = session.getSnapshot().data.categories ?? [];
  function categoryName(id) {
    return categories.find((entry) => entry.id === id)?.name ?? "카테고리 없음";
  }
  function describe(value) {
    if (category) return categoryName(value);
    if (!task) return value || "비어 있음";
    if (!value) return "삭제됨";
    const description = [
      value.done ? "완료" : "미완료",
      value.title || "제목 없음",
    ];
    if ([item.base, item.alternative, current].some((task) => task?.categoryId))
      description.push(categoryName(value.categoryId));
    return description.join(" · ");
  }
  const mine = item.author === session.author;
  const waiting = !session.archived(item);
  const at = task
    ? (current ?? item.alternative ?? item.base)?.at
    : item.key.slice(item.key.indexOf(":") + 1);
  const [text, setText] = useState(() =>
    task || category
      ? ""
      : (draft ??
        [current, item.alternative].filter(Boolean).join(memo ? "\n" : " ")),
  );
  function changeDraft(value) {
    setText(value);
    try {
      sessionStorage.setItem(draftKey, value);
      setDraftError(false);
    } catch {
      setDraftError(true);
    }
  }
  const choices = [
    ["alternative", mine ? "현재 기기" : "다른 기기의 변경", item.alternative],
    ["current", mine ? "다른 기기" : "기존 저장 내용", current],
  ];
  if (!mine) choices.reverse();
  const caption = at ? location(at) : "주간 플래너";
  return (
    <>
      <div className="review-heading">
        <strong>
          {caption} ·{" "}
          {task
            ? "할 일"
            : memo
              ? "메모"
              : category
                ? "새 할 일 카테고리"
                : "입력 중인 내용"}
        </strong>
        {pager}
      </div>
      <div className="review-base">
        <strong>수정 전</strong>
        <p>{item.base === null ? "내용 없음" : describe(item.base)}</p>
      </div>
      {choices.map(([name, label, value]) => (
        <label key={name} className="review-choice">
          <input
            type="radio"
            name="version"
            checked={choice === name}
            onChange={() => choose(name)}
          />
          <span>
            <strong>{label}</strong>
            <p>
              {task && value && value.at !== at
                ? location(value.at) + " · "
                : ""}
              {describe(value)}
            </p>
          </span>
        </label>
      ))}
      {category ? null : task ? (
        current &&
        item.alternative && (
          <label className="review-choice">
            <input
              type="radio"
              name="version"
              checked={choice === "both"}
              onChange={() => choose("both")}
            />
            <strong>두 항목 모두 유지</strong>
          </label>
        )
      ) : (
        <>
          <label className="review-choice">
            <input
              type="radio"
              name="version"
              checked={choice === "custom"}
              onChange={() => choose("custom")}
            />
            <strong>직접 합치기</strong>
          </label>
          {choice === "custom" && (
            <textarea
              aria-label={memo ? "최종 메모" : "최종 내용"}
              rows={5}
              value={text}
              onChange={(e) => changeDraft(e.target.value)}
            />
          )}
        </>
      )}
      {stale && (
        <p role="alert">
          확인하는 동안 다른 기기에서 변경했어요. 입력한 내용을 복사한 뒤 다시
          열어 주세요.
        </p>
      )}
      {draftError && (
        <p role="alert">
          합치는 중인 글을 임시 저장하지 못했어요. 닫기 전에 복사해 주세요.
        </p>
      )}
      {waiting && (
        <p role="status">
          {session.getSnapshot().data.conflicts?.some((c) => c.id === item.id)
            ? "양쪽 기록을 서버에 저장한 뒤 선택을 적용할 수 있어요."
            : "다른 기기에서 이미 처리했어요. 변경사항을 다시 확인해 주세요."}
        </p>
      )}
      <footer>
        <button onClick={close}>나중에 확인</button>
        <button
          className="apply"
          disabled={!choice || stale || waiting}
          onClick={() => {
            if (session.resolve(item, current, choice, text)) {
              if (session.getSnapshot().cached) {
                try {
                  sessionStorage.removeItem(draftKey);
                } catch {}
              }
              next();
            } else setStale(true);
          }}
        >
          선택 적용
        </button>
      </footer>
    </>
  );
}

export function ConflictDialog({ session, initial, close }) {
  // Keep both values stable while reviewing. resolve checks them again.
  const [queue, setQueue] = useState(() => {
    const data = session.getSnapshot().data;
    const fields = fieldsOf(data);
    return data.conflicts.map((item) => ({
      item,
      current: fields.get(item.key) ?? null,
    }));
  });
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      queue.findIndex((c) => c.item.id === initial),
    ),
  );
  const selected = queue[index];
  function next() {
    if (queue.length === 1) return close();
    const updated = fieldsOf(session.getSnapshot().data);
    setQueue(
      queue
        .filter((c) => c !== selected)
        .map((c) =>
          c.item.key === selected.item.key
            ? { ...c, current: updated.get(c.item.key) ?? null }
            : c,
        ),
    );
    setIndex(Math.min(index, queue.length - 2));
  }
  const pager = queue.length > 1 && (
    <span className="review-pager">
      <button
        disabled={!index}
        aria-label="이전 변경"
        onClick={() => setIndex(index - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      {index + 1}/{queue.length}
      <button
        disabled={index === queue.length - 1}
        aria-label="다음 변경"
        onClick={() => setIndex(index + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </span>
  );
  return (
    <Modal title="변경사항 확인" close={close}>
      <Review
        key={selected.item.id}
        {...selected}
        {...{ session, close, next, pager }}
      />
    </Modal>
  );
}

function Backups({ session, close }) {
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    session.history().then(setVersions, () => setError(true));
  }, [session]);
  async function download(revision) {
    try {
      const data = revision
        ? await session.history(revision)
        : session.getSnapshot().data;
      downloadWeekly(data, revision ? "weekly-v" + revision : "weekly-backup");
    } catch {
      setError(true);
    }
  }
  return (
    <Modal title="기록 백업" close={close}>
      <p>
        현재 기록과 최근 저장 전 버전 30개를 JSON 파일로 받을 수 있어요.
        다운로드해도 현재 기록은 바뀌지 않아요.
      </p>
      <button className="apply" onClick={() => download()}>
        <Download size={16} /> 현재 기록 다운로드
      </button>
      {error ? (
        <p role="alert">
          저장 기록을 가져오지 못했어요. 연결 상태를 확인해 주세요.
        </p>
      ) : !versions ? (
        <p role="status">불러오는 중</p>
      ) : !versions.length ? (
        <p>이전 버전이 없습니다.</p>
      ) : null}
      {versions?.map((v) => (
        <button
          className="history-entry"
          key={v.revision}
          onClick={() => download(v.revision)}
        >
          {new Date(v.updatedAt).toLocaleString("ko-KR")} · v{v.revision}
          <Download size={16} />
        </button>
      ))}
    </Modal>
  );
}

export function HistoryControl({ session }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="weekly-history"
        title="기록 백업"
        aria-label="기록 백업"
        onClick={() => setOpen(true)}
      >
        <History size={17} />
      </button>
      {open && <Backups session={session} close={() => setOpen(false)} />}
    </>
  );
}
