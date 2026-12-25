/**
 * File › New Project…: on the left the kinds the features contribute (a factory, a repository, another machine) and
 * the generators of `ide-scaffold` (`generators/*.toml`), on the right the chosen one's form.
 *
 * In the desktop app it has its own native window (`new-project-<parent>`, see `newProjectWindow.tsx`), which hands
 * what it made back to its project window; remote windows and the browser build show it as a dialog in the page.
 */
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { call, commands, isTauri } from "@/platform/ipc";
import { useTx } from "@/platform/i18n";
import { logError } from "@/platform/errorLog";
import { isRemoteWindow } from "@/platform/remote";
import {
  loadGenerators,
  projectKindList,
  requestedKind,
  useGenerators,
  useProjectKinds,
  type NewProjectRequest,
  type ProjectKind,
} from "@/workbench/contributions";
import { closeUnlessUnsaved, KindForm, withCancel } from "@/workbench/newProject/holders";
import { NO_FRAME, PaneHost, paneStyles, type PaneFrame } from "@/workbench/newProject/Pane";
import { forgetPlace } from "@/workbench/newProject/place";
import { windowBackgroundHex } from "@/workbench/theme";
import { WindowDialogFrame } from "@/workbench/WindowDialogFrame";
import { Dialog, SplitGroup, SplitHandle, SplitPanel } from "@/ui";
import { leaveRequest, NEW_PROJECT_REQUEST } from "./newProjectRequest";
import { NewProjectList, type Choice } from "./NewProjectList";
import type { Values } from "./newProjectTemplate";
import { TemplatePane, type GeneratorPreset, type TemplatePaneProps } from "./TemplatePane";
import { openProjectWithPolicy } from "./windows";
import styles from "./newProject.module.css";

const NOTHING_ASKED: NewProjectRequest = {};
const useNewProject = create<{ open: boolean; request: NewProjectRequest }>(() => ({
  open: false,
  request: NOTHING_ASKED,
}));
const showInPage = (request: NewProjectRequest) => useNewProject.setState({ open: true, request });

/** Sent by the New Project window to its project window with the created folder. */
export const NEW_PROJECT_CREATED = "openidea://new-project/created";

/** File › New Project…: its own window in the desktop app, else a dialog in this page. */
export function showNewProject(request: NewProjectRequest = NOTHING_ASKED) {
  if (!isTauri() || isRemoteWindow()) return showInPage(request);
  const self = getCurrentWebviewWindow().label;
  leaveRequest(self, request);
  void call(commands.windowOpenNewProject(windowBackgroundHex()))
    // A window that is open already takes it now; a new one, once it is there.
    .then(() => emitTo(`new-project-${self}`, NEW_PROJECT_REQUEST, request))
    .catch((e: unknown) => {
      logError("cannot open the New Project window", e);
      showInPage(request);
    });
}

/** Opens a project the New Project window created, like the in-page dialog does. */
export function openCreatedProject(dir: string) {
  void getCurrentWebviewWindow()
    .setFocus()
    .catch(() => {});
  return openProjectWithPolicy(dir);
}

export function NewProjectOverlay() {
  const { open, request } = useNewProject();
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let off: (() => void) | undefined;
    void getCurrentWebviewWindow()
      .listen<{ dir: string }>(NEW_PROJECT_CREATED, ({ payload }) => {
        void openCreatedProject(payload.dir).catch((e: unknown) => logError("cannot open the new project", e));
      })
      .then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
    };
  }, []);
  const close = useCallback(() => useNewProject.setState({ open: false }), []);
  return open ? <NewProjectDialog request={request} onClose={close} /> : null;
}

const SIZE_KEY = "openidea.newProject.size";

function loadDialogSize(): { w: number; h: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null") as { w?: unknown; h?: unknown } | null;
    return typeof v?.w === "number" && typeof v.h === "number" ? { w: v.w, h: v.h } : null;
  } catch {
    return null;
  }
}

function saveDialogSize(size: { w: number; h: number }) {
  try {
    localStorage.setItem(SIZE_KEY, JSON.stringify(size));
  } catch {
    // Not kept: the dialog opens at its default size next time.
  }
}

