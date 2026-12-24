/**
 * Endpoints tool window: flows on top, then the project's endpoints by group with what covers
 * them, and the selected one's request, sent from here.
 */
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { basename, useProject } from "@/platform/project";
import { editorService, useOccurrenceNavigator, type EndpointEntry } from "@/workbench/contributions";
import {
  Chip,
  EmptyState,
  Icon,
  IconButton,
  Input,
  Menu,
  Spinner,
  SplitGroup,
  SplitHandle,
  SplitPanel,
  Tree,
  T,
  type MenuItem,
  type TreeHandle,
  type TreeRowState,
} from "@/ui";
import { routeName, type Covered } from "../api/cover";
import { groupOf } from "../api/needs";
import { ENDPOINTS_DRAG, openProfiles, openSetup } from "../api/open";
import { currentCoverage, useApi } from "../api/project";
import { useRuns, type FlowResult } from "../api/runs";
import { DebugPanel } from "../api/ui/DebugPanel";
import { FlowsSection } from "../api/ui/FlowsSection";
import { RequestFilesSection } from "../api/ui/RequestFilesSection";
import { NoEndpoints } from "../api/ui/NoEndpoints";
import { Method } from "../api/ui/Parts";
import { PickedPanel, RequestPanel } from "../api/ui/RequestPanel";
import { askEndpointRow, askGroup } from "../api/ui/asking";
import { endpointMenu, groupMenu } from "../api/ui/endpointMenu";
import { showAskMenu } from "../api/ui/Parts";
import {
  byPath,
  distinct,
  filterEndpoints,
  groupBy,
  moduleDir,
  navigationTarget,
  type EndpointGroup,
  type EndpointRow,
} from "./model";
import { refreshEndpoints, useEndpoints } from "./store";
import styles from "./EndpointsView.module.css";

export const ENDPOINTS_WINDOW = "endpoints";
const OPTIONS_KEY = "openidea.endpoints.view.v1";

interface ViewOptions {
  groupByFile: boolean;
  autoscroll: boolean;
  details: boolean;
}

function loadOptions(): Partial<ViewOptions> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(OPTIONS_KEY) ?? "{}") as Partial<ViewOptions>;
  } catch {
    return {};
  }
}

export const useEndpointsViewOptions = create<ViewOptions>(() => ({
  groupByFile: false,
  autoscroll: false,
  details: true,
  ...loadOptions(),
}));

