import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setScene } from "../sample/scene";
import { useFactory } from "../store";
import { LeadPanel } from "./Lead";
import { FactoryAttention } from "./Status";

afterEach(() => {
  cleanup();
  setScene(null);
});

it("offers to try again when the factory could not be read", () => {
  useFactory.setState({ factory: undefined, unread: "The host is closing" });
  render(<LeadPanel />);
  expect(screen.getByRole("alert").textContent).toContain("The host is closing");
  expect(screen.queryByText(/no software factory/)).toBeNull();
  useFactory.setState({ unread: null });
});

it("says in the status bar that the factory could not be read, and nothing where there is none", () => {
  useFactory.setState({ factory: undefined, unread: "Another OpenIDEA runs it" });
  render(<FactoryAttention />);
  expect(screen.getByRole("button").textContent).toBe("Factorycould not be read");
  act(() => useFactory.setState({ factory: null, unread: null }));
  expect(screen.queryByRole("button")).toBeNull();
});
