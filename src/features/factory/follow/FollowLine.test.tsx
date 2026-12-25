import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { provideEditorService, type EditorService } from "@/workbench/contributions";
import { useProject } from "@/platform/project";
import type { ProjectInfo } from "@/platform/ipc";
import { setNow } from "../shared/format";
import { lead, member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { FollowLine } from "./FollowLine";
import { FollowPane, useFollowPane } from "./FollowPane";
import { followInput } from "./kind";
import { useFollow } from "./store";
import { body, running, step } from "./testing";

const client = vi.hoisted(() => ({
  follow: vi.fn(),
  cancel: vi.fn(),
  steps: vi.fn(),
  step: vi.fn(),
  picture: vi.fn(),
}));
vi.mock("./client", async (real) => ({ ...(await real<object>()), followClient: () => client }));
vi.mock("./Stage", () => ({
  Stage: ({ step: one, small }: { step: { id: number }; small?: boolean }) => (
    <p>{`step ${one.id}${small ? ", small" : ""}`}</p>
  ),
}));
vi.mock("./FollowTab", () => ({ FollowTab: () => <p>the tab</p> }));

const openInput = vi.fn(async () => {});
const target = { type: "task", task: 52 } as const;
const steps = (n: number) => Array.from({ length: n }, (_, i) => step(i + 1, i === n - 1 ? running : {}));
const builder = member("builder", 5, { state: "working", task: 52 });
const put = (over: Partial<ReturnType<typeof useFollow.getState>>) => act(() => useFollow.setState(over));

beforeEach(() => {
  vi.clearAllMocks();
  setNow(60_000);
  client.step.mockResolvedValue(body("output"));
  provideEditorService({
    openInput,
    activeInput: () => null,
    openPaths: () => ["/work/orders/src/OrderService.cs"],
  } as unknown as EditorService);
  useProject.setState({ project: { root: "/work/orders", name: "orders" } as ProjectInfo });
  const factory = tableForTwo({
    cards: [card(52, { ticket: "CRT-733", state: "building", people: ["Builder-5"] })],
    members: [lead, builder],
    decisions: [],
    modelTrouble: [],
  });
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
  useFollow.setState({ target, steps: steps(5), total: 5, at: 3, shown: 3, seen: 3 });
});
afterEach(() => {
  cleanup();
  setNow(null);
  useFollow.setState(useFollow.getInitialState(), true);
  useFollowPane.setState({ shown: 0 });
  useFactory.setState(useFactory.getInitialState(), true);
  useProject.setState({ project: null });
  provideEditorService(undefined);
});

it("says who does what now, and counts what was not seen", () => {
  render(<FollowLine />);
  const line = screen.getByRole("region", { name: "What you follow" });
  expect(line).toHaveTextContent("CRT-733");
  expect(line).toHaveTextContent("Edits OrderService.cs");
  fireEvent.click(screen.getByRole("button", { name: "2 new" }));
  expect(openInput).toHaveBeenCalledWith(followInput(target), { focus: true, refreshData: true });
  expect(useFollow.getState().at).toBe(3);
});

it("counts nothing while the picture is Live", () => {
  put({ at: null, shown: 5, seen: 3 });
  render(<FollowLine />);
  expect(screen.queryByRole("button", { name: /new$/ })).toBeNull();
});

it("opens a look at the newest step without going there, and closes it", async () => {
  render(<FollowLine />);
  const button = screen.getByRole("button", { name: "Take a Look" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  button.focus();
  fireEvent.click(button);
  expect(await screen.findByText("step 5, small")).toBeInTheDocument();
  expect(button).toHaveFocus();
  expect(screen.getByRole("button", { name: "2 new" })).toBeInTheDocument();
  expect(openInput).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close the Look" }));
  expect(screen.queryByText("step 5, small")).toBeNull();
});

it("says when the member changes a file the person has open", () => {
  put({ steps: [...steps(4), step(5, { ...running, path: "src/OrderService.cs" })] });
  render(<FollowLine />);
  const open = screen.getByText("Edits OrderService.cs").closest("button")!;
  expect(open.dataset.tooltip).toBe(
    "Open Follow. It also changes OrderService.cs, which you have open. Your file stays as it is.",
  );
});

it("keeps the last step while the connection is lost", () => {
  put({ lost: "reconnecting" });
  render(<FollowLine />);
  expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
  expect(screen.getByText("Edits OrderService.cs")).toBeInTheDocument();
});

it("is not there while nothing is followed, nor beside the tab; leaving the tab holds the picture", async () => {
  put({ at: null, shown: 5 });
  const tab = render(<FollowPane input={followInput(target)} />);
  const line = render(<FollowLine />);
  expect(line.container).toBeEmptyDOMElement();
  tab.unmount();
  await act(async () => {});
  expect(useFollow.getState().at).toBe(5);
  expect(screen.getByRole("region", { name: "What you follow" })).toBeInTheDocument();
  put({ target: null });
  expect(line.container).toBeEmptyDOMElement();
});

it("goes on Live in the tab when nothing happened meanwhile, and stays Behind when something did", async () => {
  put({ at: 5, shown: 5, seen: 5 });
  const first = render(<FollowPane input={followInput(target)} />);
  expect(useFollow.getState().at).toBeNull();
  first.unmount();
  await act(async () => {});
  put({ at: 3 });
  render(<FollowPane input={followInput(target)} />);
  expect(useFollow.getState().at).toBe(3);
});
