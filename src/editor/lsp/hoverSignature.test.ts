import { describe, expect, it } from "vitest";
import { cleanSignature, docSections, kindOfTags, layoutSignature, withDeclaration } from "./hoverSignature";

const ROSLYN =
  "(awaitable, extension) Task IDistributedCache.SetStringAsync(string key, string value, DistributedCacheEntryOptions options, [CancellationToken token = default]) (+ 1 overload)";

describe("hover signature", () => {
  it("takes Roslyn's tags, overload count and the name's qualifier off the declaration", () => {
    const clean = cleanSignature(ROSLYN);
    expect(clean.tags).toEqual(["awaitable", "extension"]);
    expect(clean.overloads).toBe(1);
    expect(clean.signature).toBe(
      "Task SetStringAsync(string key, string value, DistributedCacheEntryOptions options, [CancellationToken token = default])",
    );
    expect(kindOfTags(clean.tags)).toBe("method");
    expect(kindOfTags(cleanSignature("(local variable) string title").tags)).toBe("variable");
    expect(cleanSignature("(field) int Todo.MaxTitleLength").signature).toBe("int Todo.MaxTitleLength");
  });

  it("names a type without its namespace, which the header shows", () => {
    expect(cleanSignature("record Vertical.Slice.Queries.Outcome<T, TError>").signature).toBe(
      "record Outcome<T, TError>",
    );
    expect(cleanSignature("class System.Net.Http.HttpClient").signature).toBe("class HttpClient");
    expect(cleanSignature("class Foo extends a.b.Bar").signature).toBe("class Foo extends a.b.Bar");
  });

  it("keeps generic return types and leaves other servers' signatures alone", () => {
    expect(cleanSignature("Task<Errors<A, B>?> Ctx.SaveAsync(CancellationToken ct = default)").signature).toBe(
      "Task<Errors<A, B>?> SaveAsync(CancellationToken ct = default)",
    );
    expect(cleanSignature("fn save(&self) -> Result<(), Error>").signature).toBe("fn save(&self) -> Result<(), Error>");
    expect(cleanSignature("function f(a: string): void").tags).toEqual([]);
  });

  it("puts a long signature's parameters one per line", () => {
    const { signature } = cleanSignature(ROSLYN);
    expect(layoutSignature(signature)).toBe(
      "Task SetStringAsync(\n" +
        "    string key,\n" +
        "    string value,\n" +
        "    DistributedCacheEntryOptions options,\n" +
        "    [CancellationToken token = default])",
    );
    expect(layoutSignature("void Run(int a)")).toBe("void Run(int a)");
    const query =
      "record ListQuery(int Limit) : IPagedRequest<ListQuery, User, Page<User>>, IAuthorized where T : class";
    expect(layoutSignature(query)).toBe(
      "record ListQuery(\n    int Limit)\n    : IPagedRequest<ListQuery, User, Page<User>>, IAuthorized\n    where T : class",
    );
    expect(withDeclaration("```csharp\nrecord A.B\n```\n\nDocs", "record B(int X)", "A")).toBe(
      "```csharp\nnamespace A;\nrecord B(int X)\n```\n\nDocs",
    );
  });

  it("moves Roslyn's Returns and Exceptions sections to meta rows", () => {
    const body = [
      "Asynchronously sets a string in the specified cache with the specified key.",
      "",
      "Returns:  ",
      "&nbsp;&nbsp;A task that represents the asynchronous set operation.",
      "",
      "Exceptions:  ",
      "&nbsp;&nbsp;ArgumentNullException  ",
    ].join("\n");
    const s = docSections(body);
    expect(s.body).toBe("Asynchronously sets a string in the specified cache with the specified key.");
    expect(s.returns).toBe("A task that represents the asynchronous set operation.");
    expect(s.throws).toEqual(["ArgumentNullException"]);
  });

  it("lists what Roslyn's type parameters stand for, one per line", () => {
    const s = docSections(
      [
        "A success value or one of 5 specific errors.",
        "",
        "T is TodoViewModel  ",
        "TError1 is PersistenceErrors.Duplicate  ",
        "TKey is Dictionary\\<string, int\\>",
      ].join("\n"),
    );
    expect(s.body).toBe("A success value or one of 5 specific errors.");
    expect(s.typeArgs).toEqual([
      { name: "T", type: "TodoViewModel" },
      { name: "TError1", type: "PersistenceErrors.Duplicate" },
      { name: "TKey", type: "Dictionary<string, int>" },
    ]);
  });

  it("keeps prose that only reads like a type parameter line", () => {
    expect(docSections("The cache is full of entries that expire.").typeArgs).toEqual([]);
    expect(docSections("Note is: important").typeArgs).toEqual([]);
    expect(docSections("It is fine").typeArgs).toEqual([]);
  });

  it("takes every section of a C# comment out, their items whole", () => {
    const s = docSections(
      [
        "Gets it.",
        "",
        "```csharp",
        "Returns:",
        "T is int",
        "```",
        "",
        "**Parameters:**",
        "- `id` — The id.",
        "",
        "  Never `0`.",
        "- `ct` — Cancels.",
        "",
        "**Returns:**  ",
        "The page.",
        "",
        "  - one",
        "",
        "**Responses:**",
        "- `404` — None.",
        "",
        "**Exceptions:**",
        "- [`IOException`](#x) — On *failure*.",
        "",
        "**See also:**",
        "- `Other`",
        "",
        "'q' is not null here.",
      ].join("\n"),
    );
    expect(s.body).toBe("Gets it.\n\n```csharp\nReturns:\nT is int\n```\n\n'q' is not null here.");
    expect(s.params).toEqual([
      { name: "id", text: "The id.\n\nNever `0`." },
      { name: "ct", text: "Cancels." },
    ]);
    expect(s.returns).toBe("The page.\n\n- one");
    expect(s.responses).toEqual(["`404` — None."]);
    expect(s.throws).toEqual(["[`IOException`](#x) — On *failure*."]);
    expect(s.seeAlso).toEqual(["`Other`"]);
    expect(s.typeArgs).toEqual([]);
  });

  it("reads JSDoc's @param, @returns and @throws", () => {
    const s = docSections(
      [
        "Saves it.",
        "",
        "*@param* `ct` — cancels the save",
        "",
        "*@returns* — null when saved",
        "",
        "*@throws* `Error` — on failure",
      ].join("\n"),
    );
    expect(s.body).toBe("Saves it.");
    expect(s.params).toEqual([{ name: "ct", text: "cancels the save" }]);
    expect(s.returns).toBe("null when saved");
    expect(s.throws).toEqual(["Error — on failure"]);
  });
});
