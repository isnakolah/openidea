import { beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import { brief, similarFlow } from "./brief";
import { buildGroup } from "./create";
import { useRuns } from "./runs";
import { apiFile, endpoint, openProject, TODOS } from "./testProject";

const flow = (title: string, path: string, checks = 1) =>
  apiFile(
    `http/flows/${title.toLowerCase().replaceAll(" ", "-")}.http`,
    `# @flow ${title}\n` +
      [1, 2]
        .map(
          (n) =>
            `\n### Step ${n}\nGET {{host}}${path}\n\n> {%\n${Array.from({ length: checks }, (_, i) => `client.test("c${i}", function () {\n  client.assert(response.body.f${i} === ${i});\n});`).join("\n")}\n%}\n`,
        )
        .join(""),
  );
const went = (path: string, passed: boolean) =>
  useRuns.setState((s) => ({
    flows: { ...s.flows, [path]: { passed, steps: 2, failedAt: passed ? null : 1 } as never },
  }));

beforeEach(() => openProject());

describe("what Claude is told before it writes a flow", () => {
  it("has each endpoint's handler, fields with examples, answers and what it needs", () => {
    const text = brief(TODOS);
    expect(text).toContain("POST /api/todos, handled by CreateTodo (src/Todos.cs:4)");
    expect(text).toContain('title = "Write it" (body, required)');
    expect(text).toContain("answers: 201; 400");
    expect(text).toMatch(/GET \/api\/todos\/\{id\}[^]*needs: id from POST \/api\/todos/);
  });

  it("is about what no flow covers yet", () => {
    openProject({ flows: [flow("List todos", "/api/todos")] });
    const text = brief(TODOS);
    expect(text).not.toContain("- GET /api/todos,");
    expect(text).toContain("- POST /api/todos,");
  });

  it("says where the rest of a long list is", () => {
    const many = Array.from({ length: 15 }, (_, i) => endpoint("GET", `/api/things${i}`));
    openProject({}, many);
    const text = brief(many);
    expect(text.match(/^- GET/gm)).toHaveLength(12);
    expect(text).toContain("3 more are not described here");
  });

  it("shows the flow most like it, and never one that fails", () => {
    const users = endpoint("GET", "/api/users", { path: "/p/src/Users.cs", controller: "UsersController" });
    const other = flow("See users", "/api/users", 3);
    const own = flow("See todos", "/api/todos");
    openProject({ flows: [other, own] }, [...TODOS, users]);
    expect(similarFlow(TODOS)!.title).toBe("See todos");
    went(own.path, false);
    expect(similarFlow(TODOS)!.title).toBe("See users");
    expect(brief(TODOS)).toContain('to write like, "See users"');
    went(other.path, false);
    expect(similarFlow(TODOS)).toBeNull();
  });

  it("goes with the request, which asks for a plan first", async () => {
    const sent: { text: string; context: { body: string }[] }[] = [];
    const off = registerAction({ id: "agents.enqueue", title: "x", run: ({ arg }) => void sent.push(arg as never) });
    await buildGroup("Todos", TODOS);
    off();
    expect(sent[0]!.context[0]!.body).toContain('title = "Write it"');
    expect(sent[0]!.context[0]!.body).toContain("call plan_flows");
    expect(sent[0]!.text).toBe("Build flows that cover the Todos endpoints without a flow.");
  });
});
