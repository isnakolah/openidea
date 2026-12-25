/**
 * Build tool window (IDEA's Build view): the build → file → message tree on
 * the left, the raw console of the build on the right. Selecting a message
 * shows its full text on the right instead; Enter / double-click / F4 opens
 * its source (as IDEA: selection shows, navigation jumps).
 */
import { OutputConsole } from "@/ui/OutputConsole";
import { copySelectionOnKeyDown } from "@/ui/selectableText";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import clsx from "clsx";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { basename, relativeDir, useProject } from "@/platform/project";
import { executeAction, getAction } from "@/platform/actions";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  SplitGroup,
  SplitHandle,
  SplitPanel,
  Spinner,
  Tabs,
  Tree,
  fileIconName,
  type TreeHandle,
  type TreeRowState,
  T,
} from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import type { BuildMessage, Role, Severity } from "@/platform/ipc";
import { placeOfRoot, useWorkPlaces } from "@/workbench/contributions";
import {
  ROOT_KEY,
  fileChildren,
  findNode,
  finishSummary,
  formatDuration,
  rootChildren,
  rootNode,
  type BuildNode,
  type BuildStatus,
  type ConsoleLine,
} from "./model";
import { findOutputLinks, type OutputLink } from "@/features/run/links";
import { openTarget, openUrl } from "@/features/run/navigate";
import { refOf, windowSentence } from "./places";
import {
  navigateToMessage,
  rerunBuild,
  selectBuildNode,
  stopBuild,
  useBuildRun,
  useBuildTab,
  type BuildState,
} from "./store";
import { SyncView } from "./SyncView";
import { useBuildSync } from "@/platform/buildSync";
import styles from "./Build.module.css";
import { useConsoleFont } from "@/platform/consoleFont";
import { tx } from "@/platform/i18n";

const SEVERITY_ICON: Record<Severity, string> = { error: "error", warning: "warning", info: "info", hint: "info" };

function firstLocated(n: BuildNode, showWarnings: boolean): BuildMessage | undefined {
  if (n.kind === "message") return n.message;
  if (n.kind === "file") {
    const first = fileChildren(n, showWarnings)[0];
    return first?.kind === "message" ? first.message : undefined;
  }
  return undefined;
}

function StatusIcon({ status }: { status: BuildStatus }) {
  if (status === "running") return <Spinner size={14} label="Building" />;
  const name = status === "success" ? "success" : status === "failed" ? "error" : "warning";
  return <Icon name={name} size={14} className={styles[`status-${status}`]} />;
}

function rootDetail(status: BuildStatus, errors: number, warnings: number, message: string | null): string {
  if (status === "running") return message || "running…";
  if (status === "cancelled") return "cancelled";
  if (status === "success") return tx("Finished");
  const summary = finishSummary({ success: false, errors, warnings, durationMs: null });
  return summary.replace(/^Build failed:?\s*/, "") || "failed";
}

const FILTERS_KEY = "openidea.build.treeFilters";

/** IDEA's Build › Show Warnings: on by default, kept across builds and restarts. */
export const useBuildFilters = create<{ showWarnings: boolean }>(() => {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(FILTERS_KEY) ?? "{}") as { showWarnings?: boolean };
    return { showWarnings: v.showWarnings !== false };
  } catch {
    return { showWarnings: true };
  }
});

