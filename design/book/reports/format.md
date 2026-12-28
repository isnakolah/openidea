# Report: `format`

Nothing was compiled or run. All of it is written against the code read in this checkout and the sources of `dom_query` 0.30.

## Files

| File | Holds |
| --- | --- |
| `Cargo.toml` | `ide-design`, and `dom_query` 0.30 without default features. The member is covered by `crates/*` |
| `crates/ide-design/Cargo.toml`, `src/lib.rs` | the crate, all modules, the names section 3 gives, `FOLDER`, `MOST_DRAWING`, `digest` |
| `src/model.rs` | the types the app sees |
| `src/names.rs` | ids, `Spot`, `is_built_side`, `comment_id` |
| `src/files.rs` | `read`, `reread`, `page_files`, `book_files`, `drawing`, `drawing_path`, `put`, `remove`, `written` |
| `src/saved.rs` (not in the plan's list, private) | the JSON files as written: key order, one form, unknown fields |
| `src/check.rs` | `check`, `fix`, `Finding` |
| `src/private.rs` | the patterns and the private list |
| `src/old.rs` | format 1: `read` (looks) and `bring` (writes, reads back, then deletes the old files) |
| `tests/files.rs`, `check.rs`, `own_book.rs`, `example/mod.rs` | the example of section 1 is in `example/mod.rs` |

## Departures

1. **`DesignBook.unknown`** is a new field, hidden from TypeScript. The plan keeps unknown JSON fields, but `page_files` gets only the book, so they must be in it. Keys are `path#place`. It is stored with the record because the store keeps the book's other fields as one item.
2. **`DesignTask.factory`** is a new field, hidden from TypeScript. `page.json` has the word, and without it a page of another factory could not be written back.
3. **Small objects are on one line** (`{ "id": "usual", "title": "Usual" }`), as in the plan's example. Its sentence "one value per line" says otherwise; the example won.
4. `becomes` naming something Built lacks is not warned about by itself: section 1 says that is a new screen. The warning comes when `from` names a frame that is gone, and names `becomes` too when it says the same.
5. "The same `becomes` twice" uses the frame's real target (`DesignFrame::screen`), so two silent copies of one built frame are found. Pages with `copyOf` are left out.
6. `read` on a format 1 book is an error of kind `OutOfSync`, never `None`: with `None` the project search would start a new book over it.
7. A frame or state id that is wrong or there twice makes its whole page unreadable, because it could not be written back safely. So does a page that passes the 5,000 frames.
8. `put` refuses to replace a JSON file that can't be read, as a last lock.

## What others must do

- **Everyone who builds these types by hand**: `DesignBook` has `unknown`, `DesignTask` has `factory`. `DesignBook`, `DesignPage`, `DesignFrame` and `DesignFrameState` have `Default`.
- **`engine`**: after reading, `task.number` is always `None`. Set it from `design_local.tasks` when `task.factory` is the own word, and fill `factory` when a page becomes a task. New comment ids: `names::comment_id()`. After adding a comment call `files::number` on the page's. `DesignFrame::screen()` is the default of `becomes`.
- **`host`**:
  - Before `read`, call `old::bring(root)`; it answers `None` when there is nothing of format 1.
  - "mine = base" must not compare raw digests alone. A hand-edited `page.json` that is not in the written form differs from what the record writes although nothing changed. Compare with `digest(files::written(path, disk))`, or keep that digest beside the raw one.
  - A path in `trouble` is neither written nor removed. `book_files` leaves such files out, so a missing key does not mean "delete" there.
  - `put` answers the digest of what it wrote, which is the tidied form.
  - `moved_on` is false when the built frame is gone. The frame list shows that.
- **`pieces`**: `pnpm design fix` is `ide_design::fix`; `check` lines are `Finding`'s `Display`. The private words are `private::listed()`; `None` means no list was named, and the CLI has to say so. `files::from_file` and `files::page_folder` give paths.
- **`convert`**: there is no command yet that scans raw pages before `take`. `private::scan` does it on any text; `pieces` or `convert` must decide who calls it.

## Not known

- Whether every drawing of a real format 1 book passes `tidy`. One that does not stops the whole step with its name, and the old book stays.
- `check` finds classes and tags with a small reader of its own, since the parser keeps no lines. It is tested on broken markup, not on a real capture.
- The ticket pattern accepts `UTF-8`, `SHA-256` and other norms from a short list. Captures may show more look-alikes; they go into `samples` or `NORMS`.

## For the builder first

1. `cargo check -p ide-design` needs `draw.rs`, `take.rs` and `canvas.rs` of `pieces`. `lib.rs` re-exports `MissingStyle`, `CopyTo`, `Change` and `Taken` by name.
2. `saved.rs`: `#[serde(flatten)]` beside the number and time types. Then `cargo test -p ide-design --test files`.
3. The tests of `check` hold only when `tidy` leaves the plan's example as it is.
4. Nothing here went through `rustfmt`.

## After the first pass

Comments on the book itself have their own place. Still nothing was compiled or run.

**Layout.** `.openidea/design/comments/<comment>.json`, one file per thread, beside `entries/`. Ids are made as for a page's comments and are unique over both.

```json
{
  "entry": "accent",
  "about": "open",
  "messages": [
    { "by": "You", "at": "2026-01-15T10:00:00Z", "text": "Too bright?" }
  ]
}
```

Key order: `entry`, `about`, `messages`, then unknown fields. There is no frame, state or place.

**Type.** No type changed. The threads are in `DesignBook.comments`, as `DesignComment` with:

| Field | Value |
| --- | --- |
| `page` | `"book"`: `ide_design::WHOLE_BOOK`, the word `engine` and `shelves` already use |
| `frame` | the entry's id, as today |
| `frame_state` | `None` |
| `x`, `y` | always 0.5 after reading. They are not written |
| `number` | counted among the book's own threads |

**For the others**

- `host`: these files come from `book_files`, not from `page_files`. An unreadable one is in `trouble` with `page: None`.
- `engine`, `shelves`: a place given to such a comment is lost at the next read, so 0.5 and 0.5 should be stored from the start. `engine` still lets one be made without an entry. It is written without `entry` and the check accepts it, as a thread about the whole book; when that should not be, `engine` has to refuse it.
- `pieces`: `book` is no longer free as a page id. The `taken` test in `draw.rs` for a new page must refuse `ide_design::WHOLE_BOOK`. A folder `next/book` is told as trouble and not read.
- The check calls an entry id that does not exist bad. Removing an entry must take its threads along or leave the entry `retired`.
- Format 1: comments on page `book` go here with their entry's new id. One whose page no longer exists goes here too, without an entry.

**Tests added**: `a_comment_on_the_book_itself_names_an_entry` and `no_page_is_called_like_the_book_itself` in `tests/files.rs`, `a_comment_on_an_entry_that_is_not_there` in `tests/check.rs`; the format 1 test has such a comment too.

### Samples of the privacy scan

- **Built in**, for every project: the constants `SAMPLES`, `SAMPLE_HOSTS`, `SAMPLE_GUIDS`, `PUBLIC_GUID`, `LICENCES` and `NORMS` in `crates/ide-design/src/private.rs`. They hold `ORD`, Acme, Contoso, Orders, the hosts below, `a0000000-…`, every GUID beginning `00000000-`, Azure DevOps' public id, licences with a version of one or two digits, and norms.
- **`book.json` adds to them** with `samples`, whatever the case: a ticket prefix, an organisation, a host, a GUID, or a plain word such as `acrsharednpeus`. A word there also passes when the private list has exactly that word; the built-in ones do not overrule the private list.
- `x.visualstudio.com` and `x.atlassian.net` pass when one part of `x` between `-` is a sample, as in `convert`'s check. After `github.com/` and `dev.azure.com/` the whole name must be one.
- GUIDs are judged as in `capture/convert/privacy.ts`: those beginning `a0000000-` or `00000000-` and Azure DevOps' public id pass. `convert` looks at more hosts than this scan does.
- **Hosts for examples and tests** (`SAMPLE_HOSTS`): `example.com`, `example.org`, `example.net`, and everything under `.test`, `.example`, `.invalid` and `.localhost`. They pass in mail addresses too. `localhost` and `127.0.0.1`, with or without a port, never were a finding; a test holds that now. `capture/convert/privacy.ts` lets mail addresses pass only at `example.com`, so it is the stricter one there.
- Tests, not run: `a_guid_that_begins_with_zeros_is_made_up`, `domains_for_examples_and_tests_pass`, `the_built_in_samples_pass_without_a_list`, `what_only_looks_like_a_sample_still_stops`, `the_book_adds_its_own_samples` in `private.rs`.
