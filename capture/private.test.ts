// @vitest-environment node
import { expect, it } from "vitest";
import { privateIn, privateWords, type Computer } from "./private.ts";

const computer: Computer = {
  root: "/home/ibsen/dev/product",
  home: "/home/ibsen",
  user: "ibsen",
  host: "oak-desk.local",
  gitName: "Ida Ibsen",
  gitMail: "ida@example.com",
};
const words = privateWords(computer);

it("finds the computer that runs the capture, and never repeats the word", () => {
  for (const [text, kind] of [
    [`<p>/home/ibsen/dev/product/src</p>`, "the checkout's folder"],
    [`<p>/home/ibsen/notes</p>`, "the home folder"],
    [`<p>Signed in as Ibsen.</p>`, "the user of this computer"],
    [`<p>oak-desk</p>`, "the name of this computer"],
    [`<p>By Ida Ibsen</p>`, "the name git writes"],
    [`<p>ida@example.com</p>`, "the address git writes"],
  ] as const) {
    const found = privateIn(text, words);
    expect(found, text).toContain(kind);
    expect(found.join(" ")).not.toMatch(/ibsen|oak-desk|ida@/i);
  }
});

it("does not take samples for private, nor a word inside another", () => {
  expect(privateIn(`<p class="ibsenite">Noor Bakr changed /Users/noor/dev/orders, ORD-123</p>`, words)).toEqual([]);
});

it("says nothing about names every build machine has", () => {
  const runner = privateWords({ root: "/w/product", home: "/w", user: "runner", host: "localhost" });
  expect(privateIn("<p>The runner on localhost</p>", runner)).toEqual([]);
});
