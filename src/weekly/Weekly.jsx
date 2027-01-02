import React, { useEffect, useRef, useState } from "react";
import SyncStatus from "../components/SyncStatus/SyncStatus.jsx";
import WorkspaceSwitch from "../components/WorkspaceSwitch/WorkspaceSwitch.jsx";
import ThemeMenu from "../components/ThemeMenu/ThemeMenu.jsx";
import {
  ChevronLeft,
  ChevronRight,
  HardDrive,
  Pin,
  Plus,
  X,
} from "lucide-react";
import {
  weekdays,
  workdays,
  workdayOnOrAfter,
  pad,
  dayOf,
  keyOf,
  shift,
  monday,
} from "./week.js";
import {
  useCategories,
  useReminders,
  useWeekData,
  useWeeklySync,
} from "./useWeeklyData.js";
import { CategoryButton, CategoryContext, TaskRows } from "./Categories.jsx";
import {
  ConflictDialog,
  HistoryControl,
  downloadWeekly,
} from "./WeeklyDialogs.jsx";
import { draftCategoryKey, draftKey, memoKey, taskKey } from "./merge.js";
import "../styles.css";
import "./weekly.css";
import "./categories.css";

const colors = ["#ffc2cc", "#ffdacc", "#ffe7c2", "#fcf0ae", "#dbedc7"];
const display = (date) => date.getMonth() + 1 + "월 " + date.getDate() + "일";
const calendarDays = [weekdays.at(-1), ...weekdays.slice(0, -1)];
const sunday = (date) => shift(date, -date.getDay());

