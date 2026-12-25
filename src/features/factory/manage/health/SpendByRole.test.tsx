import {
  act as reactAct,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import type { Health, RoleSpend } from "@/platform/ipc";
import { orders } from "../../sample/board";
import { noHealth } from "../../sample/health";
import { useFactory } from "../../store";
import { useSection } from "../state";
import { SpendByRole } from "./SpendByRole";
import { costSaid, reopened, reopening, spentInAll } from "./spent";

const row = (over: Partial<RoleSpend> = {}): RoleSpend => ({
  role: "builder",
  model: "claude-opus-5-6",
  usd: 4.5,
  unpriced: 0,
  ...over,
});
const health = (spent?: RoleSpend[]): Health => ({
  ...noHealth([]),
  ...(spent && { spent }),
});

beforeEach(() =>
  useFactory.setState({ factory: orders(), details: new Map() }),
);

it("adds nothing up for a session that told no price", () => {
  expect(costSaid(row())).toBe("$4.50");
  expect(costSaid(row({ unpriced: 1 }))).toBe("$4.50+");
  expect(costSaid(row({ usd: null, unpriced: 2 }))).toBe("Unknown");
  expect(spentInAll([row(), row({ role: "lead", usd: 1 })])).toBe("$5.50");
  expect(
    spentInAll([row(), row({ role: "tester", usd: null, unpriced: 2 })]),
  ).toBe("At least $4.50, 2 sessions reported no cost");
  expect(spentInAll([row({ usd: null, unpriced: 1 })])).toBe(
    "1 session reported no cost",
  );
});

it("shows each role with its model and cost, as one tab stop", () => {
  render(
    <SpendByRole
      health={health([
        row({ unpriced: 1 }),
        row({ role: null, model: null, usd: null, unpriced: 1 }),
      ])}
    />,
  );
  const [builder, others] = within(
    screen.getByRole("table", { name: "Spend by role" }),
  )
    .getAllByRole("row")
    .slice(1);
  expect(builder).toHaveTextContent("BuilderOpus 5.6$4.50+");
  expect(builder).toHaveAttribute(
    "aria-description",
    expect.stringContaining("1 session reported no cost"),
  );
  expect(builder).toHaveAttribute(
    "aria-description",
    expect.stringContaining("claude-opus-5-6"),
  );
  expect(others).toHaveTextContent("OthersUnknownUnknown");
  expect([builder!.tabIndex, others!.tabIndex]).toEqual([0, -1]);
});

it("leads to where the models are chosen", async () => {
  render(<SpendByRole health={health([row()])} />);
  await reactAct(
    async () =>
      void fireEvent.click(
        screen.getByRole("button", { name: "Choose the Models" }),
      ),
  );
  expect(useSection.getState().section).toBe("team");
});

it("is not there when nothing was spent, or for a host that does not count it", () => {
  const { container, rerender } = render(<SpendByRole health={health([])} />);
  expect(container).toBeEmptyDOMElement();
  rerender(<SpendByRole health={health()} />);
  expect(container).toBeEmptyDOMElement();
});

it("knows its own action from the others", () => {
  expect(reopened(reopening("p1"))).toBe("p1");
  expect(
    reopened({ type: "answerProposal", proposal: "p1", approve: false }),
  ).toBeNull();
});
