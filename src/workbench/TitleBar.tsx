import { ContributedToolbar } from "./ContributedToolbar";
import { Fragment, type ReactNode, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useActions } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { isWebMode } from "@/platform/webBridge";
import { shortcutLabel, useKeymap } from "@/platform/keymap";
import { basename, useProject } from "@/platform/project";
import { openingDisplayName, openingDisplayPath, remoteLocation, useRemote } from "@/platform/remote";
import {
  BarButton,
  Icon,
  IconButton,
  Menu,
  type MenuItem,
  showContextMenu,
  T,
  ToolbarGroup,
  ToolbarGroupDivider,
  toolbarGroupChevron,
} from "@/ui";
import { useChromeIconSize } from "@/ui/density";
import { useContributions, useWorkbenchSlots, useWorkPlaces, type TitleItemContribution } from "./contributions";
import { ErrorBoundary, Slot } from "./ErrorBoundary";
import { PlaceRepositoryName } from "./PlaceItem";
import { MainMenu } from "./MainMenu";
import {
  BUILD_WIDGET,
  editableToolbar,
  entryAction,
  isActionEntry,
  isSeparatorEntry,
  NO_ICON,
  PLACE_WIDGET,
  PROJECT_WIDGET,
  resolveToolbar,
  RUN_LEAD_GROUP,
  RUN_WIDGET,
  saveToolbar,
  SEARCH_ENTRY,
  toggleWidget,
  useEntryIcon,
  useMainToolbarSettings,
  VCS_WIDGET,
  widgetTitle,
  withoutLooseSeparators,
} from "./mainToolbar";
import { WindowControls } from "./WindowControls";
import { captionButtons } from "./windowButtons";
import { usePlatform } from "@/platform/platformInfo";
import { badgedRemote, ProjectAvatar, RemoteProjectCorner } from "./ProjectBadge";
import { keymapItems, themeItems, themePreview, type ThemePreview, VIEW_MODE_ITEMS } from "./quickSwitch";
import { useContributedThemes } from "@/platform/themes";
import { currentThemeChoice, useThemeOverride } from "./theme";
import styles from "./TitleBar.module.css";
import { useNativeTitlebar } from "./nativeTitlebar";
import { useDocumentTitle } from "./documentTitle";
import { keepFocusOnPress } from "./focus";
import { windowDragRegion } from "./window-drag";
import { useToolbarCenter } from "./toolbarCenter";
import { useProjectGradientAnchor } from "./projectGradient";
import { useToolbarLabelWidth } from "./toolbarLabelWidth";
import { useGitEnabled } from "@/platform/gitEnabled";
import { useWorktreeOf } from "./worktreeOf";
import { isBusy, useBackgroundWork } from "./backgroundWork";

/** Entries that make up the Checkout group when they stand side by side. */
const CHECKOUT = new Set([PROJECT_WIDGET, VCS_WIDGET, "vcs.mergeRebase"]);
/** Entries that make up the "Build and run" toolbar of a project with a factory. */
const BUILD_AND_RUN = new Set([PLACE_WIDGET, BUILD_WIDGET, RUN_WIDGET]);

export function orderTitleItems(items: Iterable<TitleItemContribution>) {
  const all = [...items];
  return {
    left: all.filter((i) => i.align === "left").sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id)),
    right: all.filter((i) => i.align === "right").sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id)),
  };
}

export function TitleItem({ item }: { item: TitleItemContribution }) {
  const C = item.component;
  return (
    <div className={styles.item} data-title-item={item.id}>
      <ErrorBoundary name={`title item ${item.id}`}>
        <C />
      </ErrorBoundary>
    </div>
  );
}

