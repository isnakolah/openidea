import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { JiraAttachment } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { DocText, MessageText, WrittenText } from "./MessageText";
import { LinkedText } from "./ui";

const fresh = useFactory.getInitialState();
const run = vi.spyOn(actions, "executeAction");

beforeEach(() => {
  const factory = tableForTwo();
  const [first, ...others] = factory.cards;
  const cards = [{ ...first!, ticket: "CRT-733" }, ...others];
  useFactory.setState({ ...fresh, factory: { ...factory, cards } }, true);
  run.mockReset();
  run.mockResolvedValue(true);
});
afterEach(() => useFactory.setState(fresh, true));

const file = (filename: string, size: number): JiraAttachment => ({
  id: filename,
  filename,
  mimeType: null,
  size,
  url: `https://jira.example.org/secure/attachment/1/${filename}`,
  created: null,
  author: null,
});

const PEOPLE = new Map([["noor.bakr", "Noor Bakr"]]);

const TICKET = `Trattoria Nove closes at 22:00. Three orders came in after that.

## What happens today

The page reads the hours **when it loads**, and \`POST /orders\` answers \`201 Created\`.

Orders after closing, last four weeks
| Shop | Closes | Late orders | What the guest saw |
| --- | --- | --- | --- |
| Trattoria Nove | 22:00 | 3 | Order accepted, then a refund email |
| Bar Lumen | 01:00 | 5 | Order accepted. Three guests came to a closed door |

### How to see it

1. Set the opening hours.
2. Place the order.

- A refused order is not charged.

> A guest should never have to call.
>
> Support review, March

\`\`\`json
{ "reason": "shop_closed" }
\`\`\`

[^friday-orders.csv] ![](closed-door.png)`;

const doc = (text: string, over: Partial<Parameters<typeof DocText>[0]> = {}) =>
  render(<DocText id="CRT-733" text={text} people={PEOPLE} {...over} />);

