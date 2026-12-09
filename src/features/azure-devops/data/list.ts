/**
 * The pull request list: one cached result per scope, the selected scope and the search
 * text. The search filters the loaded pull requests on the client.
 */
import { create } from "zustand";
import type { AdoPrScope, AdoPrSummary } from "@/platform/ipc";
import { call, commands, isCancelled, nextRequestId } from "@/platform/ipc";
import { connectedRoot } from "./connection";
import { PAGE_SIZE, scopeQuery } from "./model";

export interface ScopeResult {
  items: AdoPrSummary[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  hasMore: boolean;
}

const EMPTY: ScopeResult = { items: [], loading: false, loaded: false, error: null, hasMore: false };

interface ListState {
  scope: AdoPrScope;
  search: string;
  results: Partial<Record<AdoPrScope, ScopeResult>>;
  /** The selected pull request's id. */
  selected: number | null;
}

export const useAdoPrList = create<ListState>(() => ({
  scope: "mine",
  search: "",
  results: {},
  selected: null,
}));

export function scopeResult(state: ListState, scope: AdoPrScope = state.scope): ScopeResult {
  return state.results[scope] ?? EMPTY;
}

function patch(scope: AdoPrScope, p: Partial<ScopeResult>) {
  useAdoPrList.setState((s) => ({ results: { ...s.results, [scope]: { ...scopeResult(s, scope), ...p } } }));
}

const inFlight = new Map<AdoPrScope, ReturnType<typeof nextRequestId>>();

async function load(scope: AdoPrScope, skip: number) {
  const root = connectedRoot();
  if (!root) return;
  const previous = inFlight.get(scope);
  if (previous !== undefined) void commands.cancelRequest(previous).catch(() => undefined);
  const request = nextRequestId();
  inFlight.set(scope, request);
  patch(scope, { loading: true, error: skip === 0 ? null : scopeResult(useAdoPrList.getState(), scope).error });
  try {
    const page = await call(commands.adoPrList(root, request, scopeQuery(scope, skip, PAGE_SIZE)));
    if (inFlight.get(scope) !== request) return;
    const before = skip === 0 ? [] : scopeResult(useAdoPrList.getState(), scope).items;
    const seen = new Set(before.map((p) => p.id));
    patch(scope, {
      items: [...before, ...page.filter((p) => !seen.has(p.id))],
      loaded: true,
      loading: false,
      error: null,
      hasMore: page.length >= PAGE_SIZE,
    });
  } catch (e) {
    if (inFlight.get(scope) !== request || isCancelled(e)) return;
    patch(scope, { loading: false, loaded: true, error: e instanceof Error ? e.message : String(e) });
  } finally {
    if (inFlight.get(scope) === request) inFlight.delete(scope);
  }
}

/** Reloads the selected scope from the first page. */
export function reloadList(scope: AdoPrScope = useAdoPrList.getState().scope): Promise<void> {
  return load(scope, 0);
}

export function loadMore(): Promise<void> {
  const s = useAdoPrList.getState();
  const r = scopeResult(s);
  if (r.loading || !r.hasMore) return Promise.resolve();
  return load(s.scope, r.items.length);
}

/** Selects a scope; loads it the first time. */
export function setScope(scope: AdoPrScope) {
  useAdoPrList.setState({ scope });
  if (!scopeResult(useAdoPrList.getState(), scope).loaded) void reloadList(scope);
}

export function setSearch(search: string) {
  useAdoPrList.setState({ search });
}

export function setSelected(selected: number | null) {
  useAdoPrList.setState({ selected });
}

export function resetList() {
  for (const request of inFlight.values()) void commands.cancelRequest(request).catch(() => undefined);
  inFlight.clear();
  useAdoPrList.setState({ results: {}, selected: null });
}