/** `flat`: beside the branch without a tint around both, with the smaller arrow. */
export function ProjectButton({ flat = false }: { flat?: boolean }) {
  const name = useProject((s) =>
    s.openingPath ? openingDisplayName(s.openingPath) : s.project?.displayName || s.project?.name,
  );
  const openingPath = useProject((s) => s.openingPath);
  const projectRoot = useProject((s) => s.project?.root);
  const remoteTarget = useRemote((s) => s.session?.target ?? null);
  const location =
    openingPath ?? (remoteTarget && projectRoot ? remoteLocation(remoteTarget, projectRoot) : projectRoot);
  const remote = location ? badgedRemote(location) : null;
  const root = openingPath ?? projectRoot;
  const tx = useTx();
  // A linked worktree is still its repository's project: its name; the branch says which worktree.
  const worktree = useWorktreeOf(root);
  const path = location ? openingDisplayPath(location) : undefined;
  const background = useBackgroundWork(root).filter(isBusy);
  const tooltip = [
    worktree && path ? `${tx`Worktree of ${worktree.repo}`}\n${path}` : path,
    background.length ? tx("Keeps working in the background:") : undefined,
    ...background.map((c) => {
      const what = [...c.runs, ...c.debugSessions];
      if (c.busyTerminals > 0) what.push(tx("Terminal"));
      if (c.unsaved > 0) what.push(tx`${c.unsaved} unsaved`);
      return `${c.branch ?? basename(c.root)} · ${what.join(", ")}`;
    }),
  ]
    .filter(Boolean)
    .join("\n");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const actions = useActions((s) => s.actions);
  const Popup = useWorkbenchSlots((s) => s.projectPopup);
  const projectMenu = useWorkbenchSlots((s) => s.projectMenu);
  const items = useMemo<MenuItem[]>(() => {
    const list: MenuItem[] = [];
    if (actions.has("file.newProject")) list.push({ kind: "action", action: "file.newProject", label: "New Project…" });
    list.push({ kind: "action", action: "file.openProject", label: "Open…" });
    if (actions.has("welcome.recentProjects")) list.push({ kind: "action", action: "welcome.recentProjects" });
    list.push({ kind: "separator" }, { kind: "action", action: "file.closeProject" });
    return list;
  }, [actions]);
  const label = worktree?.repo ?? name ?? "OpenIDEA";
  return (
    <>
      <BarButton
        ref={ref}
        variant="title"
        className={styles.widget}
        tooltip={tooltip}
        data-toolbar-icon-dropdown=""
        aria-label={[
          worktree ? tx`${label}, worktree` : label,
          background.length ? tx`${background.length} in background` : null,
        ]
          .filter(Boolean)
          .join(", ")}
        aria-haspopup={Popup ? "dialog" : "menu"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onContextMenu={(e) => {
          if (!location || !projectMenu) return;
          e.preventDefault();
          showContextMenu(e, projectMenu({ path: location, name: label }));
        }}
      >
        <span
          className={clsx(styles.avatar, remote && styles.avatarRemote)}
          aria-hidden="true"
          data-project-widget-icon=""
          data-remote-badge={remote ? "" : undefined}
          data-remote-kind={remote?.target.kind}
        >
          <ProjectAvatar name={label} root={location} />
          {remote && <RemoteProjectCorner kind={remote.target.kind} className={styles.remoteCorner} />}
        </span>
        <span className={styles.widgetText} data-toolbar-label="">
          {label}
        </span>
        {/* A worktree is said by its branch's name, work in the background by the status bar. */}
        <Icon name="chevron-down" size={flat ? 12 : 16} className={clsx(styles.chevron, toolbarGroupChevron)} />
      </BarButton>
      {Popup ? (
        open && <Slot component={Popup} anchor={ref} onClose={() => setOpen(false)} />
      ) : (
        <Menu open={open} onClose={() => setOpen(false)} anchor={ref} items={items} aria-label={tx("Project")} />
      )}
    </>
  );
}

const VCS_FALLBACK_ACTIONS = ["vcs.createRepository", "vcs.clone", "vcs.localHistory", "vcs.showLog"];

/** "Version Control ▾" shown while no VCS widget is contributed (project without a repository). */
export function VcsFallback({ flat = false }: { flat?: boolean }) {
  const tx = useTx();
  const gitOn = useGitEnabled();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const actions = useActions((s) => s.actions);
  const items = useMemo<MenuItem[]>(
    () => VCS_FALLBACK_ACTIONS.filter((id) => actions.has(id)).map((action) => ({ kind: "action", action })),
    [actions],
  );
  // Git integration off: no Version Control widget at all (Local History stays in Find Action).
  if (!gitOn || !items.length) return null;
  return (
    <>
      <BarButton
        ref={ref}
        variant="title"
        className={styles.widget}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.widgetText} data-toolbar-label="">
          <T>Version Control</T>
        </span>
        <Icon name="chevron-down" size={flat ? 12 : 16} className={clsx(styles.chevron, toolbarGroupChevron)} />
      </BarButton>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} items={items} aria-label={tx("Version Control")} />
    </>
  );
}

