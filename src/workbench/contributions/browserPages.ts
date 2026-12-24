/**
 * Pages of the built-in browser inside another view. A page is one of the browser's tabs: it keeps
 * its session, its console and the agent that uses it wherever it shows, and it shows in one place
 * at a time. The Browser feature provides the service; without one (another platform, a plain
 * browser) there is no page to show.
 */
import type { ComponentType } from "react";
import { create } from "zustand";

export interface EmbeddedPageState {
  /** As the address field shows it: `localhost:5173/checkout`. */
  address: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Why the native page can't be shown here. */
  unavailable: string | null;
  /** Errors in its console. */
  errors: number;
  requests: number;
  /** The statuses of requests that were refused or failed (400 and up). */
  refused: readonly number[];
  /** The time the app was told it is, from a header like `X-Test-Clock` of its last request that has one. */
  testClock: string | null;
  /** The agent session that uses it, and what it does now: `clicking Checkout`. */
  session: string | null;
  doing: string | null;
  /** The person has it; the agent waits. */
  tookOver: boolean;
  /** The page has the keyboard. */
  focused: boolean;
}

export interface EmbeddedPageProps {
  page: string;
  /** Centred at this size, or as much of it as there is room for. */
  size: { width: number; height: number };
  /** The look of the frame around the page; the page itself takes its corners. */
  className?: string;
  /** The width it got. */
  onWidth?: (width: number) => void;
}

export interface BrowserPagesService {
  /** The page agent session `session` works in. */
  pageOf(session: string): string | null;
  /** A page at the origin of `url`: one that is open there and none of `except`, else a new one behind the others. */
  open(url: string, except?: readonly string[]): string;
  /** How many pages the Browser tab has. */
  count(): number;
  get(page: string): EmbeddedPageState | null;
  subscribe(listener: () => void): () => void;
  /** Changes with every page, for `useSyncExternalStore`. */
  snapshot(): unknown;
  /** False when `address` is no web address. */
  navigate(page: string, address: string): boolean;
  history(page: string, op: "back" | "forward" | "reload"): void;
  /** Who clicks and types in a page an agent uses. */
  drive(page: string, who: "person" | "agent"): void;
  /** Shows it in the Browser tab. */
  show(page: string): Promise<void>;
  inspect(page: string): void;
  Page: ComponentType<EmbeddedPageProps>;
}

export const useBrowserPages = create<{ service: BrowserPagesService | null }>(() => ({ service: null }));

export const provideBrowserPages = (service: BrowserPagesService | null) => useBrowserPages.setState({ service });
