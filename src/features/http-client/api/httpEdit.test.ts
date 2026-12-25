import { describe, expect, it } from "vitest";
import { emptyStep } from "./flowFile";
import {
  addCheck,
  addPass,
  addStep,
  applyEdits,
  changeStep,
  makeFlow,
  moveStepTo,
  removeCheck,
  removePass,
  removeStep,
  setBody,
  setFlow,
  setHeader,
  setMethod,
  setUrl,
  whyNot,
  type Edits,
} from "./httpEdit";
import { parseHttp, type HttpFile, type HttpStep } from "./httpFile";
import { FLOW, HOSTILE, PLAIN } from "./httpSamples";

const STATUS = { subject: "status", op: "is", value: "204" } as const;
const PASS = { from: "items[0].id", name: "itemId" };
const NEW = emptyStep({ title: "New", method: "PUT", url: "/new", body: '{\n  "a": 1\n}', checks: [STATUS] });

const plain = (s: HttpStep) => ({
  // Without a title or a name, the request itself is its title.
  ...{
    title: s.title === `${s.method} ${s.url}` ? "" : s.title,
    id: s.id,
    needs: s.needs,
    as: s.as,
    method: s.method,
    url: s.url,
    headers: s.headers,
  },
  ...{ body: s.body, script: s.script, preamble: s.preamble, after: s.after },
  checks: s.checks.map(({ subject, op, value, name }) => ({ subject, op, value, name })),
  passes: s.passes.map(({ from, name }) => ({ from, name })),
});

const ownText = (file: HttpFile, s: HttpStep) => file.text.slice(s.span.from, s.span.to).trim();

/** The edits hold together, and nothing but step `at` changed. */
function sound(text: string, edits: Edits, at: number | null): HttpFile {
  expect(edits).not.toBeNull();
  let last = 0;
  for (const e of edits!) {
    expect(e.from).toBeGreaterThanOrEqual(last);
    expect(e.to).toBeGreaterThanOrEqual(e.from);
    last = e.to;
  }
  const next = applyEdits(text, edits!);
  const [before, after] = [parseHttp(text), parseHttp(next)];
  expect(next.startsWith("\uFEFF")).toBe(text.startsWith("\uFEFF"));
  if (text.includes("\r\n")) expect(next.replace(/\r\n/g, "")).not.toContain("\n");
  else expect(next).not.toContain("\r");
  expect(/\n$/.test(next) || !next).toBe(/\n$/.test(text) || !next);
  if (at !== null) {
    expect(after.steps.length).toBe(before.steps.length);
    before.steps.forEach((s, i) => i !== at && expect(ownText(after, after.steps[i]!)).toBe(ownText(before, s)));
    expect(after.steps[at]!.carries).toEqual(before.steps[at]!.carries);
    expect(after.head).toBe(before.head);
  }
  return after;
}

const CHANGES: Record<string, (f: HttpFile, at: number) => [Edits, (s: ReturnType<typeof plain>) => object]> = {
  method: (f, at) => [setMethod(f, at, "PATCH"), (s) => ({ ...s, method: "PATCH" })],
  url: (f, at) => [setUrl(f, at, "{{host}}/x?y=1&z=2"), (s) => ({ ...s, url: "{{host}}/x?y=1&z=2" })],
  "part of the url": (f, at) => {
    const url = `${f.steps[at]!.url}0`;
    return [setUrl(f, at, url), (s) => ({ ...s, url })];
  },
  "a new header": (f, at) => [
    setHeader(f, at, "X-New", "é 1"),
    (s) => ({ ...s, headers: [...s.headers, ["X-New", "é 1"]] }),
  ],
  "a header's value": (f, at) => {
    const name = f.steps[at]!.headers[0]?.[0] ?? "X-First";
    return [setHeader(f, at, name, "b"), (s) => ({ ...s, headers: [[name, "b"], ...s.headers.slice(1)] })];
  },
  "no header": (f, at) => [
    setHeader(f, at, f.steps[at]!.headers[0]?.[0] ?? "none", null),
    (s) => ({ ...s, headers: s.headers.slice(1) }),
  ],
  body: (f, at) => [setBody(f, at, '{\n  "b": "ü"\n}'), (s) => ({ ...s, body: '{\n  "b": "ü"\n}' })],
  "no body": (f, at) => [setBody(f, at, ""), (s) => ({ ...s, body: "" })],
  title: (f, at) => [changeStep(f, at, { ...f.steps[at]!, title: "Other" }), (s) => ({ ...s, title: "Other" })],
  name: (f, at) => [
    changeStep(f, at, { ...f.steps[at]!, id: "other", title: "T" }),
    (s) => ({ ...s, id: "other", title: "T" }),
  ],
  needs: (f, at) => [changeStep(f, at, { ...f.steps[at]!, needs: ["a", "b"] }), (s) => ({ ...s, needs: ["a", "b"] })],
  "sign-in": (f, at) => [
    changeStep(f, at, { ...f.steps[at]!, as: "none", title: "T" }),
    (s) => ({ ...s, as: "none", title: "T" }),
  ],
  "a new check": (f, at) => [
    addCheck(f, at, STATUS),
    (s) => ({ ...s, checks: [...s.checks, { ...STATUS, name: "Status is 204" }] }),
  ],
  "a new passed value": (f, at) => [addPass(f, at, PASS), (s) => ({ ...s, passes: [...s.passes, PASS] })],
};

