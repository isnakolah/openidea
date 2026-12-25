import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, FactorySnapshot, Health, Message, RuleProposal, TalkAbout } from "@/platform/ipc";
import { orders } from "../../sample/board";
import { message } from "../../sample/table";
import { delivery } from "../../sample/task-parts";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { AGENTS_WINDOW, provideTalk, registerAgentSource, registerToolWindow } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { aboutOf, useBox } from "../../place/context";
import { LEAD_ROW } from "../../place/leadRow";
import { askAbout } from "./ask";
import { HEALTH_BOX, useHealthPage } from "./state";
import { TalkBox } from "./TalkBox";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), health: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => client }));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify: vi.fn() }),
}));
const openBox = vi.hoisted(() => vi.fn());
vi.mock("../../place/context", async (original) => ({
  ...(await original<typeof import("../../place/context")>()),
  openBox,
}));

const NOW = new Date(2026, 11, 23, 15, 12).getTime();
const NOTHING = { hits: 0, of: 0, ms: null };
const FREE = "Tell the Lead a rule, or ask why something keeps happening";
const ABOUT = "What should change, or what do you want to know?";
const HELD = "Not delivered yet. It is sent when the Lead answers again";

const GUEST = { id: "guest", name: "Start with what the guest notices" };
const GUEST_WORDS = "Start every finished task with what changes for the guest or the kitchen.";
const proposal: RuleProposal = {
  id: "said-1",
  kind: "newRule",
  rule: null,
  name: "Times as the shop shows them",
  group: "report",
  text: "Write times as 22:00, in the time zone of the shop.",
  before: null,
  message: "asked",
  said: "write times like the shop does",
  atMs: NOW,
};
const health = {
  suggestions: [
    {
      id: "edge",
      about: { type: "sentBack", skill: null, passed: 0 },
      fix: "check",
      times: 4,
      sinceMs: NOW,
      averageMs: null,
      tasks: [],
      evidence: [],
      counted: NOTHING,
      told: null,
      putOffMs: null,
    },
  ],
  putOff: [],
  repairs: [],
  rules: [
    {
      ...GUEST,
      source: "proposal",
      about: null,
      title: "",
      by: "You",
      atMs: NOW,
      tasks: [],
      before: NOTHING,
      since: NOTHING,
      group: "report",
      text: GUEST_WORDS,
    },
  ],
  proposals: [proposal],
} as unknown as Health;

const place = (over: Partial<TalkAbout> = {}): TalkAbout => ({
  label: "Health",
  task: null,
  ticket: null,
  file: null,
  quote: null,
  place: "health",
  of: null,
  ...over,
});
const asked = (over: Partial<Message> = {}) =>
  message("asked", "You", NOW, "Too long, keep it short.", { about: place(), ...over });
const answer = (over: Partial<Message> = {}) =>
  message("answer", "Lead", NOW, "Two sentences now, skipped checks first.", { replyTo: "asked", ...over });
const away = () => factory.members.map((m) => (m.role === "lead" ? { ...m, state: "notAnswering" as const } : m));

let project = 0;
let factory: FactorySnapshot;
async function open(over: Partial<FactorySnapshot> = {}) {
  factory = { ...factory, ...over };
  useFactory.setState({ factory, details: new Map() });
  await reactAct(async () => void render(<TalkBox />));
}
const sent = () => client.act.mock.calls.map(([a]) => a as Extract<FactoryAction, { type: "askLead" }>);
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message the Lead about Health" });
const write = (value: string) => fireEvent.change(field(), { target: { value } });
const key = (init: { key: string; shiftKey?: boolean }) => reactAct(async () => void fireEvent.keyDown(field(), init));
const quote = () => screen.queryByRole("group", { name: "You ask about this" });

beforeEach(() => {
  setNow(NOW);
  for (const f of [...Object.values(client), openBox]) f.mockReset();
  factory = { ...orders(), projectId: `talk-${++project}`, leadTalk: [] };
  client.snapshot.mockImplementation(async () => factory);
  client.health.mockResolvedValue(health);
  client.act.mockResolvedValue({
    revision: 1,
    task: null,
    message: "asked",
    made: null,
    next: null,
    repeated: false,
  });
  useHealthPage.setState({ open: null, about: null, draft: "" });
});

