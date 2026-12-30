/** The Endpoints window's options and filters; the window itself loads when it is shown. */
import { create } from "zustand";
import { type MenuItem } from "@/ui";
import { openProfiles, openSetup } from "../api/open";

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
