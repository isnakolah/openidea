import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDesign } from "./state";
import { CanvasWindow } from "./CanvasWindow";

const host = vi.hoisted(() => ({ design: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));

const start = { at: "spot", spot: "pay-place/checkout-b/usual" } as const;
const small = () => render(<CanvasWindow id="message:m" start={start} height={258} label="Design canvas" />);
const again = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Try Again" })));

beforeEach(() => useDesign.setState(useDesign.getInitialState(), true));
afterEach(cleanup);

it("says why the book could not be read, in place of the circle and of the box, and reads it again", async () => {
  let fail = (_: Error) => {};
  host.design.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
  const { container } = small();
  expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();

  await act(async () => fail(new Error("book.json is not JSON")));
  expect(screen.getByText("The design book could not be read")).toBeInTheDocument();
  expect(screen.getByText("book.json is not JSON")).toBeInTheDocument();
  expect(screen.queryByRole("status")).toBeNull();
  expect(container.querySelector("[style*=height]")).toBeNull();

  host.design.mockRejectedValueOnce(new Error("still not JSON"));
  await again();
  expect(screen.getByText("still not JSON")).toBeInTheDocument();

  host.design.mockResolvedValueOnce({ stamp: "", book: null });
  await again();
  expect(host.design).toHaveBeenCalledTimes(3);
  expect(screen.queryByText("The design book could not be read")).toBeNull();
});
