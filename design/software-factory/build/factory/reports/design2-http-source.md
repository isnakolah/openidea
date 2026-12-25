# http-source: the file model and the Source of the API editor

A side checkout, nothing committed.

## Not done, or not known
- **The app was never started.** No typecheck, lint, formatter, build, cargo or Playwright either (the rules). How the line ends look, both themes and 900 px have been checked only as code and with DOM tests.
- **The Rust change is not compiled**, and `src/bindings.ts` is not regenerated. Until then `envDir` fails the typecheck in `runs.ts`, `httpRun.ts` and `send.ts`.
- **Four e2e specs changed and one new one, none run** (list below).
- About 20 lines are over the 120 columns the formatter wraps at.
- **One default behaves differently and needs the person's decision**: Run All, see "Decision needed".
- The tab is named after the file, not after the flow as on the board: file tabs have no hook for another name.
- Rust refuses an ambiguous `%}` after a closed pre-request script (`validate_boundaries`). My parser does not say so while typing; the run says it.
- Environment values in completion and hover come from the chosen folder only. When the public and the private file lie in different folders, a value may be missing there. The run itself is right.
- `evals/flows` has no `.http` files, so the round-trip samples are my own (`httpSamples.ts`). No file written by the installed version was at hand; its long `function () { … }` checks are among the samples.

## Decision needed
Run All in a plain `.http` file used to go on after a network error. Files in the frame now run through the flow runner, which **stops at the first failed step** (the rest shows as not run). That suits a flow; for a loose list of requests it changes what the installed version does. Keeping the old way needs a "go on" flag in `HttpRunRequest`. I did not add it.

## Built, by board
**HttpSource, HttpSourceLight**
- Run button per request in the gutter; for the whole flow on its `# @flow` line. A spinner while it runs; pressing it stops.
- Results at line ends: status and time, `passed`, `was "CRT-734", expected "CRT-733"`, `= "a1"`. They are drawn beside the text, take no width, and open the answer in the frame's panel.
- An edit marks the results of that request as old (dimmed, "Before the last change"); undo makes them fresh. A check changed since the run shows nothing instead of an old result.
- Completion: whole requests and paths of the project, methods, headers and their values, variables at the caret with last value and origin, `@name/@needs/@as/@flow`, step names, profiles, fields of the last answer after `response.body.`.
- Hover on a variable: last value and what gives it. Secrets stay hidden.
- What does not parse is marked in the text and listed in Problems.

**HttpFile**: every `.http` and `.rest` file opens in this editor, through the wrapper Markdown and SVG use. "Open With" and "open as text" are the IDE's own.
**HttpFlow**: `openFlow` opens the file's tab. The old `api-flow` tab kind is gone; it was never restored between sessions, so nothing saved is lost.
**HttpFailed**: the failed check is on its line; an unsent request says why in words, never the host's text.

**Differs from the boards**: the tab name (above); other failed comparisons than "is" say only `it was 3`, since the line itself has the rest.

