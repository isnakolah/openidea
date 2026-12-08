import { describe, expect, it } from "vitest";
import { parseSymbolLink, symbolName } from "./symbolLinks";

const DOC = "/repo/docs/adr/0007-outbox.md";

describe("symbol links", () => {
  it("parses a relative link with a GitHub line anchor", () => {
    expect(
      parseSymbolLink(DOC, "../../src/Features.Auth/Commands/PasswordForgotCommand.cs#L25", "PasswordForgotCommand"),
    ).toEqual({
      symbol: "PasswordForgotCommand",
      name: "PasswordForgotCommand",
      container: null,
      path: "/repo/src/Features.Auth/Commands/PasswordForgotCommand.cs",
      line: 24,
      endLine: null,
      generated: false,
      note: null,
    });
  });

  it("reads line ranges, members and notes", () => {
    const link = parseSymbolLink(
      DOC,
      "../../src/Data/ApplicationDbContext.cs#L40-L52",
      "ApplicationDbContext.SaveChangesAsync()",
      "Writes the outbox row in the same transaction",
    );
    expect(link).toMatchObject({
      name: "SaveChangesAsync",
      container: "ApplicationDbContext",
      line: 39,
      endLine: 51,
      note: "Writes the outbox row in the same transaction",
    });
    expect(parseSymbolLink(DOC, "a.cs#L9-12", "A")?.endLine).toBe(11);
  });

  it("marks links to a generator of generated code", () => {
    const link = parseSymbolLink(DOC, "../../gen/Emit.cs#L88", "UserDto", "generated: from the OpenAPI schema");
    expect(link).toMatchObject({
      generated: true,
      note: "from the OpenAPI schema",
    });
    expect(parseSymbolLink(DOC, "../../gen/Emit.cs#L88", "UserDto", "generated")?.note).toBeNull();
  });

  it("leaves ordinary links alone", () => {
    expect(parseSymbolLink(DOC, "https://github.com/x/y/blob/main/a.cs#L3", "A")).toBeNull();
    expect(parseSymbolLink(DOC, "#L3", "A")).toBeNull();
    expect(parseSymbolLink(DOC, "../../src/A.cs", "A")).toBeNull();
    expect(parseSymbolLink(DOC, "../../src/A.cs#usage", "A")).toBeNull();
    expect(parseSymbolLink(DOC, "./0006-queues.md#L3", "queues")).toBeNull();
    expect(parseSymbolLink(DOC, "../../src/A.cs#L3", "--")).toBeNull();
  });

  it("names the identifier and its container", () => {
    expect(symbolName("Outbox.Dispatcher.RunAsync(ct)")).toEqual({
      name: "RunAsync",
      container: "Dispatcher",
    });
    expect(symbolName("List<User>")).toEqual({ name: "List", container: null });
    expect(symbolName("ns::parse")).toEqual({ name: "parse", container: "ns" });
  });
});