describe("what it is about", () => {
  it("stands in the box until Backspace in an empty box drops it", async () => {
    useHealthPage.setState({ about: GUEST });
    await open();
    expect(within(quote()!).getByText(GUEST.name)).toBeInTheDocument();
    expect(field()).toHaveAttribute("placeholder", ABOUT);
    expect(field().id).toBe(HEALTH_BOX);
    write("Too long");
    await key({ key: "Backspace" });
    expect(quote()).not.toBeNull();
    write("");
    await key({ key: "Backspace" });
    expect(quote()).toBeNull();
    expect(field()).toHaveAttribute("placeholder", FREE);
    expect(field()).toHaveFocus();
  });

  it("is dropped with Escape and with its button, and what was written stays", async () => {
    useHealthPage.setState({ about: GUEST, draft: "Too long" });
    await open();
    await key({ key: "Escape" });
    expect(quote()).toBeNull();
    expect(field()).toHaveValue("Too long");
    await reactAct(async () => useHealthPage.setState({ about: GUEST }));
    await reactAct(async () => fireEvent.click(within(quote()!).getByRole("button", { name: "Remove" })));
    expect(quote()).toBeNull();
    expect(field()).toHaveFocus();
  });
});

describe("sending", () => {
  it("says that it is from Health, and empties the box", async () => {
    await open();
    await key({ key: "Enter" });
    write("  \n ");
    await key({ key: "Enter" });
    expect(sent()).toEqual([]);
    write(" Write times as the shop shows them. ");
    await key({ key: "Enter", shiftKey: true });
    expect(sent()).toEqual([]);
    await key({ key: "Enter" });
    const text = "Write times as the shop shows them.";
    expect(sent()).toEqual([{ type: "askLead", text, about: place(), proof: [] }]);
    expect(field()).toHaveValue("");
  });

  // The Lead's window names it by the label and leads back to it by the id.
  it("names a rule by its name and its id, and quotes its words", async () => {
    useHealthPage.setState({ about: GUEST });
    await open();
    write("Too long, keep it short.");
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Send" })));
    expect(sent()[0]!.about).toEqual(
      place({ quote: { label: GUEST.name, text: GUEST_WORDS, task: null }, of: "guest" }),
    );
    expect(quote()).toBeNull();
  });

  it("names a suggestion and a proposal the same way", async () => {
    const EDGE = { id: "edge", name: "Sent back for the same reason" };
    useHealthPage.setState({ about: EDGE, draft: "Why does this happen?" });
    await open();
    await key({ key: "Enter" });
    expect(sent()[0]!.about).toMatchObject({ place: "health", of: "edge", quote: { label: EDGE.name, task: null } });
    await reactAct(async () =>
      useHealthPage.setState({ about: { id: proposal.id, name: proposal.name }, draft: "With dates too" }),
    );
    await key({ key: "Enter" });
    expect(sent()[1]!.about).toEqual(
      place({ quote: { label: proposal.name, text: proposal.text, task: null }, of: proposal.id }),
    );
  });

  it("keeps everything when it fails", async () => {
    useHealthPage.setState({ about: GUEST, draft: "Too long" });
    client.act.mockRejectedValueOnce(new Error("The factory is busy"));
    await open();
    await key({ key: "Enter" });
    expect(field()).toHaveValue("Too long");
    expect(quote()).not.toBeNull();
  });
});

