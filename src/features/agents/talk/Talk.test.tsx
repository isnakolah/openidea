import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TalkProps } from "@/workbench/contributions";
import { typeIn, textOf } from "../composerTesting";
import { emptyDraft } from "../composerModel";
import { updateComposer } from "../store";
import { Talk } from "./Talk";

vi.mock("../place/RecipientChoice", () => ({ RecipientChoice: () => null }));
vi.mock("../imageNormalize", async (load) => ({
  ...(await load<object>()),
  normalizeImageFile: async (file: File) => ({ name: file.name, mimeType: "image/png", data: "iVBORw0KGgo=" }),
}));

const send = vi.fn<TalkProps["send"]>();
const PEOPLE = [
  { name: "builder-1", detail: "Builder 1, builds one task at a time", icon: "role-builder" },
  { name: "tester", detail: "Tester, runs the checks", icon: "role-tester" },
];

function show(over: Partial<TalkProps> = {}) {
  render(
    <Talk
      id="lead"
      root="/p"
      lines={[]}
      working={null}
      placeholder="Message the Lead"
      off={null}
      send={send}
      {...over}
    />,
  );
  return screen.getByRole("textbox", { name: "Message" });
}

beforeEach(() => {
  updateComposer("talk:lead", emptyDraft());
  send.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);

it("offers whom the message can name after an @, and writes the name", async () => {
  const box = show({ people: PEOPLE });
  typeIn(box, "@bui");
  const list = await screen.findByRole("listbox");
  const [builder] = within(list).getAllByRole("option");
  expect(builder).toHaveTextContent("@builder-1");
  expect(builder).toHaveTextContent("Builder 1, builds one task at a time");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(textOf(box).trim()).toBe("@builder-1");
});

it("keeps a picture beside the words, with a way to leave it out, and names none in them", async () => {
  const box = show();
  typeIn(box, "It looks like this");
  const file = new File(["x"], "late-order.png", { type: "image/png" });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => void fireEvent.change(input, { target: { files: [file] } }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove Image" })).toBeInTheDocument());
  expect(textOf(box)).toBe("It looks like this");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send" })));
  expect(send).toHaveBeenCalledWith({
    text: "It looks like this",
    files: [],
    images: [expect.objectContaining({ name: "late-order.png" })],
  });
});

/** The rule of `selector`, as the browser reads it. */
const rule = (file: string, selector: string) => {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, at]) =>
    at!.split(",").some((one) => one.trim() === selector),
  );
  expect(found.length, selector).toBeGreaterThan(0);
  return found.map(([, , body]) => body).join("\n");
};

it("keeps Send and + in the window however long the message is, and the talk in view over it", () => {
  const talk = "src/features/agents/talk/Talk.module.css";
  const composer = "src/features/agents/Composer.module.css";
  // The box has a share of the window; what is in it shrinks down to the text, which scrolls.
  expect(rule(talk, ".talk .area")).toMatch(/flex: none;[\s\S]*max-height: max\(44%, \d+px\);/);
  expect(rule(talk, ".talk .area .box.box")).toMatch(/flex: 0 1 auto;[\s\S]*min-height: 0;/);
  for (const part of [".fieldWrap", ".field"])
    expect(rule(composer, part)).toMatch(/flex-direction: column;[\s\S]*min-height: 0;/);
  expect(rule(composer, ".field :global(.cm-editor)")).toContain("min-height: 0;");
  expect(rule(composer, ".bar")).toContain("flex: none;");
  // No question and no message is drawn over the last lines said.
  expect(rule(talk, ".talk .streams")).toMatch(/min-height: 72px;[\s\S]*overflow: hidden;/);
  // The parts these rules are for carry their classes.
  const box = show();
  const [area, frame] = [box.closest('[class*="area"]'), box.closest('[class*="box"]')];
  expect(area).not.toBeNull();
  expect(area!.contains(frame)).toBe(true);
  expect(screen.getByRole("log").parentElement!.className).toContain("streams");
});
