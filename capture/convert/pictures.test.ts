// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MOST_PICTURE, PictureFolder, Pictures } from "./pictures.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "convert-"));
  writeFileSync(path.join(folder, "2cd54f.jpg"), "photo");
  writeFileSync(path.join(folder, "notes.txt"), "no picture");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("finds a file by the last part of an address, with or without its ending", () => {
  const pictures = new PictureFolder([folder]);
  const file = path.join(folder, "2cd54f.jpg");
  expect(pictures.find("/_blob/2cd54f")).toBe(file);
  expect(pictures.find("https://example.com/a/2cd54f.jpg?x=1")).toBe(file);
  expect(pictures.find("/_blob/other")).toBeNull();
  expect(pictures.find("notes.txt")).toBeNull();
  expect(() => new PictureFolder([path.join(folder, "gone")])).toThrow("There is no folder of pictures");
});

it("turns every address of a style sheet into a picture of the book", () => {
  const pictures = new Pictures(new PictureFolder([folder]));
  const css = pictures.inStyles(
    `.a{mask:url("data:image/svg+xml,%3Csvg%20a='1'/%3E") no-repeat;background:url(/_blob/2cd54f)}` +
      `.b{background:url(data:image/png;base64,AAEC);filter:url(#blur)}.c{background:url(/_blob/gone) red}`,
  );
  expect(css.replace(/[0-9a-f]{32}/g, "*")).toBe(
    ".a{mask:url(book:pictures/*.svg) no-repeat;background:url(book:pictures/*.jpg)}" +
      ".b{background:url(book:pictures/*.png);filter:url(#blur)}.c{background:none red}",
  );
  expect([...pictures.taken.values()].map(({ bytes }) => bytes.toString("latin1"))).toEqual([
    "<svg a='1'/>",
    "photo",
    "\u0000\u0001\u0002",
  ]);
  expect([...pictures.missing]).toEqual(["/_blob/gone"]);
});

it("refuses a picture the book would not take", () => {
  const pictures = new Pictures(new PictureFolder([]));
  expect(() => pictures.keep("a.png", Buffer.alloc(MOST_PICTURE + 1))).toThrow("more than the book takes");
});
