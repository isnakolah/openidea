import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inpageScript } from "./inpage-script.ts";
import {
  compounds,
  cutOut,
  editorNames,
  fontsOf,
  holdStill,
  iconsOf,
  linksOf,
  partOf,
  settle,
  sheetsOf,
  sizeOf,
  splitTop,
  step,
  tokensOf,
  unread,
  wholePixels,
  type Reader,
} from "./inpage.ts";
import { layOut } from "./page.testing.ts";

const SIZE = { width: 400, height: 300 };
const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** The drawing as elements, to ask questions about it. */
function drawn(html: string, css = "", keepIds = false) {
  const { html: text, pictures } = cutOut(layOut(html, css), { size: SIZE, keepIds });
  const box = document.createElement("div");
  box.innerHTML = text;
  expect(box.children).toHaveLength(1);
  return { text, pictures, root: box.firstElementChild as HTMLElement, box };
}

afterEach(() => vi.restoreAllMocks());

describe("cutting a drawing out", () => {
  it("keeps the text, the classes and the words for a screen reader, and gives the outer element its size", () => {
    const { root } = drawn(
      `<div class="board__bar" role="toolbar" aria-label="Board"><button class="Button__button">New Task</button></div>`,
    );
    expect(root.className).toBe("board__bar");
    expect(root.getAttribute("role")).toBe("toolbar");
    expect(root.getAttribute("aria-label")).toBe("Board");
    expect(root.querySelector(".Button__button")!.textContent).toBe("New Task");
    expect([root.style.width, root.style.height]).toEqual(["400px", "300px"]);
  });

  it("leaves out what is not shown", () => {
    const { root } = drawn(`<div>
      <p>Shown</p>
      <p style="display: none">Gone</p>
      <p style="position: absolute; visibility: hidden">Hidden</p>
      <b data-at="0 0 0 0">No size</b>
      <div style="position: absolute" data-kept-hidden>Behind</div>
      <div style="position: absolute; width: 199px" data-content-width></div>
      <i aria-live="polite" data-at="0 0 1 1">Said aloud</i>
      <script>1</script>
    </div>`);
    expect(root.textContent!.replace(/\s+/g, " ").trim()).toBe("Shown");
    expect(root.querySelector("script, [style*='199px']")).toBeNull();
  });

  it("comes out the same whatever was drawn before it", () => {
    const { root } = drawn(`<div><input type="radio" name="_r_2f_"><input type="radio" name="_r_2f_">
      <input type="radio" name="_r_3a_"><input type="radio" name="size">
      <div class="cm-cursorLayer" style="z-index: 150; animation-name: cm-blink2; animation-duration: 1200ms"></div></div>`);
    expect([...root.querySelectorAll("input")].map((one) => one.name)).toEqual([
      "choice-1",
      "choice-1",
      "choice-2",
      "size",
    ]);
    expect(root.querySelector("[style*='z-index']")!.getAttribute("style")).not.toContain("cm-blink");
  });

  it("keeps the place of a hidden thing that others stand beside", () => {
    const { root } = drawn(`<div><b style="visibility: hidden">Wide</b><b>Shown</b></div>`);
    expect(root.querySelectorAll("b")).toHaveLength(2);
  });

  it("keeps an element without a size when something in it is seen", () => {
    const { root } = drawn(
      `<div><div class="holder" data-at="0 0 0 0"><b style="position: absolute">Seen</b></div></div>`,
    );
    expect(root.querySelector(".holder b")!.textContent).toBe("Seen");
  });

  it("puts one empty element in the place of rows far outside a scrolled box", () => {
    const rows = Array.from({ length: 50 }, (_, i) => `<p data-at="0 ${i * 20} 100 20">Row ${i}</p>`).join("");
    const { root } = drawn(`<div data-at="0 0 400 100" style="overflow: auto">${rows}</div>`);
    const shown = [...root.querySelectorAll("p")].map((row) => row.textContent);
    // 100 high and 200 beyond: the last row that is near starts at 300.
    expect(shown.at(-1)).toBe("Row 15");
    const spacer = root.lastElementChild as HTMLElement;
    expect(spacer.textContent).toBe("");
    expect(spacer.style.height).toBe(`${34 * 20}px`);
    expect(root.style.overflow).toBe("hidden");
  });

  it("moves the content of a scrolled box up instead of scrolling it", () => {
    const root = layOut(
      `<div data-at="0 0 400 100" style="overflow: auto"><p style="margin-top: 10px">One</p><p>Two</p></div>`,
    );
    root.scrollTop = 48;
    const { html } = cutOut(root, { size: SIZE, keepIds: false });
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector("p")!.style.marginTop).toBe("-38px");
    expect(box.querySelectorAll("p")[1]!.getAttribute("style")).toBeNull();
    // The page is as it was.
    expect(root.querySelector("p")!.style.marginTop).toBe("10px");
  });

  it("writes what somebody filled in as attributes", () => {
    const page = layOut(`<form><input value="old"><input type="checkbox"><textarea>old</textarea>
      <select><option>One</option><option>Two</option></select></form>`);
    page.querySelector("input")!.value = "ORD-123";
    page.querySelector<HTMLInputElement>("[type=checkbox]")!.checked = true;
    page.querySelector("textarea")!.value = "Two orders";
    page.querySelector("select")!.value = "Two";
    const { html } = cutOut(page, { size: SIZE, keepIds: false });
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector("input")!.getAttribute("value")).toBe("ORD-123");
    expect(box.querySelector("[type=checkbox]")!.hasAttribute("checked")).toBe(true);
    expect(box.querySelector("textarea")!.textContent).toBe("Two orders");
    expect([...box.querySelectorAll("option")].map((option) => option.hasAttribute("selected"))).toEqual([false, true]);
  });

  it("takes handlers, addresses and what only says how a thing behaves away", () => {
    const { root } = drawn(`<div onclick="go()"><a href="https://example.com/orders" target="_blank">Orders</a>
      <p contenteditable="true" tabindex="0" spellcheck="false" data-testid="note">Note</p></div>`);
    expect(root.hasAttribute("onclick")).toBe(false);
    expect(root.querySelector("a")!.outerHTML).toBe(`<a href="#">Orders</a>`);
    expect(root.querySelector("p")!.outerHTML).toBe("<p>Note</p>");
  });

  it("keeps the data attributes a sheet asks for, and data-keep", () => {
    const { root } = drawn(
      `<div data-open="" data-task="52"><pre data-keep="">a</pre></div>`,
      `.x[data-open] { color: red; }`,
    );
    expect(root.hasAttribute("data-open")).toBe(true);
    expect(root.hasAttribute("data-task")).toBe(false);
    expect(root.querySelector("pre")!.hasAttribute("data-keep")).toBe(true);
  });

  it.each([
    ["pre", `<p class="x" style="white-space: pre">a  b</p>`],
    ["pre-wrap", `<p class="x" style="white-space: pre-wrap">a  b</p>`],
    ["pre-line", `<p class="x" style="white-space: pre-line">a\nb</p>`],
    ["break-spaces", `<p class="x" style="white-space: break-spaces">a  b</p>`],
    ["<pre>", `<pre class="x">a  b</pre>`],
    ["<textarea>", `<textarea class="x">a  b</textarea>`],
    ["a line of the editor", `<div class="cm-content"><div class="x cm-line">  <span>if</span> (a)</div></div>`],
    ["a row of a terminal", `<div class="xterm-rows"><div class="x"><span>$ </span><span>ls</span></div></div>`],
    ["inline elements that touch", `<p class="x"><b>ORD</b><b>-123</b></p>`],
  ])("says that white space matters: %s", (_, html) => {
    const { root } = drawn(`<div>${html}<p class="plain">a <b>b</b> <b>c</b></p></div>`);
    expect(root.querySelector(".x")!.hasAttribute("data-keep")).toBe(true);
    expect(root.querySelector(".plain")!.hasAttribute("data-keep")).toBe(false);
    expect(root.hasAttribute("data-keep")).toBe(false);
  });

  it("takes made-up ids away with what points to them, and keeps them when asked", () => {
    const html = `<div><label for="r1" id=":r2:">Name</label><input id="r1" aria-labelledby=":r2:"></div>`;
    expect(drawn(html).text).not.toMatch(/r1|r2|labelledby|for=/);
    const kept = drawn(html, "", true).root;
    expect(kept.querySelector("label")!.getAttribute("for")).toBe("r1");
    expect(kept.querySelector("input")!.id).toBe("r1");
  });

  it("rounds inline numbers, except those smaller than a pixel", () => {
    expect(wholePixels("width: 120.4px; top: -3.6px; border: 0.5px")).toBe("width: 120px; top: -4px; border: 0.5px");
  });

  it("keeps a border that is written with a token, as it was written", () => {
    const border = "border: 1px solid var(--line); border-left: 0";
    const page = layOut(`<div><p style="${border}">Card</p></div>`);
    // What a browser answers for such a border: nothing for the sides that need the token.
    vi.spyOn(page.querySelector("p")!.style, "cssText", "get").mockReturnValue("border-left: 0px");
    expect(cutOut(page, { size: SIZE, keepIds: false }).html).toContain(`style="${border}`);
  });

  it("notes the state a rule asks for", () => {
    const page = layOut(`<div><button class="b">Save</button></div>`, `.b:focus { outline: 1px solid blue; }`);
    page.querySelector("button")!.focus();
    const { html } = cutOut(page, { size: SIZE, keepIds: false });
    expect(html).toContain(`data-shown="focus"`);
    page.querySelector("button")!.blur();
    expect(cutOut(page, { size: SIZE, keepIds: false }).html).not.toContain("data-shown");
  });

  it("brings the parent along that a rule needs, without a box", () => {
    const page = layOut(
      `<section class="board other" data-wide=""><div class="lane"><b class="card">Card</b></div></section>`,
      `.board .card { color: red; } .other { color: blue; }`,
    );
    const { html } = cutOut(page.querySelector(".lane")!, { size: SIZE, keepIds: false });
    expect(html).toMatch(/^<div class="board" style="display: ?contents;?"><div class="lane"/);
  });

  it("writes on the outer element what it had from outside", () => {
    const page = layOut(`<section style="color: rgb(255, 0, 0)"><div class="card">Card</div></section>`);
    const { html } = cutOut(page.querySelector(".card")!, { size: SIZE, keepIds: false });
    expect(html).toContain("color:rgb(255, 0, 0)");
  });

  it("writes the colour it stands on, unless that is the page's", () => {
    const css = "body { background-color: rgb(1, 1, 1); } .box { background-color: rgb(2, 2, 2); }";
    const on = (html: string) => cutOut(layOut(html, css).querySelector(".card")!, { size: SIZE, keepIds: false }).html;
    expect(on(`<div class="box"><p class="card">Card</p></div>`)).toContain("background-color:rgb(2, 2, 2)");
    expect(on(`<div><p class="card">Card</p></div>`)).not.toContain("background-color");
  });
});

