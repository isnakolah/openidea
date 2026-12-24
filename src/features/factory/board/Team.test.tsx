import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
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
