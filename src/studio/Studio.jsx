import StudioSelect from "./StudioSelect.jsx";
import StudioTrash from "./StudioTrash.jsx";
import { Menu } from "@base-ui/react/menu";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import { Dialog } from "../design-system/controls.jsx";
import { knit } from "./templates.js";
import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Ellipsis,
  Shirt,
  FileUp,
  PenTool,
  Search,
  Link2,
  Pencil,
  Copy,
  Trash2,
  RefreshCw,
} from "lucide-react";
import "./studio.css";
import "./buttons.css";
import { createWorkspace } from "./workspace.js";
import { uid } from "./storage.js";
const projectKey = (x) => x.source + ":" + x.id;
const Editor = React.lazy(() => import("./Editor.jsx"));

function TemplatePreview() {
  const ref = React.useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    ctx.clearRect(0, 0, 520, 310);
    ctx.drawImage(knit(false, "#fcfcfc", false), 25, 5, 220, 296);
    ctx.drawImage(knit(true, "#fcfcfc", false), 275, 5, 220, 296);
  }, []);
  return (
    <canvas
      ref={ref}
      width={520}
      height={310}
      aria-hidden="true"
      className="template-preview"
    />
  );
}
export default function Studio({ scope, getToken, tasks, taskId, editorBack }) {
  const [items, setItems] = useState([]);
  const home = React.useRef(null);
  // Shared by documents opened in this Studio session only.
  const clipboard = React.useRef(null);
  const [renaming, setRenaming] = useState(null);
  const [project, setProject] = useState(null);
  const [error, setError] = useState("");
  const [deletion, setDeletion] = useState(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState(taskId == null ? "all" : "task");
  const trash = view === "trash";
  const taskTitles = useMemo(
    () => new Map(tasks.map((task) => [task.id, task.title])),
    [tasks],
  );
  const taskView = view === "task" && taskTitles.has(taskId);
  const [sort, setSort] = useState("recent");
  const [loading, setLoading] = useState(true);
  const tokenRef = React.useRef(getToken);
  tokenRef.current = getToken;
  const signedIn = !!getToken;
  const workspace = useMemo(
    () => createWorkspace(scope, signedIn ? () => tokenRef.current() : null),
    [scope, signedIn],
  );
  const [linking, setLinking] = useState(null);
  const association = React.useRef(null);
  const file = React.useRef();
  const [creating, setCreating] = useState(false);
  const pending = React.useRef(Promise.resolve());
  const load = () => {
    pending.current = refresh();
    return pending.current;
  };
  async function refresh() {
    setLoading(true);
    setError("");
    setDeletion(null);
    try {
      const result = await workspace.refresh();
      setError(result.error);
      setItems(result.items);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    return () => {
      pending.current.finally(() => workspace.close());
    };
  }, [workspace]);
  async function open(x) {
    setError("");
    if (x.id && x.source === "r2") {
      setLoading(true);
      try {
        setProject(await workspace.open(x));
      } catch {
        setError("원본을 열 수 없어요. 연결을 확인하고 다시 동기화해 주세요.");
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!x.id) {
      if (trash) setView("all");
      setQuery("");
    }
    setCreating(false);
    setProject(
      x.id
        ? x
        : {
            ...x,
            source: workspace.forNew,
            id: uid(),
            version: 0,
            folder: null,
            task: taskView ? taskId : null,
          },
    );
  }
  async function save(x) {
    const {
      id,
      doc,
      name,
      preview,
      modified,
      deleted,
      folder,
      task,
      version,
      remote,
    } = x;
    return workspace.save(
      x.source,
      {
        id,
        doc,
        name,
        preview,
        modified,
        deleted,
        folder,
        task,
        remote: remote ?? 0,
        pending: !!getToken,
        status: getToken ? "기기에 저장됨 · 동기화 대기" : "이 기기에 저장됨",
      },
      version,
    );
  }
  async function update(x, patch, duplicate = false) {
    try {
      const data = { ...x, ...patch, modified: Date.now() };
      if (duplicate)
        Object.assign(data, { id: uid(), version: 0, remote: 0, folder: null });
      data.doc = {
        ...x.doc,
        id: data.id,
        name: data.name,
        modified: data.modified,
      };
      await save(data);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }
  async function recover(x) {
    try {
      setLoading(true);
      const id = uid(),
        name = x.name.slice(0, 60) + " (기기 복사본)";
      await save({
        ...x,
        deleted: false,
        id,
        name,
        doc: { ...x.doc, id, name },
        version: 0,
        remote: 0,
      });
      await workspace.pull(x);
      await load();
    } catch {
      setError("서버본을 받지 못했어요. 기기 원본은 유지됩니다.");
      setLoading(false);
    }
  }
  function recovery(x) {
    return getToken && x.pending && (x.remote > 0 || x.conflict) ? (
      <Button onClick={() => recover(x)}>
        {x.purgedRemotely ? "기기 복사본 보관" : "복제 후 서버본 받기"}
      </Button>
    ) : null;
  }
  function purge(rows) {
    pending.current = (async () => {
      const failed = [];
      // Restrict the operation to the exact versions in the confirmation.
      // Bound concurrent requests when emptying a large bin.
      for (let i = 0; i < rows.length; i += 4) {
        const batch = rows.slice(i, i + 4);
        const results = await Promise.allSettled(batch.map(workspace.purge));
        results.forEach((result, index) => {
          if (result.status === "rejected") failed.push(batch[index].name);
        });
      }
      await refresh();
      setDeletion({ count: rows.length - failed.length, failed });
    })();
    return pending.current;
  }
  async function importFile(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const doc = JSON.parse(await f.text());
      if (!doc?.version) throw Error();
      open({ doc, imported: true });
    } catch {
      setCreating(false);
      setError("Studio JSON 파일을 확인해 주세요.");
    }
  }
  if (project)
    return (
      <Editor
        project={project}
        clipboard={clipboard}
        editorBack={editorBack}
        save={save}
        workspace={workspace}
        leave={(inFlight) => {
          setProject(null);
          setLoading(true);
          pending.current = Promise.resolve(inFlight).then(refresh);
        }}
      />
    );
  const visible = items.filter(
    (x) =>
      !!x.deleted === trash &&
      (!taskView || x.task === taskId) &&
      x.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (sort === "name")
    visible.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return (
    <section ref={home} className="studio-home" aria-labelledby="studio-title">
      <Input
        hidden
        ref={file}
        type="file"
        accept=".json"
        onChange={importFile}
      />
      <Dialog
        open={creating}
        container={home}
        onClose={() => setCreating(false)}
        className="studio-templates"
        title="새 도식화"
      >
        <Button data-tone="primary" onClick={() => open({ blank: true })}>
          <PenTool /> 빈 도식화
        </Button>
        <Button onClick={() => open({ pair: true })}>
          <Shirt /> 후드 가디건 앞뒷면
        </Button>
        <Button onClick={() => open({ pair: true, tee: true })}>
          <Shirt /> 반팔 티셔츠 앞뒷면
        </Button>
        <Button onClick={() => file.current.click()}>
          <FileUp /> 편집 파일 열기 (JSON)
        </Button>
        <Button onClick={() => setCreating(false)}>취소</Button>
      </Dialog>
      <Dialog
        open={!!linking}
        container={home}
        title="할 일 연결"
        className="action-dialog"
        onClose={() => setLinking(null)}
      >
        {linking && (
          <>
            <div className="studio-association" ref={association}>
              <StudioSelect
                container={association}
                label="연결할 할 일"
                value={linking.task ?? ""}
                onValueChange={(task) =>
                  setLinking({ ...linking, task: task === "" ? null : task })
                }
                items={[
                  { value: "", label: "연결 해제" },
                  ...tasks.map((task) => ({
                    value: task.id,
                    label: task.title,
                  })),
                ]}
              />
            </div>
            <div className="dialog-actions">
              <Button onClick={() => setLinking(null)}>취소</Button>
              <Button
                data-tone="primary"
                onClick={() => {
                  const { project, task } = linking;
                  setLinking(null);
                  if (task !== (project.task ?? null))
                    update(project, { folder: null, task });
                }}
              >
                적용
              </Button>
            </div>
          </>
        )}
      </Dialog>
      <Dialog
        open={!!renaming}
        container={home}
        title="작업 이름 변경"
        className="action-dialog"
        onClose={() => setRenaming(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = e.currentTarget.elements
              .namedItem("projectName")
              .value.trim();
            if (!renaming || !name) return;
            setRenaming(null);
            if (name !== renaming.name) update(renaming, { name });
          }}
        >
          <Input
            className="ui-field"
            name="projectName"
            defaultValue={renaming?.name}
            aria-label="작업 이름"
            required
            pattern=".*\S.*"
            maxLength={60}
            autoComplete="off"
            onFocus={(e) => e.target.select()}
          />
          <div className="dialog-actions">
            <Button className="ui-button" onClick={() => setRenaming(null)}>
              취소
            </Button>
            <Button className="ui-button" type="submit" data-tone="primary">
              변경
            </Button>
          </div>
        </form>
      </Dialog>
      <div className="studio-heading">
        <h2 id="studio-title">도식화 작업실</h2>
        <div className="studio-tools">
          {getToken && (
            <Button
              className="studio-icon"
              aria-label="동기화"
              title="동기화"
              disabled={loading}
              onClick={load}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          )}
          <Button
            data-tone="primary"
            className="ui-button primary"
            onClick={() => setCreating(true)}
          >
            <Plus />새 도식화
          </Button>
        </div>
      </div>
      <div className="studio-filters">
        <div className="studio-views">
          <Button
            aria-pressed={!trash && !taskView}
            onClick={() => setView("all")}
          >
            내 작업
          </Button>
          {taskTitles.has(taskId) && (
            <Button aria-pressed={taskView} onClick={() => setView("task")}>
              연결된 할 일
            </Button>
          )}
          <Button
            aria-pressed={trash}
            onClick={() => {
              if (!trash) {
                setQuery("");
                setDeletion(null);
                setView("trash");
              }
            }}
          >
            휴지통
          </Button>
        </div>
        <label>
          <Search />
          <Input
            className="ui-field"
            type="search"
            aria-label="도식화 검색"
            placeholder="작업 이름 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <StudioSelect
          label="정렬"
          value={sort}
          onValueChange={setSort}
          items={[
            { value: "recent", label: "최근 수정순" },
            { value: "name", label: "이름순" },
          ]}
        />
      </div>
      {taskView && (
        <p className="studio-context">
          <Link2 aria-hidden="true" size={16} /> {taskTitles.get(taskId)} · 새
          작업은 이 할 일에 연결됩니다.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {trash &&
        deletion &&
        (deletion.failed.length ? (
          <p role="alert">
            {deletion.count > 0 &&
              `도식화 ${deletion.count}개를 삭제했습니다. `}
            {deletion.failed.length}개의 삭제를 확인하지 못했습니다. 목록을 다시
            확인해 주세요. ({deletion.failed.join(", ")})
          </p>
        ) : (
          <p role="status">도식화 {deletion.count}개를 영구 삭제했습니다.</p>
        ))}
      {loading ? (
        <p role="status">작업 목록을 불러오고 있어요.</p>
      ) : visible.length === 0 ? (
        <div className="studio-empty">
          {!trash && !query ? <TemplatePreview /> : <PenTool size={36} />}
          <h3>
            {query.trim()
              ? "검색 결과가 없어요"
              : trash
                ? "휴지통이 비어 있어요"
                : taskView
                  ? "이 할 일에 연결된 도식화가 없어요"
                  : "첫 도식화를 만들어 보세요"}
          </h3>
        </div>
      ) : trash ? (
        <StudioTrash
          key={query}
          items={visible}
          filtering={!!query.trim()}
          container={home}
          purge={purge}
          restore={(item) => update(item, { deleted: false })}
          recovery={recovery}
        />
      ) : (
        <div className="studio-grid">
          {visible.map((x) => (
            <article key={projectKey(x)}>
              <Button className="studio-preview" onClick={() => open(x)}>
                {x.preview ? <img alt="" src={x.preview} /> : <Shirt />}
                <strong>{x.name}</strong>
              </Button>
              <div className="studio-card-info">
                <small>
                  {new Date(x.modified).toLocaleString("ko-KR")} · {x.status}
                </small>
                <Menu.Root>
                  <Menu.Trigger
                    className="studio-icon"
                    aria-label={x.name + " 더보기"}
                    title="더보기"
                  >
                    <Ellipsis aria-hidden="true" />
                  </Menu.Trigger>
                  <Menu.Portal container={home}>
                    <Menu.Positioner
                      className="studio-more"
                      align="end"
                      sideOffset={5}
                    >
                      <Menu.Popup>
                        <Menu.Item onClick={() => setRenaming(x)}>
                          <Pencil /> 이름 변경
                        </Menu.Item>
                        <Menu.Item
                          onClick={() =>
                            update(
                              x,
                              { name: x.name.slice(0, 60) + " 복사본" },
                              true,
                            )
                          }
                        >
                          <Copy /> 복제
                        </Menu.Item>
                        {(tasks.length > 0 || x.task != null) && (
                          <Menu.Item
                            onClick={() =>
                              setLinking({
                                project: x,
                                task: taskTitles.has(x.task) ? x.task : null,
                              })
                            }
                          >
                            <Link2 /> 할 일 연결
                          </Menu.Item>
                        )}
                        <Menu.Item
                          className="danger"
                          onClick={() => update(x, { deleted: true })}
                        >
                          <Trash2 /> 휴지통으로
                        </Menu.Item>
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.Root>
              </div>
              {taskTitles.has(x.task) && (
                <small className="studio-link-label">
                  <Link2 aria-hidden="true" size={15} />
                  {taskTitles.get(x.task)}
                </small>
              )}
              {recovery(x)}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
