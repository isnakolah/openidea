// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const HERE = new URL("./", import.meta.url);

it.each(["store", "pace", "model", "client"])("%s.ts can't move the window", (name) => {
  const source = readFileSync(new URL(`${name}.ts`, HERE), "utf8");
  expect(source).not.toMatch(/editorService|toolWindowService|executeAction|\.focus\(|scrollIntoView/i);
});
