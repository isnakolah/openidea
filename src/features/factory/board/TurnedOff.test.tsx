import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import { coinRun } from "../sample/table";
import { useFactory } from "../store";
import { BoardEditor } from "./Board";
import { keepKept } from "./kept";

const off = coinRun();
let stop = () => {};
beforeEach(async () => {
  setScene({ factory: null, off });
  useFactory.setState({ factory: null });
  stop = keepKept();
  render(<BoardEditor />);
  await screen.findByText("This project's factory is turned off. Its record is kept.");
});
afterEach(() => {
  cleanup();
  stop();
  setScene(null);
  vi.restoreAllMocks();
});

it("goes on with the kept record", async () => {
  fireEvent.click(screen.getByRole("button", { name: "Turn On" }));
  await waitFor(() => expect(useFactory.getState().factory?.projectId).toBe(off.projectId));
});

it("takes the keyboard to Turn On when the tab gets it", () => {
  cleanup();
  const { container } = render(
    <div data-editor-focus="" tabIndex={-1}>
      <BoardEditor />
    </div>,
  );
  (container.firstElementChild as HTMLElement).focus();
  expect(screen.getByRole("button", { name: "Turn On" })).toHaveFocus();
});

it("starts over only after it was confirmed", async () => {
  const turnOn = vi.spyOn(sampleClient, "turnOn");
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  fireEvent.click(screen.getByRole("button", { name: "Start Over…" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(turnOn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Start Over…" }));
  fireEvent.click(screen.getByRole("button", { name: "Start Over" }));
  await waitFor(() => expect(run).toHaveBeenCalledWith("factory.setup.enable"));
  expect(turnOn).toHaveBeenCalledWith(true);
});

it("says why it could not be turned on", async () => {
  vi.spyOn(sampleClient, "turnOn").mockRejectedValue(new Error("The record is in use."));
  fireEvent.click(screen.getByRole("button", { name: "Turn On" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The record is in use.");
});
