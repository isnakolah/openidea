import { describe, expect, it } from "vitest";
import { parseFlow, printFlow } from "./flowFile";
import { formProblem, lineAt, parseHttp, stepAt } from "./httpFile";
import { FLOW, HOSTILE, PLAIN } from "./httpSamples";

const said = (text: string) => parseHttp(text).problems.map((p) => [p.line, p.message, p.blocks]);

describe("parseHttp", () => {
  it("finds every part of a step in the text", () => {
    const file = parseHttp(FLOW);
    const [create, read, clean] = file.steps;
    const at = (s: { from: number; to: number }) => FLOW.slice(s.from, s.to);
    expect([file.title, file.as, file.steps.length]).toEqual(["Ship an order", "Noor", 3]);
    expect(at(create!.requestSpan)).toBe("POST {{host}}/api/v1/orders");
    expect(at(create!.span)).toBe(FLOW.slice(FLOW.indexOf("### Create"), FLOW.indexOf("### Read")));
    expect(create!.at.body.map(at)).toEqual(['{ "title": "CRT-733", "count": 2 }']);
    expect(create!.at.headers.map((h) => [at(h.name), at(h.value)])).toEqual(create!.headers);
    expect(create!.checks.map((c) => [c.name, c.line, at(c.at.condition)])).toEqual([
      ["Status is 201", 15, "response.status === 201"],
    ]);
    expect(create!.passes.map((p) => [p.name, p.from, p.line, at(p.at.value)])).toEqual([
      ["orderId", "id", 18, "response.body.id"],
    ]);
    expect(create!.sets).toEqual([{ name: "orderId", line: 18 }]);
    expect(create!.carries.join("\n")).toContain("kept: the warehouse needs it");
    expect(read!.url).toBe("{{host}}/api/v1/orders/{{orderId}}?expand=items&page=1");
    expect(read!.uses.map((u) => [u.name, at(u.span)])).toEqual([
      ["host", "{{host}}"],
      ["orderId", "{{orderId}}"],
    ]);
    expect([read!.after, read!.body, read!.checks[0]!.name]).toEqual([[">> ./last.json"], "", "title"]);
    expect(clean!.carries).toEqual([]);
  });

  it("tells the file's own lines from the first request's", () => {
    const file = parseHttp(PLAIN);
    expect(file.head).toBe("@host = https://orders.example.test\n\n# Requests for the warehouse");
    expect(file.steps.map((s) => [s.title, s.method, s.url])).toEqual([
      ["ping", "GET", "{{host}}/ping"],
      ["GET https://orders.example.test/orders", "GET", "https://orders.example.test/orders"],
      ["Spaced   title", "POST", "{{host}}/orders?size={{size}}"],
    ]);
    expect(file.steps[2]!.headers).toEqual([
      ["Content-Type", "text/plain"],
      ["X-Empty", ""],
    ]);
    expect(file.steps[2]!.body).toBe("first line\n\n   second line, after a blank one\n< ./more.txt");
    expect(file.variables.map((v) => [v.name, v.value])).toEqual([
      ["host", "https://orders.example.test"],
      ["size", "3"],
    ]);
  });

  it("counts `run` lines as the backend does", () => {
    const file = parseHttp(HOSTILE["run lines"]!);
    expect(file.runs.map((r) => [r.request, r.target])).toEqual([
      [0, "./setup.http"],
      [1, "#login (@user=noor)"],
    ]);
    expect(file.steps.map((s) => s.request)).toEqual([2, 3]);
  });

  it("does not take a comment for an address, nor text in a script for a request", () => {
    const file = parseHttp("// see /orders\n< {%\nGET /no\n%}\nPROPFIND /files\n");
    expect(file.steps.map((s) => [s.method, s.url])).toEqual([["PROPFIND", "/files"]]);
  });

  it("reads the same whatever the line ends", () => {
    const plain = (text: string) =>
      parseFlow(text).steps.map(({ title, method, url, headers, body, checks, passes, script, needs, id }) => ({
        ...{ title, method, url, headers, body, checks, passes, script, needs, id },
      }));
    expect(plain(HOSTILE["windows line ends"]!)).toEqual(plain(FLOW));
    expect(plain(HOSTILE["byte-order mark"]!)).toEqual(plain(FLOW));
  });

  it.each(Object.entries(HOSTILE))("reads back what it prints: %s", (_name, text) => {
    const flow = parseFlow(text);
    const again = parseFlow(printFlow(flow));
    const plain = (f: typeof flow) =>
      f.steps.map(({ line: _l, requestLine: _r, endLine: _e, request: _q, title, preamble: _p, ...s }) => ({
        ...s,
        title: title.trim(),
        script: s.script.replace(/\s+/g, " "),
      }));
    expect(plain(again)).toEqual(plain(flow));
  });

  it("finds the step and the line at an offset", () => {
    const file = parseHttp(FLOW);
    expect([0, FLOW.indexOf("signIn"), FLOW.length].map((o) => stepAt(file, o))).toEqual([-1, 0, 2]);
    expect(lineAt(file.lines, FLOW.indexOf("### Create"))).toBe(4);
  });
});

describe("problems", () => {
  it("names what is not sent, and still shows the form", () => {
    const text = HOSTILE["unfinished request"]!;
    expect(said(text)).toEqual([[1, "Type a path after DELETE", false]]);
    expect(formProblem(parseHttp(text))).toBeNull();
    expect(said("### A\nGET /a\nno header\n\nbody\n")).toEqual([
      [2, "This is no header. Leave an empty line above the body.", false],
    ]);
    expect(said("### A\nhello\n")).toEqual([[1, "This line is no request, and it is not sent", false]]);
  });

  it("names a request that `# @needs` can't find, unless a file is imported", () => {
    expect(said(HOSTILE["two of one name"]!)).toEqual([[9, "More than one request is called a", false]]);
    expect(said("### A\n# @needs b\nGET /a\n")).toEqual([[1, "No request here is called b", false]]);
    expect(said(FLOW)).toEqual([]);
    // A title is a name too.
    expect(said("### Log in\nGET /in\n### login\nGET /b\n### C\n# @needs login\nGET /c\n")).toEqual([]);
  });

  it("falls back to Source for what the whole file is refused for", () => {
    for (const [text, line] of [
      ["### A\n< {%\nx\n\n### B\nGET /b\n", 1],
      ["### A\n< {% x %} y\nGET /a\n", 1],
      ["### A\n< {% x %}\n\n### B\nGET /b\n", 1],
      ["### A\nGET /a\n< {%\n// %}\n", 3],
    ] as const)
      expect(formProblem(parseHttp(text))?.line).toBe(line);
    // A handler that isn't closed takes the rest of its request, as when it is sent.
    expect(formProblem(parseHttp(HOSTILE["script never closed"]!))).toBeNull();
  });
});

it("reads 5,000 lines fast enough to do it while typing", () => {
  const text = FLOW.repeat(Math.ceil(5000 / FLOW.split("\n").length));
  parseHttp(text);
  const times = Array.from({ length: 7 }, () => {
    const from = performance.now();
    parseHttp(text);
    return performance.now() - from;
  }).sort((a, b) => a - b);
  console.info(`parseHttp: ${text.split("\n").length} lines in ${times[3]!.toFixed(1)} ms`);
  expect(times[3]).toBeLessThan(150);
});
