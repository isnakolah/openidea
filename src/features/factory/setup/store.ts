/** The one review before a factory starts: read, corrected and accepted at a revision. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import {
  isErrorKind,
  onIdeEvent,
  type Correction,
  type FoundTask,
  type Setup,
  type SetupEdit,
  type SetupLine,
  type SetupLook,
  type SetupStart,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { refreshFactory, useFactory } from "../store";

/** What the page says about the project, each in a cell of its own. */
export type FactId =
  | "build"
  | "tests"
  | "run"
  | "branch"
  | "workflow"
  | "only"
  | "limits"
  | "follow"
  | "tickets"
  | "left"
  | "design";

/** Where a project without a factory is on its way to one. */
export type SetupPhase = "start" | "reading" | "stopped" | "question" | "ready" | "started";

interface SetupState {
  /** `undefined` until it was asked for; `null` when no review is open. */
  setup: Setup | null | undefined;
  /** A change on its way; the controls wait for it. */
  busy: boolean;
  /** Why the last request was refused, in the host's words. */
  error: string | null;
  /** The review changed elsewhere, and this window now shows the newer one. */
  moved: boolean;
  /** Reading stopped by the person; it continues from what was read. */
  stopped: boolean;
  /** Values an owner's edit replaced, for the review's Undo. */
  before: Pick<Setup, "limits" | "team" | "delegation"> | null;
  /** The quick look at the project, before anything is read. */
  look: SetupLook | null;
  /** The fact or the found card whose popover is open. */
  open: { fact: FactId } | { card: string } | null;
  /** What was found is shown again over the running board. */
  foundShown: boolean;
  /** This window made the project's repository. */
  repositoryMade: boolean;
}

const EMPTY: SetupState = {
  setup: undefined,
  busy: false,
  error: null,
  moved: false,
  stopped: false,
  before: null,
  look: null,
  open: null,
  foundShown: false,
  repositoryMade: false,
};

export const useSetup = create<SetupState>(() => EMPTY);

const message = (e: unknown) => worded(e instanceof Error ? e.message : String(e));

/** Answers of an earlier project or request are dropped. */
let turn = 0;
/** The reading asked for last, for those that were overtaken by it. */
let latest: { turn: number; asked: Promise<Setup | null> } | null = null;

function show(setup: Setup | null) {
  useSetup.setState((s) => ({
    setup,
    before: s.before ?? (setup && !setup.reading ? pick(setup) : null),
  }));
}

const pick = ({ limits, team, delegation }: Setup) => ({ limits, team, delegation });

export function loadSetup(): Promise<Setup | null> {
  const mine = ++turn;
  const asked = read(mine);
  latest = { turn: mine, asked };
  return asked;
}

async function read(mine: number): Promise<Setup | null> {
  const overtaken = () => (latest && latest.turn > mine ? latest.asked : (useSetup.getState().setup ?? null));
  try {
    const setup = await factoryClient().setup();
    if (mine !== turn) return overtaken();
    const { setup: now } = useSetup.getState();
    // An edit answered while this was on its way.
    if (setup && now?.id === setup.id && setup.revision < now.revision) return now;
    show(setup);
    return setup;
  } catch (e) {
    if (mine !== turn) return overtaken();
    useSetup.setState((s) => ({ setup: s.setup ?? null, error: message(e) }));
    return null;
  }
}

async function request<T>(run: () => Promise<T>): Promise<T | null> {
  useSetup.setState({ busy: true, error: null, moved: false });
  try {
    return await run();
  } catch (e) {
    if (isErrorKind(e, "outOfSync")) {
      // Never sent again by itself: the person looks at the newer review first.
      await loadSetup();
      useSetup.setState({ moved: true });
    } else useSetup.setState({ error: message(e) });
    return null;
  } finally {
    useSetup.setState({ busy: false });
  }
}

/** The start that is on its way: the host first waits for a reading that is just being stopped. */
let starting: { root: string | undefined; asked: Promise<Setup | null> } | null = null;

/** Starts reading, or continues from what an earlier reading kept. One start at a time. */
export function startSetup(start: SetupStart): Promise<Setup | null> {
  const root = useProject.getState().project?.root;
  if (starting?.root === root && starting) return starting.asked;
  const mine = { root, asked: beginReading(start, root) };
  starting = mine;
  void mine.asked.finally(() => {
    if (starting === mine) starting = null;
  });
  return mine.asked;
}

async function beginReading(start: SetupStart, root: string | undefined): Promise<Setup | null> {
  turn++;
  const setup = await request(() => factoryClient().setupStart(start));
  if (useProject.getState().project?.root !== root) {
    // Another project is open by now: neither the plan nor a refusal is about it.
    useSetup.setState({ error: null });
    return null;
  }
  if (setup) {
    show(setup);
    useSetup.setState({ stopped: false });
  }
  return setup;
}

/** Changes go one after the other, each at the revision the one before it made. */
let edits: Promise<unknown> = Promise.resolve();

export function editSetup(edit: SetupEdit): Promise<boolean> {
  const id = useSetup.getState().setup?.id;
  const sent = edits.then(async () => {
    const { setup } = useSetup.getState();
    if (!setup || setup.id !== id) return false;
    const next = await request(() => factoryClient().setupEdit(setup.revision, edit));
    if (next) show(next);
    return next !== null;
  });
  edits = sent;
  return sent;
}

export async function cancelReading(): Promise<void> {
  turn++;
  const done = await request(async () => {
    await factoryClient().setupCancel();
    return true;
  });
  if (!done) return void loadSetup();
  useSetup.setState((s) => ({ stopped: true, setup: s.setup && { ...s.setup, reading: false, stopped: true } }));
}

