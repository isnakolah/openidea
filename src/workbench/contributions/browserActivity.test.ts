import { beforeEach, describe, expect, it, vi } from "vitest";
import { publishBrowserActivity, useBrowserActivity } from "./browserActivity";

const KEY = "openidea.browserActivity.v1:";
const typing = { doing: "typing into Email", address: "localhost:3001/login", tabs: 2 };

/** Another window wrote `task`'s entry: this one hears of it as a `storage` event. */
function fromAnotherWindow(task: string, value: object | null) {
  if (value) localStorage.setItem(KEY + task, JSON.stringify(value));
  else localStorage.removeItem(KEY + task);
  window.dispatchEvent(new StorageEvent("storage", { key: KEY + task }));
}

describe("browser activity across windows", () => {
  beforeEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    publishBrowserActivity(new Map());
  });

  it("publishes this window's chats and takes back the ones that stopped", () => {
    publishBrowserActivity(new Map([["a", typing]]));
    expect(useBrowserActivity.getState().byTask.get("a")).toEqual(typing);
    publishBrowserActivity(new Map());
    expect(useBrowserActivity.getState().byTask.size).toBe(0);
    expect(localStorage.getItem(`${KEY}a`)).toBeNull();
  });

  it("shows a chat another window published, and keeps it when this window publishes", () => {
    fromAnotherWindow("b", { ...typing, address: "localhost:3002/cart", atMs: Date.now() });
    publishBrowserActivity(new Map([["a", typing]]));
    publishBrowserActivity(new Map());
    expect([...useBrowserActivity.getState().byTask.keys()]).toEqual(["b"]);
    fromAnotherWindow("b", null);
    expect(useBrowserActivity.getState().byTask.size).toBe(0);
  });

  it("keeps an unchanged chat's entry, so its row does not render again", () => {
    publishBrowserActivity(new Map([["a", typing]]));
    const before = useBrowserActivity.getState().byTask;
    fromAnotherWindow("a", { ...typing, atMs: Date.now() });
    expect(useBrowserActivity.getState().byTask).toBe(before);
  });

  it("drops what a window left behind when it went away", () => {
    fromAnotherWindow("gone", { ...typing, atMs: Date.now() - 10 * 60_000 });
    fromAnotherWindow("odd", { doing: 3 });
    expect(useBrowserActivity.getState().byTask.size).toBe(0);
  });
});