function Calendar({ start, go, today }) {
  const month = shift(start, 3);
  const firstInMonth = sunday(
    new Date(month.getFullYear(), month.getMonth(), 1),
  );
  const currentWeek = sunday(today);
  // Keep the real weekend visible if the upcoming workweek starts a new month.
  const first =
    currentWeek < firstInMonth && +start === +monday(workdayOnOrAfter(today))
      ? currentWeek
      : firstInMonth;
  return (
    <section className="calendar">
      <h3>
        {month.getFullYear()}년 {month.getMonth() + 1}월
      </h3>
      <div>
        {calendarDays.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      {Array.from({ length: 6 }, (_, i) => {
        const week = shift(first, i * 7);
        if (week > firstInMonth && week.getMonth() !== month.getMonth())
          return null;
        // Each Sunday–Saturday row opens the Monday in that row.
        const plannerStart = shift(week, 1);
        const thisWeek = +week === +currentWeek;
        return (
          <button
            key={i}
            aria-label={
              display(week) +
              " 주로 이동" +
              (thisWeek ? ", 오늘 " + display(today) : "")
            }
            aria-pressed={+plannerStart === +start}
            onClick={() => go(plannerStart)}
          >
            {calendarDays.map((day, j) => {
              const date = shift(week, j);
              return (
                <span
                  key={day}
                  aria-current={
                    thisWeek && j === today.getDay() ? "date" : undefined
                  }
                  className={
                    date.getMonth() !== month.getMonth() ? "outside" : ""
                  }
                >
                  {date.getDate()}
                </span>
              );
            })}
          </button>
        );
      })}
    </section>
  );
}

const ReviewContext = React.createContext(null);

function ChangeMark({ field }) {
  const review = React.useContext(ReviewContext);
  const conflict = review?.byKey.get(field);
  if (!conflict) return null;
  return (
    <button
      type="button"
      className="change-mark"
      aria-label="이 항목 변경사항 확인"
      title="변경사항 확인"
      onClick={() => review.open(conflict.id)}
    >
      <span />
    </button>
  );
}

function TaskList({
  label,
  list,
  onChange,
  itemName = "할 일",
  at,
  date,
  today,
}) {
  const conflicts = React.useContext(ReviewContext)?.byKey;
  const draftField = draftKey(at);
  const categoryField = draftCategoryKey(at);
  const locked = conflicts?.has(draftField) || conflicts?.has(categoryField);
  const composer = useRef(null);
  const { items, draft, draftCategoryId } = list;
  const prefix = label + " " + itemName;
  const isPast = (now) => date && keyOf(date) < keyOf(now);
  const past = isPast(today);
  function add(event) {
    event.preventDefault();
    // A suspended tab may submit before its midnight timer runs.
    if (past || isPast(new Date())) return;
    const title = draft.trim();
    if (title && !locked) {
      const task = { id: crypto.randomUUID(), title, done: false };
      if (draftCategoryId) task.categoryId = draftCategoryId;
      onChange({ items: [...items, task], draft: "" });
    }
    composer.current.focus();
  }
  function update(task, patch) {
    const updated = { ...task, ...patch };
    if (!updated.categoryId) delete updated.categoryId;
    onChange({
      ...list,
      items: items.map((item) => (item === task ? updated : item)),
    });
  }
  return (
    <div className="checklist">
      <ul aria-label={prefix + " 목록"}>
        <TaskRows items={items}>
          {(task, index) => {
            const name = prefix + " " + (index + 1);
            const field = taskKey(task.id);
            const review = conflicts?.has(field);
            return (
              <li key={field} className="line">
                <input
                  type="checkbox"
                  aria-label={name + " 완료"}
                  disabled={review}
                  checked={task.done}
                  onChange={(e) => update(task, { done: e.target.checked })}
                />
                <div className="task-body">
                  <div className="task-text" data-text={task.title}>
                    <textarea
                      rows={1}
                      aria-label={name}
                      data-field={field}
                      readOnly={review}
                      value={task.title}
                      onChange={(e) => update(task, { title: e.target.value })}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          composer.current?.focus();
                        }
                      }}
                    />
                  </div>
                  {date && (
                    <CategoryButton
                      compact
                      label={name + " 카테고리"}
                      field={field}
                      value={task.categoryId}
                      disabled={review}
                      onChange={(categoryId) => update(task, { categoryId })}
                    />
                  )}
                </div>
                <ChangeMark field={field} />
                <button
                  type="button"
                  disabled={review}
                  aria-label={name + " 삭제"}
                  onClick={() => {
                    onChange({
                      ...list,
                      items: items.filter((item) => item !== task),
                    });
                    composer.current?.focus();
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            );
          }}
        </TaskRows>
      </ul>
      {(!past || draft || draftCategoryId || locked) && (
        <form className="line" onSubmit={add}>
          <div className="task-body">
            <input
              ref={composer}
              data-field={draftField}
              readOnly={past || locked}
              aria-label={past ? prefix + " 초안" : label + " 새 " + itemName}
              placeholder={past ? undefined : itemName + " 추가"}
              autoComplete="off"
              value={draft}
              onChange={(e) => onChange({ ...list, draft: e.target.value })}
            />
            {date && (!past || draftCategoryId) && (
              <CategoryButton
                label={label + " 입력 중 카테고리"}
                field={categoryField}
                value={draftCategoryId}
                disabled={past || locked}
                onChange={(id) => {
                  const next = { ...list };
                  if (id) next.draftCategoryId = id;
                  else delete next.draftCategoryId;
                  onChange(next);
                }}
              />
            )}
          </div>
          <ChangeMark field={draftField} />
          <ChangeMark field={categoryField} />
          {!past && (
            <button
              type="submit"
              disabled={locked}
              aria-label={prefix + " 추가"}
            >
              <Plus size={17} aria-hidden="true" />
            </button>
          )}
        </form>
      )}
    </div>
  );
}

function Notes({ dateKey, day = "", data, change }) {
  const key = day + "memo";
  const field = memoKey(dateKey, day);
  const conflicts = React.useContext(ReviewContext)?.byKey;
  const Container = day ? "div" : "section";
  return (
    <Container className="notes">
      <h3>
        {day ? "메모" : "주간 메모"}
        <ChangeMark field={field} />
      </h3>
      <textarea
        aria-label={day ? day + "요일 메모" : "주간 메모"}
        data-field={field}
        readOnly={conflicts?.has(field)}
        value={data[key] ?? ""}
        onChange={(e) => change(key, e.target.value)}
      />
    </Container>
  );
}

function WeekendRecords({ data }) {
  const days = weekdays.slice(workdays.length).filter((day) => {
    const { items, draft } = data.lists[day];
    return items.length || draft || data[day + "memo"];
  });
  if (!days.length) return null;
  return (
    <details className="weekend-records">
      <summary>주말 기록</summary>
      {days.map((day) => (
        <div key={day}>
          <strong>{day}요일</strong>
          {data.lists[day].items.map((item) => (
            <p key={item.id}>
              {item.done ? "완료" : "미완료"} · {item.title}
            </p>
          ))}
          {data.lists[day].draft && <p>초안 · {data.lists[day].draft}</p>}
          {data[day + "memo"] && <p>메모 · {data[day + "memo"]}</p>}
        </div>
      ))}
    </details>
  );
}

