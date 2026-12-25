import { expect, it } from "vitest";
import { hostName, webPage, webPlace } from "./places";

const AZURE = "https://dev.azure.com/example/project/_git/payments";

it("makes the page of a repository from the address the network keeps", () => {
  expect(webPage({ id: "payments", remote: "dev.azure.com/example/project/payments" }, null)).toBe(AZURE);
  expect(webPage({ id: "payments", remote: AZURE }, null)).toBe(AZURE);
  expect(webPage({ id: "payments", remote: "github.com/example/payments" }, null)).toBe(
    "https://github.com/example/payments",
  );
  expect(webPage({ id: "payments", remote: "git.example.test/payments" }, null)).toBeNull();
  expect(webPage({ id: "payments", remote: "file:/dev/payments" }, null)).toBeNull();
  expect(webPage({ id: "payments", remote: null }, null)).toBeNull();
});

it("leads to a line at its commit, and to a folder", () => {
  expect(hostName(AZURE)).toBe("Azure DevOps");
  expect(webPlace(AZURE, { path: "src/A b.cs", line: 17, commit: "4e1c09b" })).toBe(
    `${AZURE}?path=/src/A%20b.cs&version=GC4e1c09b&line=18&lineEnd=19&lineStartColumn=1&lineEndColumn=1`,
  );
  const github = "https://github.com/example/payments";
  expect(webPlace(github, { path: "src/A.cs", line: 17, commit: "4e1c09b" })).toBe(
    `${github}/blob/4e1c09b/src/A.cs#L18`,
  );
  // The first line is a line too.
  expect(webPlace(github, { path: "src/A.cs", line: 0 })).toBe(`${github}/blob/HEAD/src/A.cs#L1`);
  expect(webPlace(github, { path: "src/Rules/" })).toBe(`${github}/tree/HEAD/src/Rules`);
  expect(webPlace("https://git.example.test/payments", { path: "src/A.cs" })).toBeNull();
});
