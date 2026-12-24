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

describe("a session's title beside its issue", () => {
  const named = { ...row, title: "CRT-733 Refuse late orders" } as SessionRow;

  it("leaves the key to the issue below it", () => {
    render(<SessionRowBody row={{ ...named, issue: "CRT-733" }} />);
    expect(screen.getByText("Refuse late orders")).toBeTruthy();
    expect(screen.getAllByText(/CRT-733/)).toHaveLength(1);
  });

  it("keeps the key where no issue is shown", () => {
    render(<SessionRowBody row={named} />);
    expect(screen.getByText("CRT-733 Refuse late orders")).toBeTruthy();
  });
});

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

describe("a swarm coordinator's row", () => {
  const coordinator = (status?: string) => ({ ...row, swarm: { coordinator: true, status } }) as unknown as SessionRow;

  it("shows the swarm and that a member needs input", () => {
    render(<SessionRowBody row={coordinator("needsInput")} />);
    expect(screen.getByRole("img", { name: "Swarm" })).toBeInTheDocument();
    expect(screen.getByText("A member needs input")).toBeInTheDocument();
  });

  it("says a stopped swarm is stopped", () => {
    render(<SessionRowBody row={coordinator("stopped")} />);
    expect(screen.getByText("Stopped")).toBeInTheDocument();
  });

  it("shows nothing of the swarm on a member's row", () => {
    render(<SessionRowBody row={{ ...row, swarm: { coordinator: false } } as unknown as SessionRow} />);
    expect(screen.queryByRole("img", { name: "Swarm" })).toBeNull();
  });
});

describe("work running in the background", () => {
  it("shows its icon beside the time", () => {
    render(<SessionRowBody row={{ ...row, background: "terminal" } as unknown as SessionRow} />);
    expect(screen.getByRole("img", { name: "Running in the background" })).toHaveAttribute("aria-label");
    expect(screen.getByRole("img", { name: "Running in the background" }).parentElement).toHaveAttribute(
      "data-tooltip",
      "Running in the background",
    );
  });
});
