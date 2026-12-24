import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/current";
import { at } from "../sample/people";
import { leadChange, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { DelegationView } from "./Delegation";
import { useManage } from "./state";

const fresh = useManage.getInitialState();
afterEach(() => {
  setScene(null);
  useManage.setState(fresh, true);
  useFactory.setState({ factory: undefined });
  vi.restoreAllMocks();
});

const base = tableForTwo();
const changes = Array.from({ length: 6 }, (_, i) =>
  leadChange(`c${i}`, at(`09:0${i}`), `Raised limit ${i}`, "More room."),
);
const factory = { ...base, plan: { ...base.plan, changes } };

/** `overlays`: the main window, which has the Lead beside it. */
function show(overlays: boolean, shown = factory) {
  useManage.setState({ overlays });
  setScene({ factory: shown });
  useFactory.setState({ factory: shown });
  render(<DelegationView factory={shown} />);
  return within(screen.getByRole("list", { name: "Recent uses" })).getAllByRole("listitem");
}

it("has the last five uses, newest first, each taken back with an icon", async () => {
  const send = vi.spyOn(sampleClient, "act");
  const uses = show(false);
  expect(uses.map((li) => /Raised limit \d/.exec(li.textContent!)![0])).toEqual(
    [5, 4, 3, 2, 1].map((n) => `Raised limit ${n}`),
  );
  const undo = within(uses[0]!).getByRole("button", { name: "Undo: Raised limit 5" });
  expect(undo).toHaveAttribute("data-tooltip", "Undo");
  expect(undo).toHaveTextContent("");
  await act(async () => void fireEvent.click(undo));
  await waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: "undoChange", change: "c5" }));
});

it("offers to write to the Lead only where the Lead is", () => {
  expect(within(show(false)[0]!).queryByRole("button", { name: /^Reply/ })).toBeNull();
});

it("offers it in the main window", () => {
  expect(within(show(true)[0]!).getByRole("button", { name: /^Reply/ })).toBeInTheDocument();
});

it("has nothing to press while the factory is only read", () => {
  const uses = show(true, { ...factory, host: { ...factory.host, connected: false } });
  expect(within(uses[0]!).queryByRole("button", { name: /^(?:Undo|Reply)/ })).toBeNull();
});
