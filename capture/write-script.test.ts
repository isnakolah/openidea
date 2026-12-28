// @vitest-environment node
import { expect, it } from "vitest";
import { scripts, stale } from "./write-script.ts";

it("has written what the built-in browser runs: `pnpm gen:capture`", () => {
  expect(stale()).toEqual([]);
});

it("notices a source that has changed since", () => {
  const files = scripts();
  const [first] = Object.keys(files);
  expect(stale((file) => (file === first ? `${files[file]}// old` : files[file]!))).toEqual([first]);
  expect(
    stale(() => {
      throw new Error("not there");
    }),
  ).toEqual(Object.keys(files));
});

it("writes scripts a page can run", () => {
  for (const text of Object.values(scripts())) {
    expect(text).not.toMatch(/^(?:import|export) /m);
    // oxlint-disable-next-line no-new-func -- only whether it can be read
    expect(() => new Function(text)).not.toThrow();
  }
});
