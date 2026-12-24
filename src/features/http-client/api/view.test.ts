import { beforeEach, describe, expect, it } from "vitest";
import { keepView, openingView, viewOf } from "./view";

/** Where the version with a split view kept its one choice. */
const BEFORE = "openidea.api.requestView.v1";
const ORDERS = "/work/orders/http/flows/place-an-order.http";
const REFUNDS = "/work/orders/http/refunds.http";

beforeEach(() => localStorage.clear());

describe("the view a file opens in", () => {
  it("is the form until someone chooses", () => {
    expect(openingView(ORDERS)).toBe("form");
  });
  it("is the form for the split view an earlier version stored", () => {
    localStorage.setItem(BEFORE, "split");
    expect(openingView(ORDERS)).toBe("form");
    expect(openingView("GET /api/orders")).toBe("form");
  });
  it("keeps the source or the form an earlier version stored", () => {
    localStorage.setItem(BEFORE, "source");
    expect(openingView(ORDERS)).toBe("source");
    localStorage.setItem(BEFORE, "form");
    expect(openingView(ORDERS)).toBe("form");
  });
  it("is remembered for each file, over what an earlier version stored", () => {
    localStorage.setItem(BEFORE, "split");
    keepView(ORDERS, "source");
    expect(openingView(ORDERS)).toBe("source");
    expect(openingView(REFUNDS)).toBe("form");
    keepView(ORDERS, "form");
    expect(openingView(ORDERS)).toBe("form");
    expect(localStorage.getItem(BEFORE)).toBe("split");
  });
  it("is the source for text the form can't read, and the choice stands once it can", () => {
    keepView(ORDERS, "form");
    expect(openingView(ORDERS, false)).toBe("source");
    expect(openingView(ORDERS)).toBe("form");
  });
  it("is the form when what is stored is damaged", () => {
    for (const text of ["{", "{}", "null", `[["${ORDERS}","split"],7,["x"]]`]) {
      localStorage.setItem("openidea.api.views.v1", text);
      expect(openingView(ORDERS)).toBe("form");
    }
    keepView(ORDERS, "source");
    expect(openingView(ORDERS)).toBe("source");
  });
  it("forgets the oldest choices, not the newest", () => {
    for (let i = 0; i < 320; i++) keepView(`/work/orders/http/${i}.http`, "source");
    expect(openingView("/work/orders/http/0.http")).toBe("form");
    expect(openingView("/work/orders/http/319.http")).toBe("source");
  });
});

it("knows no split view", () => {
  expect(viewOf("split")).toBeNull();
  expect(viewOf(undefined)).toBeNull();
  expect(viewOf("source")).toBe("source");
});
