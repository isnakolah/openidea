/** A made-up product for the tests of a capture. */
import type { DesignScreen, DesignScreenState } from "@/platform/ipc";
import type { Shot } from "./drop";

export const state = (id: string, patch: Partial<DesignScreenState> = {}): DesignScreenState => ({
  id,
  title: id,
  address: null,
  width: null,
  height: null,
  steps: [],
  ...patch,
});

export const screen = (id: string, patch: Partial<DesignScreen> = {}): DesignScreen => ({
  id,
  title: id,
  page: "Orders",
  group: null,
  row: null,
  caption: null,
  place: null,
  address: `/${id}`,
  width: 1280,
  height: null,
  part: null,
  states: [state("usual")],
  problem: null,
  ...patch,
});

export const shot = (patch: Partial<Shot> = {}): Shot => ({
  state: "usual",
  title: "Usual",
  html: `<div class="_bar_1x2y3_5">Orders</div>`,
  width: 1280,
  height: 900,
  pictures: [],
  icons: [],
  unread: { sheets: [], pictures: [] },
  sheets: [],
  tokens: {},
  fonts: { css: "", fonts: [], missing: [] },
  loading: null,
  ...patch,
});
