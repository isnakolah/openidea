/** Calls to the factory's host; in a plain browser (tests, design review) a sample answers. */
import { call, commands, isErrorKind, isTauri } from "@/platform/ipc";
import type {
  CleanupReceipt,
  DesignApprove,
  DesignApproved,
  DesignDifferences,
  DesignDrawing,
  DesignDrawingOf,
  DesignDrawRequest,
  DesignFoundations,
  DesignRead,
  DesignTakenBack,
  DesignVersion,
  FactoryAction,
  FactoryBranches,
  FactoryCoverage,
  FactoryFlowRun,
  FactoryHost,
  FactoryKind,
  FactoryModels,
  FactoryProject,
  FactoryProofData,
  FactoryReceipt,
  FactoryRestorePreview,
  FactorySnapshot,
  FactoryWorkDiff,
  FirstCommitFile,
  JiraActivity,
  JiraComment,
  JiraDossier,
  JiraTransitionOutcome,
  Health,
  MemoryHit,
  MemoryQuery,
  OwnCommitDone,
  OwnCommitPlan,
  RequestId,
  Retro,
  Setup,
  SetupCommand,
  SetupEdit,
  SetupLook,
  SetupStart,
  Skill,
  Standup,
  StandupRange,
  StartUndo,
  TaskCommentsRead,
  TaskDetail,
  TicketWorkHistory,
  TriedCommand,
} from "@/platform/ipc";
import { networkCalls, noNetwork } from "./networkCalls";
import { repositoryCalls } from "./repositoryCalls";
import type { ConnectionEvidence, NamedRepository, Network } from "./shared/networkTypes";
import type { RepositoryFound, RepositoryId, RepositorySource } from "./shared/repositoryTypes";

