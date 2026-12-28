/**
 * Draws screens of the product for the design book. The host asks (`designCapture`), the first window that claims the
 * job has the product running, opens each state in a page nobody sees, cuts it out and sends the files back.
 */
import { NOW, seedOf } from "../../../../capture/seed";
import type { Fonts, PageLink, RawDrawing, RawIcon, RawSheet } from "../../../../capture/inpage";
import { executeActionOrThrow } from "@/platform/actions";
import {
  call,
  commands,
  type CaptureCall,
  type DesignCaptured,
  type DesignCaptureJob,
  type DesignRawFile,
  type DesignScheme,
  type DesignScreen,
  type DesignScreenState,
} from "@/platform/ipc";
import {
  runConfigurationChecks,
  useDesignCapture,
  useWebRunConfigs,
  webAppAt,
  webAppRun,
  type WebAppRun,
} from "@/workbench/contributions";
import type { LoadState } from "../model";
import { browserNative, type CaptureView } from "../native";
import { dropOf, inOrder, type Failure, type Shot, type Taken } from "./drop";
import { findScreens } from "./find";

/** Everything the job touches outside itself. */
export interface Hands {
  claim(job: number): Promise<DesignCaptureJob | null>;
  put(job: number, files: DesignRawFile[]): Promise<unknown>;
  end(job: number, found: DesignScreen[], problem: string | null, scheme: DesignScheme): Promise<DesignCaptured>;
  /** The run configuration that serves the product: the one of that name, else the first with an address. */
  product(name: string | null): { id: string; name: string } | null;
  urlAt(config: string, place: string | null): string | null;
  runAt(config: string, place: string | null): WebAppRun | null;
  start(config: string, place: string | null): Promise<unknown>;
  open(view: CaptureView): Promise<number>;
  navigate(view: number, url: string): Promise<LoadState>;
  ask(view: number, call: CaptureCall): Promise<string>;
  close(view: number): Promise<unknown>;
  /** What the IDE looks like now. */
  scheme(): DesignScheme;
}

/** The runs of a factory's own checks, which come and go with its tasks. */
const OF_TASK = "factory:";

export const hands: Hands = {
  claim: (job) => call(commands.factoryDesignCaptureClaim(job)),
  put: (job, files) => call(commands.factoryDesignCapturePut(job, files)),
  end: (job, found, problem, scheme) => call(commands.factoryDesignCaptureEnd(job, found, problem, scheme)),
  product: (name) => {
    if (name)
      return (
        runConfigurationChecks()
          ?.configurations()
          .find((config) => config.name === name) ?? null
      );
    return useWebRunConfigs.getState().configs.find((config) => !config.id.startsWith(OF_TASK)) ?? null;
  },
  urlAt: webAppAt,
  runAt: webAppRun,
  start: async (id, place) => {
    if (place === null) return executeActionOrThrow("run.startInBackground", { id });
    const config = runConfigurationChecks()
      ?.configurations()
      .find((one) => one.id === id);
    if (!config) throw new Error("Its run configuration is not there any more.");
    return executeActionOrThrow("run.runConfig", {
      config: { ...config, params: { ...config.params, opensIn: "none" } },
      place,
    });
  },
  open: browserNative.captureOpen,
  navigate: (view, url) => browserNative.navigate(view, url, true),
  ask: browserNative.captureRun,
  close: browserNative.close,
  scheme: () => (document.documentElement.dataset.theme === "light" ? "light" : "dark"),
};

const LOOK_MS = 250;
/** A product that builds first can take minutes. The host gives the whole job ten. */
const START_MS = 5 * 60_000;
/** What a job started stays for the next one this long. */
export const KEEP_MS = 2 * 60_000;
/** Without a height a window is this high, and the whole page is drawn. */
const HEIGHT = 800;
/** One call to the host carries about this much. */
const BATCH = 4 << 20;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ---------------------------------------------------------------------------
// The product

/** Runs that a capture started, by checkout and configuration. */
const ours = new Map<string, { session: string; over?: ReturnType<typeof setTimeout> }>();

/** For tests. */
export function forgetStarted() {
  for (const { over } of ours.values()) clearTimeout(over);
  ours.clear();
}

/** Why nothing can be drawn at all, with what the product printed on lines of its own. */
class NotStarted extends Error {}

const notStarted = (why: string, run: WebAppRun | null) => new NotStarted([why, ...(run?.tail ?? [])].join("\n"));

interface Product {
  url: string;
  /** The job is done with it. */
  release(): void;
}

