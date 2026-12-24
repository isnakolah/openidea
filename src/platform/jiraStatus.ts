/** What a Jira status means. Its name is free; its category is one of three, and not every place knows it. */
import type { JiraStatus } from "@/platform/ipc";

/** How far a ticket is, as `StatusMark` draws it. */
export type JiraStage = "todo" | "progress" | "testing" | "review" | "done" | "neutral";

const REVIEW = /review|评审|审核|审查|复核/i;
const TESTING = /test|\bqa\b|verif|测试|验证|验收/i;

/** Names people give a status, for where only the name is known. The first that fits is it. */
const NAMES: readonly (readonly [JiraStage, RegExp])[] = [
  [
    "done",
    /\b(done|closed|resolved|released|completed?|cancell?ed|rejected|merged|deployed|won'?t (do|fix))\b|^已?(完成|解决|关闭|发布|取消|拒绝|合并|上线)$/i,
  ],
  ["review", REVIEW],
  ["testing", TESTING],
  ["progress", /\b(progress|doing|started|development|developing|implementing|wip)\b|^(进行|处理|开发|实现)中$|^正在/i],
  [
    "todo",
    /\b(to ?do|open|re-?opened|new|backlog|selected|ready|planned)\b|^(待办(事项)?|待处理|待开发|未开始|新建|打开|开放|重新打开|已计划)$/i,
  ],
];

/** A review and a test are work in progress to Jira, and columns of their own on the board. */
export function jiraStage({ name, category }: Pick<JiraStatus, "name"> & Partial<JiraStatus>): JiraStage {
  if (category === "done") return "done";
  if (category !== "new" && category !== "indeterminate")
    return NAMES.find(([, names]) => names.test(name))?.[0] ?? "neutral";
  if (REVIEW.test(name)) return "review";
  if (TESTING.test(name)) return "testing";
  return category === "new" ? "todo" : "progress";
}
