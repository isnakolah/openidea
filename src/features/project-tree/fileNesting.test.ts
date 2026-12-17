import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectNode, TreeModel } from "./model";

const {
  childStems,
  DEFAULT_FILE_NESTING,
  DEFAULT_FILE_NESTING_RULES,
  nestSiblings,
  validRules,
  withFileNesting,
  setFileNestingConfig,
  useFileNesting,
} = await import("./fileNesting");

const node = (path: string, dir = false, extra: Partial<ProjectNode> = {}): ProjectNode => ({
  key: path,
  path,
  chain: [path],
  label: path.slice(path.lastIndexOf("/") + 1),
  dir,
  root: false,
  entry: null,
  ignored: false,
  excluded: false,
  symlink: false,
  ...extra,
});

const labels = (nodes: readonly ProjectNode[]) => nodes.map((n) => n.label);

const model = (children: Record<string, ProjectNode[]>): TreeModel => ({
  roots: [],
  children: new Map(Object.entries(children)),
  byKey: new Map(),
  keyOfPath: new Map(),
});

describe("validRules", () => {
  it("drops empty, one-sided and duplicate rules", () => {
    expect(
      validRules([
        { parent: "", child: "_test.go" },
        { parent: ".go", child: "" },
        { parent: ".go", child: ".go" },
        { parent: ".go", child: "_test.go" },
        { parent: ".tsx", child: ".test.tsx" },
      ]),
    ).toEqual([
      { parent: ".go", child: "_test.go" },
      { parent: ".tsx", child: ".test.tsx" },
    ]);
  });

  it("keeps entries the stored JSON cannot parse into rules", () => {
    const broken = [undefined, { parent: 3, child: 4 }] as unknown as Parameters<typeof validRules>[0];
    expect(validRules(broken)).toEqual([]);
  });
});

describe("nestSiblings", () => {
  it("nests test and generated files under their parents, one file each", () => {
    const files = [
      node("/demo/Button.test.tsx"),
      node("/demo/Button.tsx"),
      node("/demo/handler.go"),
      node("/demo/handler_test.go"),
      node("/demo/orphan_test.go"),
      node("/demo/theme.css"),
      node("/demo/theme.css.map"),
    ];
    const result = nestSiblings(files, DEFAULT_FILE_NESTING_RULES)!;
    expect(labels(result.nodes)).toEqual(["Button.tsx", "handler.go", "orphan_test.go", "theme.css"]);
    expect([...result.nested.entries()].map(([k, kids]) => [k.slice(k.lastIndexOf("/") + 1), labels(kids)])).toEqual([
      ["Button.tsx", ["Button.test.tsx"]],
      ["handler.go", ["handler_test.go"]],
      ["theme.css", ["theme.css.map"]],
    ]);
  });

  it("keeps a child flat when no parent of its directory matches", () => {
    const files = [node("/demo/orphan_test.go"), node("/demo/other.go")];
    expect(nestSiblings(files, DEFAULT_FILE_NESTING_RULES)).toBeNull();
  });

  it("does not nest across directories", () => {
    expect(nestSiblings([node("/a/other_test.go")], DEFAULT_FILE_NESTING_RULES)).toBeNull();
  });

  it("never nests a child below another child", () => {
    const files = [node("/demo/c.go"), node("/demo/c_test.go"), node("/demo/c_test_meta.go")];
    const result = nestSiblings(files, [
      { parent: ".go", child: "_test.go" },
      { parent: "_test.go", child: "_meta.go" },
    ])!;
    expect(labels(result.nodes)).toEqual(["c.go", "c_test_meta.go"]);
    expect(result.nested.get("/demo/c.go")).toEqual([files[1]]);
  });

  it("nests several children under one parent", () => {
    const files = [node("/demo/App.spec.tsx"), node("/demo/App.test.tsx"), node("/demo/App.tsx")];
    const result = nestSiblings(files, [
      { parent: ".tsx", child: ".test.tsx" },
      { parent: ".tsx", child: ".spec.tsx" },
    ])!;
    expect(labels(result.nodes)).toEqual(["App.tsx"]);
    expect(result.nested.get("/demo/App.tsx")!.map((n) => n.label)).toEqual(["App.test.tsx", "App.spec.tsx"]);
  });

  it("leaves directories, placeholders and member rows out of matching", () => {
    const files = [
      node("/demo/sub", true),
      node("/demo/new", false, { placeholder: "file" }),
      node("/demo/x.go"),
      node("/demo/x_test.go"),
    ];
    const result = nestSiblings(files, DEFAULT_FILE_NESTING_RULES)!;
    expect(labels(result.nodes)).toEqual(["sub", "new", "x.go"]);
    expect(result.nested.get("/demo/x.go")!.map((n) => n.label)).toEqual(["x_test.go"]);
  });

  it("returns null without rules or matches", () => {
    const files = [node("/demo/a.go"), node("/demo/a_test.go")];
    expect(nestSiblings(files, [])).toBeNull();
    expect(nestSiblings(files, [{ parent: ".kt", child: "_test.kt" }])).toBeNull();
    expect(nestSiblings([], DEFAULT_FILE_NESTING_RULES)).toBeNull();
  });
});

describe("withFileNesting", () => {
  it("rewrites the affected directories and keeps the rest of the model", () => {
    const nested = node("/p/demo/handler_test.go");
    const parent = node("/p/demo/handler.go");
    const readme = node("/p/README.md");
    const base = model({
      "/p": [node("/p/demo", true), readme],
      "/p/demo": [parent, nested],
      "/p/demo/handler.go": [],
    });
    const result = withFileNesting(base, DEFAULT_FILE_NESTING_RULES)!;
    expect(labels(result.children.get("/p/demo")!)).toEqual(["handler.go"]);
    expect(result.children.get("/p/demo/handler.go")).toEqual([nested]);
    expect(result.children.get("/p")).toBe(base.children.get("/p"));
    expect(result.byKey).toBe(base.byKey);
    expect(result.keyOfPath).toBe(base.keyOfPath);
  });

  it("returns the model itself when no directory matches", () => {
    const base = model({ "/p": [node("/p/README.md")] });
    expect(withFileNesting(base, DEFAULT_FILE_NESTING_RULES)).toBe(base);
    expect(withFileNesting(base, [])).toBe(base);
  });
});