describe("pictures and icons", () => {
  it("writes a picture by the name of its content", () => {
    const html = `<div><img alt="" src="data:image/png;base64,${DOT}"><i style="background-image: url(data:image/png;base64,${DOT})">i</i></div>`;
    const { root, pictures } = drawn(html);
    expect(pictures).toHaveLength(1);
    expect(pictures[0]!.base64).toBe(DOT);
    expect(pictures[0]!.name).toMatch(/^[0-9a-f]{12}\.png$/);
    expect(root.querySelector("img")!.getAttribute("src")).toBe(`book:pictures/${pictures[0]!.name}`);
    expect(root.innerHTML).toContain(`book:pictures/${pictures[0]!.name}`);
    expect(root.innerHTML).not.toContain("data:");
  });

  it("takes no picture from another address", () => {
    const { root, pictures } = drawn(`<div><img alt="Noor" src="https://example.com/noor.png"></div>`);
    expect(pictures).toEqual([]);
    expect(root.querySelector("img")!.hasAttribute("src")).toBe(false);
  });

  it("writes an icon as its name and gives its drawing apart", () => {
    const icon = `<svg class="icons__icon" data-icon="add" width="16" height="16" viewBox="0 0 16 16" fill="none"><g class="icons__light"><path d="M1"></path></g><g class="icons__dark"><path d="M2"></path></g></svg>`;
    const { root } = drawn(`<button>${icon}New</button>`);
    expect(root.querySelector("svg")!.outerHTML).toBe(
      `<svg class="icons__icon" width="16" height="16" data-icon="add"></svg>`,
    );
    expect(iconsOf(layOut(`<p>${icon}${icon}</p>`))).toEqual([
      { name: "add", svg: `<svg data-icon="add" viewBox="0 0 16 16"><g fill="none"><path d="M2"></path></g></svg>` },
    ]);
  });

  it("calls the larger drawing of an icon by its size", () => {
    const page = layOut(`<p><svg data-icon="git" viewBox="0 0 20 20"></svg></p>`);
    expect(iconsOf(page).map((icon) => icon.name)).toEqual(["git@20"]);
    expect(cutOut(page, { size: SIZE, keepIds: false }).html).toContain(`data-icon="git@20"`);
  });

  it("keeps a picture and a text that stand inside a drawing", () => {
    const { root, pictures } = drawn(
      `<div><svg><image href="data:image/png;base64,${DOT}"></image><image href="book:pictures/aa.png"></image><image href="https://example.com/a.png"></image><foreignObject><p onclick="x()">Note</p></foreignObject></svg></div>`,
    );
    expect([...root.querySelectorAll("image")].map((one) => one.getAttribute("href"))).toEqual([
      `book:pictures/${pictures[0]!.name}`,
      "book:pictures/aa.png",
    ]);
    expect(root.querySelector("p")!.outerHTML).toBe("<p>Note</p>");
  });

  it("keeps any other drawing, with ids that are the same each time", () => {
    const { root } = drawn(
      `<div><svg viewBox="0 0 8 8"><defs><linearGradient id=":r7:"></linearGradient></defs><rect fill="url(#:r7:)" width="8"></rect></svg></div>`,
    );
    expect(root.querySelector("linearGradient, lineargradient")!.id).toBe("s1");
    expect(root.querySelector("rect")!.getAttribute("fill")).toBe("url(#s1)");
  });
});

