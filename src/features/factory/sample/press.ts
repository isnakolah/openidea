/** Presses what a scene shows open, as the person would. */
import { tx } from "@/platform/i18n";

const PATIENCE_MS = 2_000;

/** `find` once the page has drawn it; nothing after two seconds. */
export async function drawn<T>(find: () => T | null | undefined): Promise<T | null> {
  const until = performance.now() + PATIENCE_MS;
  for (;;) {
    const found = find();
    if (found) return found;
    if (performance.now() > until) return null;
    // oxlint-disable-next-line no-await-in-loop -- waits for the page
    await new Promise((next) => setTimeout(next, 16));
  }
}

/** Presses the first button in `within` that is called `name`, by its label or its words. */
export async function press(within: string, name: string): Promise<void> {
  const button = await drawn(() =>
    [...document.querySelectorAll<HTMLElement>(`${within} button`)].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === tx(name),
    ),
  );
  button?.click();
}
