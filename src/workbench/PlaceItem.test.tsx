import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { publishWorkPlaces, registerPlaceState, useWorkPlaces, type WorkPlace } from "./contributions";
import { PlaceHead, PlaceItem, PlaceRepositoryName } from "./PlaceItem";

const orders: WorkPlace = {
  id: "project",
  root: "/dev/orders",
  ref: "orders",
  title: "orders",
  branch: "main",
  task: null,
  isProject: true,
  order: 0,
};
const worktree = (id: string, ref: string, title: string, order: number): WorkPlace => ({
  id,
  root: `/dev/orders.worktrees/${ref}`,
  ref,
  title,
  branch: `fix/${ref}`,
  task: Number(id.split(":")[1]),
  isProject: false,
  order,
});
const late = worktree("task:52", "CRT-733", "Refuse orders after closing", 1);
const menuPhotos = worktree("task:45", "CRT-741", "Photo menu", 2);
const all = [menuPhotos, orders, late];

const publish = (tab: string | null, places: readonly WorkPlace[] = all, factory = true) =>
  act(() => publishWorkPlaces({ factory, tab, places }));
const button = () => screen.getByRole("button");
const menu = () => screen.getByRole("menu", { name: "Where Build and Run work" });
const rows = () => within(menu()).getAllByRole("menuitemradio");
const saved = useProject.getState();

beforeEach(() => {
  localStorage.clear();
  useProject.setState({ project: { root: "/dev/orders", name: "orders" } as ProjectInfo });
});
afterEach(() => {
  act(() => {
    publishWorkPlaces({ factory: false, tab: null, places: [] });
    useProject.setState(saved);
  });
});

it("follows the tab", () => {
  publish("task:52");
  render(<PlaceItem />);
  expect(button()).toHaveAccessibleName("Build and run in CRT-733 Refuse orders after closing, as the tab");
  expect(button()).toHaveTextContent("CRT-733");
  publish("project");
  expect(button()).toHaveAccessibleName("Build and run in orders itself, on main, as the tab");
  expect(button().textContent).toBe("");
});

