import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TalkProps } from "@/workbench/contributions";
import { typeIn, textOf } from "../composerTesting";
import { emptyDraft } from "../composerModel";
import { updateComposer } from "../store";
import { Talk } from "./Talk";

vi.mock("../place/RecipientChoice", () => ({ RecipientChoice: () => null }));
vi.mock("../imageNormalize", async (load) => ({
  ...(await load<object>()),
  normalizeImageFile: async (file: File) => ({ name: file.name, mimeType: "image/png", data: "iVBORw0KGgo=" }),
}));

const send = vi.fn<TalkProps["send"]>();
const PEOPLE = [
  { name: "builder-1", detail: "Builder 1, builds one task at a time", icon: "role-builder" },
  { name: "tester", detail: "Tester, runs the checks", icon: "role-tester" },
];

function show(over: Partial<TalkProps> = {}) {
  render(
    <Talk
      id="lead"
      root="/p"
      lines={[]}
      working={null}
      placeholder="Message the Lead"
      off={null}
      send={send}
      {...over}
    />,
  );
  return screen.getByRole("textbox", { name: "Message" });
}

beforeEach(() => {
  updateComposer("talk:lead", emptyDraft());
  send.mockReset().mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("offers whom the message can name after an @, and writes the name", async () => {
  const box = show({ people: PEOPLE });
  typeIn(box, "@bui");
  const list = await screen.findByRole("listbox");
  const [builder] = within(list).getAllByRole("option");
  expect(builder).toHaveTextContent("@builder-1");
  expect(builder).toHaveTextContent("Builder 1, builds one task at a time");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(textOf(box).trim()).toBe("@builder-1");
});

it("keeps a picture beside the words, with a way to leave it out, and names none in them", async () => {
  const box = show();
  typeIn(box, "It looks like this");
  const file = new File(["x"], "late-order.png", { type: "image/png" });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => void fireEvent.change(input, { target: { files: [file] } }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove Image" })).toBeInTheDocument());
  expect(textOf(box)).toBe("It looks like this");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send" })));
  expect(send).toHaveBeenCalledWith({
    text: "It looks like this",
    files: [],
    images: [expect.objectContaining({ name: "late-order.png" })],
  });
});

/** The rule of `selector`, as the browser reads it. */
const rule = (file: string, selector: string) => {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, at]) =>
    at!.split(",").some((one) => one.trim() === selector),
  );
  expect(found.length, selector).toBeGreaterThan(0);
  return found.map(([, , body]) => body).join("\n");
};

it("keeps Send and + in the window however long the message is, and the talk in view over it", () => {
  const talk = "src/features/agents/talk/Talk.module.css";
  const composer = "src/features/agents/Composer.module.css";
  // The box has a share of the window; what is in it shrinks down to the text, which scrolls.
  expect(rule(talk, ".talk .area")).toMatch(/flex: none;[\s\S]*max-height: max\(44%, \d+px\);/);
  expect(rule(talk, ".talk .area .box.box")).toMatch(/flex: 0 1 auto;[\s\S]*min-height: 0;/);
  for (const part of [".fieldWrap", ".field"])
    expect(rule(composer, part)).toMatch(/flex-direction: column;[\s\S]*min-height: 0;/);
  expect(rule(composer, ".field :global(.cm-editor)")).toContain("min-height: 0;");
  expect(rule(composer, ".bar")).toContain("flex: none;");
  // No question and no message is drawn over the last lines said.
  expect(rule(talk, ".talk .streams")).toMatch(/min-height: 72px;[\s\S]*overflow: hidden;/);
  // The parts these rules are for carry their classes.
  const box = show();
  const [area, frame] = [box.closest('[class*="area"]'), box.closest('[class*="box"]')];
  expect(area).not.toBeNull();
  expect(area!.contains(frame)).toBe(true);
  expect(screen.getByRole("log").parentElement!.className).toContain("streams");
});

/** The conversation with a height and a length, and what says that its height is another one. */
function sized(over: Partial<TalkProps> = {}) {
  const watching = new Map<Element, () => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly said: () => void) {}
      observe(el: Element) {
        watching.set(el, () => this.said());
      }
      unobserve(el: Element) {
        watching.delete(el);
      }
      disconnect() {}
    },
  );
  const line = { id: "1", kind: "you", atMs: 1, text: "Go on", node: "Go on" } as TalkProps["lines"][number];
  show({ lines: [line], ...over });
  const log = screen.getByRole("log");
  let [height, top, length] = [400, 600, 1000];
  let moves = 0;
  Object.defineProperties(log, {
    scrollHeight: { get: () => length },
    clientHeight: { get: () => height },
    scrollTop: {
      get: () => top,
      set: (to: number) => {
        const next = Math.max(0, Math.min(to, length - height));
        if (next !== top) moves += 1;
        top = next;
      },
    },
  });
  return {
    log,
    /** The place is another one, and the browser says so. */
    scrollTo: (to: number) => {
      log.scrollTop = to;
      fireEvent.scroll(log);
    },
    moves: () => moves,
    isWatched: (el: Element) => watching.has(el),
    become: (to: number) => (height = to),
    told: () => act(() => watching.get(log)!()),
    /** Something appears under a line that is there already. */
    grow: (by: number) => {
      length += by;
      act(() => watching.get(log.querySelector("[data-line]")!)!());
    },
  };
}
const jump = () => screen.queryByRole("button", { name: "Jump to Latest" });