function Sheet({ start, go, selected, today, reminders, session }) {
  const dateKey = keyOf(start);
  const { data, save, error, carryError } = useWeekData(
    session,
    dateKey,
    today,
  );
  function change(key, value) {
    const next = { ...data, [key]: value };
    if (!value) delete next[key];
    save(next);
  }
  if (data === null)
    return (
      <p role="alert">
        이 주의 기록을 불러오지 못했어요. 브라우저 저장 권한을 확인하고
        새로고침해 주세요.
      </p>
    );
  return (
    <>
      {carryError && (
        <p role="alert">
          일부 할 일을 이월하지 못했어요. 브라우저 저장 공간을 확인하고
          새로고침해 주세요.
        </p>
      )}
      {error && (
        <p role="alert">
          저장할 수 없어요. 이동하기 전에 입력한 내용을 복사해 주세요.
        </p>
      )}
      <div className="sheet">
        <aside data-selected={selected === -1}>
          <Calendar start={start} go={go} today={today} />
          <section className="reminders" aria-labelledby="reminders-title">
            <h3 id="reminders-title">
              <Pin size={14} aria-hidden="true" />
              잊지 말 것
            </h3>
            {reminders.data ? (
              <TaskList
                label="잊지 말 것"
                at="reminders"
                itemName="항목"
                list={reminders.data}
                onChange={reminders.save}
              />
            ) : (
              <p role="alert">체크리스트를 불러오지 못했어요.</p>
            )}
            {reminders.error && (
              <p role="alert">
                저장하지 못했어요. 창을 닫기 전에 내용을 복사해 주세요.
              </p>
            )}
          </section>
          <WeekendRecords data={data} />
          <Notes dateKey={dateKey} data={data} change={change} />
        </aside>
        {workdays.map((day, i) => {
          const date = shift(start, i);
          const label = day + "요일";
          return (
            <section
              key={day}
              className="day"
              data-selected={selected === i}
              style={{ "--tint": colors[i] }}
            >
              <header>
                <h3>
                  <span>{day}</span> {pad(date.getDate())}
                </h3>
              </header>
              <TaskList
                label={label}
                date={date}
                today={today}
                at={dateKey + "/" + day}
                list={data.lists[day]}
                onChange={(list) =>
                  change("lists", { ...data.lists, [day]: list })
                }
              />
              <Notes dateKey={dateKey} day={day} data={data} change={change} />
            </section>
          );
        })}
      </div>
    </>
  );
}

function WeeklyStatus({ session, sync }) {
  if (sync?.phase === "conflict") return null;
  if (!session)
    return (
      <span>
        <HardDrive size={15} aria-hidden="true" />이 브라우저에만 저장
      </span>
    );
  const messages = {
    loading: "불러오는 중",
    saving: "저장 중",
    saved: "동기화됨",
    denied: "로그인 및 접근 권한 확인 필요",
    large: "주간 데이터 용량 초과",
    waiting: "입력 후 새 변경 반영",
    error: sync.data && sync.cached ? "기기에만 저장됨" : "서버 연결 실패",
  };
  const type = ["denied", "large"].includes(sync.phase) ? "error" : sync.phase;
  const retry = ["error", "denied"].includes(sync.phase);
  return (
    <SyncStatus
      status={{ type, message: messages[sync.phase] }}
      onRetry={retry ? () => session.open() : undefined}
    />
  );
}

function useWeekNavigation() {
  const [today, setToday] = useState(() => new Date());
  const workday = workdayOnOrAfter(today);
  const [start, go] = useState(() => monday(workday));
  const [selected, select] = useState(() => dayOf(workday));
  const todayIndex = +start === +monday(today) ? dayOf(today) : -1;
  const workdayIndex = +start === +monday(workday) ? dayOf(workday) : -1;
  function showCurrent() {
    go(monday(workday));
    select(dayOf(workday));
  }
  useEffect(() => {
    function refreshDate() {
      const now = new Date();
      if (keyOf(now) === keyOf(today)) return;
      if (workdayIndex !== -1) {
        const next = workdayOnOrAfter(now);
        go(monday(next));
        if (selected === workdayIndex) select(dayOf(next));
      }
      setToday(now);
    }
    const midnight = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
    );
    const timer = window.setTimeout(
      refreshDate,
      midnight.getTime() - Date.now(),
    );
    document.addEventListener("visibilitychange", refreshDate);
    window.addEventListener("pageshow", refreshDate);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshDate);
      window.removeEventListener("pageshow", refreshDate);
    };
  }, [today, workdayIndex, selected]);
  return { today, start, go, selected, select, todayIndex, showCurrent };
}

