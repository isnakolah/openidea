import { beforeEach, describe, expect, it, vi } from "vitest";

const view = { state: { doc: "" }, dispatch: vi.fn() };
const open = { current: false };
const ok = <T>(data: T) => Promise.resolve({ status: "ok" as const, data });
const docEdit = vi.fn((_doc: number, _version: number, _changes: unknown) => ok(2));
const docSave = vi.fn(() => ok(null));
const create = vi.fn((_path: string, _data: unknown) => ok(null));
const disk: Record<string, string> = {};

vi.mock("@/editor/api", () => ({
  editorsFor: () => (open.current ? [{ view }] : []),
  whenSynced: () => Promise.resolve(),
}));
vi.mock("@/platform/ipc", () => ({
  call: async (p: Promise<{ status: string; data?: unknown; error?: unknown }>) => {
    const r = await p;
    if (r.status !== "ok") throw r.error;
    return r.data;
  },
  isErrorKind: () => true,
  emitLocalIdeEvent: vi.fn(),
  commands: {
    fsReadText: (path: string) => (path in disk ? ok(disk[path]) : Promise.resolve({ status: "error", error: {} })),
    fsCreateDir: () => ok(null),
    fsCreateFileBytes: (path: string, data: unknown) => create(path, data),
    docOpen: (path: string) => ok({ id: 7, version: 3, text: disk[path] }),
    docEdit: (doc: number, version: number, changes: unknown) => docEdit(doc, version, changes),
    docSave: () => docSave(),
    docClose: () => ok(null),
  },
}));

const { changedPart, writeText } = await import("./files");

describe("writing the project's API files", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    open.current = false;
    for (const k of Object.keys(disk)) delete disk[k];
  });

  it("creates a file that isn't there", async () => {
    await writeText("/p/http/a.http", "GET /");
    expect(create).toHaveBeenCalledOnce();
    expect(docEdit).not.toHaveBeenCalled();
  });

  it("changes only what differs, and nothing when nothing does", async () => {
    disk["/p/a.http"] = "one two three";
    await writeText("/p/a.http", "one 2 three");
    expect(docEdit).toHaveBeenCalledWith(7, 3, { changes: [{ from: 4, to: 7, insert: "2" }] });
    expect(docSave).toHaveBeenCalledOnce();
    await writeText("/p/a.http", "one two three");
    expect(docSave).toHaveBeenCalledOnce();
  });

  it("edits through an open editor, so its caret and undo stay", async () => {
    open.current = true;
    Object.assign(view.state, { doc: "one" });
    disk["/p/a.http"] = "one two";
    view.dispatch.mockImplementation(() => void (disk["/p/a.http"] = "one two"));
    await writeText("/p/a.http", "one two");
    expect(view.dispatch).toHaveBeenCalledWith({ changes: { from: 3, to: 3, insert: " two" } });
    expect(docEdit).not.toHaveBeenCalled();
    expect(docSave).toHaveBeenCalledOnce();
  });

  it("never overlaps the same text twice", () => {
    expect(changedPart("aa", "aaa")).toEqual({ from: 2, to: 2, insert: "a" });
    expect(changedPart("aaa", "a")).toEqual({ from: 1, to: 3, insert: "" });
  });
});