it("stays in the place that is chosen, and follows again", async () => {
  publish("task:52");
  render(<PlaceItem />);
  await userEvent.click(button());
  expect(rows().map((r) => r.textContent)).toEqual([
    "Follow the Tabnow CRT-733",
    "orders",
    "CRT-733Refuse orders after closing",
    "CRT-741Photo menu",
  ]);
  expect(rows().map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false", "false"]);
  expect(rows()[3]).toHaveAttribute("title", "orders.worktrees/CRT-741, on fix/CRT-741");
  expect(rows()[1]).toHaveAttribute("title", "orders, on main");
  await userEvent.click(rows()[3]!);
  expect(screen.queryByRole("menu")).toBeNull();
  expect(button()).toHaveFocus();
  expect(button()).toHaveAccessibleName("Build and run in CRT-741 Photo menu, kept");
  publish("project");
  expect(button()).toHaveTextContent("CRT-741");

  await userEvent.click(button());
  expect(rows()[3]).toHaveAttribute("aria-checked", "true");
  expect(rows()[3]).toHaveFocus();
  await userEvent.click(rows()[0]!);
  expect(button()).toHaveAccessibleName("Build and run in orders itself, on main, as the tab");
});

it("follows the tab when the worktree of the kept place is gone", async () => {
  publish("task:52");
  render(<PlaceItem />);
  await userEvent.click(button());
  await userEvent.click(rows()[3]!);
  expect(useWorkPlaces.getState().kept).toBe("task:45");
  publish("task:52", [orders, late]);
  expect(button()).toHaveAccessibleName("Build and run in CRT-733 Refuse orders after closing, as the tab");
});

it("works from the keyboard", async () => {
  publish("task:52");
  render(<PlaceItem />);
  button().focus();
  await userEvent.keyboard("{Enter}");
  expect(rows()[0]).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  expect(rows()[3]).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  expect(rows()[1]).toHaveFocus();
  await userEvent.keyboard("{End}");
  expect(rows()[3]).toHaveFocus();
  await userEvent.keyboard("{Home}");
  expect(rows()[0]).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(button()).toHaveFocus();
  await userEvent.keyboard("{Enter}{ArrowDown}{Enter}");
  expect(useWorkPlaces.getState().kept).toBe("project");
  expect(button()).toHaveAccessibleName("Build and run in orders itself, on main, kept");
  // The pin alone would not say of what.
  expect(button()).toHaveTextContent("orders");
});

it("moves the one highlight with the pointer", () => {
  publish("task:52");
  render(<PlaceItem />);
  fireEvent.click(button());
  fireEvent.pointerMove(rows()[2]!);
  expect(rows()[2]).toHaveFocus();
});

it("says what is going on in each place", () => {
  const off = registerPlaceState({
    read: (root) => (root === menuPhotos.root ? { text: "2 errors", tone: "danger" } : null),
    subscribe: () => () => {},
    rank: 0,
  });
  publish("task:52");
  render(<PlaceItem />);
  fireEvent.click(button());
  expect(rows()[3]).toHaveTextContent("2 errors");
  expect(rows()[2]).not.toHaveTextContent("2 errors");
  off();
});

it("is not there without a factory", () => {
  publish(null, [], false);
  const { container } = render(<PlaceItem />);
  expect(container).toBeEmptyDOMElement();
});

it("names the folder at the top of a menu about a place", () => {
  render(
    <>
      <PlaceHead place={late} note="Not here." />
      <PlaceHead place={orders} />
    </>,
  );
  expect(screen.getByText("In orders.worktrees/CRT-733")).toBeInTheDocument();
  expect(screen.getByText("Not here.")).toBeInTheDocument();
  expect(screen.getByText("In orders")).toBeInTheDocument();
});

describe("in a factory that works in several repositories", () => {
  const home = { ...orders, repository: { id: "home", name: "orders", root: "/dev/orders", home: true } };
  const at = (name: string, id: string, ref: string, title: string, order: number): WorkPlace => ({
    ...worktree(id, ref, title, order),
    root: `/dev/${name}.worktrees/${ref}`,
    repository: { id: name, name, root: `/dev/${name}`, home: false },
  });
  const refund = at("payments", "task:58", "CRT-840", "Right currency on refund receipts", 1);
  const kitchen = at("kitchen-screen", "task:64", "CRT-851", "Bigger type on the kitchen list", 2);

  it("lists the places under their repository, home first, and walks them in that order", async () => {
    publish("task:58", [refund, late, kitchen, home]);
    render(<PlaceItem />);
    expect(button()).toHaveAccessibleName(
      "Build and run in payments, CRT-840 Right currency on refund receipts, as the tab",
    );
    // The bar has the repository beside the project's name.
    expect(button()).toHaveTextContent(/^CRT-840$/);
    await userEvent.click(button());
    const groups = [...menu().querySelectorAll("[data-place-group]")];
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["orders", "kitchen-screen", "payments"]);
    expect(rows().map((r) => r.textContent)).toEqual([
      "Follow the Tabnow payments, CRT-840",
      "main, your own checkout",
      "CRT-733Refuse orders after closing",
      "CRT-851Bigger type on the kitchen list",
      "CRT-840Right currency on refund receipts",
    ]);
    expect(rows()[4]).toHaveAttribute("title", "payments.worktrees/CRT-840, on fix/CRT-840");
    await userEvent.keyboard("{End}");
    expect(rows()[4]).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(useWorkPlaces.getState().kept).toBe("task:58");
  });

  it("has no heads while every place is in home", async () => {
    publish("task:52", [home, late]);
    render(<PlaceItem />);
    await userEvent.click(button());
    expect(menu().querySelector("[data-place-group]")).toBeNull();
    expect(rows()[1]).toHaveTextContent(/^orders$/);
  });

  it("names the repository beside the project, and which folder of it", () => {
    publish("task:58", [home, refund]);
    const { container } = render(<PlaceRepositoryName />);
    const mark = container.querySelector("[data-place-repository]")!;
    expect(mark).toHaveTextContent(/^payments$/);
    expect(mark).toHaveAttribute(
      "data-tooltip",
      "You are in payments.worktrees/CRT-840. The window is still orders",
    );
    publish("project", [home, refund]);
    expect(container).toBeEmptyDOMElement();
    // A worktree of home is home.
    publish("task:52", [home, late]);
    expect(container).toBeEmptyDOMElement();
  });
});