describe("a ticket", () => {
  it("has every part its writer gave it", async () => {
    const onFile = vi.fn();
    const { container } = doc(TICKET, { files: [file("friday-orders.csv", 6_000)], onFile });
    expect(screen.getByRole("heading", { name: "What happens today", level: 4 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How to see it", level: 5 })).toBeInTheDocument();
    expect(screen.getByText("when it loads").closest("b")).not.toBeNull();
    expect(screen.getByText("POST /orders").tagName).toBe("CODE");

    const table = screen.getByRole("region", { name: "Orders after closing, last four weeks" });
    expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(screen.getAllByText("Orders after closing, last four weeks")).toHaveLength(1);

    const [steps, points] = screen.getAllByRole("list");
    expect(steps!.tagName).toBe("OL");
    expect(within(steps!).getAllByRole("listitem")[1]).toHaveAttribute("data-mark", "2.");
    expect(points!.tagName).toBe("UL");

    const quote = container.querySelector("blockquote")!;
    expect(quote.querySelector("p")).toHaveTextContent("A guest should never have to call.");
    expect(quote.querySelector("footer")).toHaveTextContent("Support review, March");

    const code = container.querySelector("pre > code")!;
    expect(code.textContent).toBe('{ "reason": "shop_closed" }');
    await waitFor(() => expect(code.querySelector("[class^=tok-]")).not.toBeNull(), { timeout: 5_000 });

    const chip = screen.getByRole("button", { name: /friday-orders\.csv/ });
    expect(chip).toHaveTextContent("friday-orders.csv6 KB");
    expect(chip).toHaveAttribute("data-tooltip", "Attached in Jira. Opens here");
    fireEvent.click(chip);
    expect(onFile).toHaveBeenCalledWith("friday-orders.csv");
  });

  it("is not reshaped: no label is stressed, no paragraph is split, no name is changed", () => {
    const text = "Steps to take:\nOpen src/Orders/OrderService.cs. Then Tester-1 looks.\nNot checked: the card.";
    const { container } = doc(text);
    const [only, ...others] = container.querySelectorAll("p");
    expect(others).toEqual([]);
    expect(only!.textContent).toBe(text);
    expect(container.querySelector("b, code")).toBeNull();
  });

  it("shows a table that was written without a head, and names its columns by their place", () => {
    doc("|  |  |\n| --- | --- |\n| Bar Lumen | 5 |\n| Casa Verde | 1 |");
    expect(screen.queryAllByRole("columnheader")).toEqual([]);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("separator", { name: "Width of Column 2" })).toBeInTheDocument();
  });

  it("leaves code of a language nobody knows as it is", async () => {
    const { container } = doc("```qwertz-9\nlet x = 1\n```\n\n```\nplain\n```");
    await Promise.resolve();
    const codes = [...container.querySelectorAll("pre > code")];
    expect(codes.map((c) => c.innerHTML)).toEqual(["let x = 1", "plain"]);
  });

  it("mentions people by their name, and by their login when nobody knows it", () => {
    const { container } = doc("Ask @noor.bakr or @sam.okoro, not noor@example.org.");
    expect(container).toHaveTextContent("Ask @Noor Bakr or @sam.okoro, not noor@example.org.");
  });

  it("breaks a line where Jira's or HTML's writer did", () => {
    const { container } = doc("Open the page.\\\\ Wait.<br>Pay with `a<br>b`.");
    expect(container.querySelector("p")!.textContent).toBe("Open the page.\nWait.\nPay with a<br>b.");
  });

  it("shows only the first lines of its first paragraph when asked to", () => {
    const { container } = doc("## Why\n\nThe page reads\nthe hours, see [^hours.png].\n\nMore.", { lines: 2 });
    const p = container.querySelector("p")!;
    expect(container.children).toHaveLength(1);
    expect(p.textContent).toBe("The page reads\nthe hours, see hours.png.");
    expect(p.style.maxHeight).toBe("40px");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("what a text refers to", () => {
  const link = (name: string) => screen.getByRole("button", { name });

  it("opens the team's task for a ticket, else the ticket", () => {
    const { cards } = useFactory.getState().factory!;
    doc("CRT-733 and CRT-741, not UTF-8 or fix/CRT-733-refuse.");
    expect(screen.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(link("CRT-733"));
    expect(run).toHaveBeenLastCalledWith("factory.task.open", { task: cards[0]!.id });
    fireEvent.click(link("CRT-741"));
    expect(run).toHaveBeenLastCalledWith("factory.ticket.open", { key: "CRT-741" });
  });

  it("names a task by its ticket, also in a message and in a line of the factory", () => {
    const { cards } = useFactory.getState().factory!;
    const [named, plain] = cards;
    const text = `#${named!.id}, then #${plain!.id}. PR #${plain!.id} and #99999 are others.`;
    const said = `CRT-733, then #${plain!.id}. PR #${plain!.id} and #99999 are others.`;
    for (const view of [
      <DocText key="d" id="d" text={text} />,
      <MessageText key="m" text={text} />,
      <LinkedText key="l">{text}</LinkedText>,
    ]) {
      const { container, unmount } = render(view);
      expect(container).toHaveTextContent(said);
      expect(screen.getAllByRole("button")).toHaveLength(2);
      unmount();
    }
  });

  it("knows a task that is set aside", () => {
    const { factory } = useFactory.getState();
    const [card, ...cards] = factory!.cards;
    useFactory.setState({ factory: { ...factory!, cards, setAside: [card!] } });
    render(<LinkedText>{`It waits for #${card!.id}.`}</LinkedText>);
    fireEvent.click(link("CRT-733"));
    expect(run).toHaveBeenLastCalledWith("factory.task.open", { task: card!.id });
  });

  it("opens the page of a ticket here when its address is written", () => {
    doc("See [the other one](https://jira.example.org/browse/CRT-741) and https://example.org/browse/ABC-1.");
    fireEvent.click(link("the other one"));
    expect(run).toHaveBeenLastCalledWith("factory.ticket.open", { key: "CRT-741" });
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.org/browse/ABC-1");
  });
});

describe("a comment between others", () => {
  /** What the words take, as the page would measure it. */
  const high = (px: number) => vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(px);
  afterEach(() => vi.restoreAllMocks());

  it("is whole and without a control while it is not long", () => {
    high(260);
    render(<WrittenText text={TICKET} people={PEOPLE} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  it("shows its start when it is long, and all of it on demand", () => {
    high(900);
    const { container } = render(<WrittenText text={TICKET} people={PEOPLE} />);
    const cut = () => container.querySelector<HTMLElement>("[style*=max-height]");
    const more = screen.getByRole("button", { name: "Show All" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    // By it the page keeps the start in place when it opens (`holdOnClick`).
    expect(more.parentElement).toHaveAttribute("data-unfolds");
    expect(more.parentElement).not.toHaveTextContent("and more text");
    expect(cut()!.style.maxHeight).toBe("200px");
    fireEvent.click(more);
    expect(more).toHaveTextContent("Show Less");
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(cut()).toBeNull();
    fireEvent.click(more);
    expect(cut()).not.toBeNull();
  });

  it("opens when the keyboard goes to something under the cut", () => {
    high(900);
    const { container } = render(<WrittenText text="See [it](https://example.test/a)." />);
    const link = screen.getByRole("link");
    const at = (el: Element, bottom: number) =>
      vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ bottom } as DOMRect);
    at(container.querySelector("[style*=max-height]")!, 200);
    at(link, 180);
    fireEvent.focus(link);
    expect(screen.getByRole("button", { name: "Show All" })).toBeInTheDocument();
    at(link, 600);
    fireEvent.focus(link);
    expect(screen.getByRole("button", { name: "Show Less" })).toBeInTheDocument();
  });

  it("takes escaped tags as text and never as HTML", () => {
    const { container } = render(<WrittenText text={"Use \\<details\\> or <b>bold</b>, not `\\<x\\>`."} />);
    expect(container).toHaveTextContent("Use <details> or <b>bold</b>, not \\<x\\>.");
    expect(container.querySelector("details, b")).toBeNull();
  });

  it("reads Jira's own marks only where the text is from Jira", () => {
    const text = "Closed.\\\\ Wait for [Noor](~noor.bakr).";
    const { container, rerender } = render(<WrittenText text={text} people={PEOPLE} format="jira" />);
    expect(container.querySelector("p")!.textContent).toBe("Closed.\nWait for @Noor Bakr.");
    rerender(<WrittenText text={text} people={PEOPLE} />);
    expect(container.querySelector("p")!.textContent).not.toContain("\n");
  });
});

it("mentions somebody whose login is an e-mail address, whole", () => {
  const people = new Map([["jdoe@example.org", "Jo Doe"]]);
  const { container } = doc("Ask @jdoe@example.org. Mail noor@example.org.", { people });
  expect(container).toHaveTextContent("Ask @Jo Doe. Mail noor@example.org.");
  expect(screen.getByText("@Jo Doe")).toBeInTheDocument();
});

it("names nobody by the id of Azure DevOps", () => {
  const id = "6a5f1c2e-0b1d-4c3a-9e8f-001122334455";
  const { container, rerender } = render(<WrittenText text={`@<${id}>, look.`} />);
  expect(container).toHaveTextContent("@somebody, look.");
  rerender(<WrittenText text={`@<${id}>, look.`} people={new Map([[id, "Noor Bakr"]])} />);
  expect(container).toHaveTextContent("@Noor Bakr, look.");
});

describe("a reference at the end of a line", () => {
  /** What no line break can come into. */
  const units = (text: string) => {
    const { container, unmount } = render(<WrittenText text={text} />);
    const found = [...container.querySelectorAll("[class*=unit]")].map((u) => u.textContent);
    const all = container.textContent;
    unmount();
    return [found, all];
  };

  it("keeps its brackets, its quotes and its stops", () => {
    expect(units("After (CRT-733), “CRT-741”; see CRT-733's own and CRT-741.")[0]).toEqual([
      "(CRT-733),",
      "“CRT-741”;",
      "CRT-733's",
      "CRT-741.",
    ]);
    expect(units("见（CRT-733）、CRT-741。")[0]).toEqual(["（CRT-733）、", "CRT-741。"]);
    expect(units("CRT-733 (later)")[0]).toEqual([]);
  });

  it("lets a list wrap between its items alone", () => {
    const text = "CRT-733, CRT-741, CRT-719 and (CRT-733).";
    expect(units(text)).toEqual([["CRT-733,", "CRT-741,", "(CRT-733)."], text]);
  });

  it("does so inside marks and across their ends", () => {
    const text = "(**CRT-733**), **see CRT-741**. ~~CRT-733, CRT-741~~!";
    expect(units(text)).toEqual([
      ["(CRT-733),", "CRT-741.", "CRT-733,", "CRT-741!"],
      "(CRT-733), see CRT-741. CRT-733, CRT-741!",
    ]);
  });
});

it("names a ticket once when the sentence has its key and its task", () => {
  const said = `Ida Holm commented on CRT-733; it is on #${tableForTwo().cards[0]!.id}.`;
  const { container } = render(
    <>
      <MessageText text={said} />
      <p>
        <LinkedText>{said}</LinkedText>
      </p>
    </>,
  );
  expect(container.textContent).toBe("Ida Holm commented on CRT-733.".repeat(2));
});

it("says that a line of code goes on to the right", () => {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
  const { container } = render(<MessageText text={"Run this:\n```\na long line\n```"} />);
  expect(container.querySelector("pre")).toHaveAttribute("data-more-right");
  vi.restoreAllMocks();
  run.mockResolvedValue(true);
});
