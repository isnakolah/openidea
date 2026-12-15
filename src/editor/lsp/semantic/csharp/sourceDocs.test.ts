import { beforeEach, describe, expect, it, vi } from "vitest";
import { sourceRef } from "../../docLinks/sourceRef";

const files = new Map<string, string[]>();
vi.mock("../../files", () => ({ readFileLines: async (path: string) => files.get(path) ?? null }));

const { csharpSourceDocs } = await import("./sourceDocs");

const PATH = "/w/Query.cs";
/** The documentation of the name marked `‸` in `source`, over the server's `hover`. */
async function docsOf(source: string, hover = "```csharp\nrecord App.Query\n```\n\nFrom the server") {
  const lines = source.split("\n");
  const line = lines.findIndex((l) => l.includes("‸"));
  const col = lines[line]!.indexOf("‸");
  lines[line] = lines[line]!.replace("‸", "");
  files.set(PATH, lines);
  const at = { line, col };
  const docs = await csharpSourceDocs(
    { kind: "markdown", value: hover },
    { path: PATH, range: { start: at, end: at } },
  );
  return { docs, lines, text: docs?.markup.value.replace(/\]\(#source-ref:[^)]*\)/g, "](ref)") ?? null };
}

beforeEach(() => files.clear());

const LIST_QUERY = `namespace App;

/// <summary>List an organization's members</summary>
/// <remarks>
/// Returns a page, your own included, as
/// { <see cref="Page{T}.Data"/>, <see cref="Page{T}.NextCursor"/> }. Filter by <paramref name="Status"/>:
/// with a leading '-' for descending (default <see cref="MemberViewModel.CreatedAt"/>, oldest first).
/// Another organization is a <see cref="OrganizationErrors.NotFound">404</see>.
/// </remarks>
/// <param name="Status"><see cref="UserStatus"/>. Leave it out for all.</param>
[Authorize]
[FeatureFlag(FeatureKeys.Members.GetList, Kinds = new[] { 1, 2 })]
public sealed record ‸ListQuery(
        [FromRoute] OrganizationId OrganizationId, // the route's
        [FromQuery] string? Status = null,
        [FromQuery(Name = "a,(b")] int? Limit = null
    ) : IPagedRequest<ListQuery, User>
{
    public int X;
}`;

describe("C# documentation from source", () => {
  it("reads the prose, its references and the parameters", async () => {
    const { text, docs } = await docsOf(LIST_QUERY);
    expect(text).toBe(
      [
        "```csharp\nrecord App.Query\n```",
        "List an organization's members",
        "Returns a page, your own included, as { [`Page<T>.Data`](ref), [`Page<T>.NextCursor`](ref) }. Filter by `Status`: with a leading '-' for descending (default [`MemberViewModel.CreatedAt`](ref), oldest first). Another organization is a [404](ref).",
        "**Parameters:**\n- `Status` — [`UserStatus`](ref). Leave it out for all.",
      ].join("\n\n"),
    );
    expect(docs!.namespace).toBe("App");
    expect(docs!.declaration).toBe(
      "public sealed record ListQuery(OrganizationId OrganizationId, string? Status = null, int? Limit = null) : IPagedRequest<ListQuery, User>",
    );
  });

  it("links a reference to where the comment spells its last name", async () => {
    const { docs, lines } = await docsOf(LIST_QUERY);
    const refs = [...docs!.markup.value.matchAll(/\]\((#source-ref:[^)]*)\)/g)].map((m) => sourceRef(m[1]!)!);
    expect(refs.every((r) => r.path === PATH)).toBe(true);
    expect(refs.map((r) => /^\w+/.exec(lines[r.line]!.slice(r.col))![0])).toEqual([
      "Data",
      "NextCursor",
      "CreatedAt",
      "NotFound",
      "UserStatus",
    ]);
  });

  it("shows a record's parameter its own description, past other parameters' defaults", async () => {
    const source = LIST_QUERY.replace("‸", "").replace("string? Status", "string? ‸Status");
    const { text, docs } = await docsOf(source, "```csharp\n(parameter) string? Status\n```");
    expect(text).toBe("```csharp\n(parameter) string? Status\n```\n\n[`UserStatus`](ref). Leave it out for all.");
    expect(docs!.declaration).toBeUndefined();
    expect((await docsOf(source.replace("‸", "").replace("int? Limit", "int? ‸Limit"))).docs).toBeNull();
  });

  it("keeps every other tag: sections, lists, tables and examples", async () => {
    const { text } = await docsOf(
      `class Svc {
  /// <summary>Gets <c>{ <see cref="Page{T}"/> }</c>, <b>now</b> or <see langword="null"/>.<br/>See <see href="https://example.com/a_b">the guide</see>.</summary>
  /// <remarks>
  /// 5 * 3_000 costs $5 [sic] &lt;b&gt;.
  ///
  /// - not a list
  /// <list type="bullet"><item>One<list type="number"><item>Nested</item></list></item><item><term>T</term><description>D</description></item></list>
  /// <list type="table"><listheader><term>Code</term><description>Meaning</description></listheader><item><term>404</term><description>a|b</description></item></list>
  /// <example>For example:
  /// <code>
  /// if (x)
  ///     Run("a_b");
  /// </code>
  /// </example>
  /// </remarks>
  /// <typeparam name="T">The row.</typeparam>
  /// <param name="id">The id.</param>
  /// <param name="empty"></param>
  /// <returns>The page.<para>Or nothing.</para></returns>
  /// <response code="404">No such page.</response>
  /// <exception cref="System.IO.IOException">When it <c>fails</c>.</exception>
  /// <exception cref="ArgumentException"/>
  /// <seealso cref="Other(int)"/>
  public async Task<Page<T>?> ‸Get<T>(int id, int empty)
  {`,
      "```csharp\n(awaitable) Task<Page<T>?> Svc.Get<T>(int id, int empty)\n```\n\nGets\n\nT is string",
    );
    expect(text).toBe(
      [
        "```csharp\n(awaitable) Task<Page<T>?> Svc.Get<T>(int id, int empty)\n```",
        "Gets `{ Page<T> }`, **now** or `null`.  \nSee [the guide](https://example.com/a_b).",
        "5 \\* 3\\_000 costs \\$5 \\[sic\\] \\<b\\>.",
        "\\- not a list",
        "- One\n\n  1. Nested\n- **T** — D",
        "| Code | Meaning |\n| --- | --- |\n| 404 | a\\|b |",
        "For example:",
        '```csharp\nif (x)\n    Run("a_b");\n```',
        "**Type parameters:**\n- `T` — The row.",
        "**Parameters:**\n- `id` — The id.",
        "**Returns:**  \nThe page.\n\n  Or nothing.",
        "**Responses:**\n- `404` — No such page.",
        "**Exceptions:**\n- [`System.IO.IOException`](ref) — When it `fails`.\n- [`ArgumentException`](ref)",
        "**See also:**\n- [`Other(int)`](ref)",
        "T is string",
      ].join("\n\n"),
    );
  });

  it("leaves to the server what the source can't say", async () => {
    const none = [
      "/// <inheritdoc/>\npublic void ‸Run() {}",
      "/// <summary>Not & well formed</summary>\npublic void ‸Run() {}",
      "/// <summary>The method's.</summary>\npublic void Run()\n{\n    var ‸x = 1;",
      "/// <summary>The method's.</summary>\npublic int Run() =>\n    items.Sum(‸x => x);",
      "/// <summary>The first's.</summary>\npublic int A;\npublic int ‸B;",
      "enum Kind\n{\n    /// <summary>The first's.</summary>\n    One,\n    ‸Two,",
      "public void ‸Run() {}",
    ];
    for (const source of none)
      // oxlint-disable-next-line no-await-in-loop -- the cases share the mocked file
      expect((await docsOf(source)).docs, source).toBeNull();
  });

  it("finds the comment of members of every shape", async () => {
    const found = [
      "enum Kind\n{\n    One,\n    /// <summary>Its own.</summary>\n    ‸Two,",
      "/// <summary>Its own.</summary>\n\n[Foo(\n    1,\n    2)]\npublic static Dictionary<string, (int, int)>\n    ‸Map { get; } = [];",
      "int a;\n/// <summary>Its own.</summary>\npublic (int, string) ‸Pair;",
      "/// <summary>Its own.</summary>\n#pragma warning disable\npublic event EventHandler? ‸Changed;",
    ];
    // oxlint-disable-next-line no-await-in-loop -- the cases share the mocked file
    for (const source of found) expect((await docsOf(source)).text, source).toContain("Its own.");
  });

  it("gives an undocumented type its declaration, with the server's documentation", async () => {
    const { docs } = await docsOf('[Obsolete("a]b{")]\npublic partial class ‸Box<T> : Base\n    where T : class\n{');
    expect(docs).toEqual({
      markup: { kind: "markdown", value: "```csharp\nrecord App.Query\n```\n\nFrom the server" },
      declaration: "public class Box<T> : Base where T : class",
    });
  });
});