export default function Weekly({
  onNavigate,
  theme,
  onThemeChange,
  session,
  accountControl,
}) {
  const sync = useWeeklySync(session);
  const reminders = useReminders(session);
  const categories = useCategories(session);
  const [reviewId, review] = useState(null);
  const conflicts = sync?.data?.conflicts ?? [];
  const { today, start, go, selected, select, todayIndex, showCurrent } =
    useWeekNavigation();
  const end = shift(start, workdays.length - 1);
  return (
    <main className="app-shell weekly" data-theme={theme}>
      <CategoryContext.Provider value={categories}>
        <div className="weekly-toolbar">
          <WorkspaceSwitch active="weekly" onNavigate={onNavigate} />
          <div className="weekly-actions">
            {conflicts.length > 0 && (
              <button
                type="button"
                className="review-open"
                onClick={() => review(conflicts[0].id)}
              >
                변경사항 확인 {conflicts.length}건
              </button>
            )}
            <WeeklyStatus session={session} sync={sync} />
            {(!session || sync.data) && <CategoryButton label="카테고리" />}
            {sync?.data && <HistoryControl session={session} />}
            <ThemeMenu activeTheme={theme} onThemeChange={onThemeChange} />
            {accountControl}
          </div>
        </div>
        {(!categories.entries || categories.error) && (
          <p role="alert">
            카테고리 저장소를 확인할 수 없어요. 브라우저 저장 공간과 권한을
            확인해 주세요.
          </p>
        )}
        {reviewId && sync?.data && (
          <ConflictDialog
            session={session}
            initial={reviewId}
            close={() => review(null)}
          />
        )}
        {sync?.damaged && (
          <p role="alert">
            기기에 저장된 기록 일부를 읽지 못했어요. 브라우저 데이터를 지우지
            마세요.
          </p>
        )}
        {sync?.pending && (!sync.cached || sync.phase === "large") && (
          <div className="weekly-warning" role="alert">
            {!sync.cached
              ? "기기에 저장할 공간이 없어요. 창을 닫기 전에 백업해 주세요."
              : "서버 용량을 초과해 기기에만 저장됐어요. 먼저 기록을 백업해 주세요."}
            <button
              className="ui-button"
              onClick={() => downloadWeekly(sync.data)}
            >
              현재 기록 다운로드
            </button>
          </div>
        )}
        {(!session || sync.data) && (
          <ReviewContext.Provider
            value={{
              byKey: new Map(conflicts.map((c) => [c.key, c])),
              open: review,
            }}
          >
            <article
              onFocusCapture={(e) =>
                session?.protect(
                  e.target.closest("[data-field]")?.dataset.field ?? null,
                )
              }
              onBlurCapture={() => session?.protect(null)}
              onCompositionStartCapture={() => session?.composition(true)}
              onCompositionEndCapture={() => session?.composition(false)}
            >
              <header className="heading">
                <h1>WEEKLY PLANNER</h1>
                <h2 aria-live="polite">
                  {start.getFullYear()}년 {display(start)} – {display(end)}
                </h2>
                <div>
                  <button
                    aria-label="이전 주"
                    onClick={() => go(shift(start, -7))}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button onClick={showCurrent}>이번 주</button>
                  <button
                    aria-label="다음 주"
                    onClick={() => go(shift(start, 7))}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </header>
              <div className="picker">
                {["주간", ...workdays].map((day, i) => (
                  <button
                    key={day}
                    style={{ "--tint": colors[i - 1] ?? "#eee9ef" }}
                    aria-pressed={selected === i - 1}
                    onClick={() => select(i - 1)}
                  >
                    {day}
                    {i > 0 && (
                      <strong
                        aria-current={i - 1 === todayIndex ? "date" : undefined}
                      >
                        {shift(start, i - 1).getDate()}
                      </strong>
                    )}
                  </button>
                ))}
              </div>
              <Sheet
                key={keyOf(start)}
                reminders={reminders}
                session={session}
                start={start}
                go={go}
                selected={selected}
                today={today}
              />
            </article>
          </ReviewContext.Provider>
        )}
      </CategoryContext.Provider>
    </main>
  );
}