/**
 * Customize Main Toolbar ›: a checkbox per widget (and added action), then the
 * dialog and Restore Default. Also the title bar's context menu.
 */
export function customizeToolbarItems(
  shown: { left: string[]; center?: string[]; right: string[] },
  hidden: readonly string[],
  items: ReadonlyMap<string, TitleItemContribution>,
  toggle: (id: string) => void,
  reset: () => void,
): MenuItem[] {
  const entries = [
    ...shown.left,
    ...(shown.center ?? []),
    ...shown.right,
    ...hidden.filter((id) => !isActionEntry(id)),
  ].filter((id) => !isSeparatorEntry(id));
  return [
    ...entries.map<MenuItem>((id) => ({
      id: `toolbar.${id}`,
      label: widgetTitle(id, items),
      ...(isActionEntry(id) ? { verbatim: true } : {}),
      checked: !hidden.includes(id),
      run: () => toggle(id),
    })),
    { kind: "separator" },
    { kind: "action", action: "toolbar.customize", label: "Customize Toolbar…" },
    { id: "toolbar.reset", label: "Restore Default Toolbar", run: reset },
  ];
}

/**
 * IDEA's main toolbar gear: Run Anything, Project Structure, Settings, Plugins, mobile pairing, quick switches,
 * toolbar customization, updates. With `preview`, a theme under the pointer shows as in Quick Switch.
 */
export function gearMenuItems(
  themeId: string,
  keymapId: string,
  customKeymaps: string[],
  customize: MenuItem[] = [{ kind: "action", action: "toolbar.customize", label: "Customize Toolbar…" }],
  preview?: ThemePreview,
): MenuItem[] {
  const restore = preview && (() => preview.restore());
  return [
    { kind: "action", action: "runAnything.show" },
    { kind: "separator" },
    { kind: "action", action: "file.projectStructure" },
    { kind: "action", action: "file.settings" },
    { kind: "action", action: "plugins.settings" },
    { kind: "action", action: "mobile.pair" },
    { kind: "separator" },
    {
      id: "gear.theme",
      label: "Theme",
      submenu: [
        ...themeItems(themeId, preview),
        { kind: "separator" },
        { kind: "action", action: "settings.appearance" },
      ],
    },
    {
      id: "gear.keymap",
      label: "Keymap",
      onActive: restore,
      submenu: [
        ...keymapItems(keymapId, customKeymaps),
        { kind: "separator" },
        { kind: "action", action: "settings.keymap", label: "Configure Keymap…" },
      ],
    },
    { id: "gear.viewMode", label: "View Mode", onActive: restore, submenu: VIEW_MODE_ITEMS },
    { kind: "separator" },
    { id: "gear.customizeToolbar", label: "Customize Main Toolbar", onActive: restore, submenu: customize },
    { kind: "separator" },
    { kind: "action", action: "app.checkForUpdates" },
  ];
}

