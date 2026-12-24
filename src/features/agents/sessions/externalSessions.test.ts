import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalSession } from "@/bindings";
import { forkExternalSessions, importExternalSessions, refreshExternalSessions } from "../store";
import { activateExternalSession, externalMenu } from "./externalSessions";
import { externalRows, matchesExternal, type ExternalInput } from "./sessionsModel";

vi.mock("../store", async (original) => ({
  ...(await original<typeof import("../store")>()),
  importExternalSessions: vi.fn(async () => {}),
  forkExternalSessions: vi.fn(async () => {}),
  refreshExternalSessions: vi.fn(async () => {}),
  ensureExternalSessions: vi.fn(async () => {}),
}));

const session = (sessionId: string, over: Partial<ExternalSession> = {}): ExternalSession => ({
  provider: "claude",
  worktree: null,
  sessionId,
  title: sessionId,
  cwd: "/project",
  updatedMs: 0,
  createdMs: null,
  inUse: false,
  forkable: true,
  ...over,
});

const labelOf = (item: ReturnType<typeof externalMenu>[number]) => ("label" in item ? item.label : item.kind);

const input = (over: Partial<ExternalInput> = {}): ExternalInput => ({
  external: [],
  importing: new Set(),
  query: "",
  root: "/project",
  providerName: (id) => ({ codex: "Codex", claude: "Claude Code" })[id] ?? id,
  ...over,
});

describe("Not imported rows", () => {
  it("lists every external session newest first, as rows of their own kind", () => {
    const rows = externalRows(
      input({
        external: [
          session("old", { updatedMs: 1 }),
          session("new", { updatedMs: 9 }),
          session("mid", { updatedMs: 5 }),
        ],
      }),
    );
    expect(rows.map((r) => r.title)).toEqual(["new", "mid", "old"]);
    expect(rows.every((r) => r.kind === "external" && r.task === null && r.chip === "external")).toBe(true);
    expect(rows[0]!.id).toBe("external:claude:new");
  });

  it("names the agent only when it isn't Claude", () => {
    const [claude, codex] = externalRows(
      input({ external: [session("a", { updatedMs: 2 }), session("b", { provider: "codex", updatedMs: 1 })] }),
    );
    expect(claude!.external!.providerName).toBeNull();
    expect(codex!.external!.providerName).toBe("Codex");
  });

  it("shows a subfolder relative to the project and nothing for the project root", () => {
    const rows = externalRows(
      input({
        external: [
          session("root", { updatedMs: 3 }),
          session("sub", { cwd: "/project/app/web", updatedMs: 2 }),
          session("none", { cwd: null, updatedMs: 1 }),
        ],
      }),
    );
    expect(rows.map((r) => r.place)).toEqual(["", "app/web", ""]);
  });

  it("marks a session another app has open, and one being imported or forked", () => {
    const rows = externalRows(
      input({
        external: [
          session("busy", { inUse: true, updatedMs: 4 }),
          session("importing", { updatedMs: 3 }),
          session("forking", { inUse: true, updatedMs: 2 }),
          session("idle", { updatedMs: 1 }),
        ],
        importing: new Set(["claude:importing", "claude:forking"]),
      }),
    );
    expect(rows.map((r) => [r.title, r.work?.label ?? null, r.external!.importing])).toEqual([
      ["busy", "In use", false],
      ["importing", "Importing…", true],
      ["forking", "Forking…", true],
      ["idle", null, false],
    ]);
  });

  it("keeps only titles with every word of the search", () => {
    const rows = externalRows(
      input({
        external: [session("a", { title: "Fix the login form" }), session("b", { title: "Write docs" })],
        query: "  login FIX ",
      }),
    );
    expect(rows.map((r) => r.title)).toEqual(["Fix the login form"]);
    expect(matchesExternal({ title: "Write docs" }, "fix")).toBe(false);
    expect(externalRows(input({ external: [session("a")], query: "nothing" }))).toEqual([]);
  });

  it("falls back to the session id for an untitled session", () => {
    expect(externalRows(input({ external: [session("abc", { title: "  " })] }))[0]!.title).toBe("abc");
  });
});

describe("opening a Not imported row", () => {
  beforeEach(() => vi.clearAllMocks());

  it("imports it as a batch of one, which opens it, then lists the sessions again", async () => {
    const [row] = externalRows(input({ external: [session("s1", { title: "Refactor", cwd: "/project/app" })] }));
    await activateExternalSession(row!, "/project");
    expect(importExternalSessions).toHaveBeenCalledWith([{ provider: "claude", sessionId: "s1", title: "Refactor" }]);
    expect(forkExternalSessions).not.toHaveBeenCalled();
    expect(refreshExternalSessions).toHaveBeenCalledTimes(1);
  });

  it("forks a session another app has open, where it was recorded", async () => {
    const [row] = externalRows(
      input({ external: [session("s2", { provider: "codex", title: "Shared", cwd: "/project/x", inUse: true })] }),
    );
    await activateExternalSession(row!, "/project");
    expect(forkExternalSessions).toHaveBeenCalledWith([
      { provider: "codex", sessionId: "s2", cwd: "/project/x", title: "Shared" },
    ]);
    expect(importExternalSessions).not.toHaveBeenCalled();
  });

  it("forks into the project root when the transcript names no folder", async () => {
    const [row] = externalRows(input({ external: [session("s3", { cwd: null, inUse: true })] }));
    await activateExternalSession(row!, "/project");
    expect(forkExternalSessions).toHaveBeenCalledWith([
      { provider: "claude", sessionId: "s3", cwd: "/project", title: "s3" },
    ]);
  });

  it("imports a session in use that its agent can't fork", async () => {
    const [row] = externalRows(input({ external: [session("s5", { inUse: true, forkable: false })] }));
    await activateExternalSession(row!, "/project");
    expect(importExternalSessions).toHaveBeenCalledWith([{ provider: "claude", sessionId: "s5", title: "s5" }]);
    expect(forkExternalSessions).not.toHaveBeenCalled();
    expect(labelOf(externalMenu(row!, "/project")[0]!)).toBe("Import and Open");
  });

  it("does nothing while the session is already being imported", async () => {
    const [row] = externalRows(input({ external: [session("s4")], importing: new Set(["claude:s4"]) }));
    await activateExternalSession(row!, "/project");
    expect(importExternalSessions).not.toHaveBeenCalled();
    expect(forkExternalSessions).not.toHaveBeenCalled();
  });

  it("offers import (or fork) and Import Sessions… in the context menu, nothing destructive", () => {
    const [plain] = externalRows(input({ external: [session("p")] }));
    const [shared] = externalRows(input({ external: [session("q", { inUse: true })] }));
    const labels = (items: ReturnType<typeof externalMenu>) =>
      items.map((i) => ("label" in i ? i.label : "action" in i ? i.action : i.kind));
    expect(labels(externalMenu(plain!, "/project"))).toEqual(["Import and Open", "separator", "agents.importSessions"]);
    expect(labels(externalMenu(shared!, "/project"))[0]).toBe("Fork and Open");
    expect(externalMenu(plain!, "/project").some((i) => "danger" in i && i.danger)).toBe(false);
  });
});
