import { describe, expect, it } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import {
  hasUnsentReview,
  recentTicketKeys,
  sessionStages,
  stageNote,
  stageProgress,
  stageTone,
  ticketKeyOf,
  ticketUrl,
} from "./workflowModel";

const task = (id: string, patch: Partial<AgentTask> = {}) =>
  ({ id, title: id, branch: null, updatedMs: 0, ...patch }) as AgentTask;

const stages = [
  { id: "ticket", label: "Ticket" },
  { id: "plan", label: "Plan" },
  { id: "build", label: "Build" },
  { id: "pr", label: "PR" },
  { id: "review", label: "Review" },
];

describe("ticketKeyOf", () => {
  it("reads a typed key in either case and refuses anything else", () => {
    expect(ticketKeyOf(" crt-719 ")).toBe("CRT-719");
    expect(ticketKeyOf("CRT719")).toBeNull();
    expect(ticketKeyOf("CRT-0")).toBeNull();
    expect(ticketKeyOf("C-1")).toBeNull();
    expect(ticketKeyOf("")).toBeNull();
  });
});

describe("recentTicketKeys", () => {
  it("offers other sessions' tickets and branch keys, the most recent first, once each", () => {
    const tasks = [
      task("me", { branch: "feature/CRT-1-me", updatedMs: 9 }),
      task("a", { branch: "feature/CRT-2-a", updatedMs: 6 }),
      task("b", { workflow: { ticketKey: "CRT-3" }, branch: "feature/CRT-2-b", updatedMs: 5 }),
      task("d", { branch: "feature/CRT-4-d", updatedMs: 3 }),
      task("c", { branch: "main", updatedMs: 7 }),
    ];
    // a names CRT-2 at 6 (b names it too, earlier), b CRT-3 at 5, d CRT-4 at 3.
    expect(recentTicketKeys(tasks, "me")).toEqual(["CRT-2", "CRT-3", "CRT-4"]);
  });
});

describe("stageProgress", () => {
  it("says which stage of how many the session is at, with its round", () => {
    expect(stageProgress({ stage: "review", round: 1 }, stages)).toEqual({
      index: 5,
      total: 5,
      label: "Review",
      round: 1,
    });
    expect(stageProgress({ stage: "build", round: 2 }, stages)?.round).toBe(2);
  });

  it("is nothing for a session at no stage, or one the workflow no longer has", () => {
    expect(stageProgress({ tag: "task" }, stages)).toBeNull();
    expect(stageProgress({ stage: "gone" }, stages)).toBeNull();
    expect(stageProgress({ stage: "build" }, [])).toBeNull();
  });
});

describe("sessionStages", () => {
  const workflow = { stages, review: { stages: ["intro", "comments", "send"] } } as Parameters<typeof sessionStages>[0];

  it("uses the review steps for a review and the workflow's stages otherwise", () => {
    expect(sessionStages(workflow, "review").map((s) => s.label)).toEqual(["Intro", "Comments", "Send"]);
    expect(sessionStages(workflow, "task")).toBe(stages);
    expect(sessionStages(null, "task")).toEqual([]);
  });
});

describe("ticketUrl", () => {
  it("links the ticket on the workflow's Jira", () => {
    expect(ticketUrl("https://jira.example.org/", "CRT-7")).toBe("https://jira.example.org/browse/CRT-7");
    expect(ticketUrl(null, "CRT-7")).toBeNull();
  });
});

describe("stage tone and note", () => {
  it("colours the current stage by who holds the session", () => {
    expect(stageTone("running", 3)).toBe("working");
    expect(stageTone("ready", 1)).toBe("needsYou");
    expect(stageTone("waiting", 0)).toBe("needsYou");
    expect(stageTone("failed", 0)).toBe("needsYou");
    expect(stageTone("ready", 0)).toBe("idle");
  });

  it("says the agent works, or that the review is not sent yet", () => {
    expect(stageNote("running", true)).toBe("agent working");
    expect(stageNote("ready", true)).toBe("review not sent");
    expect(stageNote("ready", false)).toBeNull();
  });

  it("finds a review card still to send, by its latest state", () => {
    const card = (id: string, state: string): AgentEntry =>
      ({ type: "card", card: { id, kind: "reviewSend", state, data: {} } }) as AgentEntry;
    expect(hasUnsentReview([card("r", "active")])).toBe(true);
    expect(hasUnsentReview([card("r", "active"), card("r", "done")])).toBe(false);
    expect(hasUnsentReview([])).toBe(false);
    expect(hasUnsentReview(undefined)).toBe(false);
  });
});
