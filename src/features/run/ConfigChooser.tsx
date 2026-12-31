import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useFormFactor } from "@/platform/formFactor";
import { shortcutLabel } from "@/platform/keymap";
import {
  HighlightedText,
  Icon,
  IconButton,
  List,
  Menu,
  PickerPopup,
  SearchField,
  firstSelectable,
  fuzzyMatch,
  fuzzyMatchHit,
  listNavigate,
  T,
  type MenuItem,
} from "@/ui";
import { useRowHeight } from "@/ui/density";
import type { RunConfig } from "@/platform/ipc";
import { useWorkflowSettings } from "@/platform/workflowSettings";
import {
  placeItems,
  runExecutors,
  useRunExecutors,
  useWorkPlace,
  useWorkPlaces,
  type PlaceItem,
  type WorkPlace,
} from "@/workbench/contributions";
import { useProject } from "@/platform/project";
import { commandLine, configIcon, groupConfigs, moduleSuffixes } from "./configs";
import { configFolder } from "./configRoot";
import { appUrlOf } from "./webApp";
import {
  cmakeChooserConfigs,
  cmakeConfigName,
  cmakeDebugUnavailable,
  isCMakeCTest,
  isCMakeProjectConfig,
} from "./cmake";
import { targetName } from "./remote";
import {
  canDeleteConfig,
  CURRENT_FILE,
  debugSession,
  deleteConfig,
  MAX_RECENT,
  saveTemporary,
  selectConfig,
  startRun,
  toggleAllConfigurations,
  toggleGroupCollapsed,
  togglePinned,
  useRun,
} from "./store";
import { executorRefusal } from "./executors";
import { useHostRuns } from "./places";
import { placeOfProcess, showOutput, useRunProcesses, type RunProcess } from "./processes";
import { putOnTop, shownKey, useShownRun } from "./top";
import { matchesRun, placedRuns, useWaitingStarts, type PlacedRun } from "./placed";
import { placedMenu, PlacedRuns } from "./PlacedRuns";
import { ProcessRow, processMenu, useMinuteClock } from "./ProcessRow";
import controlStyles from "./RunControl.module.css";
import styles from "./Run.module.css";
import { tx } from "@/platform/i18n";
import { confirm } from "@/workbench/messages";
import { chooserClosed } from "./chooserClosed";

type Row =
  /** A labelled group (collapsible when `group` is set), or a thin separator when `label` is empty. */
  | {
      type: "section";
      key: string;
      label: string;
      /** The collapsible group's id (a kind, or "pinned" / "recent"); present only without a search. */
      group?: string;
      collapsed?: boolean;
      count?: number;
    }
  | { type: "running"; key: string; count: number }
  | { type: "process"; key: string; process: RunProcess }
  /** With a factory: a run of any place, or a start that waits (drawn above the list). */
  | { type: "run"; key: string; run: PlacedRun }
  /** With a factory: what can be started in this place only. */
  | { type: "item"; key: string; item: PlaceItem }
  | { type: "nothing"; key: string }
  | { type: "config"; key: string; config: RunConfig; indices: number[] | null }
  | { type: "all"; key: string; count: number; expanded: boolean }
  | { type: "edit"; key: string }
  | { type: "current"; key: string; indices: number[] | null }
  | { type: "save"; key: string; config: RunConfig };

const ROW = 24;
const PLACED_ROW = 26;
const SEPARATOR = 9;
const CURRENT_FILE_LABEL = "Current File";
const MIN_WIDTH = 400;
const MAX_WIDTH = 500;
// Space beside a name for the icon, metadata, inline actions and list insets.
const ROW_CHROME_WIDTH = 160;