it("stays at its end when what is under it grows twice before the first scroll is told", () => {
  const { log, become, told } = sized();
  become(300);
  told();
  expect(log.scrollTop).toBe(700);
  // The browser tells the scroll of the first change after the second one.
  become(150);
  fireEvent.scroll(log);
  told();
  expect(log.scrollTop).toBe(850);
  expect(jump()).toBeNull();
});

it("lets go of its end when the reader scrolls up", () => {
  const { log, become, told } = sized();
  become(300);
  told();
  fireEvent.scroll(log);
  fireEvent.wheel(log, { deltaY: -500 });
  log.scrollTop = 200;
  fireEvent.scroll(log);
  expect(jump()).not.toBeNull();
  become(150);
  told();
  expect(log.scrollTop).toBe(200);
});

it("stays at its end when a line that is there already grows", () => {
  const { log, grow } = sized();
  grow(258);
  expect(log.scrollTop).toBe(858);
  expect(jump()).toBeNull();
});

it("moves nothing when a line grows while the reader is further up", () => {
  const { log, grow } = sized();
  fireEvent.scroll(log);
  fireEvent.wheel(log, { deltaY: -400 });
  log.scrollTop = 200;
  fireEvent.scroll(log);
  grow(258);
  expect(log.scrollTop).toBe(200);
});

it("lets go of a line that leaves", () => {
  const { log, isWatched } = sized();
  const line = log.querySelector("[data-line]")!;
  expect(isWatched(line)).toBe(true);
  cleanup();
  expect(isWatched(line)).toBe(false);
});

it("goes back to its end when a line over the message field goes and comes back in one frame", () => {
  const { log, scrollTo } = sized();
  fireEvent.scroll(log);
  // Without the line the end is 28 px higher; with it the height is as before, and nothing tells of it.
  scrollTo(572);
  expect(log.scrollTop).toBe(600);
  expect(jump()).toBeNull();
});

it.each<[string, (log: HTMLElement) => void]>([
  ["the wheel", (log) => fireEvent.wheel(log, { deltaY: -30 })],
  ["a key", (log) => fireEvent.keyDown(log, { key: "ArrowUp" })],
  ["a finger", (log) => fireEvent.touchMove(log)],
  [
    "the scroll bar",
    (log) => {
      fireEvent.pointerDown(log);
      fireEvent.blur(screen.getByRole("textbox", { name: "Message" }));
    },
  ],
])("stays where the reader put it a little over its end with %s", (_, move) => {
  const { log, scrollTo } = sized();
  fireEvent.scroll(log);
  move(log);
  scrollTo(570);
  expect(log.scrollTop).toBe(570);
});

it("takes a click in the text for no scroll of the reader's", () => {
  const { log, scrollTo } = sized();
  fireEvent.scroll(log);
  const line = log.querySelector("[data-line]")!;
  fireEvent.pointerDown(line);
  fireEvent.pointerUp(line);
  scrollTo(572);
  expect(log.scrollTop).toBe(600);
});

it("goes to its end once, and rests when that is told", () => {
  const { log, scrollTo, moves } = sized();
  fireEvent.scroll(log);
  scrollTo(572);
  expect(moves()).toBe(2);
  fireEvent.scroll(log);
  expect(moves()).toBe(2);
  expect(log.scrollTop).toBe(600);
});

it("moves nothing for the reader further up when a line over the field goes and comes back", () => {
  const { log, scrollTo } = sized();
  fireEvent.scroll(log);
  fireEvent.wheel(log, { deltaY: -400 });
  scrollTo(200);
  const now = performance.now();
  const later = vi.spyOn(performance, "now").mockReturnValue(now + 5000);
  fireEvent.scroll(log);
  later.mockRestore();
  expect(log.scrollTop).toBe(200);
  expect(jump()).not.toBeNull();
});

it("rests at the start of long news, and takes nobody back who has read on in it", () => {
  const { log, scrollTo } = sized({ news: { atMs: 5, node: "News" } });
  Object.defineProperty(log.querySelector("[data-news]")!, "offsetTop", { get: () => 300 });
  scrollTo(272);
  expect(log.scrollTop).toBe(300);
  scrollTo(500);
  expect(log.scrollTop).toBe(500);
});

it("leaves a longer way up alone, whoever went it, and shows the way back", () => {
  const { log, scrollTo } = sized();
  fireEvent.scroll(log);
  scrollTo(540);
  expect(log.scrollTop).toBe(540);
  expect(jump()).not.toBeNull();
});

it("goes back to its end over a longer way when the conversation did not move up", () => {
  const { log, become } = sized();
  fireEvent.scroll(log);
  become(340);
  fireEvent.scroll(log);
  expect(log.scrollTop).toBe(660);
  expect(jump()).toBeNull();
});
