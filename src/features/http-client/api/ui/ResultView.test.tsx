/** What a request did, as the panel, the flow editor and the request's tab show it. */
import { provideDatabaseService } from "@/workbench/contributions";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, type HttpStepResult } from "@/platform/ipc";
import type { SqlQuery } from "@/platform/serverLog";
import type { Check } from "../flowFile";
import { useApi } from "../project";
import { useRowChanges } from "../rows";
import { newRun, useRuns } from "../runs";
import { exchange, openProject, result } from "../testProject";
import { useTraces } from "../trace";
import { ResultView, type ResultViewProps } from "./ResultView";

const QUERY: SqlQuery = {
  ms: 1,
  sql: 'SELECT "Id" FROM "Todo"',
  values: null,
  verb: "SELECT",
  tables: ["Todo"],
  at: null,
};
const ID = "a".repeat(32);
const step = (request: number) => ({
  file: "/p/http/flows/keep.http",
  request,
  name: null,
  title: "Create a todo",
  method: "POST",
  url: "http://localhost:5000/api/todos",
  neededBy: null,
  profile: "Member",
});
function show(
  more: Partial<HttpStepResult>,
  { first, ...props }: Partial<ResultViewProps> & { first?: HttpStepResult } = {},
  only: number | null = 0,
) {
  const info = { id: "r", title: "Keep", file: "/p/http/flows/keep.http", only, startedMs: 0, agent: null };
  const run = {
    ...newRun({ ...info, steps: [step(0), step(1)] } as never),
    results: [first ?? null, result({ step: 1, exchange: "x", ...more })],
    done: true,
    passed: more.state !== "failed",
  };
  useRuns.setState({ exchanges: { x: exchange(201, { id: "a1", title: "Write it", done: true }) } });
  return render(<ResultView run={run} step={1} compact {...props} />);
}
/** The parts in the order they are read. */
const order = (...texts: string[]) => {
  const all = document.body.textContent!;
  return texts.map((t) => all.indexOf(t));
};
const trace = (more: object = {}) =>
  useTraces.setState({
    byId: {
      [ID]: { lines: ["handled CreateTodo"], queries: [], changes: [], serverMs: 4, endedAt: null, ...more } as never,
    },
  });

beforeEach(() => {
  openProject();
  useTraces.setState({ byId: {} });
  useRowChanges.setState({ byTrace: {} });
});
afterEach(cleanup);

it("says in one line that the token was refreshed, and before which step", () => {
  const signIn = { profile: "Member", action: "refreshed", ms: 136 } as const;
  show({ signIn });
  expect(screen.getByText("Refreshed the Member token")).toBeTruthy();
  expect(screen.getByText("136 ms")).toBeTruthy();
  cleanup();
  show({ signIn }, {}, null);
  expect(screen.getByText("before step 2")).toBeTruthy();
  cleanup();
  show({ signIn: { ...signIn, action: "signedIn" } });
  expect(screen.getByText("Signed in as Member")).toBeTruthy();
});

it("says so too when the request it needed was the one that signed in", () => {
  const first = result({ signIn: { profile: "Member", action: "signedIn", ms: 90 } });
  const signIn = { profile: "Member", action: "reused", ms: 0 } as const;
  show({ signIn }, { first });
  expect(screen.getByText("Signed in as Member")).toBeTruthy();
  cleanup();
  // In a flow that step says it itself.
  show({ signIn }, { first }, null);
  expect(screen.queryByText("Signed in as Member")).toBeNull();
});

it("is quiet about a token that still works, and where the caller says it", () => {
  show({ signIn: { profile: "Member", action: "reused", ms: 0 } });
  expect(screen.queryByText(/Member/)).toBeNull();
  cleanup();
  show({ signIn: { profile: "Member", action: "refreshed", ms: 1 } }, { signInShown: true });
  expect(screen.queryByText(/Refreshed/)).toBeNull();
});

it("shows what failed before anything else, with what was expected", () => {
  trace();
  show(
    {
      state: "failed",
      traceId: ID,
      checks: [
        { name: "Status is 201", passed: true, message: null },
        { name: "title is Other", passed: false, message: "assertion failed" },
      ],
    },
    { compact: false },
  );
  const [bad, good, log] = order("title is Other", "Status is 201", "Server log");
  expect(bad).toBeGreaterThanOrEqual(0);
  expect(bad).toBeLessThan(good!);
  expect(bad).toBeLessThan(log!);
});

