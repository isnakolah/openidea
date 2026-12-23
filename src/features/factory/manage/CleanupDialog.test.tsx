import { act as reactAct, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CleanupReceipt } from "@/platform/ipc";
import { orders } from "../sample/board";
import { ordersCleanup } from "../sample/limits";
import { useFactory } from "../store";
import { splitPath } from "./PathText";
import { CleanupDialog, Receipt } from "./Usage";

const client = vi.hoisted(() => ({ snapshot: vi.fn(), act: vi.fn(), cleanupPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const FOLDER = "/data/openidea/projects/orders-with-a-long-name/factory/recovered";
const saved = {
  what: "Saved uncommitted files",
  why: `They may be your work, so only you remove them: ${FOLDER}`,
  bytes: 0.7e9,
};
const looked = (over: Partial<CleanupReceipt> = {}): CleanupReceipt => ({
  ...ordersCleanup(),
  leftAlone: [saved],
  oldSavedBytes: 0.5e9,
  ...over,
});
const close = vi.fn();

beforeEach(() => {
  close.mockReset();
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue({ revision: 1, task: null, message: null, made: null, next: null, repeated: false });
  client.snapshot.mockResolvedValue(orders());
});

async function start(preview: CleanupReceipt) {
  const factory = orders();
  useFactory.setState({ factory });
  client.cleanupPreview.mockResolvedValue(preview);
  await reactAct(async () => void render(<CleanupDialog factory={factory} onClose={close} />));
}
const choice = () => screen.queryByRole("checkbox", { name: /^Also remove saved uncommitted files/ });
const cleanUp = () => screen.getByRole("button", { name: /^Clean Up .*Now$/ });
const click = (el: HTMLElement) => reactAct(async () => void fireEvent.click(el));

describe("saved uncommitted files in a cleanup", () => {
  it("are left alone unless the person chooses", async () => {
    await start(looked());
    expect(choice()).not.toBeChecked();
    expect(screen.getByText(/older than 30 days \(500 MB\)$/)).toBeTruthy();
    expect(cleanUp()).toHaveAccessibleName("Clean Up 2.3 GB Now");
    await click(cleanUp());
    expect(client.act.mock.calls.map(([a]) => a)).toEqual([{ type: "cleanUp" }]);
    expect(close).toHaveBeenCalledOnce();
  });

  it("count in the button and go with the action once they are chosen", async () => {
    await start(looked());
    await click(choice()!);
    expect(cleanUp()).toHaveAccessibleName("Clean Up 2.8 GB Now");
    await click(cleanUp());
    expect(client.act.mock.calls.map(([a]) => a)).toEqual([{ type: "cleanUp", oldSaved: true }]);
  });

  it("go only after a deliberate step: the focus starts on Cancel", async () => {
    await start(looked());
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("offer no choice when none is old", async () => {
    await start(looked({ oldSavedBytes: null }));
    expect(choice()).toBeNull();
    expect(screen.getByText("Saved uncommitted files")).toBeTruthy();
  });

  it("can be all there is to remove", async () => {
    await start(looked({ reclaimed: [], freedBytes: 0 }));
    expect(screen.getByText("Nothing can go now.")).toBeTruthy();
    expect(cleanUp()).toBeDisabled();
    await click(choice()!);
    expect(cleanUp()).toBeEnabled();
    expect(cleanUp()).toHaveAccessibleName("Clean Up 500 MB Now");
  });

  it("name their folder whole, for the keyboard too, in the receipt as in the preview", () => {
    render(<Receipt receipt={looked()} />);
    const row = screen.getByText("Saved uncommitted files").closest("li")!;
    expect(row.textContent).toContain(saved.why);
    expect(row.textContent).toContain("700 MB");
    const path = within(row).getByText((_, el) => el?.tagName === "CODE");
    expect(path.textContent).toBe(FOLDER);
    expect(path.lastElementChild!.textContent).toBe("/factory/recovered");
    expect(path.tabIndex).toBe(0);
    expect(path.dataset.tooltip).toBe(FOLDER);
    expect(path.dataset.tooltipFocus).toBe("");
  });
});

describe("splitPath", () => {
  it("finds the path at the end of a reason, also with spaces and on Windows", () => {
    expect(splitPath("Yours: /data/My Files/recovered")).toEqual({ words: "Yours:", path: "/data/My Files/recovered" });
    expect(splitPath("Yours: D:\\data\\recovered")).toEqual({ words: "Yours:", path: "D:\\data\\recovered" });
    expect(splitPath("由你移除：/data/recovered")).toEqual({ words: "由你移除：", path: "/data/recovered" });
    expect(splitPath("Builder 1 is at work in it")).toBeNull();
  });
});
