/**
 * The pull request draft's shared parts: its data as the agent sent it, the user's edits (the chat
 * card and the draft tab edit the same ones), the tab's editor input and title, the branch the
 * changes are compared with, Jira keys as links, and the commits the session's commits card lists.
 */
import type { CardSection, WorkflowCard } from "@/platform/ipc";
import { tx } from "@/platform/i18n";
import { notifyTabTitlesChanged, type ChatCardChoice, type EditorInput } from "@/workbench/contributions";
import { cardKey, useCardEdits, type DraftEdits } from "./state";

export interface PrDraftData {
  title: string;
  sections?: CardSection[];
  target?: string | null;
}

export const CREATE_ACTION = "create";

/** The draft as it shows: the user's edits, else the agent's text. */
export function draftEdits(task: string, cardId: string, data: PrDraftData): DraftEdits {
  return (
    useCardEdits.getState().drafts.get(cardKey(task, cardId)) ?? {
      title: data.title ?? "",
      sections: data.sections ?? [],
      moveToReview: true,
    }
  );
}

/** What Create passes to `runAction`, from the card or the tab alike. */
export function createChoice(ticketKey: string | null | undefined): ChatCardChoice {
  return {
    name: "Commit, push, create PR",
    note: "the IDE commits, pushes and creates the pull request from the card",
    value: { ticketKey: ticketKey ?? null },
  };
}

// The draft tab

export const PR_DRAFT_KIND = "azureDevOps.prDraft";

export interface PrDraftInputData {
  task: string;
  card: string;
  /** The draft's title when the tab opened, for its title before the session loads. */
  title?: string;
}

export function prDraftInput(task: string, card: string, title?: string): EditorInput {
  return {
    kind: PR_DRAFT_KIND,
    key: `${PR_DRAFT_KIND}:${task}:${card}`,
    data: { task, card, title } satisfies PrDraftInputData,
  };
}

export function prDraftOfInput(input: EditorInput): PrDraftInputData | null {
  const d = input.data as Partial<PrDraftInputData> | undefined;
  return typeof d?.task === "string" && typeof d.card === "string"
    ? { task: d.task, card: d.card, title: d.title }
    : null;
}

const titles = new Map<string, string>();

export function prDraftTabTitle(input: EditorInput): string {
  const title = (titles.get(input.key) ?? prDraftOfInput(input)?.title ?? "").trim();
  return title ? tx`PR draft · ${title}` : tx("PR draft");
}

export function setPrDraftTitle(key: string, title: string) {
  if (titles.get(key) === title) return;
  titles.set(key, title);
  notifyTabTitlesChanged();
}

/** The remote branch the draft's changes are compared with: `origin/<target>`, else `origin/main`. */
export function pushBase(target: string | null | undefined): string | undefined {
  const t = (target ?? "").trim().replace(/^refs\/heads\//, "");
  if (!t) return undefined;
  return t.startsWith("origin/") ? t : `origin/${t}`;
}

/** The target branch's name as the header shows it (`into main`). */
export const targetName = (target: string | null | undefined) =>
  (target ?? "").trim().replace(/^refs\/heads\//, "") || null;

const ISSUE_KEY = /(^|[^\w/[-])([A-Z][A-Z0-9_]+-\d+)(?![\w\]-])/g;
const CODE_OR_LINK = /(`[^`]*`|\[[^\]]*\]\([^)]*\))/;

/** Bare Jira keys in Markdown as links to `<base>/browse/<KEY>`, leaving code and existing links alone. */
export function linkIssueKeys(markdown: string, base: string | null | undefined): string {
  const site = base?.trim().replace(/\/+$/, "");
  if (!site) return markdown;
  return markdown
    .split(CODE_OR_LINK)
    .map((part, i) =>
      i % 2 ? part : part.replace(ISSUE_KEY, (_, pre, key) => `${pre}[${key}](${site}/browse/${key})`),
    )
    .join("");
}

/** A commit the session's commits card lists: made (with a sha) or planned. */
export interface DraftCommit {
  sha: string | null;
  subject: string;
  files: number | null;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The commits of the session's latest commits card, in its order. */
export function sessionCommits(cards: readonly WorkflowCard[]): DraftCommit[] {
  const card = cards.findLast((c) => c.kind === "commits" && c.state !== "dismissed");
  const list = (card?.data as { commits?: unknown } | null)?.commits;
  if (!Array.isArray(list)) return [];
  return list.flatMap((c: unknown): DraftCommit[] => {
    if (!c || typeof c !== "object") return [];
    const o = c as Record<string, unknown>;
    const subject = text(o.subject);
    if (!subject) return [];
    const files = Array.isArray(o.files) ? o.files.length : typeof o.files === "number" ? o.files : null;
    return [{ sha: text(o.sha), subject, files }];
  });
}