describe("sheets", () => {
  it("writes one selector and one declaration per line, under the file Vite names", async () => {
    layOut(
      "<p></p>",
      `.board__bar, .board__lane { display: flex; color: red } @media (min-width: 10px) { .board__bar { color: blue } }`,
    );
    const [sheet] = await sheetsOf();
    expect(sheet!.source).toBe("/repo/src/board/board.module.css");
    expect(sheet!.css).toBe(
      `.board__bar,\n.board__lane {\n  display: flex;\n  color: red;\n}\n@media (min-width: 10px) {\n  .board__bar {\n    color: blue;\n  }\n}\n`,
    );
  });

  it("keeps what the browser forgets when it writes a rule itself", async () => {
    layOut(
      "<p></p>",
      `/* Card: "wide" */ .card { border: 1px solid var(--line); border-left: 0; content: "a;  }"; background: url("data:font/x;a") }
       .none { } @import "x.css"; .card { &:hover { color: red } }`,
    );
    expect((await sheetsOf())[0]!.css).toBe(
      `.card {\n  border: 1px solid var(--line);\n  border-left: 0;\n  content: "a;  }";\n  background: url("data:font/x;a");\n}\n` +
        `.card {\n  &:hover {\n    color: red;\n  }\n}\n`,
    );
  });

  it("leaves out what the capture put in the page", async () => {
    layOut("<p></p>");
    document.head.innerHTML = `<style data-capture>p { color: red }</style>`;
    expect(await sheetsOf()).toEqual([]);
  });

  it("hands over the pictures the editor's sheet names", async () => {
    layOut("<p></p>");
    document.head.innerHTML = `<style>.cm-lint { background: url(data:image/png;base64,${DOT}) }</style>`;
    const [editor] = await sheetsOf();
    expect(editor!.pictures).toHaveLength(1);
    expect(editor!.css).toContain(`url(book:pictures/${editor!.pictures[0]!.name})`);
  });

  it("calls the editor's classes after their rules, whatever number they got", async () => {
    const named = (number: string) => {
      layOut(`<div class="${number} cm-editor">x</div>`);
      document.head.innerHTML = `<style>.${number} .cm-line { color: red }</style>`;
      return editorNames().get(number)!;
    };
    const first = named("ͼ1");
    expect(first).toMatch(/^cm__[0-9a-f]{6}$/);
    expect(named("ͼ7")).toBe(first);
    expect(cutOut(document.body.firstElementChild!, { size: SIZE, keepIds: false }).html).toContain(
      `class="${first} cm-editor"`,
    );
    expect(await sheetsOf()).toMatchObject([{ source: "editor", css: `.${first} .cm-line {\n  color: red;\n}\n` }]);
  });

  it("calls the editor's own three classes the same, whatever was added to them", () => {
    layOut("<p></p>");
    const core = `.ͼ1 .cm-scroller { display: flex !important; align-items: flex-start !important }
      .ͼ2 .cm-content { caret-color: black } .ͼ3 .cm-content { caret-color: white } .ͼ4 .cm-content { color: red }`;
    const named = (more: string) => {
      document.head.innerHTML = `<style>${core}${more}</style>`;
      return editorNames();
    };
    const first = named("");
    expect(["ͼ1", "ͼ2", "ͼ3"].map((name) => first.get(name))).toEqual(["cm__base", "cm__light", "cm__dark"]);
    expect(first.get("ͼ4")).toMatch(/^cm__[0-9a-f]{6}$/);
    expect(named(".ͼ1 .cm-blame { left: 0 } .ͼ3 .cm-blame { color: red }")).toEqual(first);
  });

  it("reads the tokens that are asked for", () => {
    layOut("<p></p>");
    document.documentElement.style.setProperty("--accent", "blue");
    expect(tokensOf(["--accent", "--nothing"])).toEqual({ "--accent": "blue" });
    document.documentElement.removeAttribute("style");
  });

  it("splits selectors outside brackets and quotes", () => {
    expect(splitTop(`:is(a, b), [title="x, y"], c`, ",")).toEqual([":is(a, b)", `[title="x, y"]`, "c"]);
    expect(compounds(`.a > .b:hover::before + [data-x="p > q"] c`)).toEqual([
      ".a",
      ".b:hover",
      `[data-x="p > q"]`,
      "c",
    ]);
  });
});