export interface FactoryClient {
  snapshot(): Promise<FactorySnapshot | null>;
  task(id: number): Promise<TaskDetail>;
  /** The task's sessions as an OpenTelemetry trace, as JSON. */
  taskTrace(id: number): Promise<string>;
  /** Of today, or of an earlier day (`2026-12-22`) as it last was. */
  standup(range: StandupRange, day: string | null): Promise<Standup>;
  /** Reads a task's comments again in Jira and on its pull request; says what could not be read. */
  readComments(request: RequestId, task: number): Promise<TaskCommentsRead>;
  act(action: FactoryAction): Promise<FactoryReceipt>;
  setupStart(start: SetupStart): Promise<Setup>;
  setup(): Promise<Setup | null>;
  setupEdit(revision: number, edit: SetupEdit): Promise<Setup>;
  setupCancel(): Promise<void>;
  /** What is known of the project at once, before anything is read. */
  setupLook(): Promise<SetupLook>;
  /** Throws away what was read and corrected. */
  setupForget(): Promise<void>;
  /** Runs the build or the tests as the team would; the result comes with the setup. */
  setupTry(which: SetupCommand[]): Promise<void>;
  /** The person's words to the Lead before the start; the answer comes with the setup. */
  setupAsk(text: string): Promise<void>;
  /** What a first commit would hold, for a project without one. */
  setupFirstCommit(): Promise<FirstCommitFile[]>;
  /** Makes the project a repository where it is none, and commits `files`. */
  setupRepository(files: string[], message: string): Promise<void>;
  /** Starts the factory from the review. `withoutTasks`: nothing begins before a card is handed over or created. */
  activate(revision: number, withoutTasks: boolean): Promise<void>;
  /** What undoing the start would remove and leave, or why it can't be undone any more. */
  undoStartPreview(): Promise<StartUndo>;
  undoStart(): Promise<void>;
  kinds(): Promise<FactoryKind[]>;
  /** Those the factory can work from, and what a change would do to work that has begun. */
  branches(): Promise<FactoryBranches>;
  hosts(): Promise<FactoryHost[]>;
  projects(): Promise<FactoryProject[]>;
  /** The design book; without one when it is still the one `known` is the stamp of. */
  design(known: string | null): Promise<DesignRead>;
  /** One drawing as a whole still document, or why there is none. */
  drawing(of: DesignDrawingOf): Promise<DesignDrawing>;
  /** What a state looked like before, on this computer; newest first. */
  drawingVersions(spot: string): Promise<DesignVersion[]>;
  /** What a state changes in the built one it was copied from. */
  designDifference(spot: string): Promise<DesignDifferences>;
  /** Makes the stories of what is approved, all or none of them; without a factory the approval is kept. */
  designApprove(approve: DesignApprove): Promise<DesignApproved>;
  /** Takes a whole story back, by the id of its approval, until work on it has begun. */
  designTakeBack(approval: string): Promise<DesignTakenBack>;
  /** Who wants a feature, and why; an empty sentence removes it. */
  designStory(group: string, story: string): Promise<void>;
  /** Which option of a page is built, with what to change in it; also without a factory. */
  designChoose(page: string, option: string, note: string | null): Promise<void>;
  /** Copies and brings back drawings; no markup passes through the window. */
  draw(request: DesignDrawRequest): Promise<FactoryReceipt>;
  /** Asks a window to draw built screens, all without names; the job's number. */
  capture(wanted: { screens: string[]; find: boolean }): Promise<number>;
  /** Reads the colours, type and spacing of the project's code into the book. */
  foundations(): Promise<DesignFoundations>;
  skills(): Promise<Skill[]>;
  search(query: MemoryQuery): Promise<MemoryHit[]>;
  retros(): Promise<Retro[]>;
  retroMake(fromMs: number | null): Promise<Retro>;
  /** What keeps going wrong and what is done about it; the numbers for each part between two `edges`. */
  health(edges: number[]): Promise<Health>;
  /** The models the team's agents have with this account; `again` asks the agents anew. */
  models(again: boolean): Promise<FactoryModels[]>;
  proof(digest: string): Promise<FactoryProofData>;
  /** A recorded run of an API flow, with everything its steps sent and got. */
  flowRun(digest: string): Promise<FactoryFlowRun>;
  candidateDiff(task: number, letter: string, against: string | null): Promise<string>;
  /** What the worktree of a task changes so far, before it is handed over. */
  workDiff(task: number): Promise<FactoryWorkDiff>;
  /**
   * One commit of the task's sheet; without one every file that is left out, being added or being
   * sorted. Secrets are masked.
   */
  sheetDiff(task: number, commit: string | null): Promise<string>;
  /** How the Committer would commit the person's own changes; nothing is committed. */
  commitPlan(paths: string[], request: RequestId): Promise<OwnCommitPlan>;
  commitCreate(plan: OwnCommitPlan, request: RequestId): Promise<OwnCommitDone>;
  commitUndo(commits: string[]): Promise<void>;
  /** Lets a start of the person that waits at a limit go past it, once. */
  startNow(id: string): Promise<void>;
  /** What the checks of a candidate covered; `null` when none of them left a report. */
  coverage(task: number, letter: string): Promise<FactoryCoverage | null>;
  /** The text of a file of a task's checkout. */
  readFile(path: string): Promise<string>;
  restorePreview(version: number): Promise<FactoryRestorePreview>;
  /** One source, or all when `null`. */
  refreshSources(source: string | null): Promise<void>;
  /** Leaves a tracker out, so that nothing is asked of it, or takes it back. Reads nothing. */
  leaveOutSource(source: string, out: boolean): Promise<void>;
  /** What cleaning would remove and keep, with sizes; nothing is removed. */
  cleanupPreview(): Promise<CleanupReceipt>;
  /** The unified diff of the person's own edit. */
  editDiff(edit: string): Promise<string>;
  /** Hands the factory to this computer's background host, so it goes on without a window. */
  keepRunning(): Promise<FactoryHost>;
  /** Pauses and turns the factory off; its record and files stay. */
  turnOff(): Promise<void>;
  /** A Jira ticket with all it holds; `offline` says why it is the copy read last. */
  ticket(key: string): Promise<JiraDossier>;
  /** What was done to a ticket, as Jira kept it. */
  ticketHistory(key: string): Promise<JiraActivity[]>;
  /**
   * The commits and pull requests for a ticket, however old, from Git and the host of the repository. `again` reads
   * them anew, also those that are settled.
   */
  ticketWorkHistory(key: string, again: boolean): Promise<TicketWorkHistory>;
  /** Writes to Jira as the person, as the next three do: only from a button they pressed. */
  ticketComment(key: string, markdown: string): Promise<JiraComment>;
  /** Takes back a comment of the person's. */
  ticketCommentDelete(key: string, comment: string): Promise<void>;
  /** `target` is a transition's id or name, or a status name; only from the person's click. */
  ticketMove(key: string, target: string): Promise<JiraTransitionOutcome>;
  ticketWatch(key: string, watch: boolean): Promise<void>;
  /** Whether a factory that was turned off left its record here. */
  kept(): Promise<boolean>;
  /** Where the record from before is, once after a factory from an earlier version was updated. */
  upgraded(): Promise<string | null>;
  /** Goes on with that record; `fresh` sets it aside for a new setup. */
  turnOn(fresh: boolean): Promise<void>;
  /** What is at a folder or an address; nothing is added, cloned or run. */
  repositoryLook(signal: AbortSignal, source: RepositorySource): Promise<RepositoryFound>;
  /** Runs the build and the tests there in a copy, as the team would. */
  repositoryTry(
    signal: AbortSignal,
    repository: RepositoryId,
    build: string | null,
    tests: string | null,
  ): Promise<TriedCommand[]>;
  /** What is known of the repositories and their connections. */
  network(): Promise<Network>;
  /** The lines at both ends of a connection, as they are in the copies now. */
  connectionEvidence(connection: string): Promise<ConnectionEvidence>;
  /** Asks the Git host for repositories by their name. */
  repositoriesNamed(signal: AbortSignal, text: string): Promise<NamedRepository[]>;
}