useEndpointsViewOptions.subscribe((s) => {
  try {
    globalThis.localStorage?.setItem(OPTIONS_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
});

/** What a flow says about an endpoint: the Status filter. */
type Status = "Covered" | "Failing" | "No flow";
const STATUSES: readonly Status[] = ["No flow", "Covered", "Failing"];

interface ViewState {
  query: string;
  hiddenModules: Set<string>;
  hiddenTypes: Set<string>;
  hiddenFrameworks: Set<string>;
  collapsed: Set<string>;
  hiddenStatuses: Set<string>;
  /** The selected endpoints; more than one makes a flow. */
  picked: ReadonlySet<string>;
  currentId: string | null;
  /** Show All Endpoints of Module: only the endpoints of this module folder. */
  scope: string | null;
}

export const useEndpointsView = create<ViewState>(() => ({
  query: "",
  hiddenModules: new Set(),
  hiddenTypes: new Set(),
  hiddenFrameworks: new Set(),
  collapsed: new Set(),
  hiddenStatuses: new Set(),
  picked: new Set(),
  currentId: null,
  scope: null,
}));

export function resetEndpointsView(): void {
  useEndpointsView.setState({
    query: "",
    hiddenModules: new Set(),
    hiddenTypes: new Set(),
    hiddenFrameworks: new Set(),
    hiddenStatuses: new Set(),
    collapsed: new Set(),
    picked: new Set(),
    currentId: null,
    scope: null,
  });
}

/** Only the endpoints of the module at `dir`, whatever was filtered or searched before. */
export function showModuleEndpoints(dir: string): void {
  resetEndpointsView();
  useEndpointsView.setState({ scope: dir });
}

export function useEndpointsHeaderMenu(): MenuItem[] {
  const o = useEndpointsViewOptions();
  const toggle = (key: keyof ViewOptions) => () => useEndpointsViewOptions.setState({ [key]: !o[key] });
  return [
    { id: "group", label: "Group by File", checked: o.groupByFile, run: toggle("groupByFile") },
    { id: "details", label: "Show Details", checked: o.details, run: toggle("details") },
    { id: "autoscroll", label: "Autoscroll to Source", checked: o.autoscroll, run: toggle("autoscroll") },
    { kind: "separator" },
    { id: "setup", label: "API Setup", run: openSetup },
    { id: "profiles", label: "Sign-In Profiles…", run: () => openProfiles() },
  ];
}

type Node =
  | { kind: "module"; key: string; name: string; endpoints: EndpointRow[] }
  /** A controller's, a file's or a route prefix's endpoints. */
  | { kind: "group"; key: string; name: string; group: EndpointGroup }
  | { kind: "endpoint"; key: string; endpoint: EndpointRow };

export function openEndpointSource(e: EndpointRow, focus: boolean) {
  const { path, line, col } = navigationTarget(e);
  void editorService().openFile(path, { selection: { line, col }, focus, preview: !focus });
}

export function useVisibleEndpoints(): EndpointRow[] {
  const endpoints = useEndpoints((s) => s.endpoints);
  const query = useEndpointsView((s) => s.query);
  const hiddenModules = useEndpointsView((s) => s.hiddenModules);
  const hiddenTypes = useEndpointsView((s) => s.hiddenTypes);
  const hiddenFrameworks = useEndpointsView((s) => s.hiddenFrameworks);
  const hiddenStatuses = useEndpointsView((s) => s.hiddenStatuses);
  const scope = useEndpointsView((s) => s.scope);
  const project = useProject((s) => s.project);
  const flows = useApi((s) => s.flows);
  const results = useRuns((s) => s.flows);
  return useMemo(
    () =>
      filterEndpoints(
        endpoints.filter(
          (e) =>
            !hiddenModules.has(e.module) &&
            !hiddenTypes.has(e.type) &&
            !hiddenFrameworks.has(e.framework) &&
            (!hiddenStatuses.size || !hiddenStatuses.has(statusOf(e.entry, currentCoverage(flows), results))) &&
            (scope === null || moduleDir(e.file, project) === scope),
        ),
        query,
      ),
    [endpoints, query, hiddenModules, hiddenTypes, hiddenFrameworks, hiddenStatuses, scope, project, flows, results],
  );
}

const moduleKey = (module: string) => `module:${module}`;
const groupKey = (module: string, group: string) => `group:${module}:${group}`;

/** Collapses every module and group node of the endpoints read so far; nodes that appear later start expanded. */
function collapseAllEndpoints(): void {
  const { groupByFile } = useEndpointsViewOptions.getState();
  const keys = new Set<string>();
  for (const e of useEndpoints.getState().endpoints) {
    keys.add(moduleKey(e.module));
    keys.add(groupKey(e.module, groupByFile ? e.file : groupOf(e.entry)));
  }
  useEndpointsView.setState({ collapsed: keys });
}

export function EndpointsHeaderActions() {
  const loading = useEndpoints((s) => s.loading);
  const empty = useVisibleEndpoints().length === 0;
  return (
    <>
      <IconButton
        icon="refresh"
        size="small"
        title="Refresh"
        disabled={loading}
        onClick={() => void refreshEndpoints()}
      />
      <IconButton
        icon="expand-all"
        size="small"
        title="Expand All"
        disabled={empty}
        onClick={() => useEndpointsView.setState({ collapsed: new Set() })}
      />
      <IconButton
        icon="collapse-all"
        size="small"
        title="Collapse All"
        disabled={empty}
        onClick={collapseAllEndpoints}
      />
    </>
  );
}

function FilterMenu({
  label,
  entries,
  hidden,
  onToggle,
}: {
  label: string;
  entries: string[];
  hidden: ReadonlySet<string>;
  onToggle: (entry: string) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const active = entries.some((e) => hidden.has(e));
  const items: MenuItem[] = entries.map((e) => ({
    id: e,
    label: e,
    verbatim: true,
    checked: !hidden.has(e),
    run: () => onToggle(e),
  }));
  return (
    <>
      <button
        type="button"
        className={clsx(styles.filterButton, active && styles.filterActive)}
        disabled={entries.length === 0}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        <T>{label}</T>
        <Icon name="chevron-down" size={16} className={styles.filterChevron} />
      </button>
      <Menu open={!!anchor} anchor={anchor} items={items} onClose={() => setAnchor(null)} aria-label={label} />
    </>
  );
}

const toggleIn = (set: Set<string>, entry: string): Set<string> => {
  const next = new Set(set);
  if (!next.delete(entry)) next.add(entry);
  return next;
};

function FilterBar() {
  const endpoints = useEndpoints((s) => s.endpoints);
  const project = useProject((s) => s.project?.name ?? "");
  const { hiddenModules, hiddenTypes, hiddenFrameworks, hiddenStatuses } = useEndpointsView();
  const details = useEndpointsViewOptions((o) => o.details);
  const scope = useEndpointsView((s) => s.scope);
  const modules = distinct([project, ...endpoints.map((e) => e.module)].filter(Boolean));
  const types = distinct(endpoints.map((e) => e.type));
  const frameworks = distinct(endpoints.map((e) => e.framework));
  const filter = (
    label: string,
    entries: string[],
    hidden: ReadonlySet<string>,
    key: "hiddenModules" | "hiddenTypes" | "hiddenFrameworks" | "hiddenStatuses",
  ) => (
    <FilterMenu
      label={label}
      entries={entries}
      hidden={hidden}
      onToggle={(entry) => useEndpointsView.setState((s) => ({ [key]: toggleIn(s[key], entry) }))}
    />
  );
  return (
    <div className={styles.filterBar}>
      {filter("Module", modules, hiddenModules, "hiddenModules")}
      {filter("Type", types, hiddenTypes, "hiddenTypes")}
      {filter("Framework", frameworks, hiddenFrameworks, "hiddenFrameworks")}
      {filter("Status", endpoints.length ? [...STATUSES] : [], hiddenStatuses, "hiddenStatuses")}
      {scope !== null && (
        <Chip icon="module" title={tx("Show all modules")} onClick={() => useEndpointsView.setState({ scope: null })}>
          <span className={styles.scope}>
            {basename(scope)}
            <Icon name="close" size={14} />
          </span>
        </Chip>
      )}
      <span className={styles.spacer} />
      <IconButton
        icon="eye"
        size="small"
        title="Show Details"
        pressed={details}
        onClick={() => useEndpointsViewOptions.setState({ details: !details })}
      />
    </div>
  );
}

function SearchBar() {
  const query = useEndpointsView((s) => s.query);
  return (
    <div className={styles.searchBar}>
      <Icon name="search" size={16} className={styles.searchIcon} />
      <Input
        variant="bare"
        className={styles.search}
        placeholder="Search endpoints and flows"
        aria-label="Search endpoints and flows"
        value={query}
        onChange={(e) => useEndpointsView.setState({ query: e.target.value })}
      />
    </div>
  );
}

const statusOf = (entry: EndpointEntry, covered: Covered, results: Readonly<Record<string, FlowResult>>): Status => {
  const flows = covered.byRoute.get(routeName(entry));
  if (!flows) return "No flow";
  return flows.some((f) => results[f]?.passed === false) ? "Failing" : "Covered";
};

function EndpointRowView({ endpoint: e, status, live }: { endpoint: EndpointRow; status: Status; live: boolean }) {
  return (
    <span className={styles.endpoint} title={`${e.method} ${e.path} → ${e.target}`}>
      <Method method={e.method} className={styles.verb} />
      <span className={styles.path}>{e.path}</span>
      {live ? (
        <Icon name="run" size={16} className={styles.mark} />
      ) : (
        <Icon
          name={status === "Covered" ? "check" : status === "Failing" ? "warning" : "api-uncovered"}
          size={16}
          label={tx(status)}
          className={status === "Covered" ? styles.markOk : styles.mark}
        />
      )}
    </span>
  );
}

export function EndpointsView() {
  const { endpoints: all, loading, loaded, error } = useEndpoints();
  const root = useProject((s) => s.project?.root ?? null);
  const endpoints = useVisibleEndpoints();
  const methodWidth = useMemo(() => endpoints.reduce((width, e) => Math.max(width, e.method.length), 0), [endpoints]);
  const { groupByFile, details } = useEndpointsViewOptions();
  const collapsed = useEndpointsView((s) => s.collapsed);
  const query = useEndpointsView((s) => s.query);
  const currentId = useEndpointsView((s) => s.currentId);
  const picked = useEndpointsView((s) => s.picked);
  const current = useMemo(() => endpoints.find((e) => e.id === currentId) ?? null, [endpoints, currentId]);
  const chosen = useMemo(() => endpoints.filter((e) => picked.has(e.id)), [endpoints, picked]);
  const flows = useApi((s) => s.flows);
  const results = useRuns((s) => s.flows);
  const sending = useRuns((s) => s.sending);
  const covered = useMemo(() => currentCoverage(flows, all), [flows, all]);
  const tree = useRef<TreeHandle>(null);

  useEffect(() => {
    void refreshEndpoints();
  }, [root]);

  useOccurrenceNavigator(ENDPOINTS_WINDOW, (dir, focus) => {
    const step = tree.current?.selectOccurrence(dir);
    const n = step?.node as Node | undefined;
    if (!step || n?.kind !== "endpoint") return null;
    openEndpointSource(n.endpoint, focus);
    return step;
  });

  const groupsOf = useCallback(
    (list: readonly EndpointRow[], module: string): Node[] =>
      groupBy(groupByFile ? list : byPath(list), (e) => (groupByFile ? e.file : groupOf(e.entry))).map((g) => ({
        kind: "group",
        key: groupKey(module, g.key),
        name: groupByFile ? basename(g.key) : g.key,
        group: g,
      })),
    [groupByFile],
  );
  // One module is the project itself: its groups need no row above them.
  const roots = useMemo<Node[]>(() => {
    const modules = groupBy(endpoints, (e) => e.module);
    return modules.length > 1
      ? modules.map((m) => ({ kind: "module", key: moduleKey(m.key), name: m.key, endpoints: m.endpoints }))
      : groupsOf(endpoints, modules[0]?.key ?? "");
  }, [endpoints, groupsOf]);
  const getChildren = useCallback(
    (n: Node): Node[] | undefined =>
      n.kind === "module"
        ? groupsOf(n.endpoints, n.name)
        : n.kind === "group"
          ? n.group.endpoints.map((e) => ({ kind: "endpoint", key: e.id, endpoint: e }))
          : undefined,
    [groupsOf],
  );
  const expanded = useMemo(() => {
    const keys = new Set<string>();
    const add = (nodes: readonly Node[]) => {
      for (const n of nodes) {
        if (n.kind === "endpoint" || collapsed.has(n.key)) continue;
        keys.add(n.key);
        if (n.kind === "module") add(getChildren(n) ?? []);
      }
    };
    add(roots);
    return keys;
  }, [roots, collapsed, getChildren]);

  const [open, setOpen] = useState(true);
  const renderNode = (n: Node, _state: TreeRowState) => {
    if (n.kind !== "endpoint")
      return (
        <span className={styles.groupRow}>
          {n.kind === "module" && <Icon name="module" size={16} className={styles.groupIcon} />}
          <span className={styles.groupName}>{n.name}</span>
          <span className={styles.count}>{(n.kind === "module" ? n.endpoints : n.group.endpoints).length}</span>
        </span>
      );
    const route = routeName(n.endpoint.entry);
    return (
      <EndpointRowView
        endpoint={n.endpoint}
        status={statusOf(n.endpoint.entry, covered, results)}
        live={sending[route] !== undefined}
      />
    );
  };

  const without = endpoints.filter((e) => !covered.byRoute.has(routeName(e.entry))).length;
  const note =
    endpoints.length === 0
      ? null
      : without === endpoints.length
        ? tx`${endpoints.length}, none has a flow`
        : without
          ? tx`${endpoints.length}, ${without} without a flow`
          : tx`${endpoints.length}, all in a flow`;

  const empty = error ? (
    <EmptyState icon="toolwindow-endpoints" title="Endpoints unavailable">
      {error}
    </EmptyState>
  ) : loading || !loaded ? (
    <div className={styles.loading}>
      <Spinner size={14} /> <T>Reading endpoints…</T>
    </div>
  ) : all.length ? (
    <EmptyState icon="toolwindow-endpoints" title="No endpoints match the filters" />
  ) : (
    <NoEndpoints />
  );
  const showDetails = details && endpoints.length > 0;

  return (
    <div className={styles.view} style={{ "--endpoint-method-width": `${methodWidth}ch` } as CSSProperties}>
      <DebugPanel />
      <FilterBar />
      <SearchBar />
      {all.length > 0 && <FlowsSection query={query} />}
      <RequestFilesSection query={query} always={all.length > 0} />
      <div className={styles.body}>
        <SplitGroup orientation="vertical" storageKey="openidea.endpoints.split">
          <SplitPanel id="endpoints" minSize={120} className={styles.panel}>
            <div className={styles.endpoints}>
              {endpoints.length > 0 && (
                <button
                  type="button"
                  className={styles.sectionHead}
                  aria-expanded={open}
                  onClick={() => setOpen(!open)}
                >
                  <Icon name={open ? "chevron-down" : "chevron-right"} size={16} className={styles.mark} />
                  <span className={styles.sectionTitle}>
                    <T>Endpoints</T>
                  </span>
                  <span className={styles.count}>{note}</span>
                </button>
              )}
              {(open || !endpoints.length) && (
                <Tree<Node>
                  handleRef={tree}
                  roots={roots}
                  getKey={(n) => n.key}
                  getLabel={(n) => (n.kind === "endpoint" ? `${n.endpoint.path} ${n.endpoint.method}` : n.name)}
                  getChildren={getChildren}
                  isExpandable={(n) => n.kind !== "endpoint"}
                  expanded={expanded}
                  onExpandedChange={(_next, node, isExpanded) =>
                    useEndpointsView.setState((s) => {
                      const c = new Set(s.collapsed);
                      if (isExpanded) c.delete(node.key);
                      else c.add(node.key);
                      return { collapsed: c };
                    })
                  }
                  renderNode={renderNode}
                  onActivate={(n) => {
                    if (n.kind === "endpoint") openEndpointSource(n.endpoint, true);
                  }}
                  onSelectionChange={(selected, node) => {
                    if (node?.kind !== "endpoint") return;
                    useEndpointsView.setState({ currentId: node.endpoint.id, picked: new Set(selected) });
                    if (selected.size < 2 && useEndpointsViewOptions.getState().autoscroll)
                      openEndpointSource(node.endpoint, false);
                  }}
                  onContextMenu={(node, selection, e) => {
                    if (!node) return;
                    if (node.kind !== "endpoint") {
                      const list = node.kind === "module" ? node.endpoints : node.group.endpoints;
                      const all = list.map((r) => r.entry);
                      return showAskMenu(e, askGroup(node.name, all), groupMenu(node.name, all));
                    }
                    const rows = endpoints.filter((r) => selection.has(r.id));
                    const picked = (rows.length ? rows : [node.endpoint]).map((r) => r.entry);
                    showAskMenu(e, picked.length === 1 ? askEndpointRow(picked[0]!) : null, endpointMenu(picked));
                  }}
                  getDragData={(nodes) => {
                    const routes = nodes.flatMap((n) => (n.kind === "endpoint" ? [routeName(n.endpoint.entry)] : []));
                    return routes.length ? { type: ENDPOINTS_DRAG, payload: routes.join("\n") } : null;
                  }}
                  activateExpandable={false}
                  aria-label="Endpoints"
                  empty={empty}
                />
              )}
            </div>
          </SplitPanel>
          {showDetails && (
            <>
              <SplitHandle />
              <SplitPanel id="details" minSize={120} defaultSize="55%" className={styles.panel}>
                {chosen.length > 1 ? (
                  <PickedPanel entries={chosen.map((e) => e.entry)} />
                ) : current ? (
                  <RequestPanel key={current.id} row={current} />
                ) : (
                  <div className={styles.detailEmpty}>
                    <T>Select an endpoint</T>
                  </div>
                )}
              </SplitPanel>
            </>
          )}
        </SplitGroup>
      </div>
    </div>
  );
}
