import { Progress } from "@base-ui/react/progress";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import React from "react";
import { Check, Clock3, Plus } from "lucide-react";
import EmptyState from "../EmptyState/EmptyState.jsx";
import TaskItem from "../TaskItem/TaskItem.jsx";
import "./TaskBoard.css";

export default function TaskBoard({
  tasks,
  onStudio,
  draft,
  onDraftChange,
  onAdd,
  editingTask,
  editDraft,
  onEditDraftChange,
  onStartEditing,
  onCommitEdit,
  onCancelEdit,
  onToggle,
  onRemove,
}) {
  const openTasks = tasks.filter((task) => !task.done);
  const doneTasks = tasks.filter((task) => task.done);
  const columns = [
    {
      id: "open",
      title: "체크리스트",
      tasks: openTasks,
      icon: <Clock3 aria-hidden="true" size={18} />,
      emptyTitle: "남은 할 일이 없어요",
      emptyBody: "위에서 할 일을 추가해 보세요.",
    },
    {
      id: "done",
      title: "완료",
      tasks: doneTasks,
      icon: <Check aria-hidden="true" size={18} />,
      emptyTitle: "완료한 일이 없어요",
      emptyBody: "할 일을 체크하면 여기로 이동해요.",
    },
  ];

  return (
    <>
      <form className="add-row" onSubmit={onAdd}>
        <Input
          className="ui-field"
          id="task-input"
          aria-label="새 할 일"
          autoComplete="off"
          maxLength={500}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          placeholder="할 일 추가"
        />
        <Button className="ui-button" type="submit" data-tone="primary">
          <Plus aria-hidden="true" size={18} />
          추가
        </Button>
      </form>

      {tasks.length > 0 && (
        <div className="task-progress">
          <span>
            {tasks.length}개 중 {doneTasks.length}개 완료
          </span>
          <Progress.Root
            className="task-meter"
            aria-label="폴더 진행률"
            value={doneTasks.length}
            max={tasks.length}
          >
            <Progress.Track className="task-meter-track">
              <Progress.Indicator className="task-meter-fill" />
            </Progress.Track>
          </Progress.Root>
          <strong>
            {Math.round((doneTasks.length / tasks.length) * 100)}%
          </strong>
        </div>
      )}

      <div className="task-board" aria-label="할 일 보드">
        {columns.map((column) => (
          <section
            className="task-column"
            aria-labelledby={`${column.id}-tasks`}
            key={column.id}
          >
            <div className="task-column-header">
              <h2 id={`${column.id}-tasks`}>
                {column.icon}
                {column.title}
              </h2>
              <span>{column.tasks.length}개</span>
            </div>

            {column.tasks.length === 0 ? (
              <EmptyState
                title={column.emptyTitle}
                description={column.emptyBody}
                variant="compact"
              />
            ) : (
              <ul className="task-stack" aria-label={column.title}>
                {column.tasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    onStudio={onStudio}
                    isEditing={!task.done && editingTask === task.id}
                    editDraft={editDraft}
                    onEditDraftChange={onEditDraftChange}
                    onStartEditing={onStartEditing}
                    onCommitEdit={onCommitEdit}
                    onCancelEdit={onCancelEdit}
                    onToggle={onToggle}
                    onRemove={onRemove}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
