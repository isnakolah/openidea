import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { FactorySnapshot, Message } from "@/platform/ipc";
import { setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { LeadPanel } from "./Lead";
import { FactoryAttention } from "./Status";

const base = tableForTwo();
const said = (n: number): Message => ({
  id: `m${n}`,
  task: null,
  kind: "text",
  author: "Lead",
  text: `Message ${n}`,
  atMs: n,
  editedMs: null,
  earlier: [],
  replyTo: null,
  round: null,
  candidate: null,
  deliveries: [],
  proof: [],
  grant: null,
  decision: null,
  change: null,
  links: [],
  pin: null,
  trail: null,
});
/** Only the latest two hundred are sent along. */
const talk = (last: number): FactorySnapshot => ({
  ...base,
  recap: null,
  leadTalk: Array.from({ length: 200 }, (_, i) => said(last - 199 + i)),
});
const show = (factory: FactorySnapshot) => {
  setScene({ factory });
  useFactory.setState({ factory, unread: null, leadShow: null });
};

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  setScene(null);
});

it("goes along with a talk that is longer than what is sent", () => {
  show(talk(500));
  render(<LeadPanel />);
  const list = document.querySelector<HTMLElement>('[role="log"]')!.parentElement!;
  let at = 0;
  Object.defineProperty(list, "scrollHeight", { value: 5000 });
  Object.defineProperty(list, "scrollTop", { get: () => at, set: (v: number) => (at = v) });
  act(() => show(talk(501)));
  expect(screen.getByText("Message 501")).toBeTruthy();
  expect(at).toBe(5000);
});

it("brings an old message into the page when it is asked for", () => {
  show(talk(500));
  render(<LeadPanel />);
  expect(screen.queryByText("Message 310")).toBeNull();
  act(() => useFactory.setState({ leadShow: { message: "m310", turn: 1 } }));
  expect(screen.getByText("Message 310")).toBeTruthy();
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