let accepting = false;

/** Accepts the review as it is shown. `withoutTasks`: nothing is started. True once the factory runs. */
export async function acceptSetup(withoutTasks = false): Promise<boolean> {
  if (accepting) return false;
  accepting = true;
  try {
    await edits;
    const { setup } = useSetup.getState();
    if (!setup || setup.acceptedMs != null) return false;
    const stops = blockers(setup);
    if (stops.length) {
      useSetup.setState({ error: stops.join(" ") });
      return false;
    }
    const done = await request(async () => {
      await factoryClient().activate(setup.revision, withoutTasks);
      return true;
    });
    if (!done) return false;
    turn++;
    await refreshFactory();
    // What was found stays to be read.
    useSetup.setState(({ look }) => ({ ...EMPTY, look, setup: { ...setup, acceptedMs: Date.now() } }));
    await loadSetup();
    return true;
  } finally {
    accepting = false;
  }
}

/** Asks the host for something that has no revision; why it was refused is kept in `error`. */
async function ask(run: () => Promise<void>): Promise<boolean> {
  useSetup.setState({ busy: true, error: null });
  try {
    await run();
    return true;
  } catch (e) {
    useSetup.setState({ error: message(e) });
    return false;
  } finally {
    useSetup.setState({ busy: false });
  }
}

/** What is there, in a moment and without reading it; `null` when that can't be told. */
export async function lookAtProject(): Promise<SetupLook | null> {
  const root = useProject.getState().project?.root;
  const look = await factoryClient()
    .setupLook()
    .catch(() => null);
  if (useProject.getState().project?.root !== root) return null;
  if (look) useSetup.setState({ look });
  return look;
}

/** Takes the start back: the plan is open again, as it was. */
export async function undoStart(): Promise<boolean> {
  if (!(await ask(() => factoryClient().undoStart()))) return false;
  turn++;
  useSetup.setState((s) => ({ open: null, foundShown: false, setup: s.setup && { ...s.setup, acceptedMs: null } }));
  // The setup first: without one that is open the Work tab would go with the factory.
  await loadSetup();
  await refreshFactory();
  return true;
}

/** Removes what was read. Nothing in the project changes. */
export async function forgetFound(): Promise<boolean> {
  if (!(await ask(() => factoryClient().setupForget()))) return false;
  turn++;
  useSetup.setState({ ...EMPTY, setup: null });
  return true;
}

/** Makes the project's repository, with a first commit of `files`. */
export async function makeRepository(files: string[], text: string): Promise<boolean> {
  const made = await ask(() => factoryClient().setupRepository(files, text));
  if (made) useSetup.setState({ repositoryMade: true });
  return made;
}

/** Read or being read, and nothing was started from it. */
export const isUnaccepted = (setup: Setup | null | undefined): setup is Setup => !!setup && setup.acceptedMs == null;

/** The workflow file, where the start notes the Jira site of a project that has tickets and names none. */
const WORKFLOW = ".openidea/workflow.toml";

/** Whether starting writes the Jira site beside the factory's own folder. */
export const addsSite = ({ files }: Setup): boolean => files.some((f) => f.path === WORKFLOW);

/** The cards the team starts with, in the Lead's order. */
export const teamCards = (setup: Setup): FoundTask[] =>
  planned(setup)
    .filter((f) => f.whose === "team")
    .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));

const isQuestion = (line: SetupLine) => line.question === "first" && !line.answered;

export function setupPhase({ setup }: { setup: Setup | null | undefined }): SetupPhase {
  if (!setup) return "start";
  if (setup.acceptedMs != null) return "started";
  if (setup.reading) return "reading";
  if (setup.stopped) return "stopped";
  return setup.talk?.some(isQuestion) && !teamCards(setup).length ? "question" : "ready";
}

/** Neither answered nor left to the Lead. */
const isOpen = (c: Correction): boolean => c.answer === null && !c.unsure;

const openCorrections = (setup: Setup): Correction[] => setup.corrections.filter(isOpen);

/** What has to happen before the review can be accepted. */
export function blockers(setup: Setup): string[] {
  const out: string[] = [];
  if (setup.reading) out.push(tx("The history is still being read."));
  const needed = openCorrections(setup).filter((c) => c.required).length;
  if (needed === 1) out.push(tx("1 question about your history needs an answer."));
  else if (needed) out.push(tx`${needed} questions about your history need an answer.`);
  if (setup.external === "inspect") out.push(tx("Another tool already runs this project."));
  // The goal of an existing project comes from its first card.
  if (setup.idea !== null && !setup.delegation.goal.trim()) out.push(tx("The goal is empty."));
  return out;
}

const planned = (setup: Setup): FoundTask[] =>
  setup.found.filter((t) => t.accepted && (t.state === "toDo" || t.state === "started"));

/** Follows the window's project; a review left open is found again after a restart. */
export function startSetupStore(): () => void {
  // A window without a project has no setup, and the host would refuse to look for one.
  if (useProject.getState().project) void loadSetup();
  const off = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    useSetup.setState(EMPTY);
    if (s.project) void loadSetup();
  });
  const offChanged = onIdeEvent("factoryChanged", () => {
    if (isUnaccepted(useSetup.getState().setup)) void loadSetup();
  });
  // Another window can take the start back.
  const offFactory = useFactory.subscribe((s, before) => {
    if (s.factory === null && before.factory && useSetup.getState().setup) void loadSetup();
  });
  // Events sent while the server was out of reach never came.
  const offRemote = useRemote.subscribe((s, before) => {
    if (before.lost && !s.lost && s.session) void loadSetup();
  });
  return () => {
    off();
    offChanged();
    offFactory();
    offRemote();
    turn++;
  };
}