describe("configuration", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("ships on, with the first rules and the .NET ones Rider nests", () => {
    expect(DEFAULT_FILE_NESTING.enabled).toBe(true);
    expect(DEFAULT_FILE_NESTING_RULES.slice(0, 3)).toEqual([
      { parent: ".go", child: "_test.go" },
      { parent: ".tsx", child: ".test.tsx" },
      { parent: ".css", child: ".css.map" },
    ]);
    expect(DEFAULT_FILE_NESTING_RULES).toContainEqual({ parent: ".cs", child: ".*.cs" });
  });

  it("gives rules saved before the .NET ones those too, and keeps edited rules", async () => {
    const first = DEFAULT_FILE_NESTING_RULES.slice(0, 3);
    localStorage.setItem("openidea.projectTree.fileNesting", JSON.stringify({ enabled: false, rules: first }));
    vi.resetModules();
    let fresh = await import("./fileNesting");
    expect(fresh.useFileNesting.getState().config).toEqual({ enabled: false, rules: DEFAULT_FILE_NESTING_RULES });
    localStorage.setItem(
      "openidea.projectTree.fileNesting",
      JSON.stringify({ enabled: true, rules: first.slice(0, 2) }),
    );
    vi.resetModules();
    fresh = await import("./fileNesting");
    expect(fresh.useFileNesting.getState().config.rules).toEqual(first.slice(0, 2));
  });

  it("stores the switch and rules for the next session", async () => {
    setFileNestingConfig({
      enabled: true,
      rules: [
        { parent: ".ts", child: ".gen.ts" },
        { parent: "", child: "x" },
      ],
    });
    expect(useFileNesting.getState().config).toEqual({ enabled: true, rules: [{ parent: ".ts", child: ".gen.ts" }] });
    expect(JSON.parse(localStorage.getItem("openidea.projectTree.fileNesting")!)).toEqual({
      enabled: true,
      rules: [{ parent: ".ts", child: ".gen.ts" }],
    });
    vi.resetModules();
    const fresh = await import("./fileNesting");
    expect(fresh.useFileNesting.getState().config).toEqual({
      enabled: true,
      rules: [{ parent: ".ts", child: ".gen.ts" }],
    });
  });

  it("falls back to the defaults on unparsable storage", async () => {
    localStorage.setItem("openidea.projectTree.fileNesting", "{oops");
    vi.resetModules();
    const fresh = await import("./fileNesting");
    expect(fresh.useFileNesting.getState().config).toEqual(DEFAULT_FILE_NESTING);
  });
});

describe(".NET files, nested as Rider does", () => {
  const names = (ns: readonly { label: string }[] | undefined) => ns?.map((n) => n.label) ?? [];
  const file = (label: string) => ({ key: `/p/${label}`, label, path: `/p/${label}`, dir: false }) as ProjectNode;

  it("puts settings, partial classes, code-behind and generated code under their file", () => {
    const nodes = [
      "Todo.cs",
      "Todo.AuditTrail.cs",
      "Todo.Events.Created.cs",
      "appsettings.json",
      "appsettings.Development.json",
      "Counter.razor",
      "Counter.razor.cs",
      "Counter.razor.css",
      "Strings.resx",
      "Strings.Designer.cs",
      "Program.cs",
    ].map(file);
    const out = nestSiblings(nodes, DEFAULT_FILE_NESTING_RULES)!;
    expect(names(out.nodes)).toEqual(["Todo.cs", "appsettings.json", "Counter.razor", "Strings.resx", "Program.cs"]);
    expect(names(out.nested.get("/p/Todo.cs"))).toEqual(["Todo.AuditTrail.cs", "Todo.Events.Created.cs"]);
    expect(names(out.nested.get("/p/appsettings.json"))).toEqual(["appsettings.Development.json"]);
    expect(names(out.nested.get("/p/Counter.razor"))).toEqual(["Counter.razor.cs", "Counter.razor.css"]);
    expect(names(out.nested.get("/p/Strings.resx"))).toEqual(["Strings.Designer.cs"]);
  });

  it("nests a file under its closest parent, one level deep", () => {
    const rule = [{ parent: ".cs", child: ".*.cs" }];
    let out = nestSiblings(["Todo.Events.cs", "Todo.Events.Created.cs"].map(file), rule)!;
    expect(names(out.nested.get("/p/Todo.Events.cs"))).toEqual(["Todo.Events.Created.cs"]);
    // A.B.cs is nested itself, so A.B.C.cs goes to A.cs beside it.
    out = nestSiblings(["A.cs", "A.B.cs", "A.B.C.cs"].map(file), rule)!;
    expect(names(out.nodes)).toEqual(["A.cs"]);
    expect(names(out.nested.get("/p/A.cs"))).toEqual(["A.B.cs", "A.B.C.cs"]);
  });

  it("matches a * only between dots", () => {
    expect(childStems("Todo.AuditTrail.cs", ".*.cs")).toEqual(["Todo"]);
    expect(childStems("A.B.C.cs", ".*.cs")).toEqual(["A.B", "A"]);
    expect(childStems("Todo.cs", ".*.cs")).toEqual([]);
    expect(childStems(".cs", ".*.cs")).toEqual([]);
  });
});
