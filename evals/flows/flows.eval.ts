/**
 * `pnpm eval:flows [-t aspnet]`: Claude builds flows for the sample APIs, as *Build All* asks it
 * to, with the IDE's own tools on a real `openidea-server`. Then bugs are planted one at a time
 * and the flows run again: a flow that fails found the bug, one that fails without a bug is a
 * false alarm. Writes `evals/flows/last.json`, which `pnpm release:prepare` reads.
 *
 * Needs `cargo build -p ide-host --bin openidea-server`, Claude Code signed in, and each stack's
 * tools. `SAVE_BASELINE=1` keeps the score as the one later runs are compared with.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, test } from "vitest";
import { commands } from "@/bindings";
import { registerAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { call } from "@/platform/ipc";
import { openProject, useProject } from "@/platform/project";
import { activate as activateHttp } from "@/features/http-client";
import { activate as activateMcp } from "@/features/mcp";
import { refreshEndpoints } from "@/features/http-client/endpointsWindow/store";
import { provideEditorService, provideToolWindowService } from "@/workbench/contributions";
import { buildAll } from "@/features/http-client/api/create";
import { buildPlan, usePlans } from "@/features/http-client/api/plans";
import { entries, loadApi, useApi } from "@/features/http-client/api/project";
import { keep, useProposals, type Proposal } from "@/features/http-client/api/proposals";
import { runFlow } from "@/features/http-client/api/send";
import { connectDesktop } from "../../smoke/desktop";
import { Server } from "../../smoke/server";
import { SAMPLES, type Sample } from "./samples";
import { scoreOf, table, worse, type Counted, type Scores } from "./score";
import { sourcesHash } from "./sources";

const here = import.meta.dirname;
const BASELINE = join(here, "baseline.json");
const LAST = join(here, "last.json");
const readScores = (path: string): Scores =>
  existsSync(path) ? ((JSON.parse(readFileSync(path, "utf8")) as { scores: Scores }).scores ?? {}) : {};

const scores: Scores = {};
let cleanup: (() => unknown)[] = [];
afterEach(async () => {
  // oxlint-disable-next-line no-await-in-loop -- the API stops before its folder goes
  for (const f of cleanup.toReversed()) await f();
  cleanup = [];
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

const has = (program: string) => {
  try {
    execFileSync("which", [program], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

class Api {
  private child: ChildProcess | null = null;
  private said = "";
  private readonly sample: Sample;
  private readonly root: string;
  private readonly port: number;

  constructor(sample: Sample, root: string, port: number) {
    this.sample = sample;
    this.root = root;
    this.port = port;
  }

  async start(): Promise<void> {
    const { command, env } = this.sample.start(this.port);
    this.said = "";
    // A group of its own: `dotnet run` and Gradle start the API as a child.
    this.child = spawn(command[0]!, command.slice(1), {
      cwd: this.root,
      env: { ...process.env, ...env },
      detached: true,
    });
    for (const out of [this.child.stdout, this.child.stderr]) out?.on("data", (d) => (this.said += String(d)));
    const end = Date.now() + 180_000;
    while (Date.now() < end) {
      if (this.child.exitCode !== null) break;
      // oxlint-disable-next-line no-await-in-loop -- waits for it to answer
      if (await this.answers()) return;
      // oxlint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error(`${this.sample.id} didn't start: ${this.said.slice(-2000)}`);
  }

  private async answers(): Promise<boolean> {
    try {
      return (await fetch(`http://localhost:${this.port}${this.sample.ready}`)).ok;
    } catch {
      return false;
    }
  }

  async stop(): Promise<void> {
    const { child } = this;
    this.child = null;
    if (!child?.pid) return;
    const gone = new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r(null)));
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // It ended by itself.
    }
    await Promise.race([gone, new Promise((r) => setTimeout(r, 10_000))]);
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Nothing is left of it.
    }
    const end = Date.now() + 10_000;
    // oxlint-disable-next-line no-await-in-loop -- the port is free again
    while (Date.now() < end && (await this.answers())) await new Promise((r) => setTimeout(r, 100));
  }
}

interface Asked {
  text: string;
  context: { body?: string }[];
}

/** Claude Code, with the IDE's tools and its own reading tools, as a chat in the IDE has them. */
function askClaude(root: string, asked: Asked, mcp: { url: string; token: string }) {
  const config = join(root, "..", "mcp.json");
  writeFileSync(
    config,
    JSON.stringify({
      mcpServers: { OpenIDEA: { type: "http", url: mcp.url, headers: { Authorization: `Bearer ${mcp.token}` } } },
    }),
    { mode: 0o600 },
  );
  const prompt = [asked.text, ...asked.context.map((c) => c.body)].filter(Boolean).join("\n\n");
  const tools = ["list_endpoints", "get_request_details", "send_request", "run_flow", "plan_flows", "propose_flow"];
  return new Promise<{ ms: number; tokens: number; said: string }>((resolve, reject) => {
    const started = Date.now();
    const child = spawn(
      "claude",
      [
        "-p",
        "--output-format",
        "json",
        "--strict-mcp-config",
        "--mcp-config",
        config,
        "--setting-sources",
        "project",
        "--no-session-persistence",
        "--tools",
        "Read,Glob,Grep",
        "--allowedTools",
        ["Read", "Glob", "Grep", ...tools.map((t) => `mcp__OpenIDEA__${t}`)].join(","),
        ...(process.env.EVAL_MODEL ? ["--model", process.env.EVAL_MODEL] : []),
      ],
      { cwd: root, env: { ...process.env, MCP_TOOL_TIMEOUT: "600000" } },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (err += String(d)));
    child.on("error", reject);
    child.on("exit", (code) => {
      try {
        const said = JSON.parse(out) as {
          is_error?: boolean;
          result?: string;
          usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number };
        };
        if (said.is_error) throw new Error(said.result);
        const u = said.usage ?? {};
        resolve({
          ms: Date.now() - started,
          // What was read again from the cache isn't new work.
          tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
          said: said.result ?? "",
        });
      } catch (e) {
        reject(new Error(`claude ended with ${code}: ${err.slice(-1000) || out.slice(-1000)}`, { cause: e }));
      }
    });
    child.stdin.end(prompt);
  });
}

