/** What the person does with a file of the sheet. Each says what follows, and can be taken back until the push. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { CommitSheet, Decision, LeftFile, SheetCommit, TaskDetail } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { answerDecision } from "../../shared/decide";
import { taskTitle } from "../../shared/names";
import { act, onlyHere, onOtherProject, useFactory } from "../../store";
import { sinceOf, type Leaving, type SheetRow } from "./sheet";

/** Files on their way out of a commit, by task: the sheet has them until the commits are written anew. */
const useLeaving = create<Readonly<Record<number, readonly Leaving[]>>>(() => ({}));
onOtherProject(() => useLeaving.setState({}, true));

const NONE: readonly Leaving[] = [];
export const useLeavingOf = (task: number) => useLeaving((s) => s[task] ?? NONE);
/** Forgets them (tests). */
export const forgetLeaving = () => useLeaving.setState({}, true);

const setLeaving = (task: number, to: (now: readonly Leaving[]) => readonly Leaving[]) =>
  useLeaving.setState((s) => ({ [task]: to(s[task] ?? NONE) }));

const sheetOf = (task: number): CommitSheet | null => useFactory.getState().details.get(task)?.sheet ?? null;

/** Says what was done. The sheet names the move that can be taken back. */
function tell(task: number, title: string, onUndone?: () => void) {
  const sheet = sheetOf(task);
  const undo = sheet?.undo;
  const takeBack = async () => {
    if (undo && (await act({ type: "commitUndo", task, undo }))) onUndone?.();
  };
  notifications().notify({
    level: "info",
    title,
    body: sheet?.pushed ? tx("The commits are pushed, so this can't be undone.") : undefined,
    userInitiated: true,
    system: false,
    actions: undo ? [{ label: tx("Undo"), undo: true, run: onlyHere(() => void takeBack()) }] : undefined,
  });
}

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function tellGoesIn(task: number, path: string) {
  const name = nameIn(path);
  tell(
    task,
    sheetOf(task)?.adding.includes(path)
      ? tx`${name} goes in. The Committer adds a commit, then the Tester starts again.`
      : tx`${name} goes in with the next hand-over.`,
  );
}

/** Why the message of a commit stays as it is. */
export const PUSHED = "It is pushed. Only new commits can be added.";
export const sayPushed = () =>
  notifications().notify({ level: "info", title: tx(PUSHED), userInitiated: true, system: false });

/** Whether it was done: `false` when the factory refused, which it said itself. */
type Moved = Promise<boolean>;

export async function include(task: number, { path }: SheetRow): Moved {
  if (!(await act({ type: "commitInclude", task, paths: [path] }))) return false;
  tellGoesIn(task, path);
  return true;
}

export async function leaveOut(task: number, { path, name }: SheetRow): Moved {
  if (!(await act({ type: "commitLeaveOut", task, paths: [path] }))) return false;
  const sheet = sheetOf(task);
  if (sheet?.commits.some((c) => c.files.some((f) => f.path === path)))
    setLeaving(task, (now) => [...now.filter((l) => l.path !== path), { path, since: sinceOf(sheet) }]);
  tell(task, tx`${name} is left out. It stays in the folder.`, () =>
    setLeaving(task, (now) => now.filter((l) => l.path !== path)),
  );
  return true;
}

export async function discard({ card }: TaskDetail, { path, name, state }: SheetRow): Moved {
  if (!(await act({ type: "commitDiscard", task: card.id, paths: [path] }))) return false;
  const branch = card.pullRequest?.target;
  tell(
    card.id,
    state === "added"
      ? tx`${name} is deleted.`
      : branch
        ? tx`${name} is back to how ${branch} has it.`
        : tx`${name} is back to how it was before.`,
  );
  return true;
}

function tellMoved(task: number, made: number | null, name: string) {
  const { factory } = useFactory.getState();
  const card = factory && [...factory.cards, ...factory.setAside].find((c) => c.id === made);
  tell(
    task,
    card
      ? tx`${taskTitle(card)} is on the board, with this change.`
      : tx`${name} is on the board as a task of its own.`,
  );
}

export async function moveToTask(task: number, { path, name }: SheetRow): Moved {
  const receipt = await act({ type: "commitMoveToTask", task, paths: [path] });
  if (!receipt) return false;
  tellMoved(task, receipt.made === null ? null : Number(receipt.made), name);
  return true;
}

export async function notSecret(task: number, { file, secrets }: LeftFile): Moved {
  const { path } = file;
  if (!(await act({ type: "commitNotSecret", task, path, prints: secrets.map((s) => s.print) }))) return false;
  tellNotSecret(task, path);
  return true;
}

const tellNotSecret = (task: number, path: string) =>
  tell(task, tx`Not a secret. ${nameIn(path)} goes in, and this value is not asked about again.`);

/** The first line alone is edited; what the Committer wrote under it stays. */
export async function editMessage(task: number, { commit, body }: SheetCommit, subject: string): Moved {
  const message = body ? `${subject}\n\n${body}` : subject;
  if (!(await act({ type: "commitMessage", task, commit, message }))) return false;
  tell(task, tx("Message changed. The files are the same, so the checks go on."));
  return true;
}

/** Answers the sheet's question. `false`: nothing was decided. */
export async function answer(task: number, { name, path }: SheetRow, decision: Decision, option: string): Moved {
  const outcome = await answerDecision(decision, option);
  if (outcome === "stale")
    notifications().notify({ level: "info", title: tx("The question changed in the meantime. Read it again.") });
  if (outcome !== "done") return false;
  switch (option) {
    case "include":
      tellGoesIn(task, path);
      break;
    case "move":
      tellMoved(task, sheetOf(task)?.left.find((f) => f.file.path === path)?.movedTo ?? null, name);
      break;
    case "moveKey":
      tell(task, tx`The Builder moves the key to .env.local. The Committer adds ${name} without it.`);
      break;
    case "notSecret":
      tellNotSecret(task, path);
      break;
    default:
      tell(task, tx("Left out. The commits stay as they are."));
  }
  return true;
}
