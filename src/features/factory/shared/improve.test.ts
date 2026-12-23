import { afterEach, expect, it } from "vitest";
import { registerActions } from "@/platform/actions";
import { improve, improvedOf, improvePrompt } from "./improve";

let off = () => {};
afterEach(() => off());

const answering = (run: (arg: { text: string; onAnswer: (a: string) => void }) => unknown) => {
  off = registerActions([
    { id: "agents.askAside", title: "Ask", run: ({ arg }) => run(arg as Parameters<typeof run>[0]) as Promise<void> },
  ]);
};

it("takes the comment out of what it came in", () => {
  expect(improvedOf("```md\nThanks, Ida.\n```")).toBe("Thanks, Ida.");
  expect(improvedOf("<comment>\nThanks, Ida.\n</comment>")).toBe("Thanks, Ida.");
  expect(improvedOf("Improved comment: Thanks, Ida.")).toBe("Thanks, Ida.");
  expect(improvedOf("Run:\r\n```\nls\n```")).toBe("Run:\n```\nls\n```");
});

it("asks for the same content, and gives the answer", async () => {
  let asked = "";
  answering(({ text, onAnswer }) => {
    asked = text;
    onAnswer("Thanks, Ida.");
  });
  expect(await improve(" thx ida ", new AbortController().signal)).toBe("Thanks, Ida.");
  expect(asked).toBe(improvePrompt("thx ida"));
});

it("says so when nobody can answer", async () => {
  answering(() => undefined);
  expect(await improve("thx", new AbortController().signal)).toBeNull();
});

it("leaves the words alone after a stop, whatever comes later", async () => {
  const turn = new AbortController();
  answering(async ({ onAnswer }) => {
    await new Promise((done) => setTimeout(done, 5));
    onAnswer("Too late");
  });
  const asked = improve("thx", turn.signal);
  turn.abort();
  expect(await asked).toBeNull();
});
