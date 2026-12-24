import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useGrow } from "./useGrow";

afterEach(() => vi.restoreAllMocks());

function Box({ text }: { text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useGrow(field, text);
  return <textarea ref={field} value={text} readOnly />;
}

it("is as high as its lines, then scrolls", () => {
  const LINE = 20;
  const lines = (el: Element) => (el as HTMLTextAreaElement).value.split("\n").length * LINE;
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return lines(this);
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return Number.parseInt(this.style.height) || LINE;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.clientHeight;
  });
  const { rerender } = render(<Box text="one" />);
  const { style } = screen.getByRole("textbox");
  expect([style.height, style.overflowY]).toEqual(["", "hidden"]);
  rerender(<Box text={"one\ntwo\nthree"} />);
  expect([style.height, style.overflowY]).toEqual(["60px", "hidden"]);
  rerender(<Box text={"line\n".repeat(20)} />);
  expect([style.height, style.overflowY]).toEqual(["160px", "auto"]);
  rerender(<Box text="one" />);
  expect([style.height, style.overflowY]).toEqual(["", "hidden"]);
});
