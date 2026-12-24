/** Each sample scene can be reached, and a browser test opens it. */
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { sceneGroups } from "./scene";

const names = sceneGroups.flatMap((group) => Object.keys(group));

it("gives each scene a name of its own", () => {
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});

it("has a browser test for each scene; add a new one to SCREENS in e2e/factory.spec.ts", () => {
  const specs = readdirSync("e2e")
    .filter((f) => f.endsWith(".spec.ts"))
    .map((f) => readFileSync(`e2e/${f}`, "utf8"))
    .join("\n");
  expect(names.filter((name) => !new RegExp(`\\b${name}\\b`).test(specs))).toEqual([]);
});
