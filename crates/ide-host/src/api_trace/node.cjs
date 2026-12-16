// What a Node API did for each request: its SQL, log and time. The IDE loads this with
// NODE_OPTIONS when it starts the API and reads OPENIDEA_TRACE_FILE, one JSON object a line.
// Of a request without a `traceparent` only its end is written, and a process that serves no HTTP is
// left alone.
"use strict";
const file = process.env.OPENIDEA_TRACE_FILE;
if (file) {
  try {
    install(file);
  } catch {
    // The API starts as it would without the IDE.
  }
}

function install(path) {
  const fs = require("node:fs");
  const http = require("node:http");
  const Module = require("node:module");
  const { AsyncLocalStorage } = require("node:async_hooks");
  const { performance } = require("node:perf_hooks");
  const { fileURLToPath } = require("node:url");
  const root = process.env.OPENIDEA_TRACE_ROOT ?? process.cwd();
  const MAX_BYTES = 64 * 1024 * 1024;
  const MAX_TEXT = 16 * 1024;
  const requests = new AsyncLocalStorage();
  let fd = null;

  const short = (text) => (text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT)}…`);

  function write(kind, trace, fields) {
    try {
      fd ??= fs.openSync(path, "a", 0o600);
      if (fs.fstatSync(fd).size > MAX_BYTES) fs.ftruncateSync(fd, 0);
      fs.writeSync(
        fd,
        `${JSON.stringify({ kind, trace, at: performance.timeOrigin + performance.now(), ...fields })}\n`,
      );
    } catch {
      // A full disk or a removed folder loses the trace, not the request.
    }
  }

  const round = (ms) => Math.round(ms * 100) / 100;
  const errorText = (e) => short(e instanceof Error ? (e.stack ?? String(e)) : String(e));

  // --- requests

  const emit = http.Server.prototype.emit;
  let started = false;
  http.Server.prototype.emit = function (event, req, res, ...rest) {
    if (event === "listening" && !started) {
      started = true;
      write("start", "", {});
    }
    if (event !== "request") return emit.call(this, event, req, res, ...rest);
    const trace = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-/i.exec(req.headers?.traceparent ?? "")?.[1] ?? "";
    const { method, url = "" } = req;
    const sent = { method, path: short(url.split("?")[0]), agent: req.headers?.["user-agent"]?.slice(0, 200) };
    const from = performance.now();
    res.once("close", () => {
      // Express names the route it chose; under a router the mount point comes first.
      const route = typeof req.route?.path === "string" ? `${req.baseUrl ?? ""}${req.route.path}` : undefined;
      write("request", trace, { ms: round(performance.now() - from), status: res.statusCode, text: route, ...sent });
    });
    if (!trace) return emit.call(this, event, req, res, ...rest);
    return requests.run({ trace, quiet: false }, () => emit.call(this, event, req, res, ...rest));
  };

  // --- log

  function log(level, category, text, error) {
    const now = requests.getStore();
    if (now && !now.quiet) write("log", now.trace, { level, category, text: short(text), error });
  }
  const { format } = require("node:util");
  /** Runs `work` with the lower layers silent: one message is told once. */
  function quietly(work) {
    const now = requests.getStore();
    return now && !now.quiet ? requests.run({ ...now, quiet: true }, work) : work();
  }
  for (const [name, level] of Object.entries({
    debug: "Debug",
    log: "Information",
    info: "Information",
    warn: "Warning",
    error: "Error",
  })) {
    const own = console[name];
    console[name] = function (...args) {
      const error = args.find((a) => a instanceof Error);
      log(level, "console", error && args.length === 1 ? String(error) : format(...args), error && errorText(error));
      return quietly(() => own.apply(this, args));
    };
  }
  // Loggers that write to the stream themselves (winston, morgan).
  for (const [stream, level] of [
    [process.stdout, "Information"],
    [process.stderr, "Error"],
  ]) {
    const own = stream.write;
    stream.write = function (chunk, ...rest) {
      if (typeof chunk === "string" && chunk.trim()) log(level, "output", chunk.trimEnd());
      return own.call(this, chunk, ...rest);
    };
  }

  // --- queries

  /** The line of the project that asked for it. */
  function source() {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 60;
    const { stack = "" } = new Error();
    Error.stackTraceLimit = limit;
    for (const line of stack.split("\n").slice(1)) {
      const m = /\(?((?:file:\/\/)?[^()\s][^()]*):(\d+):\d+\)?$/.exec(
        line.replace(/^\s*at (?:async )?/, "").replace(/^[^(]*\((.*)\)$/, "$1"),
      );
      if (!m) continue;
      const at = m[1].startsWith("file://") ? fileURLToPath(m[1]) : m[1];
      if (at.startsWith(root) && !at.includes("node_modules")) return { file: at, line: Number(m[2]) };
    }
    return {};
  }

  /** The values bound to a statement as `[name, text]`: by position, or by the names of an object. */
  function bound(values, prefix) {
    if (values === undefined || values === null) return undefined;
    const named =
      !Array.isArray(values) && typeof values === "object" && Object.getPrototypeOf(values) === Object.prototype;
    const pairs = named
      ? Object.entries(values).map(([name, value]) => [/^\W/.test(name) ? name : `@${name}`, value])
      : [].concat(values).map((value, i) => [`${prefix}${i + 1}`, value]);
    const text = (value) => {
      if (value === null || value === undefined) return null;
      if (ArrayBuffer.isView(value)) return `${value.byteLength} bytes`;
      const all =
        value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
      return all.length > 200 ? `${all.slice(0, 200)}…` : all;
    };
    try {
      return pairs.length ? pairs.slice(0, 100).map(([name, value]) => [name, text(value)]) : undefined;
    } catch {
      return undefined; // A value that can't be printed.
    }
  }

  /** Times `run`, whose answer comes back as a value, a promise, or through a callback in `args`. */
  function query(sql, self, run, args, values) {
    const now = requests.getStore();
    if (!now || now.quiet || typeof sql !== "string") return run.apply(self, args);
    const from = performance.now();
    const where = source();
    let told = false;
    const done = (error) => {
      if (told) return;
      told = true;
      write("sql", now.trace, {
        text: short(sql),
        ms: round(performance.now() - from),
        ...where,
        error: error ? String(error.message ?? error) : undefined,
        values,
      });
    };
    const last = args.at(-1);
    if (typeof last === "function")
      args = [
        ...args.slice(0, -1),
        function (error, ...rest) {
          done(error);
          return requests.run(now, () => last.call(this, error, ...rest));
        },
      ];
    let result;
    try {
      result = run.apply(self, args);
    } catch (e) {
      done(e);
      throw e;
    }
    if (typeof last === "function") return result;
    if (typeof result?.then === "function") result.then(() => done(), done);
    // A command that is its own emitter (mysql2 without a callback, a pg `Query`).
    else if (typeof result?.once === "function") result.once("end", () => done()).once("error", done);
    else done();
    return result;
  }

  const textOf = (q) => (typeof q === "string" ? q : (q?.text ?? q?.sql));
  const isCallback = (value) => typeof value === "function";
  function wrap(proto, names, prefix) {
    for (const name of names) {
      const own = proto?.[name];
      if (typeof own !== "function" || own.__openidea) continue;
      const wrapped = function (...args) {
        const values = isCallback(args[1]) ? args[0]?.values : (args[1] ?? args[0]?.values);
        return query(textOf(args[0]), this, own, args, bound(values, prefix));
      };
      wrapped.__openidea = true;
      proto[name] = wrapped;
    }
  }
  /** `prepare(sql)` whose statement runs later, at once. */
  function wrapPrepare(proto, names) {
    const own = proto?.prepare;
    if (typeof own !== "function" || own.__openidea) return;
    proto.prepare = function (sql, ...rest) {
      const statement = own.call(this, sql, ...rest);
      for (const name of names) {
        const run = statement[name];
        if (typeof run === "function")
          statement[name] = function (...args) {
            const one = args.length === 1 && typeof args[0] === "object" ? args[0] : args;
            return query(sql, statement, (...a) => run.apply(statement, a), args, bound(one, "?"));
          };
      }
      return statement;
    };
    proto.prepare.__openidea = true;
  }

  const PATCHES = {
    pg: (m) => wrap(m.Client?.prototype, ["query"], "$"),
    mysql2: (m) => {
      // A pool's connections are of another class than the one the package exports.
      let proto = m.Connection?.prototype;
      while (proto && proto !== Object.prototype && !Object.hasOwn(proto, "query"))
        proto = Object.getPrototypeOf(proto);
      wrap(proto, ["query", "execute"], "?");
    },
    "better-sqlite3": (m) => {
      wrapPrepare(m.prototype, ["run", "get", "all", "iterate"]);
      wrap(m.prototype, ["exec"], "?");
    },
    "node:sqlite": (m) => {
      wrapPrepare(m.DatabaseSync?.prototype, ["run", "get", "all", "iterate"]);
      wrap(m.DatabaseSync?.prototype, ["exec"], "?");
    },
    tedious: (m) => {
      const proto = m.Connection?.prototype;
      const own = proto?.execSql;
      if (typeof own !== "function" || own.__openidea) return;
      proto.execSql = function (request) {
        const { callback } = request;
        return query(
          request.sqlTextOrProcedure,
          this,
          (done) => {
            request.callback = function (...args) {
              done(args[0]);
              return callback?.apply(this, args);
            };
            return own.call(this, request);
          },
          [() => undefined],
          bound(Object.fromEntries((request.parameters ?? []).map((p) => [p.name, p.value]))),
        );
      };
      proto.execSql.__openidea = true;
    },
  };

  const LEVELS = [
    [60, "Critical"],
    [50, "Error"],
    [40, "Warning"],
    [30, "Information"],
    [0, "Debug"],
  ];
  /** pino (Fastify's logger) writes past the streams, so it is asked through its own hook. */
  function wrapPino(pino) {
    const made = new Proxy(pino, {
      apply(target, self, args) {
        const at = args[0] && typeof args[0] === "object" && typeof args[0].write !== "function" ? 0 : -1;
        const options = at === 0 ? args[0] : {};
        const own = options.hooks?.logMethod;
        const hooks = {
          ...options.hooks,
          logMethod(input, method, level) {
            const [first] = input;
            const error = first instanceof Error ? first : (first?.err ?? first?.error);
            const text = input.slice(typeof first === "string" ? 0 : 1);
            log(
              LEVELS.find(([n]) => level >= n)[1],
              "pino",
              text.length ? format(...text) : error ? String(error) : JSON.stringify(first),
              error instanceof Error ? errorText(error) : undefined,
            );
            return quietly(() => (own ? own.call(this, input, method, level) : method.apply(this, input)));
          },
        };
        const next = { ...options, hooks };
        return Reflect.apply(target, self, at === 0 ? [next, ...args.slice(1)] : [next, ...args]);
      },
    });
    return made;
  }

  const load = Module._load;
  const done = new WeakSet();
  let wrappedPino;
  Module._load = function (request, ...rest) {
    const found = load.call(this, request, ...rest);
    try {
      const name = request.replaceAll("\\", "/").replace(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\/.*$/, "$1");
      if (name === "pino" && typeof found === "function" && found.symbols) {
        wrappedPino ??= wrapPino(found);
        return wrappedPino;
      }
      if (Object.hasOwn(PATCHES, name) && found && !done.has(found)) {
        PATCHES[name](found);
        done.add(found);
      }
    } catch {
      // A version of the package that looks different: its queries aren't seen.
    }
    return found;
  };
  // An `import` of a built-in module doesn't come through here.
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {};
    PATCHES["node:sqlite"](load("node:sqlite"));
  } catch {
    // Not in this version of Node.
  } finally {
    process.emitWarning = warn;
  }
}
