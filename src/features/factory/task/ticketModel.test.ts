import { describe, expect, it } from "vitest";
import type { AdoThread, JiraComment, JiraDossier, TaskDetail } from "@/platform/ipc";
import { at } from "../sample/people";
import { ticketScenes } from "../sample/ticket";
import {
  ago,
  columnOf,
  commentCards,
  criteriaOf,
  descriptionOf,
  forTheTeam,
  jiraTime,
  looseFiles,
  mentionOf,
  peoplesThreads,
  recordOf,
  relationOf,
  threadCard,
} from "./ticketModel";

const scene = ticketScenes.TicketLinked!();
const cancel = scene.tickets!["CRT-820"]!;
const late = scene.tickets!["CRT-733"]!;
const task = scene.tasks![52]!;

const comment = (id: string, name: string, over: Partial<JiraComment> = {}): JiraComment => ({
  ...cancel.comments[0]!,
  id,
  author: { name, displayName: name, email: null },
  markdown: "Text",
  url: `https://jira.example.org/c/${id}`,
  ...over,
});
const cards = (dossier: Partial<JiraDossier>, of: TaskDetail | null = null) =>
  commentCards(
    { ...cancel, ...dossier },
    {
      ticket: "CRT-820",
      task: of,
      openJira: () => {},
      copy: () => {},
      reply: () => {},
      sendToTeam: () => {},
      askLead: () => {},
    },
  );

it("reads Jira's times, whose zone has no colon", () => {
  expect(jiraTime("2026-12-22T09:49:35.000+0000")).toBe(Date.UTC(2026, 11, 22, 9, 49, 35));
  expect(jiraTime("2026-12-22T09:49:35.000-0530")).toBe(Date.UTC(2026, 11, 22, 15, 19, 35));
  expect([jiraTime(null), jiraTime("yesterday")]).toEqual([null, null]);
});

it("says how long ago, and the day once that is over", () => {
  expect(ago(at("15:05"), at("15:05"))).toBe("just now");
  expect(ago(at("13:05"), at("15:05"))).toMatch(/ago$/);
  expect(ago(at("13:05", -3), at("15:05"))).not.toMatch(/ago$/);
});

it("gives a status the glyph of the column it looks like", () => {
  const of = (name: string, category: string) => columnOf({ name, category });
  expect(of("To Do", "new")).toBe("planned");
  expect(of("In Progress", "indeterminate")).toBe("building");
  expect(of("In Review", "indeterminate")).toBe("review");
  expect(of("Testing", "indeterminate")).toBe("testing");
  expect(of("Reviewed", "done")).toBe("done");
});

describe("the description", () => {
  const withCriteria = (section: string, acceptance: string[]) =>
    descriptionOf({
      ...cancel,
      issue: {
        ...cancel.issue,
        description: `Why.\n\n## Acceptance criteria\n${section}\n\n## Notes\nLater.`,
        sections: [
          { heading: "Acceptance criteria", level: 2, markdown: section },
          { heading: "Notes", level: 2, markdown: "Later." },
        ],
        acceptance,
      },
    });

  it("leaves out the criteria, which are listed below it", () => {
    expect(withCriteria("- One\n- Two", ["One", "Two"])).toBe("Why.\n\n## Notes\nLater.");
  });

  it("keeps the section when it says more than the list", () => {
    expect(withCriteria("Agreed with Ida:\n- One", ["One"])).toContain("Agreed with Ida:");
  });

  it("links a picture to its attachment", () => {
    const text = descriptionOf({ ...cancel, issue: { ...cancel.issue, description: "![](cancel-flow.png)" } });
    expect(text).toBe(`[cancel-flow.png](${cancel.attachments[0]!.url})`);
  });
});

describe("the criteria", () => {
  it("are ticked by the task's check that says the same", () => {
    const { list, matched } = criteriaOf(late.issue, task);
    expect(matched).toBe(2);
    expect(list.map((c) => c.passed)).toEqual([true, true]);
  });

  it("are not ticked by a check with other words, wherever it stands", () => {
    const checks = task.checks.map((c, i) => ({ ...c, text: `Something else ${i}` }));
    const { list, matched } = criteriaOf(late.issue, { ...task, checks });
    expect(matched).toBe(0);
    expect(list.some((c) => c.passed)).toBe(false);
  });
});