export function buildRows(
  configs: readonly RunConfig[],
  query: string,
  selected?: RunConfig | null,
  temporary: readonly string[] = [],
  pinned: readonly string[] = [],
  recent: readonly string[] = [],
  allExpanded = false,
  collapsedGroups: readonly string[] = [],
  /** Configurations listed as running processes instead. */
  running: ReadonlySet<string> = new Set(),
): Row[] {
  const rows: Row[] = [];
  const cmake = configs.some(isCMakeProjectConfig);
  if (cmake) configs = cmakeChooserConfigs(configs);
  // IDEA: "Save '<name>' Configuration" first while a temporary configuration is selected.
  if (!query && selected && temporary.includes(selected.id)) rows.push({ type: "save", key: "save", config: selected });
  const matching = (list: readonly RunConfig[]) =>
    list
      .filter((c) => !running.has(c.id))
      .map((c) => {
        const hit = query ? fuzzyMatchHit(cmakeConfigName(c), query) : { indices: [], layout: false };
        return { c, indices: hit ? hit.indices : null, layout: hit?.layout ?? false };
      })
      .filter((x) => !query || x.indices)
      .sort((a, b) => Number(a.layout) - Number(b.layout));
  const pushGroup = (label: string | null, key: string, list: readonly RunConfig[], prefix = "c", group?: string) => {
    const matched = matching(list);
    if (matched.length === 0) return;
    // A collapsible group hides its rows while folded; a search ignores the folding, so it still finds them.
    const collapsible = label !== null && group !== undefined && !query;
    const collapsed = collapsible && collapsedGroups.includes(group);
    // Section keys get their own namespace: a configuration's id can equal its type ("phpunit").
    if (label !== null)
      rows.push({
        type: "section",
        key: `section:${key}`,
        label,
        ...(collapsible ? { group, collapsed, count: matched.length } : {}),
      });
    if (!collapsed)
      for (const { c, indices } of matched) rows.push({ type: "config", key: `${prefix}:${c.id}`, config: c, indices });
  };
  // IDEA: pinned configurations come first, in the order they were pinned.
  const pinnedConfigs = pinned.flatMap((id) => configs.find((c) => c.id === id) ?? []);
  pushGroup(tx("Pinned"), "s:pinned", pinnedConfigs, "c", "pinned");
  // Then the ones started last, newest first.
  const recentConfigs = recent.flatMap((id) => configs.find((c) => c.id === id && !pinned.includes(id)) ?? []);
  pushGroup(cmake ? tx("Recent Configurations") : tx("Recent"), "s:recent", recentConfigs, "c", "recent");
  const rest = configs.filter((c) => !pinnedConfigs.includes(c) && !recentConfigs.includes(c));
  // IDEA: once there are pinned or recent configurations, the others fold under "All Configurations"
  // (collapsed by default). Expanded, it lists every configuration by type; a search finds the folded ones.
  const listedCount = configs.filter((c) => !running.has(c.id)).length;
  const folded = (pinnedConfigs.length > 0 || recentConfigs.length > 0) && configs.length >= MAX_RECENT;
  if (cmake) {
    if (!query && listedCount) {
      if (rows.length) rows.push({ type: "section", key: "sep:all", label: "" });
      rows.push({ type: "all", key: "all", count: listedCount, expanded: allExpanded });
    }
    if (query || allExpanded) {
      const listed = query ? rest : configs;
      const targets = listed.filter(isCMakeProjectConfig);
      const regular = targets.filter((c) => !c.isTest && !isCMakeCTest(c));
      regular.sort(
        (a, b) => Number(b.params?.cmakeTargetKind === "UTILITY") - Number(a.params?.cmakeTargetKind === "UTILITY"),
      );
      pushGroup(null, "a:targets", regular, "a");
      pushGroup(rows.length && !query ? "" : null, "a:ctest", targets.filter(isCMakeCTest), "a");
      pushGroup(
        rows.length && !query ? "" : null,
        "a:tests",
        targets.filter((c) => c.isTest && !isCMakeCTest(c)),
        "a",
      );
      for (const group of groupConfigs(listed.filter((c) => !isCMakeProjectConfig(c))))
        pushGroup(group.label, `a:${group.kind}`, group.configs, "a", `kind:${group.kind}`);
    }
  } else if (folded && !query) {
    if (listedCount) rows.push({ type: "all", key: "all", count: listedCount, expanded: allExpanded });
    if (allExpanded)
      for (const group of groupConfigs(configs))
        pushGroup(group.label, `a:${group.kind}`, group.configs, "a", `kind:${group.kind}`);
  } else {
    for (const group of groupConfigs(rest))
      pushGroup(group.label, `s:${group.kind}`, group.configs, "c", `kind:${group.kind}`);
  }
  // IDEA: the permanent "Current File" entry (runs the active file's context) follows the configurations.
  const currentIndices = query ? (fuzzyMatchHit(CURRENT_FILE_LABEL, query)?.indices ?? null) : null;
  if ((!cmake || configs.some((c) => !isCMakeProjectConfig(c))) && (!query || currentIndices)) {
    if (rows.length) rows.push({ type: "section", key: "sep:current", label: "" });
    rows.push({ type: "current", key: "current", indices: currentIndices });
  }
  if (rows.length) rows.push({ type: "section", key: "sep:edit", label: "" });
  rows.push({ type: "edit", key: "edit" });
  return rows;
}

