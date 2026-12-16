// @vitest-environment node
/** The Node trace hook on a real server: its requests, log and queries land in the file, by trace id. */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("../crates/ide-host/src/api_trace/node.cjs", import.meta.url));
const TRACE = "0af7651916cd43dd8448eb211c80319c";

/** A `pg` with the shape of the real one: promises, callbacks, and `{ text, values }`. */
const PG = `
class Client {
  query(config, values, callback) {
    const cb = typeof values === "function" ? values : callback;
    const text = typeof config === "string" ? config : config.text;
    const error = text.includes("nope") ? new Error('relation "nope" does not exist') : null;
    if (cb) return void setTimeout(() => cb(error, { rows: [] }), 3);
    return new Promise((ok, no) => setTimeout(() => (error ? no(error) : ok({ rows: [] })), 3));
  }
}
module.exports = { Client };`;

const APP = `
const http = require("node:http");
const { Client } = require("pg");
const client = new Client();
const server = http.createServer(async (req, res) => {
  console.log("handling", req.url);
  await client.query({ text: "select * from todo where id = $1", values: [42] });
  await new Promise((r) => client.query("update todo set done = true", r));
  await client.query("select * from nope").catch((e) => console.error(e));
  console.log("after a callback and a rejection");
  res.statusCode = 201;
  res.end("{}");
});
server.listen(0, "127.0.0.1", async () => {
  const url = "http://127.0.0.1:" + server.address().port;
  await fetch(url + "/traced", { method: "POST", headers: { traceparent: "00-${TRACE}-${"1".repeat(16)}-01" } });
  await fetch(url + "/plain?token=1", { method: "POST", headers: { "user-agent": "curl/8" } });
  setTimeout(() => process.exit(0), 50);
});`;

interface Entry {
  kind: string;
  trace: string;
  text?: string;
  level?: string;
  error?: string;
  file?: string;
  line?: number;
  ms?: number;
  status?: number;
  method?: string;
  path?: string;
  agent?: string;
}
let dir = "";
let entries: Entry[] = [];
let output = "";

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "openidea trace ")));
  mkdirSync(join(dir, "node_modules/pg"), { recursive: true });
  writeFileSync(join(dir, "node_modules/pg/index.js"), PG);
  writeFileSync(join(dir, "app.cjs"), APP);
  const trace = join(dir, "trace.jsonl");
  const child = spawn(process.execPath, ["app.cjs"], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      NODE_OPTIONS: `--require "${HOOK}"`,
      OPENIDEA_TRACE_FILE: trace,
      OPENIDEA_TRACE_ROOT: dir,
    },
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d: Buffer) => (output += d.toString()));
  await new Promise((r) => child.on("exit", r));
  entries = readFileSync(trace, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Entry);
}, 20_000);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const of = (kind: string) => entries.filter((e) => e.kind === kind);

it("says the API is watched, and of a request without a trace id keeps only who asked for what", () => {
  expect(entries[0]?.kind).toBe("start");
  expect(of("request")).toHaveLength(2);
  expect(of("request")[0]).toMatchObject({ trace: TRACE, status: 201, method: "POST", path: "/traced" });
  expect(of("request")[1]).toMatchObject({ trace: "", status: 201, method: "POST", path: "/plain", agent: "curl/8" });
  expect(entries.slice(1).filter((e) => e.trace !== TRACE)).toEqual([of("request")[1]]);
});

it("records each query once with its time, its line and the database's error", () => {
  expect(of("sql").map((e) => e.text)).toEqual([
    "select * from todo where id = $1",
    "update todo set done = true",
    "select * from nope",
  ]);
  expect(of("sql")[0]).toMatchObject({ file: join(dir, "app.cjs"), line: 7 });
  expect(of("sql")[0]!.ms).toBeGreaterThan(1);
  expect(of("sql")[2]!.error).toContain("does not exist");
  // Bound values can be anything, a password too.
  expect(entries.find((e) => e.kind === "sql")).toMatchObject({ values: [["$1", "42"]] });
});

it("records the log with its level, and the app prints what it always did", () => {
  expect(of("log").map((e) => [e.level, e.text])).toEqual([
    ["Information", "handling /traced"],
    ["Error", 'Error: relation "nope" does not exist'],
    ["Information", "after a callback and a rejection"],
  ]);
  expect(of("log")[1]!.error).toContain("at ");
  expect(output.match(/handling/g)).toHaveLength(2);
});
