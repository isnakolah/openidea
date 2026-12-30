/** Opens the product in a browser, reaches a state of a screen and cuts it out. */
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, ElementHandle, Page, Request } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import { difference, MOST_DIFFERENT, type Pixels } from "./compare.ts";
import type { Shot } from "./drop.ts";
import { FRAME_PICTURE, type FramePicture } from "./inpage.ts";
import { inpageScript } from "./inpage-script.ts";
import type { Screen, ScreenState, Size } from "./screens/screen.ts";
import { NOW, plantSeed, seedOf } from "./seed.ts";

/** Later than any screen needs to open: the clock cannot be put back. */
const SHOWN_AT = NOW + 5 * 60_000;
/** The macOS keymap on every computer, as the end-to-end tests use it. */
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export async function startServer(): Promise<{ server: ViteDevServer; address: string }> {
  const server = await createServer({
    configFile: fileURLToPath(new URL("./vite.config.ts", import.meta.url)),
    mode: "development",
  });
  await server.listen();
  const address = server.resolvedUrls?.local[0]?.replace(/\/$/, "");
  if (!address) throw new Error("the capture's Vite has no address");
  return { server, address };
}

/** A page nothing has been in, that reaches only `address`, and where time and chance start from the same place. */
export async function freshPage(browser: Browser, address: string, id: string, size: Size): Promise<Page> {
  const context: BrowserContext = await browser.newContext({
    baseURL: address,
    viewport: size,
    deviceScaleFactor: 1,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
    userAgent: MAC,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const { origin } = new URL(address);
  await context.route(
    (url) => url.origin !== origin && !["data:", "blob:"].includes(url.protocol),
    (route) => route.abort(),
  );
  await page.clock.install({ time: NOW });
  await page.addInitScript(plantSeed, seedOf(id));
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "platform", { get: () => "MacIntel" });
    window.load = (path) => import(`/src/${path}`);
    // The empty page before the first address has no storage.
    if (location.protocol.startsWith("http")) localStorage.setItem("openidea.theme", JSON.stringify({ theme: "dark" }));
  });
  await page.addInitScript(rememberFocus);
  await page.addInitScript(inpageScript());
  const open = new Set<Request>();
  page.on("request", (request) => open.add(request));
  page.on("requestfinished", (request) => open.delete(request));
  page.on("requestfailed", (request) => open.delete(request));
  asking.set(page, open);
  return page;
}

/** What each page is loading at the moment. */
const asking = new WeakMap<Page, Set<Request>>();
/** Long enough for a part that has just come to ask for the next one. */
const QUIET = 400;
const MOST_ROUNDS = 25;

/** Stands still, and still the same after a while in which nothing was loaded: parts of the app come when they are needed. */
async function settled(page: Page): Promise<string | null> {
  const drawn = () => page.evaluate(() => document.body.outerHTML);
  for (let round = 0; ; round++) {
    // oxlint-disable no-await-in-loop -- one look after the other
    const spinner = await page.evaluate(() => window.inpage.settle());
    const before = await drawn();
    await new Promise((done) => setTimeout(done, QUIET));
    const loads = asking.get(page)?.size ?? 0;
    // What still changes by then is a clock of the screen itself.
    if ((!loads && before === (await drawn())) || round === MOST_ROUNDS) return spinner;
    // oxlint-enable no-await-in-loop
  }
}

/** What moves by itself stands at its end, for the picture and for the cut. */
const STILL = `*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
}
.cm-cursorLayer { animation: none !important; opacity: 1 !important; }`;

async function beDark(page: Page) {
  await page.evaluate(() => {
    // Some scenes ask for Islands Light. The book is dark.
    document.documentElement.dataset.theme = "dark";
  });
}

/** The dialog or popup that is open in front of `part`, or null. */
async function openPopup(page: Page, part: string): Promise<ElementHandle<Element> | null> {
  const found = await page.evaluateHandle((part) => {
    const kinds = "[data-popup], [role=dialog]";
    const open = [...document.querySelectorAll(kinds)].filter((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 1 && height > 1 && !el.closest(part) && !el.parentElement?.closest(kinds);
    });
    return open.at(-1) ?? null;
  }, part);
  return found.asElement() as ElementHandle<Element> | null;
}