describe("the comments", () => {
  it("say how each stands for the person", () => {
    const states = cards({
      comments: [
        comment("1", "ida"),
        comment("2", "dana"),
        comment("3", "ida", { mentions: ["dana"] }),
        comment("4", "noor"),
      ],
    });
    expect(states.map((c) => c.state.label)).toEqual(["Answered", "Posted in Jira", "Waits for you", "New"]);
    expect(states.map((c) => c.author)).toEqual(["ida", "You", "ida", "noor"]);
    expect(states[2]!.tag?.label).toBe("Mentions you");
    expect(states[1]!.reply).toBeUndefined();
  });

  it("can be sent to the team once, when a task works on the ticket", () => {
    const asked = comment("5", "ida");
    expect(cards({ comments: [asked] })[0]!.sendToTeam).toBeUndefined();
    expect(cards({ comments: [asked] }, task)[0]!.sendToTeam).toBeDefined();
    const message = { ...scene.factory!.leadTalk[0]!, text: forTheTeam(asked, "CRT-820") };
    const [sent] = cards({ comments: [asked] }, { ...task, messages: [message] });
    expect(sent!.sendToTeam).toBeUndefined();
    expect(sent!.state.label).toBe("Being worked on");
  });

  it("are known to the task by their id or their link", () => {
    const [ida] = late.comments;
    expect(recordOf(task, ida!)?.state).toBe("waitsForYou");
    expect(recordOf(task, { ...ida!, id: "1" })?.id).toBe("jira:90210");
    expect(recordOf(task, comment("1", "ida"))).toBeUndefined();
    expect(recordOf(null, ida!)).toBeUndefined();
  });

  it("show the person's answer under the comment it answers, not once more", () => {
    const [asked] = task.comments!.filter((c) => c.source === "jira");
    const reply = { id: "jira:9", author: "You", role: null, atMs: null, text: "Yes", own: true };
    const answered = { ...task, comments: [{ ...asked!, replies: [reply] }] };
    const both = { comments: [late.comments[0]!, comment("9", "dana")] };
    expect(cards(both, answered).map((c) => c.id)).toEqual(["90210"]);
    expect(cards(both, task).map((c) => c.id)).toEqual(["90210", "9"]);
  });

  it("are answered by naming who wrote them, and quoted whole to the team", () => {
    const asked = comment("6", "ida", { markdown: "One\nTwo" });
    expect(mentionOf(asked)).toBe("[~ida] ");
    expect(mentionOf({ ...asked, author: null })).toBe("");
    expect(forTheTeam(asked, "CRT-820")).toBe(`@Lead ida commented on [CRT-820](${asked.url}):\n> One\n> Two`);
  });
});

it("lists only the files no text links to", () => {
  expect(looseFiles(cancel)).toEqual([]);
  expect(looseFiles({ ...cancel, comments: [] })).toHaveLength(2);
});

it("begins a relation as a sentence, whoever named it", () => {
  expect(["is blocked by", "tested with"].map(relationOf)).toEqual(["Is blocked by", "Tested with"]);
});

describe("a pull request's threads", () => {
  const thread = (id: number, status: AdoThread["status"], over: Partial<AdoThread> = {}) =>
    ({
      id,
      status,
      system: false,
      anchor: null,
      publishedAt: "2026-12-22T09:00:00Z",
      webUrl: `https://dev.azure.com/t/${id}`,
      comments: [
        { id: 1, kind: "text", content: "Why?", publishedAt: "2026-12-22T09:00:00Z", author: { displayName: "Ida" } },
        { id: 2, kind: "text", content: "Fixed.", publishedAt: null, author: { displayName: "Dana" } },
      ],
      ...over,
    }) as unknown as AdoThread;

  it("come open first, without the ones the system wrote", () => {
    const all = [thread(1, "fixed"), thread(2, "active"), thread(3, "active", { system: true })];
    expect(peoplesThreads(all).map((t) => t.id)).toEqual([2, 1]);
  });

  it("show the file at the line people count from 1", () => {
    const right = { line: 41, col: 0, endLine: 41, endCol: 4 };
    const anchor = { path: "src/hold.ts", right, left: null };
    const pr = { id: 8801 } as Parameters<typeof threadCard>[1];
    const view = threadCard(
      thread(1, "fixed", { anchor } as Partial<AdoThread>),
      pr,
      () => {},
      () => {},
    );
    expect(view.file).toMatchObject({ path: "src/hold.ts", line: 42 });
    expect(view.thread).toEqual({ status: "Resolved", closed: true });
    expect(view.replies.map((r) => r.body)).toEqual(["Fixed."]);
  });
});
