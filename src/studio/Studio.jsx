import StudioSelect from "./StudioSelect.jsx";
import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import { Dialog } from "../design-system/controls.jsx";
import { knit } from "./templates.js";
import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Shirt,
  FileUp,
  ArrowLeft,
  PenTool,
  Search,
  Link2,
  Pencil,
  Copy,
  Trash2,
  RotateCcw,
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
export default function Studio({
  scope,
  getToken,
  folders,
  tasks,
  folder,
  initial,
  editorBack,
  onBack,
}) {
  const [items, setItems] = useState([]);
  const home = React.useRef(null);
  const [renaming, setRenaming] = useState(null);
  const [project, setProject] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [trash, setTrash] = useState(false);
  const [sort, setSort] = useState("recent");
  const [linked, setLinked] = useState(!!initial.linked);
  const [loading, setLoading] = useState(true);
  const tokenRef = React.useRef(getToken);
  tokenRef.current = getToken;
  const signedIn = !!getToken;
  const workspace = useMemo(
    () => createWorkspace(scope, signedIn ? () => tokenRef.current() : null),
    [scope, signedIn],
  );
  const target = initial.task ?? null;
  const [linking, setLinking] = useState(null);
  const file = React.useRef();
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const pending = React.useRef(Promise.resolve());
  const load = () => {
    pending.current = refresh();
    return pending.current;
  };
  async function refresh() {
    setLoading(true);
    setError("");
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
    if (x.importFile) return file.current.click();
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
      setTrash(false);
      setQuery("");
    }
    setTemplatesOpen(false);
    setProject(
      x.id
        ? x
        : {
            ...x,
            source: workspace.forNew,
            id: uid(),
            version: 0,
            folder: linked ? folder : null,
            task: linked ? target : null,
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
        status: getToken
          ? "기기에 저장됨 · 작업실 복귀 시 동기화"
          : "이 기기에 저장됨",
      },
      version,
    );
  }
  async function update(x, patch, duplicate = false) {
    try {
      const data = { ...x, ...patch, modified: Date.now() };
      if (duplicate) Object.assign(data, { id: uid(), version: 0, remote: 0 });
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
  async function importFile(e) {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const doc = JSON.parse(await f.text());
      if (!doc?.version) throw Error();
      open({ doc, imported: true });
    } catch {
      setError("Studio JSON 파일을 확인해 주세요.");
    }
  }
  if (project)
    return (
      <Editor
        project={project}
        editorBack={editorBack}
        save={save}
        leave={() => {
          setProject(null);
          load();
        }}
      />
    );
  const visible = items.filter(
    (x) =>
      !!x.deleted === trash &&
      (!linked ||
        (x.folder === folder && (target == null || x.task === target))) &&
      x.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (sort === "name")
    visible.sort((a, b) => a.name.localeCompare(b.name, "ko"));
  return (
    <section ref={home} className="studio-home" aria-label="TheTamna Studio">
      <Input
        hidden
        ref={file}
        type="file"
        accept=".json"
        onChange={importFile}
      />
      <Dialog
        open={templatesOpen}
        container={home}
        onClose={() => setTemplatesOpen(false)}
        className="studio-templates"
        title="의류 템플릿"
      >
        <Button onClick={() => open({ pair: true })}>후드 가디건 앞뒷면</Button>
        <Button onClick={() => open({ pair: true, tee: true })}>
          반팔 티셔츠 앞뒷면
        </Button>
        <Button onClick={() => open({ example: true })}>
          지시선이 있는 후드 가디건
        </Button>
        <Button onClick={() => setTemplatesOpen(false)}>취소</Button>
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
        <div>
          <small>TheTamna Studio</small>
          <h2>도식화 작업실</h2>
        </div>
        <div className="studio-tools">
          {getToken && (
            <Button disabled={loading} onClick={load}>
              <RefreshCw aria-hidden="true" />
              동기화
            </Button>
          )}
          <Button onClick={() => open({ importFile: true })}>
            <FileUp />
            파일 열기
          </Button>
          <Button onClick={() => setTemplatesOpen(true)}>
            <Shirt />
            앞뒷면 템플릿
          </Button>
          <Button
            data-tone="primary"
            className="ui-button primary"
            onClick={() => open({ blank: true })}
          >
            <Plus />새 도식화
          </Button>
        </div>
      </div>
      {initial.linked && (
        <Button className="return-folder" onClick={onBack}>
          <ArrowLeft />
          {folders.find((f) => f.id === folder)?.label} 폴더로 돌아가기
        </Button>
      )}
      <div className="studio-filters">
        <Button
          aria-pressed={!trash && !linked}
          onClick={() => {
            setTrash(false);
            setLinked(false);
          }}
        >
          내 작업
        </Button>
        <Button
          aria-pressed={linked && !trash}
          onClick={() => {
            setTrash(false);
            setLinked(true);
          }}
        >
          {target == null ? "현재 폴더" : "연결된 할 일"}
        </Button>
        <Button
          aria-pressed={trash}
          onClick={() => {
            setTrash(true);
            setLinked(false);
          }}
        >
          휴지통
        </Button>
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
      {linked && (
        <p className="studio-context">
          <Link2 aria-hidden="true" size={16} />{" "}
          {target == null
            ? folders.find((f) => f.id === folder)?.label
            : tasks.find((t) => t.id === target)?.title}{" "}
          · 새 작업은 여기에 연결됩니다.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p role="status">작업 목록을 불러오고 있어요.</p>
      ) : visible.length === 0 ? (
        <div className="studio-empty">
          {!trash && !query ? <TemplatePreview /> : <PenTool size={36} />}
          <h3>
            {trash
              ? "휴지통이 비어 있어요"
              : query
                ? "검색 결과가 없어요"
                : linked
                  ? target == null
                    ? "이 폴더에 연결된 도식화가 없어요"
                    : "이 할 일에 연결된 도식화가 없어요"
                  : "첫 도식화를 만들어 보세요"}
          </h3>
          {!trash && !query && (
            <Button onClick={() => open({ example: true })}>
              <Shirt />
              후드 가디건 예시로 시작
            </Button>
          )}
        </div>
      ) : (
        <div className="studio-grid">
          {visible.map((x) => (
            <article key={projectKey(x)}>
              <Button
                className="studio-preview"
                disabled={trash}
                onClick={() => open(x)}
              >
                {x.preview ? <img alt="" src={x.preview} /> : <Shirt />}
                <strong>{x.name}</strong>
              </Button>
              <small>
                {new Date(x.modified).toLocaleString("ko-KR")} · {x.status}
              </small>
              {getToken && x.pending && x.remote > 0 && (
                <Button onClick={() => recover(x)}>복제 후 서버본 받기</Button>
              )}
              {!trash && (
                <div className="studio-association">
                  <Button
                    aria-expanded={linking === projectKey(x)}
                    onClick={() =>
                      setLinking(
                        linking === projectKey(x) ? null : projectKey(x),
                      )
                    }
                  >
                    <Link2 aria-hidden="true" />
                    {tasks.find((t) => t.id === x.task && t.folder === x.folder)
                      ?.title ??
                      folders.find((f) => f.id === x.folder)?.label ??
                      "플래너 연결"}
                  </Button>
                  {linking === projectKey(x) && (
                    <>
                      <StudioSelect
                        label="연결 폴더"
                        value={x.folder ?? ""}
                        onValueChange={(folder) =>
                          update(x, { folder: folder || null, task: null })
                        }
                        items={[
                          { value: "", label: "연결 해제" },
                          ...folders.map((f) => ({
                            value: f.id,
                            label: f.label,
                          })),
                        ]}
                      />
                      {x.folder && (
                        <StudioSelect
                          label="연결할 할 일"
                          value={x.task ?? ""}
                          onValueChange={(task) =>
                            update(x, { task: task === "" ? null : task })
                          }
                          items={[
                            { value: "", label: "폴더만 연결" },
                            ...tasks
                              .filter((t) => t.folder === x.folder)
                              .map((t) => ({ value: t.id, label: t.title })),
                          ]}
                        />
                      )}
                    </>
                  )}
                </div>
              )}
              <div className="studio-tools">
                {trash ? (
                  <Button onClick={() => update(x, { deleted: false })}>
                    <RotateCcw aria-hidden="true" />
                    복원
                  </Button>
                ) : (
                  <>
                    <Button onClick={() => setRenaming(x)}>
                      <Pencil aria-hidden="true" />
                      이름 변경
                    </Button>
                    <Button
                      onClick={() =>
                        update(
                          x,
                          { name: x.name.slice(0, 60) + " 복사본" },
                          true,
                        )
                      }
                    >
                      <Copy aria-hidden="true" />
                      복제
                    </Button>
                    <Button
                      className="danger"
                      onClick={() => update(x, { deleted: true })}
                    >
                      <Trash2 aria-hidden="true" />
                      휴지통으로
                    </Button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
