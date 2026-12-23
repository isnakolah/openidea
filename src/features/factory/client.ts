/** Calls to the factory's host; in a plain browser (tests, design review) a sample answers. */
import { call, commands, isTauri } from "@/platform/ipc";
import type {
  CleanupReceipt,
  DesignBook,
  FactoryAction,
  FactoryCoverage,
  FactoryFlowRun,
  FactoryHost,
  FactoryKind,
  FactoryProject,
  FactoryProofData,
  FactoryReceipt,
  FactoryRestorePreview,
  FactorySnapshot,
  FactoryWorkDiff,
  JiraDossier,
  JiraTransitionOutcome,
  Health,
  MemoryHit,
  MemoryQuery,
  RequestId,
  Retro,
  Setup,
  SetupEdit,
  SetupStart,
  Skill,
  Standup,
  StandupRange,
  TaskCommentsRead,
  TaskDetail,
} from "@/platform/ipc";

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
  activate(revision: number): Promise<void>;
  kinds(): Promise<FactoryKind[]>;
  hosts(): Promise<FactoryHost[]>;
  projects(): Promise<FactoryProject[]>;
  design(): Promise<DesignBook>;
  skills(): Promise<Skill[]>;
  search(query: MemoryQuery): Promise<MemoryHit[]>;
  retros(): Promise<Retro[]>;
  retroMake(fromMs: number | null): Promise<Retro>;
  /** What keeps going wrong and what is done about it; the numbers for each part between two `edges`. */
  health(edges: number[]): Promise<Health>;
  proof(digest: string): Promise<FactoryProofData>;
  /** A recorded run of an API flow, with everything its steps sent and got. */
  flowRun(digest: string): Promise<FactoryFlowRun>;
  candidateDiff(task: number, letter: string, against: string | null): Promise<string>;
  /** What the worktree of a task changes so far, before it is handed over. */
  workDiff(task: number): Promise<FactoryWorkDiff>;
  /** What the checks of a candidate covered; `null` when none of them left a report. */
  coverage(task: number, letter: string): Promise<FactoryCoverage | null>;
  /** The text of a file of a task's checkout. */
  readFile(path: string): Promise<string>;
  restorePreview(version: number): Promise<FactoryRestorePreview>;
  /** One source, or all when `null`. */
  refreshSources(source: string | null): Promise<void>;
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
  /** Writes to Jira as the person, as the next two do: only from a button they pressed. */
  ticketComment(key: string, markdown: string): Promise<void>;
  /** `target` is a transition's id or name, or a status name; only from the person's click. */
  ticketMove(key: string, target: string): Promise<JiraTransitionOutcome>;
  ticketWatch(key: string, watch: boolean): Promise<void>;
  /** Whether a factory that was turned off left its record here. */
  kept(): Promise<boolean>;
  /** Goes on with that record; `fresh` sets it aside for a new setup. */
  turnOn(fresh: boolean): Promise<void>;
}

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
  activate: async (revision) => void (await call(commands.factoryActivate(revision))),
  kinds: () => call(commands.factoryKinds()),
  hosts: () => call(commands.factoryHosts()),
  projects: () => call(commands.factoryProjects()),
  design: () => call(commands.factoryDesign()),
  skills: () => call(commands.factorySkills()),
  search: (query) => call(commands.factorySearch(query)),
  retros: () => call(commands.factoryRetros()),
  retroMake: (fromMs) => call(commands.factoryRetroMake(fromMs)),
  health: (edges) => call(commands.factoryHealth(edges)),
  proof: (digest) => call(commands.factoryProof(digest)),
  flowRun: (digest) => call(commands.factoryFlowRun(digest)),
  candidateDiff: (task, letter, against) => call(commands.factoryCandidateDiff(task, letter, against)),
  workDiff: (task) => call(commands.factoryWorkDiff(task)),
  coverage: (task, letter) => call(commands.factoryCoverage(task, letter)),
  readFile: (path) => call(commands.fsReadText(path)),
  restorePreview: (version) => call(commands.factoryRestorePreview(version)),
  refreshSources: async (source) => void (await call(commands.factoryRefreshSources(source))),
  cleanupPreview: () => call(commands.factoryCleanupPreview()),
  editDiff: (edit) => call(commands.factoryEditDiff(edit)),
  keepRunning: () => call(commands.factoryKeepRunning()),
  turnOff: async () => void (await call(commands.factoryTurnOff())),
  ticket: (key) => call(commands.jiraDossier(null, key)),
  ticketComment: async (key, markdown) => void (await call(commands.jiraAddComment(null, key, markdown))),
  ticketMove: (key, target) => call(commands.jiraTransition(null, key, target)),
  ticketWatch: async (key, watch) => void (await call(commands.jiraWatch(null, key, watch))),
  kept: () => call(commands.factoryKept()),
  turnOn: async (fresh) => void (await call(commands.factoryTurnOn(fresh))),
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