/** "Running · 2" and the processes whose name matches, above the configurations. */
export function processRows(processes: readonly RunProcess[], query: string): Row[] {
  const matched = processes.filter((p) => !query || fuzzyMatch(p.name, query));
  if (matched.length === 0) return [];
  return [
    { type: "running", key: "s:running", count: matched.length },
    ...matched.map((process): Row => ({ type: "process", key: process.key, process })),
    { type: "section", key: "sep:running", label: "" },
  ];
}

/**
 * With a factory: "Start in ORD-733" over the configurations, and "Only in ORD-733" over what that task
 * brings. A few configurations are one short list; more keep Pinned, Recent and All Configurations.
 */
function placedRows(
  rows: readonly Row[],
  { short, place, query, found }: { short: boolean; place: WorkPlace; query: string; found: boolean },
): Row[] {
  const last = rows.at(-1)!;
  const isLine = (r: Row) => r.type === "section" && !r.label;
  const start = rows.slice(0, -1).filter((r) => !short || r.type !== "section");
  while (start.length && isLine(start.at(-1)!)) start.pop();
  const items = place.isProject ? [] : placeItems(place).filter((i) => !query || fuzzyMatch(i.label, query));
  const shown: Row[] = [];
  if (start.length) shown.push({ type: "section", key: "section:start", label: tx`Start in ${place.ref}` }, ...start);
  if (items.length)
    shown.push(
      { type: "section", key: "section:only", label: tx`Only in ${place.ref}` },
      ...items.map((item): Row => ({ type: "item", key: `item:${item.id}`, item })),
    );
  if (!shown.length && !found) shown.push({ type: "nothing", key: "nothing" });
  if (shown.length) shown.push({ type: "section", key: "sep:edit", label: "" });
  return [...shown, last];
}

/** A row of something that runs already, or waits to start. */
const isLiveRow = (r: Row | undefined) => r?.type === "run" || r?.type === "process";

const runningTitle = (count: number) => tx`Running · ${count}`;

const heightOf = (r: Row, rowHeight: number) => (r.type === "section" && !r.label ? SEPARATOR : rowHeight);

function anchorElement(): Element | { x: number; y: number } {
  return document.querySelector("[data-run-control]") ?? { x: Math.round(window.innerWidth / 2) - 150, y: 40 };
}

function chooserWidth(names: readonly string[], anchor: ReturnType<typeof anchorElement>): number {
  const ownerWidth = anchor instanceof Element ? Math.ceil(anchor.getBoundingClientRect().width) : 0;
  const context = document.createElement("canvas").getContext("2d");
  let nameWidth = 0;
  if (context) {
    const { fontSize, fontFamily } = getComputedStyle(document.body);
    context.font = `500 ${fontSize} ${fontFamily}`;
    nameWidth = names.reduce((widest, name) => Math.max(widest, context.measureText(name).width), 0);
  }
  return Math.min(
    Math.max(MAX_WIDTH, ownerWidth),
    Math.max(MIN_WIDTH, ownerWidth, Math.ceil(nameWidth) + ROW_CHROME_WIDTH),
  );
}

/** Run/Debug configuration chooser popup (⌃⌥R), anchored to the title bar widget. */
/** Deletes a configuration from the chooser once the user confirms, as IDEA's popup asks first. */
async function askDeleteConfig(config: RunConfig) {
  const ok = await confirm({
    title: "Confirmation",
    message: tx`Are you sure you want to delete ${config.name}?`,
    ok: "Delete",
  });
  if (ok) await deleteConfig(config.id);
}

export function ConfigChooserOverlay() {
  const open = useRun((s) => s.chooserOpen);
  if (!open) return null;
  return <ConfigChooser />;
}

/**
 * Numeric mnemonics (IDEA: 1–9 run the Nth configuration while the search is empty), for the
 * configurations above "All Configurations".
 */
export function mnemonics(rows: readonly Row[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.type === "all") break;
    if (r.type !== "config") continue;
    if (out.size >= 9) break;
    out.set(r.key, out.size + 1);
  }
  return out;
}