/** Toolbar entries and the customization menu, from the saved layout. */
function useToolbar() {
  const map = useContributions((s) => s.titleItems);
  const saved = useMainToolbarSettings();
  const actions = useActions((s) => s.actions);
  const shown = useMemo(() => {
    const { left, center, right } = resolveToolbar(saved, map.values());
    const shows = (id: string) =>
      isActionEntry(id) ? actions.has(entryAction(id)) : id === PROJECT_WIDGET || id === VCS_WIDGET || map.has(id);
    const settled = (entries: string[]) => {
      const visible = new Set(withoutLooseSeparators(entries, shows));
      return entries.filter((id) => !isSeparatorEntry(id) || visible.has(id));
    };
    return { left: settled(left), center: settled(center), right: settled(right) };
  }, [saved, map, actions]);
  const hidden = useMemo(() => editableToolbar(saved, map.values()).hidden, [saved, map]);
  const toggle = (id: string) => {
    const layout = editableToolbar(saved, map.values());
    const side = map.get(id)?.align ?? (id === SEARCH_ENTRY ? "right" : "left");
    void saveToolbar(toggleWidget(layout, id, side));
  };
  const menu = customizeToolbarItems(shown, hidden, map, toggle, () => void saveToolbar(null));
  return { map, shown, menu };
}

function GearButton({ customize }: { customize: MenuItem[] }) {
  const tx = useTx();
  const iconSize = useChromeIconSize();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const settings = useProject((s) => s.settings);
  useThemeOverride((s) => s.theme);
  useActions((s) => s.actions);
  const preset = useKeymap((s) => s.preset);
  const customs = settings?.customKeymaps;
  useContributedThemes((s) => s.themes);
  // One preview per opening: a theme shown from it goes away with the menu unless chosen.
  const preview = useMemo(() => (open ? themePreview() : undefined), [open]);
  const items = gearMenuItems(
    currentThemeChoice(),
    typeof settings?.keymap === "string" ? settings.keymap : preset,
    customs && typeof customs === "object" ? Object.keys(customs) : [],
    customize,
    preview,
  );
  const close = () => {
    setOpen(false);
    // A chosen theme runs right after the menu closes: let it choose first.
    queueMicrotask(() => preview?.end());
  };
  return (
    <>
      <IconButton
        ref={ref}
        icon="settings"
        title="IDE and Project Settings"
        iconSize={iconSize}
        className={styles.tool}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      />
      <Menu open={open} onClose={close} anchor={ref} items={items} aria-label={tx("IDE and Project Settings")} />
    </>
  );
}

/** One main toolbar entry: a built-in widget, a contributed one or an added action. */
function ToolbarEntry({
  id,
  items,
  flat,
}: {
  id: string;
  items: ReadonlyMap<string, TitleItemContribution>;
  flat: boolean;
}) {
  const actions = useActions((s) => s.actions);
  const iconSize = useChromeIconSize();
  const action = isActionEntry(id) ? actions.get(entryAction(id)) : undefined;
  const icon = useEntryIcon(useMainToolbarSettings()?.icons?.[id], action?.icon ?? NO_ICON);
  if (id === PROJECT_WIDGET) return <ProjectButton flat={flat} />;
  if (isSeparatorEntry(id))
    return <span className={styles.entrySeparator} role="separator" aria-orientation="vertical" />;
  const item = items.get(id);
  // An item that sits in a group is shown by that group.
  if (item) return item.group ? null : <TitleItem item={item} />;
  if (id === VCS_WIDGET) return <VcsFallback flat={flat} />;
  if (!action) return null;
  return (
    <div className={styles.tools}>
      <IconButton
        icon={icon}
        action={action.id}
        shortcut={shortcutLabel(action.id) ?? (action.id === "navigate.searchEverywhere" ? "⇧⇧" : undefined)}
        iconSize={iconSize}
        className={styles.tool}
        onMouseDown={keepFocusOnPress}
      />
    </div>
  );
}

