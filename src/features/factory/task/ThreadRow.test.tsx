import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { commands, type AdoThread } from "@/platform/ipc";
import { useFactory } from "../store";
import { answerThread, ThreadRow } from "./ThreadRow";
import { threadCard } from "./ticketModel";

const ok = { status: "ok", data: "{}" } as never;
const thread = (webUrl: string, over: Partial<AdoThread> = {}) =>
  ({ id: 7, status: "active", anchor: null, comments: [], system: false, webUrl, ...over }) as unknown as AdoThread;

afterEach(() => vi.restoreAllMocks());

const asked = async (url: string) => {
  const api = vi.spyOn(commands, "ghApi").mockResolvedValue(ok);
  await answerThread("gitHub", 36, thread(url), "Done.");
  return api.mock.calls[0]![1];
};

it("answers a thread of GitHub in the thread, and other comments below them", async () => {
  expect(await asked("https://github.com/example/orders/pull/36#discussion_r501")).toEqual({
    method: "POST",
    endpoint: "repos/example/orders/pulls/36/comments/501/replies",
    body: '{"body":"Done."}',
    paginate: false,
    host: null,
  });
  vi.restoreAllMocks();
  expect(await asked("https://git.example.test/example/orders/pull/36#issuecomment-401")).toMatchObject({
    endpoint: "repos/example/orders/issues/36/comments",
    host: "git.example.test",
  });
});

it("answers on Azure DevOps by the thread's number, and says when an address can't be read", async () => {
  const reply = vi.spyOn(commands, "adoThreadReply").mockResolvedValue(ok);
  await answerThread("azureDevOps", 8655, thread(""), "Done.");
  expect(reply).toHaveBeenCalledWith(null, 8655, 7, "Done.");
  await expect(answerThread("gitHub", 36, thread(""), "Done.")).rejects.toThrow("could not be read");
});

it("does not call a comment open that nobody can resolve", () => {
  const comments = [
    {
      id: 7,
      kind: "text",
      author: { displayName: "Ida Holm", uniqueName: "", id: "ida" },
      content: "Fine.",
      publishedAt: "2024-03-04T11:00:00Z",
    },
  ];
  const view = threadCard(thread("", { status: "unknown", comments } as never), 36, null, () => {});
  expect(view.thread).toBeNull();
  expect(view.state.label).toBe("");
});

it("keeps an answer that is not sent through Escape and Cancel, and gives the keyboard back", async () => {
  const comments = [
    {
      id: 7,
      kind: "text",
      author: { displayName: "Ida Holm", uniqueName: "", id: "ida" },
      content: "Can it be empty?",
      publishedAt: "2024-03-04T11:00:00Z",
    },
  ];
  const view = threadCard(thread("", { comments } as never), 8655, null, () => {});
  const answer = vi.fn(async () => {});
  render(<ThreadRow of={{ view, answer }} onPosted={() => {}} />);
  const reply = () => screen.getByRole("button", { name: "Reply on the Pull Request" });
  const field = () => screen.getByRole("textbox", { name: "Reply in the thread" });
  const opens = () => {
    fireEvent.click(reply());
    expect(field()).toHaveFocus();
  };
  opens();
  fireEvent.change(field(), { target: { value: "Yes, for the old" } });
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(reply()).toHaveFocus();
  opens();
  expect(field()).toHaveValue("Yes, for the old");
  act(() => screen.getByRole("button", { name: "Cancel" }).focus());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(reply()).toHaveFocus();
  opens();
  expect(field()).toHaveValue("Yes, for the old");
  fireEvent.submit(field().closest("form")!);
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(answer).toHaveBeenCalledWith("Yes, for the old");
  expect(reply()).toHaveFocus();
  // Once it is sent the next one begins empty.
  opens();
  expect(field()).toHaveValue("");
  useFactory.setState(useFactory.getInitialState(), true);
});
