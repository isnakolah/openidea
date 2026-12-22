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
  type SetupStart,
} from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { factoryClient } from "../client";
import { refreshFactory, useFactory } from "../store";

/** Reading the history, checking what was found, the review itself. */
export type SetupStep = "read" | "check" | "review";

interface SetupState {
  /** `undefined` until it was asked for; `null` when no review is open. */
  setup: Setup | null | undefined;
  step: SetupStep;
  /** What the evidence side shows: a correction or a found task. */
  shown: string | null;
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
}

const EMPTY: SetupState = {
  setup: undefined,
  step: "read",
  shown: null,
  busy: false,
  error: null,
  moved: false,
  stopped: false,
  before: null,
};

export const useSetup = create<SetupState>(() => EMPTY);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Answers of an earlier project or request are dropped. */
let turn = 0;

function show(setup: Setup | null) {
  useSetup.setState((s) => ({
    setup,
    // A review left open earlier goes on where the person has something to do.
    step: s.setup || !setup || setup.reading ? s.step : openCorrections(setup).length ? "check" : "review",
    before: s.before ?? (setup && !setup.reading ? pick(setup) : null),
  }));
}

const pick = ({ limits, team, delegation }: Setup) => ({ limits, team, delegation });

export async function loadSetup(): Promise<Setup | null> {
  const mine = ++turn;
  try {
    const setup = await factoryClient().setup();
    if (mine !== turn) return null;
    const { setup: now } = useSetup.getState();
    // An edit answered while this was on its way.
    if (setup && now?.id === setup.id && setup.revision < now.revision) return now;
    show(setup);
    return setup;
  } catch (e) {
    if (mine === turn) {
      useSetup.setState((s) => ({ setup: s.setup ?? null, error: message(e) }));
    }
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

/** Starts reading, or continues from what an earlier reading kept. */
export async function startSetup(start: SetupStart): Promise<Setup | null> {
  turn++;
  const setup = await request(() => factoryClient().setupStart(start));
  if (setup) {
    show(setup);
    useSetup.setState({ stopped: false, step: setup.idea === null ? "read" : "review" });
  }
  return setup;
}

export async function editSetup(edit: SetupEdit): Promise<boolean> {
  const { setup, busy } = useSetup.getState();
  if (!setup || busy) return false;
  const next = await request(() => factoryClient().setupEdit(setup.revision, edit));
  if (next) show(next);
  return next !== null;
}

export async function cancelReading(): Promise<void> {
  turn++;
  const done = await request(async () => {
    await factoryClient().setupCancel();
    return true;
  });
  if (!done) return void loadSetup();
  useSetup.setState((s) => ({ stopped: true, setup: s.setup && { ...s.setup, reading: false } }));
}

/** Accepts the review as it is shown. True once the factory runs. */
export async function acceptSetup(): Promise<boolean> {
  const { setup, busy } = useSetup.getState();
  if (!setup || busy || blockers(setup).length) return false;
  const done = await request(async () => {
    await factoryClient().activate(setup.revision);
    return true;
  });
  if (!done) return false;
  turn++;
  useSetup.setState({ ...EMPTY, setup: null });
  await refreshFactory();
  // The board's note says that nothing else changed, so it stays away when an existing file did.
  const untouched = setup.files.every((f) => !f.exists);
  useFactory.setState({ started: untouched ? setup.files.length : null });
  return true;
}

/** Neither answered nor left to the Lead. */
export const isOpen = (c: Correction): boolean => c.answer === null && !c.unsure;

export const openCorrections = (setup: Setup): Correction[] => setup.corrections.filter(isOpen);

/** What has to happen before the review can be accepted. */
export function blockers(setup: Setup): string[] {
  const out: string[] = [];
  if (setup.reading) out.push(tx("The history is still being read."));
  const needed = openCorrections(setup).filter((c) => c.required).length;
  if (needed === 1) out.push(tx("1 question about your history needs an answer."));
  else if (needed) out.push(tx`${needed} questions about your history need an answer.`);
  if (setup.external === "inspect") out.push(tx("Another tool already runs this project."));
  if (!setup.delegation.goal.trim()) out.push(tx("The goal is empty."));
  return out;
}

export const planned = (setup: Setup): FoundTask[] =>
  setup.found.filter((t) => t.accepted && (t.state === "toDo" || t.state === "started"));

export const delivered = (setup: Setup): FoundTask[] =>
  setup.found.filter((t) => t.accepted && (t.state === "delivered" || t.state === "verified"));

/** Follows the window's project; a review left open is found again after a restart. */
export function startSetupStore(): () => void {
  void loadSetup();
  const off = useProject.subscribe((s, before) => {
    if (s.project?.root === before.project?.root) return;
    useSetup.setState(EMPTY);
    void loadSetup();
  });
  const offChanged = onIdeEvent("factoryChanged", () => {
    if (useSetup.getState().setup) void loadSetup();
  });
  // Events sent while the server was out of reach never came.
  const offRemote = useRemote.subscribe((s, before) => {
    if (before.lost && !s.lost && s.session) void loadSetup();
  });
  return () => {
    off();
    offChanged();
    offRemote();
    turn++;
  };
}
