/**
 * The welcome window: one field and the projects on the left, the highlighted project's front page on the right.
 * New Project opens its own window, which is the one place to start a project.
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction, useActions } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { isTauri } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { ipcPath } from "@/platform/paths";
import { useProject } from "@/platform/project";
import { projectKey } from "@/platform/projectList";
import { useRemoteProgress } from "@/platform/remote";
import { stageLabel, useConnectDialog } from "@/features/remote-dev/model";
import { Button, Icon, IconButton, isPopupOpen, Menu, ProgressBar, Spinner, T, type MenuItem } from "@/ui";
import { FACTORY_KIND, useFactorySource, useSettingsPages } from "@/workbench/contributions";
import { ErrorBoundary, Slot } from "@/workbench/ErrorBoundary";
import type { EmbeddedPane } from "@/workbench/newProject/holders";
import { CustomizePage } from "./CustomizePage";
import { FrontPage } from "./FrontPage";
import { runOffer } from "./offer";
import { OfferPane } from "./OfferPane";
import { ProjectField, ProjectRows } from "./ProjectRows";
import { loadRecent, openRecent, useRecent } from "./recent";
import { cancelReopen, useSession } from "./session";
import { useProjectList } from "./useProjectList";
import styles from "./Welcome.module.css";
import { PLUGINS_PAGE, showPage, useWelcome } from "./welcomeStore";

/** Below this width the list has the window to itself; `Welcome.module.css` has the same number. */
const NARROW = "(max-width: 720px)";

function useNarrow(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(NARROW);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(NARROW).matches,
  );
}

/**
 * Paths dropped from the OS (Tauri drag-drop events carry real paths): a folder opens
 * as a project, files open in LightEdit.
 */
function useFolderDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((event) => {
          const p = event.payload;
          if (p.type === "enter" || p.type === "over") return setOver(true);
          setOver(false);
          const { project, lightEdit } = useProject.getState();
          if (p.type === "drop" && p.paths.length && !project && !lightEdit)
            void executeAction("file.openPaths", p.paths.map(ipcPath));
        })
        .then((u) => {
          if (disposed) u();
          else unlisten = u;
        }),
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  return over;
}

/** A project opening at startup or in a new window; a remote one shows how far connecting is. */
function Reopening({ location }: { location: string }) {
  const tx = useTx();
  const progress = useRemoteProgress((s) => s.progress);
  const name = location.slice(location.lastIndexOf("/") + 1);
  const percent = progress?.fraction == null ? "" : ` ${Math.round(progress.fraction * 100)}%`;
  return (
    <div className={styles.reopening} role="status">
      <div className={styles.reopeningTitle}>
        <Spinner size={16} />
        <span>{tx`Opening ${name}…`}</span>
      </div>
      {progress && (
        <div className={styles.reopeningStage}>
          <span>{tx(stageLabel(progress.stage)) + percent}</span>
          <ProgressBar value={progress.fraction} aria-label={tx(stageLabel(progress.stage))} />
        </div>
      )}
      <Button size="small" onClick={cancelReopen}>
        <T>Cancel</T>
      </Button>
    </div>
  );
}