describe("waiting until a page stands still", () => {
  it("waits while the page changes", async () => {
    layOut("<p>1</p>");
    let changes = 0;
    const timer = setInterval(() => {
      document.body.firstElementChild!.textContent = String(++changes);
      if (changes === 5) clearInterval(timer);
    }, 5);
    await settle();
    expect(changes).toBe(5);
  });

  it("gives up by saying what keeps changing", async () => {
    layOut(`<p class="clock">1</p>`);
    let n = 0;
    const timer = setInterval(() => (document.body.firstElementChild!.textContent = String(++n)), 1);
    await expect(settle({ most: 120 })).rejects.toThrow(/does not stand still.*clock/);
    clearInterval(timer);
  });

  it("says which spinner is still there, unless nobody asked", async () => {
    layOut(`<p class="wait" aria-busy="true">Loading</p>`);
    expect(await settle()).toBe(`<p class="wait">`);
    const before = performance.now();
    await settle({ loading: true });
    expect(performance.now() - before).toBeLessThan(1500);
  });
});

it("goes into a page as one script with everything it exports", () => {
  layOut("<p>Hello</p>");
  // oxlint-disable-next-line no-new-func -- this is how a page runs it
  new Function(inpageScript())();
  expect(Object.keys(window.inpage)).toEqual(
    expect.arrayContaining(["settle", "cutOut", "sheetsOf", "iconsOf", "tokensOf"]),
  );
  expect(window.inpage.cutOut(document.body.firstElementChild!, { size: SIZE, keepIds: false }).html).toContain(
    "Hello",
  );
});

