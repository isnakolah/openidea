import { act as reactAct, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { at } from "../sample/people";
import { leadChange, tableForTwo } from "../sample/table";
import { detailOf } from "../sample/task-parts";
import { useFactory } from "../store";
import { TeamEditor } from "./Team";
import { useTeamView } from "./teamView";

afterEach(() => {
  cleanup();
  setScene(null);
  useTeamView.setState({ member: null });
  useFactory.setState({ factory: undefined, details: new Map() });
  vi.restoreAllMocks();
});

it("says why the work of a member can't be read by the key of its ticket", async () => {
  const base = tableForTwo();
  const member = base.members.find((m) => m.task !== null)!;
  const task = member.task!;
  const cards = base.cards.map((c) => (c.id === task ? { ...c, ticket: "CRT-733" } : c));
  const factory = { ...base, cards };
  setScene({ factory });
  useFactory.setState({ factory, details: new Map() });
  vi.spyOn(sampleClient, "task").mockRejectedValue(new Error(`Nobody works on #${task} now.`));
  useTeamView.setState({ member: member.name });
  render(<TeamEditor />);
  expect(await screen.findByText("Nobody works on CRT-733 now.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "What happened on CRT-733" })).toBeTruthy();
});

it("shows who the Lead brought in as one quiet line with an Undo icon", async () => {
  const base = tableForTwo();
  const [first, ...rest] = base.members;
  const added = { ...first!, addedByLead: true, state: "idle" as const };
  const why = "The payment screens need somebody who knows the provider's rules.";
  const change = leadChange("c1", at("09:20"), `Added ${added.label} to the team`, why);
  const factory = { ...base, members: [added, ...rest], plan: { ...base.plan, changes: [change] } };
  setScene({ factory });
  useFactory.setState({ factory, details: new Map() });
  render(<TeamEditor />);
  const line = document.querySelector<HTMLElement>("[data-decided]")!;
  expect(line).toHaveTextContent(`Added ${added.label} to the team`);
  expect(line).not.toHaveTextContent(why);
  expect(within(line).getByRole("button", { name: "Why" })).toHaveAttribute("data-tooltip", why);
  expect(within(line).getByRole("button", { name: /^Undo: / })).toHaveAttribute("data-tooltip", "Undo");
  expect(screen.queryByText(/Say so here/)).toBeNull();
});

it("keeps a decision that is taken back in its place, struck, until the page is opened again", async () => {
  const base = tableForTwo();
  const [first, ...rest] = base.members;
  const added = { ...first!, addedByLead: true, state: "idle" as const };
  const change = leadChange("c1", at("09:20"), `Added ${added.label} to the team`, "Somebody has to.");
  const old = { ...leadChange("c0", at("09:00"), `Added ${added.label} first`, ""), undone: true };
  const factory = { ...base, members: [added, ...rest], plan: { ...base.plan, changes: [old, change] } };
  setScene({ factory });
  useFactory.setState({ factory, details: new Map() });
  render(<TeamEditor />);
  const lines = () => [...document.querySelectorAll<HTMLElement>("[data-decided]")];
  expect(lines()).toHaveLength(1);
  // The host takes the change back and sends the member away.
  vi.spyOn(sampleClient, "act").mockImplementation(async () => {
    const undone = {
      ...factory,
      members: rest,
      plan: { ...factory.plan, changes: [old, { ...change, undone: true }] },
    };
    setScene({ factory: undone });
    return { revision: 2, task: null, message: null, made: null, next: null, repeated: false };
  });
  const undo = within(lines()[0]!).getByRole("button", { name: /^Undo: / });
  undo.focus();
  await reactAct(async () => void fireEvent.click(undo));
  await waitFor(() => expect(lines()[0]).toHaveTextContent("Undone"));
  expect(lines()).toHaveLength(1);
  expect(lines()[0]!.contains(document.activeElement)).toBe(true);
  cleanup();
  render(<TeamEditor />);
  expect(lines()).toHaveLength(0);
});

it("keeps the last decision on a member's page when it is taken back", async () => {
  const base = tableForTwo();
  const member = base.members.find((m) => m.task !== null)!;
  const task = member.task!;
  const detail = (undone: boolean) =>
    detailOf(
      base.cards.find((c) => c.id === task)!,
      {
        changes: [
          leadChange("c1", at("09:00"), "Moved it up", "", { task }),
          { ...leadChange("c2", at("09:20"), "Opened one more file", "", { task }), undone },
        ],
      },
    );
  setScene({ factory: base, tasks: { [task]: detail(false) } });
  useFactory.setState({ factory: base, details: new Map([[task, detail(false)]]) });
  useTeamView.setState({ member: member.name });
  await reactAct(async () => void render(<TeamEditor />));
  const line = () => document.querySelector<HTMLElement>("[data-decided]")!;
  expect(line()).toHaveTextContent("Opened one more file");
  reactAct(() => useFactory.setState({ details: new Map([[task, detail(true)]]) }));
  expect(line()).toHaveTextContent("Opened one more file");
  expect(line()).toHaveTextContent("Undone");
});