async function productOf({ at, main, mayStart, opening }: DesignCaptureJob, hands: Hands): Promise<Product> {
  const config = hands.product(opening.run);
  if (!config) {
    throw new NotStarted(
      opening.run ? `No run configuration is called ${opening.run}.` : "No run configuration serves a page.",
    );
  }
  const place = main ? null : at;
  const key = `${place ?? ""}\n${config.id}`;
  clearTimeout(ours.get(key)?.over);
  const release = () => {
    const mine = ours.get(key);
    if (!mine) return;
    clearTimeout(mine.over);
    mine.over = setTimeout(() => {
      ours.delete(key);
      const run = hands.runAt(config.id, place);
      // Started again by somebody, it is theirs.
      if (run?.running && run.session === mine.session) void run.stop();
    }, KEEP_MS);
  };

  const running = hands.urlAt(config.id, place);
  if (running) return { url: running, release };
  if (!hands.runAt(config.id, place)?.running) {
    if (!mayStart) {
      throw new NotStarted("The product does not run here, and this capture may not start it. Start it first.");
    }
    try {
      await hands.start(config.id, place);
    } catch (error) {
      throw notStarted(wordsOf(error), hands.runAt(config.id, place));
    }
    const session = hands.runAt(config.id, place)?.session;
    if (session) ours.set(key, { session });
  }
  const until = Date.now() + START_MS;
  try {
    for (;;) {
      const url = hands.urlAt(config.id, place);
      if (url) return { url, release };
      const run = hands.runAt(config.id, place);
      if (!run?.running) throw notStarted(`${config.name} ended before it served a page.`, run);
      if (Date.now() > until) throw notStarted(`${config.name} served no page within 5 minutes.`, run);
      // oxlint-disable-next-line no-await-in-loop -- looks again until it answers
      await wait(LOOK_MS);
    }
  } catch (error) {
    release();
    throw error;
  }
}

// ---------------------------------------------------------------------------
// One page

interface Settled {
  loading: string | null;
  at: string;
}

const samePath = (a: string, b: string) => a.replace(/(.)\/$/, "$1") === b.replace(/(.)\/$/, "$1");
const SIGN_IN = /log-?in|sign-?in|\bsso\b|\bauth|account/i;

/** Why the page that shows is not the one that was asked for. */
function elsewhere(at: string, wanted: URL): string | null {
  const url = new URL(at);
  const isOther = url.origin !== wanted.origin;
  if (!isOther && samePath(url.pathname, wanted.pathname)) return null;
  const opened = isOther ? url.host : url.pathname;
  const advice =
    isOther || SIGN_IN.test(url.pathname)
      ? "Sign in once in the built-in browser."
      : "Give the screen that address if it is the right one.";
  return `Opened ${opened} instead of ${wanted.pathname}. ${advice}`;
}

function notLoaded(state: LoadState): string | null {
  switch (state.kind) {
    case "loaded":
    case "slow": {
      const { status } = state.report;
      return status !== null && status !== undefined && status >= 400 ? `It answered ${status}.` : null;
    }
    case "loading":
      return "It did not open within 30 seconds.";
    case "failed":
      return state.message;
    default:
      return "It did not open.";
  }
}

interface Session {
  job: DesignCaptureJob;
  hands: Hands;
  scheme: DesignScheme;
  /** Where the product serves. */
  base: string;
}

/** The moment the page believes it is, or null for the real one. */
function clockOf(clock: string | null): number | null {
  if (clock === "real") return null;
  const at = clock ? Date.parse(clock) : NaN;
  return Number.isNaN(at) ? NOW : at;
}

/** Opens `address` in a page of its own and gives it to `work` once it stands still. */
async function inPage<T>(
  { job, hands, scheme, base }: Session,
  address: string,
  { id, width, height }: { id: string; width: number; height: number },
  work: (ask: <A>(call: CaptureCall) => Promise<A>, first: Settled, wanted: URL) => Promise<T>,
): Promise<T> {
  const { fresh, clock } = job.opening;
  const wanted = new URL(address, base);
  const view = await hands.open({ width, height, scheme, fresh, seed: seedOf(id), clock: clockOf(clock) });
  const ask = async <A>(what: CaptureCall) => JSON.parse(await hands.ask(view, what)) as A;
  try {
    const wrong = notLoaded(await hands.navigate(view, wanted.href));
    if (wrong) throw new Error(wrong);
    return await work(ask, await ask<Settled>({ type: "settle" }), wanted);
  } finally {
    await hands.close(view).catch(() => {});
  }
}

type Cut = RawDrawing & Pick<Shot, "width" | "height" | "unread"> & { icons: RawIcon[] };

