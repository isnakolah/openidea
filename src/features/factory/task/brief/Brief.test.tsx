import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { useContextMenuStore, type MenuItem } from "@/ui/Menu";
import * as contributions from "@/workbench/contributions";
import { briefScenes } from "../../sample/scenes/brief";
import { answerDecision } from "../../shared/decide";
import { setNow } from "../../shared/format";
import { setDraft, useFactory } from "../../store";
import { useAskedFor } from "../firstWork/open";
import { Brief } from "./Brief";
import { landingDraft } from "./model";
import { showAsked } from "./open";
import { briefOf, type Brief as BriefOf } from "./types";

const host = vi.hoisted(() => ({
  act: vi.fn(),
  snapshot: vi.fn(),
  task: vi.fn(),
  network: vi.fn(),
}));
vi.mock("../../client", () => ({ factoryClient: () => host }));

const RECEIPT = {
  revision: 2,
  task: null,
  message: null,
  made: null,
  next: null,
  repeated: false,
};
let notify: ReturnType<typeof vi.fn>;

beforeEach(() => {
  host.act.mockResolvedValue(RECEIPT);
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  host.task.mockImplementation(async (id: number) =>
    useFactory.getState().details.get(id),
  );
  notify = vi.fn();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setNow(null);
  useContextMenuStore.setState({ menu: null });
  useAskedFor.setState(null, true);
  useFactory.setState(useFactory.getInitialState(), true);
});

function Page({ task }: { task: number }) {
  const detail = useFactory((s) => s.details.get(task));
  return detail ? <Brief detail={detail} /> : null;
}

