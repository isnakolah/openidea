import { describe, expect, it, vi } from "vitest";
import { parseSymbolLink, type SymbolLink } from "./symbolLinks";
import { linkKey, resolveSymbolLinks, staleCount, type ResolveDeps, type SymbolCandidate } from "./symbolResolve";

vi.mock("@/editor/api", () => ({ editorsFor: () => [] }));

const DOC = "/repo/docs/design.md";
const link = (href: string, symbol: string, title: string | null = null) =>
  parseSymbolLink(DOC, href, symbol, title) as SymbolLink;

function deps(
  files: Record<string, string>,
  index: SymbolCandidate[] = [],
  workspace: SymbolCandidate[] = [],
): ResolveDeps & { indexSymbols: ReturnType<typeof vi.fn> } {
  return {
    readText: async (path) => files[path] ?? null,
    indexSymbols: vi.fn(async (names: string[]) => index.filter((c) => names.includes(c.name))),
    workspaceSymbols: async (name) => workspace.filter((c) => c.name === name),
  };
}

const FILE = "/repo/src/Outbox.cs";
const SOURCE = ["namespace App;", "", "public class OutboxDispatcher", "{", "    void Run() {}", "}"].join("\n");

describe("resolveSymbolLinks", () => {
  it("finds a symbol still on its line without asking the index", async () => {
    const d = deps({ [FILE]: SOURCE });
    const l = link("../src/Outbox.cs#L3", "OutboxDispatcher");
    const out = await resolveSymbolLinks([l], "/repo", d);
    expect(out.get(linkKey(l))).toEqual({
      status: "found",
      path: FILE,
      line: 2,
    });
    expect(d.indexSymbols).not.toHaveBeenCalled();
  });

  it("follows a symbol that moved within its file or to another file", async () => {
    const inFile = link("../src/Outbox.cs#L1", "Run");
    const elsewhere = link("../src/Old.cs#L10", "Mailer");
    const d = deps({ [FILE]: SOURCE }, [{ name: "Mailer", container: "App", path: "/repo/src/Mail.cs", line: 7 }]);
    const out = await resolveSymbolLinks([inFile, elsewhere], "/repo", d);
    expect(out.get(linkKey(inFile))).toEqual({
      status: "moved",
      path: FILE,
      line: 4,
    });
    expect(out.get(linkKey(elsewhere))).toEqual({
      status: "moved",
      path: "/repo/src/Mail.cs",
      line: 7,
    });
    expect(d.indexSymbols).toHaveBeenCalledTimes(1);
  });

  it("asks the language server for names the index lacks", async () => {
    const l = link("../src/Gone.cs#L4", "Parse");
    const d = deps(
      {},
      [],
      [
        {
          name: "Parse",
          container: null,
          path: "/repo/src/Parser.cs",
          line: 11,
        },
      ],
    );
    const out = await resolveSymbolLinks([l], "/repo", d);
    expect(out.get(linkKey(l))).toEqual({
      status: "moved",
      path: "/repo/src/Parser.cs",
      line: 11,
    });
  });

  it("marks a deleted symbol stale", async () => {
    const deletedFile = link("../src/Removed.cs#L4", "Removed");
    const deletedSymbol = link("../src/Outbox.cs#L3", "Retired");
    const out = await resolveSymbolLinks([deletedFile, deletedSymbol], "/repo", deps({ [FILE]: SOURCE }));
    expect(out.get(linkKey(deletedFile))).toEqual({ status: "stale" });
    expect(out.get(linkKey(deletedSymbol))).toEqual({ status: "stale" });
    expect(staleCount(out.values())).toBe(2);
  });

  it("checks only that a generator's line exists", async () => {
    const ok = link("../src/Outbox.cs#L5", "UserDto", "generated");
    const gone = link("../src/Outbox.cs#L50", "UserDto", "generated");
    const out = await resolveSymbolLinks([ok, gone], "/repo", deps({ [FILE]: SOURCE }));
    expect(out.get(linkKey(ok))?.status).toBe("found");
    expect(out.get(linkKey(gone))?.status).toBe("stale");
  });

  it("prefers the candidate in the written container", async () => {
    const l = link("../src/X.cs#L1", "Orders.Handle");
    const d = deps({}, [
      {
        name: "Handle",
        container: "App.Users",
        path: "/repo/src/Users.cs",
        line: 3,
      },
      {
        name: "Handle",
        container: "App.Orders",
        path: "/repo/src/Orders.cs",
        line: 9,
      },
    ]);
    const out = await resolveSymbolLinks([l], "/repo", d);
    expect(out.get(linkKey(l))).toEqual({
      status: "moved",
      path: "/repo/src/Orders.cs",
      line: 9,
    });
  });
});