async function openSample(sample: Sample) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `openidea-flows-${sample.id}-`)));
  cleanup.push(() => (process.env.KEEP ? console.log(`kept ${base}`) : rmSync(base, { recursive: true, force: true })));
  const root = join(base, sample.id);
  cpSync(sample.dir, root, { recursive: true, filter: (p) => !/\/(?:bin|obj|build|\.venv|\.gradle)(?:\/|$)/.test(p) });
  for (const [program, ...args] of sample.prepare) execFileSync(program!, args, { cwd: root, stdio: "pipe" });
  const port = await freePort();
  mkdirSync(join(root, "http"), { recursive: true });
  writeFileSync(join(root, "http/api.json"), JSON.stringify({ address: `http://localhost:${port}` }, null, 2));
  const api = new Api(sample, root, port);
  cleanup.push(() => api.stop());
  await api.start();

  const server = await Server.start(join(base, "home"));
  cleanup.push(() => server.close());
  cleanup.push(connectDesktop(server));
  await openProject(root);
  await call(commands.projectTrustSet(root, true, false));
  useProject.setState({ project: { ...useProject.getState().project!, trusted: true } });
  await call(commands.settingsSet("global", "mcpServer.enabled", "true"));
  // What the workbench's shell says while a project is open.
  setContext("projectOpen", true);
  provideEditorService({ openInput: async () => {}, openFile: async () => {}, closeInput: async () => {} } as never);
  provideToolWindowService({ show: () => {} } as never);
  const asked: Asked[] = [];
  cleanup.push(registerAction({ id: "agents.enqueue", title: "x", run: ({ arg }) => void asked.push(arg as Asked) }));
  for (const off of [activateHttp(), activateMcp()]) if (off) cleanup.push(off);
  await refreshEndpoints();
  await loadApi();
  return { root, api, asked };
}

const runFlows = async () => {
  const out: { title: string; passed: boolean; why: string }[] = [];
  for (const f of useApi.getState().flows) {
    // oxlint-disable-next-line no-await-in-loop -- they share the API's data
    const run = await runFlow(f.path, { text: f.text, title: f.title });
    const bad = run.results.find((r) => r.state === "failed");
    out.push({
      title: f.title,
      passed: run.passed,
      why: bad ? (bad.error ?? bad.checks.find((c) => !c.passed)?.name ?? `${bad.status}`) : "",
    });
  }
  return out;
};