/** The kinds this window can offer; some look first whether they can (a WSL distribution is installed). */
function useOfferedKinds(skip: boolean): ProjectKind[] {
  const kinds = useProjectKinds((s) => s.kinds);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (skip) return;
    let live = true;
    for (const { id, offered } of kinds.values())
      if (offered)
        void Promise.resolve(offered()).then(
          (yes) => live && setAnswers((all) => (all[id] === yes ? all : { ...all, [id]: yes })),
          () => {},
        );
    return () => {
      live = false;
    };
  }, [kinds, skip]);
  return useMemo(
    () => (skip ? [] : projectKindList(kinds).filter((k) => !k.offered || answers[k.id])),
    [kinds, answers, skip],
  );
}

/** The key of the templates' form among the forms; a kind's is its id. */
const TEMPLATES = "<templates>";

const TemplateForm = memo(function TemplateForm({
  onClose,
  onShow,
  onFrame,
  ...pane
}: TemplatePaneProps & {
  onClose: () => void;
  onShow: (kind: string) => void;
  onFrame: (form: string, frame: PaneFrame) => void;
}) {
  return (
    <PaneHost onClose={onClose} onShow={onShow} onFrame={(frame) => onFrame(TEMPLATES, frame)}>
      <TemplatePane {...pane} />
    </PaneHost>
  );
});

const noKind = () => {};

/**
 * The window. `standalone`: it fills the New Project window, and the created project opens in
 * its project window instead of here.
 */
