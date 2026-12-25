/** The board of a factory with several repositories, and that of one with home alone. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import {
  provideNotificationService,
  type notifications,
} from "@/workbench/contributions";
import { orders } from "../sample/board";
import {
  CANCEL,
  CANCEL_UNTIL,
  EVENT,
  REFUND,
  reposOrders,
  splitOrders,
} from "../sample/repos";
import { setScene } from "../sample/scene";
import { decision } from "../sample/table";
import { isUnplaced } from "../shared/repository";
import type { WithRepositories } from "../shared/repositoryTypes";
import { useFactory } from "../store";
import { BoardEditor } from "./Board";
import { cardMenu } from "./menu";
import { NO_FILTER } from "./model";
import { setView } from "./view";

type Row = Extract<MenuItem, { kind?: "item" }>;

const show = (factory: FactorySnapshot) => {
  setScene({ factory });
  useFactory.setState({ factory, selected: null });
};
const cardOf = (id: number) =>
  useFactory.getState().factory!.cards.find((c) => c.id === id)!;
const drawn = (id: number) =>
  document.querySelector<HTMLElement>(`[data-card="${id}"]`)!;
const filter = () =>
  document.querySelector<HTMLElement>("[data-repository-filter]");
const ids = () =>
  [...document.querySelectorAll<HTMLElement>("[data-card]")].map((c) =>
    Number(c.dataset.card),
  );
const rowsOf = (id: number) =>
  cardMenu(cardOf(id), { planned: [], offline: false, fixed: false }).filter(
    (i): i is Row => "label" in i,
  );
const repositoryOf = (id: number) =>
  rowsOf(id).find((r) => r.label === "Repository");

beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {};
  localStorage.clear();
  setView("orders", {
    view: "board",
    filter: NO_FILTER,
    searching: false,
    doneOpen: false,
    adding: false,
  });
});
afterEach(() => {
  cleanup();
  setScene(null);
  vi.restoreAllMocks();
});

it("shows none of it while home is alone", () => {
  show(orders());
  render(<BoardEditor />);
  expect(filter()).toBeNull();
  expect(document.querySelector("[data-card] [data-repository]")).toBeNull();
  expect(drawn(47)).toHaveTextContent("After CRT-733");
});

it("marks only the cards that lie elsewhere", () => {
  show(reposOrders());
  render(<BoardEditor />);
  const marks = [...document.querySelectorAll("[data-card] [data-repository]")];
  const marked = marks.map((m) =>
    Number(m.closest<HTMLElement>("[data-card]")!.dataset.card),
  );
  expect(marked.sort((a, b) => a - b)).toEqual([47, 58, 64]);
  expect(drawn(REFUND)).toHaveTextContent("Changing the receipt");
  const waits = within(drawn(47)).getByText("Waits for CRT-733");
  expect(waits.closest("[data-tooltip]")).toHaveAttribute(
    "data-tooltip",
    "Starts after CRT-733",
  );
});

it("shows one repository and all of them again, apart from the other filter", async () => {
  show(reposOrders());
  render(<BoardEditor />);
  expect(filter()).toHaveAccessibleName("Filter by Repository");
  fireEvent.click(filter()!);
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: /^payments/ }),
  );
  await waitFor(() => expect(ids()).toEqual([REFUND]));
  expect(filter()).toHaveAccessibleName("Repository: payments");
  expect(filter()).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Filter Cards" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  fireEvent.click(filter()!);
  fireEvent.click(
    await screen.findByRole("menuitemcheckbox", { name: "Every Repository" }),
  );
  await waitFor(() => expect(ids()).toContain(49));
});

describe("the repository in the menu of a card", () => {
  it("is offered while nobody has begun it", () => {
    show(reposOrders());
    expect(
      repositoryOf(53)!.submenu!.flatMap((i) =>
        "label" in i ? [i.label] : [],
      ),
    ).toEqual([
      "orders",
      "payments",
      "shared-contracts",
      "kitchen-screen",
      "notify",
      "loyalty",
      "menu",
      "By Its Address…",
      "From a Folder…",
    ]);
    // A ticket nobody handed over yet can be placed first.
    expect(repositoryOf(57)).toBeDefined();
    expect(repositoryOf(REFUND)).toBeUndefined();
    expect(repositoryOf(67)).toBeUndefined();
    expect(repositoryOf(46)).toBeUndefined();
  });

  it("gives the task to another one, with the way back", async () => {
    show(reposOrders());
    const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
    provideNotificationService({ notify });
    const pick = repositoryOf(53)!.submenu!.find(
      (i): i is Row => "label" in i && i.label === "payments",
    )!;
    pick.run!();
    await waitFor(() => expect(notify).toHaveBeenCalled());
    const { title, actions } = notify.mock.lastCall![0];
    expect(title).toBe("#53 is in payments now.");
    expect(cardOf(53)).toMatchObject({ repository: "payments" });
    void actions![0]!.run!();
    await waitFor(() =>
      expect(
        (cardOf(53) as { repository?: string | null }).repository ?? null,
      ).toBeNull(),
    );
  });

  it("adds the first other repository of a factory with home alone", async () => {
    show(orders());
    provideNotificationService({ notify: vi.fn() });
    const { addRepository, placeTask } =
      await import("../shared/repositoryMenu");
    const { factoryClient } = await import("../client");
    const source = {
      type: "address",
      url: "https://git.example.test/payments.git",
    } as const;
    const found = await factoryClient().repositoryLook(
      new AbortController().signal,
      source,
    );
    const id = await addRepository(source, found);
    expect(id).toBe("payments");
    await placeTask(cardOf(53), id!);
    const { repositories } = useFactory.getState().factory as WithRepositories;
    expect(repositories!.map((r) => [r.id, r.work])).toEqual([
      ["home", "works"],
      ["payments", "asked"],
    ]);
  });

  it("marks the repository a task waits in for an answer", () => {
    show(reposOrders());
    const hold = {
      reason: "repository" as const,
      text: "Waits for your answer about notify.",
      sinceMs: 0,
    };
    const factory = useFactory.getState().factory!;
    show({
      ...factory,
      cards: factory.cards.map((c) => (c.id === 47 ? { ...c, hold } : c)),
    });
    const marked = repositoryOf(47)!.submenu!.filter(
      (i): i is Row => "label" in i && !!(i as Row).checked,
    );
    expect(marked.map((i) => i.label)).toEqual(["notify"]);
  });

  describe("for a task whose repository was ruled out", () => {
    const hold = {
      reason: "repository" as const,
      text: "Choose the repository of #53.",
      sinceMs: 0,
    };
    const place = async (label: string) => {
      const factory = reposOrders();
      show({
        ...factory,
        cards: factory.cards.map((c) => (c.id === 53 ? { ...c, hold } : c)),
      });
      const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
      provideNotificationService({ notify });
      repositoryOf(53)!.submenu!.find(
        (i): i is Row => "label" in i && i.label === label,
      )!.run!();
      await waitFor(() => expect(notify).toHaveBeenCalled());
      expect(cardOf(53).hold).toBeNull();
      return notify.mock.lastCall![0].actions ?? [];
    };

    // Not asked there yet, home, and one where the team works already.
    it.each(["notify", "orders", "payments"])(
      "asks for it again after Undo from %s",
      async (to) => {
        const [undo] = await place(to);
        void undo!.run!();
        await waitFor(() => expect(isUnplaced(cardOf(53))).toBe(true));
        expect(cardOf(53).hold!.text).toBe("Choose the repository of #53.");
      },
    );

    it("says why Undo came too late, and changes nothing", async () => {
      const [undo] = await place("payments");
      const factory = useFactory.getState().factory!;
      const begun = { state: "building" as const, people: ["Builder-1"] };
      show({
        ...factory,
        cards: factory.cards.map((c) => (c.id === 53 ? { ...c, ...begun } : c)),
      });
      const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
      provideNotificationService({ notify });
      void undo!.run!();
      await waitFor(() => expect(notify).toHaveBeenCalled());
      expect(notify.mock.lastCall![0]).toMatchObject({
        level: "error",
        body: "The work on #53 has begun, so it stays in payments.",
      });
      expect(cardOf(53)).toMatchObject({
        repository: "payments",
        state: "building",
        hold: null,
      });
    });
  });
});

it("only opens the page for the first work in a repository: that is approved there", async () => {
  show(reposOrders());
  const run = vi
    .spyOn(actions, "executeAction")
    .mockResolvedValue(undefined as never);
  const ask = decision(
    "first-work-notify",
    "First work in notify. Let the team work there?",
    0,
    {
      // One question for every task that waits there.
      task: 53,
      kind: "firstWork",
      blocks: [53, 47],
      options: [
        { id: "approve", label: "Approve", detail: null, recommended: true },
        {
          id: "refuse",
          label: "Not in notify",
          detail: null,
          recommended: false,
        },
      ],
    },
  );
  const items = cardMenu(cardOf(47), {
    planned: [],
    offline: false,
    fixed: false,
    ask,
  });
  const labels = items.flatMap((i) => ("label" in i ? [i.label] : []));
  expect(labels).not.toContain("Approve");
  expect(labels).not.toContain("Not in notify");
  const at = items.findIndex((i) => i.kind === "header");
  const open = items[at + 1] as Row;
  expect(open.label).toBe("Open");
  open.run!();
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith("factory.task.open", { task: 47 }),
  );
});

describe("sub-tasks", () => {
  it("say at once that they are one, of what, and where", () => {
    show(splitOrders());
    render(<BoardEditor />);
    const chip = within(drawn(EVENT)).getByRole("button", {
      name: "Sub-task of CRT-820 Guests can cancel an order",
    });
    expect(chip).toHaveTextContent("CRT-820");
    expect(drawn(EVENT)).toHaveTextContent("shared-contracts");
    expect(drawn(CANCEL_UNTIL)).toHaveTextContent("orders");
    expect(drawn(CANCEL_UNTIL)).toHaveTextContent("Waits for CRT-831");
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    fireEvent.click(chip);
    expect(run).toHaveBeenCalledWith("factory.task.open", { task: CANCEL });
    expect(run).not.toHaveBeenCalledWith("factory.task.open", { task: EVENT });
  });

  it("go by their number where Jira made none, and say why", () => {
    const factory = splitOrders();
    const line = "No sub-task in Jira: the project has none.";
    const refused = (id: number) =>
      id === CANCEL_UNTIL ? { ticket: null, external: null, line } : {};
    show({
      ...factory,
      cards: factory.cards.map((c) => ({ ...c, ...refused(c.id) })),
    });
    render(<BoardEditor />);
    expect(drawn(CANCEL_UNTIL)).toHaveTextContent("#62");
    expect(drawn(CANCEL_UNTIL)).toHaveTextContent(line);
  });

  it("are asked for again in Jira from the menu, while it has none", async () => {
    const factory = splitOrders();
    const line = "No sub-task in Jira: the project has none.";
    show({
      ...factory,
      cards: factory.cards.map((c) =>
        c.id === CANCEL_UNTIL ? { ...c, ticket: null, line } : c,
      ),
    });
    const again = () =>
      rowsOf(CANCEL_UNTIL).find((r) => r.label === "Try Again");
    expect(rowsOf(EVENT).map((r) => r.label)).not.toContain("Try Again");
    const elsewhere = cardMenu(cardOf(CANCEL_UNTIL), {
      planned: [],
      offline: false,
      fixed: true,
    });
    expect(
      elsewhere.flatMap((i) => ("label" in i ? [i.label] : [])),
    ).not.toContain("Try Again");
    again()!.run!();
    await waitFor(() => expect(cardOf(CANCEL_UNTIL).line).toBe(""));
    expect(again()).toBeUndefined();
  });

  it("are counted on their parent, which has no follow icon and no face", () => {
    show(splitOrders());
    render(<BoardEditor />);
    const ring = within(drawn(CANCEL)).getByRole("img", {
      name: "0 of 3 sub-tasks done",
    });
    expect(ring).toHaveTextContent("0/3");
    expect(drawn(CANCEL)).toHaveTextContent(
      "3 sub-tasks, shared-contracts first",
    );
    expect(
      within(drawn(CANCEL)).queryByRole("button", { name: /Follow/ }),
    ).toBeNull();
    expect(drawn(CANCEL).querySelector("[data-parent]")).toBeNull();
  });

  it("are reached from the menu, in both directions", () => {
    show(splitOrders());
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const below = rowsOf(CANCEL).find((r) => r.label === "Sub-tasks")!;
    expect((below.submenu as Row[]).map((r) => r.label)).toEqual([
      "CRT-831 An event for a cancelled order",
      "CRT-832 Cancel until the kitchen starts",
      "CRT-833 Take a cancelled order off the screen",
    ]);
    expect(rowsOf(CANCEL).map((r) => r.label)).not.toEqual(
      expect.arrayContaining(["Size"]),
    );
    expect(repositoryOf(CANCEL)).toBeUndefined();
    rowsOf(EVENT).find((r) => r.label === "Open Parent CRT-820")!.run!();
    expect(run).toHaveBeenCalledWith("factory.task.open", { task: CANCEL });
  });

  it("are nowhere on a board that has none", () => {
    show(orders());
    render(<BoardEditor />);
    expect(document.querySelector("[data-parent]")).toBeNull();
    const labels = rowsOf(52).map((r) => r.label);
    expect(labels).not.toContain("Sub-tasks");
    expect(labels).toContain("Size");
  });
});
