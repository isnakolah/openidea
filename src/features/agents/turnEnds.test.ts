import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import type { AgentCommandEvent, AgentTurnEnd } from "@/workbench/contributions";
import { useAgents } from "./store";
import { onAgentCommand, onTurnEnd, turnOf } from "./turnEnds";

const user = { type: "user", id: "u", text: "x" } as unknown as AgentEntry;
const tool = (id: string, more: object) =>
  ({
    type: "tool",
    id,
    title: id,
    kind: "execute",
    status: "completed",
    locations: [],
    ...more,
  }) as unknown as AgentEntry;

describe("what a turn did", () => {
  it("is what came after the last message, once per file", () => {
    const entries = [
      user,
      tool("old", { kind: "edit", locations: ["/p/old.cs"] }),
      user,
      tool("a", { kind: "edit", locations: ["/p/a.cs", "/p/b.cs"] }),
      tool("b", { kind: "edit", locations: ["/p/a.cs"] }),
      tool("refused", { kind: "edit", status: "failed", locations: ["/p/c.cs"] }),
      tool("run", { command: "dotnet test" }),
    ];
    expect(turnOf(entries)).toEqual({ edited: ["/p/a.cs", "/p/b.cs"], commands: ["dotnet test"] });
  });
});

describe("following agents", () => {
  let before: ReturnType<typeof useAgents.getState>;
  let off: () => void;
  beforeEach(() => void (before = useAgents.getState()));
  afterEach(() => {
    off();
    useAgents.setState(before, true);
  });
  const task = (status: string) => new Map([["t", { id: "t", status } as unknown as AgentTask]]);
  const say = (...entries: AgentEntry[]) => useAgents.setState({ entries: new Map([["t", entries]]) });

  it("tells when a turn ends, not when a chat only opens or fails", async () => {
    const ends: AgentTurnEnd[] = [];
    off = onTurnEnd((t) => ends.push(t));
    say(user, tool("a", { kind: "edit", locations: ["/p/a.cs"] }));
    useAgents.setState({ tasks: task("ready") });
    useAgents.setState({ tasks: task("running") });
    useAgents.setState({ tasks: task("ready") });
    await vi.waitFor(() => expect(ends).toEqual([{ taskId: "t", edited: ["/p/a.cs"], commands: [] }]));
  });

  it("tells when a command starts and stops, once each", () => {
    const seen: AgentCommandEvent[] = [];
    off = onAgentCommand((e) => seen.push(e));
    // Its command is written a moment after the entry.
    say(tool("c", { status: "pending", title: "Run" }));
    say(tool("c", { status: "running", command: "python seed.py" }));
    say(tool("c", { status: "running", command: "python seed.py", output: "x" }));
    say(tool("c", { status: "completed", command: "python seed.py" }));
    say(tool("c", { status: "completed", command: "python seed.py" }), user);
    expect(seen.map((e) => [e.command, e.running])).toEqual([
      ["python seed.py", true],
      ["python seed.py", false],
    ]);
  });
});
