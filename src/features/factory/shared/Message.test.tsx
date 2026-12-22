import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryState } from "@/platform/ipc";
import { at, builder1, lead } from "../sample/people";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { delivery, grant, say } from "../sample/task-parts";
import { useFactory } from "../store";
import { declining, dockKey, inOrder } from "./decide";
import { setNow } from "./format";
import { AccessRecord, DeliveryLine, MessageView, TeamMessage } from "./Message";

const fresh = useFactory.getInitialState();
beforeEach(() => {
  useFactory.setState({ ...fresh, factory: tableForTwo() }, true);
  setNow(at("10:10"));
});
afterEach(() => {
  setNow(null);
  setScene(null);
  vi.restoreAllMocks();
});

const options = [
  { id: "decline", label: "Decline", detail: null, recommended: false },
  { id: "changes", label: "Ask for changes", detail: null, recommended: false },
  { id: "allow", label: "Allow", detail: null, recommended: true },
];

describe("delivery", () => {
  it.each<[DeliveryState, string]>([
    ["queued", "Queued"],
    ["pickedUp", "Picked up"],
    ["answered", "Answered"],
    ["blocked", "Blocked"],
    ["passedOn", "Passed on"],
    ["forInformation", "For information"],
    ["notDelivered", "Not delivered"],
  ])("says %s in words, with its reason", (state, word) => {
    render(<DeliveryLine delivery={delivery("Builder-1", "Builder-1", state, "09:59", { reason: "behind #46" })} />);
    expect(screen.getByRole("status")).toHaveTextContent(`The team${word}09:59 · behind #46`);
  });

  it("keeps one line while its state changes", () => {
    const d = delivery("Tester", null, "queued", "09:58");
    const { rerender } = render(<DeliveryLine delivery={d} />);
    const line = screen.getByRole("status");
    rerender(<DeliveryLine delivery={{ ...d, member: "Tester-1", state: "pickedUp" }} />);
    expect(screen.getByRole("status")).toBe(line);
    expect(line).toHaveTextContent("The teamPicked up");
  });
});

