/**
 * Turns the steps at the user's pace. The agent never moves the page: the next step comes once
 * the one shown had time to be read, or when the user asks for it.
 */
import { showStep } from "./showStep";
import { isFollowing, FOLLOWING } from "./followState";
import { atLatest, goesAlong, readingLeft, useFollow } from "./followStore";
import { readTime, stepOfCall, type Step } from "./steps";

/** The user has the lead: the steps stand still, but for the one they asked for. */
let leading: () => boolean = () => false;
export const setLeading = (fn: () => boolean) => void (leading = fn);
/** One Step was pressed: the step it makes shows when it comes. */
let asked = false;
let timer: ReturnType<typeof setTimeout> | null = null;

const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

const indexOf = (steps: readonly Step[], id: string | null) => (id === null ? -1 : steps.findIndex((s) => s.id === id));

/** The step shown. */
export const currentStep = (s = useFollow.getState()): Step | undefined => s.steps.find((x) => x.id === s.at);

/** How many steps the agent is ahead of the one shown. */
export const stepsAhead = (s = useFollow.getState()): number => s.steps.length - 1 - indexOf(s.steps, s.at);

/** Whether a new step would show at once: the user is with the agent and has read what is there. */
export function readyForNext(s = useFollow.getState()): boolean {
  if (!goesAlong(s) || !isFollowing(s.follow) || s.held || !visible() || !atLatest(s)) return false;
  if (leading()) return asked;
  if (s.pace !== "read") return s.pace === "live";
  return !s.reading || s.reading.id !== s.at || readingLeft(s.reading) === 0;
}

/** Shows `id`. `hold`: the user went there themselves, to read it at leisure. */
export function goToStep(id: string, hold = false) {
  const s = useFollow.getState();
  const i = indexOf(s.steps, id);
  if (i < 0) return;
  asked = false;
  useFollow.setState({
    at: id,
    furthest: i > indexOf(s.steps, s.furthest) ? id : s.furthest,
    held: (hold || !goesAlong(s)) && s.pace !== "manual",
    follow: FOLLOWING,
    open: true,
    opened: null,
    reading: null,
  });
  void showStep(s.steps[i]!);
  tick();
}

export function turnStep(delta: -1 | 1) {
  const s = useFollow.getState();
  const to = s.steps[indexOf(s.steps, s.at) + delta];
  if (to) goToStep(to.id, delta < 0);
}

export function skipToNow() {
  const last = useFollow.getState().steps.at(-1);
  if (last) goToStep(last.id);
}

/** Continue: they have read the step, so the next one comes now if there is one. */
export function continueSteps() {
  if (atLatest()) useFollow.setState({ held: false });
  else turnStep(1);
}

/** Back to the step the user left. */
export function goBack() {
  const { at, steps } = useFollow.getState();
  const id = at ?? steps[0]?.id;
  if (id) goToStep(id);
  else useFollow.setState({ follow: FOLLOWING, opened: null });
}

/** The switch, on: to what the agent does now, and on with it. */
export function startFollowing() {
  useFollow.setState({ on: true });
  const { steps } = useFollow.getState();
  if (steps.length) skipToNow();
  else useFollow.setState({ follow: FOLLOWING, held: false, opened: null });
}

/** Shows the step that made call `id`, if it is one. */
export function goToCall(id: string): boolean {
  const step = stepOfCall(useFollow.getState().steps, id);
  if (step) goToStep(step.id, true);
  return !!step;
}

export const askForStep = () => void (asked = true);

/** Runs or stops the reading time, and turns the page when it is up. Called on every change. */
export function tick(now = Date.now()) {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const s = useFollow.getState();
  const i = indexOf(s.steps, s.at);
  const step = s.steps[i];
  const next = s.steps[i + 1];
  const going = goesAlong(s) && isFollowing(s.follow) && !s.held && visible();
  if (going && next && leading() && asked) return goToStep(next.id);
  const runs = going && !leading();
  if (runs && next && s.pace === "live") return goToStep(s.steps.at(-1)!.id);
  if (!step) {
    if (runs && next && s.pace === "read") goToStep(next.id);
    return;
  }
  let { reading } = s;
  // The time starts once there is something to read: a build is watched while it runs.
  const settled = !step.running || !!next;
  if (settled && reading?.id !== step.id) {
    const total = readTime(step);
    reading = { id: step.id, total, left: total, since: null };
  }
  if (!reading || reading.id !== step.id) return;
  const left = readingLeft(reading, now);
  const should = runs && s.pace === "read" && left > 0;
  if (should !== (reading.since !== null) || (left === 0 && reading.left !== 0))
    reading = { ...reading, left, since: should ? now : null };
  if (reading !== s.reading) useFollow.setState({ reading });
  if (!runs || s.pace !== "read") return;
  if (left > 0) timer = setTimeout(() => tick(), left);
  else if (next) goToStep(next.id);
}

export function stopPacer() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  asked = false;
}
