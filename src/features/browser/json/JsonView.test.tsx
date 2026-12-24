import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { NetworkHop } from "@/workbench/contributions";
import { JsonView } from "./JsonView";

const DISHES = JSON.stringify({
  dishes: [
    {
      dishId: "6f1c2a7e-0000-4000-8000-000000000021",
      uniqueId: "aaa-63912",
      drinks: [
        { id: { value: 1 }, code: "CF", displayName: "Coffee" },
        { id: { value: 2 }, code: "CO", displayName: "Cocoa" },
      ],
    },
  ],
  page: 1,
  pageSize: 1,
  totalCount: 65001,
  totalPages: 65001,
});

const URL = "https://localhost:5500/api/v1/orders/9b0d/dishes?page=1&pageSize=1";

const tree = () => screen.getByRole("tree");
const item = (text: string) =>
  within(tree())
    .getAllByRole("treeitem")
    .find((r) => r.textContent?.includes(text))!;

describe("JsonView", () => {
  it("shows the document as a tree with counts, previews, status and size", () => {
    render(<JsonView text={DISHES} url={URL} status={200} contentType="application/json; charset=utf-8" size={312} />);
    expect(screen.getByText("200 · application/json · 312 B")).toBeInTheDocument();
    expect(item('"dishes"')).toHaveTextContent("1 item");
    expect(item('"drinks"')).toHaveTextContent("2 items");
    expect(item('"Coffee"')).toHaveTextContent('{ id, "code": "CF", "displayName": "Coffee" }');
    expect(item('"Coffee"')).toHaveAttribute("aria-expanded", "false");
  });

  it("expands and collapses with the fold buttons and Collapse all", () => {
    render(<JsonView text={DISHES} />);
    fireEvent.click(within(item('"Coffee"')).getByRole("button", { name: "Expand" }));
    expect(item('"code": "CF"')).toHaveAttribute("aria-level", "6");
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(within(tree()).getAllByRole("treeitem")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(within(tree()).getAllByRole("treeitem").length).toBeGreaterThan(20);
  });

  it("filters keys and values", () => {
    render(<JsonView text={DISHES} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Filter JSON" }), { target: { value: "cocoa" } });
    const rows = within(tree()).getAllByRole("treeitem");
    expect(rows.some((r) => r.textContent?.includes('"displayName": "Cocoa"'))).toBe(true);
    expect(rows.some((r) => r.textContent?.includes("Coffee"))).toBe(false);
    expect(rows.some((r) => r.textContent?.includes('"page"'))).toBe(false);
  });

  it("shows the selected value's path, moving with the keyboard", () => {
    render(<JsonView text={DISHES} />);
    fireEvent.click(item('"pageSize"'));
    const side = screen.getByRole("complementary", { name: "Selected value" });
    expect(side).toHaveTextContent("$.pageSize");
    fireEvent.keyDown(tree(), { key: "ArrowDown" });
    expect(side).toHaveTextContent("$.totalCount");
    fireEvent.keyDown(tree(), { key: "ArrowUp" });
    fireEvent.keyDown(tree(), { key: "ArrowUp" });
    expect(side).toHaveTextContent("$.page");
    expect(within(side).getByRole("button", { name: "Copy path" })).toBeInTheDocument();
  });

  it("offers the next page of a paged response", () => {
    const onNavigate = vi.fn();
    render(<JsonView text={DISHES} url={URL} onNavigate={onNavigate} />);
    expect(item('"totalPages"')).toHaveTextContent("Paged");
    fireEvent.click(screen.getByRole("button", { name: "Next page ›" }));
    expect(onNavigate).toHaveBeenCalledWith("https://localhost:5500/api/v1/orders/9b0d/dishes?page=2&pageSize=1");
  });

  it("links what served it", () => {
    const onOpenSource = vi.fn();
    const hops: NetworkHop[] = [
      {
        label: "BFF",
        project: "Acme.Orders.Web",
        method: "GET",
        template: "/api/v{version:apiVersion}/orders/{orderId}/dishes",
        route: { path: "/repo/bff/BffOrderEndpoints.cs", line: 157, symbol: "MapGet" },
        responseType: "GetOrderDishesViewModel",
      },
    ];
    render(<JsonView text={DISHES} servedBy={hops} onOpenSource={onOpenSource} />);
    fireEvent.click(screen.getByRole("button", { name: "BffOrderEndpoints.cs:158" }));
    expect(onOpenSource).toHaveBeenCalledWith({ path: "/repo/bff/BffOrderEndpoints.cs", line: 157 });
    expect(screen.getByText("GetOrderDishesViewModel")).toBeInTheDocument();
  });

  it("links string values that are web addresses, by click and by Enter", () => {
    const onNavigate = vi.fn();
    const text = JSON.stringify({ self: "/api/v1/orders/9b0d", docs: "https://example.com/a", code: "CF" });
    render(<JsonView text={text} url={URL} onNavigate={onNavigate} />);
    fireEvent.click(within(item('"self"')).getByRole("button", { name: '"/api/v1/orders/9b0d"' }));
    expect(onNavigate).toHaveBeenCalledWith("https://localhost:5500/api/v1/orders/9b0d");
    expect(within(item('"code"')).queryByRole("button")).toBeNull();
    fireEvent.click(item('"docs"'));
    fireEvent.keyDown(tree(), { key: "Enter" });
    expect(onNavigate).toHaveBeenLastCalledWith("https://example.com/a");
  });

  it("switches to Raw and Headers", () => {
    render(<JsonView text={DISHES} headersUnavailableReason="Page headers are not available here" />);
    fireEvent.click(screen.getByRole("radio", { name: "Raw" }));
    expect(screen.getByLabelText("Raw").textContent).toContain('  "dishes": [');
    fireEvent.click(screen.getByRole("radio", { name: "Headers" }));
    expect(screen.getByText("Page headers are not available here")).toBeInTheDocument();
  });

  it("lists headers", () => {
    render(<JsonView text="{}" headers={[["content-type", "application/json"]]} />);
    fireEvent.click(screen.getByRole("radio", { name: "Headers" }));
    expect(screen.getByRole("table", { name: "Headers" })).toHaveTextContent("content-typeapplication/json");
  });

  it("shows text that isn't JSON as raw, with the reason", () => {
    render(<JsonView text="<html>oops</html>" />);
    expect(screen.getByRole("status")).toHaveTextContent("Not valid JSON");
    expect(screen.getByLabelText("Raw")).toHaveTextContent("<html>oops</html>");
  });
});