describe("a message", () => {
  it("keeps the earlier wording of an edited one", () => {
    const m = say("e", "You", "10:00", "Try 150 %", { editedMs: at("10:02"), earlier: ["Try 125 %"] });
    render(<MessageView message={m} members={[]} />);
    expect(screen.getByText(/edited 10:02/)).toBeInTheDocument();
    expect(screen.queryByText("Try 125 %")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show earlier wording" }));
    expect(screen.getByText("Try 125 %")).toBeInTheDocument();
  });

  it("reads as an opening line, a list and a labelled aside", () => {
    const text =
      "Two of three tasks are on main; the last is not.\n- #1 jar: landed (7aafd0e).\n- #2 moths: failed, back to Builder-1.\nWorth knowing: game_test has never run.";
    render(<MessageView message={say("s", "Lead", "10:00", text)} members={[lead, builder1]} />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "#1 jar: landed (7aafd0e).",
      "#2 moths: failed, back to the team.",
    ]);
    expect(screen.getByText("Worth knowing:").closest("li")).toBeNull();
    expect(screen.getByText("game_test").tagName).toBe("CODE");
  });

  it("marks a task with its state only when it was in it by then", () => {
    const [card] = tableForTwo().cards.filter((c) => c.state === "done");
    const m = (id: string, atMs: number) => ({ ...say(id, "Lead", "10:00", `- #${card!.id} it`), atMs });
    const { rerender } = render(<MessageView message={m("a", card!.sinceMs + 1)} members={[]} />);
    expect(screen.getByRole("img", { name: "Done" })).toBeInTheDocument();
    rerender(<MessageView message={m("b", card!.sinceMs - 1)} members={[]} />);
    expect(screen.queryByRole("img", { name: "Done" })).toBeNull();
  });

  it("folds a very long one and opens it again", () => {
    const text = Array.from({ length: 60 }, (_, i) => `- item ${i}`).join("\n");
    render(<MessageView message={say("l", "Lead", "10:00", text)} members={[]} />);
    expect(screen.queryByText("item 59")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText("item 59")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  });

  it("has a menu whose link leads back to it", () => {
    const m = say("m-1", "Builder-1", "10:35", "The Terms link is broken.", { task: 42 });
    render(<MessageView message={m} members={[builder1]} />);
    fireEvent.click(screen.getByRole("button", { name: "More for This Message" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Make This a Linked Task",
      "Add as Criterion",
      "Copy Text",
      "Copy Link to This Message",
    ]);
  });

  it("shows access as one record coloured by its state", () => {
    const g = grant("g", 42, "Builder-1", "a.ts", "It measures it.", "10:00");
    const { container, rerender } = render(<AccessRecord grant={g} />);
    expect(container.querySelector("[data-access=waiting]")).toHaveTextContent("Asked");
    rerender(
      <AccessRecord
        grant={{ ...g, state: "ended", answeredMs: at("10:01"), answeredBy: "Lead", endedMs: at("10:16") }}
      />,
    );
    expect(container.querySelectorAll("[data-access]")).toHaveLength(1);
    expect(container.querySelector("[data-access=ended]")).toHaveTextContent("After 15 min.");
  });
});

describe("the dock's keys", () => {
  it("puts the recommendation first and declining last", () => {
    expect(inOrder(options).map((o) => o.id)).toEqual(["allow", "changes", "decline"]);
    expect(declining(options)?.id).toBe("decline");
  });

  it("reads Return, digits and Escape", () => {
    const shown = inOrder(options);
    const chosen = (key: string) => dockKey(key, shown)?.option.id;
    expect(["Enter", "2", "3", "Escape", "4", "a"].map(chosen)).toEqual([
      "allow",
      "changes",
      "decline",
      "decline",
      undefined,
      undefined,
    ]);
    expect(dockKey("Escape", [options[2]!])).toBeNull();
  });
});

describe("in a task's activity", () => {
  const team = [lead, builder1];
  beforeEach(() => useFactory.setState({ factory: tableForTwo({ members: team }) }));

  it("everybody speaks under their own name, and a mention keeps it", () => {
    render(<TeamMessage message={say("t", "Builder-1", "10:00", "@Lead the deposit changes a rule.")} />);
    const said = screen.getByRole("article", { name: "Builder, 10:00" });
    expect(said).toHaveTextContent("@Lead the deposit changes a rule.");
  });

  it.each<[DeliveryState, string]>([
    ["queued", "Queued for Builder. behind #46"],
    ["pickedUp", "Builder picked up, 09:59. behind #46"],
    ["answered", "Builder answered, 09:59. behind #46"],
    ["blocked", "Builder is blocked, 09:59. behind #46"],
    ["notDelivered", "Not delivered to Builder. behind #46"],
  ])("says of a message that is %s who has it", (state, words) => {
    const deliveries = [delivery("Builder-1", "Builder-1", state, "09:59", { reason: "behind #46" })];
    render(<TeamMessage message={say("t", "Lead", "09:58", "@Builder this one is yours.", { deliveries })} />);
    expect(screen.getByRole("article")).toHaveTextContent(words);
  });

  it("keeps whom the person wrote to, also where the others speak with one voice", () => {
    const own = say("o", "You", "10:00", "@Builder keep cash as it is. Tester-1 looks after that.");
    render(<MessageView message={own} members={team} />);
    expect(screen.getByRole("article")).toHaveTextContent("@Builder keep cash as it is. Tester-1 looks after that.");
    cleanup();
    render(<MessageView message={say("l", "Lead", "10:01", "@Builder keep cash as it is.")} members={team} />);
    expect(screen.getByRole("article")).toHaveTextContent("Keep cash as it is.");
    expect(screen.getByRole("article")).not.toHaveTextContent("@Builder");
  });

  it("gives the person's words to the person when the Lead passed them on", () => {
    const passed = say("t", "Lead", "10:00", "@Builder cash stays as it is.", { through: { message: "l", task: 52 } });
    render(<TeamMessage message={passed} />);
    expect(screen.getByRole("article", { name: "You, 10:00" })).toHaveTextContent("through the Lead, from #52");
  });
});
