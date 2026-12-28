/** Designs are approved and become stories on the board, and an approval is taken back. */
import { executeAction } from "@/platform/actions";
import { tx, txTemplate } from "@/platform/i18n";
import type { DesignApprove, DesignApproved } from "@/platform/ipc";
import { projectIdentity, useProject } from "@/platform/project";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";
import { plainNames } from "../shared/names";
import { refreshFactory, refused } from "../store";
import { loadBook, useDesign } from "./state";

const here = () => projectIdentity(useProject.getState().project);

async function readAgain() {
  await refreshFactory();
  await loadBook();
}

/** The host's refusal in the person's language, with tasks by their names. */
export function saidBy(e: unknown): string {
  const why = e instanceof Error ? e.message : String(e);
  const said = worded(why);
  return plainNames(said === why ? txTemplate(why) : said);
}

function tell(title: string, body: string, action: { label: string; run: () => void }) {
  notifications().notify({
    level: "info",
    tone: "ok",
    key: "factory.design.approved",
    title,
    body,
    verbatim: true,
    userInitiated: true,
    system: false,
    actions: [action],
  });
}

const openBoard = () => ({ label: tx("Open the Board"), run: () => void executeAction("factory.board.open") });

export const storiesText = (count: number) => tx`${count} stories, in the order of the list.`;

function wordsOf({ stories, kept }: DesignApproved): string {
  if (kept) return tx("Approved. Its story goes to the board when the factory starts.");
  const number = stories.length === 1 ? stories[0]!.number : null;
  return number === null ? storiesText(stories.length) : plainNames(tx`#${number} is on the board.`);
}

/** Runs one approval at a time; throws what the host refuses, for the box to say. */
export async function approve(title: string, request: DesignApprove, onMade?: () => void): Promise<void> {
  if (useDesign.getState().approving) return;
  const project = here();
  useDesign.setState({ approving: true });
  try {
    const approved = await factoryClient().designApprove(request);
    onMade?.();
    await readAgain();
    if (here() === project) tell(title, wordsOf(approved), openBoard());
  } finally {
    useDesign.setState({ approving: false });
  }
}

/** Takes stories back as a whole; one that a Builder has just picked up stays, and it is said. */
export async function takeBack(title: string, approvals: readonly string[]): Promise<void> {
  if (useDesign.getState().approving || !approvals.length) return;
  const project = here();
  const again: DesignApprove[] = [];
  const refusals = new Set<string>();
  useDesign.setState({ approving: true });
  try {
    for (const approval of approvals)
      try {
        // One after the other: each is a change of the same record.
        // oxlint-disable-next-line no-await-in-loop
        again.push((await factoryClient().designTakeBack(approval)).again);
      } catch (e) {
        refusals.add(saidBy(e));
      }
    await readAgain();
  } finally {
    useDesign.setState({ approving: false });
  }
  if (here() !== project) return;
  if (again.length)
    tell(title, tx("The approval is taken back."), {
      label: tx("Approve Again"),
      // Never into another project that was opened meanwhile.
      run: () => void (here() === project && approveAgain(title, again)),
    });
  if (refusals.size)
    notifications().notify({
      level: "warning",
      key: "factory.design.begun",
      title,
      body: [...refusals].join("\n"),
      verbatim: true,
      userInitiated: true,
      system: false,
    });
}

/** The same choices as before, without the box. */
async function approveAgain(title: string, requests: readonly DesignApprove[]) {
  try {
    for (const request of requests)
      // In the order they had on the board.
      // oxlint-disable-next-line no-await-in-loop
      await approve(title, request);
  } catch (e) {
    refused(tx("The factory did not take the change"), e);
  }
}