/** IDEA's compact header: the window title in the middle of a 30px bar. */
function CompactTitle({ title }: { title?: string }) {
  const documentTitle = useDocumentTitle();
  return (
    <span className={styles.compactTitle} {...windowDragRegion} data-toolbar-spacer="">
      {title ?? documentTitle}
    </span>
  );
}

/**
 * 40px main toolbar. macOS: native traffic lights overlay its left edge.
 * Windows and Linux: the window is frameless, so the bar carries IDEA's main menu (☰) and
 * the caption buttons. `dialog`: a dialog window's bar (Settings), close button only; with
 * `maximize` (the diff window) also the maximize button.
 * `lightEdit`: a LightEdit window's bar, its title and the menu but no toolbar widgets.
 * `compact`: IDEA's compact header (Distraction Free, Presentation Mode, View › Appearance › Toolbar off).
 * `bare`: the window frame only.
 */
export function TitleBar({
  minimal = false,
  bare = false,
  compact = false,
  dialog = false,
  maximize = false,
  lightEdit = false,
  title,
  tools,
}: {
  minimal?: boolean;
  bare?: boolean;
  compact?: boolean;
  dialog?: boolean;
  /** A dialog window that can maximize (the diff window): its caption row gains the maximize button. */
  maximize?: boolean;
  lightEdit?: boolean;
  title?: string;
  /** Icon buttons at the end of a `minimal` bar that lies on the window's frame (Welcome). */
  tools?: ReactNode;
}) {
  const overlay = usePlatform((s) => s.overlayTitleBar);
  const frameless = usePlatform((s) => s.framelessTitleBar);
  const showMainMenu = frameless || isWebMode();
  const windowButtons = usePlatform((s) => s.windowButtons);
  const { map, shown, menu } = useToolbar();
  const factory = useWorkPlaces((s) => s.factory);
  const tx = useTx();
  const [menuExpanded, setMenuExpanded] = useState(false);
  const separateMenu = useProject((s) => s.settings?.appearance?.mainMenuStyle === "toolbar");
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useNativeTitlebar(bar);
  const toolbar = !minimal && !lightEdit && !compact && !bare;
  useToolbarLabelWidth(toolbar ? bar : null, true);
  const centered = toolbar && !menuExpanded && !minimal && shown.center.length > 0;
  useToolbarCenter(bar, centered);
  useProjectGradientAnchor(bar, toolbar);
  // Main menu › Separate toolbar: the menu row is the window's header, above the toolbar, and
  // carries the caption buttons.
  const menuRow = showMainMenu && !minimal && separateMenu && !bare && !compact;
  const captionsAtLeft = frameless && captionButtons(windowButtons, "left", dialog).length > 0;
  const captionsAtRight = frameless && captionButtons(windowButtons, "right", dialog).length > 0;
  const className = clsx(
    styles.bar,
    factory && styles.factory,
    overlay && styles.overlay,
    frameless && styles.frameless,
    !menuRow && captionsAtLeft && styles.captionsAtLeft,
    frameless && (menuRow || !captionsAtRight) && styles.noCaptionsAtRight,
  );
  // Where the title bar carries the main menu (Windows, Linux, web) it stays, or nothing
  // would lead back out of Distraction Free Mode or bring the toolbar back.
  if (bare || compact)
    return (
      <header
        ref={setBar}
        className={clsx(className, compact && styles.compactHeader)}
        {...windowDragRegion}
        data-titlebar={compact ? "compact" : "bare"}
      >
        {frameless && <WindowControls side="left" />}
        {showMainMenu && <MainMenu />}
        {compact ? (
          <CompactTitle title={title} />
        ) : (
          frameless && <div className={styles.drag} {...windowDragRegion} data-toolbar-spacer="" />
        )}
        {frameless && <WindowControls side="right" />}
      </header>
    );
  const entry = (id: string) => <ToolbarEntry key={id} id={id} items={map} flat={factory} />;
  const runLead = [...map.values()].filter((i) => i.group === RUN_LEAD_GROUP).sort((a, b) => a.priority - b.priority);
  // The project, its branch and a merge in progress read as one thing: the Checkout group. Where
  // Build and Run work stands before them, after what else runs.
  const entries = (ids: readonly string[]) => {
    const out: ReactNode[] = [];
    for (let i = 0; i < ids.length; i++) {
      const kind = [CHECKOUT, BUILD_AND_RUN].find((set) => set.has(ids[i]!));
      if (!kind) {
        out.push(entry(ids[i]!));
        continue;
      }
      const run: string[] = [];
      while (i < ids.length && kind.has(ids[i]!)) run.push(ids[i++]!);
      i--;
      if (kind === BUILD_AND_RUN) {
        const parts = [
          ...(run.includes(RUN_WIDGET) ? runLead.map((item) => <TitleItem key={item.id} item={item} />) : []),
          ...run.map(entry),
        ];
        if (!factory) out.push(...parts);
        else
          out.push(
            <div key={`run:${run[0]}`} role="toolbar" aria-label={tx("Build and run")} className={styles.buildAndRun}>
              {parts}
            </div>,
          );
        continue;
      }
      out.push(
        <ToolbarGroup key={`checkout:${run[0]}`} aria-label="Checkout" className={styles.checkout} flat={factory}>
          {run.map((id, n) => (
            <Fragment key={id}>
              {n > 0 && !factory && <ToolbarGroupDivider />}
              {entry(id)}
              {id === PROJECT_WIDGET && <PlaceRepositoryName />}
            </Fragment>
          ))}
        </ToolbarGroup>,
      );
    }
    return out;
  };
  const header = (
    <header
      ref={setBar}
      className={clsx(
        className,
        minimal && styles.minimal,
        minimal && tools && styles.onFrame,
        dialog && styles.dialogBar,
      )}
      {...windowDragRegion}
      onContextMenu={(e) => {
        if (!toolbar || e.defaultPrevented) return;
        e.preventDefault();
        showContextMenu(e, menu);
      }}
    >
      {frameless && !menuRow && <WindowControls side="left" dialog={dialog} maximize={maximize} />}
      {showMainMenu && !minimal && !separateMenu && <MainMenu onExpandedChange={setMenuExpanded} />}
      {title && (
        <span className={styles.windowTitle} {...windowDragRegion}>
          {typeof title === "string" ? <T>{title}</T> : title}
        </span>
      )}
      {toolbar && !menuExpanded && entries(shown.left)}
      <div
        className={styles.drag}
        {...windowDragRegion}
        data-toolbar-spacer=""
        data-toolbar-center-spacer={centered ? "" : undefined}
      />
      {centered && (
        <>
          <div className={styles.centerGroup} data-toolbar-center="">
            {entries(shown.center)}
          </div>
          <div className={styles.drag} {...windowDragRegion} data-toolbar-spacer="" />
        </>
      )}
      {minimal && tools && <div className={styles.tools}>{tools}</div>}
      {!minimal && (
        <>
          {toolbar && !menuExpanded && entries(shown.right)}
          {toolbar && !menuExpanded && <ContributedToolbar slot="mainToolbar" />}
          {!menuExpanded && (
            <div className={styles.tools}>
              <GearButton customize={menu} />
            </div>
          )}
        </>
      )}
      {frameless && !menuRow && <WindowControls side="right" dialog={dialog} maximize={maximize} />}
    </header>
  );
  if (!menuRow) return header;
  return (
    <>
      <div
        className={clsx(
          styles.menuRow,
          captionsAtLeft && styles.menuRowCaptionsAtLeft,
          captionsAtRight && styles.menuRowCaptionsAtRight,
        )}
        {...windowDragRegion}
        data-titlebar="menu"
      >
        {frameless && <WindowControls side="left" dialog={dialog} maximize={maximize} />}
        <MainMenu row />
        <div className={styles.drag} {...windowDragRegion} />
        {frameless && <WindowControls side="right" dialog={dialog} maximize={maximize} />}
      </div>
      {header}
    </>
  );
}