/** `dom.js` for a page of the test: what it would read, by hand. */
function readerOf(
  all: { el: Element; role: string; name: string; disabled?: boolean; coveredBy?: string; secret?: boolean }[],
): Reader {
  const at = (ref: string) => all[Number(ref.slice(1))]!;
  return {
    read: () =>
      JSON.stringify({
        elements: all
          .filter(({ el }) => el.isConnected)
          .map(({ el, role, name }) => ({ ref: `e${all.findIndex((one) => one.el === el)}`, role, name })),
      }),
    resolve: async (ref) => {
      const { el, role, disabled = false, coveredBy = null } = at(ref);
      const { left: x, top: y, width, height } = el.getBoundingClientRect();
      return JSON.stringify({ ok: true, rect: { x, y, width, height }, tag: el.localName, role, disabled, coveredBy });
    },
    type: (ref, text) => {
      const { el, secret } = at(ref);
      if (secret) return JSON.stringify({ ok: false, error: "secret" });
      (el as HTMLInputElement).value = text;
      return JSON.stringify({ ok: true });
    },
  };
}

const buttons = () => {
  layOut(
    `<div><button data-at="0 0 80 20">Open</button><button data-at="0 30 80 20">Open</button><button data-at="0 60 80 20">Refund ORD-123</button></div>`,
  );
  const all = [...document.querySelectorAll("button")];
  const clicked = vi.fn();
  all.forEach((el, i) => el.addEventListener("click", () => clicked(i)));
  return { clicked, reader: readerOf(all.map((el) => ({ el, role: "button", name: el.textContent! }))) };
};