function ConfigChooser() {
  const mode = useRun((s) => s.chooserMode);
  const phone = useFormFactor((s) => s.formFactor === "phone");
  const place = useWorkPlace();
  // Without a factory there is one place, and the chooser is what it always was.
  const placed = useWorkPlaces((s) => s.factory) && place !== null;
  const places = useWorkPlaces((s) => s.places);
  const rowHeight = useRowHeight(phone ? 32 : placed ? PLACED_ROW : ROW);
  const configs = useRun((s) => s.configs);
  const project = useProject((s) => s.project);
  const selectedId = useRun((s) => s.selectedId);
  const temporary = useRun((s) => s.temporary);
  const pinned = useRun((s) => s.pinned);
  const recent = useRun((s) => s.recent);
  const allExpanded = useRun((s) => s.allExpanded);
  const collapsedGroups = useRun((s) => s.collapsedGroups);
  const runTargets = useWorkflowSettings((s) => s.runTargets);
  const executors = useRunExecutors((s) => s.executors);
  const processes = useRunProcesses();
  const shown = useShownRun();
  const shownId = shown.id;
  const onTop = shownKey(processes, shown);
  const atRuns = useRun((s) => s.chooserAtRuns);
  const runPlace = useRun((s) => s.place);
  // "Start in …" is about the open tab's place; what the title bar shows may run in another one.
  const chosenId = placed && shown.place !== runPlace ? selectedId : shownId;
  const hosts = useHostRuns((s) => s.runs);
  const now = useMinuteClock();
  const [query, setQuery] = useState("");
  const waiting = useWaitingStarts(placed, place);
  const runs = placed
    ? placedRuns(processes, waiting?.starts ?? [], places, place, hosts).filter((r) => matchesRun(r, query))
    : [];
  const short =
    placed && !pinned.length && cmakeChooserConfigs(configs).length < MAX_RECENT && !configs.some(isCMakeProjectConfig);
  // A running configuration is its process; one that allows several instances can still start another.
  const runningIds = configs
    .filter((c) => !placed && !c.allowParallel && processes.some((p) => p.configId === c.id))
    .map((c) => c.id)
    .join("\n");
  const configRows = useMemo(
    () =>
      buildRows(
        configs,
        query,
        configs.find((c) => c.id === selectedId),
        temporary,
        pinned,
        short ? [] : recent,
        allExpanded,
        short ? [] : collapsedGroups,
        new Set(runningIds.split("\n")),
      ),
    [configs, query, selectedId, temporary, pinned, recent, allExpanded, collapsedGroups, runningIds, short],
  );
  const listed = placed
    ? placedRows(configRows, { short, place, query, found: runs.length > 0 })
    : [...processRows(processes, query), ...configRows];
  // The runs have rows of their own above the list; the keyboard goes through both.
  const rows: Row[] = [...runs.map((run): Row => ({ type: "run", key: run.key, run })), ...listed];
  const isSection = (r: Row) => r.type === "section" || r.type === "running" || r.type === "nothing";
  const [active, setActiveRow] = useState(() => {
    if (atRuns && runs[0]) return { index: 0, key: runs[0].key };
    const index = rows.findIndex(
      (r) =>
        (r.type === "config" && r.config.id === (placed ? chosenId : selectedId)) ||
        (r.type === "run" && r.key === onTop) ||
        (r.type === "process" && r.key === onTop) ||
        (r.type === "current" && selectedId === CURRENT_FILE),
    );
    return { index, key: rows[index]?.key ?? null };
  });
  const setActive = (index: number) => setActiveRow({ index, key: rows[index]?.key ?? null });
  // The configuration whose actions menu (⋮) is open.
  const [menu, setMenu] = useState<{ name: string; anchor: Element; items: MenuItem[] } | null>(null);
  const [anchor] = useState(anchorElement);
  const suffix = useMemo(() => moduleSuffixes(configs), [configs]);
  const width = useMemo(
    () =>
      chooserWidth(
        cmakeChooserConfigs(configs).map((c) => c.name + suffix(c)),
        anchor,
      ),
    [configs, suffix, anchor],
  );
  // Runs of other places come and go while the chooser is open: the row stays the same one.
  const kept = placed && active.key !== null ? rows.findIndex((r) => r.key === active.key) : -1;
  const at = kept < 0 ? active.index : kept;
  const close = () => {
    chooserClosed();
    useRun.setState({ chooserOpen: false });
  };
  // Negative: the first row that can be selected (on opening without a visible selection, after a search).
  const clamped = at < 0 ? firstSelectable(rows, isSection) : Math.min(at, rows.length - 1);
  const numbers = useMemo(
    () => (mode === "select" || query ? new Map<string, number>() : mnemonics(configRows)),
    [mode, query, configRows],
  );
  // IDEA: holding Shift switches to the alternative executor (Run ⇄ Debug) and updates the caption.
  const [shift, setShift] = useState(false);
  useEffect(() => {
    const track = (e: globalThis.KeyboardEvent) => setShift(e.shiftKey);
    const reset = () => setShift(false);
    window.addEventListener("keydown", track, true);
    window.addEventListener("keyup", track, true);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", track, true);
      window.removeEventListener("keyup", track, true);
      window.removeEventListener("blur", reset);
    };
  }, []);
  const other = mode === "run" ? "debug" : "run";
  /** What Enter or a click does with a row. What runs is only shown: starting it again has to be asked for. */
  const plain = (row: Row | undefined, shifted = shift) =>
    mode === "select" ? "select" : shifted ? other : isLiveRow(row) ? "select" : mode;

  const activate = (row: Row | undefined, how: "select" | "run" | "debug" | "edit" = plain(row)) => {
    if (!row) return;
    if (row.type === "all") {
      toggleAllConfigurations();
      return;
    }
    if (row.type === "config" && how === "debug" && cmakeDebugUnavailable(row.config)) return;
    close();
    if (row.type === "edit") {
      void executeAction("run.editConfigs");
      return;
    }
    if (row.type === "save") {
      void saveTemporary(row.config.id);
      return;
    }
    if (row.type === "item") {
      row.item.run();
      return;
    }
    if (row.type === "run") {
      activateRun(row.run, how);
      return;
    }
    if (row.type === "current") {
      selectConfig(CURRENT_FILE);
      if (how === "run" || how === "debug")
        void executeAction(how === "run" ? "run.runContext" : "run.debugContext", CURRENT_FILE).then(() =>
          selectConfig(CURRENT_FILE),
        );
      return;
    }
    if (row.type === "process") {
      const { configId, session, away, rerun } = row.process;
      const known = configId !== null && configs.some((c) => c.id === configId);
      // A running one comes to the top as it is, without restarting; the selection stays for the next run.
      if (known) putOnTop(configId, { run: row.process.key });
      if (how === "edit" && known) void executeAction("run.editConfigs", configId);
      else if (how === "run") rerun?.();
      else if (how === "debug" && known) void executeAction("run.debug");
      // Nothing to select (a command an agent ran): its output is what there is to see.
      else if (!known && (session || away !== undefined)) showOutput(row.process);
      return;
    }
    if (row.type !== "config") return;
    selectConfig(row.config.id);
    if (how === "edit") void executeAction("run.editConfigs", row.config.id);
    // The title bar's Run starts it in the place the window works in.
    if (how === "run") void (placed ? executeAction("run.run", "widget") : startRun(row.config));
    if (how === "debug") void executeAction("run.debug");
  };

  /** A run comes to the title bar with its console; the selection stays for the next start. */
  const activateRun = (run: PlacedRun, how: "select" | "run" | "debug" | "edit") => {
    const { process, configId } = run;
    if (run.waits || !process) {
      void executeAction("factory.limits.open");
      return;
    }
    const known = configId !== null && configs.some((c) => c.id === configId);
    // Stop in the title bar is about the run that was clicked, whatever else runs of its configuration.
    if (known) putOnTop(configId, { at: placeOfProcess(process), run: process.key });
    if (how === "edit" && known) void executeAction("run.editConfigs", configId);
    else if (how === "run") process.rerun?.();
    else if (how === "debug" && process.session) debugSession(process.session.id);
    else showOutput(process);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const row = rows[clamped];
    const input = () => e.target as HTMLInputElement;
    if (e.key === "Enter") {
      e.preventDefault();
      // The widget (select mode) keeps Shift+Enter = Debug and Alt/⌘+Enter = Run.
      const asked = e.shiftKey ? "debug" : e.altKey || e.metaKey ? "run" : "select";
      activate(row, mode === "select" ? asked : plain(row, e.shiftKey));
      return;
    }
    // IDEA: → opens the configuration's actions, as its ⋮ button does.
    if (
      e.key === "ArrowRight" &&
      (row?.type === "config" || row?.type === "process" || row?.type === "run") &&
      input().selectionStart === query.length
    ) {
      const anchor = document.querySelector("[data-lead] [data-chooser-more]")?.closest("[role='option']");
      if (anchor) {
        e.preventDefault();
        if (row.type === "config") openMenu(row.config, anchor);
        else if (row.type === "run") openRunMenu(row.run, anchor);
        else openProcessMenu(row.process, anchor);
        return;
      }
    }
    if (e.key === "F4" && (row?.type === "config" || row?.type === "process" || row?.type === "run")) {
      e.preventDefault();
      activate(row, "edit");
      return;
    }
    if (
      e.key === "Delete" &&
      row?.type === "config" &&
      canDeleteConfig(row.config.id) &&
      input().selectionStart === query.length &&
      input().selectionEnd === query.length
    ) {
      e.preventDefault();
      void askDeleteConfig(row.config);
      return;
    }
    if (numbers.size && !e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$|^Numpad[1-9]$/.test(e.code)) {
      const n = Number(e.code.slice(-1));
      const target = rows.find((r) => numbers.get(r.key) === n);
      if (target) {
        e.preventDefault();
        activate(target, plain(target, e.shiftKey));
        return;
      }
    }
    const next = listNavigate(e.key, { items: rows, active: clamped, isSection, wrap: true });
    if (next !== null) {
      e.preventDefault();
      setActive(next);
    }
  };

  const executor = plain(rows[clamped]);
  const height = Math.min(
    listed.reduce((sum, r) => sum + heightOf(r, rowHeight), 0),
    (configs.some(isCMakeProjectConfig) ? 26 : 14) * rowHeight,
  );

  const pinItem = (c: RunConfig): MenuItem => ({
    label: pinned.includes(c.id) ? "Unpin" : "Pin",
    icon: "pin",
    run: () => togglePinned(c.id),
  });
  // IDEA: a configuration's submenu lists its executors, then Edit and Pin.
  const menuItems = (c: RunConfig): MenuItem[] => {
    const row: Row = { type: "config", key: `c:${c.id}`, config: c, indices: null };
    return [
      { label: "Run", icon: "run", run: () => activate(row, "run") },
      ...(cmakeDebugUnavailable(c) ? [] : [{ label: "Debug", icon: "debug", run: () => activate(row, "debug") }]),
      // Run with Coverage, Profile…: their actions run the selected configuration.
      ...runExecutors(executors)
        .filter((e) => e.supports(c))
        .map((e): MenuItem => {
          const label = e.label(c.name);
          const refusal = placed ? executorRefusal(label, c, runPlace) : null;
          return {
            label,
            verbatim: true,
            icon: e.icon,
            disabled: refusal !== null,
            why: refusal ?? undefined,
            run: () => {
              close();
              selectConfig(c.id);
              void executeAction(e.action);
            },
          };
        }),
      { kind: "header", label: "Configuration" },
      { label: "Edit…", icon: "edit", run: () => activate(row, "edit") },
      pinItem(c),
      ...(canDeleteConfig(c.id) ? [{ label: "Delete", danger: true, run: () => void askDeleteConfig(c) }] : []),
    ];
  };
  const openMenu = (c: RunConfig, at: Element) =>
    setMenu({ name: cmakeConfigName(c), anchor: at, items: menuItems(c) });
  const openProcessMenu = (p: RunProcess, at: Element) => {
    const config = configs.find((c) => c.id === p.configId);
    const row: Row = { type: "process", key: p.key, process: p };
    const items = processMenu(p, config, close, [
      { label: "Edit…", icon: "edit", run: () => activate(row, "edit") },
      ...(config ? [pinItem(config)] : []),
    ]);
    if (items.length) setMenu({ name: p.name, anchor: at, items });
  };
  const openRunMenu = (run: PlacedRun, at: Element) => {
    const config = configs.find((c) => c.id === run.configId);
    const items = placedMenu(
      run,
      config,
      close,
      config
        ? [
            {
              label: "Edit…",
              icon: "edit",
              run: () => {
                close();
                void executeAction("run.editConfigs", config.id);
              },
            },
            pinItem(config),
          ]
        : [],
    );
    if (items.length) setMenu({ name: run.ref ? `${run.name} · ${run.ref}` : run.name, anchor: at, items });
  };
  const chosen = (id: string): ReactNode =>
    placed && id === chosenId ? (
      <>
        <Icon name="check" size={14} label={tx("Chosen")} className={styles.chooserCheck} />
        <span className={styles.chooserPush} />
      </>
    ) : null;
  const more = (c: RunConfig) => (
    <IconButton
      icon="more"
      size="small"
      iconSize={13}
      title={tx("More Actions")}
      data-chooser-more=""
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation();
        // On the row, like IDEA's submenus: the button goes away when the pointer leaves the row.
        openMenu(c, e.currentTarget.closest("[role='option']") ?? e.currentTarget);
      }}
    />
  );

  return (
    <PickerPopup
      open
      anchor={anchor}
      onClose={close}
      placement="bottom-end"
      aria-label="Run/Debug Configurations"
      className={clsx(styles.chooser, placed && styles.placed)}
      style={placed ? { maxWidth: "calc(100vw - 16px)", maxHeight: "calc(100vh - 80px)" } : { width }}
      trapFocus
    >
      {mode !== "select" && (
        <div className={styles.chooserCaption}>
          <T>{executor === "select" ? "Show" : executor === "debug" ? "Debug" : "Run"}</T>
        </div>
      )}
      <div className={styles.chooserSearch}>
        <SearchField
          value={query}
          onChange={(v) => {
            setQuery(v);
            setActive(-1);
          }}
          placeholder={placed ? "Search configurations and runs" : "Search configurations"}
          aria-label={placed ? "Search configurations and runs" : "Search configurations"}
          data-autofocus=""
          onKeyDown={onKeyDown}
          variant="bare"
        />
        <IconButton action="run.reloadConfigs" icon="refresh" size="small" />
      </div>
      {runs.length > 0 && (
        <PlacedRuns
          runs={runs}
          why={waiting?.why ?? null}
          now={now}
          shownKey={onTop}
          active={clamped < runs.length ? clamped : -1}
          settled={waiting !== null}
          onActive={setActive}
          onActivate={(run) => activate({ type: "run", key: run.key, run })}
          onMore={openRunMenu}
          onClose={close}
        />
      )}
      {runs.length > 0 && <div className={styles.chooserLine} role="separator" />}
      <div className={styles.chooserViewport} style={{ height }}>
        <List<Row>
          aria-label="Configurations"
          className={styles.chooserList}
          items={listed}
          getKey={(r) => r.key}
          isSection={isSection}
          sectionHeightOf={(r) => (r.type === "section" && !r.label ? SEPARATOR : undefined)}
          renderSection={(r) =>
            r.type === "nothing" ? (
              <T>Nothing has this name</T>
            ) : r.type === "running" ? (
              <span className={controlStyles.running}>
                <span>{runningTitle(r.count)}</span>
                {r.count > 1 && (
                  <button
                    type="button"
                    className={controlStyles.stopAll}
                    onClick={(e) => {
                      e.stopPropagation();
                      for (const row of rows) if (row.type === "process") row.process.stop();
                    }}
                  >
                    <T>Stop All</T>
                  </button>
                )}
              </span>
            ) : r.type === "section" && r.label ? (
              r.group ? (
                <button
                  type="button"
                  className={clsx(styles.chooserRow, styles.chooserGroup)}
                  aria-expanded={!r.collapsed}
                  title={r.collapsed ? tx`Expand ${r.label}` : tx`Collapse ${r.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (r.group) toggleGroupCollapsed(r.group);
                  }}
                >
                  <Icon name={r.collapsed ? "chevron-right" : "chevron-down"} size={13} />
                  <span className={styles.chooserName}>
                    <T>{r.label}</T>
                    <span className={styles.chooserCount}>{r.count}</span>
                  </span>
                </button>
              ) : (
                <T>{r.label}</T>
              )
            ) : (
              <span className={styles.chooserSeparator} role="separator" />
            )
          }
          activeIndex={clamped - runs.length}
          onActiveChange={(i) => setActive(i + runs.length)}
          focusable={false}
          hoverSelects={!phone}
          rowHeight={rowHeight}
          onActivate={(r) => activate(r)}
          renderItem={(r, { active: isActive }) => {
            if (r.type === "process") {
              const { process } = r;
              return (
                <ProcessRow
                  process={process}
                  now={now}
                  selected={process.key === onTop}
                  onClose={close}
                  onMore={process.session || process.configId ? (at) => openProcessMenu(process, at) : undefined}
                />
              );
            }
            if (r.type === "item") {
              return (
                <span className={styles.chooserRow}>
                  <span className={styles.chooserIcon}>{r.item.icon}</span>
                  <span className={styles.chooserName} title={r.item.label}>
                    {r.item.label}
                  </span>
                  <span className={styles.chooserNote}>{r.item.detail}</span>
                  {!phone && isActive && (
                    <span className={styles.chooserActions}>
                      <IconButton
                        icon="run"
                        size="small"
                        iconSize={11}
                        title={tx`Run '${r.item.label}'`}
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation();
                          activate(r);
                        }}
                      />
                    </span>
                  )}
                </span>
              );
            }
            if (r.type === "save") {
              return (
                <span className={clsx(styles.chooserRow, styles.chooserEdit)}>
                  <Icon name="check" size={13} />
                  <span>{tx`Save '${r.config.name}' Configuration`}</span>
                </span>
              );
            }
            if (r.type === "current") {
              return (
                <span className={styles.chooserRow}>
                  <Icon name="file" size={13} className={styles.chooserIcon} />
                  <span className={clsx(styles.chooserName, selectedId === CURRENT_FILE && styles.chooserSelected)}>
                    {r.indices ? (
                      <HighlightedText text={CURRENT_FILE_LABEL} indices={r.indices} />
                    ) : (
                      <T>{CURRENT_FILE_LABEL}</T>
                    )}
                  </span>
                </span>
              );
            }
            if (r.type === "all") {
              return (
                <span className={clsx(styles.chooserRow, styles.chooserEdit)} aria-expanded={r.expanded}>
                  <Icon name={r.expanded ? "chevron-down" : "chevron-right"} size={13} />
                  <span className={styles.chooserName}>
                    <T>All Configurations</T>
                    <span className={styles.chooserCount}>{r.count}</span>
                  </span>
                </span>
              );
            }
            if (r.type === "edit") {
              return (
                <span className={clsx(styles.chooserRow, styles.chooserEdit)}>
                  <Icon name="edit" size={13} />
                  <span>
                    <T>Edit Configurations…</T>
                  </span>
                  <span className={styles.chooserShortcut}>{shortcutLabel("run.editConfigs")}</span>
                </span>
              );
            }
            if (r.type !== "config") return null;
            const c = r.config;
            const name = cmakeConfigName(c) + suffix(c);
            const target = c.target ? targetName(c, runTargets) : null;
            const folder = configFolder(c, project);
            return (
              <span className={styles.chooserRow} title={commandLine(c)}>
                <span className={styles.chooserIcon}>
                  <Icon
                    name={configIcon(c)}
                    size={13}
                    className={clsx(temporary.includes(c.id) && styles.chooserTemporary)}
                  />
                </span>
                {numbers.size > 0 && <span className={styles.chooserMnemonic}>{numbers.get(r.key) ?? ""}</span>}
                <span
                  className={clsx(
                    styles.chooserName,
                    c.id === (placed ? chosenId : selectedId) && styles.chooserSelected,
                    placed && c.id === chosenId && styles.chooserChosen,
                  )}
                  title={name}
                >
                  {r.indices ? <HighlightedText text={name} indices={r.indices} /> : name}
                </span>
                {chosen(c.id)}
                {folder && (
                  <span className={styles.chooserMuted} title={folder.root}>
                    {folder.name}
                  </span>
                )}
                {target && (
                  <span className={styles.chooserMuted} title={target}>
                    @ {target}
                  </span>
                )}
                {appUrlOf(c) && <Icon name="web" size={12} className={styles.chooserGlobe} label={tx("Opens a URL")} />}
                {c.isTest && !isCMakeProjectConfig(c) && (
                  <span className={styles.badge}>
                    <T>test</T>
                  </span>
                )}
                {!c.detected && (
                  <span className={styles.chooserMuted}>
                    <T>user</T>
                  </span>
                )}
                {temporary.includes(c.id) && (
                  <span className={styles.chooserMuted}>
                    <T>temporary</T>
                  </span>
                )}
                {phone && <span className={styles.chooserActions}>{more(c)}</span>}
                {!phone && isActive && (
                  <span className={styles.chooserActions}>
                    <IconButton
                      icon="run"
                      size="small"
                      iconSize={11}
                      title={tx`Run '${name}'`}
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        activate(r, "run");
                      }}
                    />
                    {!cmakeDebugUnavailable(c) && (
                      <IconButton
                        icon="debug"
                        size="small"
                        iconSize={13}
                        title={tx`Debug '${name}'`}
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation();
                          activate(r, "debug");
                        }}
                      />
                    )}
                    {more(c)}
                  </span>
                )}
              </span>
            );
          }}
        />
      </div>
      {!phone && mode !== "select" && (
        <div className={styles.chooserHint}>
          <T>
            {isLiveRow(rows[clamped])
              ? "Enter shows this run, → opens its actions"
              : mode === "run"
                ? "Hold Shift to Debug, F4 to edit, Delete to remove"
                : "Hold Shift to Run, F4 to edit, Delete to remove"}
          </T>
        </div>
      )}
      {menu && (
        <Menu
          open
          anchor={menu.anchor}
          placement="right-start"
          items={menu.items}
          onClose={() => setMenu(null)}
          aria-label={tx`Actions for ${menu.name}`}
        />
      )}
    </PickerPopup>
  );
}
