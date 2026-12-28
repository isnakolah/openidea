/** jsdom lays nothing out: a test says where a thing is with `data-at="left top width height"`. */
import { vi } from "vitest";

export function layOut(html: string, css = ""): Element {
  document.head.innerHTML = css && `<style data-vite-dev-id="/repo/src/board/board.module.css">${css}</style>`;
  document.body.innerHTML = html;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [left = 0, top = 0, width = 100, height = 20] = (this.getAttribute("data-at") ?? "")
      .split(" ")
      .filter(Boolean)
      .map(Number);
    return new DOMRect(left, top, width, height);
  });
  return document.body.firstElementChild!;
}

/** jsdom has no `DOMRect`. */
if (!("DOMRect" in globalThis)) {
  vi.stubGlobal(
    "DOMRect",
    class {
      left: number;
      top: number;
      width: number;
      height: number;
      right: number;
      bottom: number;
      constructor(left: number, top: number, width: number, height: number) {
        this.left = left;
        this.top = top;
        this.width = width;
        this.height = height;
        this.right = left + width;
        this.bottom = top + height;
      }
    },
  );
}
