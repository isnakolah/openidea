import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { refreshFactory, useFactory } from "../store";
import { Unread } from "./Unread";

const client = vi.hoisted(() => ({ snapshot: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

afterEach(async () => {
  cleanup();
  client.snapshot.mockReset();
  useFactory.setState({ factory: undefined, unread: null });
  await setLocale("en");
});

it("says why in the person's language", async () => {
  await setLocale("zh");
  useFactory.setState({ unread: "The agent could not answer" });
  render(<Unread />);
  expect(screen.getByRole("alert")).toHaveTextContent("智能体无法回答");
});

const NO_ROOM =
  "The factory can't go on, because a copy of its record has to be kept first and can't be written in " +
  "/data/factory/orders (No space left on device (os error 28)). Nothing was changed, and the project's files open as usual.";

it("names the folder and what the system said when no copy could be kept, and reads again when asked", async () => {
  client.snapshot.mockRejectedValue(new Error(NO_ROOM));
  await refreshFactory();
  render(<Unread />);
  expect(screen.getByRole("alert")).toHaveTextContent(NO_ROOM);
  const again = screen.getByRole("button", { name: "Try Again" });
  await act(async () => void fireEvent.click(again));
  expect(client.snapshot).toHaveBeenCalledTimes(2);
  expect(again).toBeEnabled();
  expect(screen.getByRole("alert")).toHaveTextContent("/data/factory/orders");

  client.snapshot.mockResolvedValue(null);
  await act(async () => void fireEvent.click(again));
  expect(useFactory.getState().unread).toBeNull();
});

it("says that in Chinese too, with the folder and the system's words as they are", async () => {
  await setLocale("zh");
  useFactory.setState({ unread: NO_ROOM });
  render(<Unread />);
  const said = screen.getByRole("alert");
  expect(said).toHaveTextContent("/data/factory/orders");
  expect(said).toHaveTextContent("No space left on device (os error 28)");
  expect(said).toHaveTextContent("没有做任何更改，项目文件可以照常打开。");
});
