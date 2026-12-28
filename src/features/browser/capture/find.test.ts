import { describe, expect, it, vi } from "vitest";
import { findScreens, isSafe, shapeOf, type FoundLink } from "./find";

const link = (address: string, name = ""): FoundLink => ({ address, name });
/** A product by its pages: what each links to, and where it leads when that is elsewhere. */
const shop = (pages: Record<string, FoundLink[] | string>) =>
  vi.fn(async (address: string) => {
    const page = pages[address];
    if (page === undefined) return null;
    return typeof page === "string" ? { address: page, links: pages[page] as FoundLink[] } : { address, links: page };
  });

describe("finding the screens of a product", () => {
  it("follows links two deep and titles each by its link", async () => {
    const look = shop({
      "/": [link("/orders", "Orders"), link("/people", "People")],
      "/orders": [link("/orders/new", "New Order")],
      "/people": [],
    });
    const found = await findScreens(look, []);
    expect(found!.map(({ id, title, page, address }) => [id, title, page, address])).toEqual([
      ["home/home", "Home", "Home", "/"],
      ["orders/orders", "Orders", "Orders", "/orders"],
      ["people/people", "People", "People", "/people"],
      ["orders/new-order", "New Order", "Orders", "/orders/new"],
    ]);
    // The third step is not taken.
    expect(look).not.toHaveBeenCalledWith("/orders/new");
    expect(found![0]!.states).toMatchObject([{ id: "usual", title: "Usual", steps: [] }]);
  });

  it("takes addresses that differ in a number or an id as one, and does not repeat what the link says", async () => {
    const look = shop({
      "/": [
        link("/orders/123", "ORD-123 of Noor Bakr"),
        link("/orders/124?tab=lines", "ORD-124"),
        link("/files/a0000000-0000-4000-8000-000000000001", "a"),
        link("/files/a0000000-0000-4000-8000-000000000002", "b"),
      ],
      "/orders/123": [],
      "/files/a0000000-0000-4000-8000-000000000001": [],
    });
    const found = await findScreens(look, []);
    expect(found!.map((screen) => screen.title)).toEqual(["Home", "Orders Detail", "Files Detail"]);
    expect(JSON.stringify(found)).not.toContain("Noor");
  });

  it("never follows what ends or deletes something, nor a file", async () => {
    const no = [
      link("/bye", "Sign Out"),
      link("/x", "Log out"),
      link("/orders/logout", "Go"),
      link("/orders/1/delete", "x"),
      link("/y", "Remove it"),
      link("/orders.csv", "Export"),
    ];
    expect(no.filter(isSafe)).toEqual([]);
    expect(isSafe(link("/logins", "Logins"))).toBe(true);
    expect(isSafe(link("/orders.html", "Orders"))).toBe(true);
    const look = shop({ "/": no });
    expect(await findScreens(look, [])).toHaveLength(1);
    expect(look).toHaveBeenCalledOnce();
  });

  it("only adds: a listed address is left alone, and an id is not used twice", async () => {
    const look = shop({ "/": [link("/orders/7", "x"), link("/orders", "Orders")], "/orders/7": [], "/orders": [] });
    const [home] = (await findScreens(shop({ "/": [] }), []))!;
    const listed = [home!, { ...home!, id: "orders/orders", address: "/orders/123" }];
    const found = await findScreens(look, listed);
    expect(found!.map(({ id, address }) => [id, address])).toEqual([["orders/orders-2", "/orders"]]);
  });

  it("lists where an address leads, once", async () => {
    const look = shop({
      "/": "/dashboard",
      "/dashboard": [link("/old", "Old"), link("/orders", "Orders")],
      "/old": "/orders",
      "/orders": [],
    });
    const found = await findScreens(look, []);
    expect(found!.map((screen) => screen.address)).toEqual(["/dashboard", "/orders"]);
  });

  it("stops at 40, and says when there is nothing at the start", async () => {
    const names = "abcdefghijklmnopqrstuvwxyz".split("").flatMap((a) => [`/${a}`, `/${a}${a}`]);
    const look = shop({
      "/": names.map((name) => link(name, name)),
      ...Object.fromEntries(names.map((name) => [name, []])),
    });
    expect(await findScreens(look, [])).toHaveLength(40);
    expect(await findScreens(shop({}), [])).toBeNull();
  });

  it("knows a page by its path", () => {
    expect(shapeOf("/Orders/12/?page=2")).toBe("/orders/#");
    expect(shapeOf("/")).toBe("/");
  });
});
