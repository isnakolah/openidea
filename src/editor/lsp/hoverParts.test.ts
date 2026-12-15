import { describe, expect, it } from "vitest";
import { commitsOf, containerOf, kindOf, parametersOf, splitHover } from "./hoverParts";

const roslynRecord = [
  "```csharp",
  "public CreateUser(string? Email, string? FirstName, string? LastName)",
  "```",
  "in record ErrorTupleSetup.Features.Users.CreateUser",
  "",
  "---",
  "Everything CreateUser can return is declared on its handler.",
].join("\n");

describe("splitHover", () => {
  it("takes the first code block as the signature and keeps the rest as documentation", () => {
    const parts = splitHover(roslynRecord);
    expect(parts.signature).toBe("public CreateUser(string? Email, string? FirstName, string? LastName)");
    expect(parts.signatureLanguage).toBe("csharp");
    expect(parts.body).toBe(
      "in record ErrorTupleSetup.Features.Users.CreateUser\n\nEverything CreateUser can return is declared on its handler.",
    );
  });

  it("returns the whole hover as documentation when there is no code block", () => {
    expect(splitHover("Just *text*.")).toEqual({ signature: null, signatureLanguage: null, body: "Just *text*." });
  });

  it("keeps later code blocks in the documentation", () => {
    const parts = splitHover("```rust\nfn a()\n```\nExample:\n```rust\na();\n```");
    expect(parts.signature).toBe("fn a()");
    expect(parts.body).toContain("```rust\na();\n```");
  });
});

describe("kindOf", () => {
  it.each([
    ["internal sealed record CreateUser(string? Email)", "record"],
    ["public readonly record struct Point(int X, int Y)", "record struct"],
    ["public sealed class CreateUserHandler", "class"],
    ["interface IRequestHandler<TRequest, TResult>", "interface"],
    ["pub fn parse(input: &str) -> Result<Ast>", "function"],
    ["pub struct Settings", "struct"],
    ["public async Task<Outcome> Handle(CreateUser request, CancellationToken ct)", "method"],
    ["const MAX_LINES: usize", "constant"],
    ["(parameter) string? Email", null],
  ])("%s → %s", (sig, kind) => {
    expect(kindOf(sig)).toBe(kind);
  });

  it("ignores keywords inside the parameter list", () => {
    expect(kindOf("void Register(class Type t)")).toBe("method");
  });
});

describe("containerOf", () => {
  it("reads the namespace from a qualified name in the signature", () => {
    expect(containerOf("record App.Features.Users.CreateUser")).toEqual(["App", "Features", "Users"]);
  });

  it("falls back to the first documentation line", () => {
    const { signature, body } = splitHover(roslynRecord);
    expect(containerOf(signature, body)).toEqual(["ErrorTupleSetup", "Features", "Users"]);
  });

  it("understands :: paths and skips member access in default values", () => {
    expect(containerOf("pub fn crate::lsp::hover::request(timeout = Duration.ZERO)")).toEqual([
      "crate",
      "lsp",
      "hover",
    ]);
  });

  it("is empty when nothing is qualified", () => {
    expect(containerOf("int Count", "The number of items.")).toEqual([]);
  });
});

describe("parametersOf", () => {
  it("reads C#-style `Type name` parameters, nullable and generic", () => {
    expect(parametersOf("Handle(Dictionary<string, int> map, string? Email, int retries = 3)")).toEqual([
      { name: "map", type: "Dictionary<string, int>", value: null },
      { name: "Email", type: "string?", value: null },
      { name: "retries", type: "int", value: "3" },
    ]);
  });

  it("reads `name: Type` parameters and drops self", () => {
    expect(parametersOf("fn run(&self, cb: impl Fn() -> u8, path: &Path)")).toEqual([
      { name: "cb", type: "impl Fn() -> u8", value: null },
      { name: "path", type: "&Path", value: null },
    ]);
  });

  it("reads optional TypeScript and defaulted Python parameters", () => {
    expect(parametersOf("function f(a?: string, b: number = 2)")).toEqual([
      { name: "a?", type: "string", value: null },
      { name: "b", type: "number", value: "2" },
    ]);
  });

  it("is empty without a parameter list", () => {
    expect(parametersOf("record App.CreateUser")).toEqual([]);
    expect(parametersOf("void Clear()")).toEqual([]);
  });
});

describe("commitsOf", () => {
  const line = (commit: string, timeMs: number | null, summary = commit) => ({
    commit,
    author: "Ada",
    timeMs,
    summary,
  });

  it("lists each commit once, latest first, skipping uncommitted lines and lines outside the range", () => {
    const blame = [line("aaa", 1), line("bbb", 3), line("0000000", 9), line("aaa", 1), line("ccc", 2), line("ddd", 9)];
    expect(commitsOf(blame, 0, 4).map((c) => c.commit)).toEqual(["bbb", "ccc", "aaa"]);
  });

  it("caps the list", () => {
    const blame = Array.from({ length: 9 }, (_, i) => line(`c${i}`, i));
    expect(commitsOf(blame, 0, 8, 3)).toHaveLength(3);
  });

  it("reads the container of the name, not of the types around it", () => {
    const of = (signature: string, body?: string) => containerOf(signature, body).join(".");
    expect(of("bool Dictionary<string, int>.TryGetValue(string key, out int value)")).toBe("Dictionary");
    expect(
      of("SortKeys<A, B> SortKeys<A, B>.AddDefault<DateTime>(System.Linq.Expressions.Expression<Func<B>> m)"),
    ).toBe("SortKeys");
    expect(of("struct App.Kernel.Outcome<T>\n    where T : App.Kernel.Errors.Error")).toBe("App.Kernel");
    expect(of("(awaitable) Task<Page<T>?> Svc.Get<T>(int id)")).toBe("Svc");
    expect(of("List<T> Page<T>.Data { get; set; }")).toBe("Page");
    expect(of("(parameter) string? Status", "[`UserStatus`](#source-ref:1,2:%2Fw%2FQuery.cs). See App.Users.")).toBe(
      "",
    );
  });
});