/** New Project and Open in words, Clone and Remote as icons, the rest under More. */
function ListActions() {
  const tx = useTx();
  const actions = useActions((s) => s.actions);
  const opening = useProject((s) => s.opening);
  const [moreOpen, setMoreOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const openKey = shortcutLabel("file.openProject");
  const secondary: MenuItem[] = [
    ...(actions.has("factory.setup.new")
      ? ([
          { kind: "action", action: "factory.setup.new", label: "New Factory Project", disabled: opening },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    { kind: "action", action: "file.newUntitled", label: "New File", disabled: opening },
    { kind: "action", action: "file.openFile", label: "Open File", disabled: opening },
    { kind: "separator" },
    { kind: "action", action: "workspace.create", label: "New Workspace…", disabled: opening },
    { kind: "action", action: "workspace.open", label: "Open Workspace…", disabled: opening },
    { kind: "separator" },
    {
      kind: "action",
      action: "file.importJetBrainsRecentProjects",
      label: "Import Recent Projects from JetBrains IDE…",
      disabled: opening,
    },
  ];
  return (
    <div className={styles.listActions} role="group" aria-label={tx("Project actions")}>
      {actions.has("file.newProject") && (
        <Button
          icon="plus"
          className={styles.wide}
          disabled={opening}
          // Starts on "Say what you want built" where there is one, else on the templates.
          onClick={() => void executeAction("file.newProject", { kind: FACTORY_KIND })}
        >
          <span className={styles.cut}>
            <T>New Project</T>
          </span>
        </Button>
      )}
      <Button
        icon="folder-open"
        className={styles.wide}
        title={openKey ? tx`Open (${openKey})` : undefined}
        aria-label={tx("Open…")}
        disabled={opening}
        onClick={() => void executeAction("file.openProject")}
      >
        <span className={styles.cut}>
          <T>Open…</T>
        </span>
      </Button>
      {actions.has("vcs.clone") && (
        <IconButton icon="branch" title="Clone Repository" onClick={() => void executeAction("vcs.clone")} />
      )}
      {actions.has("remote.connect") && (
        <IconButton
          icon="remote"
          title="Remote Development"
          disabled={opening}
          onClick={() => void executeAction("remote.connect")}
        />
      )}
      <IconButton
        ref={more}
        icon="more"
        title="More Actions"
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((open) => !open)}
      />
      <Menu
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        anchor={more}
        items={secondary}
        placement="top-end"
        aria-label="More Actions"
      />
    </div>
  );
}

/** A page of the title bar in place of the front page, with the way back. */
function Page({ title, children }: { title: string; children: ReactNode }) {
  const tx = useTx();
  return (
    <>
      <header className={styles.pageHead}>
        <h2>{tx(title)}</h2>
        <IconButton icon="close" title="Close" onClick={() => showPage("projects")} />
      </header>
      {children}
    </>
  );
}

function Projects({ dropping }: { dropping: boolean }) {
  const tx = useTx();
  const projects = useRecent((s) => s.projects);
  const groups = useRecent((s) => s.groups);
  const loaded = useRecent((s) => s.loaded);
  const factories = useFactorySource((s) => s.projects);
  const opening = useProject((s) => s.opening);
  const Plugins = useSettingsPages((s) => s.pages.get(PLUGINS_PAGE)?.component);
  const asked = useWelcome((s) => s.page);
  const page = asked === "plugins" && !Plugins ? "projects" : asked;
  const narrow = useNarrow();
  const field = useRef<HTMLInputElement>(null);
  /** The form on the right that what was typed goes into. */
  const form = useRef<EmbeddedPane>(null);
  const none = loaded && projects.length === 0 && factories.length === 0;
  const list = useProjectList({
    projects,
    groups,
    // The one opened last, wherever its section puts it.
    start: projects[0] && `project:${projectKey(projects[0].path)}`,
    onOpen: (entry, override) => void openRecent(entry.m.project, override),
    onOffer: (offer) => (form.current ? form.current.submit() : runOffer(offer)),
  });
  const { current, query } = list;
  // Typing or moving in the list shows what it leads to again.
  const shown = useRef({ current: current?.key, query });
  useEffect(() => {
    const before = shown.current;
    shown.current = { current: current?.key, query };
    const moved = before.current !== undefined && (before.query !== query || before.current !== current?.key);
    if (moved) showPage("projects");
  }, [current?.key, query]);
  // Leaving a page puts the keyboard back in the field.
  const last = useRef(page);
  useEffect(() => {
    if (page === "projects" && last.current !== "projects" && !isPopupOpen()) field.current?.focus();
    last.current = page;
  }, [page]);

  // Narrow, or with nothing to show beside it yet: the list has the window to itself.
  const alone = page === "projects" && (narrow || (none && !query));
  return (
    <div className={styles.welcome}>
      {!(narrow && !alone) && (
        <section
          aria-label={tx("Projects")}
          className={clsx(styles.side, alone && styles.sideAlone)}
          aria-busy={opening || undefined}
        >
          <ProjectField ref={field} list={list} autoFocus={!isPopupOpen()} className={styles.search} />
          {loaded && (
            <ProjectRows
              list={list}
              layout={narrow ? "card" : "line"}
              label={tx("Recent projects")}
              clickSelects={!narrow}
              empty={
                <p className={styles.empty}>
                  <T>Projects you open show up here. You can also drop a folder on this window.</T>
                </p>
              }
            />
          )}
          <ListActions />
        </section>
      )}
      {!alone && (
        <section aria-label={tx("Details")} className={clsx(styles.pane, narrow && styles.paneAlone)}>
          {page === "customize" ? (
            <Page title="Customize">
              <CustomizePage />
            </Page>
          ) : page === "plugins" && Plugins ? (
            <Page title="Plugins">
              <div className={styles.plugins}>
                <ErrorBoundary name="welcome plugins page">
                  <Slot component={Plugins} />
                </ErrorBoundary>
              </div>
            </Page>
          ) : current?.kind === "project" ? (
            <FrontPage key={current.key} entry={current} />
          ) : current?.kind === "offer" ? (
            <OfferPane offer={current.offer} form={form} onDone={() => list.setQuery("")} />
          ) : null}
        </section>
      )}
      {dropping && (
        <div className={styles.dropOverlay} aria-hidden>
          <Icon name="folder-open" size={20} />
          <T>Drop a folder to open it as a project, or files to edit them</T>
        </div>
      )}
    </div>
  );
}

export function WelcomeView() {
  const reopening = useSession((s) => s.reopening);
  // A remote project connecting with no dialog or list row to show it (a new window's).
  const connecting = useRemoteProgress((s) => s.location);
  const connectDialog = useConnectDialog((s) => s.forms > 0 || s.inWindow);
  const listOpening = useRecent((s) => s.opening);
  const dropping = useFolderDrop();

  useEffect(() => {
    void loadRecent();
    return () => showPage("projects");
  }, []);

  if (reopening) return <Reopening location={reopening} />;
  if (connecting && !connectDialog && !listOpening) return <Reopening location={connecting} />;
  return <Projects dropping={dropping} />;
}