it("adds a changed column as a check with the answer's own field", () => {
  trace({ changes: [{ table: "Todo", kind: "updated", rows: 1 }], queries: [QUERY] });
  useRowChanges.setState({
    byTrace: {
      [ID]: {
        changes: [
          {
            table: { source: "db", schema: null, table: "Todo" },
            key: "a1",
            kind: "updated",
            columns: [
              { column: "Done", before: "false", after: "true" },
              { column: "PasswordHash", before: "old", after: "new" },
            ],
          },
        ],
        problem: null,
      } as never,
    },
  });
  const added: Check[] = [];
  show({ traceId: ID }, { compact: false, onAddCheck: (c) => added.push(c) });
  fireEvent.click(screen.getByRole("button", { name: "Add as Check" }));
  expect(added).toEqual([{ subject: "done", op: "is", value: "true" }]);
  // A secret's values stay out of sight, and can't become a check.
  expect(document.body.textContent).toContain("•••");
  expect(document.body.textContent).not.toMatch(/\bold\b|\bnew\b/);
});

it("doesn't claim that nothing was saved when it saw no database", () => {
  trace();
  show({ traceId: ID }, { compact: false });
  expect(screen.queryByText("nothing changed")).toBeNull();
  cleanup();
  trace({ queries: [QUERY] });
  show({ traceId: ID }, { compact: false });
  expect(screen.getByText("nothing changed")).toBeTruthy();
});

it("opens the database at the row that changed, and only the table for one that is gone", () => {
  trace({ changes: [{ table: "Todo", kind: "updated", rows: 1 }], queries: [QUERY] });
  const table = { source: "db", schema: "main", table: "Todo" };
  const columns = [{ column: "Done", before: "false", after: "true" }];
  const changes = [
    { table, kind: "updated", key: "Id = 7", keyValues: { Id: "7" }, columns },
    { table, kind: "removed", key: "Id = 8", keyValues: { Id: "8" }, columns },
  ];
  useRowChanges.setState({ byTrace: { [ID]: { compared: true, changes } as never } });
  const opened: unknown[][] = [];
  provideDatabaseService({
    openTableRow: (...row: unknown[]) => void opened.push(row),
    openTableData: (...data: unknown[]) => void opened.push(data),
  } as never);
  show({ traceId: ID }, { compact: false });
  for (const b of screen.getAllByRole("button", { name: "Open in Database" })) fireEvent.click(b);
  provideDatabaseService(undefined);
  expect(opened).toEqual([
    ["db", "main", "Todo", { Id: "7" }],
    ["db", "main", "Todo"],
  ]);
});

it("lists the queries under the rows in the panel, and opens one so that it can run by itself", async () => {
  const query = { ...QUERY, sql: 'SELECT "Id" FROM "Todo" WHERE "Title" = @title', values: "@title='it''s'" };
  trace({ changes: [{ table: "Todo", kind: "updated", rows: 1 }], queries: [query] });
  useApi.setState({ setup: { database: "Acme" } as never });
  const sources = vi
    .spyOn(commands, "dbSources")
    .mockResolvedValue({ status: "ok", data: [{ id: "db", name: "Acme" }] as never });
  const opened: string[][] = [];
  provideDatabaseService({
    openConsoleWith: (...a: string[]) => void opened.push(a),
  } as never);
  show({ traceId: ID });
  fireEvent.click(screen.getByRole("button", { name: /1 query/ }));
  fireEvent.click(screen.getByRole("button", { name: /^(?!1 row).*Todo.*1 ms/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open in Query Console" }));
  fireEvent.click(screen.getByRole("button", { name: "Explain Query" }));
  await waitFor(() => expect(opened).toHaveLength(2));
  sources.mockRestore();
  provideDatabaseService(undefined);
  expect(opened[0]![1]!.replace(/\s+/g, " ")).toBe(`SELECT "Id" FROM "Todo" WHERE "Title" = 'it''s'`);
  expect(opened[1]![1]).toMatch(/^EXPLAIN SELECT/);
});
