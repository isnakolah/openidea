import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setNow } from "../../shared/format";
import { lead, member } from "../../sample/people";
import { card, tableForTwo } from "../../sample/table";
import { useFactory } from "../../store";
import { parsePatch } from "../../task/patch";
import { Stage } from "../Stage";
import { useFollow } from "../store";
import { body, running, step } from "../testing";
import type { StepBody, WorkStep } from "../types";
import { withNotes } from "./Lines";

const client = vi.hoisted(() => ({
  follow: vi.fn(),
  cancel: vi.fn(),
  steps: vi.fn(),
  step: vi.fn(),
  picture: vi.fn(),
}));
vi.mock("../client", async (real) => ({ ...(await real<object>()), followClient: () => client }));

const EMPTY: StepBody = { ...body(""), output: null };
const DIFF = [
  "--- a/src/OrderService.cs",
  "+++ b/src/OrderService.cs",
  "@@ -10,3 +10,4 @@",
  " var shop = shops.Get(id);",
  "+var now = clock.Now;",
  "-return Accept(order, clock.Now);",
  "+return Accept(order, now);",
  " }",
  "",
].join("\n");

const show = (over: Partial<WorkStep>, shows: Partial<StepBody> | undefined = {}, live = false) =>
  render(<Stage step={step(4, over)} body={shows && { ...EMPTY, ...shows }} live={live} />);
const LOCK = "Hidden: it looks like a key";

beforeEach(() => {
  vi.clearAllMocks();
  setNow(60_000);
  const factory = tableForTwo({
    cards: [card(52, { state: "building", people: ["Builder-5"] })],
    members: [lead, member("builder", 5, { state: "working", task: 52 })],
    decisions: [],
  });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
});
afterEach(() => {
  cleanup();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
  useFollow.setState(useFollow.getInitialState(), true);
});

describe("what each kind of step shows", () => {
  it("read: the files and the lines in them", () => {
    const files = [
      { path: "src/Shops/Shop.cs", lines: null, added: null, removed: null },
      { path: "src/Orders/OrdersController.cs", lines: { from: 19, to: 47 }, added: null, removed: null },
    ];
    show({ kind: "read", verb: "read", object: null, count: 2 }, { files });
    expect(screen.getByText("Shop.cs")).toBeInTheDocument();
    expect(screen.getByText("src/Orders")).toBeInTheDocument();
    expect(screen.getByText("lines 20 to 48")).toBeInTheDocument();
  });

  it("edit: the change, its counts, and that several edits are one", () => {
    show({ path: "src/OrderService.cs", added: 2, removed: 1, joined: 3 }, { diff: DIFF });
    expect(screen.getByText("+2")).toBeInTheDocument();
    expect(screen.getByText("\u22121")).toBeInTheDocument();
    expect(screen.getByText(/^3 edits in .*, shown as one$/)).toBeInTheDocument();
    expect(document.querySelector("[data-follow-stage]")).toHaveTextContent("return Accept(order, now);");
  });

  it("tests: the counts first, then what failed and why", () => {
    const rows = [{ state: "failed" as const, name: "Refuses_after_closing", message: "got nothing", ms: 14 }];
    show(
      {
        kind: "tests",
        verb: "test",
        object: "dotnet test",
        tests: { passed: 61, failed: 2, total: 63 },
        end: "failed",
      },
      { rows },
    );
    expect(screen.getByText("63 tests")).toBeInTheDocument();
    expect(screen.getByText("61 pass")).toBeInTheDocument();
    expect(screen.getByText("2 fail")).toBeInTheDocument();
    expect(screen.getByText("got nothing")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Failed" })).toBeInTheDocument();
  });

  it("tests that run: how many of them ran", () => {
    show({ kind: "tests", verb: "test", tests: { passed: 41, failed: 0, total: 63 }, ...running });
    expect(screen.getByText("41 of 63 tests")).toBeInTheDocument();
  });

  it("build: that it went through, else its errors", () => {
    show({ kind: "build", verb: "build", object: "Orders API" }, { output: "Orders API  6.9 s" });
    expect(screen.getByText("Built")).toBeInTheDocument();
    cleanup();
    const rows = [{ state: "failed" as const, name: "WaitingList.cs:31", message: "no member", ms: null }];
    show({ kind: "build", verb: "build", object: "Orders API", end: "failed" }, { rows });
    expect(screen.queryByText("Built")).toBeNull();
    expect(screen.getByText("no member")).toBeInTheDocument();
  });

  it("page: the picture, in which nothing can be pressed", async () => {
    client.picture.mockResolvedValue({ mime: "image/png", base64: "AAAA" });
    show({ kind: "page", verb: "open", object: "localhost:5174/checkout", picture: true });
    const picture = await screen.findByRole("img", { name: "The page at localhost:5174/checkout" });
    expect(picture).toHaveAttribute("src", "data:image/png;base64,AAAA");
  });

  it("page: draws nothing that is not a picture", async () => {
    client.picture.mockResolvedValue({ mime: "text/html", base64: "AAAA" });
    show({ kind: "page", verb: "open", object: "localhost:5174/checkout", picture: true });
    expect(await screen.findByText("No picture yet")).toBeInTheDocument();
  });

  it("commits: what went in, and why the rest stays out", () => {
    show(
      { kind: "commits", verb: "sort", object: null, count: 1 },
      {
        commits: [{ subject: "Refuse late orders", files: [{ path: "src/A.cs", lines: null, added: 4, removed: 1 }] }],
        left: [{ path: ".env.test", reason: "secret", why: "Holds a key" }],
      },
    );
    expect(screen.getByText("Refuse late orders")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "What stays out" })).toHaveTextContent("Holds a key");
  });

  it("plan: its points", () => {
    show(
      { kind: "plan", verb: "plan", object: "CRT-820" },
      { rows: [{ state: "waiting", name: "Put it after #53", message: null, ms: null }] },
    );
    expect(screen.getByText("Put it after #53")).toBeInTheDocument();
  });
});

