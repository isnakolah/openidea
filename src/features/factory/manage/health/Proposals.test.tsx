import { act as reactAct, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FactoryAction, HealthRule, RuleProposal } from "@/platform/ipc";
import { orders } from "../../sample/board";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { Proposals } from "./Proposals";
import { HEALTH_BOX, useHealthPage } from "./state";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => client }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  notifications: () => ({ notify }),
}));

const at = (hour: number, minute = 0) => new Date(2026, 11, 23, hour, minute).getTime();
const shorter: RuleProposal = {
  id: "said-1",
  kind: "newWording",
  rule: "guest",
  name: "Start with what the guest notices",
  group: "report",
  text: "Start every finished task with what changes for the guest, in one sentence.",
  before: "Start every finished task with what changes for the guest, then say what you tested.",
  message: "asked",
  said: "Too long, I only read the first two lines.",
  atMs: at(15, 12),
};
const times: RuleProposal = {
  ...shorter,
  id: "said-2",
  kind: "newRule",
  rule: null,
  name: "Times as the shop shows them",
  text: "Write times as 22:00, in the time zone of the shop.",
  before: null,
  said: "write times like the shop does",
};
const NO_RULES: readonly HealthRule[] = [];

let show: (proposals: readonly RuleProposal[]) => void;
function Page({ first }: { first: readonly RuleProposal[] }) {
  const [proposals, set] = useState(first);
  // oxlint-disable-next-line react/globals -- the test hands the page new proposals from outside
  show = set;
  return (
    <>
      <ul>
        <Proposals proposals={proposals} rules={NO_RULES} />
      </ul>
      <textarea id={HEALTH_BOX} aria-label="Box" />
    </>
  );
}
const open = (...first: RuleProposal[]) => reactAct(async () => void render(<Page first={first} />));
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);
const row = (p: RuleProposal) => screen.getAllByRole("listitem").find((li) => li.getAttribute("data-row") === p.id)!;
const said = () => notify.mock.calls.at(-1)![0] as { title: string; actions?: { label: string; run: () => void }[] };

beforeEach(() => {
  setNow(at(15, 14));
  for (const f of [...Object.values(client), notify]) f.mockReset();
  const factory = orders();
  useFactory.setState({ factory, details: new Map() });
  client.snapshot.mockImplementation(async () => factory);
  client.act.mockResolvedValue({ revision: 1, task: null, message: null, made: null, next: null, repeated: false });
  useHealthPage.setState({ open: null, about: null, draft: "" });
});

describe("a proposal", () => {
  it("shows the words side by side, and marks what differs by more than a colour", async () => {
    useHealthPage.setState({ open: shorter.id });
    await open(shorter);
    expect(row(shorter)).toHaveTextContent("New wording: Start with what the guest notices");
    expect(row(shorter)).toHaveTextContent("From your message, 15:12");
    expect(row(shorter)).toHaveTextContent("You wrote: “Too long, I only read the first two lines.”");
    expect(row(shorter).querySelector("del")).toHaveTextContent("then say what you tested.");
    expect(row(shorter).querySelector("ins")).toHaveTextContent("in one sentence.");
  });

  it.each([
    [shorter, "Use the New Wording", true, "The new wording applies from the next task."],
    [shorter, "Keep the Old", false, "The old wording stays. The Lead is told."],
    [times, "Add the Rule", true, "Added. It applies from the next task."],
    [times, "Not Now", false, "Not added. The Lead is told."],
  ] as const)("is answered: %#", async (proposal, button, accept, notice) => {
    useHealthPage.setState({ open: proposal.id });
    await open(proposal);
    await reactAct(async () => fireEvent.click(screen.getAllByRole("button", { name: button }).at(-1)!));
    expect(acted()).toEqual([{ type: "answerRule", proposal: proposal.id, accept }]);
    expect(said().title).toBe(notice);
    await reactAct(async () => said().actions![0]!.run());
    expect(acted().at(-1)).toEqual({ type: "reopenRule", proposal: proposal.id });
  });
});

describe("one that arrives", () => {
  it("opens for whoever is at the box", async () => {
    await open(shorter);
    screen.getByRole("textbox", { name: "Box" }).focus();
    await reactAct(async () => show([times, shorter]));
    expect(useHealthPage.getState().open).toBe(times.id);
  });

  it("leaves the page alone for everybody else", async () => {
    await open(shorter);
    await reactAct(async () => show([times, shorter]));
    expect(useHealthPage.getState().open).toBeNull();
  });
});