for (const sample of SAMPLES)
  test.skipIf(!has(sample.needs))(sample.id, () =>
    judge(sample).catch((e: unknown) => {
      // At once, and not only after everything has been torn down.
      console.log(e);
      throw e;
    }),
  );

async function judge(sample: Sample): Promise<void> {
  const { root, api, asked } = await openSample(sample);
  expect(entries().length).toBeGreaterThan(5);
  const status = await call(commands.mcpServerStatus());
  if (!status.url || !status.token) throw new Error(`The IDE's tools aren't served: ${status.error}`);

  // Everything in the plan is wanted.
  cleanup.push(
    usePlans.subscribe((s) => {
      // After the call that shows it has begun to wait.
      for (const p of s.list) setTimeout(() => void buildPlan(p.id));
    }),
  );
  // Why a flow wasn't good at once: what to improve in what Claude is told.
  cleanup.push(
    useProposals.subscribe((s, was) => {
      for (const p of s.list)
        if (p.state === "fixing" && was.list.find((w) => w.id === p.id)?.state !== "fixing")
          console.log(`Try ${p.tries} of ${p.title}:\n${p.proof?.problems.map((r) => `- ${r}`).join("\n")}`);
    }),
  );
  await buildAll(["All"]);
  const said = await askClaude(root, asked[0]!, { url: status.url, token: status.token });
  const proposed = [...useProposals.getState().list];
  const good = proposed.filter((p: Proposal) => p.state === "ready");
  console.log(proposed.map((p) => `${p.title}: ${p.state}, try ${p.tries}`).join("\n"), `\n${said.said}`);
  // oxlint-disable-next-line no-await-in-loop -- each reloads the project's flows
  for (const p of good) await keep(p.id);
  expect(useApi.getState().flows.length).toBe(good.length);

  // On the API as it should be, with nothing left from before.
  await api.stop();
  await api.start();
  const clean = [...(await runFlows()), ...(await runFlows())].filter((r) => !r.passed);
  const alarms = new Set([
    ...clean.map((r) => r.title),
    ...proposed.filter((p) => p.state === "bug").map((p) => p.title),
  ]);
  for (const r of clean) console.log(`False alarm: ${r.title}: ${r.why}`);

  let found = 0;
  for (const bug of sample.bugs) {
    const file = join(root, bug.file);
    const text = readFileSync(file, "utf8");
    /* oxlint-disable no-await-in-loop -- one bug at a time, on one port */
    await api.stop();
    writeFileSync(
      file,
      text.replace(bug.find, () => bug.replace),
    );
    await api.start();
    const caught = (await runFlows()).filter((r) => !r.passed && !alarms.has(r.title));
    writeFileSync(file, text);
    /* oxlint-enable no-await-in-loop */
    if (caught.length) found++;
    console.log(
      `${caught.length ? "Found" : "MISSED"}: ${bug.what}${caught[0] ? ` (${caught[0].title}: ${caught[0].why})` : ""}`,
    );
  }
  const counted: Counted = {
    bugs: sample.bugs.length,
    found,
    proposed: proposed.length,
    firstTry: good.filter((p) => p.tries === 1).length,
    alarms: alarms.size,
    ms: said.ms,
    tokens: said.tokens,
  };
  scores[sample.id] = scoreOf(counted);
  expect(found).toBeGreaterThan(0);
}

afterAll(() => {
  if (!Object.keys(scores).length) return;
  const sources = sourcesHash();
  const before = existsSync(LAST)
    ? (JSON.parse(readFileSync(LAST, "utf8")) as { sources: string; scores: Scores })
    : null;
  // Samples tested one by one add up, as long as it is the same code.
  const all = before?.sources === sources ? { ...before.scores, ...scores } : scores;
  const baseline = readScores(BASELINE);
  const problems = Object.keys(baseline).length ? worse(baseline, all) : [];
  writeFileSync(LAST, `${JSON.stringify({ sources, scores: all, worse: problems }, null, 2)}\n`);
  if (process.env.SAVE_BASELINE)
    writeFileSync(BASELINE, `${JSON.stringify({ scores: { ...baseline, ...scores } }, null, 2)}\n`);
  console.log(`\n${table(all)}\n${problems.length ? `Worse than before:\n- ${problems.join("\n- ")}` : "Not worse."}`);
});
