import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { TaskCard } from "@/platform/ipc";
import * as contributions from "@/workbench/contributions";
import { reposTaskScenes } from "../../sample/scenes/reposTask";
import { setNow } from "../../shared/format";
import type { RepositorySummary } from "../../shared/repositoryTypes";
import { useFactory } from "../../store";
import { forgetLanding } from "./client";
import { FirstWork } from "./FirstWork";
import { firstWorkOf } from "./model";
import { showFirstWork, useAskedFor } from "./open";

const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn(), repositoryLook: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => host }));

let notify: ReturnType<typeof vi.fn>;
const NOWHERE =
  "Finished work can't land there: its remote is not on Azure DevOps, where pull requests are opened. It can be read.";
const RECEIPT = { revision: 2, task: null, message: null, made: null, next: null, repeated: false };

beforeEach(() => {
  forgetLanding();
  host.act.mockResolvedValue(RECEIPT);
  host.repositoryLook.mockResolvedValue({ landing: null, known: "payments" });
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  notify = vi.fn();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setNow(null);
  useAskedFor.setState(null, true);
  useFactory.setState(useFactory.getInitialState(), true);
});

function Page() {
  const factory = useFactory((s) => s.factory);
  const detail = useFactory((s) => s.details.get(58));
  const ask = detail && firstWorkOf(detail, factory);
  return ask && factory ? <FirstWork ask={ask} factory={factory} /> : null;
}

async function show(over: Partial<RepositorySummary> = {}, offline = false) {
  const { factory: made, tasks } = reposTaskScenes.ReposNew!();
  const factory = {
    ...made!,
    host: { ...made!.host, connected: !offline },
    repositories: made!.repositories!.map((r) => (r.id === "payments" ? { ...r, ...over } : r)),
  };
  useFactory.setState({ factory, details: new Map([[58, tasks![58]!]]) });
  render(<Page />);
  await act(async () => {});
}

const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const sent = () => host.act.mock.calls.map(([action]) => action as Record<string, unknown>);

it("asks with everything that was found and tried", async () => {
  await show();
  const page = screen.getByRole("region", { name: "First work in payments" });
  expect(page).toHaveTextContent("Not on this machine. Cloned when you approve");
  expect(field("Build command")).toHaveValue("dotnet build payments.sln");
  expect(field("Build command")).toHaveAccessibleDescription("Tried in a copy: 41 s");
  expect(field("Test command")).toHaveAccessibleDescription("Tried in a copy: 212 pass");
  expect(page).toHaveTextContent("1 Builder, 1 Tester");
  expect(page).toHaveTextContent("Pull request to main");
  expect(page).toHaveTextContent("Noor Bakr reviews, as the repository asks");
});

