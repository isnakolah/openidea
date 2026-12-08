import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The script Claude's browser tools run (`ide-browser/src/js/dom.js`), driven as the native side
 * drives it: each call is a function body (`scripts.rs`) run by `callAsyncJavaScript` in a content
 * world. A world is modelled as a vm context: its own global object over the shared DOM.
 */
const DOM = readFileSync(resolvePath(import.meta.dirname, "../../../crates/ide-browser/src/js/dom.js"), "utf8");

type World = vm.Context;

/** `drawing: false` is a hidden page: WebKit runs no animation frames for it. */
function newWorld({ drawing = true } = {}): World {
  return vm.createContext({
    window,
    document,
    location: window.location,
    setTimeout,
    getComputedStyle: (el: Element) => window.getComputedStyle(el),
    requestAnimationFrame: (cb: () => void) => (drawing ? setTimeout(cb, 0) : 0),
    getSelection: () => window.getSelection(),
    Event: window.Event,
    InputEvent: window.InputEvent,
  });
}

async function run(world: World, call: string): Promise<Record<string, unknown>> {
  const body = `${DOM}\nreturn ${call};`;
  const json = (await vm.runInContext(`(async () => {${body}\n})()`, world)) as string;
  return JSON.parse(json) as Record<string, unknown>;
}

interface Item {
  ref: string;
  role: string;
  name: string;
}

async function read(world: World): Promise<Item[]> {
  return (await run(world, "__openidea.read()")).elements as Item[];
}

const refFor = (items: Item[], role: string, name: string) =>
  items.find((i) => i.role === role && i.name === name)?.ref;

const resolveRef = (world: World, ref: string) => run(world, `await __openidea.resolve(${JSON.stringify(ref)}, true)`);

describe("browser DOM script refs", () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(
      () => [{ width: 100, height: 20 }] as unknown as DOMRectList,
    );
    Element.prototype.scrollIntoView = () => {};
    document.elementFromPoint = () => null;
    document.body.innerHTML = `
      <h1>Static page</h1>
      <button onclick="document.querySelector('h1').textContent = 'Clicked'">Press me</button>
      <input type="text" placeholder="Your name">`;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("resolves a ref from read in later calls of the same world", async () => {
    const world = newWorld();
    const items = await read(world);
    const button = refFor(items, "button", "Press me")!;
    const field = refFor(items, "textbox", "Your name")!;
    expect(button).toMatch(/^e\d+$/);

    expect(await resolveRef(world, button)).toMatchObject({ ok: true, tag: "button", name: "Press me" });
    expect(await run(world, `__openidea.type(${JSON.stringify(field)}, "Amina")`)).toEqual({ ok: true });
    expect(document.querySelector("input")!.value).toBe("Amina");
    expect(await read(world)).toEqual(items.map((i) => (i.ref === field ? { ...i, value: "Amina" } : i)));
  });

  it("loses every ref in a fresh world, so the native side must keep one world per view", async () => {
    // The bug: each call got a new WKContentWorld; a re-read listed the same refs, but none resolved.
    const first = await read(newWorld());
    const button = refFor(first, "button", "Press me")!;
    const second = newWorld();
    expect(await resolveRef(second, button)).toEqual({ ok: false, error: "stale" });
    expect(await read(second)).toEqual(first);
  });

  it("follows an element a framework re-rendered as an equal node", async () => {
    const world = newWorld();
    const button = refFor(await read(world), "button", "Press me")!;
    const old = document.querySelector("button")!;
    const fresh = document.createElement("button");
    fresh.textContent = "Press me";
    old.replaceWith(fresh);

    expect(await resolveRef(world, button)).toMatchObject({ ok: true, name: "Press me" });
    expect(refFor(await read(world), "button", "Press me")).toBe(button);
  });

  it("calls a ref stale when its element is gone or ambiguous", async () => {
    const world = newWorld();
    const items = await read(world);
    const button = refFor(items, "button", "Press me")!;
    const heading = refFor(items, "heading", "Static page")!;

    const old = document.querySelector("button")!;
    const twin = () => Object.assign(document.createElement("button"), { textContent: "Press me" });
    old.replaceWith(twin(), twin());
    expect(await resolveRef(world, button)).toEqual({ ok: false, error: "stale" });

    document.querySelector("h1")!.remove();
    expect(await resolveRef(world, heading)).toEqual({ ok: false, error: "stale" });
    expect(await resolveRef(world, "e999")).toEqual({ ok: false, error: "stale" });
  });

  it("resolves a ref on a hidden page, which draws no frames after the scroll", async () => {
    const world = newWorld({ drawing: false });
    const button = refFor(await read(world), "button", "Press me")!;
    expect(await resolveRef(world, button)).toMatchObject({ ok: true, name: "Press me" });
  });

  it("starts over after a navigation, which brings a new global object", async () => {
    const before = newWorld();
    const button = refFor(await read(before), "button", "Press me")!;
    document.body.innerHTML = `<h1>Another page</h1><a href="/x">Somewhere</a>`;
    const after = newWorld();
    expect(await resolveRef(after, button)).toEqual({ ok: false, error: "stale" });
  });
});
