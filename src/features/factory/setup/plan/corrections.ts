/** What the person puts right before the start. Each correction is its own change, and says what it did. */
import { executeAction, getAction } from "@/platform/actions";
import { t, tx } from "@/platform/i18n";
import type { FoundEvidence, FoundTask, SetupCommand, SetupEdit } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../../client";
import { worded } from "../../shared/hostWords";
import { TRACKERS } from "../../shared/trackers";
import { editSetup, loadSetup, startSetup, teamCards, useSetup } from "../store";
import { isFinished } from "./foundCard";

export function tell(title: string, undo?: () => unknown): void {
  notifications().notify({
    level: "info",
    title,
    userInitiated: true,
    system: false,
    actions: undo && [{ label: tx("Undo"), undo: true, run: () => void undo() }],
  });
}

/** One sentence with its full stop. */
export const sentence = (text: string): string =>
  /[.!?。！？]$/.test(text) ? text : t("factory.found.sentence", { text });

const refuse = (why: string) => tell(sentence(worded(why)));

/** The change asked for last. */
let last: Promise<unknown> = Promise.resolve();

/** Makes one change, after those that are still on their way. `title`: the card it is about. */
export async function change(edit: SetupEdit, title?: string): Promise<boolean> {
  const sent = editSetup(edit);
  last = sent;
  if (await sent) return true;
  const { error, moved, setup } = useSetup.getState();
  // Said here, beside what the person pressed.
  if (error !== null) useSetup.setState({ error: null });
  // An order names other cards, too.
  const gone = error?.match(/^There is no card (.+) in this review$/)?.[1];
  const named = gone && (setup?.found.find((f) => f.id === gone)?.title ?? title);
  if (named) {
    tell(tx`${named} is not on the board any more.`);
    void loadSetup();
  } else if (error !== null) refuse(error);
  else if (moved && setup) tell(tx("The plan changed in the meantime, so nothing was done. Try it again."));
  return false;
}

/** The team's cards in the Lead's order. */
function planOrder(): string[] {
  const { setup } = useSetup.getState();
  return setup ? teamCards(setup).flatMap((f) => (isFinished(f) ? [] : [f.id])) : [];
}

/** The order that the next change will find, once those still on their way are made. */
const orderBefore = (): Promise<string[]> => last.then(planOrder);

/** `now` with `card` where it stood in `before`, also when it left since; what was moved stays where it is. */
function putBack(now: readonly string[], before: readonly string[], card: string): string[] {
  const rest = now.filter((id) => id !== card);
  const was = before.indexOf(card);
  if (was < 0) return [...now];
  const ahead = new Set(before.slice(0, was));
  const behind = new Set(before.slice(was + 1));
  const after = rest.findLastIndex((id) => ahead.has(id));
  const next = rest.findIndex((id) => behind.has(id));
  const here = now.indexOf(card);
  const at = after >= 0 ? after + 1 : next >= 0 ? next : here >= 0 ? here : rest.length;
  return [...rest.slice(0, at), card, ...rest.slice(at)];
}

/** What stays with the person when the team takes the card over. */
function inPlan({ title, work }: FoundTask): string {
  const count = work?.uncommitted ?? 0;
  if (work?.branch && work.kind !== "conversation")
    return count > 0
      ? t("factory.found.inPlanBranchFiles", { title, count })
      : tx`${title} is in the plan. Your branch stays as it is.`;
  return count > 0 ? t("factory.found.inPlanFiles", { title, count }) : tx`${title} is in the plan.`;
}

export async function handToTeam(found: FoundTask): Promise<void> {
  const { id: task, title, whose = "you" } = found;
  if (await change({ type: "whose", task, whose: "team" }, title))
    tell(inPlan(found), () => void change({ type: "whose", task, whose }, title));
}

export async function leaveAlone({ id: task, title }: FoundTask): Promise<void> {
  const before = orderBefore();
  if (!(await change({ type: "whose", task, whose: "you" }, title))) return;
  // Whose it is and its place come back in one step.
  tell(tx`The team leaves ${title} alone.`, async () => {
    const tasks = putBack(await orderBefore(), await before, task);
    await change({ type: "order", tasks, toTeam: task }, title);
  });
}

export async function doFirst({ id: task, title }: FoundTask): Promise<void> {
  const before = orderBefore();
  if (await change({ type: "first", task }, title))
    tell(tx`${title} goes first.`, async () => {
      const now = await orderBefore();
      // Not the team's any more: only that it was put first is taken back.
      const tasks = now.includes(task) ? putBack(now, await before, task) : now;
      await change({ type: "order", tasks, undoFirst: task }, title);
    });
}