it("approves the commands as they are written, against the revision that was shown", async () => {
  await show({ revision: 4 });
  fireEvent.change(field("Test command"), { target: { value: "dotnet test --no-build" } });
  expect(field("Test command")).toHaveAccessibleDescription("Tried when you approve");
  fireEvent.click(button("Approve"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toMatchObject({
    type: "approveWork",
    repository: "payments",
    revision: 4,
    terms: { build: "dotnet build payments.sln", tests: "dotnet test --no-build", builders: 1, branch: "main" },
  });
  await waitFor(() => expect(useFactory.getState().drafts).toEqual({}));
});

it("keeps what was written when the host refuses", async () => {
  host.act.mockRejectedValue(new Error("The question changed"));
  await show();
  fireEvent.change(field("Build command"), { target: { value: "make" } });
  fireEvent.click(button("Approve"));
  await waitFor(() => expect(notify).toHaveBeenCalled());
  expect(field("Build command")).toHaveValue("make");
  expect(button("Approve")).toBeEnabled();
});

it("sends one answer, however often it is pressed", async () => {
  let done = (_: unknown) => {};
  host.act.mockReturnValue(new Promise((to) => (done = to)));
  await show();
  fireEvent.click(button("Approve"));
  fireEvent.click(button("Approve"));
  fireEvent.click(button("Not in payments"));
  expect(sent()).toHaveLength(1);
  await act(async () => done(RECEIPT));
});

it("gives the task back", async () => {
  await show();
  fireEvent.click(button("Not in payments"));
  await waitFor(() => expect(sent()).toEqual([{ type: "refuseWork", repository: "payments", task: 58 }]));
});

it("says why it could not be made ready, and tries again with what is written now", async () => {
  await show({ trouble: "The network is gone", revision: 2 });
  expect(screen.getByRole("alert")).toHaveTextContent("payments is not ready for the team. The network is gone");
  fireEvent.change(field("Build command"), { target: { value: "make" } });
  fireEvent.click(button("Try Again"));
  await waitFor(() => expect(sent()[0]).toMatchObject({ type: "approveWork", revision: 2, terms: { build: "make" } }));
});

it("can't be approved where finished work has no way to land, and says so beside the button", async () => {
  host.repositoryLook.mockResolvedValue({ landing: NOWHERE, known: "payments" });
  await show();
  expect(button("Approve")).toBeDisabled();
  expect(button("Approve")).toHaveAccessibleDescription(NOWHERE);
  expect(screen.getByRole("region")).toHaveTextContent("Nowhere yet");
  expect(button("Not in payments")).toBeEnabled();
});

it("knows it from the host too, before the look has answered, and says it once", async () => {
  host.repositoryLook.mockReturnValue(new Promise(() => {}));
  await show({ landing: { type: "nowhere", why: NOWHERE }, trouble: NOWHERE });
  expect(button("Approve")).toBeDisabled();
  expect(button("Approve")).toHaveAccessibleDescription(NOWHERE);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getAllByText(NOWHERE)).toHaveLength(1);
});

it("waits for the look, and can be approved once it has answered", async () => {
  let answer = (_: unknown) => {};
  host.repositoryLook.mockReturnValue(new Promise((to) => (answer = to)));
  await show();
  expect(button("Approve")).toBeDisabled();
  expect(button("Approve")).toHaveAccessibleDescription("Checking whether finished work can land there…");
  fireEvent.click(button("Approve"));
  expect(host.act).not.toHaveBeenCalled();
  await act(async () => answer({ landing: null, known: "payments" }));
  expect(button("Approve")).toBeEnabled();
  expect(button("Approve")).not.toHaveAccessibleDescription();
});

it("tries nothing again while the look has not answered", async () => {
  host.repositoryLook.mockReturnValue(new Promise(() => {}));
  await show({ trouble: "The network is gone" });
  expect(button("Try Again")).toBeDisabled();
});

it("looks again when the look failed, and keeps the keyboard on the page", async () => {
  host.repositoryLook.mockRejectedValue(new Error("No network"));
  await show({ landing: { type: "unknown" } });
  // The host does not refuse what nobody knows.
  expect(button("Approve")).toBeEnabled();
  expect(button("Approve")).toHaveAccessibleDescription(
    "It could not be checked whether finished work can land there.",
  );
  let answer = (_: unknown) => {};
  host.repositoryLook.mockReturnValue(new Promise((to) => (answer = to)));
  button("Check Again").focus();
  fireEvent.click(button("Check Again"));
  expect(button("Approve")).toBeDisabled();
  expect(button("Check Again")).toHaveFocus();
  fireEvent.click(button("Check Again"));
  expect(host.repositoryLook).toHaveBeenCalledTimes(2);
  await act(async () => answer({ landing: null, known: "payments" }));
  expect(screen.queryByRole("button", { name: "Check Again" })).toBeNull();
  expect(screen.getByRole("region")).toHaveFocus();
  expect(button("Approve")).toBeEnabled();
});

it("stays off while the host has it that nothing can land, whatever its trouble says", async () => {
  await show({ landing: { type: "nowhere", why: NOWHERE }, trouble: "It does not build" });
  expect(button("Approve")).toBeDisabled();
  expect(host.repositoryLook).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("reads the landing, and not the words of the trouble", async () => {
  await show({ trouble: NOWHERE });
  expect(button("Approve")).toBeEnabled();
  expect(screen.getByRole("alert")).toBeVisible();
});

it("looks at the folder where there is one, for its remote may have changed since", async () => {
  host.repositoryLook.mockRejectedValue(new Error("Busy"));
  await show({ root: "/work/payments", remote: "https://github.com/example/payments" });
  fireEvent.click(button("Check Again"));
  await waitFor(() => expect(host.repositoryLook).toHaveBeenCalledTimes(2));
  for (const [, source] of host.repositoryLook.mock.calls)
    expect(source).toEqual({ type: "folder", path: "/work/payments" });
});

it("names the command that failed, over the page and beside it", async () => {
  const [build] = reposTaskScenes.ReposNewFailed!().factory!.repositories!.find((r) => r.id === "payments")!.tried;
  await show({ trouble: "payments does not build with `dotnet build payments.sln`: 2 errors", tried: [build!] });
  expect(screen.getByRole("alert")).toHaveTextContent("payments does not build with");
  expect(screen.getByRole("alert")).toHaveTextContent("dotnet build payments.sln");
  expect(field("Build command")).toHaveAccessibleDescription("Tried in a copy: fails");
});

it("has the person's folder as it is, with nothing to clone", async () => {
  await show({ root: "/work/payments" });
  expect(screen.getByText("/work/payments")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Use a Folder of payments You Have…" })).toBeNull();
});

it("decides nothing while the factory is out of reach", async () => {
  await show({}, true);
  expect(button("Approve")).toBeDisabled();
  expect(button("Not in payments")).toBeDisabled();
});

it("takes the keyboard when it was asked for, on the question and not on an answer", async () => {
  await show();
  expect(document.body).toHaveFocus();
  await act(async () => showFirstWork(58));
  expect(actions.executeAction).toHaveBeenCalledWith("factory.task.open", { task: 58 });
  await waitFor(() => expect(screen.getByRole("region", { name: "First work in payments" })).toHaveFocus());
  expect(useAskedFor.getState()).toBeNull();
});

it("is gone once the team works there", async () => {
  await show({ work: "works" });
  expect(screen.queryByRole("region")).toBeNull();
  const card: Partial<TaskCard> = useFactory.getState().details.get(58)!.card;
  expect(card.repository).toBe("payments");
});
