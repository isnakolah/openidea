/** What a task's activity and its comments offer, as actions. A comment is named by `{ task?, comment }`. */
import type { Action } from "@/platform/actions";
import type { FactoryAction } from "@/platform/ipc";
import {
  askAboutComment,
  changeDraft,
  commentIn,
  discardDraft,
  likeComment,
  openReply,
  postDraft,
  setThread,
} from "../shared/comments";
import { useFactory } from "../store";
import { activityOf, rewrite, setActivity, showTab, sourceOf, type ActivityTab } from "./activityState";

type Threaded = Extract<FactoryAction, { type: "commentThread" }>["status"];
type Named = NonNullable<ReturnType<typeof commentIn>>;

const TABS: readonly ActivityTab[] = ["all", "comments", "team", "history"];

const base = { category: "Software Factory", hidden: true, when: "projectOpen" } as const;

const onComment = (
  id: string,
  title: string,
  run: (of: Named, arg: unknown) => unknown,
  icon?: Action["icon"],
): Action => ({
  ...base,
  id: `factory.comment.${id}`,
  title,
  icon,
  run: async ({ arg }) => {
    const of = commentIn(arg);
    if (of) await run(of, arg);
  },
});

const members = () => useFactory.getState().factory?.members ?? [];

export const activityActions = (): Action[] => [
  onComment("reply", "Reply", ({ task, comment }) => openReply(task, comment, "reply"), "comment-reply"),
  onComment("sendToTeam", "Send to the Team", ({ task, comment }) => openReply(task, comment, "team"), "people"),
  onComment("askLead", "Ask the Lead About This Comment", ({ task, comment }) => {
    const detail = useFactory.getState().details.get(task);
    if (detail) askAboutComment(detail, comment, members());
  }),
  onComment("post", "Post the Reply", ({ task, comment }, arg) =>
    comment.draft ? postDraft(task, comment, (arg as { resolve?: unknown }).resolve === true) : undefined,
  ),
  onComment("change", "Change the Reply", ({ task, comment }) => {
    if (comment.draft) changeDraft(task, comment);
  }),
  onComment("discard", "Discard the Reply", ({ task, comment }) =>
    discardDraft(task, comment, (words) => rewrite(task, sourceOf(comment), words)),
  ),
  onComment("resolve", "Resolve", ({ task, comment }) => setThread(task, comment, "resolved"), "check"),
  onComment("reopen", "Reopen", ({ task, comment }) => setThread(task, comment, "active"), "undo"),
  onComment("status", "Set the Thread's Status", ({ task, comment }, arg) => {
    const { status } = arg as { status?: Threaded };
    return status ? setThread(task, comment, status) : undefined;
  }),
  onComment("like", "Like", ({ task, comment }) => likeComment(task, comment)),
  {
    ...base,
    id: "factory.activity.filter",
    title: "Show in the Activity",
    icon: "filter",
    enabled: () => useFactory.getState().openTask !== null,
    run: ({ arg }) => {
      const task = useFactory.getState().openTask;
      const tab = TABS.find((t) => t === arg);
      if (task !== null && tab) showTab(task, tab);
    },
  },
  {
    ...base,
    hidden: false,
    id: "factory.activity.order",
    title: "Turn the Activity Around",
    description: "Shows the newest activity of the open task first, or the oldest.",
    enabled: () => useFactory.getState().openTask !== null,
    run: () => {
      const task = useFactory.getState().openTask;
      if (task !== null) setActivity(task, { oldestFirst: !activityOf(task).oldestFirst });
    },
  },
  {
    ...base,
    hidden: false,
    id: "factory.activity.earlier",
    title: "Show or Hide Earlier Activity",
    description: "Shows the whole activity of the open task, or only what came last.",
    enabled: () => useFactory.getState().openTask !== null,
    run: () => {
      const task = useFactory.getState().openTask;
      if (task !== null) setActivity(task, { whole: !activityOf(task).whole });
    },
  },
];