describe("a step", () => {
  // jsdom takes no window of vitest as the `view` of an event.
  beforeEach(() => void vi.spyOn(document, "defaultView", "get").mockReturnValue(null));
  afterEach(() => vi.restoreAllMocks());

  it("clicks the thing with that role and name, as a mouse would", async () => {
    const { clicked, reader } = buttons();
    const seen: string[] = [];
    for (const name of ["pointerdown", "mousedown", "mouseup", "click"])
      document.addEventListener(name, (e) => seen.push(e.type), { once: true });
    await step({ do: "click", role: "button", name: "Refund ORD-123" }, reader);
    expect(clicked).toHaveBeenCalledExactlyOnceWith(2);
    expect(seen).toEqual(["pointerdown", "mousedown", "mouseup", "click"]);
    expect(document.activeElement!.textContent).toBe("Refund ORD-123");
  });

  it("wants to know which of two with the same name", async () => {
    const { clicked, reader } = buttons();
    await expect(step({ do: "click", role: "button", name: "Open" }, reader)).rejects.toThrow(
      "There are 2 of button “Open”: say which with nth",
    );
    expect(clicked).not.toHaveBeenCalled();
    await step({ do: "click", role: "button", name: "Open", nth: 2 }, reader);
    expect(clicked).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("names what comes closest when nothing is called that", async () => {
    const { reader } = buttons();
    await expect(step({ do: "click", role: "button", name: "Refund ORD-124" }, reader, { most: 0 })).rejects.toThrow(
      "No button “Refund ORD-124”. Closest: button “Refund ORD-123”",
    );
  });

  it("waits for something that comes later", async () => {
    const el = layOut(`<div><dialog open data-at="0 0 300 200">Refund an order</dialog></div>`).firstElementChild!;
    const parent = el.parentElement!;
    el.remove();
    setTimeout(() => parent.append(el), 150);
    await step(
      { do: "wait", role: "dialog", name: "Refund an order" },
      readerOf([{ el, role: "dialog", name: "Refund an order" }]),
    );
    expect(el.isConnected).toBe(true);
  });

  it("fills a field and says so to the page, but never a password", async () => {
    layOut(`<form><input data-at="0 0 100 20"><input type="password" data-at="0 30 100 20"></form>`);
    const [name, password] = [...document.querySelectorAll("input")];
    const reader = readerOf([
      { el: name!, role: "textbox", name: "Name" },
      { el: password!, role: "textbox", name: "Password", secret: true },
    ]);
    const changed = vi.fn();
    name!.addEventListener("change", changed);
    await step({ do: "fill", role: "textbox", name: "Name", text: "Noor Bakr" }, reader);
    expect(name!.value).toBe("Noor Bakr");
    expect(changed).toHaveBeenCalledOnce();
    await expect(step({ do: "fill", role: "textbox", name: "Password", text: "x" }, reader)).rejects.toThrow(
      "a capture never fills those",
    );
    expect(password!.value).toBe("");
  });

  it("does not press what is off or behind something", async () => {
    const el = layOut(`<button data-at="0 0 80 20">Pay</button>`);
    const clicked = vi.fn();
    el.addEventListener("click", clicked);
    const pay = { do: "click", role: "button", name: "Pay" } as const;
    await expect(step(pay, readerOf([{ el, role: "button", name: "Pay", disabled: true }]))).rejects.toThrow(
      "button “Pay” is off",
    );
    await expect(
      step(pay, readerOf([{ el, role: "button", name: "Pay", coveredBy: 'dialog "Cookies"' }])),
    ).rejects.toThrow('is behind dialog "Cookies"');
    expect(clicked).not.toHaveBeenCalled();
  });

  it("presses a key with those held", async () => {
    layOut(`<input>`);
    const input = document.querySelector("input")!;
    input.focus();
    const keys = vi.fn();
    input.addEventListener("keydown", (e) => keys(e.key, e.code, e.ctrlKey));
    await step({ do: "press", key: "Control+k" }, readerOf([]));
    await step({ do: "press", key: "Escape" }, readerOf([]));
    expect(keys.mock.calls).toEqual([
      ["k", "KeyK", true],
      ["Escape", "Escape", false],
    ]);
    await expect(step({ do: "press", key: "Hyper+k" }, readerOf([]))).rejects.toThrow("No key is called Hyper");
  });

  it("finds the part a screen draws", async () => {
    const el = layOut(`<div><div role="dialog" data-at="10 10 300 200">Refund</div></div>`).firstElementChild!;
    const reader = readerOf([{ el, role: "dialog", name: "Refund" }]);
    expect(await partOf({ role: "dialog", name: "Refund" }, reader)).toBe(el);
    expect(await partOf(null, reader)).toBe(document.body);
  });
});

describe("a page of any product", () => {
  const page = (html: string, css = "") => {
    layOut(html, css);
    const { html: text } = cutOut(document.body, { size: SIZE, keepIds: false, window: 1280 });
    const box = document.createElement("div");
    box.innerHTML = text;
    return { text, root: box.firstElementChild as HTMLElement };
  };

  afterEach(() => {
    document.documentElement.removeAttribute("class");
    document.body.removeAttribute("class");
    document.body.removeAttribute("style");
    document.head.innerHTML = "";
  });

  it("draws the body as a div with its classes and the browser's own background", () => {
    document.body.className = "antialiased";
    const { text, root } = page(`<main>Orders</main>`);
    expect(text).not.toContain("<body");
    expect(root.localName).toBe("div");
    expect(root.className).toBe("antialiased");
    expect(root.getAttribute("data-page")).toBe("body");
    expect(root.dataset.window).toBe("1280");
    expect(root.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(root.querySelector("main")!.textContent).toBe("Orders");
  });

  it("keeps a background the page has", () => {
    document.body.style.backgroundColor = "rgb(255, 255, 0)";
    expect(page(`<main>Orders</main>`).root.style.backgroundColor).toBe("rgb(255, 255, 0)");
  });

  it("puts the page's outer element around what asks for it, also inside brackets", () => {
    document.documentElement.className = "dark no-js";
    const { root } = page(`<main class="card">Orders</main>`, `.card:is(.dark *) { color: red }`);
    expect(root.getAttribute("data-page")).toBe("html");
    expect(root.className).toBe("dark");
    expect(root.style.display).toBe("contents");
    expect(root.dataset.window).toBe("1280");
    expect(root.firstElementChild!.getAttribute("data-page")).toBe("body");
  });

  it("leaves a drawing of this repository as it was", () => {
    document.documentElement.className = "dark";
    const { root } = drawn(`<main class="card">Orders</main>`, `.dark .card { color: red }`);
    expect(root.className).toBe("card");
    expect(root.hasAttribute("data-window")).toBe(false);
    expect(root.style.backgroundColor).toBe("");
  });

  it("lists links to its own address once, by the one with words", () => {
    layOut(`<nav>
      <a href="/orders"><svg></svg></a>
      <a href="/orders"> All
        orders </a>
      <a href="/orders?status=open#top">Open</a>
      <a href="https://example.com/help">Help</a>
      <a href="mailto:x@example.com">Mail</a>
      <a href="/orders.csv" download>Export</a>
    </nav>`);
    expect(linksOf()).toEqual([
      { address: "/orders", name: "All orders" },
      { address: "/orders?status=open", name: "Open" },
    ]);
  });

  it("names the hosts whose pictures are left out, and no more of the address", () => {
    layOut(`<p><img src="https://pictures.example.com/a/b.png?key=1"><img src="/own.png"></p>`);
    expect(unread()).toEqual({ sheets: [], pictures: ["pictures.example.com"] });
  });

  it("says for which media a sheet is, and leaves out one that is switched off", async () => {
    document.head.innerHTML = `<style>.a { color: red }</style><style media="print">.b { color: red }</style><style id="off">.c { color: red }</style>`;
    (document.querySelector("#off") as HTMLStyleElement).sheet!.disabled = true;
    const all = (await sheetsOf({ ofPage: true })).map((sheet) => sheet.css).join("");
    expect(all).toContain("@media print {\n  .b {\n    color: red;\n  }\n}\n");
    expect(all).toContain(".a {");
    expect(all).not.toContain(".c");
    expect((await sheetsOf()).map((sheet) => sheet.css).join("")).not.toContain("@media");
  });

  it("stands still in a page that gets no frames", async () => {
    layOut(`<p>Orders</p>`);
    vi.spyOn(globalThis, "requestAnimationFrame").mockReturnValue(1);
    await expect(settle({ unseen: true })).resolves.toBeNull();
  });

  it("is as high as its content, up to a limit, unless a height is asked for", () => {
    layOut(`<div role="dialog" data-at="0 0 300.4 200">Refund</div>`);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(9000);
    expect(sizeOf(document.body, 1280, null)).toEqual({ width: 1280, height: 4000 });
    expect(sizeOf(document.body, 1280, 600)).toEqual({ width: 1280, height: 600 });
    expect(sizeOf(document.body.firstElementChild!, 1280, null)).toEqual({ width: 301, height: 200 });
  });

  it("stops what moves with a style that is in no drawing", async () => {
    layOut(`<p>Orders</p>`);
    holdStill();
    holdStill();
    expect(document.querySelectorAll("style[data-capture]")).toHaveLength(1);
    expect(await sheetsOf({ ofPage: true })).toEqual([]);
  });

  it("takes the fonts it has loaded from its own address, and names the others", () => {
    const face = (family: string, file: string) =>
      `@font-face { font-family: "${family}"; src: url(${file}) format("woff2"); }`;
    const at = (file: string) => new URL(file, document.baseURI).href;
    const faces = [face("Inter", "/inter.woff2"), face("Heavy", "/heavy.woff2"), face("Unused", "/unused.woff2")];
    layOut(`<p>Orders</p>`, faces.join("\n"));
    // jsdom leaves the `src` out of a font's rule.
    for (const [i, cssText] of faces.entries()) {
      Object.defineProperty(document.styleSheets[0]!.cssRules[i]!, "cssText", { value: cssText });
    }
    vi.stubGlobal("performance", {
      now: () => 0,
      getEntriesByType: () => [{ name: at("/inter.woff2") }, { name: at("/heavy.woff2") }],
    });
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        status = 200;
        responseText = "";
        open(_: string, address: string) {
          this.responseText = "x".repeat(address.endsWith("heavy.woff2") ? 50 : 5);
        }
        overrideMimeType() {}
        send() {}
        getResponseHeader = () => "font/woff2";
      },
    );
    try {
      const { css, fonts, missing } = fontsOf({ each: 10 });
      expect(fonts).toHaveLength(1);
      expect(fonts[0]!.name).toMatch(/^inter-[0-9a-f]{6}\.woff2$/);
      expect(css).toContain(`src: url("${fonts[0]!.name}") format("woff2");`);
      expect(missing).toEqual(["Heavy"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
