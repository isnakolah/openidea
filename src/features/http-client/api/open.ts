/** Opening the API testing tabs and dialogs from anywhere in the feature. */
import { create } from "zustand";
import { editorService, toolWindowService, type EditorInput, type EndpointEntry } from "@/workbench/contributions";
import { routeName } from "./cover";
import type { View } from "./view";

export const REQUEST_KIND = "api-request";
export const AGENT_KIND = "api-agent";
export const SETUP_KIND = "api-setup";
export const REVIEW_KIND = "api-review";
export const EVERYONE_KIND = "api-everyone";
export const SAVE_TEST_KIND = "api-save-test";
export const RUNS_WINDOW = "api-runs";
/** Endpoints dragged from the Endpoints window: their route names, one per line. */
export const ENDPOINTS_DRAG = "application/x-openidea-endpoints";

type Focus = { focus?: boolean; preview?: boolean };
const open = (input: EditorInput, o: Focus = {}) => void editorService().openInput(input, { focus: true, ...o });

export const openRequest = (entry: EndpointEntry, o?: Focus) =>
  open({ kind: REQUEST_KIND, key: `${REQUEST_KIND}:${routeName(entry)}`, data: { route: routeName(entry) } }, o);

/** The view a file was asked to open in, until its editor took it. */
export const useAskedView = create<{ byPath: Readonly<Record<string, View>> }>(() => ({ byPath: {} }));
export const tookView = (path: string) =>
  useAskedView.setState((s) => {
    const { [path]: _, ...byPath } = s.byPath;
    return { byPath };
  });

export const askView = (path: string, view: View) =>
  useAskedView.setState((s) => ({ byPath: { ...s.byPath, [path]: view } }));

/** The file's tab, a flow or not; `step` (0-based) selects one, `view` is the form or the source. */
export const openFlow = (path: string, o: Focus & { step?: number; view?: View } = {}) => {
  if (o.step !== undefined) selectStep(path, o.step);
  if (o.view) askView(path, o.view);
  void editorService().openFile(path, { focus: o.focus ?? true, preview: o.preview });
};

export const openAgentRequests = (o?: Focus) => open({ kind: AGENT_KIND, key: AGENT_KIND, data: {} }, o);
export const openSetup = () => open({ kind: SETUP_KIND, key: SETUP_KIND, data: {} });
export const openReview = (id?: string, o?: Focus) => {
  if (id) useReviewing.setState({ id });
  open({ kind: REVIEW_KIND, key: REVIEW_KIND, data: {} }, o);
};
export const openEveryone = (title: string) =>
  open({ kind: EVERYONE_KIND, key: `${EVERYONE_KIND}:${title}`, data: { title } });

/** The selected step per flow: a click on a bar of the waterfall selects it in the editor too. */
export const useFlowStep = create<{ byPath: Readonly<Record<string, number>> }>(() => ({ byPath: {} }));
export const selectStep = (path: string, step: number) =>
  useFlowStep.setState((s) => ({ byPath: { ...s.byPath, [path]: step } }));

export const useReviewing = create<{ id: string | null }>(() => ({ id: null }));

/** The run the waterfall shows; null for the newest. */
export const useShownRun = create<{ id: string | null }>(() => ({ id: null }));
export const showRuns = (run: string | null, focus = false) => {
  useShownRun.setState({ id: run });
  toolWindowService().show(RUNS_WINDOW, focus);
};

/** The sign-in profiles dialog: closed, open, or open at a profile. */
export const useApiDialog = create<{ profiles: boolean | string }>(() => ({ profiles: false }));
export const openProfiles = (name?: string) => useApiDialog.setState({ profiles: name ?? true });

/** The C# test a flow would be, checked before it is kept. */
export const openSaveTest = (path: string) =>
  open({ kind: SAVE_TEST_KIND, key: `${SAVE_TEST_KIND}:${path}`, data: { path } });