/** What had the focus, the last one last. */
const rememberFocus = () => {
  const had: Element[] = (window.hadFocus = []);
  document.addEventListener("focusin", (e) => had.push(e.target as Element), true);
};

/** An open popup keeps the focus it took. The page under it may ask for it later, when it is loaded. */
const focusInside = (part: ElementHandle<Element>) =>
  part.evaluate((root) => {
    if (!root.matches("[data-popup], [role=dialog]") || root.contains(document.activeElement)) return;
    const last = window.hadFocus.findLast((el) => el.isConnected && root.contains(el));
    (last as HTMLElement | undefined)?.focus({ preventScroll: true });
  });

/** A centred dialog may stand or end between two pixels, where it is drawn otherwise than in the book. */
const toWholePixels = (part: ElementHandle<Element>) =>
  part.evaluate((el) => {
    const { left, top } = el.getBoundingClientRect();
    const [x, y] = [Math.round(left) - left, Math.round(top) - top];
    const { offsetWidth, offsetHeight } = el as HTMLElement;
    const [width, height] = [el.getBoundingClientRect().width, el.getBoundingClientRect().height];
    // One that is drawn at another scale keeps its size.
    const sized = Math.abs(offsetWidth - width) < 1 && Math.abs(offsetHeight - height) < 1;
    const [whole, high] = [Math.ceil(width - 0.01), Math.ceil(height - 0.01)];
    const between = sized && (whole !== width || high !== height);
    if (!x && !y && !between) return;
    const style = document.createElement("style");
    style.setAttribute("data-capture", "");
    el.setAttribute("data-capture-part", "");
    const now = getComputedStyle(el).translate;
    const [across = "0px", down = "0px"] = now === "none" ? [] : now.split(" ");
    style.textContent = `[data-capture-part] { translate: calc(${across} + ${x}px) calc(${down} + ${y}px) !important;${
      between
        ? ` box-sizing: border-box !important; width: ${whole}px !important; height: ${high}px !important; max-width: none !important; max-height: none !important;`
        : ""
    } }`;
    document.head.append(style);
  });

/** Shows a frame at full strength, or as it was: the drawing keeps what fades it, and would fade its picture again. */
const atFullStrength = (frame: ElementHandle<Element>, on: boolean) =>
  frame.evaluate(
    (el, [was, on]) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        if (!(e instanceof HTMLElement)) continue;
        if (on && getComputedStyle(e).opacity !== "1") {
          e.setAttribute(was, e.getAttribute("style") ?? "");
          e.style.setProperty("opacity", "1", "important");
        } else if (!on && e.hasAttribute(was)) {
          const style = e.getAttribute(was)!;
          if (style) e.setAttribute("style", style);
          else e.removeAttribute("style");
          e.removeAttribute(was);
        }
      }
    },
    ["data-capture-style", on] as const,
  );

/** Leaves on each frame a picture of what is seen of it. */
async function pictureFrames(page: Page, part: ElementHandle<Element>) {
  const { width, height } = page.viewportSize()!;
  for (const frame of await part.$$("iframe")) {
    // oxlint-disable-next-line no-await-in-loop -- one page, one picture at a time
    const box = await frame.boundingBox();
    if (!box) continue;
    const [left, top] = [Math.max(0, Math.floor(box.x)), Math.max(0, Math.floor(box.y))];
    const clip = {
      x: left,
      y: top,
      width: Math.min(width, Math.ceil(box.x + box.width)) - left,
      height: Math.min(height, Math.ceil(box.y + box.height)) - top,
    };
    if (clip.width < 1 || clip.height < 1) continue;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await atFullStrength(frame, true);
    // oxlint-disable-next-line no-await-in-loop -- as above
    const data = `data:image/png;base64,${(await page.screenshot({ clip })).toString("base64")}`;
    // oxlint-disable-next-line no-await-in-loop -- as above
    await atFullStrength(frame, false);
    const said: FramePicture = { data, left, top, width: clip.width, height: clip.height };
    // oxlint-disable-next-line no-await-in-loop -- as above
    await frame.evaluate((el, [name, value]) => el.setAttribute(name!, value!), [FRAME_PICTURE, JSON.stringify(said)]);
  }
}