/** A server from before a command says so; `before` is what the page did then. */
async function orBefore<T>(asked: Promise<T>, before: () => T | Promise<T>): Promise<T> {
  try {
    return await asked;
  } catch (e) {
    if (isErrorKind(e, "protocol") && / is not available remotely$/.test((e as Error).message)) return before();
    throw e;
  }
}

/** Nothing is known and nothing stands in the way of a start, which then says what is missing. */
const noLook = async (): Promise<SetupLook> => ({
  stacks: [],
  branches: 0,
  trackers: [],
  trackersSignedIn: false,
  agent: null,
  agentInstalled: true,
  agentInstall: null,
  git: "ready",
  firstCommitFiles: 0,
  leftOut: [],
  host: null,
  canOpenPullRequests: false,
});

const noUndo = (): StartUndo => ({ possible: false, whyNot: null, removes: [], stays: [], keptFiles: [] });

const hostClient: FactoryClient = {
  snapshot: () => call(commands.factorySnapshot()),
  task: (id) => call(commands.factoryTask(id)),
  taskTrace: (id) => call(commands.factoryTaskTrace(id)),
  standup: (range, day) => call(commands.factoryStandup(range, day)),
  readComments: (request, task) => call(commands.factoryReadComments(request, task)),
  // One id per request: a retry after a lost answer changes nothing twice.
  act: (action) => call(commands.factoryAct({ id: crypto.randomUUID(), action })),
  setupStart: (start) => call(commands.factorySetupStart(start)),
  setup: () => call(commands.factorySetup()),
  setupEdit: (revision, edit) => call(commands.factorySetupEdit(revision, edit)),
  setupCancel: async () => void (await call(commands.factorySetupCancel())),
  setupLook: () => orBefore(call(commands.factorySetupLook()), noLook),
  setupForget: async () => void (await call(commands.factorySetupForget())),
  setupTry: async (which) => void (await call(commands.factorySetupTry(which))),
  setupAsk: async (text) => void (await call(commands.factorySetupAsk(text))),
  setupFirstCommit: () => call(commands.factorySetupFirstCommit()),
  setupRepository: async (files, message) => void (await call(commands.factorySetupRepository(files, message))),
  activate: async (revision, withoutTasks) => void (await call(commands.factoryActivate(revision, withoutTasks))),
  undoStartPreview: () => orBefore(call(commands.factoryUndoStartPreview()), noUndo),
  undoStart: async () => void (await call(commands.factoryUndoStart())),
  kinds: () => call(commands.factoryKinds()),
  branches: () => call(commands.factoryBranches()),
  hosts: () => call(commands.factoryHosts()),
  projects: () => call(commands.factoryProjects()),
  design: (known) => call(commands.factoryDesign(known)),
  drawing: (of) => call(commands.factoryDesignDrawing(of)),
  drawingVersions: (spot) => call(commands.factoryDesignVersions(spot)),
  designDifference: (spot) => call(commands.factoryDesignDifference(spot)),
  // One id per press: a retry after a lost answer makes no second story.
  designApprove: (approve) => call(commands.factoryDesignApprove({ id: crypto.randomUUID(), approve })),
  designTakeBack: (approval) => call(commands.factoryDesignTakeBack(approval)),
  designStory: async (group, story) => void (await call(commands.factoryDesignStory(group, story))),
  designChoose: async (page, option, note) => void (await call(commands.factoryDesignChoose(page, option, note))),
  draw: (request) => call(commands.factoryDesignDraw(request)),
  capture: (wanted) => call(commands.factoryDesignCapture(wanted)),
  foundations: () => call(commands.factoryDesignFoundations()),
  skills: () => call(commands.factorySkills()),
  search: (query) => call(commands.factorySearch(query)),
  retros: () => call(commands.factoryRetros()),
  retroMake: (fromMs) => call(commands.factoryRetroMake(fromMs)),
  health: (edges) => call(commands.factoryHealth(edges)),
  models: (again) =>
    orBefore(call(commands.factoryModels(again)), () => [{ provider: "claude", models: [], failed: true }]),
  proof: (digest) => call(commands.factoryProof(digest)),
  flowRun: (digest) => call(commands.factoryFlowRun(digest)),
  candidateDiff: (task, letter, against) => call(commands.factoryCandidateDiff(task, letter, against)),
  workDiff: (task) => call(commands.factoryWorkDiff(task)),
  sheetDiff: (task, commit) => call(commands.factorySheetDiff(task, commit)),
  commitPlan: (paths, request) => call(commands.factoryCommitPlan(paths, request)),
  commitCreate: (plan, request) => call(commands.factoryCommitCreate(plan, request)),
  commitUndo: async (commits) => void (await call(commands.factoryCommitUndo(commits))),
  startNow: async (id) => void (await call(commands.factoryStartNow(id))),
  coverage: (task, letter) => call(commands.factoryCoverage(task, letter)),
  readFile: (path) => call(commands.fsReadText(path)),
  restorePreview: (version) => call(commands.factoryRestorePreview(version)),
  refreshSources: async (source) => void (await call(commands.factoryRefreshSources(source))),
  leaveOutSource: async (source, out) => void (await call(commands.factoryLeaveOutSource(source, out))),
  cleanupPreview: () => call(commands.factoryCleanupPreview()),
  editDiff: (edit) => call(commands.factoryEditDiff(edit)),
  keepRunning: () => call(commands.factoryKeepRunning()),
  turnOff: async () => void (await call(commands.factoryTurnOff())),
  ticket: (key) => call(commands.jiraDossier(null, key)),
  ticketHistory: (key) => call(commands.jiraActivity(null, key, 200)),
  ticketWorkHistory: (key, again) =>
    orBefore(call(commands.factoryTicketWorkHistory(key, again)), () => ({
      commits: [],
      pullRequests: [],
      me: null,
      missing: null,
    })),
  ticketComment: (key, markdown) => call(commands.jiraAddComment(null, key, markdown)),
  ticketCommentDelete: async (key, comment) => void (await call(commands.jiraDeleteComment(null, key, comment))),
  ticketMove: (key, target) => call(commands.jiraTransition(null, key, target)),
  ticketWatch: async (key, watch) => void (await call(commands.jiraWatch(null, key, watch))),
  kept: () => call(commands.factoryKept()),
  upgraded: () => call(commands.factoryUpgraded()),
  turnOn: async (fresh) => void (await call(commands.factoryTurnOn(fresh))),
  ...repositoryCalls,
  ...networkCalls,
  network: () => orBefore(networkCalls.network(), noNetwork),
};

/** Loaded on its first call, so the app itself never carries the sample. */
const sampleClient = new Proxy({} as FactoryClient, {
  get:
    (_, name: keyof FactoryClient) =>
    async (...args: unknown[]) => {
      const { sampleClient: sample } = await import("./sample/client");
      return (sample[name] as (...a: unknown[]) => unknown)(...args);
    },
});

export const factoryClient = (): FactoryClient => (isTauri() ? hostClient : sampleClient);
