import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, HealthAbout, HealthRule } from "@/platform/ipc";
import { bindingsFor } from "@/platform/keymap";
import { orders } from "../../sample/board";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { dropDrafts } from "../drafts";
import { Rules } from "./Rules";
import { useHealthPage } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));
const ask = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/messages", async (original) => ({
  ...(await original<typeof import("@/workbench/messages")>()),
  ask,
}));

/** A time on the 23rd of December, a Wednesday, or days before it. */
const at = (hour: number, minute = 0, days = 0) => new Date(2026, 11, 23 + days, hour, minute).getTime();
const NOW = at(15, 6);
const NOTHING = { hits: 0, of: 0, ms: null };

const rule = (id: string, over: Partial<HealthRule> = {}): HealthRule => ({
  id,
  source: "proposal",
  about: null,
  title: "",
  by: "You",
  atMs: at(16, 20, -1),
  tasks: [],
  before: NOTHING,
  since: NOTHING,
  name: `Rule ${id}`,
  group: "work",
  text: `The words of ${id}.`,
  suggestedBy: null,
  ranUnder: 3,
  rewordedMs: null,
  earlier: [],
  ...over,
});
const guest = rule("guest", {
  name: "Start with what the guest notices",
  group: "report",
  text: "Start every finished task with what changes for the guest or the kitchen.",
});
const lint = rule("lint", {
  name: "Lint before handing over",
  text: "Run `pnpm lint` before a task goes to the Tester.",
});
const pay = rule("pay", { name: "Ask before changing payment rules", group: "hands" });
const several = (count: number) => Array.from({ length: count }, (_, i) => rule(`r${i + 1}`));

let factory: FactorySnapshot;
let rules: readonly HealthRule[];
let draw: () => void;

/** What the engine does, as far as this list sees it. */
function changed(action: FactoryAction): void {
  const put = (id: string, over: Partial<HealthRule>) =>
    (rules = rules.map((r) => (r.id === id ? { ...r, ...over } : r)));
  if (action.type === "rewordRule") put(action.rule, { text: action.text, rewordedMs: NOW, ranUnder: 0 });
  else if (action.type === "undoWording") put(action.rule, { ...guest });
  else if (action.type === "undoChange") rules = rules.filter((r) => r.id !== action.change);
  else if (action.type === "answerProposal") rules = rules.filter((r) => r.id !== action.proposal);
  else if (action.type === "forgetLesson") rules = rules.filter((r) => r.id !== action.lesson);
  else if (action.type === "putBack") rules = [guest, ...rules];
}

function Page() {
  const [, turn] = useState(0);
  // oxlint-disable-next-line react/globals -- the test draws the page again from outside
  draw = () => turn((n) => n + 1);
  return <Rules rules={rules} keptIn=".openidea/factory/learned.md" kept />;
}
async function open(shown: readonly HealthRule[], over: Partial<FactorySnapshot> = {}) {
  rules = shown;
  factory = { ...factory, ...over };
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<Page />));
}

const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => reactAct(async () => fireEvent.click(button(name)));
const choose = async (name: string, item: string | RegExp) => {
  await press(`More: ${name}`);
  await reactAct(async () => fireEvent.click(screen.getByRole("menuitem", { name: item })));
};
const row = (name: string) => button(name).closest("li")!;
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Wording of the rule" });
const write = (value: string) => fireEvent.change(field(), { target: { value } });
const key = (init: { key: string; metaKey?: boolean }) => reactAct(async () => void fireEvent.keyDown(field(), init));
const said = () => notify.mock.calls.at(-1)![0] as { title: string; actions?: { label: string; run: () => void }[] };
const undo = () => reactAct(async () => said().actions![0]!.run());

beforeEach(() => {
  setNow(NOW);
  for (const f of [...Object.values(client), notify]) f.mockReset();
  factory = orders();
  client.snapshot.mockImplementation(async () => factory);
  client.act.mockImplementation(async (action: FactoryAction) => {
    changed(action);
    draw();
    return { revision: factory.revision, task: null, message: null, made: null, next: null, repeated: false };
  });
  useHealthPage.setState({ open: null, about: null, draft: "" });
  dropDrafts();
});

