import { describe, expect, it } from "vitest";
import { ORDER_FLOW, ORDER_SERVICE, ORDER_TESTS, orderFileAt, orderPatch, task52 } from "../sample/changes";
import { patchAToB } from "../sample/task-files";
import { parsePatch } from "./patch";

describe("parsePatch", () => {
  it("numbers the lines of each side", () => {
    const [file] = parsePatch(
      "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -3,2 +3,3 @@\n one\n-two\n+2\n+3\n",
    );
    expect(file).toMatchObject({ path: "a.ts", state: "changed", added: 2, removed: 1 });
    expect(file!.hunks[0]!.lines.map((l) => [l.kind, l.before, l.after])).toEqual([
      ["same", 3, 3],
      ["removed", 4, null],
      ["added", null, 4],
      ["added", null, 5],
    ]);
    expect(file!.hunks[0]!.skipped).toBe(2);
  });

  it("does not take a removed line that starts with dashes for a file", () => {
    const files = parsePatch("--- a/a.sql\n+++ b/a.sql\n@@ -1,2 +1 @@\n--- old\n+++ new\n--- gone\n");
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ added: 1, removed: 2 });
  });

  it("knows new, deleted, moved and binary files", () => {
    const files = parsePatch(
      [
        "diff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+x",
        "diff --git a/d b/d\ndeleted file mode 100644\n--- a/d\n+++ /dev/null\n@@ -1 +0,0 @@\n-x",
        "diff --git a/o b/m\nsimilarity index 100%\nrename from o\nrename to m",
        "diff --git a/p.png b/p.png\nBinary files a/p.png and b/p.png differ",
      ].join("\n"),
    );
    expect(files.map((f) => [f.path, f.state, f.from, f.binary])).toEqual([
      ["n", "added", null, false],
      ["d", "deleted", null, false],
      ["m", "changed", "o", false],
      ["p.png", "changed", null, true],
    ]);
  });

  it("tells a file that is no text from an empty one and from one that is too large to compare", () => {
    const files = parsePatch(
      [
        "diff --git a/s.png b/s.png\nnew file mode 100644\nindex 0000000..1f2e3d4",
        "diff --git a/none b/none\nnew file mode 100644\nindex 0000000..e69de29",
        "diff --git a/app.js b/app.js",
        "diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755",
      ].join("\n"),
    );
    expect(files.map((f) => [f.path, f.binary, f.unread])).toEqual([
      ["s.png", true, undefined],
      ["none", false, undefined],
      ["app.js", false, true],
      ["run.sh", false, undefined],
    ]);
  });

  it("reads the sample's three files", () => {
    expect(parsePatch(patchAToB).map((f) => f.path)).toEqual([
      "src/checkout/CheckoutPage.tsx",
      "src/checkout/PayFooter.tsx",
      "src/layout/keyboardInset.ts",
    ]);
  });

  it("counts and numbers what the sample's change of the orders did", () => {
    const files = parsePatch(orderPatch);
    expect(files.map((f) => [f.path, f.added, f.removed])).toEqual([
      [ORDER_SERVICE, 4, 1],
      [ORDER_TESTS, 15, 0],
      [ORDER_FLOW, 8, 1],
    ]);
    const [handed] = task52().candidates;
    expect(handed).toMatchObject({ files: 3, added: 27, removed: 2 });
    // A line's number in the patch is its number in the file, which the threads go by.
    const after = orderFileAt(ORDER_TESTS, handed!.commit)!.split("\n");
    const line = files[1]!.hunks[0]!.lines.find((l) => l.after === 101)!;
    expect(line).toMatchObject({ kind: "added", text: "        clock.Now = new TimeOnly(22, 0);" });
    expect(after[100]).toBe(line.text);
  });
});