export async function takeOff({ id: task, title }: FoundTask): Promise<void> {
  if (await change({ type: "accept", task, accepted: false }, title))
    tell(
      tx`${title} is off the board. Nothing else changed.`,
      () => void change({ type: "accept", task, accepted: true }, title),
    );
}

export async function makeOne(found: FoundTask, other: FoundTask): Promise<void> {
  if (await change({ type: "same", task: found.id, other: other.id }, found.title))
    tell(
      tx`${found.title} and ${other.title} are one card now.`,
      () => void change({ type: "correct", correction: `own:merge:${found.id}:${other.id}`, apply: false }),
    );
}

export async function notPart({ id: task, title }: FoundTask, { id: evidence, text }: FoundEvidence): Promise<void> {
  if (await change({ type: "notPart", task, evidence }, title))
    tell(
      tx`${worded(text)} is not part of ${title} any more. The Lead sorts it out.`,
      () => void change({ type: "correct", correction: `apart:${task}:${evidence}`, apply: true }),
    );
}

/** Nothing is asked of the tracker any more, and its cards leave the plan. */
export async function leaveSourceOut(source: string): Promise<void> {
  const name = TRACKERS[source] ?? source;
  if (await change({ type: "skip", source }))
    tell(tx`${name} is left out. Nothing is asked of it.`, () => void readSourceAgain(source));
}

/** Takes a tracker back that was left out, and reads it. */
export async function readSourceAgain(source: string): Promise<void> {
  if (!(await change({ type: "bringBack", source }))) return;
  await readingOver();
  const { setup } = useSetup.getState();
  if (setup?.sources.some((s) => s.id === source && s.state === "waiting"))
    await startSetup({ idea: setup.idea, kind: setup.kind.id, sources: null, host: null });
}

/** Has the factory work from another branch: its work and its proof are read and tried again there. */
export async function workFrom(branch: string): Promise<void> {
  if (!(await change({ type: "setBranch", branch }))) return;
  const { setup } = useSetup.getState();
  if (setup && !setup.reading) await startSetup({ idea: setup.idea, kind: setup.kind.id, sources: null, host: null });
}

/** One reading at a time: what is asked for during one is read after it. */
const readingOver = (): Promise<void> =>
  new Promise((done) => {
    if (!useSetup.getState().setup?.reading) return done();
    const off = useSetup.subscribe(({ setup }) => {
      if (setup?.reading) return;
      off();
      done();
    });
  });

let protecting: Promise<unknown> = Promise.resolve();

/** Whether the team asks before it touches `path`. Each change starts from what the one before it left. */
export function askFirst(path: string, on: boolean): Promise<boolean> {
  const sent = protecting.then(() => {
    const delegation = useSetup.getState().setup?.delegation;
    if (!delegation) return false;
    const rest = delegation.protected.filter((p) => p !== path);
    return change({ type: "setDelegation", delegation: { ...delegation, protected: on ? [...rest, path] : rest } });
  });
  protecting = sent;
  return sent;
}

/** The pull request in its own tab where the project reads it there, else in the browser. */
export async function review({ work, sources }: FoundTask): Promise<void> {
  if (!work || work.pullRequest === null) return;
  const { pullRequest, url } = work;
  const from = (provider: string) => sources.some((s) => s.provider === provider);
  if (from("GitHub") && getAction("github.pullRequest.show"))
    return void executeAction("github.pullRequest.show", pullRequest);
  if (
    from("Azure DevOps") &&
    (await executeAction("azureDevOps.pullRequest.open", url ? { url } : { id: pullRequest }))
  )
    return;
  if (url) await openExternalUrl(url);
}

/** Runs the build or the tests in a copy of the project; the result comes with the setup. */
export async function tryOut(which: SetupCommand[]): Promise<void> {
  try {
    await factoryClient().setupTry(which);
    void loadSetup();
  } catch (e) {
    refuse(e instanceof Error ? e.message : String(e));
  }
}

/** The Lead's answer comes with the setup. False keeps what was written. */
export async function askLead(text: string): Promise<boolean> {
  try {
    await factoryClient().setupAsk(text);
    void loadSetup();
    return true;
  } catch (e) {
    refuse(e instanceof Error ? e.message : String(e));
    return false;
  }
}
