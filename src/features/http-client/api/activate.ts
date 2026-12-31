/** Registers API testing: tabs, the Run window's waterfall, the rule's reminders, and what agents call. */
import { executeAction, registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { lazyComponent, type MenuItem } from "@/ui";
import {
  maybeAgentsService,
  provideFlowTests,
  registerCommitNotice,
  registerDebugNotice,
  registerEditorKind,
  registerMenuGroup,
  registerOverlay,
  registerSessionHeaderItem,
  registerStatusItem,
  registerTextEditorWrapper,
  registerToolWindow,
  toolWindowService,
  type MenuGroupContext,
} from "@/workbench/contributions";
import { provideGutterFlows } from "../gutterMenu";
import { useEndpoints } from "../endpointsWindow/store";
import { followAgent, installAgentRequests, showFollowedRequest } from "./agentRequests";
import { routeName } from "./cover";
import { buildAll, createFlowFrom, createFromTest, failed, newFlow } from "./create";
import { registerListedEndpoints } from "./listed";
import { groupOf } from "./needs";
import {
  debugAskedStep,
  openAskedConsole,
  openAskedHandler,
  runAskedFlow,
  type AskedDebug,
  type AskedHandler,
  type AskedRun,
} from "./outside";
import {
  AGENT_KIND,
  askView,
  EVERYONE_KIND,
  openAgentRequests,
  openProfiles,
  openReview,
  openSetup,
  REQUEST_KIND,
  REVIEW_KIND,
  RUNS_WINDOW,
  SAVE_TEST_KIND,
  SETUP_KIND,
  showRuns,
} from "./open";
import { currentCoverage, entries, installApi, useApi } from "./project";
import { installProposals } from "./proposals";
import { installReload } from "./reload";
import { flowTests } from "./flowTests";
import { installRuns } from "./runs";
import { followFlow } from "./saveTest";
import { runAllFlows } from "./send";
import { personRule } from "./setup";
import { isRequestFile } from "./source";
import { testAt } from "./testAt";
import { runTool, type ToolCall } from "./tools";
import { installUpkeep } from "./upkeep";
import { endpointMenu } from "./ui/endpointMenu";
import { DebugNotice } from "./ui/DebugNotice";
import { FlowCommitNotice } from "./ui/CommitNotice";
import { ChatItems } from "./ui/ChatItems";
import { ApiStatus } from "./ui/ApiStatus";
import { withEndpoints } from "./ui/withEndpoints";
import { useFormShown } from "./view";

/** The Tests window lists the flows with the tests. */
function provideWindowFlows(): () => void {
  provideFlowTests(flowTests);
  return () => provideFlowTests(undefined);
}

const pathOf = (data: unknown) => (data as { path?: string } | undefined)?.path ?? "";
const flowTitle = (path: string) =>
  useApi.getState().flows.find((f) => f.path === path)?.title ?? path.slice(path.lastIndexOf("/") + 1);

const noFlow = () => {
  const { byRoute } = currentCoverage();
  return entries().filter((e) => !byRoute.has(routeName(e)));
};

function testItems(ctx: MenuGroupContext): MenuItem[] {
  const path = ctx.paths[0];
  if (!path || !ctx.text || !maybeAgentsService()) return [];
  const test = testAt(path, ctx.text, ctx.line ?? 0);
  if (!test) return [];
  return [
    {
      id: "http.flowFromTest",
      label: tx`Create Flow from ${test.name}`,
      verbatim: true,
      icon: "api-flow",
      run: () =>
        void createFromTest(path, test.name, test.line + 1, test.body).catch(failed(tx("Cannot create the flow"))),
    },
  ];
}

/** A test written from a flow is written again when the flow changes, until someone edits the test. */
function followTests(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const changed = new Set<string>();
  const off = useApi.subscribe((s, p) => {
    if (s.flows === p.flows || s.root !== p.root || !p.loaded) return;
    for (const f of s.flows) {
      const before = p.flows.find((x) => x.path === f.path);
      if (before && before.text !== f.text) changed.add(f.path);
    }
    if (!changed.size) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const files = useApi.getState().flows.filter((f) => changed.has(f.path));
      changed.clear();
      for (const f of files) void followFlow(f).catch((e: unknown) => console.warn("flow test", e));
    }, 1500);
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}

const gutterFlows = {
  covered: (e: Parameters<typeof routeName>[0]) => {
    const { loaded, setup } = useApi.getState();
    if (!loaded || personRule(setup) === "off") return true;
    const route = routeName(e);
    return currentCoverage().byRoute.has(route) || !!setup?.withoutFlow?.includes(route);
  },
  items: endpointMenu,
  at: (path: string, line: number) => entries().filter((e) => e.path === path && e.line === line),
  onChange: (listener: () => void) =>
    useApi.subscribe((s, p) => {
      if (s.flows !== p.flows || s.setup !== p.setup || s.loaded !== p.loaded) listener();
    }),
};

export function activateApi(): () => void {
  const disposers = [
    provideGutterFlows(gutterFlows),
    registerListedEndpoints(),
    installApi(),
    installRuns(),
    provideWindowFlows(),
    installReload(),
    installUpkeep(),
    installAgentRequests(),
    installProposals(),
    followTests(),
    registerEditorKind({
      kind: REQUEST_KIND,
      component: withEndpoints(() => import("./ui/RequestEditor").then((m) => m.RequestEditor)),
      title: (input) => (input.data as { route?: string }).route ?? tx("Request"),
      icon: () => "file-http",
      keepAlive: true,
    }),
    registerTextEditorWrapper({
      id: "http.requests",
      title: "API Editor",
      keepAlive: true,
      matches: isRequestFile,
      component: withEndpoints(() => import("./ui/HttpEditor").then((m) => m.HttpEditor)),
      useSourceHidden: useFormShown,
      findBarInSource: true,
      showSource: (path) => askView(path, "source"),
    }),
    registerEditorKind({
      kind: AGENT_KIND,
      component: withEndpoints(() => import("./ui/AgentEditor").then((m) => m.AgentEditor)),
      title: () => tx("Claude’s requests"),
      icon: () => "agent-claude",
      keepAlive: true,
    }),
    registerEditorKind({
      kind: REVIEW_KIND,
      component: withEndpoints(() => import("./ui/ReviewEditor").then((m) => m.ReviewEditor)),
      title: () => tx("Review flows"),
      icon: () => "agent-claude",
    }),
    registerEditorKind({
      kind: SETUP_KIND,
      component: withEndpoints(() => import("./ui/SetupEditor").then((m) => m.SetupEditor)),
      title: () => tx("API Setup"),
      icon: () => "settings",
    }),
    registerEditorKind({
      kind: EVERYONE_KIND,
      component: withEndpoints(() => import("./ui/EveryoneEditor").then((m) => m.EveryoneEditor)),
      title: (input) => (input.data as { title?: string }).title ?? tx("Run as Everyone"),
      icon: () => "api-person",
    }),
    registerEditorKind({
      kind: SAVE_TEST_KIND,
      component: withEndpoints(() => import("./ui/SaveTestEditor").then((m) => m.SaveTestEditor)),
      title: (input) => tx`${flowTitle(pathOf(input.data))} as a test`,
      icon: () => "test-pending",
    }),
    registerToolWindow({
      id: RUNS_WINDOW,
      title: "API Runs",
      icon: "api-flow",
      anchor: "bottom",
      order: 46,
      component: withEndpoints(() => import("./ui/RunsView").then((m) => m.RunsView)),
    }),
    registerOverlay({
      id: "http.profiles",
      component: lazyComponent(() => import("./ui/ProfilesDialog").then((m) => m.ProfilesDialog)),
    }),
    registerStatusItem({ id: "http.api", title: "API Testing", align: "right", priority: -60, component: ApiStatus }),
    registerDebugNotice({ id: "http.flow", component: DebugNotice }),
    registerCommitNotice({ id: "http.flows", component: FlowCommitNotice }),
    registerSessionHeaderItem({ id: "http.api", order: 40, placement: "transcript", component: ChatItems }),
    registerMenuGroup({
      id: "http.flowFromTest",
      menus: ["editor", "editorGutter"],
      order: 41,
      items: (_menu, ctx) => testItems(ctx),
    }),
    registerActions([
      {
        id: "http.mcpTool",
        title: "API Tool for an Agent",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: async ({ arg }) => {
          const call = arg as ToolCall;
          call.onResult(await runTool(call));
        },
      },
      {
        id: "http.followAgent",
        title: "Show an Agent's Requests",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => followAgent((arg as { agent?: string | null } | undefined)?.agent ?? null),
      },
      {
        // Follow reached a step that sent requests (`{ task, until }`): its last one shows, the focus stays.
        id: "http.followStep",
        title: "Show Followed Request",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => showFollowedRequest(arg as Parameters<typeof showFollowedRequest>[0]),
      },
      {
        id: "http.agentRequests",
        title: "Claude's Requests",
        category: "Tools",
        icon: "agent-claude",
        keywords: ["agent", "http", "api"],
        when: "projectOpen",
        run: () => openAgentRequests(),
      },
      {
        id: "http.reviewFlows",
        title: "Review Proposed Flows",
        category: "Tools",
        icon: "api-flow",
        when: "projectOpen",
        // A flow that just became ready shows beside the chat without taking the keyboard.
        run: ({ arg }) =>
          openReview(undefined, (arg as { quiet?: boolean } | undefined)?.quiet ? { focus: false } : undefined),
      },
      {
        id: "http.createFlow",
        title: "Create Flow",
        category: "Tools",
        icon: "api-flow",
        keywords: ["api", "endpoint", "test", "http"],
        when: "projectOpen",
        keyWhen: "activeToolWindow == endpoints",
        run: async () => {
          const { useEndpointsView } = await import("../endpointsWindow/viewState");
          const { picked, currentId } = useEndpointsView.getState();
          const list = useEndpoints
            .getState()
            .endpoints.filter((e) => picked.has(e.id) || (!picked.size && e.id === currentId))
            .map((e) => e.entry);
          await (list.length ? createFlowFrom(list) : newFlow());
        },
      },
      {
        id: "http.buildFlows",
        title: "Build Flows with Claude",
        category: "Tools",
        icon: "agent-claude",
        keywords: ["api", "endpoint", "test", "cover"],
        when: "projectOpen",
        enabled: () => !!maybeAgentsService() && noFlow().length > 0,
        run: () => buildAll([...new Set(noFlow().map(groupOf))]),
      },
      {
        id: "http.runFlows",
        title: "Run All Flows",
        category: "Tools",
        icon: "gutter-run-all",
        keywords: ["api", "http", "test"],
        when: "projectOpen",
        enabled: () => useApi.getState().flows.length > 0,
        run: async () => {
          showRuns(null);
          await runAllFlows();
        },
      },
      {
        // `{ path, from?, env?, address?, onResult? }`: a flow of any checkout of the project.
        id: "http.runFlow",
        title: "Run Flow",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => runAskedFlow(arg as AskedRun),
      },
      {
        // `{ path, step, stop? }`: the API under the debugger, stopped in that step's handler.
        id: "http.debugFlowStep",
        title: "Debug Flow Step",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => debugAskedStep(arg as AskedDebug),
      },
      {
        // `{ method, url, root? }`
        id: "http.openHandler",
        title: "Open Request Handler",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => openAskedHandler(arg as AskedHandler),
      },
      {
        // `{ sql }`: filled in, not run.
        id: "http.openConsole",
        title: "Open Console of the API's Database",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => openAskedConsole(arg as { sql: string }),
      },
      {
        id: "http.setup",
        title: "API Setup",
        category: "Tools",
        icon: "settings",
        keywords: ["openapi", "sign in", "database", "trace", "address"],
        when: "projectOpen",
        run: () => openSetup(),
      },
      {
        id: "http.profiles",
        title: "Sign-In Profiles…",
        category: "Tools",
        icon: "api-person",
        keywords: ["login", "token", "auth", "user", "api"],
        when: "projectOpen",
        run: () => openProfiles(),
      },
      {
        id: "http.status",
        title: "Show API Testing",
        category: "Tools",
        hidden: true,
        when: "projectOpen",
        run: async () => {
          toolWindowService().show("endpoints", true);
          await executeAction("endpoints.refresh");
        },
      },
    ]),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
