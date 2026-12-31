import { Toggle } from "@base-ui/react/toggle";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import React, { useEffect, useRef } from "react";
import { Check, Trash2, Shirt } from "lucide-react";
import "./TaskItem.css";

export default function TaskItem({
  task,
  onStudio,
  isEditing,
  editDraft,
  onEditDraftChange,
  onStartEditing,
  onCommitEdit,
  onCancelEdit,
  onToggle,
  onRemove,
}) {
  const editInputRef = useRef(null);

  useEffect(() => {
    if (isEditing) editInputRef.current?.focus();
  }, [isEditing]);

  return (
    <li
      className={`task-note ${task.done ? "is-done" : ""}`}
      data-task-id={task.id}
    >
      <Toggle
        className="check-button"
        type="button"
        pressed={task.done}
        aria-label={`${task.title} ${task.done ? "미완료로 바꾸기" : "완료하기"}`}
        onPressedChange={() => onToggle(task.id)}
      >
        {task.done ? <Check aria-hidden="true" size={18} /> : null}
      </Toggle>
      {!task.done && isEditing ? (
        <Input
          ref={editInputRef}
          className="task-edit-input"
          aria-label="할 일 수정"
          autoComplete="off"
          maxLength={500}
          value={editDraft}
          onChange={(event) => onEditDraftChange(event.target.value)}
          onBlur={onCommitEdit}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancelEdit();
            }
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onCommitEdit();
            }
          }}
        />
      ) : task.done ? (
        <div className="task-copy">
          <span>{task.title}</span>
        </div>
      ) : (
        <Button
          className="task-copy"
          type="button"
          onClick={() => onStartEditing(task)}
          aria-label={`${task.title} 할 일 수정`}
          title="클릭해서 할 일 수정"
        >
          <span>{task.title}</span>
        </Button>
      )}
      {onStudio && (
        <Button
          className="studio-task"
          type="button"
          onClick={() => onStudio(task)}
          aria-label={task.title + " 도식화"}
          title="연결된 도식화"
        >
          <Shirt size={18} />
        </Button>
      )}
      <Button
        className="delete-button"
        type="button"
        aria-label={`${task.title} 삭제`}
        onClick={() => onRemove(task.id)}
      >
        <Trash2 aria-hidden="true" size={18} />
      </Button>
    </li>
  );
}