export interface Seen {
  shot: Shot;
  /** The part as the browser drew it, before it was cut. */
  picture: Buffer;
  /** Something in it still loads. Right for a screen that shows it, else it was too early. */
  spinner: string | null;
}

/** One state from a fresh page. */
export async function draw(browser: Browser, address: string, screen: Screen, state: ScreenState): Promise<Seen> {
  const page = await freshPage(browser, address, `${screen.id}/${state.id}`, state.size ?? screen.size);
  try {
    await screen.open(page);
    await beDark(page);
    await page.mouse.move(0, 0);
    await state.do?.(page);
    if (!state.pointer) await page.mouse.move(0, 0);
    await page.evaluate((css) => {
      const style = document.createElement("style");
      style.setAttribute("data-capture", "");
      style.textContent = css;
      document.head.append(style);
    }, STILL);
    let spinner = await settled(page);
    if (screen.rest) {
      await screen.rest(page);
      spinner = await settled(page);
    }
    // From here on the clock says the same on every run, however long it took to get here.
    await page.clock.pauseAt(SHOWN_AT);
    await page.clock.runFor(100);

    const asked = screen.part ?? "#root";
    const popup = screen.orPopup ? await openPopup(page, asked) : null;
    const usual = page.locator(screen.orPopup && !(await page.locator(asked).count()) ? "#root" : asked).last();
    await usual.waitFor({ state: "visible" });
    const part = popup ?? ((await usual.elementHandle()) as ElementHandle<Element>);
    await focusInside(part);
    await toWholePixels(part);
    const box = (await part.boundingBox())!;
    // Rounding down would wrap the last word of a part that is as wide as its text.
    const size = { width: Math.ceil(box.width - 0.01), height: Math.ceil(box.height - 0.01) };
    const picture = await page.screenshot({ clip: { x: box.x, y: box.y, ...size }, caret: "initial" });
    await pictureFrames(page, part);
    const cut = await part.evaluate(async (root, size) => {
      const drawing = window.inpage.cutOut(root, { size, keepIds: false });
      const icons = window.inpage.iconsOf(root);
      const sheets = await window.inpage.sheetsOf();
      const text = [drawing.html, ...sheets.map((sheet) => sheet.css)].join("\n");
      const asked = new Set([...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((found) => found[1]!));
      return { drawing, icons, sheets, tokens: window.inpage.tokensOf([...asked]) };
    }, size);
    return {
      picture,
      spinner,
      shot: {
        state: state.id,
        title: state.title,
        ...size,
        ...cut.drawing,
        icons: cut.icons,
        sheets: cut.sheets,
        tokens: cut.tokens,
      },
    };
  } finally {
    await page.context().close();
  }
}

/** A page that shows documents of the book. Nothing but the document itself can be loaded. */
export async function proofPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    deviceScaleFactor: 1,
    colorScheme: "dark",
    reducedMotion: "reduce",
    locale: "en-US",
  });
  await context.route(
    (url) => !["file:", "data:", "blob:"].includes(url.protocol),
    (route) => route.abort(),
  );
  return context.newPage();
}

export async function pictureOf(page: Page, file: string, size: Size): Promise<Buffer> {
  await page.setViewportSize(size);
  await page.goto(`file://${file}`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ clip: { x: 0, y: 0, ...size } });
}

/** The part of two pictures that differs. The browser reads them, so no package for PNG is needed. */
export async function differing(page: Page, a: Buffer, b: Buffer): Promise<number> {
  const [first, second] = await page.evaluate(
    (pictures) =>
      Promise.all(
        pictures.map(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const at = canvas.getContext("2d")!;
          at.drawImage(image, 0, 0);
          const { data } = at.getImageData(0, 0, image.width, image.height);
          let text = "";
          for (let i = 0; i < data.length; i += 32_768) text += String.fromCharCode(...data.subarray(i, i + 32_768));
          return { width: image.width, height: image.height, data: btoa(text) };
        }),
      ),
    [a.toString("base64"), b.toString("base64")],
  );
  const pixels = (one: { width: number; height: number; data: string }): Pixels => ({
    ...one,
    data: Buffer.from(one.data, "base64"),
  });
  return difference(pixels(first!), pixels(second!));
}

export const isAlike = (part: number) => part <= MOST_DIFFERENT;