describe("the list", () => {
  it("is not there without rules", async () => {
    await open([]);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("is one list up to four rules", async () => {
    await open([lint, guest, pay, rule("fourth")]);
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
    expect(within(screen.getByRole("list", { name: "In effect" })).getAllByRole("listitem")).toHaveLength(4);
  });

  it("has groups with their counts from five on", async () => {
    await open([lint, guest, pay, rule("fourth"), rule("fifth", { group: null })]);
    const groups = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(groups).toEqual(["How the team works3", "How it reports to you1", "What it must not touch1"]);
    const hands = screen.getByRole("list", { name: "What it must not touch" });
    expect(within(hands).getByRole("button", { name: pay.name! })).toBeInTheDocument();
  });

  it("can be searched from nine on", async () => {
    await open(several(8));
    expect(screen.queryByLabelText("Find a rule")).toBeNull();
    rules = [...several(8), guest];
    await reactAct(async () => draw());
    const find = screen.getByLabelText("Find a rule");
    // Words of the text are found as well as the name.
    fireEvent.change(find, { target: { value: "KITCHEN" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(button(guest.name!)).toBeInTheDocument();
    fireEvent.change(find, { target: { value: "bicycle" } });
    expect(screen.queryAllByRole("listitem")).toEqual([]);
    expect(screen.getByText("No rule says that. Ask the Lead below, it can make one.")).toBeInTheDocument();
    fireEvent.keyDown(find, { key: "Escape" });
    expect(screen.getAllByRole("listitem")).toHaveLength(9);
  });
});

describe("a rule", () => {
  it("is a line that opens, with who decided it and how many tasks ran under it", async () => {
    await open([guest]);
    expect(button(guest.name!)).toHaveAttribute("aria-expanded", "false");
    expect(row(guest.name!)).toHaveTextContent("yesterday, 16:20");
    await press(guest.name!);
    expect(button(guest.name!)).toHaveAttribute("aria-expanded", "true");
    expect(row(guest.name!)).toHaveTextContent("You decided it yesterday at 16:20. 3 tasks have run under it.");
    await press("Show Less");
    expect(button(guest.name!)).toHaveAttribute("aria-expanded", "false");
    expect(button(guest.name!)).toHaveFocus();
  });

  it("compares before and since where there is something on both sides", async () => {
    await open([
      rule("checked", { before: { hits: 2, of: 4, ms: null }, since: { hits: 0, of: 10, ms: null } }),
      rule("fresh", { before: { hits: 2, of: 4, ms: null } }),
    ]);
    await press("Rule checked");
    expect(row("Rule checked")).toHaveTextContent(/Tasks sent back.*before.*2 of 4.*since.*0 of 10/);
    expect(row("Rule checked")).not.toHaveTextContent("have run under it");
    await press("Rule fresh");
    expect(row("Rule fresh")).not.toHaveTextContent("before");
    expect(row("Rule fresh")).toHaveTextContent("3 tasks have run under it.");
  });

  it("shows an address by its host", async () => {
    const href = "https://handbook.example.test/kitchen/menu-texts?lang=en#guests";
    await open([rule("guide", { text: `Name the part you followed: ${href}. Ida Holm reads it first.` })]);
    expect(screen.queryByRole("link")).toBeNull();
    await press("Rule guide");
    const link = screen.getByRole("link", { name: "handbook.example.test" });
    expect(link).toHaveAttribute("href", href);
    expect(row("Rule guide")).toHaveTextContent("Ida Holm reads it first.");
  });

  it("without a name goes by its first words, and says no date it does not know", async () => {
    await open([
      rule("old", {
        source: "lesson",
        name: null,
        group: null,
        text: null,
        title: "The test database has to run before the flows are tried.",
        by: "Tester",
        atMs: 0,
        ranUnder: null,
      }),
    ]);
    const name = "The test database has to run…";
    expect(row(name)).toHaveTextContent("before the flows are tried.");
    expect(row(name)).not.toHaveTextContent(/1970|today|yesterday/);
    await press(name);
    expect(row(name)).toHaveTextContent("The test database has to run before the flows are tried.");
    expect(row(name)).not.toHaveTextContent(/1970|wrote it down/);
  });

  it.each([
    [
      { type: "sameFailure", check: "Tested at each edge of a range it changes", said: "", paths: [], known: false },
      "A check for every new task",
    ],
    [
      { type: "sameFailure", check: "Works on a phone", said: "", paths: ["src/menu"], known: false },
      "A check for new tasks in src/menu",
    ],
    [{ type: "stopped", silent: 2, stuck: 0, last: null }, "Long builds and tests in parts"],
    [{ type: "waiting", role: "tester", count: 2, days: 2, most: 3 }, "Three Testers"],
  ] satisfies [HealthAbout, string][])("that was suggested has a whole name: %#", async (about, name) => {
    await open([rule("agreed", { source: "change", about, name: null, group: null, text: null })]);
    expect(row(name)).toBeInTheDocument();
    if (about.type === "sameFailure") expect(row(name)).toHaveTextContent(about.check);
    expect(document.body).not.toHaveTextContent("…");
  });

  it("is asked about from its button and with the key that writes to the Lead", async () => {
    await open([guest, lint]);
    await press(`Ask the Lead About It: ${guest.name}`);
    expect(useHealthPage.getState().about).toEqual({ id: "guest", name: guest.name });
    const [binding = ""] = bindingsFor("factory.message");
    fireEvent.keyDown(button(lint.name!), {
      key: "l",
      code: "KeyL",
      metaKey: binding === "Meta+L",
      ctrlKey: binding === "Ctrl+L",
    });
    expect(useHealthPage.getState().about).toEqual({ id: "lint", name: lint.name });
  });

  it("is only read while another tool runs the factory", async () => {
    await open([guest], { external: "inspect" });
    expect(screen.queryByRole("button", { name: /^Ask the Lead About It/ })).toBeNull();
    await press(`More: ${guest.name}`);
    expect(screen.getByRole("menuitem", { name: "Copy Text" })).not.toHaveAttribute("aria-disabled");
    for (const name of ["Change the Wording…", "Remove This Rule"])
      expect(screen.getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
  });
});

describe("other words", () => {
  const WORDS = "Start every finished task with what changes for the guest, in one sentence.";

  it("are written in the row, saved from the keyboard and taken back", async () => {
    await open([guest, lint]);
    await choose(guest.name!, "Change the Wording…");
    expect(field()).toHaveFocus();
    expect(field()).toHaveValue(guest.text!);
    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
    write("   ");
    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
    await key({ key: "Enter", metaKey: true });
    expect(acted()).toEqual([]);

    write(WORDS);
    expect(button("Save")).not.toHaveAttribute("aria-disabled", "true");
    await key({ key: "Enter" });
    expect(acted()).toEqual([]);
    await key({ key: "Enter", metaKey: true });
    expect(acted()).toEqual([{ type: "rewordRule", rule: "guest", text: WORDS }]);
    expect(screen.queryByRole("textbox", { name: "Wording of the rule" })).toBeNull();
    expect(row(guest.name!)).toHaveTextContent(WORDS);
    expect(row(guest.name!)).toHaveTextContent(
      "You changed the wording just now. No task has run under the new wording yet.",
    );
    expect(button(`More: ${guest.name}`)).toHaveFocus();

    expect(said().title).toBe("The new wording applies from the next task.");
    await undo();
    expect(acted().at(-1)).toEqual({ type: "undoWording", rule: "guest" });
    expect(row(guest.name!)).toHaveTextContent(guest.text!);
  });

  it("are left with Escape, and the focus goes back to More", async () => {
    await open([guest]);
    await choose(guest.name!, "Change the Wording…");
    write(WORDS);
    ask.mockResolvedValueOnce({ button: "cancel", checked: false });
    await key({ key: "Escape" });
    expect(field()).toHaveValue(WORDS);
    ask.mockResolvedValueOnce({ button: "discard", checked: false });
    await key({ key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Wording of the rule" })).toBeNull();
    expect(button(`More: ${guest.name}`)).toHaveFocus();
    expect(acted()).toEqual([]);
  });

  it("stay in the field when they are refused", async () => {
    await open([guest]);
    client.act.mockRejectedValueOnce(new Error("The rule says this already"));
    await choose(guest.name!, "Change the Wording…");
    write(WORDS);
    await key({ key: "Enter", metaKey: true });
    expect(field()).toHaveValue(WORDS);
  });

  it("say how long they are from 1,000 characters on", async () => {
    await open([guest]);
    await choose(guest.name!, "Change the Wording…");
    write("a".repeat(999));
    expect(screen.queryByText(/characters$/)).toBeNull();
    write("a".repeat(1000));
    expect(screen.getByText("1,000 of 1,200 characters")).toBeInTheDocument();
    expect(field()).toHaveAttribute("maxlength", "1200");
  });

  it("do not change a setting, and the row says so", async () => {
    const three = rule("three", {
      source: "change",
      about: { type: "waiting", role: "tester", count: 2, days: 3, most: 4 },
      name: "Three Testers",
    });
    await open([three]);
    await press("Three Testers");
    expect(row("Three Testers")).toHaveTextContent("It comes from a setting, which its words do not change.");
    await choose("Three Testers", "Change the Wording…");
    expect(
      screen.getByText("Applies from the next task. The Lead is told. The setting itself stays as it is."),
    ).toBeInTheDocument();
  });
});

describe("removing", () => {
  it.each<[HealthRule["source"], FactoryAction]>([
    ["change", { type: "undoChange", change: "guest" }],
    ["proposal", { type: "answerProposal", proposal: "guest", approve: false }],
    ["lesson", { type: "forgetLesson", lesson: "guest" }],
  ])("takes a rule from a %s out the way it came in, and puts it back", async (source, action) => {
    await open([{ ...guest, source }, lint]);
    await choose(guest.name!, "Remove This Rule");
    expect(acted()).toEqual([action]);
    expect(screen.queryByRole("button", { name: guest.name! })).toBeNull();
    // The row beside it takes the focus.
    expect(button(lint.name!)).toHaveFocus();
    expect(said().title).toBe("Removed. It no longer applies to new tasks.");
    await undo();
    expect(acted().at(-1)).toEqual({ type: "putBack", rule: "guest" });
    expect(button(guest.name!)).toBeInTheDocument();
  });

  it("keeps the rule when the factory refuses", async () => {
    await open([guest]);
    client.act.mockRejectedValueOnce(new Error("This rule is not in effect any more"));
    await choose(guest.name!, "Remove This Rule");
    expect(button(guest.name!)).toBeInTheDocument();
    expect(notify.mock.calls.map(([n]) => (n as { title: string }).title)).not.toContain(
      "Removed. It no longer applies to new tasks.",
    );
  });
});
