import { afterEach, describe, expect, it, vi } from "vitest";
import type { Board, Switch } from "./board.ts";
import { mount, press, type Mounted } from "./runtime.ts";

const board = (
  template: string,
  logic = "class Component extends DCLogic {}",
  more: { name?: string; css?: string[]; switches?: Record<string, Switch> } = {},
): Board => ({ name: "Main", title: "", css: [], switches: {}, size: null, template, logic, ...more });

/** Logic that only answers with these values, written as code. */
const values = (code: string) => `class Component extends DCLogic { renderVals() { return ${code}; } }`;

let host: HTMLElement;
let mounted: Mounted | undefined;

function show(main: Board, props: Record<string, unknown> = {}, others: Board[] = []): HTMLElement {
  host = document.body.appendChild(document.createElement("div"));
  mounted = mount(host, Object.fromEntries([main, ...others].map((one) => [one.name, one])), "Main", props);
  return host;
}

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
});

describe("holes", () => {
  it("fills text and attributes by name, without running anything written in them", () => {
    show(
      board('<p title="{{ a.b }} of {{n}}">{{a.b}}: {{n}}</p><i>{{n + 1}}</i>', values("{ a: { b: 'x & y' }, n: 3 }")),
    );
    expect(host.innerHTML).toBe('<p title="x &amp; y of 3">x &amp; y: 3</p><i></i>');
    expect(mounted!.unresolved).toEqual(["Main: {{n + 1}}"]);
  });

  it("shows nothing for yes, no and nothing", () => {
    show(board("<p>{{yes}}{{no}}{{none}}{{zero}}</p>", values("{ yes: true, no: false, none: null, zero: 0 }")));
    expect(host.innerHTML).toBe("<p>0</p>");
  });

  it("leaves an attribute off for no or nothing, and writes yes and no where they are words", () => {
    show(
      board(
        '<button disabled="{{no}}" hidden="{{yes}}" aria-pressed="{{no}}" data-on="{{yes}}" title="{{at.none}}">A</button>',
        values("{ yes: true, no: false, at: { none: undefined } }"),
      ),
    );
    expect(host.innerHTML).toBe('<button hidden="" aria-pressed="false" data-on="true">A</button>');
    // It was said, so it is no mistake of the board.
    expect(mounted!.unresolved).toEqual([]);
  });

  it("takes values written out", () => {
    show(board("<p>{{ 'a' }}{{ 12 }}</p><sc-if value=\"{{ false }}\"><i>no</i></sc-if>"));
    expect(host.innerHTML).toBe("<p>a12</p>");
  });

  it("writes a style given as an object", () => {
    show(board('<p style="{{s}}">A</p>', values("{ s: { marginTop: 4, opacity: 0.5, '--p': 3, color: null } }")));
    expect(host.firstElementChild!.getAttribute("style")).toBe("margin-top: 4px; opacity: 0.5; --p: 3");
  });

  it("keeps names of SVG as they are", () => {
    show(board('<svg viewBox="0 0 {{n}} {{n}}"><path d="{{d}}"></path></svg>', values("{ n: 16, d: 'M0 0' }")));
    const path = host.querySelector("path")!;
    expect(path.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(host.innerHTML).toBe('<svg viewBox="0 0 16 16"><path d="M0 0"></path></svg>');
  });
});

describe("sc-if and sc-for", () => {
  it("shows a part or not", () => {
    show(
      board('<sc-if value="{{a}}"><b>a</b></sc-if><sc-if value="{{b}}"><b>b</b></sc-if>', values("{ a: 0, b: 'x' }")),
    );
    expect(host.innerHTML).toBe("<b>b</b>");
  });

  it("repeats, with the item, its number and the names around it", () => {
    show(
      board(
        '<sc-for list="{{rows}}" as="row"><p><sc-for list="{{row.cells}}" as="cell">{{$index}}{{cell}}{{end}} </sc-for></p></sc-for>',
        values("{ end: '!', rows: [{ cells: ['a', 'b'] }, { cells: ['c'] }] }"),
      ),
    );
    expect(host.innerHTML).toBe("<p>0a! 1b! </p><p>0c! </p>");
  });

  it("repeats rows of a table and options of a list, where a parser allows no other tags", () => {
    const loop = (inside: string) => `<sc-for list="{{list}}" as="one">${inside}</sc-for>`;
    show(
      board(
        `<table><tbody>${loop("<tr><td>{{one}}</td></tr>")}</tbody></table><select>${loop("<option>{{one}}</option>")}</select>`,
        values("{ list: [1, 2] }"),
      ),
    );
    expect(host.innerHTML).toBe(
      "<table><tbody><tr><td>1</td></tr><tr><td>2</td></tr></tbody></table>" +
        "<select><option>1</option><option>2</option></select>",
    );
  });

  it("repeats inside an SVG", () => {
    show(
      board(
        '<svg><sc-for list="{{list}}" as="x"><circle cx="{{x}}"></circle></sc-for></svg>',
        values("{ list: [1, 2] }"),
      ),
    );
    const circles = [...host.querySelectorAll("circle")];
    expect(circles.map((circle) => circle.getAttribute("cx"))).toEqual(["1", "2"]);
    expect(circles[0]!.parentElement!.localName).toBe("svg");
  });

  it("refuses a list that is none", () => {
    expect(() => show(board('<sc-for list="{{n}}" as="row"></sc-for>', values("{ n: 3 }")))).toThrow(
      'Main: the list of <sc-for as="row"> is not a list',
    );
  });
});

describe("the logic class", () => {
  const COUNTER = `class Component extends DCLogic {
    constructor(props) { super(props); this.state = { n: props.from }; }
    more() { this.setState((s) => ({ n: s.n + 1 })); }
    renderVals() { return { n: this.state.n, more: () => this.more() }; }
  }`;

  it("draws again after setState and keeps the elements that stay", () => {
    show(board('<button onClick="{{more}}">{{n}}</button>', COUNTER), { from: 4 });
    const button = host.querySelector("button")!;
    button.focus();
    button.click();
    expect(host.innerHTML).toBe("<button>5</button>");
    expect(host.querySelector("button")).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  it("keeps an element whose neighbour goes", () => {
    const logic = `class Component extends DCLogic {
      state = { open: true };
      renderVals() { return { open: this.state.open, close: () => this.setState({ open: false }) }; }
    }`;
    show(
      board('<sc-if value="{{open}}"><button>first</button></sc-if><button onClick="{{close}}">close</button>', logic),
    );
    const close = host.querySelectorAll("button")[1]!;
    close.click();
    expect([...host.children]).toEqual([close]);
  });

  it("calls the steps of its life, inner boards first", () => {
    const log = vi.fn();
    vi.stubGlobal("log", log);
    const steps = (name: string) => `class Component extends DCLogic {
      componentDidMount() { log("${name} mounted"); }
      componentDidUpdate(props, state) { log("${name} updated from " + props.at + " " + (state ? state.n : "-")); }
      componentWillUnmount() { log("${name} gone"); }
      renderVals() { return { at: this.state ? this.state.n : 0, on: !this.state, next: () => this.setState({ n: 1 }) }; }
    }`;
    const main = board(
      '<button onClick="{{next}}">x</button><dc-import name="Stays" at="{{at}}"></dc-import>' +
        '<sc-if value="{{on}}"><dc-import name="Goes"></dc-import></sc-if>',
      steps("Main"),
    );
    show(main, { at: "p" }, [
      board("<i></i>", steps("Stays"), { name: "Stays" }),
      board("<i></i>", steps("Goes"), { name: "Goes" }),
    ]);
    expect(log.mock.calls.flat()).toEqual(["Stays mounted", "Goes mounted", "Main mounted"]);
    log.mockClear();
    host.querySelector("button")!.click();
    expect(log.mock.calls.flat()).toEqual(["Goes gone", "Stays updated from 0 -", "Main updated from p -"]);
    log.mockClear();
    mounted!.unmount();
    mounted = undefined;
    expect(log.mock.calls.flat().sort()).toEqual(["Main gone", "Stays gone"]);
    vi.unstubAllGlobals();
  });

  it("can look its elements up once it is drawn, by id and by ref", () => {
    const logic = `class Component extends DCLogic {
      box = { current: null };
      componentDidMount() { this.setState({ said: document.getElementById("a").textContent + this.box.current.localName }); }
      renderVals() { return { box: this.box, said: this.state && this.state.said }; }
    }`;
    show(board('<b id="a">A</b><u ref="{{box}}">{{said}}</u>', logic));
    expect(host.innerHTML).toBe('<b id="a">A</b><u>Au</u>');
  });

  it("draws again after forceUpdate", () => {
    const logic = `class Component extends DCLogic {
      n = 0;
      renderVals() { return { n: this.n, more: () => { this.n++; this.forceUpdate(); } }; }
    }`;
    show(board('<button onClick="{{more}}">{{n}}</button>', logic));
    host.querySelector("button")!.click();
    expect(host.textContent).toBe("1");
  });

  it("names the board whose logic fails", () => {
    expect(() => show(board("<p></p>", "class Component extends DCLogic {"))).toThrow("Main: its logic fails");
    expect(() => show(board("<p></p>", values("missing.name")))).toThrow(
      "Main: renderVals() fails: missing is not defined",
    );
  });

  it("gives up on a board that draws itself again without end", () => {
    const logic =
      "class Component extends DCLogic { componentDidUpdate() { this.setState({}); } componentDidMount() { this.setState({}); } }";
    expect(() => show(board("<p></p>", logic))).toThrow("Main draws itself again without end");
  });
});

describe("fields", () => {
  it("has the value that is said, and hears each letter", () => {
    const logic = `class Component extends DCLogic {
      state = { q: "rel" };
      renderVals() { return { q: this.state.q, type: (e) => this.setState({ q: e.target.value.toUpperCase() }), yes: true, no: false }; }
    }`;
    show(
      board(
        '<input value="{{q}}" onChange="{{type}}"><textarea value="{{q}}"></textarea>' +
          '<input type="checkbox" checked="{{yes}}"><input type="checkbox" checked="{{no}}">' +
          '<select value="{{q}}"><option value="a">a</option><option value="{{q}}">q</option></select>',
        logic,
      ),
    );
    const field = host.querySelector("input")!;
    field.value = "release";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    expect(field.value).toBe("RELEASE");
    expect(host.querySelector("textarea")!.value).toBe("RELEASE");
    expect(host.querySelector("select")!.value).toBe("RELEASE");
    expect([...host.querySelectorAll<HTMLInputElement>("[type=checkbox]")].map((box) => box.checked)).toEqual([
      true,
      false,
    ]);
  });

  it("never leaves a handler in the markup", () => {
    show(board('<button onClick="{{go}}" onMouseEnter="{{go}}">A</button>', values("{ go: () => {} }")));
    expect(host.innerHTML).toBe("<button>A</button>");
  });
});

describe("boards inside boards", () => {
  const map = board("<i>{{env}} {{big}} {{theme}}</i>", values("{ ...this.props, big: typeof this.props.showAll }"), {
    name: "Map",
    css: [".map{}"],
    switches: { showAll: {}, theme: { options: ["Islands Dark"] } },
  });

  it("draws them in place, with values that stay what they are", () => {
    const main = board(
      '<p><dc-import name="Map" env="{{env}}" showAll="{{ask}}" hint-size="1px,1px"></dc-import></p>',
      values("{ env: 'prod', ask: () => 1 }"),
      { css: [".main{}"] },
    );
    show(main, { theme: "Islands Dark" }, [map]);
    expect(host.innerHTML).toBe("<p><i>prod function Islands Dark</i></p>");
    expect(mounted!.css()).toEqual([".main{}", ".map{}"]);
  });

  it("keeps what an inner board remembers while the outer one changes", () => {
    const inner = board(
      '<button onClick="{{more}}">{{n}}{{of}}</button>',
      `class Component extends DCLogic {
        state = { n: 0 };
        renderVals() { return { n: this.state.n, of: this.props.of, more: () => this.setState({ n: 1 }) }; }
      }`,
      { name: "Inner" },
    );
    const outer = board(
      '<a onClick="{{more}}">+</a><dc-import name="Inner" of="{{of}}"></dc-import>',
      `class Component extends DCLogic {
        state = { of: "a" };
        renderVals() { return { of: this.state.of, more: () => this.setState({ of: "b" }) }; }
      }`,
    );
    show(outer, {}, [inner]);
    host.querySelector("button")!.click();
    host.querySelector("a")!.click();
    expect(host.querySelector("button")!.textContent).toBe("1b");
  });

  it("refuses one that is not there, and one that shows itself", () => {
    expect(() => show(board('<dc-import name="Gone"></dc-import>'))).toThrow(
      "Main shows Gone, which is not in the folder",
    );
    expect(() => show(board('<dc-import name="Main"></dc-import>'))).toThrow("Main shows Main more than 5 boards deep");
  });
});

describe("time", () => {
  const PLAYER = `class Component extends DCLogic {
    state = { step: 0 };
    componentDidMount() { this.timer = setInterval(() => this.tick(), 1000); }
    componentWillUnmount() { clearInterval(this.timer); }
    tick() { this.setState((s) => ({ step: s.step + 1 })); if (this.state.step === 3) clearInterval(this.timer); }
    renderVals() { return { step: this.state.step, at: new Date(Date.now()).toISOString() }; }
  }`;

  it("stands still until it is told to go on", () => {
    show(board("<p>{{step}} {{at}}</p>", PLAYER));
    expect(host.textContent).toBe("0 2026-01-15T10:00:00.000Z");
    expect(mounted!.playing).toBe(true);
    mounted!.advance(999);
    expect(host.textContent).toContain("0 ");
    mounted!.advance(1);
    expect(host.textContent).toBe("1 2026-01-15T10:00:01.000Z");
    mounted!.advance(30_000);
    expect(host.textContent).toContain("3 2026-01-15T10:00:03.000Z");
    expect(mounted!.playing).toBe(false);
  });

  it("runs timers in the order they are due, with those they start", () => {
    const logic = `class Component extends DCLogic {
      state = { said: "" };
      componentDidMount() {
        const say = (word) => this.setState((s) => ({ said: s.said + word }));
        setTimeout(() => say("c"), 20);
        setTimeout((word) => { say(word); setTimeout(() => say("b"), 5); }, 10, "a");
        clearTimeout(setTimeout(() => say("never"), 1));
      }
      renderVals() { return this.state; }
    }`;
    show(board("<p>{{said}}</p>", logic));
    mounted!.advance(20);
    expect(host.textContent).toBe("abc");
  });
});

describe("clicking by words", () => {
  it("finds the innermost thing that says them, or that is called so", () => {
    const logic = `class Component extends DCLogic {
      renderVals() { return { said: this.state && this.state.said, a: () => this.setState({ said: "a" }), b: () => this.setState({ said: "b" }) }; }
    }`;
    show(
      board(
        '<div><button onClick="{{a}}"> Open\n It </button></div><button aria-label="Close" onClick="{{b}}"></button><p>{{said}}</p>',
        logic,
      ),
    );
    press(host, "Open It");
    expect(host.querySelector("p")!.textContent).toBe("a");
    press(host, "Close");
    expect(host.querySelector("p")!.textContent).toBe("b");
    expect(() => press(host, "Missing")).toThrow("nothing says “Missing”");
  });
});

it("leaves nothing behind", () => {
  show(board("<p>Hi</p>", undefined, { css: [".a{color:red}"] }));
  expect(document.head.textContent).toContain(".a{color:red}");
  mounted!.unmount();
  mounted = undefined;
  expect(host.innerHTML).toBe("");
  expect(document.head.textContent).not.toContain(".a{color:red}");
});