describe.each(Object.entries(HOSTILE))("%s", (name, text) => {
  const file = parseHttp(text);
  const each = file.steps.map((_, i) => i);

  it.each(Object.keys(CHANGES))("changes %s and nothing else", (change) => {
    for (const at of each) {
      const [edits, want] = CHANGES[change]!(file, at);
      // Nothing can be added to a script without an end.
      if (name === "script never closed" && at === 0 && /new (?:check|passed)/.test(change)) {
        expect(edits).toBeNull();
        continue;
      }
      const after = sound(text, edits, at);
      expect(plain(after.steps[at]!)).toEqual(want(plain(file.steps[at]!)));
    }
  });

  it("adds a check and takes it out again", () => {
    for (const at of each) {
      const edits = addCheck(file, at, STATUS);
      if (!edits) continue;
      const added = parseHttp(applyEdits(text, edits));
      const back = applyEdits(added.text, removeCheck(added, at, added.steps[at]!.checks.length - 1)!);
      if (name !== "body between scripts" && name !== "script on one line") expect(back).toBe(text);
      else expect(back.replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
    }
  });

  it("adds a step anywhere, and takes it out again", () => {
    for (let after = -1; after < file.steps.length; after++) {
      const added = sound(text, addStep(file, NEW, after), null);
      expect(added.steps.map(plain).filter((_, i) => i !== after + 1)).toEqual(
        // Another step before the first request gives that one a `###`, so its file has one more head.
        file.steps.map(plain),
      );
      expect(added.steps[after + 1]).toMatchObject({ title: "New", method: "PUT", url: "/new", body: NEW.body });
      const back = parseHttp(applyEdits(added.text, removeStep(added, after + 1)));
      expect(back.steps.map(plain)).toEqual(file.steps.map(plain));
    }
  });

  it("removes a step and leaves the others as written", () => {
    for (const at of each) {
      const after = sound(text, removeStep(file, at), null);
      expect(after.steps.map((s) => ownText(after, s))).toEqual(
        file.steps.filter((_, i) => i !== at).map((s) => ownText(file, s)),
      );
      expect(after.runs.map((r) => r.target)).toEqual(file.runs.map((r) => r.target));
      expect(after.variables.map((v) => v.name)).toEqual(file.variables.map((v) => v.name));
    }
  });

  it("moves a step", () => {
    for (const from of each)
      for (const to of each) {
        const after = sound(text, moveStepTo(file, from, to), null);
        const order = each.filter((i) => i !== from).toSpliced(to, 0, from);
        const what = (s: HttpStep) => ({
          method: s.method,
          url: s.url,
          headers: s.headers,
          body: s.body,
          script: s.script,
        });
        expect(after.steps.map(what)).toEqual(order.map((i) => what(file.steps[i]!)));
      }
  });

  it("becomes a flow by one line on top", () => {
    const after = sound(text, makeFlow(file, "Orders"), null);
    expect(after.title).toBe("Orders");
    expect(after.steps.map(plain)).toEqual(file.steps.map(plain));
    if (file.title === null) expect(after.text.replace(/^(\uFEFF?)# @flow Orders\r?\n(?:\r?\n)?/, "$1")).toBe(text);
  });
});

describe("how it is written", () => {
  const after = (text: string, edits: Edits) => applyEdits(text, edits!);

  it("changes nothing for nothing", () => {
    for (const text of Object.values(HOSTILE)) {
      const file = parseHttp(text);
      file.steps.forEach((s, i) => expect(changeStep(file, i, s)).toEqual([]));
    }
  });

  it("touches only the characters that differ", () => {
    const file = parseHttp(FLOW);
    const size = (e: Edits) => e!.map((x) => [FLOW.slice(x.from, x.to), x.insert]);
    expect(size(setUrl(file, 1, "{{host}}/api/v1/orders/{{orderId}}?expand=items&page=2"))).toEqual([["1", "2"]]);
    expect(size(setBody(file, 0, '{ "title": "CRT-734", "count": 2 }'))).toEqual([["3", "4"]]);
    expect(size(setHeader(file, 0, "content-type", "application/xml"))).toEqual([["json", "xml"]]);
  });

  it("writes a check the way the file writes them, and keeps a name someone chose", () => {
    const flow = after(FLOW, addCheck(parseHttp(FLOW), 0, { subject: "title", op: "isSet", value: "" }));
    expect(flow).toContain(
      'client.test("title is set", function () {\n  client.assert(response.body.title != null);\n});\nclient.global.set(',
    );
    const short = "### A\nGET /a\n";
    expect(after(short, addCheck(parseHttp(short), 0, STATUS))).toBe(
      '### A\nGET /a\n\n> {%\nclient.test("Status is 204", () => client.assert(response.status === 204));\n%}\n',
    );
    const step = parseHttp(FLOW).steps[1]!;
    expect(
      after(FLOW, changeStep(parseHttp(FLOW), 1, { ...step, checks: [{ ...step.checks[0]!, value: '"CRT-1"' }] })),
    ).toContain('  client.test("title", () => client.assert(response.body.title === "CRT-1"));\n');
    const own = parseHttp(FLOW).steps[0]!;
    expect(after(FLOW, changeStep(parseHttp(FLOW), 0, { ...own, checks: [STATUS] }))).toContain(
      'client.test("Status is 204", function () {\n  client.assert(response.status === 204);\n});',
    );
  });

  it("changes and takes out a passed value", () => {
    const file = parseHttp(FLOW);
    const step = file.steps[0]!;
    expect(after(FLOW, changeStep(file, 0, { ...step, passes: [{ name: "id", from: "data.id" }] }))).toContain(
      'client.global.set("id", response.body.data.id);\n// kept',
    );
    const none = after(FLOW, removePass(file, 0, 0));
    expect(none).toBe(FLOW.replace('client.global.set("orderId", response.body.id);\n', ""));
  });

  it("refuses what the format can't hold, and says why", () => {
    const file = parseHttp(FLOW);
    for (const body of ["a\n### b", "> x", "a\n>> b", "< {% x"]) {
      expect(setBody(file, 0, body)).toBeNull();
      expect(whyNot({ ...file.steps[0]!, body })).toMatch(/^A line of the body can't start with/);
    }
    expect(setBody(file, 0, "a\n< ./file.json")).not.toBeNull();
    expect(setUrl(file, 0, " ")).toBeNull();
    expect(setHeader(file, 0, "a b", "c")).toBeNull();
    expect(addCheck(file, 0, { subject: "id", op: "is", value: '"half' })).toBeNull();
    expect(addPass(file, 0, { from: "id", name: 'a"b' })).toBeNull();
    expect(addStep(file, emptyStep({ url: "" }))).toBeNull();
  });

  it("puts a step before the `###` that closes a file", () => {
    const text = "### A\nGET /a\n\n###\n";
    const next = after(text, addStep(parseHttp(text), emptyStep({ title: "B", url: "/b" })));
    expect(next).toBe("### A\nGET /a\n\n### B\nGET /b\n\n###\n");
    expect(after("", addStep(parseHttp(""), emptyStep({ title: "B", url: "/b" })))).toBe("### B\nGET /b\n");
  });

  it("writes and takes out the flow's own lines", () => {
    const file = parseHttp(FLOW);
    expect(after(FLOW, setFlow(file, { title: "T", as: null }))).toBe(
      FLOW.replace("# @flow Ship an order\n# @as Noor\n", "# @flow T\n"),
    );
    const made = after(PLAIN, setFlow(parseHttp(PLAIN), { title: "T", as: "Noor" }));
    expect(made).toBe(`# @flow T\n# @as Noor\n\n${PLAIN}`);
  });
});
