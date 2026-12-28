/** The browser the boards run in: one empty page, served from the checkout, without any other network. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";
import { createServer } from "vite";
import type { DrawRequest, Shot } from "./page.ts";
import { mediaType, type PictureFolder } from "./pictures.ts";

export interface Stage {
  /** Draws one state of a board. Boards never see what another one left behind. */
  draw(request: DrawRequest, pictures: PictureFolder): Promise<Shot | null>;
  close(): Promise<void>;
}

const HERE = path
  .relative(path.resolve(import.meta.dirname, "../.."), import.meta.dirname)
  .split(path.sep)
  .join("/");
const FONTS = "/node_modules/@fontsource-variable";
const face = (family: string, file: string, weights: string) =>
  `@font-face { font-family: "${family}"; font-weight: ${weights}; src: url("${FONTS}/${file}"); }`;
/**
 * Boards name the families by their names on the web. The product has the same faces, so lines break where they
 * should. `data-capture` keeps this sheet out of the drawings.
 */
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Board</title><style data-capture>
${face("Inter", "inter/files/inter-latin-wght-normal.woff2", "100 900")}
${face("JetBrains Mono", "jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2", "100 800")}
</style></head><body></body></html>`;
/** How long one state may take. A board that hangs the page is given up by name. */
const MOST_MS = 60_000;

export async function openStage(root: string): Promise<Stage> {
  const server = await createServer({
    root,
    configFile: false,
    appType: "custom",
    logLevel: "error",
    server: { port: 5290, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  let browser: Browser;
  try {
    await server.listen();
    browser = await chromium.launch();
  } catch (error) {
    await server.close();
    throw error;
  }
  const origin = server.resolvedUrls!.local[0]!.replace(/\/$/, "");
  const context = await browser.newContext({
    colorScheme: "dark",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
  });

  return {
    async draw(request, pictures) {
      const page = await context.newPage();
      try {
        page.setDefaultTimeout(MOST_MS);
        await page.setViewportSize(request.size);
        await serve(page, origin, pictures);
        await page.goto(`${origin}/board.html`);
        return await within(
          MOST_MS,
          page.evaluate(async ([module, asked]) => ((await import(module)) as typeof import("./page.ts")).draw(asked), [
            `${origin}/${HERE}/page.ts`,
            request,
          ] as const),
        );
      } finally {
        await page.close();
      }
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}

async function serve(page: Page, origin: string, pictures: PictureFolder): Promise<void> {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === "/board.html") {
      return route.fulfill({ contentType: "text/html", body: PAGE });
    }
    const isPicture = route.request().resourceType() === "image" || route.request().resourceType() === "xhr";
    if (isPicture) {
      const file = pictures.find(url.pathname);
      return file ? route.fulfill({ contentType: mediaType(file), body: readFileSync(file) }) : route.abort();
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
}

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, refuse) => {
    timer = setTimeout(() => refuse(new Error(`it was not drawn in ${ms / 1000} s`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
