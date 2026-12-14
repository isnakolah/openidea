import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AgentTask } from "@/bindings";
import { publishBrowserActivity } from "@/workbench/contributions";
import { SessionRowBody } from "./SessionRow";
import type { SessionRow } from "./sessionsModel";

const elsewhere = vi.hoisted(() => ({ value: false }));
vi.mock("../sessionArrival", () => ({ worksElsewhere: () => elsewhere.value }));

const task = { id: "t1", title: "Checkout redesign", status: "running", cwd: "/p.worktrees/x" } as unknown as AgentTask;
const row = {
  id: "t1",
  kind: "running",
  title: "Checkout redesign",
  chip: "worktree",
  place: "checkout-redesign",
  task,
} as unknown as SessionRow;

describe("a session's browser activity on its row", () => {
  afterEach(() => publishBrowserActivity(new Map()));

  it("says what the chat does in its browser and that its workspace is off screen", () => {
    elsewhere.value = true;
    publishBrowserActivity(
      new Map([["t1", { doing: "clicking Add to cart", address: "localhost:3002/cart", tabs: 2 }]]),
    );
    render(<SessionRowBody row={row} />);
    expect(screen.getByText("localhost:3002/cart").parentElement).toHaveTextContent(
      "Clicking Add to cart · localhost:3002/cart",
    );
    expect(screen.getByText("Off screen")).toBeInTheDocument();
  });

  it("names the browser alone before the chat's first action, on screen", () => {
    elsewhere.value = false;
    publishBrowserActivity(new Map([["t1", { doing: null, address: "localhost:3001", tabs: 1 }]]));
    render(<SessionRowBody row={row} />);
    expect(screen.getByText("localhost:3001").parentElement).toHaveTextContent("Browser · localhost:3001");
    expect(screen.getByText("On screen")).toBeInTheDocument();
  });

  it("adds nothing for a session that uses no browser", () => {
    render(<SessionRowBody row={row} />);
    expect(screen.queryByText("On screen")).toBeNull();
    expect(screen.queryByText("Off screen")).toBeNull();
  });
});
