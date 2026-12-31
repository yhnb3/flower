import { Button } from "@base-ui/react/button";
import { Dialog, OverlayContainer } from "../../design-system/controls.jsx";
import Wordmark from "../../design-system/Wordmark.jsx";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, Shirt } from "lucide-react";
import {
  legacyPlannerStorageKey,
  readStoredPlanner,
  writeStoredPlanner,
} from "../../planner-storage.js";
import useThemePreference from "../ThemeMenu/useThemePreference.js";
import FolderTabs from "../FolderTabs/FolderTabs.jsx";
import MemoArea from "../MemoArea/MemoArea.jsx";
import OpenTasksOverview from "../OpenTasksOverview/OpenTasksOverview.jsx";
import SyncStatus from "../SyncStatus/SyncStatus.jsx";
import TaskBoard from "../TaskBoard/TaskBoard.jsx";
import ThemeMenu from "../ThemeMenu/ThemeMenu.jsx";
import WorkspaceSwitch, {
  workspacePaths,
} from "../WorkspaceSwitch/WorkspaceSwitch.jsx";
import "./Planner.css";

const Studio = React.lazy(() => import("../../studio/Studio.jsx"));
const Weekly = React.lazy(() => import("../../weekly/Weekly.jsx"));

function currentWorkspace() {
  if (window.location.pathname === workspacePaths.weekly)
    return { id: "weekly" };
  if (new URLSearchParams(window.location.search).get("view") === "studio") {
    return { id: "studio" };
  }
  return { id: "planner" };
}

const initialFolders = [{ id: "today", label: "오늘" }];

const initialTasks = [];

const initialMemos = [];

export const initialPlannerState = {
  folders: initialFolders,
  activeFolder: initialFolders[0].id,
  tasks: initialTasks,
  memos: initialMemos,
};