useBuildFilters.subscribe((s) => {
  try {
    globalThis.localStorage?.setItem(FILTERS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
});

/** The tab the window shows: Sync only once a Gradle sync ran, and Build until then. */
function useShownTab(): "build" | "sync" {
  const tab = useBuildTab((s) => s.tab);
  const hasSync = useBuildSync((s) => s.run !== null);
  const hasBuild = useBuildRun((s) => s.status !== null);
  return hasSync && (tab === "sync" || !hasBuild) ? "sync" : "build";
}

/** Build and Sync, as IDEA's Build tool window shows them, once a Gradle sync ran. */
export function BuildTabs() {
  const hasSync = useBuildSync((s) => s.run !== null);
  const tab = useShownTab();
  if (!hasSync) return null;
  return (
    <Tabs
      variant="compact"
      aria-label={tx("Build views")}
      className={styles.tabs}
      activeId={tab}
      onSelect={(id) => useBuildTab.setState({ tab: id === "sync" ? "sync" : "build" })}
      items={[
        { id: "build", label: "Build Output" },
        { id: "sync", label: "Sync" },
      ]}
    />
  );
}

/** Whether the shown run built a folder; publishing or compiling one file did not. */
const isBuild = (s: BuildState) => s.kind !== null || s.dotnetCommand?.command === "build";

const FACES = new Set<string>([
  "lead",
  "builder",
  "committer",
  "tester",
  "designer",
  "architect",
  "reviewer",
  "specialist",
] satisfies Role[]);
const isFace = (role: string | null | undefined): role is Role => !!role && FACES.has(role);

/** Where the shown build was, whose it is, how it went and when. */
function BuildHead() {
  const { root, status, endedMs, by, share, shown } = useBuildRun(
    useShallow((s) => ({
      root: s.root,
      status: s.status,
      endedMs: s.endedMs,
      by: s.by,
      share: s.share,
      shown: isBuild(s),
    })),
  );
  const factory = useWorkPlaces((s) => s.factory);
  // Again when a place gets another name.
  useWorkPlaces((s) => s.places);
  if (!status || !shown || !root) return null;
  const place = factory ? placeOfRoot(root) : null;
  const role = by?.role;
  const sentence = windowSentence({ status, endedMs, by, share });
  return (
    <div className={styles.head}>
      {place && (
        <span
          className={clsx(styles.place, !place.isProject && styles.ref)}
          title={place.isProject ? place.ref : `${place.ref} ${place.title}`}
        >
          {place.ref}
        </span>
      )}
      {place && !place.isProject && (
        <span className={styles.placeTitle} title={place.title}>
          {place.title}
        </span>
      )}
      {place && by?.kind !== "agent" && <RoleFace role={isFace(role) ? role : "person"} size={16} />}
      {sentence && (
        <span className={styles.sentence} title={sentence}>
          {sentence}
        </span>
      )}
    </div>
  );
}

/** The window's header after its title: the tabs, once there are two, and what the shown build was. */
export function BuildHeader() {
  const tab = useShownTab();
  return (
    <div className={styles.header}>
      <BuildTabs />
      {tab === "build" && <BuildHead />}
    </div>
  );
}

function SyncHeaderActions() {
  const running = useBuildSync((s) => s.run?.status === "running");
  return (
    <>
      <IconButton icon="rerun" size="small" action="gradle.reload" disabled={running} />
      <IconButton icon="stop" size="small" action="gradle.cancelReload" disabled={!running} />
    </>
  );
}

export function BuildHeaderActions() {
  return useShownTab() === "sync" ? <SyncHeaderActions /> : <BuildRunHeaderActions />;
}

/** Hands the errors of the shown build to the chat, each with its place. */
function fixWithClaude() {
  const { messages } = useBuildRun.getState();
  const errors = messages.filter((m) => m.severity === "error").slice(0, MAX_HANDED);
  const first = errors.find((m) => m.path)?.path;
  void executeAction("agents.enqueue", {
    text: tx("Fix the errors of this build."),
    context: errors.map((m) => {
      if (!m.path) return { label: tx("Build output"), body: m.text };
      const line = m.range && m.range.start.line + 1;
      const name = basename(m.path);
      return {
        label: line ? `${name}:${line}` : name,
        path: m.path,
        ...(line && { startLine: line, endLine: line }),
        body: m.text,
      };
    }),
    ...(first && { preferSessionForPath: first }),
    origin: "askBox",
  });
}

/** Errors handed over at once: the first ones cause most of the others. */
const MAX_HANDED = 20;

function BuildRunHeaderActions() {
  const running = useBuildRun((s) => s.status === "running");
  const stoppable = useBuildRun((s) => s.status === "running" && !s.recorded);
  const again = useBuildRun((s) => s.status !== null && isBuild(s));
  const failed = useBuildRun((s) => s.status === "failed" && s.messages.some((m) => m.severity === "error"));
  const root = useBuildRun((s) => s.root);
  const showWarnings = useBuildFilters((s) => s.showWarnings);
  const factory = useWorkPlaces((s) => s.factory);
  const ref = factory && root ? refOf(root) : null;
  return (
    <>
      {failed && getAction("agents.enqueue") && (
        <Button
          size="small"
          variant="ghost"
          className={styles.headerButton}
          title="Fix with Claude"
          onClick={fixWithClaude}
        >
          <Icon name="optimize-prompt" size={14} />
          <span className={styles.words}>
            <T>Fix with Claude</T>
          </span>
        </Button>
      )}
      {again && !running ? (
        <Button
          size="small"
          className={styles.headerButton}
          title={ref ? tx`Build Again in ${ref}` : "Build Again"}
          onClick={() => void rerunBuild()}
        >
          <Icon name="rerun" size={14} />
          <span className={styles.words}>
            <T>Build Again</T>
          </span>
        </Button>
      ) : (
        <IconButton
          icon="rerun"
          size="small"
          title="Rebuild Last"
          onClick={() => void rerunBuild()}
          disabled={running}
        />
      )}
      <IconButton
        icon="stop"
        size="small"
        title="Stop Build"
        disabled={!stoppable}
        onClick={() => stopBuild(root ?? undefined)}
      />
      <IconButton
        icon="warning"
        size="small"
        title="Show Warnings"
        pressed={showWarnings}
        onClick={() => useBuildFilters.setState((s) => ({ showWarnings: !s.showWarnings }))}
      />
    </>
  );
}

/** The folder the shown build's paths are in. */
function useBuildRoot(): string {
  const project = useProject((s) => s.project?.root ?? "");
  return useBuildRun((s) => s.root) ?? project;
}

function BuildTree() {
  // Not the console `lines`: a build streams them on every output chunk.
  const { title, status, message, messages, durationMs, selected, more } = useBuildRun(
    useShallow(({ title, status, message, messages, durationMs, selected, more }) => ({
      more,
      title,
      status,
      message,
      messages,
      durationMs,
      selected,
    })),
  );
  const root = useBuildRoot();
  const showWarnings = useBuildFilters((s) => s.showWarnings);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const tree = useRef<TreeHandle>(null);
  const selection = useMemo(() => new Set(selected ? [selected] : []), [selected]);
  const roots = useMemo(() => (status ? [rootNode(title, status, messages)] : []), [title, status, messages]);
  const children = useMemo(() => rootChildren(messages, showWarnings), [messages, showWarnings]);
  const expanded = useMemo(() => {
    const keys = new Set<string>([ROOT_KEY]);
    for (const c of children) if (c.kind === "file") keys.add(c.key);
    for (const k of collapsed) keys.delete(k);
    return keys;
  }, [children, collapsed]);

  // A selection made by the store (the first error of a failed build) expands
  // its file, then is scrolled into view.
  const [shown, setShown] = useState(selected);
  if (shown !== selected) {
    setShown(selected);
    const file = selected?.split("\u0000")[0];
    if (file && file !== selected && collapsed.has(file)) {
      const next = new Set(collapsed);
      next.delete(file);
      setCollapsed(next);
    }
  }
  useEffect(() => {
    if (selected && tree.current?.leadKey() !== selected) tree.current?.reveal(selected);
  }, [selected, expanded]);

  const navigate = (n: BuildNode) => {
    const m = firstLocated(n, showWarnings);
    if (m) navigateToMessage(m, true);
  };

  const getChildren = useCallback(
    (n: BuildNode): BuildNode[] | undefined =>
      n.kind === "root" ? children : n.kind === "file" ? fileChildren(n, showWarnings) : undefined,
    [children, showWarnings],
  );

  const renderNode = (n: BuildNode, state: TreeRowState) => {
    if (n.kind === "root") {
      const detail = rootDetail(n.status, n.errors + more, n.warnings, message);
      const elapsed = n.status !== "running" && durationMs != null ? formatDuration(durationMs) : null;
      return (
        <span className={styles.row} title={[n.title, detail, elapsed].filter(Boolean).join(" ")}>
          <StatusIcon status={n.status} />
          <span className={styles.strong}>{n.title}</span>
          <span className={clsx(styles.muted, styles.rootDetail)}>{detail}</span>
          {elapsed && <span className={clsx(styles.muted, styles.duration)}>{elapsed}</span>}
        </span>
      );
    }
    if (n.kind === "file") {
      const directory = relativeDir(root, n.path);
      const errors = n.messages.filter((m) => m.severity === "error").length;
      const warnings = n.messages.filter((m) => m.severity === "warning").length;
      const counts = [
        errors && `${errors} error${errors === 1 ? "" : "s"}`,
        warnings && `${warnings} warning${warnings === 1 ? "" : "s"}`,
      ]
        .filter(Boolean)
        .join(", ");
      return (
        <span className={styles.row} title={n.path}>
          <Icon name={fileIconName(basename(n.path), n.path)} size={16} className={styles.fileIcon} />
          <span className={styles.fileLabel}>
            <span
              className={clsx(
                styles.strong,
                styles.fileName,
                errors > 0 && styles.fileError,
                state.selected && styles.selected,
              )}
            >
              {basename(n.path)}
            </span>
            {directory && <span className={clsx(styles.muted, styles.directory)}>{directory}</span>}
          </span>
          {counts && <span className={styles.muted}>{counts}</span>}
        </span>
      );
    }
    const m = n.message;
    const start = m.range?.start;
    return (
      <span className={styles.row} title={m.text}>
        <Icon name={SEVERITY_ICON[m.severity]} size={14} className={styles[`sev-${m.severity}`]} />
        <span className={styles.message}>{m.text.split("\n")[0]}</span>
        {start && (
          <span className={styles.position}>
            :{start.line + 1}:{start.col + 1}
          </span>
        )}
      </span>
    );
  };

  return (
    <div
      className={styles.treeHost}
      onKeyDown={(e) => {
        if (e.key !== "F4" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !selected) return;
        const n = findNode(messages, selected, showWarnings);
        if (!n) return;
        e.preventDefault();
        e.stopPropagation();
        navigate(n);
      }}
    >
      <Tree<BuildNode>
        handleRef={tree}
        aria-label="Build"
        roots={roots}
        getKey={(n) => n.key}
        getLabel={(n) => (n.kind === "root" ? n.title : n.kind === "file" ? basename(n.path) : n.message.text)}
        getChildren={getChildren}
        isExpandable={(n) => n.kind !== "message"}
        expanded={expanded}
        onExpandedChange={(_next, node, isOpen) =>
          setCollapsed((prev) => {
            const s = new Set(prev);
            if (isOpen) s.delete(node.key);
            else s.add(node.key);
            return s;
          })
        }
        renderNode={renderNode}
        selected={selection}
        onActivate={navigate}
        onSelectionChange={(_sel, lead) => selectBuildNode(lead?.key ?? null)}
        multiSelect={false}
        empty={<EmptyState title="No build output" />}
      />
    </div>
  );
}

/**
 * One console line: file locations and URLs (compiler diagnostics, stack
 * frames) are links, resolved against the directory of the step that printed
 * the line (Maven reactor modules run in their own directory), then the
 * project root and a name search as in the run console.
 */
function ConsoleLineText({ line, root }: { line: ConsoleLine; root: string }) {
  const links = useMemo(() => (line.kind === "system" ? [] : findOutputLinks(line.text)), [line.text, line.kind]);
  const activate = (e: MouseEvent, link: OutputLink) => {
    e.preventDefault();
    if (e.currentTarget.ownerDocument.getSelection()?.toString()) return;
    if (link.kind === "url") void openUrl(link.url);
    else void openTarget(link.target, line.cwd ?? root);
  };
  if (!links.length) return <>{line.text}</>;
  const out: ReactNode[] = [];
  let pos = 0;
  for (const link of links) {
    if (link.start > pos) out.push(line.text.slice(pos, link.start));
    out.push(
      <a
        key={link.start}
        href={link.kind === "url" ? link.url : undefined}
        className={styles.link}
        onClick={(e) => activate(e, link)}
        role="link"
        tabIndex={-1}
      >
        {line.text.slice(link.start, link.end)}
      </a>,
    );
    pos = link.end;
  }
  out.push(line.text.slice(pos));
  return <>{out}</>;
}

function BuildConsole() {
  const root = useBuildRoot() || "/";
  const lines = useBuildRun((s) => s.lines);
  return (
    <OutputConsole
      lines={lines}
      label={tx("Build output")}
      lineClassName={(line) => styles[line.kind]}
      renderLine={(line) => <ConsoleLineText line={line} root={root} />}
    />
  );
}

/** Full text and location of the selected message (IDEA shows the node's own console). */
function MessageDetail({ message }: { message: BuildMessage }) {
  const root = useBuildRoot();
  const start = message.range?.start;
  const location = message.path
    ? `${relativeDir(root, message.path) ? `${relativeDir(root, message.path)}/` : ""}${basename(message.path)}${
        start ? `:${start.line + 1}:${start.col + 1}` : ""
      }`
    : null;
  return (
    <div
      className={styles.detail}
      tabIndex={0}
      onKeyDown={copySelectionOnKeyDown}
      role="document"
      aria-label={tx("Build message")}
    >
      {location && (
        <button type="button" className={styles.detailLocation} onClick={() => navigateToMessage(message, true)}>
          {location}
        </button>
      )}
      <div className={clsx(styles.detailText, message.severity === "error" && styles.err)}>{message.text}</div>
    </div>
  );
}

function BuildOutput() {
  const selected = useBuildRun((s) => s.selected);
  const messages = useBuildRun((s) => s.messages);
  const showWarnings = useBuildFilters((s) => s.showWarnings);
  const node = useMemo(
    () => (selected ? findNode(messages, selected, showWarnings) : undefined),
    [selected, messages, showWarnings],
  );
  const dropped = useBuildRun((s) => s.dropped);
  if (node?.kind === "message") return <MessageDetail message={node.message} />;
  return (
    <>
      {dropped > 0 && (
        <div className={styles.notice}>{tx`${dropped.toLocaleString()} earlier lines were discarded`}</div>
      )}
      <BuildConsole />
    </>
  );
}

export function BuildView() {
  return useShownTab() === "sync" ? <SyncView /> : <BuildRunView />;
}

/** Below this two fifths of the window have no room for a message beside its file. */
const TWO_PANES = 960;

/** Whether the messages stand over the output instead of beside it. `drawn`: `ref` is there now. */
function useStacked(ref: RefObject<HTMLElement | null>, drawn: boolean): boolean {
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !drawn) return;
    const measure = () => {
      if (el.clientWidth > 0) setStacked(el.clientWidth < TWO_PANES);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, drawn]);
  return stacked;
}