describe("notes of a review", () => {
  const [file] = parsePatch(DIFF);
  const note = (line: number | null) => ({ path: "src/OrderService.cs", line, text: `about ${line}` });

  it("stand under their lines, and the lines are all there once", () => {
    const parts = withNotes(file!, [note(10)]);
    expect(parts.map((p) => ("note" in p ? "note" : "lines"))).toEqual(["lines", "note", "lines"]);
    const lines = parts.flatMap((p) => ("file" in p ? p.file.hunks.flatMap((h) => h.lines) : []));
    expect(lines).toEqual(file!.hunks.flatMap((h) => h.lines));
  });

  it("on lines that are not shown stand at the end", () => {
    const parts = withNotes(file!, [note(900), note(null)]);
    expect(parts.map((p) => ("note" in p ? p.note.line : "lines"))).toEqual(["lines", 900, null]);
  });

  it("are told with who wrote them and where", () => {
    show(
      { kind: "review", verb: "review", role: "reviewer", member: "Reviewer-1", path: "src/OrderService.cs" },
      { diff: DIFF, notes: [note(10)] },
    );
    const shown = document.querySelector("[data-follow-note]");
    expect(shown).toHaveTextContent("OrderService.cs:11");
    expect(shown).toHaveTextContent("about 10");
  });
});

describe("output", () => {
  const run = { kind: "run", verb: "run", object: "shop order" } as const;

  it("is text, whatever is in it", () => {
    const evil = '<img src=x onerror="alert(1)"> [here](https://example.test) https://example.test';
    show(run, { output: `${evil}\n\u001b[31mred\u001b[0m` });
    const output = document.querySelector("[data-follow-output]")!;
    expect(output.querySelector("img, a, button")).toBeNull();
    expect(output).toHaveTextContent(evil);
    expect(output.lastElementChild!.textContent).toBe("red");
  });

  it("draws the last lines, and the earlier ones when asked", () => {
    show(run, { output: Array.from({ length: 512 }, (_, i) => `line ${i}`).join("\n") });
    const output = document.querySelector("[data-follow-output]")!;
    expect(output.children).toHaveLength(301);
    fireEvent.click(screen.getByRole("button", { name: "212 earlier lines" }));
    expect(output.children).toHaveLength(512);
  });

  it("says of lines nobody has only how many they are", () => {
    show(run, { output: "last", earlierLines: 1 });
    expect(screen.getByText("1 earlier line")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /earlier/ })).toBeNull();
  });

  it("has a lock only where a secret was found", () => {
    const shows = { output: "a\nKEY=••••\nb", hiddenLines: [1] };
    show({ ...run, hidden: true }, shows);
    expect(screen.getAllByRole("img", { name: LOCK })).toHaveLength(1);
    cleanup();
    show({ ...run, hidden: false }, shows);
    expect(screen.queryByRole("img", { name: LOCK })).toBeNull();
  });
});

describe("texts that are not there", () => {
  it("are waited for without a word about a secret", () => {
    show({ kind: "run", verb: "run", object: null, hidden: true, texts: "waiting", exit: 0 }, { output: "x" });
    expect(document.querySelector("[data-follow-stage]")).toBeEmptyDOMElement();
    expect(screen.queryByRole("img", { name: LOCK })).toBeNull();
    expect(screen.getByText(/^exit 0/)).toBeInTheDocument();
  });

  it("that never come are said to be not kept", () => {
    show({ kind: "run", verb: "run", object: null, texts: "notKept" }, undefined);
    expect(document.querySelector("[data-follow-stage]")).toHaveTextContent(/^Not kept/);
  });
});

describe("reading holds the picture", () => {
  beforeEach(() =>
    useFollow.setState({ target: { type: "task", task: 52 }, steps: [step(4)], total: 1, shown: 4, seen: 4 }),
  );
  const box = () => document.querySelector("[data-follow-stage]")!;

  it("when the person scrolls, and not when the picture does", () => {
    show({}, { diff: DIFF }, true);
    fireEvent.scroll(box());
    expect(useFollow.getState().at).toBeNull();
    fireEvent.wheel(box());
    fireEvent.scroll(box());
    expect(useFollow.getState().at).toBe(4);
  });

  it("but never in the look above the line", () => {
    render(<Stage step={step(4)} body={{ ...EMPTY, diff: DIFF }} live small />);
    fireEvent.wheel(box());
    fireEvent.scroll(box());
    expect(useFollow.getState().at).toBeNull();
  });
});
