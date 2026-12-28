# Report: `agents`

Nothing was compiled, formatted or run. Written against the code in this checkout. `ide-design/src/model.rs` already had the types of section 14, and they fit. `design::capture`, `screens::read` and `private::values` were not written yet: they are called as section 14 gives them.

## Files

| File | What changed |
| --- | --- |
| `crates/ide-host/src/factory/tools.rs` | `design_capture`: its two schemas, who may ask for what, a new screen, what may be started, an answer without private values |
| `crates/ide-host/src/factory/prompts.rs` | the texts by `built_by` |
| `crates/ide-host/src/factory/steps/words.rs`, `steps/tests.rs` | the step of a capture |
| `crates/ide-mcp/src/protocol.rs` | the line for sessions of a project with a book |

## The tool

It is in the list only when `built_by` is `browser` or `pictures`, and its schema is another one in each: a session pays only for what works in its project.

| `built_by` | Input | Schema, characters |
| --- | --- | ---: |
| `browser` | `screens`, `add`, `check` | 876 |
| `pictures` | `screen`, `state`, `title`, `picture` | 556 |
| `command`, or no factory | not there | 0 |

The six others are unchanged: 4,392 by the report of `tools`, limit 4,400. The sizes of the new one come from a script that read the source, not from the test. The test allows 1,000.

Example, a Builder's new screen:

```json
{"add": {"screen": "orders/list", "title": "Orders", "page": "Orders", "address": "/orders", "states": [{"title": "Usual"}, {"title": "Narrow", "width": 390}]}}
```

Answer, worded by `filling`: `orders/list: usual new, narrow new.` The call is about 40 tokens, the answer 10, at most 300. These are estimates, characters divided by four.

- Left out: `width` is 1280, `states` is one, "Usual". A state's id is made from its title, as a design makes its own.
- `screens` may name a state; the frame is taken. A screen named twice, or in `add` too, is captured once.
- A Tester's call always has `check`.

| Who | `browser` | `pictures` |
| --- | --- | --- |
| Builder, Specialist | `screens`, `add`, `check` | refused: go on without it |
| Lead | the same, main checkout | refused: go on without it |
| Tester | `screens`, always `check` | a proof |
| others | refused | refused |

**What may be started.** Before a capture, `running.permit` is asked as for a `Bash` call: for the run configuration that `open.json` names, for what it starts before it (`command`, `run`) and with it (compound). The window decides whether it has to start the product, so it is asked each time. Without a name, or with one that is not there, every configuration that is no test is asked about, and a refusal says where to name the right one. A refusal comes before anything is written.

**What cannot be asked about is not started by an agent** (settled by the coordinator). That is a run configuration without a command of its own, one that starts such a one or one that is not there, and one with a step before it that is a build or a tool. It is captured only when it runs already in the checkout of the seat, by the host's list of runs; nothing of it is asked about then, and `may_start` is `false`: the window uses what runs and starts nothing, also when it ends meanwhile. `may_start` is `true` only when the permit was asked about everything and allowed it; with a picture, or with no run configuration at all, it is `false`. Else: "The product does not run in this checkout, and the capture may not start it: its run configuration “Server” has no command the permit can be asked about. The person must start it first. Tell @Lead, go on with the rest, and call design_capture again when it runs." Tests: `what_cannot_be_asked_about_has_to_run_already`, and both halves in `a_capture_starts_only_what_its_member_may_run`.

**Private values.** Answers and errors go through `secrets::mask` and `private::values`; what is found becomes "…". This also covers "Closest: …" from a page and the last lines of a program that did not start. An address with a host is refused without repeating it.

## Assumed of `filling`

```rust
pub async fn capture(running: &Arc<Running>, actor: Actor, seat: &AgentTaskFactory, ask: CaptureAsk) -> IdeResult<String>
#[derive(Debug)] pub struct CaptureAsk { pub screens: Vec<String>, pub add: Option<DesignScreen>, pub check: bool, pub picture: Option<PictureAsk>, pub may_start: bool }
#[derive(Debug)] pub struct PictureAsk { pub screen: String, pub state: String, pub title: String, pub picture: String }
```

- The future is `Send`. Section 14 does not give the fields of `PictureAsk`; these are mine. `picture` is the proof's digest. That it was recorded for the task of the seat is checked before the call.
- `add` is written with `screens::put` in the checkout of the seat (the Lead: main), then captured with `screens`.
- **`capture` does not ask `running.permit` itself.** Asked twice, an access given for one time would be used up by the first.
- `may_start` goes into the job as `mayStart`, and the window (`pagecode`) starts nothing when it is `false`.
- `screens` and `add` are never both empty without a `picture`.
- The run configuration is chosen by `opening.run`. Both the main checkout's and the seat's own `open.json` are asked about.
- Without a window: "The capture needs this project open in OpenIDEA on a Mac." One test looks for "needs this project open in OpenIDEA", as an answer or as an error.

Of `book`: `screens::read(root) -> (_, DesignOpening, _)`, `private::values(text, samples, words) -> Vec<(u32, Kind, String)>`, both modules public.

## The texts by way

| | `browser` | `pictures` | `command` |
| --- | --- | --- | --- |
| Builder, with a design | call `design_capture`, commit, `add` for a new screen, go on without a window | change nothing under `.openidea/design/` | the text of section 6, when there is a command |
| Tester | `design_capture`, then `design_compare` | a proof of each screen, then `differences` | the text of section 6 |
| Designer | – | copy a picture, draw over it | – |
| Lead | add what Built lacks, no task for it | – | – |

When the way changes, new sessions begin for the Lead, Builders, Specialists and Testers (and Designers, to or from `pictures`): a session keeps the tools it began with.

## The line outside the factory

" This project keeps its design in the book in `.openidea/design`: before you change or propose how something looks, list it with `openidea design list` and read its README.md." About 40 tokens, only when the root has `.openidea/design/book.json`. Members of the factory read it too: the server can't tell them apart.

## Departures

1. **Two schemas instead of one**, see above.
2. **The list can't differ by role.** `FactorySeats::tools` doesn't know who asks. Another role is refused when it calls.
3. **A Specialist may capture**: it builds designs and gets the Builder's text.
4. `add` also takes `group` and `height`. Without a group the page would stand under "Other".
5. **`pictures` has a line for the Builder**; the plan had none. It says who fills Built.
6. In `browser` a screenshot goes to `design_compare`, as its `picture`. The plan's sentence left open which tool.
7. The line outside names the command as well as the README.
8. While the factory is paused the Lead captures nothing.

## On disk, different from the plan

- The Tester's lines stood in the middle of its text, now they come after its duties.
- `DesignBuiltBy` is `Pictures` when nothing is known, so a factory without a book offers the Tester's form.

## New texts a person sees

None. Steps use words that exist: "Wrote {title}" for a capture, `add` and a picture, "Reviewed the design" for `check` and for a Tester. All refusals are read by agents only.

## Not known, not covered

- Whether it compiles, and whether an idle session lets `running.permit` answer in the long test as it does in the test of `board_push`.
- One that the person started outside the IDE is not in the host's list of runs, so it counts as not running.
- Run configurations are read from the project's window. Without one, only the found and the saved ones are known, not those of plugins.
- That the answer has at most 1,200 characters is left to `filling`.

## For the builder

1. Compare the three signatures above first.
2. `cargo nextest run -p ide-host factory::tools factory::prompts factory::steps`, `cargo nextest run -p ide-mcp`. `a_capture_starts_only_what_its_member_may_run` goes through `filling`'s code and waits three seconds for a window.
3. `cargo fmt --all`.
