import { afterEach, describe, expect, it } from "vitest";
import type { AgentTask } from "@/bindings";
import { prThreadsKey, usePrThreads } from "./sessions/prThreads";
import { ticketSessions } from "./ticketSessions";

const pr = { provider: "azureDevOps" as const, id: "8768", url: "https://dev.example.org/pullrequest/8768" };

afterEach(() => usePrThreads.setState({ byPr: new Map(), votes: new Map() }));

describe("ticket sessions", () => {
  it("give the ticket tab the pull request's open threads and the one to point at", () => {
    const first = {
      id: 7,
      url: "https://dev.example.org/pullrequest/8768?discussionId=7",
      path: "src/A.cs",
      line: 492,
    };
    usePrThreads.setState({ byPr: new Map([[prThreadsKey(pr), { open: 2, first }]]) });
    const task = {
      id: "t1",
      title: "Round",
      branch: "feature/CRT-719-round",
      updatedMs: 1,
      workflow: { ticketKey: "CRT-719", pr },
    } as AgentTask;
    const [session] = ticketSessions([task], null).get("CRT-719")!;
    expect(session).toMatchObject({ openThreads: 2, openThread: first, pr: { id: "8768" } });
  });
});