export default function Planner({
  initialPlanner,
  storageKey = legacyPlannerStorageKey,
  onPlannerChange,
  syncStatus,
  onRetrySync,
  migrationControl,
  accountControl,
  studioToken,
  weeklySession,
}) {
  const [storedPlanner] = useState(
    () =>
      initialPlanner ?? readStoredPlanner(storageKey) ?? initialPlannerState,
  );
  const [folders, setFolders] = useState(
    () => storedPlanner?.folders ?? initialFolders,
  );
  const [activeFolder, setActiveFolder] = useState(
    () => storedPlanner?.activeFolder ?? initialFolders[0].id,
  );
  const [tasks, setTasks] = useState(
    () => storedPlanner?.tasks ?? initialTasks,
  );
  const [memos, setMemos] = useState(
    () => storedPlanner?.memos ?? initialMemos,
  );
  const [taskDraft, setTaskDraft] = useState("");
  const [memoDraft, setMemoDraft] = useState("");
  const [editingFolder, setEditingFolder] = useState(null);
  const [folderDraft, setFolderDraft] = useState("");
  const [selectFolderDraftOnFocus, setSelectFolderDraftOnFocus] =
    useState(false);
  const [editingMemo, setEditingMemo] = useState(null);
  const [memoEditDraft, setMemoEditDraft] = useState("");
  const [editingTask, setEditingTask] = useState(null);
  const [taskEditDraft, setTaskEditDraft] = useState("");
  const [activeView, setActiveView] = useState("folder");
  const [recentCompletion, setRecentCompletion] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const shell = useRef(null);
  const editorBack = useRef(null);
  const [workspace, setWorkspace] = useState(currentWorkspace);
  const studio = workspace.id === "studio" ? workspace : null;
  const [theme, changeTheme] = useThemePreference();
  const hasMountedRef = useRef(false);

  function navigate(id, options = {}) {
    window.history.pushState(null, "", workspacePaths[id]);
    setWorkspace({ id, ...options });
  }

  useEffect(() => {
    function restoreWorkspace() {
      if (editorBack.current) {
        // Route browser Back through the editor's pending-save check first.
        window.history.pushState(null, "", workspacePaths.studio);
        editorBack.current();
        return;
      }
      setWorkspace(currentWorkspace());
    }
    window.addEventListener("popstate", restoreWorkspace);
    return () => window.removeEventListener("popstate", restoreWorkspace);
  }, []);

  const visibleTasks = tasks.filter((task) => task.folder === activeFolder);
  const visibleMemos = memos.filter((memo) => memo.folder === activeFolder);
  const openTasks = tasks.filter((task) => !task.done);
  const activeMeta = folders.find((folder) => folder.id === activeFolder);

  const dismissOverviewCompletion = useCallback((id) => {
    setRecentCompletion((current) => (current?.id === id ? null : current));
  }, []);

  useEffect(() => {
    const planner = { folders, activeFolder, tasks, memos };
    writeStoredPlanner(storageKey, planner);
    if (hasMountedRef.current) onPlannerChange?.(planner);
    hasMountedRef.current = true;
  }, [activeFolder, folders, memos, onPlannerChange, storageKey, tasks]);

  function addTask(event) {
    event.preventDefault();
    const title = taskDraft.trim();
    if (!title) return;
    setTasks((current) => [
      {
        id: `task-${window.crypto.randomUUID()}`,
        folder: activeFolder,
        title,
        done: false,
      },
      ...current,
    ]);
    setTaskDraft("");
  }

  function toggleTask(id) {
    setTasks((current) =>
      current.map((task) =>
        task.id === id ? { ...task, done: !task.done } : task,
      ),
    );
    if (editingTask === id) cancelTaskEdit();
  }

  function completeTaskFromOverview(id) {
    const task = tasks.find((item) => item.id === id);
    if (!task || task.done) return;

    setTasks((current) =>
      current.map((item) => (item.id === id ? { ...item, done: true } : item)),
    );
    setRecentCompletion({ id: task.id, title: task.title });
    if (editingTask === id) cancelTaskEdit();
  }

  function undoOverviewCompletion(id) {
    setTasks((current) =>
      current.map((task) => (task.id === id ? { ...task, done: false } : task)),
    );
    setRecentCompletion((current) => (current?.id === id ? null : current));
  }

  function removeTask(id) {
    setTasks((current) => current.filter((task) => task.id !== id));
    if (editingTask === id) cancelTaskEdit();
  }

  function startEditingTask(task) {
    if (task.done) return;
    setEditingTask(task.id);
    setTaskEditDraft(task.title);
  }

  function commitTaskEdit() {
    if (editingTask === null) return;
    const title = taskEditDraft.trim();
    if (title) {
      setTasks((current) =>
        current.map((task) =>
          task.id === editingTask ? { ...task, title } : task,
        ),
      );
    }
    setEditingTask(null);
    setTaskEditDraft("");
  }

  function cancelTaskEdit() {
    setEditingTask(null);
    setTaskEditDraft("");
  }

  function addMemo(event) {
    event.preventDefault();
    const content = memoDraft.trim();
    if (!content) return;
    setMemos((current) => [
      {
        id: `memo-${window.crypto.randomUUID()}`,
        folder: activeFolder,
        content,
      },
      ...current,
    ]);
    setMemoDraft("");
  }

  function removeMemo(id) {
    setMemos((current) => current.filter((memo) => memo.id !== id));
    if (editingMemo === id) cancelMemoEdit();
  }

  function startEditingMemo(memo) {
    setEditingMemo(memo.id);
    setMemoEditDraft(memo.content);
  }

  function commitMemoEdit() {
    if (editingMemo === null) return;
    const content = memoEditDraft.trim();
    if (content) {
      setMemos((current) =>
        current.map((memo) =>
          memo.id === editingMemo ? { ...memo, content } : memo,
        ),
      );
    }
    setEditingMemo(null);
    setMemoEditDraft("");
  }

  function cancelMemoEdit() {
    setEditingMemo(null);
    setMemoEditDraft("");
  }

  function addFolder() {
    const id = `folder-${window.crypto.randomUUID()}`;
    const nextFolder = { id, label: "새 폴더" };
    setFolders((current) => [...current, nextFolder]);
    setActiveView("folder");
    setRecentCompletion(null);
    setActiveFolder(id);
    setEditingFolder(id);
    setFolderDraft(nextFolder.label);
    setSelectFolderDraftOnFocus(true);
  }

  function reorderFolders(folderIds) {
    setFolders((current) => {
      if (
        folderIds.length !== current.length ||
        new Set(folderIds).size !== current.length
      ) {
        return current;
      }

      const foldersById = new Map(current.map((folder) => [folder.id, folder]));
      const nextFolders = folderIds.map((folderId) =>
        foldersById.get(folderId),
      );
      if (nextFolders.some((folder) => !folder)) return current;

      return nextFolders;
    });
  }

  function deleteActiveFolder() {
    if (folders.length <= 1) return;
    const currentIndex = folders.findIndex(
      (folder) => folder.id === activeFolder,
    );
    const nextFolders = folders.filter((folder) => folder.id !== activeFolder);
    const nextActiveFolder =
      nextFolders[Math.max(0, Math.min(currentIndex, nextFolders.length - 1))]
        ?.id;

    setFolders(nextFolders);
    setTasks((current) =>
      current.filter((task) => task.folder !== activeFolder),
    );
    setMemos((current) =>
      current.filter((memo) => memo.folder !== activeFolder),
    );
    setActiveFolder(nextActiveFolder);
    if (editingFolder === activeFolder) cancelFolderEdit();
    if (editingMemo !== null) cancelMemoEdit();
    if (editingTask !== null) cancelTaskEdit();
  }

  function startEditingFolder(folder) {
    setEditingFolder(folder.id);
    setFolderDraft(folder.label);
    setSelectFolderDraftOnFocus(false);
  }

  function commitFolderName() {
    if (!editingFolder) return;
    const nextLabel = folderDraft.trim();
    if (nextLabel) {
      setFolders((current) =>
        current.map((folder) =>
          folder.id === editingFolder
            ? { ...folder, label: nextLabel }
            : folder,
        ),
      );
    }
    setEditingFolder(null);
    setFolderDraft("");
    setSelectFolderDraftOnFocus(false);
    window.requestAnimationFrame(() => {
      document
        .querySelector(`[data-folder-id="${editingFolder}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "start" });
    });
  }

  function cancelFolderEdit() {
    setEditingFolder(null);
    setFolderDraft("");
    setSelectFolderDraftOnFocus(false);
  }

  function openOverview() {
    setActiveView("overview");
  }

  function selectFolder(id) {
    setActiveView("folder");
    setRecentCompletion(null);
    setActiveFolder(id);
  }

  if (workspace.id === "weekly") {
    return (
      <React.Suspense fallback={<p role="status">주간 플래너 불러오는 중…</p>}>
        <Weekly
          session={weeklySession}
          accountControl={accountControl}
          theme={theme}
          onThemeChange={changeTheme}
          onNavigate={navigate}
        />
      </React.Suspense>
    );
  }

  return (
    <main
      ref={shell}
      className="app-shell"
      data-styleseed-recipe="calm-consumer"
      data-theme={theme}
    >
      <OverlayContainer value={shell}>
        <section className="workspace" aria-labelledby="page-title">
          <header className="topbar">
            <h1 id="page-title">
              <Wordmark />
            </h1>
            <WorkspaceSwitch active={workspace.id} onNavigate={navigate} />
            <div className="topbar-actions">
              <ThemeMenu activeTheme={theme} onThemeChange={changeTheme} />
              {!studio && (
                <SyncStatus status={syncStatus} onRetry={onRetrySync} />
              )}
              {!studio && migrationControl}
              {accountControl}
            </div>
          </header>

          {studio ? (
            <React.Suspense fallback={<p role="status">작업실 불러오는 중…</p>}>
              <Studio
                scope={storageKey}
                getToken={studioToken}
                folders={folders}
                tasks={tasks}
                folder={activeFolder}
                initial={studio}
                editorBack={editorBack}
                onBack={() => navigate("planner")}
              />
            </React.Suspense>
          ) : (
            <div className="folder-board">
              <FolderTabs
                folders={folders}
                activeFolder={activeFolder}
                isOverviewActive={activeView === "overview"}
                openTaskCount={openTasks.length}
                editingFolder={editingFolder}
                folderDraft={folderDraft}
                selectFolderDraftOnFocus={selectFolderDraftOnFocus}
                onFolderDraftChange={setFolderDraft}
                onOpenOverview={openOverview}
                onSelectFolder={selectFolder}
                onStartEditingFolder={startEditingFolder}
                onCommitFolderName={commitFolderName}
                onCancelFolderEdit={cancelFolderEdit}
                onAddFolder={addFolder}
                onReorderFolders={reorderFolders}
              />

              <div
                className={`folder-sheet ${activeView === "overview" ? "is-overview" : ""}`}
              >
                {activeView === "overview" ? (
                  <OpenTasksOverview
                    folders={folders}
                    tasks={tasks}
                    editingTask={editingTask}
                    editDraft={taskEditDraft}
                    recentCompletion={recentCompletion}
                    onEditDraftChange={setTaskEditDraft}
                    onStartEditing={startEditingTask}
                    onCommitEdit={commitTaskEdit}
                    onCancelEdit={cancelTaskEdit}
                    onComplete={completeTaskFromOverview}
                    onUndoCompletion={undoOverviewCompletion}
                    onDismissCompletion={dismissOverviewCompletion}
                    onRemove={removeTask}
                    onOpenFolder={selectFolder}
                  />
                ) : (
                  <>
                    <MemoArea
                      memos={visibleMemos}
                      draft={memoDraft}
                      onDraftChange={setMemoDraft}
                      onAdd={addMemo}
                      editingMemo={editingMemo}
                      editDraft={memoEditDraft}
                      onEditDraftChange={setMemoEditDraft}
                      onStartEditing={startEditingMemo}
                      onCommitEdit={commitMemoEdit}
                      onCancelEdit={cancelMemoEdit}
                      onRemove={removeMemo}
                    />

                    <TaskBoard
                      onStudio={(task) =>
                        navigate("studio", { linked: true, task: task.id })
                      }
                      tasks={visibleTasks}
                      draft={taskDraft}
                      onDraftChange={setTaskDraft}
                      onAdd={addTask}
                      editingTask={editingTask}
                      editDraft={taskEditDraft}
                      onEditDraftChange={setTaskEditDraft}
                      onStartEditing={startEditingTask}
                      onCommitEdit={commitTaskEdit}
                      onCancelEdit={cancelTaskEdit}
                      onToggle={toggleTask}
                      onRemove={removeTask}
                    />

                    <Dialog
                      open={deleting}
                      onClose={() => setDeleting(false)}
                      title="폴더를 삭제할까요?"
                      className="action-dialog"
                    >
                      <p>
                        <strong>{activeMeta.label}</strong> 폴더의 할 일{" "}
                        {visibleTasks.length}개와 메모 {visibleMemos.length}개가
                        삭제됩니다. 연결된 도식화는 Studio에 남습니다.
                      </p>
                      <div className="dialog-actions">
                        <Button
                          className="ui-button"
                          onClick={() => setDeleting(false)}
                        >
                          취소
                        </Button>
                        <Button
                          className="ui-button"
                          data-tone="danger"
                          onClick={() => {
                            setDeleting(false);
                            deleteActiveFolder();
                          }}
                        >
                          폴더 삭제
                        </Button>
                      </div>
                    </Dialog>
                    <div className="folder-bottom-actions">
                      <Button
                        type="button"
                        className="studio-link"
                        onClick={() => navigate("studio", { linked: true })}
                      >
                        <Shirt size={17} aria-hidden="true" />
                        폴더 도식화
                      </Button>
                      <Button
                        className="folder-delete-button"
                        type="button"
                        onClick={() => setDeleting(true)}
                        disabled={folders.length <= 1}
                        aria-label={`${activeMeta.label} 폴더 삭제`}
                      >
                        <Trash2 aria-hidden="true" size={18} />
                        삭제
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </OverlayContainer>
    </main>
  );
}