export function NewProjectDialog({
  onClose,
  standalone = false,
  request = NOTHING_ASKED,
  onCreated,
  moduleRoot,
  preset,
  location,
}: {
  onClose: () => void;
  standalone?: boolean;
  /** What it opens on; a new one while it is open goes there, and keeps what was entered elsewhere. */
  request?: NewProjectRequest;
  /** Opens the created project; defaults to opening it from this window. */
  onCreated?: (dir: string, values?: Values) => Promise<void>;
  /** New Module reuses the generators, keeping the result in the open project. */
  moduleRoot?: string;
  preset?: GeneratorPreset;
  location?: string;
}) {
  const tx = useTx();
  const isModule = moduleRoot !== undefined;
  const all = useProjectKinds((s) => s.kinds);
  const kinds = useOfferedKinds(isModule);
  const { list: catalog, error: catalogError } = useGenerators();
  const asked = isModule || preset ? null : requestedKind(request, all);
  const [kind, setKind] = useState(asked);
  const [template, setTemplate] = useState(preset?.generator ?? request.generator ?? "empty");
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    asked && request.text ? { [asked]: request.text } : {},
  );
  /** Forms looked at stay, so what was entered is there when the person comes back. */
  const [visited, setVisited] = useState<readonly string[]>([asked ?? TEMPLATES]);
  const [frames, setFrames] = useState<Record<string, PaneFrame>>({});
  const content = useRef<HTMLDivElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);

  const shown = kind !== null && all.has(kind) ? kind : TEMPLATES;
  const frame = frames[shown] ?? NO_FRAME;
  const show = useCallback((to: string | null) => {
    setKind(to);
    setVisited((v) => (v.includes(to ?? TEMPLATES) ? v : [...v, to ?? TEMPLATES]));
  }, []);
  const onFrame = useCallback((form: string, to: PaneFrame) => setFrames((f) => ({ ...f, [form]: to })), []);
  const onCreatedRef = useRef(onCreated);
  useEffect(() => {
    onCreatedRef.current = onCreated;
  });
  const created = useMemo(
    () =>
      onCreated ? (dir: string, values?: Values) => onCreatedRef.current!(dir, ...(values ? [values] : [])) : undefined,
    // Only whether there is one matters: the ref has the newest.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [!onCreated],
  );
  // A kind that went away (its plugin was turned off) leaves the templates.
  if (kind !== null && !all.has(kind)) show(null);

  // Asked again while it is open: goes there, unless work is under way.
  const [answered, setAnswered] = useState(request);
  if (answered !== request) {
    setAnswered(request);
    if (!frame.busy && (request.generator || request.kind || request.text)) {
      if (request.generator) setTemplate(request.generator);
      if (asked && request.text) setTexts((t) => ({ ...t, [asked]: request.text! }));
      show(asked);
    }
  }
  const first = useRef(request);
  useEffect(() => {
    if (first.current === request) return;
    first.current = request;
    content.current?.querySelector<HTMLElement>("[data-form]:not([hidden]) [data-autofocus]")?.focus();
  }, [request]);

  useEffect(() => void loadGenerators(), []);
  useEffect(() => (isModule || preset ? undefined : forgetPlace), [isModule, preset]);
  useEffect(() => {
    const el = layout.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width;
      if (width) setStacked(width < 580);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const title = preset?.title ?? (isModule ? "New Module" : "New Project");
  const unsaved = Object.values(frames).some((f) => f.unsaved);
  const cancel = frame.onCancel ?? (() => void closeUnlessUnsaved(title, unsaved, onClose));
  const buttons = withCancel(frame.buttons, onClose);
  const note = frame.note && <span className={paneStyles.note}>{frame.note}</span>;
  const choose = (choice: Choice) => {
    if ("template" in choice) {
      setTemplate(choice.template);
      show(null);
    } else show(choice.kind);
  };
  const list = (
    <NewProjectList
      kinds={kinds}
      catalog={catalog}
      error={catalogError}
      kind={shown === TEMPLATES ? null : shown}
      template={template}
      disabled={!!frame.busy}
      onChoose={choose}
    />
  );
  const forms = (
    <div ref={content} className={styles.forms}>
      {visited.map((form) => {
        const contributed = all.get(form);
        if (form !== TEMPLATES && !contributed) return null;
        return (
          <div key={form} data-form={form} className={styles.pane} hidden={form !== shown}>
            {contributed ? (
              <KindForm kind={contributed} text={texts[form] ?? ""} onClose={onClose} onShow={show} onFrame={onFrame} />
            ) : (
              <TemplateForm
                catalog={catalog}
                selected={template}
                onSelect={setTemplate}
                standalone={standalone}
                onCreated={created}
                moduleRoot={moduleRoot}
                preset={preset}
                location={location}
                onClose={onClose}
                onShow={noKind}
                onFrame={onFrame}
              />
            )}
          </div>
        );
      })}
    </div>
  );

  // One generator, adding to the open project (a .NET solution's Add New Project): its form alone.
  if (preset)
    return (
      <Dialog
        open
        title={title}
        onClose={cancel}
        width={640}
        resizable="both"
        minWidth={480}
        minHeight={360}
        className={styles.dialog}
        buttons={buttons}
        footerStart={note}
        primaryEnter
      >
        {forms}
      </Dialog>
    );
  if (standalone)
    return (
      <WindowDialogFrame
        title={title}
        buttons={buttons}
        onCancel={cancel}
        sidebar={list}
        bodyClassName={styles.windowBody}
        footerStart={note}
      >
        {forms}
      </WindowDialogFrame>
    );
  return (
    <Dialog
      open
      title={title}
      onClose={cancel}
      width={880}
      resizable="both"
      minWidth={720}
      minHeight={480}
      initialSize={loadDialogSize()}
      onResized={saveDialogSize}
      className={styles.dialog}
      buttons={buttons}
      footerStart={note}
      primaryEnter
    >
      <SplitGroup
        className={styles.layout}
        elementRef={layout}
        orientation={stacked ? "vertical" : "horizontal"}
        storageKey="openidea.newProject.layout"
      >
        <SplitPanel
          id="new-project-generators"
          defaultSize="25%"
          minSize={stacked ? "28%" : "148px"}
          maxSize="45%"
          className={styles.sidebar}
        >
          {list}
        </SplitPanel>
        <SplitHandle aria-label={tx("Generators")} />
        <SplitPanel id="new-project-form" defaultSize="75%">
          {forms}
        </SplitPanel>
      </SplitGroup>
    </Dialog>
  );
}
