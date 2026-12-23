import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { FactoryHost } from "@/platform/ipc";
import { atlas, fromIdea, thisMac } from "../sample/setup";
import { HostChoiceOverlay, useHostChoice } from "./HostChoice";
import { MissingRunner } from "./MissingRunner";
import { UndoStart } from "./page/UndoStart";
import { useSetup } from "./store";

const client = vi.hoisted(() => ({ hosts: vi.fn(), task: vi.fn(), undoStartPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const CLOSING = "工厂正在关闭";
const refuse = async () => {
  throw new Error("The factory is closing");
};

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  cleanup();
  useHostChoice.setState({ open: false });
  useSetup.setState(useSetup.getInitialState(), true);
  await setLocale("en");
});

const chooseHost = async (current: FactoryHost) => {
  useSetup.setState({ setup: { ...fromIdea(), host: current } });
  useHostChoice.setState({ open: true });
  render(<HostChoiceOverlay />);
  await act(async () => {});
};

it("says why the places for a factory, its checks and the way back could not be read", async () => {
  client.hosts.mockImplementation(refuse);
  await chooseHost(thisMac);
  expect(screen.getByRole("alert")).toHaveTextContent(CLOSING);
  cleanup();

  client.task.mockImplementation(refuse);
  render(<MissingRunner input={{ kind: "factory.runner", key: "factory.runner:42", data: { task: 42 } }} />);
  expect(await screen.findByText(CLOSING)).toBeVisible();
  cleanup();

  client.undoStartPreview.mockImplementation(refuse);
  render(<UndoStart onClose={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(CLOSING);
});

it("says what the host notes about each place, and why its sandbox is off", async () => {
  const here: FactoryHost = {
    ...thisMac,
    note: "The server goes on when you disconnect.",
    uncontained: "Xcode and Swift builds use a sandbox of their own, so members work without one here.",
  };
  const server = { ...atlas, note: "Open the project on atlas to run its factory there" };
  client.hosts.mockResolvedValue([here, server]);
  await chooseHost(here);
  expect(screen.getByText("断开连接后服务器会继续运行。")).toBeVisible();
  expect(screen.getByText("Xcode 和 Swift 构建使用自己的沙盒，因此成员在这里工作时没有沙盒。")).toBeVisible();
  expect(screen.getByText(/在 atlas 上打开项目，以便在那里运行工厂/)).toBeVisible();
});