function BuildRunView() {
  const hasBuild = useBuildRun((s) => s.status !== null);
  const font = useConsoleFont();
  const view = useRef<HTMLDivElement>(null);
  const stacked = useStacked(view, hasBuild);
  const orientation = stacked ? "vertical" : "horizontal";
  if (!hasBuild) {
    return (
      <div className={styles.view}>
        <EmptyState title="No build output">
          <T>Build the project to see compiler messages here</T>
        </EmptyState>
      </div>
    );
  }
  return (
    <div ref={view} className={styles.view}>
      <SplitGroup
        key={orientation}
        orientation={orientation}
        className={styles.split}
        id="build-view-split"
        storageKey={stacked ? "openidea.build.split.stacked" : "openidea.build.split"}
      >
        <SplitPanel
          id="build-tree"
          defaultSize={stacked ? "55%" : "40%"}
          minSize={stacked ? "60px" : "120px"}
          className={styles.pane}
        >
          <BuildTree />
        </SplitPanel>
        <SplitHandle />
        <SplitPanel
          id="build-console"
          minSize={stacked ? "60px" : "120px"}
          className={styles.pane}
          style={{
            fontFamily: font.family,
            fontSize: font.size,
            fontWeight: font.weight,
            lineHeight: `${font.rowHeight}px`,
          }}
        >
          <BuildOutput />
        </SplitPanel>
      </SplitGroup>
    </div>
  );
}
