// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { findPrivate, readPrivateWords, wordsBeside } from "./privacy.ts";

/** Put together here, so that this file holds none of what it looks for. */
const join = (separator: string, ...parts: (string | number)[]) => parts.join(separator);
const mail = join("@", "ida.holm", "initech.dev");

it.each([
  ["a mail address", mail],
  ["a mail address", mail.replace("@", "&#64;")],
  ["an id of a tenant or a resource", join("-", "12345678", "1234", "1234", "1234", "123456789012")],
  ["a folder of somebody's computer", join("/", "", "Users", "someone", "dev")],
  ["a folder of somebody's computer", join("\\", "C:", "Users", "someone")],
  ["an address in a private network", join(".", 10, 1, 2, 3)],
  ["an address in a private network", join(".", 172, 20, 0, 7)],
  ["an organisation in an address", join("/", "https://dev.azure.com", "initech", "Shop")],
  ["an organisation in an address", join("/", "github.com", "initech", "shop")],
  ["an organisation in an address", join(".", "initech", "atlassian", "net")],
  ["an organisation in an address", `https://${join(".", "initech-dev", "visualstudio", "com")}`],
  ["an organisation in an address", join("/", "github.com", "acme-initech", "orders")],
  ["a host", join(".", "acrsharedprod", "azurecr", "io")],
  ["a host", join(".", "db01", "initech", "internal")],
  ["a host", `https://${join(".", "shop", "initech", "se")}/cart`],
  ["a ticket key", `${join("-", "ABC", 42)}: the cart`],
  // These only look like a sample.
  ["a mail address", join("@", "noor", "notexample.com")],
  ["a mail address", join("@", "noor", "example.com.initech.dev")],
  ["a mail address", join("@", "noor", "test.initech.dev")],
  ["an id of a tenant or a resource", join("-", "00000001", "0000", "4000", "8000", "00000000000a")],
  ["an id of a tenant or a resource", join("-", "499b84ac", "1321", "427f", "aa17", "267ca6975799")],
  ["a ticket key", join("-", "GPL", 4711)],
  ["a ticket key", join("-", "ORDX", 7)],
])("finds %s", (kind, value) => {
  expect(findPrivate(`<p>before</p><td class="who"><b>x</b> ${value}</td>`)).toEqual([{ kind, place: "<b>" }]);
});

it.each([
  "Noor Bakr and Ida Holm, noor@example.com, ida@mail.example.com",
  "a0000000-0000-4000-8000-000000000001",
  // The same for every customer of Azure DevOps.
  "az rest --resource 499b84ac-1321-427f-aa17-267ca6975798",
  "00000000-0000-0000-0000-000000000000, 00000000-1234-4abc-8def-1234567890AB",
  "https://acme-dev.visualstudio.com, https://contoso.atlassian.net, https://code.visualstudio.com",
  "git@ssh.dev.azure.com:v3/Acme/Orders, logo@2x.png, https://example.com/home/start",
  "GPL-3, GPL-3.0-only, LGPL-2, AGPL-3, MPL-2.0, BSD-3-Clause, CC-BY-4",
  "unicode-range: U+FB01-02, x-AB-1",
  "http://localhost:5173/orders, http://127.0.0.1:5173, 127.0.0.1, noor@localhost",
  "https://dev.azure.com/Acme/Orders, github.com/contoso/shop",
  "psql-orders-dev.postgres.database.azure.com and acracme.example",
  "https://example.com/home, https://issuer.orders.example, http://localhost:5290/x, http://www.w3.org/2000/svg",
  "settings.local.json and a class called Shop.internals",
  "ORD-123, UTF-8, ISO-8859, SHA-256, CVE-2026",
  "version 10.0.100 and 110.1.2.3",
  '<path d="M1 10.5.5.5"></path>',
])("lets samples and look-alikes pass: %s", (text) => {
  expect(findPrivate(text)).toEqual([]);
});

it.each([
  "example.com",
  "example.org",
  "mail.example.net",
  "shop.orders.test",
  "orders.example",
  "orders.invalid",
  "orders.localhost",
  "ORDERS.TEST",
])("lets mail addresses and hosts at %s pass", (host) => {
  expect(findPrivate(`noor@${host} https://${host}/orders http://${host}:8080`)).toEqual([]);
});

it("accepts the samples of a topic", () => {
  const text = join(".", "acrshared", "azurecr", "io");
  expect(findPrivate(text)).toHaveLength(1);
  expect(findPrivate(text, { samples: ["acrshared"] })).toEqual([]);
  // The registry of the Azure boards is made up.
  expect(findPrivate("acrsharednpeus.azurecr.io/orders-api", { samples: ["acrsharednpeus"] })).toEqual([]);
});

it("never says what it found, only where, and each place once", () => {
  const found = findPrivate(`<li class="mail row">${mail}, ${mail}</li><li>${mail}</li>`);
  expect(found.map(({ place }) => place)).toEqual(['<li class="mail row">', "<li>"]);
  expect(JSON.stringify(found)).not.toContain("initech");
});

it("looks for the words of the private list, whole and in any case", () => {
  const words = ["Globex Trading", "zed", "north-star"];
  expect(findPrivate("the North-Star team", { words })).toHaveLength(1);
  expect(findPrivate("At GLOBEX trading", { words })).toEqual([
    { kind: "a word of the private list", place: "its text" },
  ]);
  expect(findPrivate("organized", { words })).toEqual([]);
});

it("lets the book, and no built-in sample, overrule the private list", () => {
  expect(wordsBeside(["Globex", "Acme"], ["GLOBEX"])).toEqual(["Acme"]);
  expect(findPrivate("Acme", { words: ["Acme"] })).toHaveLength(1);
});

it("reads the private list, and does not go on without one that was named", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "convert-"));
  try {
    const file = path.join(folder, "words.txt");
    writeFileSync(file, "# clients\nGlobex\n\n  Initech \n");
    expect(readPrivateWords(file)).toEqual(["Globex", "Initech"]);
    expect(() => readPrivateWords(path.join(folder, "gone.txt"))).toThrow("OPENIDEA_PRIVATE_WORDS");
    expect(readPrivateWords(undefined)).toEqual([]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