async function show(
  scene: string,
  task: number,
  over: Partial<BriefOf> = {},
  offline = false,
) {
  const {
    factory: made,
    tasks,
    network,
  } = briefScenes[scene]!() as ReturnType<(typeof briefScenes)[string]> & {
    network?: unknown;
  };
  host.network.mockResolvedValue(network);
  const detail = tasks![task]!;
  const factory = { ...made!, host: { ...made!.host, connected: !offline } };
  const page = { ...detail, brief: { ...briefOf(detail)!, ...over } };
  useFactory.setState({
    factory,
    details: new Map([[task, page as typeof detail]]),
  });
  render(<Page task={task} />);
  await act(async () => {});
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const sent = () =>
  host.act.mock.calls.map(([action]) => action as Record<string, unknown>);
const menu = () => useContextMenuStore.getState().menu!;
const pick = (label: string) => {
  const item = menu().items.find(
    (i): i is Extract<MenuItem, { run?: unknown }> =>
      "label" in i && i.label === label,
  );
  return act(async () => (item as { run: () => void }).run());
};

describe("a brief that waits", () => {
  it("shows one row for each repository, and where it was found when it is opened", async () => {
    await show("BriefClear", 57);
    const page = screen.getByRole("region", { name: "Brief" });
    expect(page).toHaveTextContent("read 7 repositories in 3 min, 14:12");
    const why = button("Why kitchen-screen: Changes here");
    expect(why).toHaveAttribute("aria-expanded", "false");
    expect(page).not.toHaveTextContent("openOrders.ts");
    fireEvent.click(why);
    expect(why).toHaveAttribute("aria-expanded", "true");
    expect(page).toHaveTextContent("src/state/openOrders.ts:27");
  });

  it("shows each sub-task as it will be written before it is approved", async () => {
    await show("BriefClear", 57);
    const page = screen.getByRole("region", { name: "Brief" });
    const words = "Take a cancelled order off the kitchen screen";
    expect(page).not.toHaveTextContent(words);
    fireEvent.click(button("Why kitchen-screen: Changes here"));
    expect(page).toHaveTextContent(words);
    expect(
      within(page).getByRole("heading", { name: "Acceptance criteria" }),
    ).toBeVisible();
    // Only what changes becomes one.
    fireEvent.click(button("Why notify: Affected, check it"));
    expect(page.querySelectorAll("[data-sub-task]")).toHaveLength(1);
  });

  it("shows no sub-task where a single repository changes", async () => {
    await show("BriefWaits", 47);
    fireEvent.click(button("Why notify: Changes here"));
    expect(document.querySelector("[data-sub-task]")).toBeNull();
  });

  it("changes what is said of a repository, against the brief that was read", async () => {
    await show("BriefClear", 57, { revision: 4 });
    fireEvent.click(button("Change notify"));
    expect(menu().title).toBe("In notify");
    const checked = menu()
      .items.filter((i) => "checked" in i && i.checked)
      .map((i) => "label" in i && i.label);
    expect(checked).toEqual(["Affected, check it"]);
    await pick("Not affected");
    expect(sent()).toEqual([
      {
        type: "changeBrief",
        task: 57,
        repository: "notify",
        change: { type: "verdict", verdict: "notAffected" },
        revision: 4,
      },
    ]);
  });

  it("asks nothing of the host for the word that stands already", async () => {
    await show("BriefClear", 57);
    fireEvent.click(button("Change notify"));
    await pick("Affected, check it");
    expect(sent()).toEqual([]);
  });

  it("is approved with the answers and the way to land that were chosen", async () => {
    await show("BriefClear", 57);
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    act(() => setDraft(landingDraft(57), "together"));
    expect(screen.getByRole("region", { name: "Brief" })).toHaveTextContent(
      "All are approved, then merged one after the other by you.",
    );
    fireEvent.click(button("Approve, Make 3 Sub-tasks"));
    await waitFor(() =>
      expect(sent()).toEqual([
        {
          type: "approveBrief",
          task: 57,
          landing: "together",
          answers: { "refund-fails": "no" },
          revision: 1,
        },
      ]),
    );
    await waitFor(() => expect(useFactory.getState().drafts).toEqual({}));
  });

  it("keeps what was chosen when the host refuses, and reads the brief again", async () => {
    host.act.mockRejectedValue(
      new Error("The brief has changed since you read it"),
    );
    await show("BriefClear", 57);
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    fireEvent.click(button("Approve, Make 3 Sub-tasks"));
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(screen.getByRole("radio", { name: "No" })).toBeChecked();
    expect(host.task).toHaveBeenCalledWith(57);
  });

  it("is not approved while something it depends on is open", async () => {
    await show("BriefWaits", 47);
    const go = button("Approve, Start in notify");
    expect(go).toHaveAttribute("aria-disabled", "true");
    expect(go).toHaveAccessibleDescription("2 things it depends on are open");
    fireEvent.click(go);
    expect(sent()).toEqual([]);
    fireEvent.click(button("Go On Without"));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({
      repository: "customer-data",
      change: { type: "without" },
    });
  });

  it("takes an owner for what has none", async () => {
    await show("BriefWaits", 47);
    fireEvent.click(button("Whose is guest-mail?"));
    const labels = menu().items.flatMap((i) => ("label" in i ? [i.label] : []));
    expect(labels).toEqual(
      expect.arrayContaining(["payments", "Nobody. It Is Not Used"]),
    );
    await pick("payments");
    expect(sent()[0]).toMatchObject({
      repository: "guest-mail",
      change: { type: "owner", repository: "payments" },
    });
  });

  it("changes nothing while the factory is out of reach", async () => {
    await show("BriefWaits", 47, {}, true);
    expect(button("Approve, Start in notify")).toBeDisabled();
    for (const name of ["Go On Without", "Change notify", "Add a Repository"])
      expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("takes the keyboard when somebody comes for it, and not its button", async () => {
    await act(() => showAsked(57));
    await show("BriefClear", 57);
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Brief" })).toHaveFocus(),
    );
  });
});

describe("a brief in one line", () => {
  it("says where the work is and why, and is taken back with one press", async () => {
    await show("BriefUnread", 58);
    const page = screen.getByRole("region", { name: "Brief" });
    expect(page).toHaveTextContent("The Architect placed this in payments.");
    fireEvent.click(button("Why"));
    expect(page).toHaveTextContent("RefundReceipt.cs:44");
    expect(button("Hide why")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(button("Not in payments. Plan it again"));
    await waitFor(() =>
      expect(sent()).toEqual([
        { type: "planAgain", task: 58, not: "payments" },
      ]),
    );
  });

  it("shows an approved brief for reading only", async () => {
    await show("BriefApproved", 47);
    fireEvent.click(button("Show"));
    const rows = screen.getByRole("list", { name: "Repositories" });
    expect(
      within(rows).getByRole("button", { name: "Why notify: Changes here" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Change |Plan it again/ }),
    ).toBeNull();
    expect(button("Take the approval back")).toBeEnabled();
    fireEvent.click(button(/^Undo: /));
    await waitFor(() =>
      expect(sent()).toEqual([
        { type: "undoKnowledge", change: "contracts", keep: "mine" },
      ]),
    );
  });
});

it("leaves the choice to the person where there is no brief", async () => {
  await show("BriefFailed", 58);
  expect(screen.getByRole("region", { name: "Brief" })).toHaveTextContent(
    "The Architect could not place CRT-840.",
  );
  expect(button("Choose Its Repository…")).toBeEnabled();
  fireEvent.click(button("Try Again"));
  await waitFor(() =>
    expect(sent()).toEqual([{ type: "planAgain", task: 58, not: null }]),
  );
});

describe("the question on the board", () => {
  const asked = (over = {}) => ({
    id: "brief-57",
    revision: 1,
    task: 57,
    kind: "brief" as never,
    ...over,
  });

  it("is approved where it is asked", async () => {
    expect(await answerDecision(asked(), "approve")).toBe("done");
    expect(sent()).toEqual([
      {
        type: "decide",
        decision: "brief-57",
        revision: 1,
        option: "approve",
        note: null,
      },
    ]);
  });

  it("leads to the page to be read, and when something was chosen there", async () => {
    expect(await answerDecision(asked(), "open")).toBe("opened");
    act(() => setDraft(landingDraft(57), "together"));
    expect(await answerDecision(asked(), "approve")).toBe("opened");
    expect(sent()).toEqual([]);
    expect(actions.executeAction).toHaveBeenCalledWith("factory.task.open", {
      task: 57,
    });
  });
});
