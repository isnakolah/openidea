import { describe, expect, it } from "vitest";
import type { AdoThread } from "@/platform/ipc";
import {
  anchorLine,
  groupByFile,
  isPrOfRepo,
  openThreadCounts,
  parseOpenPrArgs,
  parsePrUrl,
  parseThreadStatus,
  prFileOf,
  prFileTitle,
  prFileUri,
  prIdOfInput,
  prInput,
  splitIssueKeys,
  visibleThreads,
} from "./model";

function thread(id: number, extra: Partial<AdoThread> = {}): AdoThread {
  return {
    id,
    status: "active",
    anchor: null,
    comments: [
      {
        id: 1,
        parentId: 0,
        author: { id: "a", displayName: "Tim", uniqueName: "" },
        content: "Why?",
        kind: "text",
        publishedAt: "2026-12-07T10:00:00Z",
        updatedAt: "",
      },
    ],
    system: false,
    publishedAt: "",
    updatedAt: "",
    iterations: null,
    webUrl: "",
    ...extra,
  };
}

const at = (path: string, line: number | null, left: number | null = null) => ({
  path,
  right: line === null ? null : { line, col: 0, endLine: line, endCol: 1 },
  left: left === null ? null : { line: left, col: 0, endLine: left, endCol: 1 },
});

describe("the pull request tab's input", () => {
  it("is keyed by the pull request and restorable from its id", () => {
    const input = prInput(8768);
    expect(input).toEqual({ kind: "azureDevOps.pr", key: "azureDevOps.pr:8768", data: { id: 8768 } });
    expect(prIdOfInput(input)).toBe(8768);
    expect(prIdOfInput({ kind: "azureDevOps.pr", key: "x", data: { id: "8768" } })).toBeNull();
  });
});

describe("pull request links", () => {
  const url = "https://dev.azure.com/RALandingZone/IntegrationCertmngr/_git/IntegrationCertmngr/pullrequest/8768";

  it("reads the organization, project, repository, id and thread", () => {
    expect(parsePrUrl(`${url}?discussionId=66944`)).toEqual({
      org: "RALandingZone",
      project: "IntegrationCertmngr",
      repo: "IntegrationCertmngr",
      id: 8768,
      thread: 66944,
    });
    expect(parsePrUrl("https://acme.visualstudio.com/Web/_git/app/pullrequest/12")?.org).toBe("acme");
    expect(parsePrUrl("https://github.com/o/r/pull/1")).toBeNull();
    expect(parsePrUrl("not a url")).toBeNull();
  });

  it("matches the project's repository without case", () => {
    const link = parsePrUrl(url)!;
    expect(
      isPrOfRepo(link, { org: "ralandingzone", project: "IntegrationCertmngr", repo: "integrationcertmngr" }),
    ).toBe(true);
    expect(isPrOfRepo(link, { org: "RALandingZone", project: "IntegrationCertmngr", repo: "Other" })).toBe(false);
  });

  it("takes the open action's argument in every shape", () => {
    expect(parseOpenPrArgs(8768)).toEqual({ id: 8768 });
    expect(parseOpenPrArgs("!8768")).toEqual({ id: 8768 });
    expect(parseOpenPrArgs({ id: "8768", thread: 66944 })).toEqual({ id: 8768, thread: 66944, url: null });
    expect(parseOpenPrArgs({ url: `${url}?discussionId=5` })).toEqual({
      id: 8768,
      thread: 5,
      url: `${url}?discussionId=5`,
    });
    expect(parseOpenPrArgs(`${url}`)).toEqual({ id: 8768, thread: null, url });
    expect(parseOpenPrArgs({ id: 0 })).toBeNull();
    expect(parseOpenPrArgs("abc")).toBeNull();
  });
});

describe("a file at the pull request's revision", () => {
  it("round-trips through its document URI, which ends with the file name", () => {
    const target = { repo: "/work/app", pr: 8768, commit: "216a37c53ecee2c8", path: "src/Ext/Scope Extensions.cs" };
    const uri = prFileUri(target);
    expect(uri.startsWith("ado-pr:")).toBe(true);
    expect(uri.endsWith("/Scope%20Extensions.cs")).toBe(true);
    expect(prFileOf(uri)).toEqual(target);
    expect(prFileOf("git-revision:00/a.cs")).toBeNull();
    expect(prFileOf("ado-pr:zz/a.cs")).toBeNull();
    expect(prFileTitle(target)).toBe("Scope Extensions.cs @ PR 8768");
  });
});

describe("threads", () => {
  const threads = [
    thread(4, { anchor: at("b.cs", 9) }),
    thread(3, { anchor: at("a.cs", 40), status: "fixed" }),
    thread(2, { anchor: at("a.cs", 10) }),
    thread(1),
    thread(5, { system: true }),
    thread(6, { anchor: at("a.cs", null, 3), status: "pending" }),
  ];

  it("shows the open ones people wrote, general comments first, then by file and line", () => {
    expect(visibleThreads(threads, "active").map((t) => t.id)).toEqual([1, 6, 2, 4]);
    expect(visibleThreads(threads, "all").map((t) => t.id)).toEqual([1, 6, 2, 3, 4]);
  });

  it("groups the shown threads by file, general comments first", () => {
    const groups = groupByFile(visibleThreads(threads, "active"));
    expect(groups.map((g) => [g.path, g.threads.map((t) => t.id)])).toEqual([
      [null, [1]],
      ["a.cs", [6, 2]],
      ["b.cs", [4]],
    ]);
  });

  it("counts the open threads per file", () => {
    expect([...openThreadCounts(threads)]).toEqual([
      ["b.cs", 1],
      ["a.cs", 2],
    ]);
  });

  it("puts a thread at its last line, the old side's when it is only on deleted lines", () => {
    expect(anchorLine(thread(1, { anchor: at("a.cs", 7) }))).toBe(7);
    expect(anchorLine(thread(1, { anchor: at("a.cs", null, 3) }))).toBe(3);
    expect(anchorLine(thread(1))).toBeNull();
  });

  it("reads the statuses agents write in words", () => {
    expect(parseThreadStatus("Active")).toBe("active");
    expect(parseThreadStatus("In progress")).toBe("active");
    expect(parseThreadStatus("resolved")).toBe("fixed");
    expect(parseThreadStatus("won't fix")).toBe("wontFix");
    expect(parseThreadStatus("By design")).toBe("byDesign");
    expect(parseThreadStatus("blocking merge")).toBeNull();
  });
});

describe("titles", () => {
  it("links the Jira keys of a title", () => {
    expect(splitIssueKeys("[CRT-719] Store the round, see CRT-1")).toEqual([
      "[",
      { key: "CRT-719" },
      "] Store the round, see ",
      { key: "CRT-1" },
    ]);
  });
});
