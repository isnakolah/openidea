# Report: `tools`

Nothing was compiled, formatted or run. It is written against `ide-design` and `ide-factory` as they were in this checkout. `host` had not written `factory/design.rs` yet when this was finished, so its side is assumed (below).

## Files

All under `crates/ide-host/src/factory/`.

| File | What changed |
| --- | --- |
| `tools.rs` | six design tools in place of the old ones; `drawing` and `on_design` read a call; `designMakeTask` for `board_lead` |
| `prompts.rs` | the Designer's text, the Tester's lines, one line for the Lead, the line in `task()`, and the Builder's text in `work()` |
| `steps/words.rs` | the words for the steps |
| `steps/tests.rs` | a row for each form |

## The tools

Tokens are characters divided by four. Answers are estimates from the texts in `ide_design::draw`, not measured.

| Tool | Schema, characters | Example | Answer |
| --- | ---: | --- | --- |
| `design_read` | 829 | `{"at": "work-board/bar", "part": ".board__bar"}` | that element, some 60 tokens. An outline is at most 1,500, a list 1,000, a brief 3,000 |
| `design_draw` | 1,372 | `{"at": "refunds/bar/usual", "edits": [{"at": ".Button__primary", "after": "<button class=\"Button__button\">Refund…</button>"}]}` | "Saved. 1 change to refunds/bar, state Usual." and the line that differs: 50, at most 300 |
| `design_page` | 707 | `{"page": "refunds", "row": {"title": "The board", "frames": ["bar"]}}` | one sentence, 15 |
| `design_comment` | 408 | `{"frame": "refunds/bar/narrow", "text": "Too tight"}` | "Done. Made c-1a2b3c4d.", 10 |
| `design_offer` | 548 | `{"page": "refunds", "question": "Where?", "options": [{"letter": "A", "title": "In the bar", "tradeoff": "One more button"}]}` | "Done.", 5 |
| `design_compare` | 528 | `{"page": "refunds", "checked": "980 wide"}` | written by `host` |

Together **4,392 characters, about 1,100 tokens**; the test allows 4,400. The number comes from a script that read the source, not from the test. Names, descriptions and schemas are counted. One more description needs another one shortened.

Inputs are `ReadInput`, `DrawInput` and `PageInput` of `ide_design::draw`. `designMakeTask {page, size, again}` goes through `board_lead`; it answers with the number.

**A small change to a screen**: find 100, copy 80, outline up to 1,500, one part 300, change with its answer 200, difference 200: about 2,400 tokens, 3,500 with the schemas. The plan allows 3,600. Counted by hand.

## Assumed of `host`

```rust
// factory/design.rs, all -> IdeResult<String>, all futures Send
copy(running: &Arc<Running>, actor: Actor, from: ide_design::Spot, all_states: bool, to: ide_design::CopyTo)
change(running, actor, change: ide_design::Change)             // only Change::Edit comes from here
new_frame(running, actor, frame: ide_design::draw::NewFrame)
page(running, actor, asked: ide_design::draw::PageInput)
text(running, seat: &AgentTaskFactory, asked: ide_design::draw::ReadInput)   // also `brief` and `task`
compare(running, actor, seat, asked: CompareAsk)
pub struct CompareAsk { page: String, picture: Option<String>, checked: Option<String>, differences: Option<Vec<String>> }
```

- `differences: None` means that nobody said anything, an empty list that nothing else differs. `compare` needs both for its refusal.
- `Cargo.toml` of `ide-host` gets `ide-design`.
- `is_design` in `factory/mod.rs` knows `DesignMakeTask`, and `design_changed` still exists. Else the page's task is not written to the files.
- The long test calls `design::start(&factory, &paths, cancel)` as it is today, and expects it to read a format 2 book.

## Departures

1. **Fields that do not go together are refused**, such as `copy` with `edits`: "Copy first, then change the copy with `at`." `DrawInput::plan` ignores them without a word, and an agent would think they were done. The command line still does.
2. **Schemas are loose inside**: `edits`, `row`, `caption` and the like are objects whose form is in the description. Spelled out, the six had 6,045 characters. A wrong field is still refused by name.
3. **The Builder's text is in the message that starts the task**, not in the role: a role is told once per session, and the task decides. A Specialist who builds gets it too. The part about the capture is there only when the book has a command.
4. **Steps use the verbs that exist.** "Read the design" is as planned. A copy or a new frame reads "Wrote {title}", a change "Edited {frame}", `design_page` "Edited the design", `design_compare` "Reviewed the design". "Drew", "Changed", "Arranged" and "Compared with" need new values of `StepVerb` in `steps/model.rs`, and words in `follow/sentences.ts` and the catalogs. "the design" is an English object and is not translated.
5. `design_comment` takes a frame with or without its page or state.

## Open

- **No tool resolves a comment.** The plan's table lets a Designer do it, but its list of tools has no such thing. `DesignResolve` works from the window only.
- `parts` has items of type `["string", "object"]`. Whether every agent program takes a list of types is not known.
- Whether the capture's browser and Vite run inside the sandbox of a Builder and of `board_check` is not known. If not, the instructions ask for what can't be done.
- Whether it compiles, and the exact words that the long test expects.

## For the builder

1. Compare the six signatures above with `factory/design.rs` first.
2. `cargo nextest run -p ide-host factory::tools factory::prompts factory::steps`. `a_designer_reads_copies_and_changes_on_coming_next_only` goes through `host`, the engine and the files.
3. `cargo fmt --all`: some lines are over 120.
