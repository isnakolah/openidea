import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FileLabel } from "./FileLabel";

it("opens the file at its line, and leaves what it stands on alone", () => {
  const open = vi.fn();
  const around = vi.fn();
  render(
    <div onClick={around}>
      <FileLabel path="src/Orders/OrderService.cs" line={57} onOpen={open} />
    </div>,
  );
  const link = screen.getByRole("button", { name: "OrderService.cs:57" });
  expect(link.dataset.tooltip).toBe("src/Orders/OrderService.cs");
  expect(link.querySelector("svg")).not.toBeNull();
  fireEvent.click(link);
  expect(open).toHaveBeenCalledOnce();
  expect(around).not.toHaveBeenCalled();
});

it("is plain text when there is nothing to open", () => {
  render(<FileLabel path="place-an-order.http" title="Its flow" />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("place-an-order.http").parentElement!.dataset.tooltip).toBe("Its flow");
});
