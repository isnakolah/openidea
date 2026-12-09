import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdoPrQuery, AdoPrSummary } from "@/platform/ipc";

const api = vi.hoisted(() => ({
  adoPrList: vi.fn<(repo: string | null, request: number, query: AdoPrQuery) => Promise<AdoPrSummary[]>>(),
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    call: (p: unknown) => p,
    commands: {
      ...real.commands,
      adoPrList: (repo: string | null, request: number, query: AdoPrQuery) => api.adoPrList(repo, request, query),
      cancelRequest: () => Promise.resolve(),
    },
  };
});

import { useAdoConnection } from "./connection";
import { loadMore, reloadList, resetList, scopeResult, setScope, useAdoPrList } from "./list";
import { PAGE_SIZE } from "./model";

const pr = (id: number) => ({ id, title: `PR ${id}` }) as AdoPrSummary;
const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => pr(from + i));

describe("pull request list", () => {
  beforeEach(() => {
    api.adoPrList.mockReset();
    resetList();
    useAdoPrList.setState({ scope: "mine", search: "" });
    useAdoConnection.setState({
      remotes: [
        {
          root: "/work/app",
          remote: "origin",
          url: "https://dev.azure.com/acme/Web/_git/app",
          repo: { org: "acme", project: "Web", repo: "app" },
        },
      ],
      detected: true,
    });
  });

  it("loads a scope with its query, then the next page", async () => {
    api.adoPrList.mockResolvedValueOnce(page(1, PAGE_SIZE)).mockResolvedValueOnce(page(PAGE_SIZE + 1, 3));
    await reloadList();
    expect(api.adoPrList).toHaveBeenLastCalledWith("/work/app", expect.any(Number), {
      scope: "mine",
      skip: 0,
      top: PAGE_SIZE,
    });
    expect(scopeResult(useAdoPrList.getState()).hasMore).toBe(true);
    await loadMore();
    expect(api.adoPrList).toHaveBeenLastCalledWith("/work/app", expect.any(Number), {
      scope: "mine",
      skip: PAGE_SIZE,
      top: PAGE_SIZE,
    });
    const r = scopeResult(useAdoPrList.getState());
    expect(r.items).toHaveLength(PAGE_SIZE + 3);
    expect(r.hasMore).toBe(false);
  });

  it("caches each scope and loads a scope only the first time it is selected", async () => {
    api.adoPrList.mockResolvedValue([pr(1)]);
    setScope("completed");
    await vi.waitFor(() => expect(scopeResult(useAdoPrList.getState(), "completed").loaded).toBe(true));
    expect(api.adoPrList.mock.calls[0]![2].scope).toBe("completed");
    setScope("mine");
    setScope("completed");
    await Promise.resolve();
    expect(api.adoPrList.mock.calls.map((c) => c[2].scope)).toEqual(["completed", "mine"]);
  });

  it("keeps the error of a failed load", async () => {
    api.adoPrList.mockRejectedValueOnce(new Error("Azure DevOps rejected the credentials"));
    await reloadList();
    const r = scopeResult(useAdoPrList.getState());
    expect(r.error).toBe("Azure DevOps rejected the credentials");
    expect(r.loading).toBe(false);
  });
});
