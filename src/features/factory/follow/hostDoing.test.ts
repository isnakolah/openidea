import { expect, it } from "vitest";
import enMessages from "@/platform/locales/en.json";
import enTexts from "@/platform/locales/text/en.json";
import zhTexts from "@/platform/locales/text/zh.json";
import zhMessages from "@/platform/locales/zh.json";
import { HOST_DOING } from "./hostDoing";
import { tx } from "@/platform/i18n";
import { doing } from "./sentences";
import { step } from "./testing";
import type { WorkStep } from "./types";

it("has words in English and Chinese for all that a card says of a member", () => {
  for (const [key] of HOST_DOING as readonly (readonly [string, string])[]) {
    expect(enMessages, key).toHaveProperty([key]);
    expect(zhMessages, key).toHaveProperty([key]);
  }
});

it("is said by the window in the same words", () => {
  const of = (over: Partial<WorkStep>) => doing(step(1, { object: null, ...over }), tx);
  expect([
    of({ verb: "test" }),
    of({ verb: "check" }),
    of({ verb: "build" }),
    of({ verb: "sort" }),
    of({ verb: "plan" }),
    of({ verb: "ask" }),
    of({ verb: "handOver" }),
    of({ verb: "look" }),
  ]).toEqual(HOST_DOING.flatMap(([, text]) => (text!.includes("{") ? [] : [text])));
});

it("translates the sentences of a step", () => {
  // The rest is found by `textCatalog.test.ts`.
  for (const text of ["Edits {file}", "All {total} tests pass", "Made {count} commits, left {left} files out"]) {
    expect(enTexts).toHaveProperty([text]);
    expect(zhTexts).toHaveProperty([text]);
  }
});