describe("the last exchange", () => {
  it("is not there before anything was written from here", async () => {
    await open({ leadTalk: [message("other", "You", NOW, "How is #52 going?")] });
    expect(screen.queryByText(/^You: /)).toBeNull();
    expect(screen.queryByRole("button", { name: "Open the Conversation" })).toBeNull();
  });

  it("waits while the Lead reads it", async () => {
    await open({ leadTalk: [asked({ deliveries: [delivery("Lead", "Lead", "pickedUp", "15:12", { atMs: NOW })] })] });
    expect(screen.getByText("You: Too long, keep it short.")).toBeInTheDocument();
    expect(screen.getByText("The Lead is reading…")).toBeInTheDocument();
    expect(screen.queryByText(HELD)).toBeNull();
  });

  it("shows the answer and leads to the whole conversation", async () => {
    await open({
      leadTalk: [
        asked({ deliveries: [delivery("Lead", "Lead", "answered", "15:12", { answer: "answer" })] }),
        answer(),
      ],
    });
    expect(screen.getByText("Two sentences now, skipped checks first.")).toBeInTheDocument();
    expect(screen.queryByText("The Lead is reading…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open the Conversation" }));
    expect(openBox).toHaveBeenCalledOnce();
  });

  it("says when it failed, and asks again", async () => {
    const reason = "The usage limit of Claude is reached";
    await open({ leadTalk: [asked({ deliveries: [delivery("Lead", "Lead", "notDelivered", "15:12", { reason })] })] });
    expect(screen.getByText("Not answered")).toBeInTheDocument();
    expect(screen.getByText("The usage limit is reached")).toBeInTheDocument();
    expect(screen.queryByText("The Lead is reading…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(client.act).toHaveBeenCalledWith({ type: "askAgain", message: "asked" });
  });

  it("has the mark of a pause at its box", async () => {
    await open({ paused: true });
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resume the Factory" })).toBeInTheDocument();
  });

  it("is held while the Lead does not answer", async () => {
    await open({
      members: away(),
      leadTalk: [asked({ deliveries: [delivery("Lead", null, "queued", "15:12")] })],
    });
    expect(screen.getByText(HELD)).toBeInTheDocument();
  });
});

describe("where nobody can be reached", () => {
  it("keeps the words while the computer of the factory is away", async () => {
    await open({ host: { ...factory.host, connected: false } });
    write("Too long");
    await key({ key: "Enter" });
    expect(sent()).toEqual([]);
    expect(field()).toHaveValue("Too long");
    expect(screen.getByText("The factory can't be reached. Your words stay here")).toBeInTheDocument();
  });

  it("is not there when another tool runs the factory", async () => {
    await open({ external: "inspect" });
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("beside the Lead's window", () => {
  const write = vi.fn();
  let off: () => void;
  const leadWindow = (shown: boolean) =>
    reactAct(() =>
      useToolWindowLayout.setState((s) => ({ visible: { ...s.visible, right: shown ? AGENTS_WINDOW : null } })),
    );
  beforeEach(() => {
    write.mockReset();
    useBox.setState(useBox.getInitialState(), true);
    const views = [
      registerToolWindow({
        id: AGENTS_WINDOW,
        title: "Agents",
        icon: "folder",
        anchor: "right",
        component: () => null,
      }),
      provideTalk({ Talk: () => null, write }),
      registerAgentSource({ id: "t", owns: (key: string) => key === LEAD_ROW, home: () => LEAD_ROW } as never),
    ];
    off = () => views.forEach((dispose) => dispose());
  });
  afterEach(() => {
    leadWindow(false);
    off();
  });

  it("there is one box: what was begun here goes on in the Lead's", async () => {
    await open();
    write.mockReset();
    reactAct(() => useHealthPage.setState({ about: GUEST, draft: "Too long." }));
    expect(field()).toHaveValue("Too long.");
    leadWindow(true);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(write).toHaveBeenCalledWith(`factory:${factory.projectId}:lead`, "Too long.");
    expect(useBox.getState()).toMatchObject({ of: "guest", quote: { label: GUEST.name, text: GUEST_WORDS } });
    expect(useHealthPage.getState()).toMatchObject({ about: null, draft: "" });
    leadWindow(false);
    expect(field()).toHaveValue("");
  });

  it("asking about a row goes to the Lead's box", async () => {
    await open();
    leadWindow(true);
    askAbout(GUEST.id, GUEST.name);
    await waitFor(() => expect(write).toHaveBeenCalled());
    expect(useBox.getState()).toMatchObject({ of: "guest", quote: { label: GUEST.name } });
  });

  it("the Lead is told which one it is", () => {
    const page = { place: "work:health:health", label: "Health", task: null, ticket: null, file: null };
    const quote = { label: GUEST.name, text: GUEST_WORDS, task: null };
    expect(aboutOf({ ...page, part: "health" }, quote, "guest")).toEqual(place({ quote, of: "guest" }));
    expect(aboutOf({ ...page, part: "health" }, null)).not.toHaveProperty("of");
  });
});
