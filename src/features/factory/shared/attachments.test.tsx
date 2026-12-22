import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Proof } from "@/platform/ipc";
import { proof } from "../sample/task-parts";
import { useFactory } from "../store";
import { MOST_BYTES, useAdded } from "./attachments";
import { MessageBox, type MessageExtras } from "./Message";

const host = vi.hoisted(() => ({ attach: vi.fn(), read: vi.fn(), drop: null as null | ((p: string[]) => boolean) }));
vi.mock("@/platform/ipc", async (load) => ({
  ...(await load<object>()),
  isTauri: () => true,
  commands: { factoryAttach: host.attach },
}));
vi.mock("@/platform/tauriCore", async (load) => ({ ...(await load<object>()), invokeLocal: host.read }));
vi.mock("@/workbench/fileDrop", () => ({
  registerFileDropHandler: (handler: (p: string[], x: number, y: number) => boolean) => {
    host.drop = (paths) => handler(paths, 5, 5);
    return () => void (host.drop = null);
  },
}));

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const picture = (name = "footer.png") => new File(["png"], name, { type: "image/png" });
const paste = (files: File[], text = "") =>
  act(async () => void fireEvent.paste(box(), { clipboardData: { files, getData: () => text } }));
const show = (attaches = true) => {
  const onSend = vi.fn<(text: string, extras: MessageExtras) => unknown>(async () => ({}));
  render(<MessageBox place="task:42" to="Everyone" placeholder="Write" attaches={attaches} onSend={onSend} />);
  return onSend;
};

beforeEach(() => {
  vi.clearAllMocks();
  useFactory.setState(useFactory.getInitialState(), true);
  useAdded.setState({ by: {} });
  host.attach.mockImplementation(async (name: string) => ({
    status: "ok",
    data: { ...proof(`d-${name}`, "screenshot", name), bytes: 3 } satisfies Proof,
  }));
});

describe("files in a message", () => {
  it("goes with the message once the factory has it, without words too", async () => {
    const onSend = show();
    await paste([picture()]);
    expect(await screen.findByText("3 B")).toBeInTheDocument();
    expect(host.attach).toHaveBeenCalledWith("footer.png", btoa("png"));
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onSend).toHaveBeenCalledWith("", {
      replyTo: null,
      proof: [expect.objectContaining({ digest: "d-footer.png" })],
    });
    expect(screen.queryByText("footer.png")).toBeNull();
  });

  it("can be taken out before sending", async () => {
    const onSend = show();
    await paste([picture("a.png"), picture("b.png")]);
    await waitFor(() => expect(screen.getAllByText("3 B")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onSend.mock.calls[0]![1].proof.map((p) => p.title)).toEqual(["b.png"]);
  });

  it("says why a large file can't go, and asks the factory nothing", async () => {
    show();
    const large = picture("film.mov");
    Object.defineProperty(large, "size", { value: MOST_BYTES + 1 });
    await paste([large]);
    expect(await screen.findByRole("alert")).toHaveTextContent(/film\.mov.*A message takes files up to 25 MB/);
    expect(host.attach).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("shows the factory's own reason", async () => {
    host.attach.mockResolvedValue({ status: "error", error: { kind: "invalid", message: "The file is empty" } });
    show();
    await paste([picture()]);
    expect(await screen.findByRole("alert")).toHaveTextContent("The file is empty");
  });

  it("waits with sending until the file is there", async () => {
    let done: (v: unknown) => void = () => {};
    host.attach.mockReturnValue(new Promise((resolve) => (done = resolve)));
    const onSend = show();
    fireEvent.change(box(), { target: { value: "@Lead look" } });
    await paste([picture()]);
    await waitFor(() => expect(host.attach).toHaveBeenCalled());
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onSend).not.toHaveBeenCalled();
    await act(async () => done({ status: "ok", data: proof("d", "file", "footer.png") }));
    await act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("reads a file dropped from outside the window, in parts", async () => {
    host.read
      .mockResolvedValueOnce({ data: btoa("abcd"), total: 6 })
      .mockResolvedValueOnce({ data: btoa("ef"), total: 6 });
    show();
    document.elementFromPoint = () => box();
    await act(async () => void expect(host.drop!(["/Users/me/notes.txt"])).toBe(true));
    await waitFor(() => expect(host.attach).toHaveBeenCalledWith("notes.txt", btoa("abcdef")));
    expect(host.read.mock.calls.map((c) => c[1].offset)).toEqual([0, 4]);
  });

  it("leaves copied words with their picture to the text, and takes no files where none are sent", async () => {
    show(false);
    await paste([picture()]);
    expect(host.drop).toBeNull();
    expect(host.attach).not.toHaveBeenCalled();
  });

  it("pastes words as words", async () => {
    show();
    await paste([picture()], "Pay $20");
    expect(host.attach).not.toHaveBeenCalled();
  });
});
