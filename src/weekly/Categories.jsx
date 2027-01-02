import React, { useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Tag } from "lucide-react";
import {
  categoryColors,
  MAX_CATEGORY_NAME,
} from "../../shared/weekly-contract.js";
import { Modal } from "./WeeklyDialogs.jsx";

export const CategoryContext = React.createContext(null);

const colorNames = {
  blue: "파랑",
  green: "초록",
  orange: "주황",
  rose: "분홍",
  violet: "보라",
  teal: "청록",
};

export function TaskRows({ items, children }) {
  const { entries } = useContext(CategoryContext);
  if (!items.some((task) => task.categoryId) || !entries?.length)
    return items.map(children);

  // Build the display order without reordering the list saved on each device.
  const groups = new Map(
    entries.map((category) => [category.id, { category, tasks: [] }]),
  );
  const unassigned = { tasks: [] };
  for (const task of items) {
    const group = groups.get(task.categoryId) ?? unassigned;
    group.tasks.push(task);
  }

  // Keep task rows in one keyed list so regrouping doesn't remount the editor.
  const rows = [];
  let index = 0;
  for (const { category, tasks } of [...groups.values(), unassigned]) {
    if (!tasks.length) continue;
    const done = tasks.filter((task) => task.done).length;
    rows.push(
      <li
        key={category ? "group:" + category.id : "unassigned"}
        role="presentation"
      >
        <h4 className="category-heading" data-category={category?.color}>
          <span>{category?.name ?? "미분류"}</span>
          <small aria-label={`${tasks.length}개 중 ${done}개 완료`}>
            {done}/{tasks.length}
          </small>
        </h4>
      </li>,
    );
    for (const task of tasks) rows.push(children(task, index++));
  }
  return rows;
}

function CategoryDialog({ field, value, onChange, close, disabled }) {
  const { entries, add } = useContext(CategoryContext);
  const [name, setName] = useState("");
  const [color, setColor] = useState(
    categoryColors[entries.length % categoryColors.length],
  );
  const [initial] = useState(value);
  const [failed, setFailed] = useState(false);
  const stale = disabled || initial !== value;
  const clean = name.trim().normalize("NFC");
  const duplicate = entries.some(
    (entry) => entry.name.toLowerCase() === clean.toLowerCase(),
  );

  function choose(id) {
    if (stale) return;
    onChange?.(id);
    close();
  }
  function create(event) {
    event.preventDefault();
    // The draft picker is opened from the task composer.
    event.stopPropagation();
    if (stale || !clean || duplicate) return;
    const entry = { id: crypto.randomUUID(), name: clean, color };
    if (!add(entry)) {
      setFailed(true);
      return;
    }
    choose(entry.id);
  }

  return (
    <Modal title={onChange ? "카테고리 선택" : "카테고리"} close={close}>
      <div className="category-panel" data-field={field}>
        {(entries.length > 0 || value) && (
          <div className="category-list">
            {onChange && (
              <button
                type="button"
                aria-pressed={!value}
                disabled={stale}
                onClick={() => choose(null)}
              >
                카테고리 없음
              </button>
            )}
            {entries.map((entry) =>
              onChange ? (
                <button
                  type="button"
                  key={entry.id}
                  data-category={entry.color}
                  aria-pressed={value === entry.id}
                  disabled={stale}
                  onClick={() => choose(entry.id)}
                >
                  {entry.name}
                  {value === entry.id && <Check size={14} aria-hidden="true" />}
                </button>
              ) : (
                <span key={entry.id} data-category={entry.color}>
                  {entry.name}
                </span>
              ),
            )}
          </div>
        )}
        <form onSubmit={create}>
          <label>
            새 카테고리 이름
            <input
              type="text"
              placeholder="예) 샘플, 발주, 배송"
              value={name}
              maxLength={MAX_CATEGORY_NAME}
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <fieldset>
            <legend>색상</legend>
            {categoryColors.map((key) => (
              <label key={key} data-category={key}>
                <input
                  type="radio"
                  aria-label={colorNames[key]}
                  name="category-color"
                  checked={color === key}
                  onChange={() => setColor(key)}
                />
                <Check size={16} aria-hidden="true" />
              </label>
            ))}
          </fieldset>
          {stale && (
            <p role="alert">
              다른 기기에서 변경했어요. 닫고 다시 선택해 주세요.
            </p>
          )}
          {duplicate && <p role="alert">이미 사용 중인 이름이에요.</p>}
          {failed && (
            <p role="alert">
              카테고리를 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.
            </p>
          )}
          <button className="apply" disabled={!clean || duplicate || stale}>
            {onChange ? "추가하고 적용" : "카테고리 추가"}
          </button>
        </form>
      </div>
    </Modal>
  );
}

export function CategoryButton({
  label,
  field,
  value,
  onChange,
  disabled,
  compact,
}) {
  const { entries } = useContext(CategoryContext);
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const selected = value && entries?.find((entry) => entry.id === value);
  const title = onChange ? (selected?.name ?? "카테고리 선택") : "카테고리";
  return (
    <>
      <button
        type="button"
        ref={trigger}
        data-field={field}
        className={onChange ? "task-category" : "weekly-categories"}
        data-category={selected?.color}
        title={compact && selected ? title + " · 카테고리 변경" : title}
        aria-label={label}
        aria-description={selected?.name}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled || !entries}
        onClick={() => setOpen(true)}
      >
        {(!selected || compact) && (
          <Tag size={onChange ? 14 : 16} aria-hidden="true" />
        )}
        {(!onChange || (selected && !compact)) && <span>{title}</span>}
      </button>
      {open &&
        entries &&
        createPortal(
          <CategoryDialog
            field={field}
            value={value}
            onChange={onChange}
            disabled={disabled}
            close={() => setOpen(false)}
          />,
          trigger.current.closest(".weekly"),
        )}
    </>
  );
}