function shoot(session: Session, screen: DesignScreen, state: DesignScreenState): Promise<Shot> {
  const width = state.width ?? screen.width;
  const height = state.height ?? screen.height;
  const page = { id: `${screen.id}/${state.id}`, width, height: height ?? HEIGHT };
  return inPage(session, state.address ?? screen.address, page, async (ask, first, wanted) => {
    const wrong = elsewhere(first.at, wanted);
    if (wrong) throw new Error(wrong);
    let settled = first;
    for (const step of state.steps ?? []) {
      // oxlint-disable-next-line no-await-in-loop -- each step begins where the one before ended
      await ask({ type: "step", step });
    }
    if (state.steps?.length) {
      settled = await ask<Settled>({ type: "settle" });
      // A step may lead to another page of the product, but not out of it.
      if (new URL(settled.at).origin !== wanted.origin) throw new Error(elsewhere(settled.at, wanted)!);
    }
    const cut = await ask<Cut>({ type: "cut", part: screen.part, width, height });
    const { sheets, tokens } = await ask<{ sheets: RawSheet[]; tokens: Record<string, string> }>({ type: "sheets" });
    const fonts = await ask<Fonts>({ type: "fonts" });
    return { ...cut, state: state.id, title: state.title, sheets, tokens, fonts, loading: settled.loading };
  });
}

/** All states of a screen, or why it has none: a screen with half of its states would look finished. */
async function draw(session: Session, screen: DesignScreen): Promise<Taken | Failure> {
  if (screen.problem) return { screen: screen.id, why: screen.problem };
  const shots: Shot[] = [];
  for (const state of screen.states) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time, so they come out the same each time
      shots.push(await shoot(session, screen, state));
    } catch (error) {
      const why = wordsOf(error);
      return { screen: screen.id, why: screen.states.length > 1 ? `State ${state.id}: ${why}` : why };
    }
  }
  return { screen, shots };
}

/** The links of a page, and where it is. */
async function look(session: Session, address: string) {
  try {
    return await inPage(session, address, { id: address, width: 1280, height: HEIGHT }, async (ask, first, wanted) => {
      const at = new URL(first.at);
      if (at.origin !== wanted.origin) return null;
      return { address: at.pathname + at.search, links: await ask<PageLink[]>({ type: "links" }) };
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// The job

async function send(job: number, files: readonly DesignRawFile[], hands: Hands) {
  let batch: DesignRawFile[] = [];
  let size = 0;
  for (const file of files) {
    const more = file.text?.length ?? file.base64?.length ?? 0;
    if (batch.length && size + more > BATCH) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other: together they are what batches avoid
      await hands.put(job, batch);
      batch = [];
      size = 0;
    }
    batch.push(file);
    size += more;
  }
  if (batch.length) await hands.put(job, batch);
}

async function work(job: DesignCaptureJob, scheme: DesignScheme, hands: Hands): Promise<DesignCaptured> {
  const product = await productOf(job, hands);
  try {
    const session: Session = { job, hands, scheme, base: product.url };
    let found: DesignScreen[] = [];
    if (job.find) {
      const seen = await findScreens((address) => look(session, address), job.screens);
      if (!seen) throw new NotStarted("The product shows no page at /.");
      found = seen;
    }
    const screens = [...(job.find ? found : job.screens)].sort(inOrder);
    useDesignCapture.setState({ of: screens.length });
    const taken: Taken[] = [];
    const failed: Failure[] = [];
    for (const [done, screen] of screens.entries()) {
      useDesignCapture.setState({ done, screen: screen.id });
      // oxlint-disable-next-line no-await-in-loop -- as the states
      const drawn = await draw(session, screen);
      if ("why" in drawn) failed.push(drawn);
      else taken.push(drawn);
    }
    useDesignCapture.setState({ done: screens.length, screen: null });
    if (screens.length) await send(job.job, dropOf(taken, { root: job.at, scheme, failed }), hands);
    return await hands.end(job.job, found, null, scheme);
  } finally {
    product.release();
  }
}

const nothing = (why: string): DesignCaptured => ({
  new: [],
  changed: [],
  gone: [],
  same: 0,
  failed: [{ screen: "", why }],
  refused: [],
  notes: [],
});

/** Does job `id` when no other window has it. What came of it is in `useDesignCapture`. */
export async function capture(id: number, using: Hands = hands): Promise<void> {
  const job = await using.claim(id).catch(() => null);
  if (!job) return;
  useDesignCapture.setState({ job: id, done: 0, of: 0, screen: null });
  // A list that names no scheme gets the IDE's, and the host writes it down at the end.
  const scheme = (job.themed ? null : job.opening.scheme) ?? using.scheme();
  let last: DesignCaptured;
  try {
    last = await work(job, scheme, using);
  } catch (error) {
    const why = wordsOf(error);
    // The host may have ended it itself. Then its own words are the ones to show.
    last = await using.end(id, [], why, scheme).catch(() => nothing(why));
  }
  // Another job may have begun by now: this one's line is over all the same.
  useDesignCapture.setState((now) => (now.job === id ? { job: null, done: 0, of: 0, screen: null, last } : { last }));
}