## Before → after
| Before | After |
| --- | --- |
| Toolbar: Run All, Stop | frame: Run / Stop; gutter on `# @flow`; `http.runAll` |
| Toolbar: environment, environment file, reload, add public / private | the frame's environment button and More (`environmentItems`) |
| Toolbar: cURL | More; `http.copyAsCurl` |
| Run icon per request and `run` line | the same, with state |
| ⌘↩ on a request or `run` line | the same |
| Answer in Services › HTTP Client | in the frame; the history there is still filled |
| Path completion, `{{id}}` | names say what they are: `{{orderId}}` |
| JSON body check, Reformat, paste cURL, ⌘-click | the same |
| Scratches in memory and other extensions with request text | old toolbar and gutter, new completion |
| Split view | gone (settled by the person; Form coder's `view.ts`) |
| — | Next / Previous Method go from request to request |

Loss to judge: a failing script in a framed file no longer raises a notification; it shows on the step.
Several environment folders: the choice used to work for single requests only through the old command; `envDir` now carries it through every run, `runFlow` included.

## Format decisions
- No new syntax. Check: `client.test("…", () => client.assert(…));`; the longer form is read, and written where the file already uses it. Passed value: `client.global.set("orderId", response.body.id);`. Both in the request's last `> {% … %}`.
- `# @name`, `# @needs`, `# @as`, `# @flow` as before.
- An edit writes only what differs; everything else stays byte for byte, CRLF included.

**What the model cannot represent** (kept as it is, listed in `carries`): comments, `< {% … %}`, `> handler.js`, `>> file`, `<> file`, script code that is no plain check or passed value.
**Refused with a sentence**: empty URL, header name with a space or colon, body line starting with `###`, `>`, `>>`, `<>` or `< {%`.
**Form not possible, Source shown**: a script that is not closed, text after its `%}`, a closing `%}` in a comment.

## Speed
`parseHttp`: 4,897 lines in **8.1 ms**. A key typed in a 4,753-line file with results: **0.7 ms** (median of 15, jsdom, no layout). Above 20,000 characters and 4 ms the text is parsed 120 ms after the last key.

## Tests
- Last run of `src/features/http-client`, `src/editor/navigation`, `webkitCompatibility.test.ts`: 113 files, **1,831 passed**.
- Of these, model, edits, Source and `HttpSource`: 451.
- `src/editor` in full: two failures, `reformatOnBrace.test.ts` and `vue.test.ts`. Both pass alone (19 of 19); I did not touch that code. They look timing-dependent under load.
- New: `source/source.test.ts`, `ui/HttpSource.test.tsx`, `httpFile.test.ts`, `httpEdit.test.ts`. Changed: `importRun`, `endpoints`, `jaxrs/routeIndex`, `starting`, `views`, `create`. `endpoints` and `jaxrs/routeIndex` now expect `{{userId}}` and `{{lockId}}` instead of `{{id}}`.

**e2e, unrun**: `httpEnvSource` (environment menu instead of the toolbar), `httpJsonValidation`, `nodeEndpoints`, `pluginEndpoints` (switch to Source; new names), new `httpSource.spec.ts` (results, old results, 900 px in both themes). `httpHighlight` builds its own editor and needs no change.

## Files (below `src/features/http-client/`)
- New: `api/httpFile.ts`, `flowParts.ts`, `httpEdit.ts`, `httpDoc.ts`, `httpRun.ts`, `sent.ts`, `environmentMenu.ts`, `httpSamples.ts`, `api/source/*`, `api/ui/HttpSource.tsx`.
- Changed: `api/activate.ts`, `create.ts`, `flowFile.ts`, `flowRun.ts`, `open.ts`, `runs.ts`, `send.ts`; `editor.tsx`, `endpoints.ts` (`endpointCompletion` removed, replaced by `source/complete.ts`), `index.ts`.
- Outside: `src/editor/api.ts` (`CONTRIBUTED_STOPS`), `src/editor/navigation/index.ts` (`gotoContributedStop`), `crates/ide-http/src/flow.rs`, `crates/ide-host/src/ops/http.rs`, `crates/ide-host/src/factory/flow_runs.rs`.

## Rust, not compiled
- `crates/ide-http/src/flow.rs`: `HttpRunRequest.env_dir`; `Runner.env_mount`; `Step::env_from`; `uses()` through `Environments::load_for`.
- `crates/ide-host/src/ops/http.rs` (`http_run` fills `env_mount` from `env_context`) and `crates/ide-host/src/factory/flow_runs.rs` (`env_mount: None`).
- Why: scratch files such as `generated-requests.http` now run through the flow runner, which did not know their environment files. Requests a file starts with `run` now use the environments of **that** file, as the docs say (http-client.mdx, line 314). Before, the flow runner looked beside the other file, so a flow that relied on that gets other values.
- Look at the borrows in the two `blocking` closures and the lifetime of `env_mount` in `RunInput`.
- Tests written, unrun: `the_chosen_environment_folder_wins_over_the_nearest`, `requests_of_another_file_use_the_environment_of_the_one_that_runs_them`. **No test covers a scratch file's environment**; try it by hand (step 10).

## For the integrator
1. `cargo test -p ide-http -p ide-host`, `pnpm gen:bindings`, then typecheck, lint, formatter, knip.
2. Merge `scratch/impl3/text4/http-source.{en,zh}.json` (nothing to rename or remove). Until then `textCatalog.test.ts` fails.
3. Watch for import cycles: `editor.tsx` → `api/source` → `api/httpRun` → `store`.

## For others
- Form coder: answers are at the end of `design2-http-contract.md`.
- Docs: below.

## For a tester
1. Open a `.http` file with two requests, Source, press the button on `# @flow` or ⌘↩ in a request. Results appear at line ends and no text moves.
2. Click a result: the answer opens. Edit the URL: only that request's results dim. Undo: fresh again.
3. Make a check fail: its line says what came back and what was expected.
4. Type `{{` in a later request: the passed value is offered with its last value. Hover it.
5. Type `DELETE ` or a part of a path: the project's endpoints are offered.
6. Next / Previous Method (⌃⇧↓ / ⌃⇧↑ in the macOS keymap) go between requests.
7. Two environment files in nested folders: choose the outer one and run; its values are used.
8. Change text in Form, ⌘Z in Source. Both Islands themes; a 900 px window; inline blame on.
9. Open With › text; a `.rest` file; a file with a script that is not closed.
10. A scratch `.http` file with an `http-client.env.json` beside it in Scratches: choose its environment, run, the values are used.

## For the docs (`docs/en/guide/http-client.mdx`, `api-testing.mdx`, and `zh`)
- Answers show in the editor; the history stays in Services › HTTP Client (lines 6, 112).
- No toolbar in the text; "Environment file" is now in the environment menu (94, 103).
- Run All stops at the first failed request (108, 322), if the decision above stays.
- Completed path values are named after what they are (`{{orderId}}`).

## Every regular expression in the new files (no lookbehind; `webkitCompatibility.test.ts` passes)
Some were moved from `flowFile.ts` as they were.
```
httpFile.ts:135: const TAG = /^\s*(?:#|\/\/)\s*@(name|needs|as|flow)[ \t=]+(?=\S)/;
httpFile.ts:136: const COMMENT = /^\s*(?:#|\/\/)/;
httpFile.ts:137: const SEPARATOR = /^\s*###/;
httpFile.ts:138: const VARIABLE = /^\s*@([\p{L}\p{N}_.-]+)\s*=\s*(.*)$/u;
httpFile.ts:139: const IMPORT = /^\s*import\s+\S+\.(?:http|rest)\s*$/i;
httpFile.ts:140: const RUN = /^\s*run\s+(?=\S)/;
httpFile.ts:142: const CUSTOM = /^[A-Z][A-Z0-9_-]*$/;
httpFile.ts:143: const ADDRESS = /^(?:https?:\/\/|\{\{|\/)/;
httpFile.ts:144: const SET = /(?:client\.global|request\.variables)\.set\(\s*(["'])([^"']+)\1/g;
httpFile.ts:147: const withoutVersion = (text: string) => text.replace(/\s+HTTP\/\S*$/, "").trimEnd();
httpFile.ts:154: const word = /^\S+/.exec(text.slice(from))![0];
httpFile.ts:155: const target = from + word.length + /^\s*/.exec(text.slice(from + word.length))![0].length;
httpFile.ts:190: eol: /\r\n/.test(text.slice(0, (this.lines[0]?.to ?? 0) + 2)) ? "\r\n" : "\n",
httpFile.ts:209: return b < a ? "" : this.text.slice(this.lines[a]!.from, this.lines[b]!.to).replace(/\r\n/g, "\n");
httpFile.ts:269: else if (afterRequest && (/(?:^|[^:])\/\//.test(lastPart) || lastPart.lastIndexOf("/*") > lastPart.lastIndexOf("*/")))
httpFile.ts:354: if (/^\s*< \s*\S/.test(line)) scripted ??= i;
httpFile.ts:419: if (!/^[ \t]/.test(line) || !t || INLINE_SCRIPT.test(line)) break;
httpFile.ts:420: if (!/[?&]$/.test(written) && !/^[?&/]/.test(t)) break;
httpFile.ts:447: if (!name || /\s/.test(name)) {
httpFile.ts:484: if (/^\s*(?:<>|>>|> )/.test(line)) {
httpFile.ts:530: for (const m of value(s).matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
httpFile.ts:546: const hashes = /^\s*#+\s*/.exec(line)![0].length;
httpFile.ts:600: .split(/[\s,]+/)
httpFile.ts:601: .map((s) => s.replace(/^#+/, ""))
flowParts.ts:79: const variable = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value.trim());
flowParts.ts:83: const IDENT = /^[A-Za-z_$][\w$]*$/;
flowParts.ts:90: const header = /^header\.(.+)$/.exec(s);
flowParts.ts:93: /^\d+$/.test(part) ? `${out}[${part}]` : IDENT.test(part) ? `${out}.${part}` : `${out}[${JSON.stringify(part)}]`;
flowParts.ts:106: return star >= 0 && star < parts.length - 1 && !/^\d+$/.test(parts[star + 1]!) ? star + 1 : -1;
flowParts.ts:117: for (const m of plain(path).matchAll(/\["((?:[^"\\]|\\.)*)"\]|\[(\d+)\]|([^.[\]]+)/g))
flowParts.ts:124: const plain = (subject: string) => subject.trim().replace(/^(?:response\.)?body(?:\.(?=.)|(?=\[))/, "");
flowParts.ts:126: export const fieldSubject = (path: string): string => (new RegExp(`^${TAKEN}`).test(path) ? `body.${path}` : path);
flowParts.ts:130: /^(?:status$|body$|header\.)/.test(subject.trim()) ? subject.trim() : fieldSubject(plain(subject));
flowParts.ts:137: const header = /^response\.headers\.valueOf\((["'])(.+?)\1\)$/.exec(e);
flowParts.ts:139: const each = /^(Object\.values\(.+\)\.flat\(\))\.map\(\(x\) => x(\S+)\)$/.exec(e);
flowParts.ts:145: const every = /^Object\.values\((.+?)\)\.flat\(\)(.*)$/.exec(e);
flowParts.ts:153: const path = /^response\.body((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\["(?:[^"\\]|\\.)*"\])+)$/.exec(e);
flowParts.ts:154: return path ? fieldSubject(path[1]!.replace(/^\./, "")) : null;
flowParts.ts:169: const bare = (value: string) => value.trim().replace(/^"(.*)"$/, "$1");
flowParts.ts:178: return `${c.op === "isNot" ? "none" : "one"} of ${list.replace(/\.$/, "") || "them"} has ${item} ${bare(c.value)}`;
flowParts.ts:180: const subject = c.subject === "status" ? "Status" : c.subject.replace(/^header\./, "");
flowParts.ts:220: return `new RegExp(${value}).test(String(${at}))`;
flowParts.ts:237: ["count", /^(.+)\.length\s*===?\s*(.+)$/],
flowParts.ts:238: ["contains", /^String\((.+)\)\.indexOf\((.+)\)\s*>=\s*0$/],
flowParts.ts:239: ["matches", /^new RegExp\((.+)\)\.test\(String\((.+)\)\)$/],
flowParts.ts:240: ["isSet", /^(.+?)\s*!==?\s*(?:null|undefined)$/],
flowParts.ts:241: ["isNotSet", /^(.+?)\s*===?\s*(?:null|undefined)$/],
flowParts.ts:242: ["isNot", /^(.+?)\s*!==?\s*(.+)$/],
flowParts.ts:243: ["is", /^(.+?)\s*===?\s*(.+)$/],
flowParts.ts:244: ["greater", /^(.+?)\s*>\s*(.+)$/],
flowParts.ts:245: ["less", /^(.+?)\s*<\s*(.+)$/],
flowParts.ts:251: const variable = /^client\.global\.get\((["'])([^"']+)\1\)$/.exec(expression.trim());
flowParts.ts:252: const value = variable ? `{{${variable[2]}}}` : expression.trim().replace(/^'([^'"\\]*)'$/, '"$1"');
flowParts.ts:255: const among = /^(!?)(.+)\.map\(String\)\.includes\(String\((.+)\)\)$/.exec(t);
flowParts.ts:256: const same = /^String\((.+)\)\s*([!=])==\s*String\((.+)\)$/.exec(t);
flowParts.ts:286: const NAMED = String.raw`client\.test\(\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*,\s*`;
flowParts.ts:288: const TEST = new RegExp(
flowParts.ts:289: String.raw`${NAMED}(?:(?:function\s*\(\)|\(\)\s*=>)\s*\{\s*client\.assert\(([\s\S]*?)\)\s*;?\s*\}\s*\)\s*;?` +
flowParts.ts:290: String.raw`|\(\)\s*=>\s*client\.assert\(([\s\S]*?)\)\s*\)[ \t]*(?:;|(?=\n|$)))`,
flowParts.ts:293: const PASS = /client\.global\.set\(\s*(["'])([^"']+)\1\s*,\s*([^;\n]+?)\s*\)[ \t]*(?:;|(?=\n|$))/g;
flowParts.ts:309: const script = code.replace(/\r\n/g, " \n");
flowParts.ts:316: const condition = body.replace(/,\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*$/, "");
flowParts.ts:319: const quoted = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/.exec(m[0])!;
flowParts.ts:353: .replace(/\r\n/g, "\n")
flowParts.ts:354: .replace(/\n[ \t]*(?=\n)/g, "")
flowParts.ts:361: return JSON.parse(text.startsWith("'") ? `"${text.slice(1, -1).replace(/"/g, '\\"')}"` : text) as string;
flowParts.ts:422: ...new Set([...text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => m[1]!)),
httpEdit.ts:94: const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, " ").trim();
httpEdit.ts:111: const DIRECTIVE = /^\s*(?:###|>>|<>|>\s|[<>]\s+\{%)/;
httpEdit.ts:116: if (next.headers.some(([name]) => !/^[^\s:#/][^\s:]*$/.test(name.trim())))
httpEdit.ts:118: const line = next.body.split(/\r?\n/).find((l) => DIRECTIVE.test(l));
httpEdit.ts:120: const mark = /^\s*(?:###|>>|<>|[<>]\s*(?:\{%)?)/.exec(line)![0].trim();
httpEdit.ts:246: const text = body.trim().replace(/\r?\n/g, file.eol);
httpEdit.ts:276: const code = statements.join("\n").replace(/\n/g, eol);
httpEdit.ts:334: const indent = /^[ \t]*/.exec(file.text.slice(line, before.span.from))![0];
httpEdit.ts:335: const code = added.map((s) => s.replace(/^/gm, indent)).join("\n");
httpEdit.ts:336: chain.do([{ from: before.span.to, to: before.span.to, insert: file.eol + code.replace(/\n/g, file.eol) }]);
httpEdit.ts:341: const code = added.join("\n").replace(/\n/g, file.eol);
httpEdit.ts:353: return !!first && /\bfunction\b/.test(file.text.slice(first.at.name.to, first.at.condition.from));
httpEdit.ts:405: if (!next.passes.every((p) => p.name && !/["'\\\s]/.test(p.name) && p.from.trim())) return null;
httpEdit.ts:422: now.body === body.replace(/\r\n/g, "\n") &&
httpEdit.ts:458: const lines = (file: HttpFile, step: FlowStep) => printStep(step).replace(/\r?\n/g, file.eol);
httpEdit.ts:472: const closing = /^\s*#{3,}\s*$/.test(file.text.slice(file.lines[end]!.from, file.lines[end]!.to));
sent.ts:12: const above = step.preamble.map((l) => l.trim()).filter((l) => l && !/^(?:#|\/\/)/.test(l));
source/complete.ts:40: const line = text.replace(/\s+/g, " ");
source/complete.ts:96: const target = /^\s*[A-Z]+\s+\S/.test(line) ? completionTarget(text, pos) : null;
source/complete.ts:98: if (target && (target.prefix || !/\s$/.test(line))) {
source/complete.ts:109: const typed = /^\s*([A-Za-z]*(?:\s+[^\s{/]*)?)$/.exec(line)?.[1];
source/complete.ts:113: const method = /^([A-Z]+)\s/.exec(typed)?.[1];
source/complete.ts:122: const methods = /\s/.test(typed)
source/complete.ts:131: const after = /^[\w.$-]*[ \t]*(\}{0,2})/.exec(view.state.sliceDoc(to, to + 200))!;
source/complete.ts:142: const typed = /\{\{[ \t]*([\w.$-]*)$/.exec(line)?.[1];
source/complete.ts:161: return { from: pos - typed.length, options: [...known, ...made], validFor: /^[\w.$-]*$/ };
source/complete.ts:165: const tag = /^\s*(?:#|\/\/)\s*@(\w*)$/.exec(line)?.[1];
source/complete.ts:173: return { from: pos - tag.length, options, validFor: /^\w*$/ };
source/complete.ts:175: const needs = /^\s*(?:#|\/\/)\s*@needs[ \t=]+(?:.*[\s,])?#?([^\s,#]*)$/.exec(line)?.[1];
source/complete.ts:184: const as = /^\s*(?:#|\/\/)\s*@as[ \t=]+(.*)$/.exec(line)?.[1];
source/complete.ts:195: const word = /[A-Za-z_$][\w$]*(?:\.[\w$]+|\[\d+\])*\.?$/.exec(line)?.[0];
source/complete.ts:197: const path = /^response\.body((?:\.[\w$]+|\[\d+\])*)\.([\w$]*)$/.exec(word);
source/complete.ts:200: for (const part of path[1]!.split(/[.[\]]/).filter(Boolean))
source/complete.ts:204: .filter(([name]) => /^[A-Za-z_$][\w$]*$/.test(name))
source/complete.ts:211: return options.length ? { from: pos - path[2]!.length, options, validFor: /^[\w$]*$/ } : null;
source/complete.ts:213: const typed = /^[\w$.]*$/.test(word) ? word : null;
source/complete.ts:234: const gap = insert.search(/""|\(\)(?! =>)/);
source/complete.ts:242: validFor: /^[\w$.]*$/,
source/complete.ts:274: if (comment || /^\s*(?:#|\/\/)/.test(line)) return comment;
source/hover.ts:16: for (const m of line.text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
source/hover.ts:40: const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length)) + 1);
source/hover.ts:49: const words = says(v).replace(/([\\`*_[\]<>])/g, "\\$1");
source/hover.ts:50: const value = v.value === null ? "" : `${code(v.value.replace(/\s+/g, " ").slice(0, 400))}\n\n`;
source/lineEnds.ts:38: const name = /^\{\{\s*([\w.-]+)\s*\}\}$/.exec(value.trim())?.[1];
source/index.ts:16: export const isRequestFile = (path: string): boolean => /\.(?:http|rest)$/i.test(path);
```
