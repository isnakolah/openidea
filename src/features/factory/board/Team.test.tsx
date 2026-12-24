import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { at } from "../sample/people";
import { leadChange, tableForTwo } from "../sample/table";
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
