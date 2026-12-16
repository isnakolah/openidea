// @vitest-environment node
/** The Python trace hook, with small stand-ins for the libraries it changes as an API imports them. */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("../crates/ide-host/src/api_trace/python", import.meta.url));
const PYTHON = process.platform === "win32" ? "python" : "python3";
const TRACE = "0af7651916cd43dd8448eb211c80319c";
const PARENT = `00-${TRACE}-${"1".repeat(16)}-01`;

const FILES = {
  // The environment's own hook must still run.
  "site-packages/sitecustomize.py": `print("own hook")`,
  "site-packages/starlette/__init__.py": "",
  "site-packages/starlette/applications.py": `
class Starlette:
    def __init__(self, endpoint): self.endpoint = endpoint
    async def __call__(self, scope, receive, send):
        scope["route"] = type("Route", (), {"path": "/todos/{id}"})
        await self.endpoint()
        await send({"type": "http.response.start", "status": 201})
`,
  "site-packages/asyncpg/__init__.py": "",
  "site-packages/asyncpg/connection.py": `
class Connection:
    async def fetch(self, query, *args):
        if "nope" in query: raise ValueError('relation "nope" does not exist')
        return []
`,
  "app.py": `
import asyncio, logging, sys
from starlette.applications import Starlette
from asyncpg.connection import Connection
log = logging.getLogger("todos")
logging.basicConfig(level=logging.INFO)
async def endpoint():
    log.info("making %s", "a todo")
    await Connection().fetch("select * from todo where id = $1", 424242)
    try: await Connection().fetch("select * from nope")
    except ValueError: log.warning("no table", exc_info=True)
async def failing(): raise RuntimeError("no luck")
async def send(message): pass
async def call(app, headers): await app({"type": "http", "method": "GET", "path": "/todos/7", "headers": headers}, None, send)
async def main():
    traced = [(b"traceparent", b"${PARENT}")]
    await call(Starlette(endpoint), traced)
    await call(Starlette(endpoint), [(b"user-agent", b"Python-urllib/3.13")])
    try: await call(Starlette(failing), [])
    except RuntimeError: pass
    try: await call(Starlette(failing), traced)
    except RuntimeError: pass
asyncio.run(main())
`,
};

interface Entry {
  kind: string;
  trace: string;
  text?: string;
  level?: string;
  error?: string;
  file?: string;
  line?: number;
  status?: number;
  method?: string;
  path?: string;
  agent?: string;
}
let dir = "";
let entries: Entry[] = [];
let run: ReturnType<typeof spawnSync>;

describe.skipIf(spawnSync(PYTHON, ["--version"]).status !== 0)("python", () => {
  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "openidea trace ")));
    for (const [name, text] of Object.entries(FILES)) {
      mkdirSync(join(dir, name, ".."), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    const trace = join(dir, "trace.jsonl");
    run = spawnSync(PYTHON, ["app.py"], {
      cwd: dir,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        PYTHONPATH: [HOOK, join(dir, "site-packages")].join(delimiter),
        PYTHONDONTWRITEBYTECODE: "1",
        OPENIDEA_TRACE_FILE: trace,
        OPENIDEA_TRACE_ROOT: dir,
      },
    });
    entries = readFileSync(trace, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Entry);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const of = (kind: string) => entries.filter((e) => e.kind === kind);

  it("runs the app as before, the environment's own hook included", () => {
    expect(run.stderr).not.toContain('Traceback (most recent call last):\n  File "app.py"');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("own hook");
  });

  it("records the requests with their route and status, and only the end of one without a trace id", () => {
    expect(entries[0]?.kind).toBe("start");
    expect(of("request").map((e) => [e.trace, e.text, e.status])).toEqual([
      [TRACE, "/todos/{id}", 201],
      ["", "/todos/{id}", 201],
      ["", "/todos/{id}", 500],
      [TRACE, "/todos/{id}", 500],
    ]);
    expect(of("request")[1]).toMatchObject({ method: "GET", path: "/todos/7", agent: "Python-urllib/3.13" });
    expect(entries.slice(1).filter((e) => !e.trace && e.kind !== "request")).toEqual([]);
  });

  it("records queries with the project's line and the error, and the values bound to them", () => {
    expect(of("sql").map((e) => e.text)).toEqual(["select * from todo where id = $1", "select * from nope"]);
    expect(of("sql")[0]).toMatchObject({ file: join(dir, "app.py"), line: 9 });
    expect(of("sql")[1]!.error).toContain("does not exist");
    expect(entries.find((e) => e.kind === "sql")).toMatchObject({ values: [["$1", "424242"]] });
  });

  it("records the log, and an error nobody handled with its stack", () => {
    expect(of("log").map((e) => [e.level, e.text])).toEqual([
      ["Information", "making a todo"],
      ["Warning", "no table"],
      ["Error", "RuntimeError: no luck"],
    ]);
    expect(of("log")[2]!.error).toContain("in failing");
  });
});
