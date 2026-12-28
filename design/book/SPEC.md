# The design book: the plan

This is what every coder works from. `BRIEF.md` says what is wanted, `MAP.md` how it is built today, `INVENTORY.md`
which designs exist. Where this file and the code disagree about something that exists today, the code is right: say so in
your report. Where they disagree about something new, this file is right.

Words used here:

| Word | Meaning |
| --- | --- |
| book | everything under `.openidea/design/` |
| shelf | Built or Coming Next |
| page | a set of frames on one shelf |
| frame | one screen or part of one, with one or more states |
| state | one still drawing of a frame: one HTML file |
| spot | the name of a state: `page/frame/state`. `page/frame` means its first state |
| sheet | one file of shared styles |
| built side | `built/`, `styles/`, `fonts/`, `icons.html`, `pictures/`: only the capture writes them. And `screens/`, the list of what it draws (section 14) |
| next side | everything else in the book |
| record | the factory's database, outside the repository |

## 0. The shape in ten lines

1. A new crate, `crates/ide-design`, owns the format: reading, writing, checking, cutting, editing, comparing, putting a
   frame together. It knows nothing of the factory. The app, the agents' tools, the command line, the capture and the
   converter all go through it, so there is one reader and one writer.
2. A state's file holds only its own markup. Its classes name the shared sheets. Icons and pictures are named, not repeated.
3. The files lead. The record keeps a copy without drawings, and what belongs to one computer only.
4. The app puts a frame together when it is shown, and sends that one drawing.
5. The capture and the converter drive a browser and hand over raw pages. `ide-design` turns them into book files.
6. Copy, change, outline, difference: the same functions behind the agents' tools and `pnpm design`.
7. A proposal keeps the built drawing it was copied from, so its difference is exact however long it waits.
8. A Coming Next page becomes a task in one step. The Builder gets the difference; the Tester compares frame with frame.
9. The task's own branch brings the new built frames. When it has landed and they are there, the page leaves.
10. `HTML` is parsed with `dom_query`, which `Cargo.lock` already has through `tauri-utils`. No other new dependency in Rust, none in
    `package.json`.

## 1. The files, format 2

```
.openidea/design/
  README.md  .gitattributes
  book.json
  entries/colours.json  type.json  spacing.json  components.json  screens.json  assets.json
  styles/order.txt
  styles/tokens.css  base.css  fonts.css  <sheet>.css  earlier.css
  fonts/<name>.woff2
  icons.html
  pictures/<digest>.<png|jpg|webp|gif|svg>
  built/<page>/page.json
  built/<page>/<frame>.<state>.html
  built/<page>/comments/<comment>.json
  screens/open.json
  screens/<page>/<frame>.json
  next/<page>/page.json
  next/<page>/page.css
  next/<page>/<frame>.<state>.html
  next/<page>/from/<frame>.<state>.html
  next/<page>/comments/<comment>.json
  left/<page>.json
```

All of it is committed. Every file on the next side may also be edited with an editor.

**On one computer only**, in the factory's private data folder and never committed: who holds a frame, who is on the canvas,
the numbers of tasks, what the Tester found (`DesignBuilt`), earlier drawings, the activity shown in History, and
`design-files.json` (the digest of every file as the app last read or wrote it).

### Rules for every file

- UTF-8, `\n`, a final newline. JSON has two-space indents and the key order given below. A field that is empty or has its
  usual value is left out.
- Unknown JSON fields are kept in memory and written back (`#[serde(flatten)] rest: BTreeMap<String, Value>`), so an older app does not drop them.
- **No revision, no counter, no saved time, no digest of a file the book holds.** Changing a drawing changes one file.
- A digest is the first 32 hex digits of blake3, as `ide_factory::design::digest` makes it today. It moves to `ide_design::digest`.

### Ids

- `[a-z0-9]` and `-`, 1 to 64 characters, not starting or ending with `-`. Made from the title (`names::slug`): lower case, accents
  dropped, everything else one `-`. A title without such letters gives `page`, `frame` or `state`.
- A page id is unique in the whole book, over both shelves. A frame id is unique on its page, a state id in its frame. A taken
  id gets `-2`, `-3`.
- An id never changes. Renaming changes the title.
- A comment's id is `c-` and eight random hex digits. So two branches never make the same one.
- File names compare without case: `Board` and `board` are the same id and the check refuses both.

### `book.json`

| Field | Type | Meaning |
| --- | --- | --- |
| `format` | `2` | anything higher: the book is from a newer OpenIDEA and is left alone |
| `groups` | list of `{id, title}` | the groups of pages, in order. Shared by both shelves |
| `built` | `browser`, `pictures` or `command`, optional | how the built side is filled (section 14). Left out: `command` when there is a `capture`, else `pictures` |
| `capture` | string, optional | with `command`: the project's command that writes the built side. `{frames}` becomes a list `page/frame,page/frame` |
| `samples` | list of strings | words the privacy scan accepts: sample ticket prefixes and organisations |

It changes only when a group does, so two branches that add pages do not meet in it.

### `page.json`

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string | |
| `group` | group id, optional | without it the page stands under "Other" |
| `place` | number | order in the group. New pages take the last one plus 10. Equal places go by title |
| `ownStyles` | `true`, optional | the page does not use the product's sheets, only its `page.css`. For converted boards |
| `rows` | list of `{id, title}` | in order |
| `frames` | list, below | in order |
| `choice` | below, optional | Coming Next only |
| `task` | `{factory, title}`, optional | Coming Next only: the task that builds it. `factory` is a random word of eight letters the factory made for itself. The number stays in the record |
| `copyOf` | page id, optional | this page is the other half of a conflict (section 2) |

The page's id is its folder, its shelf the folder above. Neither is repeated inside.

A frame:

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `title` | string | |
| `caption` | string, optional | one or two sentences shown under the title |
| `row` | row id, optional | |
| `x`, `y` | whole numbers | place on the canvas |
| `width`, `height` | whole numbers | size of a state that has none of its own |
| `option` | letter, optional | `A` to `D`: the option it draws |
| `entry` | entry id, optional | the entry it draws |
| `becomes` | `page/frame`, optional | Coming Next only: the Built frame it will be |
| `states` | list, at least one | in order; the first is shown first |

A state: `{id, title, width?, height?, from?}`. `from` is the Built spot it was copied from. Its first content is beside it in
`from/<frame>.<state>.html`. The digest of the copy is not written anywhere: it is computed from that file.

**The same screen.** A Built frame's id `page/frame` is the id of a screen in the capture's list (section 7). A frame on
Coming Next names the screen it will be with `becomes`. When it is left out: the frame its first state came `from`, else
its own `page/frame`. A name that Built does not have means a new screen; the Builder adds it to the capture's list under that name.

A choice: `{question, options: [{letter, title, tradeoff, pick?}], chosen?, by?, note?, mix?, at?}`. Without `chosen` it is open.

### `page.css`

Rules of this page only, after all sheets. A proposal writes new styles here. So the styles a Builder has to write are this
file, whole. Class names a proposal adds are written `new__<name>`.

### The drawing: `<frame>.<state>.html`

A fragment with exactly one outer element. No `<html>`, `<head>`, `<link>`, `<script>`. Written by the app in one form (`markup::tidy`):

- One element per line, two spaces per level. An element whose children are all text and inline marks (`span b i em strong code a
  small br svg` without element children of their own) and which fits in 160 characters stays on one line.
- `class` first, then `id`, `style`, `data-icon`, the rest by name. Double quotes. No comments.
- Inside `<pre>`, `<textarea>` and any element with `data-keep` white space is left exactly as it is.
- A second `tidy` changes nothing.

What it may name:

| Written | Means |
| --- | --- |
| `class="board__bar"` | the class `bar` of sheet `styles/board.css` |
| `<svg class="icons__icon" data-icon="add" height="16" width="16"></svg>` | the drawing `add` from `icons.html` |
| `<img src="book:pictures/<digest>.png">`, `url(book:pictures/…)` in a style | a picture of the book |

One optional `<style>` may stand as the first child of the outer element. It is for what `page.css` cannot hold, such as an option's own look.

Readable alone: the class says which part of the product it is, the sheet of that name says in its first line which source
file it comes from, and texts and icon names are plain. A diff in git shows the changed element on its own line.

### Sheets

- `styles/<sheet>.css` is one stylesheet of the product as the browser read it, one selector list and one declaration per line, whole and not cut.
  The first line names its source: `/* src/features/factory/board/board.module.css */`.
- Name: the file's stem without `.module`. When two files under `src/` have that stem: `<folder>-<stem>`, and further folders until it is the only one.
- `tokens.css` holds the custom properties of Islands Dark under `:root`. `base.css` is `src/styles/global.css`. `fonts.css` holds
  `@font-face` with `url(book:fonts/…)`. `editor.css` holds the styles the editor makes while it runs. A library's sheet is `lib-<package>.css`.
- `order.txt` names all sheets, one per line, in the order the page loads them.
- `earlier.css` holds rules the product no longer has and Coming Next still uses. The capture moves them there and drops them when
  nothing uses them. So a proposal keeps its look when the product moves on.
- **A frame names a sheet by its name, not by a digest.** With a digest, one changed token would again change every file. The app
  computes digests of sheets to know what it has in memory; they are not in the files.

`icons.html` has one line per icon: `<svg data-icon="add" viewBox="0 0 16 16">…</svg>`, sorted by name, dark drawing only.

### Entries

One file per kind, a JSON list sorted by id with **one entry per line**: `{id, name, state, value?, frame?, uses?, width?, path?, made?}`.
`state` is `inUse`, `proposed`, `drawing` or `retired`. `frame` is `page/frame`. `made: "capture"` marks those the capture keeps; only it changes them.

### Comments

One file per thread: `{frame?, state?, x, y, about, messages: [{by, at, text}]}`. `about` is `open`, `drawing`, `changed` or
`resolved`. `by` is the word `Message.author` has today: the person is the person, never a name. `at` is UTC to the second. The number shown is
counted when the page is read: by first `at`, then id. Two people answering one thread on two branches: section 2.

### Pages that left

`left/<page>.json`: `{title, why, became?, task?, on}`. `why` is `built`, `dropped`. `became` lists Built frames. `task` is `{title}`. `on` is a date.
One small file per page, so History has its lines on every computer. The drawings are in git's history.

### Limits

| What | Most | Above it |
| --- | ---: | --- |
| one state's file | 512 KB | that state is not shown; the rest of the book is |
| the same | 96 KB | the check warns |
| `page.json` | 1 MB | that page is not shown |
| one picture | 2 MB | not shown, the check refuses |
| states in a frame | 24 | the check refuses |
| frames on a page | 60 | the check warns |
| frames in a book | 5,000 | the app reads the first 5,000 and says so |

### A small complete example

`.openidea/design/book.json`
```json
{
  "format": 2,
  "groups": [
    { "id": "factory", "title": "Software Factory" }
  ],
  "capture": "pnpm design:capture --only {frames}",
  "samples": ["ORD", "Acme", "Contoso"]
}
```
`.openidea/design/styles/order.txt`
```
tokens
base
Button
board
```
`.openidea/design/styles/board.css`
```css
/* src/features/factory/board/board.module.css */
.board__bar {
  display: flex;
  gap: var(--space-8);
}
```
`.openidea/design/built/work-board/page.json`
```json
{
  "title": "Work Board",
  "group": "factory",
  "place": 10,
  "rows": [
    { "id": "board", "title": "The board" }
  ],
  "frames": [
    {
      "id": "bar",
      "title": "Bar above the board",
      "row": "board",
      "x": 0,
      "y": 0,
      "width": 980,
      "height": 40,
      "states": [
        { "id": "usual", "title": "Usual" },
        { "id": "paused", "title": "Paused" }
      ]
    }
  ]
}
```
`.openidea/design/built/work-board/bar.usual.html` (`bar.paused.html` is like it)
```html
<div class="board__bar">
  <button class="Button__button Button__primary">
    <svg class="icons__icon" data-icon="add" height="16" width="16"></svg>
    New Task
  </button>
</div>
```
`.openidea/design/next/add-from-ticket/page.json`
```json
{
  "title": "Add a Task from a Ticket",
  "group": "factory",
  "place": 10,
  "frames": [
    {
      "id": "bar",
      "title": "Bar above the board",
      "caption": "A second button beside New Task.",
      "x": 0,
      "y": 0,
      "width": 980,
      "height": 40,
      "becomes": "work-board/bar",
      "states": [
        { "id": "usual", "title": "Usual", "from": "work-board/bar/usual" }
      ]
    }
  ]
}
```
`.openidea/design/next/add-from-ticket/bar.usual.html`
```html
<div class="board__bar">
  <button class="Button__button Button__primary">
    <svg class="icons__icon" data-icon="add" height="16" width="16"></svg>
    New Task
  </button>
  <button class="Button__button new__fromTicket">From Ticket…</button>
</div>
```
`.openidea/design/next/add-from-ticket/page.css`
```css
.new__fromTicket {
  margin-left: var(--space-4);
}
```
`from/bar.usual.html` there is byte for byte the Built file above. (`Button.css`, `icons.css`, `tokens.css`, `base.css` and `icons.html` are left out here.)

### From format 1

`old::read` reads a format 1 book once: entries without `versions`, pages, frames, comments. Everything goes to Coming Next, each frame with one state `usual`,
`ownStyles: true`. The app writes format 2, and only when all of it was written and read back does it delete `book.json` of format 1,
`frames/` and `versions/`. Nothing else is supported.

### Git

Two branches that change two pages, two comments, two drawings or two new pages touch different files. The same page's `page.json` can conflict;
it has one value per line so git shows a small conflict. Built-side conflicts are answered by running the capture again.
The book brings its own `.openidea/design/.gitattributes`: `* text eol=lf`, `pictures/** binary`, `fonts/** binary`. So nothing outside its folder is touched in any project. (This repository also has the same three rules in its root file; they may stay.)

## 2. Behaviour

### Where the book is

- One factory has one book: the one in its **main checkout**. A window on a linked worktree shows that book and changes it there. Reason: the
  board, the tasks and the team in that window are the main checkout's too, and two books with one team would make every tool ask "which?".
- The Design page's bar says so in such a window: "Design of the main checkout", with the folder's name as tooltip.
- A task's worktree has its own copy of the files by git. Its built side is what the Builder's capture writes. Its next side is not read by the app.
- An agent outside the factory works in the files of the checkout it stands in. They reach the app by git, like code.

### Reading

- At start, and whenever this process becomes the writer of the record: `ide_design::read(root)`.
- It never fails as a whole except for: the folder is a link, `format` is higher than 2, `book.json` exists and cannot be parsed.
- Everything else is told per file in `Trouble {path, text}`. A page whose `page.json` cannot be read keeps its place in the list, with the
  reason, and nothing on it can be changed. A missing, too large or malformed drawing makes that state say so.
- No `book.json` but other files there: unreadable, not empty.

### Noticing a change on disk

- The project watcher's batches already pass `crates/ide-host/src/project.rs`. A path under `.openidea/design/` of the main checkout calls
  `FactoryService::design_on_disk(root)`. It waits until nothing changed for 400 ms, then looks.
- When the main checkout has no window of its own, the runner looks every 30 s with `MEASURE`: names, sizes and times first, contents only of what differs.
- While git is in the middle of something (`MERGE_HEAD`, `rebase-merge`, `rebase-apply`, `CHERRY_PICK_HEAD`, `index.lock`) nothing is read or written.
  Changes made in the app wait and are written afterwards.

### Writing

- A change in the app is on record first, then written at once: only the files of what changed, each with `ide_vfs::write_atomic`.
- Before each write: the file's digest now is compared with `design-files.json`. Equal: write, note the new digest. Not equal: a conflict.
- A removed page or frame deletes only its own files, only when each is as the app knows it. Files the app does not know are left alone and reported.
- One lock per project (`WRITING`, as today) around look and write.

### Both sides changed

For each file: `base` is `design-files.json`, `disk` what is there, `mine` what the record would write.

| disk = base | mine = base | What happens |
| --- | --- | --- |
| yes | yes | nothing |
| no | yes | take the disk's |
| yes | no | write mine |
| no | no, and disk = mine | note the digest |
| no | no, and different | keep both |

Keep both means the disk keeps the name and mine gets another:

| File | Mine becomes |
| --- | --- |
| a drawing | a new state after it: id `<state>-mine`, title "Usual (from the app)" |
| `page.json` | a new page `<page>-mine` with `copyOf`, its drawings copied; title "… (from the app)" |
| `page.css` | goes with a page copy as above |
| a comment | messages of both, by time; the same `by`, `at`, `text` once. `about`: the disk's |
| an entry | both lines when ids differ; the same id: the disk's stays, mine becomes `<id>-mine` in state `proposed` |
| `book.json` | groups of both; the disk's order first |
| built side | the disk's, always |

The page says "This page was changed here and on disk. Both are kept." with the two titles as links, until one of them is removed. A
conflict inside a file (git's markers) makes that file unreadable. The page says "Git left a conflict in this file." with **Open File**.

Nothing is ever written over a file that could not be read.

### Second computer, off, on, start over

- A second computer has the files by git and an own record. It sees frames, comments, choices, and that a page is a task elsewhere (`task.factory` is not its own word).
- Turning the factory off stops reading and writing. Files stay. Turning it on reads them again.
- Start Over makes a new record and a new `factory` word; the book is read from the files. Pages that name the old word show "A task of another factory", and can be made a task again after a question.
- Undoing the start removes the book only when git does not know it and it is what the factory itself wrote: as today, with `ide_design::write` in a temporary folder.

### Git's view of the book

- The book is no longer one of the factory's own files. It leaves `OWN` and `info/exclude`; lines an earlier version put there are removed at the next start. "The factory's own files" in the team settings means the agreement only.
- Pages changed in the app are ordinary changes in the main checkout. The person commits them, or the next landing takes them along: `with_own_files` copies
  the **next side** of the main checkout into the merge, under both settings. The **built side** is settled file by file: the branch's where the branch changed
  it since it left the main branch, else the main checkout's, also when that is not committed yet. So what the button or a landing captured there is taken along.
- Groups the branch added to `book.json` are added to the main checkout's; everything else in that file is the main checkout's.
- A task's branch cannot change the next side: the landing puts back what the main checkout has. When a merge conflicts only in built-side files, the
  candidate's are taken, the landing goes on, and the History says "Run the capture again: two tasks changed the same built screens."
- `versions::is_agreement` still covers the whole book: going back a version does not take designs back, and a task's list of changed files does not show it.
  The restored product's built side is then ahead; History says to run the capture.

### Starting without a book

As today, `gather.rs` takes colours, type, spacing, components and assets into the entries, and still HTML screens on a page "Found in the project" on Coming Next. Changed:
it never takes `*.dc.html`, and never looks inside a folder that has a `canvas.json`.

### Earlier drawings

When a drawing changes, by the app or on disk, its content before is kept in `<data>/drawings/<2>/<32 hex>` and one line goes to the record: at most 30 per state,
oldest first out. Files no line names are removed at start. On another computer the list is empty; git has the rest.

## 3. State and calls

### `ide-design`: types the app sees

They live in `crates/ide-design/src/model.rs`, derive `Clone, Debug, PartialEq, Serialize, Deserialize, specta::Type`, camelCase, f64 fields with
`#[specta(type = u32)]` (as `Num` does in `ide-factory`). `ide-factory` re-exports them all with `pub use ide_design::model::*;` in place of its own of the same names.

```rust
pub enum DesignShelf { Built, Next }
pub enum DesignKind { Colour, Type, Spacing, Component, Screen, Asset }
pub enum DesignState { InUse, Proposed, Drawing, Retired }            // of an entry, unchanged
pub enum CommentState { Open, Drawing, Changed, Resolved }            // unchanged
pub enum ChoiceState { Open, Chosen }                                 // unchanged
pub enum DesignStanding { Drawn, Offered, Chosen, Task, Building, Built }

pub struct DesignBook {
    pub groups: Vec<DesignGroup>,
    pub entries: Vec<DesignEntry>,
    pub pages: Vec<DesignPage>,          // both shelves; by group order, place, title
    pub frames: Vec<DesignFrame>,        // in page order
    pub comments: Vec<DesignComment>,
    pub left: Vec<DesignLeft>,           // newest first
    pub capture: Option<String>,
    pub built_by: DesignBuiltBy,         // section 14, as are the next two
    pub screens: Vec<DesignScreen>,
    pub opening: DesignOpening,
    pub samples: Vec<String>,
    pub trouble: Vec<DesignTrouble>,
    pub present: Vec<DesignPresence>,    // unchanged type
    pub history: Vec<DesignLine>,        // of this computer, newest last, 500
}
pub struct DesignGroup { pub id: String, pub title: String }
pub struct DesignRow { pub id: String, pub title: String }
pub struct DesignTrouble { pub path: String, pub page: Option<String>, pub text: String }  // path from the project
pub struct DesignLine { pub at_ms: f64, pub text: String }
pub struct DesignPage {
    pub id: String, pub shelf: DesignShelf, pub title: String,
    pub group: Option<String>, pub place: f64,
    pub own_styles: bool,
    pub rows: Vec<DesignRow>,
    pub choice: Option<DesignChoice>,
    pub task: Option<DesignTask>,
    pub built: Option<DesignBuilt>,
    /// None on Built. Filled by `ide_factory::design::shown`.
    pub standing: Option<DesignStanding>,
    pub copy_of: Option<String>,
    /// Why its file can't be read. Nothing on it can be changed then.
    pub problem: Option<String>,
}
/// `number` is None when the task is another factory's.
pub struct DesignTask { pub number: Option<u32>, pub title: String }
pub struct DesignFrame {
    pub id: String,                      // "page/frame"
    pub page: String, pub title: String, pub caption: Option<String>, pub row: Option<String>,
    pub x: f64, pub y: f64, pub width: f64, pub height: f64,
    pub option: Option<String>, pub entry: Option<String>,
    pub becomes: Option<String>,
    pub states: Vec<DesignFrameState>,
    pub holder: Option<String>,
}
pub struct DesignFrameState {
    pub id: String, pub title: String,
    pub width: Option<f64>, pub height: Option<f64>,
    pub from: Option<String>,            // a Built spot
    /// The built drawing is another one than when this was copied.
    pub moved_on: bool,
    pub digest: Option<String>,          // None: no drawing
    pub bytes: u32,
    pub problem: Option<String>,
}
pub struct DesignChoice { pub question: String, pub options: Vec<ChoiceOption>, pub state: ChoiceState,
    pub chosen: Option<String>, pub by: Option<String>, pub note: Option<String>, pub mix: Option<String>, pub at_ms: Option<f64> }
#[serde(rename = "DesignOption")]
pub struct ChoiceOption { pub letter: String, pub title: String, pub tradeoff: String, pub pick: bool }
pub struct DesignEntry { pub id: String, pub kind: DesignKind, pub name: String, pub state: DesignState,
    pub value: Option<String>, pub frame: Option<String>, pub uses: Vec<String>, pub width: Option<u32>,
    pub path: Option<String>, pub captured: bool, pub versions: Vec<DesignVersion> }   // versions: this computer's
pub struct DesignVersion { pub digest: String, pub at_ms: f64, pub by: String, pub note: String }
pub struct DesignComment { pub id: String, pub page: String, pub frame: Option<String>, pub frame_state: Option<String>,
    pub number: u32, pub x: f64, pub y: f64, pub state: CommentState, pub messages: Vec<DesignNote> }
pub struct DesignNote { pub by: String, pub at_ms: f64, pub text: String }
pub struct DesignLeft { pub page: String, pub title: String, pub why: LeftWhy, pub became: Vec<String>, pub task: Option<String>, pub on: String }
pub enum LeftWhy { Built, Dropped }
pub struct DesignBuilt { pub candidate: String, pub picture: Option<String>, pub checked: Option<String>,
    pub differences: Vec<String>, pub frames: Vec<DesignBuiltFrame>, pub by: String, pub at_ms: f64, pub accepted: bool }
/// `document`: the built frame of the task's worktree, put together, kept by digest.
pub struct DesignBuiltFrame { pub frame: String, pub state: String, pub document: Option<String>, pub differences: Vec<DesignDifference> }
pub struct DesignDifference { pub kind: DifferenceKind, pub at: String, pub was: Option<String>, pub now: Option<String> }
pub enum DifferenceKind { Added, Removed, Moved, Text, Class, Style, Attribute, Icon, Rule, Picture }   // Picture: section 14
```

Gone: `DesignBook.revision`, `saved_ms`, `DesignPage.in_use`, `DesignFrame.html`, `note`, `revision`, `DesignEntry.version`, `comments`.

### `ide-design`: functions

```rust
pub const FOLDER: &str = ".openidea/design";
pub const MOST_DRAWING: usize = 512 << 10;
pub fn digest(text: impl AsRef<[u8]>) -> String;

// names.rs
pub fn slug(title: &str, or: &str) -> String;
pub fn free(wanted: &str, taken: impl Fn(&str) -> bool) -> String;
pub fn is_id(text: &str) -> bool;
pub struct Spot { pub page: String, pub frame: String, pub state: Option<String> }
impl std::str::FromStr for Spot { type Err = IdeError; }
pub fn is_built_side(path_in_book: &str) -> bool;                   // `screens/` too

// files.rs
pub struct Files(pub BTreeMap<String, Vec<u8>>);                    // path in the book -> content; only small files, no drawings
pub struct Read { pub book: DesignBook, pub digests: BTreeMap<String, String> }   // every file of the book
pub fn read(root: &Path) -> IdeResult<Option<Read>>;                // None: no book
pub fn reread(root: &Path, before: &Read, changed: &BTreeSet<String>) -> IdeResult<Read>;
pub fn page_files(book: &DesignBook, page: &str) -> IdeResult<Files>;   // page.json and comments as they would be written
pub fn book_files(book: &DesignBook) -> IdeResult<Files>;           // book.json, entries, left
pub fn drawing(root: &Path, spot: &Spot) -> IdeResult<String>;      // the markup; checks links, size, names
pub fn drawing_path(book: &DesignBook, spot: &Spot) -> IdeResult<String>;
pub fn put(root: &Path, path: &str, bytes: &[u8]) -> IdeResult<String>;   // tidy for drawings, atomic, no links; answers the digest
pub fn remove(root: &Path, path: &str) -> IdeResult<()>;

// markup.rs
pub fn tidy(html: &str) -> IdeResult<String>;                       // refuses script, link, handlers, outside addresses, two outer elements
pub struct OutlineOptions { pub lines: usize, pub text: usize, pub depth: Option<usize> }  // 120, 40, None
pub fn outline(html: &str, options: &OutlineOptions) -> String;
pub fn piece(html: &str, at: &At) -> IdeResult<String>;             // exactly one element
pub fn find(html: &str, text: &str) -> Vec<String>;                 // selectors of elements with that text, at most 20
pub enum At { Selector(String), Text(String) }

// edit.rs
pub enum Edit {
    Replace { at: At, with: String }, Inside { at: At, with: String }, Before { at: At, with: String }, After { at: At, with: String },
    Remove { at: At }, Text { old: String, new: String }, Class { at: At, add: Vec<String>, remove: Vec<String> },
    Attribute { at: At, name: String, value: Option<String> },
}
pub enum Part { Html(String), Of { spot: String, at: At } }         // `with` of an edit may be a Part in tools and CLI
pub fn edit(html: &str, edits: &[Edit]) -> IdeResult<String>;       // in order, all or none; an error names the edit's number
pub fn css_edit(css: &str, rules: &str) -> IdeResult<String>;       // a rule with the same selector is replaced, `{}` removes it, others are added

// css.rs
pub fn used_classes(html: &str) -> BTreeSet<String>;
pub struct Sheets { /* parsed, with an index from class to rules */ }
impl Sheets { pub fn read(root: &Path) -> IdeResult<Self>; pub fn cut(&self, classes: &BTreeSet<String>) -> String;
    pub fn missing(&self, classes: &BTreeSet<String>) -> Vec<MissingStyle>; pub fn source(&self, class: &str) -> Option<&str>; }

// compose.rs
pub struct Shared { pub sheets: Sheets, /* icons, fonts, pictures */ }
impl Shared { pub fn read(root: &Path) -> IdeResult<Self>; }
pub fn compose(root: &Path, shared: &Shared, page: &DesignPage, html: &str, size: (f64, f64)) -> IdeResult<String>;   // a whole still document

// differ.rs
pub struct Compared { pub differences: Vec<DesignDifference>, pub css: String, pub tokens: Vec<String>, pub sources: Vec<String> }
pub fn compare(was: &str, now: &str, page_css: &str, sheets: &Sheets) -> IdeResult<Compared>;
pub fn told(compared: &Compared) -> String;                         // the text agents read

// draw.rs: on a root, used by the CLI; the host uses the same planning half
pub struct Plan { pub page: DesignPage, pub frames: Vec<DesignFrame>, pub put: Vec<(String, String)> }   // path, content
pub fn plan_copy(root: &Path, book: &DesignBook, from: &Spot, all_states: bool, to: &CopyTo) -> IdeResult<Plan>;
pub fn plan_change(root: &Path, book: &DesignBook, change: &Change) -> IdeResult<Plan>;

// check.rs, take.rs, canvas.rs, old.rs
pub fn check(root: &Path, private_words: &[String]) -> IdeResult<Vec<Finding>>;   // Finding { path, line: Option<u32>, bad: bool, text }
pub fn take(root: &Path, drop: &Path, shelf: DesignShelf, only: Option<&[String]>) -> IdeResult<Taken>;
pub fn canvas(root: &Path, page: &str, out: &Path) -> IdeResult<Vec<PathBuf>>;
```

### The factory's state

- `State.design: DesignBook` stays. It has no HTML. `standing`, `moved_on` and `digest` are filled on reading and never trusted from a client.
- New in `State`, with `#[serde(default)]`: `design_local: DesignLocal { word: String, tasks: BTreeMap<String, u32>, versions: BTreeMap<String, Vec<DesignVersion>>, built: BTreeMap<String, DesignBuilt> }`.
  Keys: page ids, and spots for versions. `word` is made when it is empty.
- The database goes from format 3 to 4: each `designFrame` row's `html` moves to `<data>/drawings/`, the row becomes the new type with one state `usual`; other design rows take the new fields.
  The step needs the data folder, which `store` has. If the project has a readable format 2 book, the files win at the next start, and the old rows are gone.
- Before the first write to a project whose record is not empty and which has a readable book: the files lead. What only the record had goes to Coming Next pages with `copyOf` unset and title "… (from this computer)".

### Actions (`FactoryAction`)

Removed: `DesignFrameSave`, `DesignFrameMove`. Changed: `DesignFrameRemove`, `DesignPageAdd`, `DesignComment`, `DesignCompare`. All other design actions stay as they are unless listed.

```rust
DesignPageAdd   { title: String, group: Option<String> }                 // receipt.made: the id
DesignPageChange{ page: String, change: DesignPageChange }
DesignPageRemove{ page: String }                                         // leaves as `dropped`
DesignPagesOrder{ pages: Vec<String>, group: Option<String> }            // these, in this order, in this group
DesignGroups    { groups: Vec<DesignGroup> }                             // the whole list; a group with pages can't go
DesignFramesMove{ moves: Vec<DesignMove> }                               // one action for all that moved
DesignFrameChange { frame: String, change: DesignFrameChange }
DesignFrameRemove { frame: String, state: Option<String> }               // the last state takes the frame with it
DesignDraw      { page: DesignPage, frames: Vec<DesignFrame> }           // host only: after it stored the drawings. A client that sends it is refused
DesignMakeTask  { page: String, size: Option<TaskSize>, again: bool }    // receipt.task: the number
DesignComment   { page, frame, frame_state: Option<String>, x, y, text }
DesignCompare   { page, picture, checked, differences, frames: Vec<DesignBuiltFrame> }
DesignEntryFrom { frame: String, name: String, kind: DesignKind }        // a drawn frame becomes an entry, state `proposed`
```
`DesignPageChange { title, group, rows, copy_settled }`, `DesignFrameChange { title, caption, row, option, becomes, width, height, states }`: every field `Option`, `None` leaves it. An empty string takes
`group`, `caption`, `row`, `option` or `becomes` away. `states` is a list of `{id, title}` in the wanted order; it cannot add or drop one. `DesignMove { frame, x, y }`. In `DesignCompare`, `frames` is filled by the host; what a client sends there is dropped.

### Commands in `crates/ide-host/src/ops/factory.rs`

| Command | Trust | Input beside `window` | Output |
| --- | --- | --- | --- |
| `factory_design` (changed) | always | `known: Option<String>` | `DesignRead { stamp: String, book: Option<DesignBook> }`; no book when `known` is still the stamp |
| `factory_design_drawing` (new) | always | `of: DesignDrawingOf` | `DesignDrawing { document: Option<String>, problem: Option<String> }` |
| `factory_design_versions` (new) | always | `spot: String` | `Vec<DesignVersion>`, newest first |
| `factory_design_difference` (new) | always | `spot: String` | `DesignDifferences { from: Option<String>, moved_on: bool, differences: Vec<DesignDifference>, css: String, tokens: Vec<String>, sources: Vec<String> }` |
| `factory_design_draw` (new) | trusted | `draw: DesignDrawRequest`, below | `FactoryReceipt` |
| `factory_design_version` | removed | | |

```rust
pub enum DesignDrawingOf { State { spot: String }, Version { spot: String, digest: String }, From { spot: String }, Document { digest: String }, Entry { digest: String } }
/// What the page itself can draw: no markup passes through the window.
pub enum DesignDrawRequest {
    Copy { from: String, all_states: bool, page: Option<String>, title: Option<String> },   // no page: a new one with this title
    State { spot: String, title: String },                                                   // a copy of a state as a new state
    Restore { spot: String, digest: String },
}
```
(The input of `factory_design_draw` is `draw: DesignDrawRequest`.) All five types are in `crates/ide-host/src/factory/design.rs` and derive `specta::Type`; enums are tagged with `type`, camelCase, like `FactoryAction`.

- `stamp` is a digest of the serialised shown book, computed once per change and kept.
- `Shared` is read once per project and again when a built-side file changed. Composed documents: an LRU of 64 by (drawing digest, `page.css` digest, digest of the built side).
- Events: none new. `FactoryChanged` with a higher revision comes after a change on disk was taken in, since that is recorded.
- `src-tauri` gets nothing: the adapters are derived. `src-tauri/tests/commands.snap` is regenerated.

**`src/bindings.ts` will export** every type above by its Rust name (`ChoiceOption` as `DesignOption`), `DesignRead`, `DesignDrawing`, `DesignDrawingOf`, `DesignDrawRequest`, `DesignDifferences`, `DesignPageChange`, `DesignFrameChange`,
`DesignMove`, and the commands `factoryDesign`, `factoryDesignDrawing`, `factoryDesignVersions`, `factoryDesignDifference`, `factoryDesignDraw`. In TypeScript `Option<T>` is `T | null`, enum values are camelCase.

### Frontend client

`FactoryClient` in `src/features/factory/client.ts`:
```ts
design(known: string | null): Promise<DesignRead>;
drawing(of: DesignDrawingOf): Promise<DesignDrawing>;
drawingVersions(spot: string): Promise<DesignVersion[]>;
designDifference(spot: string): Promise<DesignDifferences>;
draw(request: DesignDrawRequest): Promise<FactoryReceipt>;
```

## 4. Who may write where

Checked in `crates/ide-factory/src/policy.rs` and `design.rs`; the host checks nothing by itself. "Drawing" is every action that changes a page, frame, state or entry.

| Who | Built | Coming Next | Choice | Make a task | Entries |
| --- | --- | --- | --- | --- | --- |
| Capture (`take`, on files) | writes | only moves rules to `earlier.css` | – | – | those it made |
| Person | comments | everything | chooses, mixes | yes | proposed ones; can put them in use |
| Lead | comments | everything | chooses, mixes | yes, when it may add tasks (`lead_may_add_tasks`) | proposed |
| Designer | comments | draws, offers, resolves | – | – | proposed |
| Tester | comments | compares | – | – | – |
| Everyone else | comments | comments | – | – | – |

Rules, each with its sentence:

1. Any drawing action on a Built page: "Only the capture changes what is built. Copy the frame to Coming Next and change it there."
2. A frame someone else holds: as today.
3. `DesignMakeTask` on a page whose choice is open: "Choose an option first. A design with an open choice can't be built."
4. The same on a page without a drawing, or with one that cannot be read: "{frame} has no drawing yet."
5. The same when an open task of this factory builds it: "#{n} builds this design already."
6. The same when another factory's task builds it, without `again`: "Another copy of this project has a task for this design." The person is asked; the Lead must say `again`.
7. Drawing on a page whose task is being built or later: allowed, and the task's Builder is told in the task's conversation: "The design changed: {frame}, {state}."
8. Removing a page with an open task: "Set #{n} aside first."
9. Offering on a page that is a task: refused, "#{n} builds this design already."
10. A page with `problem`: "This page can't be read. Fix {path} first."
11. The files a task's branch may bring: built side only (section 2, landing).
12. `DesignAccept` stays the person's alone.

While the factory is paused: comments, choosing and drawing by the person go on; the lists in `policy.rs` get the new actions beside the old ones they replace. `DesignMakeTask` counts like `AddTask`.

### Design → task

`DesignMakeTask` makes a card through `work::add`:

| Part of the card | Content |
| --- | --- |
| title | the page's title |
| goal | "Build the design “{title}”." and the captions of its frames, one per line |
| includes | first "Design of {title}: {letter}, {option}" (without a choice: "Design of {title}"), then the choice's note, then per frame "{title}: {states}. It is {becomes}" with "a new screen" when Built lacks it, then each open comment as "Asked on the design: {text}" |
| checks | per frame: "“{frame}” looks like its design in each state: {states}". When Built is filled by `browser` or `command`: "The capture shows {becomes, …} as built" |
| person judges | "That it looks as designed" |
| size | given, else medium with up to 3 frames, large above |

Only frames of the chosen option count, and frames without an option. For the person the checks are locked and the task starts by the usual rules. For the Lead it is an undoable change like `AddTask`.
The page gets `task`, and `design_local.tasks` the number.

### Where a page stands

`design::shown(state) -> DesignBook` computes it, first match wins:

| Standing | When | Said |
| --- | --- | --- |
| `built` | its task is done | "Built by #47. Waits for the capture" |
| `building` | its task is building, testing, in review or needs you | "Being built by #47" |
| `task` | it has an open task that has not begun, or one of another factory | "Task #47" / "A task of another copy" |
| `offered` | its choice is open | "Waits for your choice" |
| `chosen` | an option was chosen | "B is chosen" |
| `drawn` | else | "Drawn" |

A task set aside does not count: the page stands as before it.

### Leaving Coming Next

After every reading of files and after every landing, `design::arrived(state)` looks at pages in `built`. A page leaves when each frame that was built is there: the Built frame it `becomes` exists, has every
state of the proposal by id, and each such drawing differs from the one in `from/` (a state without `from` only has to exist). Then: its folder goes, `left/<page>.json` is written with `why: built`, the task's title and `became`,
History says "“{title}” is on the Built shelf. #47 built it.", and `DesignTask`'s number stays in the History line. If the capture ran and shows no difference, the page stays and its line reads "Built by #47. The capture shows no change."
`Remove Page` is always there.

## 5. The page

The three views, the canvas, comments and choices stay as they are. All new parts are from `src/ui/`; no new control is drawn.

### Shelves

- In Canvas: a `SegmentedControl` in the bar after the views, "Built | Coming Next", with the number of pages. It filters the side list. The last one is remembered per project; first time: Coming Next when it has pages, else Built.
- The Book view has no shelf: entries belong to the whole. Its Screens section lists Built frames by group.
- History shows the shelf's `left` lines first ("On the Built shelf since 28 December", with links to the frames), then this computer's lines.

### Side list (Canvas)

- The buttons in `SideList.tsx` become a `Tree` for pages: group → page. `treeReorder` moves pages within and between groups. "On this page" below it lists rows → frames. The 44 px strip stays: pages by their first letter, groups as a line.
- A page's end: its standing on Coming Next (icon `StatusMark` and words; only the icon under 200 px, with a tooltip); on Built nothing. A page with `problem` or `copyOf`: a warning mark.
- Pages without a task are listed like all others. The Work tab's Design view shows pages with a task or a choice, as now; its empty state gets a link "See what is coming next".
- A typed filter (`SearchField`, shown by **Find in Pages**) finds pages and frames by title, over both shelves.
- Built is read only: no reordering, no rename, no **Add Designs**. The menu has Open, Copy to Coming Next, Copy the Name for an Agent.

### On a frame

- **State switch**: a `Select` of variant `chip` at the right of the frame's title, only with two states or more: "Usual ▾", list of titles. It is on the page canvas, the choice canvas and the Work tab's stage. Which state is shown is kept in the page's own state, not in the book.
- **All States**: in the frame's menu. Draws the frame's states side by side under it, for looking only, until pressed again.
- Caption under the title, one line, whole in the tooltip. Row titles stand above their first frame, in the size of a page title at 100%.
- A state without a drawing: `EmptyState` in the frame with the reason and **Open File**.
- `movedOn`: a chip "The product changed since", in the menu **Copy Again from Built** (makes a new state; nothing is replaced).
- **What Changed**: a toggle in the bar for a selected frame with `from`. The canvas shows the built frame left and the proposal right, and a `Popup` list of the differences: icon by kind, `at`, before and after. Code in it has the editor's colours and does not wrap. Below it the page's CSS.
- **Earlier Drawings**: the existing Versions panel, for a state too: list left, before and after right, **Bring Back**.

### Coming Next, per page

A line under the bar (the existing head of the page canvas): title, standing in the words of section 4, and one button for the next step:

| Standing | Shown beside the words | Button |
| --- | --- | --- |
| drawn | how many frames and states | **Make It a Task** |
| offered | the letters | **Choose** (opens the options); **Make It a Task** is disabled with rule 3's sentence as tooltip |
| chosen | the letter and title | **Make It a Task** |
| task, building | link to the task | **Open the Task** |
| built | link to the task, and what the capture still lacks | **Copy the Capture Command** when the book has one |

**Make It a Task** opens a `Popup` anchored to the button, like New Task: title and size (`Select`), what the task will say (read only, from the same words as section 4), **Add**. It then opens the card. In the list it is an icon button on the row's hover and focus, with a tooltip.

### Work tab

- Brief, Options, Chosen, Built stay. Chosen draws the frames with their states and has **What Changed**.
- Built: when `built.frames` has the shown frame and state: the built document beside the proposal in the same size, and its differences as the list. Else the Tester's picture, as now. **Looks Right** and the way back stay.

### How drawings reach the screen

- `drawings.ts` in `src/features/factory/design/`: a cache by (what, digest) of 60 documents, at most 4 calls at a time, nearest to the middle first, dropped when the frame left the screen before its turn.
- The canvas draws at most 24 frames live. Others near the screen, and all under 12% zoom, are a plain tile with the title. This replaces "a full iframe at every zoom".
- `frameDocument.ts` keeps the empty `sandbox` and its policy (`default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:`). `compose` already gives only data addresses; the policy is the second lock.

### Actions

Category "Software Factory", `when: hasFactory`. Those marked C need `factoryDesignCanvas`, those marked L the new context `factoryDesignList` (focus in the page list). A person changes keys as usual.

| Id | Title | Key, macOS / Windows and Linux |
| --- | --- | --- |
| `factory.design.showBuilt` | Design: Built | – |
| `factory.design.showNext` | Design: Coming Next | – |
| `factory.design.findPage` | Find in Pages | none of its own; typing in the list starts it |
| `factory.design.newPage` | New Design Page… | – |
| `factory.design.newGroup` | New Group of Pages… | – |
| `factory.design.renamePage` L | Rename… | F2 (IntelliJ: Shift+F6 too) |
| `factory.design.removePage` L | Remove Page | Backspace, Delete / Delete |
| `factory.design.pageUp`, `.pageDown` L | Move Up, Move Down | Alt+Shift+Up, Alt+Shift+Down |
| `factory.design.copyToNext` | Copy to Coming Next | – |
| `factory.design.makeTask` | Make It a Task | – |
| `factory.design.openTask` | Open the Task | – |
| `factory.design.nextState`, `.previousState` C | Next State, Previous State | Alt+. , Alt+, |
| `factory.design.allStates` C | All States | – |
| `factory.design.changes` C | What Changed | – |
| `factory.design.earlier` | Earlier Drawings | – |
| `factory.design.caption` C | Edit Caption… | – |
| `factory.design.rowTitle` C | Row Title… | – |
| `factory.design.makeEntry` | Add to the Book… | – |
| `factory.design.copyName` | Copy the Name for an Agent | – |
| `factory.design.copyCapture` | Copy the Capture Command | – |

"–": on purpose no default key; it is in menus and Search Everywhere. If a key above is taken in a keymap in the same context, leave it out there and say so. Each key goes into the four keymap files beside `factory.design.zoomIn`, and into `src/features/factory/shortcuts.test.ts`.

Removing asks first when the page has drawings: a `Dialog` "Remove “{title}”? Git keeps what was committed." Names are typed in place in the `Tree`, as elsewhere.

### Texts

Text catalog (`src/platform/locales/text/en.json`, the key is the English text; `zh.json`). `{0}` in the catalog where code has `${}`. Texts that exist are not repeated here.

| English | Chinese |
| --- | --- |
| Coming Next | 即将推出 |
| Built and coming next | 已构建与即将推出 |
| Make It a Task | 创建为任务 |
| Open the Task | 打开任务 |
| Drawn | 已绘制 |
| Waits for your choice | 等待你选择 |
| {0} is chosen | 已选择 {0} |
| Task #{0} | 任务 #{0} |
| A task of another copy | 另一个副本中的任务 |
| Being built by #{0} | 正由 #{0} 构建 |
| Built by #{0}. Waits for the capture | 已由 #{0} 构建，等待截取 |
| Built by #{0}. The capture shows no change. | 已由 #{0} 构建，截取结果没有变化。 |
| Copy to Coming Next | 复制到即将推出 |
| Copy Again from Built | 从已构建重新复制 |
| Copy the Name for an Agent | 复制名称供智能体使用 |
| Copy the Capture Command | 复制截取命令 |
| New Design Page… | 新建设计页面… |
| New Group of Pages… | 新建页面分组… |
| Remove Page | 移除页面 |
| Remove “{0}”? Git keeps what was committed. | 移除“{0}”？已提交的内容仍保留在 Git 中。 |
| Next State | 下一个状态 |
| Previous State | 上一个状态 |
| All States | 所有状态 |
| State shown | 显示的状态 |
| What Changed | 更改内容 |
| Changed from the built screen | 与已构建界面的差异 |
| Nothing differs from the built screen. | 与已构建界面没有差异。 |
| Styles of this page | 此页面的样式 |
| Earlier Drawings | 早期绘制 |
| Bring Back | 恢复 |
| No earlier drawings on this computer. Git has those that were committed. | 此计算机上没有早期绘制。已提交的可在 Git 中找到。 |
| Edit Caption… | 编辑说明… |
| Row Title… | 行标题… |
| Add to the Book… | 添加到手册… |
| The product changed since | 产品此后已更改 |
| This drawing can't be shown | 无法显示此绘制 |
| This page was changed here and on disk. Both are kept. | 此页面在应用和磁盘上都有更改，两份均已保留。 |
| Git left a conflict in this file. | Git 在此文件中留下了冲突。 |
| This page can't be read. Nothing on it was changed. | 无法读取此页面，其内容未被更改。 |
| Design of the main checkout | 主检出的设计 |
| Only the capture changes what is built. | 只有截取会更改已构建的内容。 |
| Nothing is captured yet | 尚未截取任何内容 |
| Nothing is coming next yet | 还没有即将推出的设计 |
| Copy a built screen to start a design. | 复制一个已构建的界面以开始设计。 |
| See what is coming next | 查看即将推出的设计 |
| {0} frames, {1} states | {0} 个画框，{1} 个状态 |
| On the Built shelf since {0} | 自 {0} 起已构建 |
| What the task will say | 任务内容 |

Action titles above that are not in this table are added too, in both files; `words` owns both files and takes every new `tx("…")` of the round, and the sentences of section 4 where `textCatalog.test.ts` asks for them. Texts that nothing uses any more leave.

### Keyboard, focus, widths, themes

- The list is one tab stop with arrows; Enter opens; typing filters; Escape clears, then goes back to the canvas. After a page is removed the next one has focus. After a popup or dialog the button that opened it has.
- The state switch is reached with Tab after the frame's title. Its name for a reader is "State shown, {frame}".
- The bar: under 760 px the shelf switch becomes a `Select`; under 560 px counts and words of standing go and their icons stay. The list turns into the strip as it does today.
- Dark first. In light the page around the frames follows the theme; frames stay as they were drawn. Check both, and Chinese.
- Motion: only what the canvas already does; nothing new moves.

## 6. Agents' tools and instructions

### What an agent spends

Agents never get a whole drawing unless they ask with `whole`. Sizes are for the answer.

| Case | Calls | About |
| --- | --- | ---: |
| **A small change to an existing screen** | skill or role text 900, find the screen 200, copy 150, outline 1,300, one piece 400, change and its answer 400, difference 250 | **3,600 tokens** |
| **A new screen from parts of existing ones** | the same start 1,100, outlines of 3 screens cut to 60 lines 2,400, new page and frame from 5 parts 900, two rounds of changes 1,400, two states 600, outline and difference 1,600 | **8,000 tokens** |

The tests of `pieces` hold the numbers that can be held: an outline is at most 6,000 characters, an answer to a change at most 1,200, a list of pages 4,000. 4 characters are counted as one token.

### The tools (`crates/ide-host/src/factory/tools.rs`)

`design_save` goes. Six tools:

**`design_read`** (reads). Everything optional.

| Input | Answer |
| --- | --- |
| nothing, or `query` | one line per page: shelf, id, title, standing. Built pages by group with their frame ids. At most 4,000 characters, then "… 40 more. Give `query`." |
| `at: "page"` | frames with states and sizes, rows, choice, open comments with ids, `page.css` size |
| `at: "page/frame[/state]"` | the outline |
| and `part: "<selector>"` or `text: "…"` | that element, whole, up to 8,000 characters |
| and `find: "…"` | selectors of what holds the text |
| and `diff: true` | the difference to `from`, then the page's CSS |
| and `whole: true` | the file, when under 40,000 characters; else refused with its size and how to read parts |
| `styles: "board__bar"` | the rules of that class and the source file |
| `brief: true` | below, for the task the agent has, or `task` |

An outline line: two spaces per level, `tag.class.class#id "text cut at 40…" [icon add] 980×40`; sizes only from `style` or attributes. Repeated siblings of the same shape: the first two, then `… 12 more like it`. A long tree ends with `… 210 lines more under .board__columns. Read that part.`

**`design_draw`** (writes; Lead and Designer). One of:

| Input | Does |
| --- | --- |
| `copy: "page/frame[/state]"`, `page` (id, or the title of a new page), `states?: "all"`, `title?`, `option?` | copies on disk; nothing passes through the agent. A frame of that name there: the copy gets `-2` |
| `at: "page/frame/state"`, `edits: […]`, `css?` | changes it, all or nothing |
| the same with `as: "Title"` | a new state: that state plus these edits |
| `new: "Title"`, `page`, `width`, `height`, `html` or `parts`, `css?`, `becomes?`, `state?` | a new frame |

An edit names exactly one place: `at` (a selector) or `text` (text that occurs once), and one of `replace`, `inside`, `before`, `after` (each markup, or `{from: "page/frame/state", part: "<selector>"}` to take a part of another drawing), `remove: true`, `to` (new text), `add`/`drop` (classes),
`attribute` with `value`. `parts` is a list of such `{from, part}` or markup, put in one outer `<div class="…">` given by `box`. A selector that finds none or several: refused, with up to 5 selectors that would do.
Answer: "Saved. 3 changes to work-board/bar, state Usual." with the difference lines of this change only, and warnings of the check for this drawing.

**`design_page`** (writes; Lead and Designer): `page`, and any of `title`, `group`, `row: {title, frames}`, `caption: {frame, text}`, `rename_state`, `remove: "page" | "page/frame" | "page/frame/state"`, `becomes: {frame, screen}`, `entry: {frame, name, kind}`. Without `page` and with `title`: a new page.

**`design_comment`**, **`design_offer`**: as now; letters A to D; `state` beside `frame`.

**`design_compare`** (Tester, Designer, Lead): `page`, `picture?`, `checked?`, `differences?`. The host first compares frame with frame (below) and answers what it found; what the Tester names is added. With neither a capture nor `differences` it is refused: "Run the capture, or say what differs."

The Lead's step to a task: `board_lead` with `designMakeTask {page, size, again}`. `designChoose` and `designMix` stay there. No tool of its own, so no agent carries its schema for nothing.

Schemas of the six together stay under 1,100 tokens (a test counts 4,400 characters).

### What the Builder gets

`design_read {brief: true}`, at most 12,000 characters, then where to read on:

```
Design of Add a Task from a Ticket. B is chosen: "Beside New Task".
Note of the choice: keep the first button as it is.

Frame bar, 980×40, state Usual. It is work-board/bar, built from src/features/factory/board/board.module.css, src/ui/Button.module.css
  + after .Button__primary    <button class="Button__button new__fromTicket">From Ticket…</button>
Frame bar, state Narrow (560×40): the same, and
  ~ .new__fromTicket          text "From Ticket…" → "Ticket…"

Styles to write (page.css)
  .new__fromTicket { margin-left: var(--space-4); }
Tokens: --space-4. Parts: Button. Icons: add.
The product changed since this was drawn: no.
Comments: Asked: "What when the ticket is taken?" Answered: "The list shows who has it."
```

Per frame: size, states, what it becomes, the built frame it came from, the difference, source files (`Sheets::source`). A new screen has its outline in place of a difference, and for each part taken from a built frame the same source line.

**Form of a difference.** `differ::compare` pairs elements of the two trees by longest common run on (tag, `id`, `data-icon`, classes, own text), then by tag and position, and reports added, removed, moved, text, class, inline style, attribute and icon. A run that is removed and added again with over half alike is one change.
It is computed in Rust from the two files when asked, never stored. The page and the agents get the same list; agents as text (`+ - ~ >`).

Builder's instructions (`prompts.rs`, after the lines about commits, only when the task has a design; `task()` adds the line "It has a design: design_read with brief."):

> This task has a design. Read it first: design_read with brief. Build that: the difference to the built screen names what changes, the class names say which file it is in. Use the tokens and parts it names; write no new ones for what they cover.
> When you must depart from it, say each place and why in your hand-over, under "Not as designed".
> When the book has a capture command, run it for the screens of the design before you hand over, and commit what it wrote under `.openidea/design/`. Never write there by hand. A new screen goes into the capture's list first, under the name the design gives it.

### The proof

1. The Builder's branch has the new built frames, made by the capture in the task's worktree.
2. The Tester works on an exact copy of the candidate and runs the same command there with `--check`, so a frame that was not made from this code is found.
3. `design_compare` reads `built/<becomes>.<state>.html` from the Tester's copy for every frame and state of the chosen design, with that copy's own sheets, and runs `differ::compare(proposal, built)`. Same state id, same width: both are in the files, so the comparison needs no browser.
4. It keeps the composed built documents in `drawings/` and records them in `DesignBuilt.frames`. The Work tab shows them.
5. Without a capture command, or where a frame was not captured, the screenshot stays the proof, as today.

A difference in text that is sample data is a difference; the Tester says in `checked` which ones do not matter. Class names: `new__x` in the proposal and the real class in the product are taken as the same when the rules' declarations are the same; else a `Class` difference is shown as its declarations.

Tester's lines in `prompts.rs`: "When the task has a design: run the capture command with --check for its screens, then design_compare, before you report. Name what somebody would notice. Without a capture take a screenshot of the same screen at the same width as before."

### Designer's instructions

> You are a Designer. The design book is the project's one source for how things look. Built is what the product is; only the capture writes it. You draw on Coming Next.
> - Start from what is built: design_draw with copy. Then change the pieces that change. Never write a screen again that you can copy.
> - Read in parts: design_read gives the outline, then the part you name. Ask for the whole file only when nothing else helps.
> - Use the classes, tokens and icons that are there. New styles go in css, named new__something, with the book's tokens.
> - Show the states that matter: empty, long, error, narrow. A state is another state plus a few changes.
> - Say in `becomes` which screen a new frame will be.
> - One hand per frame. Real alternatives: draw them as options and offer them with design_offer: what each costs, and your pick.
> - Look at your difference before you say you are done. Answer comments on the frame they are about.

The Lead's text gets one line: "A design that is ready becomes a task with designMakeTask; choose first when it has options."
`steps/words.rs` words the new tools: "Read the design", "Drew {title}", "Changed {title}", "Arranged the design", "Compared with the design".

### Outside the factory: `pnpm design`

In every other project the same commands are `openidea design …`; both call `ide_design::cli::run` (section 14).

`"design": "cargo run -q -p ide-design --bin openidea-design --"`. The crate builds alone in about a minute the first time, without the app.

| Command | Does |
| --- | --- |
| `list [words]`, `read <spot> [--part S \| --text T \| --find T \| --diff \| --whole]`, `styles <class>` | as `design_read`, same words |
| `copy <spot> --page <id or title> [--all-states] [--title T]` | |
| `change <spot> --edits <file or -> [--css <file>] [--as <title>]` | edits as JSON in the form above |
| `new --page P --title T --size 980x40 --parts <file or ->` | |
| `page <id> …` | as `design_page`, with flags of the same names |
| `show <spot> [--out file]` | writes one whole document to look at, or take a picture of; answers its path |
| `canvas <page> --out <folder>` | writes `.dc.html` boards and `canvas.json` for a Claude Design canvas: one board per state, rows as titles |
| `check`, `fix` | section 9 |
| `take <folder> --shelf built\|next` | what the capture and the converter call |

Editing the small files directly is as good; then `check`.

## 7. The capture

`capture/`, TypeScript run by Node like `perf/`. `pnpm design:capture` = `node capture/run.ts`. Needs the browser of the e2e tests and Rust.

```
pnpm design:capture                         every screen
pnpm design:capture --only work-board/bar,settings/editor
pnpm design:capture --check [--only …]      writes nothing in the book; says what differs; exit 1 then
pnpm design:capture --list                  screens, and what is not covered
```

### Steps

1. Starts its own Vite (`capture/vite.config.ts`, the project's config in development mode, own port) with `css.modules.generateScopedName` giving `<sheet>__<local>` by section 1. So class names are right in the page already and do not change with a file's content or line numbers.
2. Four Chromium pages, dark, 1400×900, `deviceScaleFactor: 1`, `reducedMotion: reduce`, locale `en-US`, time zone UTC.
3. Per screen: open, reach the state, settle, cut out, write raw into `target/design-capture/`.
4. `openidea-design take target/design-capture --shelf built [--only …]`.
5. Says: screens, states, new, changed, gone, the ten largest, time.

### The list

`capture/screens/*.ts`, one file per group, each exporting `Screen[]`:

```ts
interface Screen {
  id: string;                       // "work-board/bar": page and frame. The name proposals use in `becomes`
  group: string; page: string; row?: string; title: string; caption?: string;
  size: { width: number; height: number };
  part?: string;                    // what is cut out; without it the whole window
  covers?: string[];                // "toolWindow:git", "editorKind:diff", "file:src/features/git/PushDialog.tsx"
  open(page: Page): Promise<void>;
  states: { id: string; title: string; size?: …; do?(page: Page): Promise<void> }[];  // each from a fresh page
}
```

| Kind | How it is reached |
| --- | --- |
| Tool windows | its action or `useContributions` through `import("/src/…")`, on the sample project; cut to the island |
| Editor kinds | `editorService().openInput`; cut to the editor area |
| Dialogs, popups, menus | the action or button that opens them; **cut to the popup itself**, not the window behind it |
| Settings | Settings opened once, one frame per entry of `useSettingsPages`; cut to the page of the dialog |
| Factory tabs | `/?factory=<Scene>`: made from `sceneGroups` by itself. A page per group, a frame per scene; scenes that end in `Light` are left out. A new scene is there without a line of code |
| Welcome, New Project | started without a project, as `e2e/` does |
| Whole windows | eight: the usual one, each factory tab, Welcome, a narrow one |
| Parts | `capture/parts/index.html` draws every component exported by `src/ui/index.ts` in its variants. Page "Parts"; each frame becomes a component entry |

States: usual, empty, long, error, loading, narrow where the product has them. A state not given is not claimed.

**Complete.** `capture/complete.ts` asks the running app for all tool windows, editor kinds, overlays, settings pages, scenes, and reads `src/**/*.tsx` for files that use `<Dialog`, `<Popup`, `<PickerPopup`, `showContextMenu(`. Each must be in some `covers`, be made by itself, or be in `capture/left-out.json` with a reason. `--list` prints what is not; a run ends with
an error when something is new and in neither. The reason "later" is allowed and counted in the report, so the shelf never claims more than it has. Known today: about 380 scene names of which some 300 are dark, 194 files with dialogs, 103 with popups. First run: all scenes, tool windows, editor kinds and settings; of dialogs and popups at least 60.

### One screen to one still drawing

In the page (`capture/inpage.ts`):

1. Settle: fonts loaded, no spinner that would leave, two frames without a change to the DOM, at most 5 s, else the screen fails by name.
2. Take the part's DOM. Leave out what is not shown (`display: none`, `visibility: hidden`, size 0), what is more than 200 px outside its scrolled box or the frame, scripts, `aria-live` regions, drag handles without size.
3. Scrolled boxes: the content is moved up by a negative margin on the first child left, and the box gets `overflow: hidden`.
4. Form values become attributes; a chosen option, a checked box, a text area's text too. `contenteditable` and handlers go. `data-*` goes except `data-icon`, `data-keep` and those a selector in a sheet names. `aria-*` and `role` stay: they say what a thing is. Generated ids go, with what points to them.
5. Focus, hover, pressed: a state that needs one names it, and the element gets `data-shown="focus-visible"`. `take` writes for such rules a second selector: `.Button__button[data-shown~="focus-visible"]`.
6. `<canvas>` (terminal, charts, image diff): `toDataURL`, a picture of the book. `<img>` and `url()` of the app: the same. An `<svg>` with `data-icon` becomes a name; other `<svg>` stay as markup. For that `SvgIcon` in `src/ui/icons.tsx` writes `data-icon={name}` in development mode only.
7. Sheets: from `document.styleSheets` and `adoptedStyleSheets`, whole, by the file Vite names on them. The editor's own classes (`ͼ1`) become `cm__<6 hex of their rules>`; its own three, which grow as parts of the app load, `cm__base`, `cm__light` and `cm__dark`. Names of `@keyframes` get the sheet's prefix. Tokens: `:root` with the dark values, only properties some sheet or drawing uses.
8. Animations and transitions stay in the sheets; `compose` adds `*{animation:none!important;transition:none!important}`.
9. Fonts: the Latin files of Inter and JetBrains Mono in `fonts/`, copied from the packages the app uses. Chinese text falls back to the system's.

`take` (Rust) then tidies, names icons and pictures by digest, writes sheets whole, sets places, and writes only files that differ.

**Cut to used happens when a frame is shown**, not in the files: `Sheets::cut` keeps a rule when each class in one of its selectors is in the drawing, and rules without a class in `tokens` and `base`. So one frame's document holds its markup, some 20 to 60 KB of rules, and up to 150 KB of fonts; the book holds the 2.3 MB of styles once.
The file limit is 512 KB of markup. A cut-out part is usually 5 to 40 KB, a whole window 60 to 150 KB (estimates; the first run says).

**Proof that a cut is right**: a run takes a picture of the part before cutting, shows the composed document in another page, and compares. Over 0.5% of pixels different: the screen is listed as "not alike", with both pictures in `target/design-capture/unlike/`. It is written anyway and the run ends with 1.

### The same twice

Clock: `page.clock.install` at 2026-01-15 10:00 UTC, paused after settling. `Math.random`, `crypto.randomUUID` and `crypto.getRandomValues` start from a number made of the screen's id. Storage empty for each state. No network but Vite. Numbers in inline styles are rounded to whole pixels. A caret is drawn, not blinking.
A run right after another changes no file.

### Pages, order, what is gone

- Page by `page`, row by `row`, in list order. Frames 80 px apart, rows 160 px. Only the capture's own `page.json` changes.
- A screen that is no longer in the list leaves with a full run, not with `--only`. A page without frames goes. Comments there stay in the file until the page goes, then they go with it. A proposal that came from it keeps its `from/` file and is marked "The built screen is gone."
- A screen that failed keeps its old drawing and the run ends with 1.
- `--only` writes the sheets it saw, and leaves rules it did not see alone, so it never strips others.

### In CI

`--check` captures and compares with the files; numbers in inline styles may differ by 2 px, pictures of `<canvas>` are not compared. It is the job "Design capture", on changes to `src/`, and in this round it **reports and does not block**.

## 8. The converter

`pnpm design:convert <folder> [--topic <name>] [--boards A,B] [--group "Title"]` = `node capture/convert/run.ts`. The folder has `*.dc.html` and perhaps `canvas.json`. It costs no tokens and may run again: pages it made before are replaced only while nobody changed them (their digests are in `target/design-convert/`), else it stops for that page and says so.

`capture/convert/sorted.json` lists what goes in: `[{topic, folder, group, boards | pages, wanted: "next" | "built" | "dropped", why}]`. The director fills it from the inventory; only `next` is converted. `pnpm design:convert --sorted` runs all.

1. **Run the board.** `support.js` is not in the repository, so `capture/convert/runtime.ts` is a small one of our own: the template inside `<x-dc>`, holes `{{a.b}}` with a `$index`, `sc-if`, `sc-for`, `dc-import` with its values (drawn in place, five deep), `DCLogic` with `state`, `setState`, `forceUpdate`, `props`, `componentDidMount`, `componentDidUpdate`, `componentWillUnmount`, `renderVals`. Handlers are kept off. `<helmet>` styles are taken in.
2. **States.** Theme is set to dark. The first state is every switch at its default. Then **one switch changed at a time**, titled by its option. Drawings that are the same are kept once. **At most 24 per frame**, as many as the book takes; a board with more gets a second frame where its list goes on to another thing (`parts` in `sorted.json`), and the run names what it still left out. From the files today: 186 Azure boards give at most 634 states, 375 older ones 394, the 50 only on canvases 50, so about 1,100 when all of them were wanted, instead of 2,200. A board that plays by itself also gets "At the end": the clock 30 s on, when that looks different.
   Clicks are not followed. A wanted moment that needs one can be named in `sorted.json`: `clicks: [{board, title, click: ["text"]}]`.
3. **Cut** as in section 7, steps 1 to 4 and 6. Only what is on screen stays, so a Work board prototype of over 1 MB becomes one screen.
4. **Styles.** The page gets `ownStyles: true`: a board brings its own look and the product's sheets would change it. Rules that all boards of a page share at their start go to `page.css` once. The rest, cut to used, goes in the drawing's `<style>`. The IDE's own token names in a board stay as names, with the board's values.
5. **Fonts.** Google links go. Inter and JetBrains Mono are the book's own; Source Serif becomes `Georgia, serif`.
6. **Pictures.** `data:` and files beside the board (`canvas-source/pics` for Game studio, by the map in `canvas-source`) go to `pictures/`. Addresses of canvases can't be read by a script: `--pictures <folder>` takes a folder of files named by the address's last part. A missing one is drawn as a grey box with its words, and reported.
7. **Work board.** First `node design/work-board/canvas-source/build.mjs`, into a folder outside the repository if the script takes one, else `project/` is cleaned afterwards. Then as any folder.
8. **Layout.** A canvas page becomes a page, its `title1` notes and named sections become rows, order by place, caption from the board's title there. Pages with over 60 boards are split at rows. Places are laid out anew. Other notes become captions of the nearest frame when under 200 characters, else are dropped and listed.
9. **Links between boards** lose their address and keep their look.
10. **Privacy.** The scan of section 9 runs on the raw pages before `take`. A page with a finding is not written, and the finding names board, place and kind, never the value.
11. `take --shelf next` writes. A converted frame has no `from`. `becomes` can be set in `sorted.json`.

## 9. The check

`pnpm design:check` = `pnpm design check`. Exit 1 with a bad finding. One line each: `next/add-from-ticket/bar.usual.html:7  the sheet "bord" is not in the book. Did you mean "board"?`

| Bad | Warning |
| --- | --- |
| JSON that cannot be read, a wrong type, git's conflict markers | an unknown field |
| ids: form, twice, differing only by case; a file nobody names (`README.md`, `.gitattributes` and `screens/**` are known); a named file that is missing | a page with over 60 frames |
| a group, row, entry, `from`, option or picture that is not there | `from` or `becomes` names a Built frame that is gone |
| script, handler, link, form action, address outside the book, more than one outer element | an inline colour that is no token, on a page that uses the product's styles |
| **a class with a sheet the book lacks** (`bord__bar`), unless a Built drawing has that very class (other products write `card__title` too), an icon the book lacks | **a class its sheet has no rule for** (`board__baz`) on Coming Next; on Built it is normal and not said |
| over a limit | over 96 KB |
| not in the written form (`design fix` puts it right) | rules in `page.css` that nothing uses |
| a private word: a mail address not at `example.com`, a GUID not beginning `a0000000-`, a home folder, an address of a private network, an organisation in a DevOps, GitHub or Jira address and a ticket prefix not in `samples`, and each word in the private list | |
| more than one page or frame with the same `becomes` in the same option | |

The app shows a drawing with a missing sheet or icon without it, and says on the frame what is missing.

The private list is a file outside the repository, named by `OPENIDEA_PRIVATE_WORDS`; without it only the patterns are used, and the check says so. A finding never prints the word.

`design fix` writes every drawing and JSON file in the one form; it changes nothing else.

**One test for the repository's own book**: `crates/ide-design/tests/own_book.rs` reads `.openidea/design` with `ide_design::read`, wants no trouble, runs `check` and composes every state. It passes when there is no book yet.
CI: a job "Design book" runs `pnpm design:check` when `.openidea/design/` or `crates/ide-design/` changed. `.openidea/design/` joins the paths that start no other job.

## 10. The skill and the guide

`.agents/skills/design/SKILL.md`, linked from `.claude/skills/design`, at most 3,000 characters:

```
---
name: design
description: Propose or change how a screen of this project looks, in its design book. Use for any mockup, design, option or UI idea, before drawing anything else.
---
1. What it is: Built (never touch), Coming Next (yours). A design is a changed copy of a built screen.
2. A change to a screen: list, copy, read (outline, then part), change, read --diff, check. One example with real commands.
3. A new screen: new with parts taken from built frames; `becomes` names it.
4. A state is a state plus changes. Options: A and B on one page, with what each costs.
5. A good proposal: starts from built; only what changes differs; tokens and parts that exist; empty, long, error, narrow; a caption that says why; few words.
6. A canvas is a view: `pnpm design canvas <page>`, publish the folder, bring decisions back into the book. Never draw there first.
7. Commit `next/` only. Built comes from `pnpm design:capture`.
8. In a factory use design_read and design_draw; same words.
Do not read whole drawings. Do not write `built/`, `styles/`, `icons.html`.
```

Docs, each in `en` and `zh`: `guide/software-factory/design.mdx` rewritten (shelves, states, files and git, conflicts, make it a task, capture); `known-limits.mdx` (what is left out here), `board.mdx` (a task from a design), `command-line.mdx` (link to `pnpm design`), `contribute/guidelines/ui.mdx` (a UI change runs the capture and commits it).
`CLAUDE.md`: three commands under Commands, one line under UX changes, `capture/` and `ide-design` in Layout. `design/README.md`: the folder is the record of past rounds, the book is the source. `.agents/skills/pr/SKILL.md`: a visible UI change carries its capture.

## 11. Packages

Everyone: write all code and tests of your package and **run nothing**. Change no file you do not own; when you need one, say so in your report. `src/bindings.ts` and `src-tauri/tests/commands.snap` are generated and nobody edits them. Section 3's signatures are fixed; private helpers are yours. Report: files, what departs from this plan, what you could not know.

| Wave | Packages |
| --- | --- |
| 1, at the same time | `format`, `pieces`, `engine`, `capture`, `convert`, `shelves`, `work` |
| 2, at the same time, on the merged wave 1 | `host`, `tools`, `words` |
| 3, at the same time, on the merged wave 2 | `pagecode`, `book`, `filling`, `agents`, `everywhere` (section 14) |

### `format` (wave 1)

- Reads: 0, 1, 2 (reading, writing), 3 (types, functions of `names`, `files`), 9.
- New: `crates/ide-design/Cargo.toml`, `crates/ide-design/src/lib.rs`, `model.rs`, `names.rs`, `files.rs`, `check.rs`, `private.rs`, `old.rs`, `crates/ide-design/tests/own_book.rs`, `tests/files.rs`, `tests/check.rs`. Changes: root `Cargo.toml` (member, `ide-design`, `dom_query` at the version `Cargo.lock` has).
- `lib.rs` declares all modules, those of `pieces` too: `canvas, compose, css, differ, draw, edit, markup, take`; and re-exports what section 3 names.
- Tests: write and read gives the same; the example of section 1; every row of the check's table; unknown fields stay; a broken page leaves the others; links refused; ids; format 1.
- Not: the parser's work, the factory.

### `pieces` (wave 1)

- Reads: 0, 1, 3 (functions), 6 (sizes, tools' words, `pnpm design`), 7 (what `take` does), 8 (4, 8, 11).
- New: `crates/ide-design/src/markup.rs`, `edit.rs`, `css.rs`, `compose.rs`, `differ.rs`, `draw.rs`, `take.rs`, `canvas.rs`, `src/bin/openidea-design.rs`, `tests/pieces.rs`, `tests/take.rs`, `tests/cli.rs`, `tests/data/**`.
- The text answers of `design_read`, `design_draw` and `brief` are functions here (`draw::list_text`, `page_text`, `brief_text`), so CLI and tools say the same.
- The folder `take` reads: `drop.json` `{pages: [Page without places], frames: [{id, states: [{id, title, file, width?, height?}], …}], sheets: [{name, source, file}] in order, icons: [{name, file}], pictures: [{name, file}], fonts, entries, full: bool}` and the files it names. `capture` and `convert` write it.
- Tests: `tidy` twice; outline sizes; each edit, all or none, the errors; cut keeps `:hover`, `@media`, lists of selectors; differences on ten small pairs; a changed token changes one file; `earlier.css`; a second `take` writes nothing; `--only`; the two budgets of section 6 with a 60 KB frame.

### `engine` (wave 1)

- Reads: 1 (words), 2, 3 (state, actions), 4, 6 (brief).
- Owns in `crates/ide-factory/`: `Cargo.toml`, `src/lib.rs`, `src/model.rs`, `src/design.rs`, `src/design/tests.rs`, `src/design/task.rs` (new), `src/design/standing.rs` (new), `src/drawings.rs` (new: the store of earlier drawings), `src/policy.rs`, `src/engine.rs`, `src/engine/work.rs`, `src/engine/view.rs`, `src/engine/team.rs`, `src/engine/scenarios.rs`, `src/memory.rs`, `src/state.rs`, `src/factory.rs`, `src/store.rs`, `src/store/upgrade_tests.rs`.
- For `host`: `design::shown(&State) -> DesignBook`, `design::take_files(c, Read)`, `design::arrived(c) -> Vec<String>`, `design::drew(c, spot, before: Option<digest>)`, `design::note`, `Factory::drawings() -> &Drawings { put(&str) -> digest, get(&digest) -> Option<String> }`.
- Tests: each rule of section 4 with its sentence; the card's words; standing, each row; leaving, also without a difference and with a missing state; format 3 to 4 with drawings; a state clone has no HTML; `DesignDraw` from a client refused.
- `src/bindings.ts` changes because of this package's and `format`'s types, and `host`'s commands.

### `capture` (wave 1)

- Reads: 1, 7, and `drop.json` under `pieces`.
- New: `capture/run.ts`, `vite.config.ts`, `tsconfig.json`, `inpage.ts`, `browser.ts`, `drop.ts`, `complete.ts`, `compare.ts`, `left-out.json`, `screens/*.ts`, `parts/index.html`, `parts/parts.tsx`, `*.test.ts` beside them. Changes: `package.json` (`design`, `design:capture`, `design:convert`, `design:check`, and `tsrs -p capture --noEmit` in `typecheck`), `knip.ts`, `vite.config.ts` (test `include`: `capture/**/*.test.ts`), `.oxfmtrc.json` (ignore `.openidea/design`), `src/ui/icons.tsx` and its test (`data-icon`).
- `inpage.ts` exports `settle`, `cutOut`, `sheetsOf` for `convert`: `cutOut(root: Element, options: { size, keepIds: boolean }): RawDrawing`, `RawDrawing { html, pictures: { name, base64 }[] }`.
- Tests (jsdom): cutting on small pages, sheet names with the 22 double stems, the seed, completeness on a made-up registry.
- Not: `capture/convert/`, any product screen.

### `convert` (wave 1)

- Reads: 1, 8, 7 (one screen to one drawing).
- New: `capture/convert/run.ts`, `runtime.ts`, `states.ts`, `layout.ts`, `styles.ts`, `pictures.ts`, `sorted.json` (every topic of the inventory, `wanted` as the inventory's families suggest: replaced by a later round is `dropped`, unsure is `built` with "ask"), `*.test.ts`.
- Tests: each construct of the runtime on a tiny board; states and the 12; `canvas.json` with rows and sections; a planted made-up mail address stops the page.

### `shelves` (wave 1)

- Reads: 3 (types, client), 4 (standing), 5.
- Owns in `src/features/factory/design/`: `BookView.tsx`, `Book.module.css`, `Canvas.tsx`, `Canvas.module.css`, `CanvasView.tsx`, `DesignEditor.tsx`, `Design.module.css`, `HistoryView.tsx`, `SideList.tsx`, `Versions.tsx`, `Versions.module.css`, `CommentsPanel.tsx`, `Comments.module.css`, `Composer.tsx`, `Thread.tsx`, `Picture.tsx`, `Picture.module.css`, `activate.ts`, `addFiles.ts`, `anchor.ts`, `frameDocument.ts`, `kind.ts`, `model.ts`, `snap.ts`, `state.ts`, `viewport.ts`, `canvas.test.ts`, `design.test.tsx`; new `drawings.ts`, `StateSwitch.tsx`, `Differences.tsx`, `Differences.module.css`, `MakeTask.tsx`, `PageTree.tsx`, `standing.ts`, `shelves.test.tsx`. Also `src/features/factory/client.ts`, the sample: `sample/client.ts`, `client.test.ts`, `current.ts`, `design.ts`, `designPages.ts`, `designShop.ts`, `scenes/design.ts`; the four keymap files, `shortcuts.test.ts`, `src/platform/keymaps/eclipse.test.ts`; `e2e/factory-design.spec.ts` and the design names in `e2e/factory.spec.ts`.
- For `work`: `StateSwitch({ frame, value, onChange })`, `Differences({ spot })`, `FramePicture({ frame, state, live })`, `DocumentPicture({ digest, size, title })`, `standingOf(page): { text, icon, tone }`, `MakeTask({ page, anchor, onClose })`.
- New scenes: `DesignBuiltShelf`, `DesignNext`, `DesignStates`, `DesignChanges`, `DesignConflict`, `DesignUnreadable`, `DesignMakeTask`.
- Tests: filter by shelf; moves are one action; switch; at most 24 live; a missing drawing; reorder; nothing editable on Built; each standing's button.

### `work` (wave 1)

- Reads: 3, 4, 5 (Work tab), 6 (the proof).
- Owns: `src/features/factory/design/WorkDesign.tsx`, `WorkDesign.module.css`, `WorkStage.tsx`, `work.ts`, `work.test.tsx`, `src/features/factory/board/workViews.ts`, `board/WorkBar.test.tsx`, the lines about the design in `e2e/factory-board.spec.ts`.
- Uses what `shelves` gives by the names above. Tests: built frame beside the proposal, differences, screenshot when there is no capture, states kept between steps.

### `host` (wave 2)

- Reads: 1, 2, 3, 6 (the proof).
- Owns in `crates/ide-host/`: `Cargo.toml` (`ide-design`), `src/factory/design.rs`, `design/gather.rs`, `design/tests.rs`, new `design/sync.rs`, `design/drawings.rs`, `design/proof.rs`; `src/factory/mod.rs`, `runner.rs`, `landing.rs`, `versions.rs`, `worked.rs`, `looks.rs`, `undo_start.rs`, `undo_start/tests.rs`, `discovery/tests.rs`, `src/project.rs` (the one call), `src/ops/factory.rs`, `tests/integration/factory.rs`.
- For `tools`, all in `design.rs`: `pub async fn copy|change|new_frame(running: &Arc<Running>, actor: Actor, …) -> IdeResult<String>` taking `ide_design::draw` types, `page(running, actor, PageAsk)`, `text(running, seat, ReadAsk) -> IdeResult<String>`, `compare(running, actor, seat, CompareAsk) -> IdeResult<String>`. Each stores drawings, asks the engine with `DesignDraw`, writes, and answers the text.
- Tests: every row of both tables of section 2; a pull seen; nothing read in the middle of a merge; writing never over an unreadable file; landing with built side from the branch and next side from the main checkout, under both settings; a conflict only in the built side; `*.dc.html` not taken; a stamp that is still right sends no book.

### `tools` (wave 2)

- Reads: 4, 6.
- Owns: `crates/ide-host/src/factory/tools.rs`, `prompts.rs`, `steps/words.rs`, `steps/tests.rs`.
- Tests: schema size; each input form; a Designer refused on Built; `designMakeTask` through `board_lead`; the Builder's text only with a design.

### `words` (wave 2)

- Reads: 5 (texts), 9 (CI), 10; and the code of wave 1 for its texts.
- Owns: `src/platform/locales/text/en.json`, `zh.json`, `src/platform/locales/en.json`, `zh.json`; `src/features/factory/shared/hostWords.ts`, `hostSentences.ts` and their tests, `shared/hostErrors.test.ts`; `src/features/factory/manage/CommitRules.tsx` (its words for the own files); `.agents/skills/design/SKILL.md`, the link `.claude/skills/design`, `.gitignore`, `.gitattributes`, `.agents/skills/pr/SKILL.md`, `CLAUDE.md`, `design/README.md`, the docs of section 10, `.github/workflows/ci.yml`.

## 12. For the one who builds and tests

One heavy job at a time. Merge wave 1, only make it compile, then give wave 2 the result. After wave 2:

1. `cargo check -p ide-design` (writes `Cargo.lock`), `cargo nextest run -p ide-design`
2. `cargo nextest run -p ide-factory`
3. `pnpm gen:bindings`
4. `cargo nextest run -p ide-host factory`, then all of `ide-host`
5. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm knip`
6. `pnpm vitest run src/features/factory capture src/platform/locales src/platform/i18n.test.ts src/platform/webkitCompatibility.test.ts src/ui`, then `pnpm test`
7. `pnpm exec playwright test e2e/factory-design.spec.ts e2e/factory-board.spec.ts e2e/factory.spec.ts`
8. `pnpm build`
9. `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo nextest run --workspace`

**First real run**

1. `pnpm design:capture --only` with five screens of five kinds: a scene, a tool window, a dialog, a settings page, a part. Look at them with `pnpm design show`. Mend before going on.
2. `pnpm design:capture`. Then again: no file may change. Note time, bytes, "not alike", the ten largest.
3. The director settles `sorted.json`. `pnpm design:convert --sorted`, topic by topic, smallest first, Azure from its branch's folder. Look at each page once.
4. `pnpm design:check`, `cargo test -p ide-design --test own_book`.
5. Time both cases of section 6 with a real agent and compare with the budget. Over 1.5 times: the outline is the first thing to shorten.

**In the running app** (Tauri MCP, as in `.agents/skills/verify`), on a **copy** of the repository, not on it:

- Design opens in under 1 s with the full book; memory of the window before and after going through ten pages.
- Both shelves; switch states with mouse and keys; at 1400, 900 and 600 px; dark, then light; Chinese.
- Copy a built frame, change it with a tool, see the difference; make it a task; let a Builder build it; compare; land; see it leave.
- With the app open: change a drawing in an editor; switch branch; pull; make both sides change the same drawing; put a conflict marker in a `page.json`. Nothing may be lost.
- A window on a linked worktree. Turn the factory off and on. Start Over.
- A factory whose record is from the version before.

Afterwards: remove build output and `target/design-*`, stop what was started.

## 13. Left for a second round, and for the owner

What concerns every other project is at the end of section 14.

**Second round**: light captures; following clicks in old boards; dialogs and popups marked "later"; a proposal brought up to date when the product moved on (now it is only said); the book of a linked worktree beside the main one; publishing a canvas and reading its comments back by script; seeing the book without a factory; motion.

**For the owner**, each planned with the answer given:

1. Drafts on Coming Next go into history with the next landing, without asking. Planned: yes, since the book leads.
2. "Design capture" in CI only reports. Planned: blocking after two weeks without a false alarm.
3. Comments on designs are committed and public. Planned: yes, with the privacy check on them.
4. Which old boards are still wanted (`capture/convert/sorted.json`). Planned: the latest round of each family that is not built.
5. Canvases that exist only online need their boards and 12 pictures saved by hand before converting. Planned: saved into `design/`, cleaned first.

## 14. Every factory

The owner: any project that is made a factory has this setup, and writes nothing for it itself.

### Earlier sections changed for this

| Section | Change | For |
| --- | --- | --- |
| 2, Git's view | **At a landing the built side is settled file by file**: the branch's where the branch changed it, else the main checkout's, committed or not. New groups of the branch's `book.json` are kept | `host`, now |
| 1, 3 | `screens/` is on the built side; `is_built_side` says so. `book.json` has `built`; `DesignBook` has `built_by`, `screens`, `opening`; `DifferenceKind` has `Picture` | written by `book` in wave 3 |
| 1, Git | `.gitattributes` and a `README.md` stand inside the book, not in the project's root | written by `book` in wave 3 |
| 4, the card | the check about the capture is there for `browser` and `command`, not only with a `capture` | written by `filling` in wave 3 |
| 6 | the commands are a library function, `ide_design::cli::run`; `pnpm design` is one way to it | written by `book` in wave 3 |
| 9 | the check knows the new files, and a `card__title` that a Built drawing has | written by `book` in wave 3 |

Nothing else of waves 1 and 2 has to be written differently. `host` is the only one to be told before it delivers.

### What every project has already, and where it does not hold

Holds as planned, with no word about this repository in it: format 2, reading and writing by the app, conflicts, both shelves, the canvas,
comments, choices, design to task, the tools, the entries and "Found in the project" from the project's own files, the check.

Does not hold:

1. **Built stays empty.** `capture/` starts this repository's Vite and reads its scenes and registries. No other project has that.
2. **Names of classes.** The capture relies on Vite writing `<sheet>__<local>`. Elsewhere classes are plain, or hashed by a tool.
3. **`pnpm design`** needs this checkout and Rust.
4. **Samples.** The scan would refuse a project's own ticket prefix on its own screens.
5. **The words** "run the capture command" are for a project that has one.
6. A `@media (min-width)` rule in a small part cut from a wide page would answer to the part's width.

### Three ways to fill Built

`book.json` → `built`. One of them for a whole project. All three end in `ide_design::take`, so the files are the same.

| `built` | For | Who draws | The Built shelf shows |
| --- | --- | --- | --- |
| `browser` | a product with web pages | the IDE's own browser, from `screens/` | **Capture** and **Find Screens** in the bar |
| `pictures` | command line, native app, game, or a place where the browser cannot run | the Tester's proof | the words "Pictures come from the Tester", no button |
| `command` | a project with a capture of its own: OpenIDEA | that command | **Copy the Capture Command**, as section 5 has it |

**How Built Is Filled…** (`factory.design.builtBy`) in the bar's menu changes it: a `Popup` with the three as a radio list and the command's field. Only the person can, because a command is run.

**The built-in browser exists on macOS only, and belongs to a window.** On Windows and Linux, and for a factory on a host while no window on a Mac is
connected, `browser` keeps its list and its drawings, and a capture answers: "The capture needs this project open in OpenIDEA on a Mac." The screenshot is then the proof, as in section 6, step 5. Nothing waits for a window that may never come.

### The list of screens

One file per screen, so two Builders do not meet: `.openidea/design/screens/<page>/<frame>.json`. Its path is its id, `page/frame`, the same id as on Built and in `becomes`.

```json
{
  "title": "Orders",
  "page": "Orders",
  "group": "Shop",
  "address": "/orders",
  "width": 1280,
  "states": [
    { "id": "usual", "title": "Usual" },
    { "id": "empty", "title": "Empty", "address": "/orders?status=cancelled" },
    {
      "id": "refund",
      "title": "Refund is open",
      "steps": [
        { "do": "click", "role": "button", "name": "Refund ORD-123" },
        { "do": "wait", "role": "dialog", "name": "Refund an order" }
      ]
    },
    { "id": "narrow", "title": "Narrow", "width": 390 }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `title`, `page`, `group` | titles. The page's title is that of its first file by place, then id. A group that `book.json` lacks is added |
| `row`, `caption`, `place` | optional. Order is by `place`, then id |
| `address` | path and query only, beginning with `/`. A host is refused, so a file is right for every port and copy |
| `width`, `height` | of the window. Without `height`: 800, and the whole page is drawn, up to 4,000 |
| `part` | optional `{role, name}`: only that element is drawn. For dialogs and parts |
| `states` | 1 to 24. Each may have its own `address`, `width`, `height` and `steps`; each starts from a freshly opened page |

A step is `click`, `fill` (with `text`), `press` (with `key`) or `wait`. `role` and `name` are those `browser_read` writes. A name that occurs twice needs `nth`, from 1. `fill` refuses password and code fields, as `browser_type` does. At most 12 steps.

`screens/open.json`, written at setup, holds what is the same for all:

| Field | Meaning | Usual |
| --- | --- | --- |
| `run` | name of the run configuration that serves the product | the only one with a web address, else the first |
| `scheme` | `light` or `dark` | left out until the first capture, which uses the IDE's theme and records it |
| `clock` | the moment the page believes it is, or `real` | `2026-01-15T10:00:00Z` |
| `fresh` | empty cookies and storage for each state | `false`: the project's own browser data, so a person who signed in once is signed in |

**Who writes it.** The Builder adds the screen it builds, with one call (below), on its branch. The Lead does so with a task. A person uses
**Find Screens** or edits the file. Removing the file takes the screen from Built with the next full capture.

**Find Screens** (`factory.design.findScreens`) costs no tokens: it opens the product at `/`, reads the links to the same address, follows them two deep,
takes addresses that differ only in a number or GUID as one, and writes at most 40 files titled by the link's text. It never follows a link whose name is Sign Out, Log Out, Delete or Remove, nor a form. It adds; it changes no file that is there.

### The capture that comes with the IDE

```
host: a job (which checkout, which screens)  →  window: starts the product, opens each state, cuts  →  host: drop folder, take, answer
```

1. **Job.** The host makes it: checkout `at` (the main one, or a task's worktree or the Tester's copy), screens, `check`. One at a time per project; others wait. It sends `IdeEvent::DesignCapture { job }` to the project's windows; the first that calls `factory_design_capture_claim` has it. Unclaimed after 3 s: the sentence above.
2. **Start.** In this order: the product already runs in `at` (`webAppAt`, below); else the run configuration of `open.json` is started there, with `run.startInBackground` in the main checkout and `run.runConfig { config, place }` in another. Those exist, and a worktree has its own port. What the job started it stops two minutes after the last job there; what ran before stays.
3. **Page.** One hidden view per state, never the person's tabs. Then address, steps, settle, cut.
4. **Cut** with `capture/inpage.ts`, the same code as in section 7.
5. **Take.** The window sends the files, the host writes them to `<data>/design-capture/<job>/` and calls `take(at, folder, Built, only)`. `full` only when all screens were asked for; those that failed go in `failed` and keep their old drawings. The folder is removed after.
   With `check` the host takes into a copy of the checkout's book in the same temporary folder, and answers what that changed there.

**How the in-page code is shared and shipped.** `capture/inpage.ts` stays the source. `pnpm gen:capture` writes `crates/ide-browser/src/js/capture.js` with `inpageScript()`; the file is committed and `ide-browser` takes it in with `include_str!`,
as it does `dom.js`. A test in `capture/` compares the two. So the app carries it, and the desktop command takes structured calls only, never a script from the window. It runs in the isolated world of `scripts.rs`, where a page's own policy does not stop it.
The half of `capture/sheets.ts` that touches no files (`together`, `withoutTokens`, `scopeKeyframes`, `askedTokens`, `tokensSheet`, `blocks`, `scopedName`) moves to `capture/rules.ts`, without imports from Node; `sheets.ts` re-exports it. The browser feature imports `capture/rules.ts`.

**The hidden view.** A page that is `hidden` draws no frames. So the view is not hidden: it lies *below* the IDE's own web view in the same window, with the wanted size, and cannot be seen or clicked. For a window that is minimised, `settle` lets a 50 ms timer stand in for a missing frame, as `dom.js` does.
Steps are made inside the page (pointer, mouse and click events on the element; the native value setter and `input`, `change` for `fill`), not with the mouse, so the person can go on working.

**Class names in other products.** `inpage.ts` gets `moduleNames()` beside `editorNames()`; both maps are applied to sheets and drawings alike.

| In the page | In the book |
| --- | --- |
| plain (`btn`, `card__title`, `md:flex`) | the same. The Builder finds it in the code |
| CSS modules (`_bar_1x2y3_5`, `board_bar__a1B2c`) | `<sheet>__bar` |
| made from the rule's content (`css-1x2y`, `sc-…`), and attributes that scope styles (`data-v-…`, `_ngcontent-…`, `b-…`) | the same: they stay while the rule stays |

A sheet's name: the stem of its file without `.module` and without a hash of 8 or more; from `data-vite-dev-id` or its address. A `<style>` without a source is `page`; a second one `page-2`. The names `tokens`, `fonts`, `editor`, `earlier` are taken as in section 1.
Its first line names the path from the checkout, or the address's path. `tokens.css` holds the custom properties of `:root` with their values in the captured scheme.

**Fonts**: `inpage.ts` gets `fontsOf()`: `woff2` of the same address that the page has loaded, at most 300 KB each and 2 MB together. Others fall back, and the report says so.
**What cannot be read** is said, not hidden: a sheet of another address ("the drawing lacks its styles"), a picture of another address (left out).
**Whole page**: without `part` the `<body>` is drawn, as a `<div>` with its classes and the background of the canvas written on it.
**A part**: its outer element has `data-window="1280"`. `Sheets::cut` then settles width conditions of `@media` for that window: true ones lose their `@media`, false ones go. `tidy` keeps the attribute.

**When it runs**

| When | What | Where |
| --- | --- | --- |
| **Capture** on the Built shelf, `factory.design.capture` | all screens | main checkout |
| **Capture This Screen** in a Built frame's menu, `factory.design.captureFrame` | one | main checkout |
| a Builder's or Tester's `design_capture` | those it names | its own copy |
| after a landing | only screens of a page that waits in `built`, and those of a conflict (section 2) | main checkout |
| once, the first time the product answers after the start of the factory | all that are listed | main checkout |

The runs without a press start only when the product **already runs**: nobody's program is started unasked. Else the page says "Built by #47. Waits for the capture" with **Capture** as its button.

**When it cannot start.** The job ends with the run's own reason and the last 10 lines of its output: to the agent as its answer, to the person as a line under the bar with **Open Run**. Old drawings stay. A screen fails by name when a step finds nothing ("No button “Refund ORD-123”. Closest: …"), when it answers 400 or more,
when it does not settle, or when it ends at another path: "Opened /login instead of /orders. Sign in once in the built-in browser." The others go on.

**Same input, same bytes.** Chance starts from the screen's id as in section 7. The clock begins at `clock` and runs on: one that stands still would keep many programs waiting. So a screen that shows seconds differs each time; the report names screens that changed twice in a row without a change of code between. Dates and numbers from the product's server are part of the input: `run` should name a configuration with fixed sample data. `real` is for products whose data is made relative to today.

### Private things on another project's screens

- `take` refuses the state, as for everyone: its old drawing stays, the others go in. The page says "2 screens were left out: they show what looks private" and lists place and kind, never the value.
- **Accept as Sample** on a line of that list puts the value's host, prefix or GUID in `samples`. The host knows it; it is shown to nobody. Only the person can. An agent reads: "orders/list, state usual: a mail address. Use sample data, or let the person accept it."
- **At setup** `samples` gets only words that are in the project's committed files already: the owner and name in the `repository` field of a manifest and in links of the `README`, and ticket prefixes that occur in at least three committed files. Never from the remote's address, branches, tickets, or a signed-in account: those may be private in a public project.
- Pictures cannot be read for words. What the Tester gives is looked at by a person before landing, as proof is today.

### Projects without web pages

The Tester gives a proof it has already recorded: `design_capture { screen: "inventory/bag", state: "usual", title: "Bag", picture: "<proof id>" }`.

- Host makes a drop of it. The page has `ownStyles: true`. A picture becomes `<div style="height: 720px; width: 1280px"><img alt="Bag" src="book:pictures/<digest>.png" style="height: 100%; width: 100%"></div>`, in the picture's own size, at most 1,600 wide by style.
- A **log** (command line tools) becomes `<pre>` with at most 200 lines, without colours. Its differences are then real ones, by text.
- It is a picture of a candidate, so it waits in `design_local.pictures` until **that** candidate has landed; then `take` puts it in the main checkout and it goes along with the next landing. Set aside: it is dropped.
- **Difference.** Same digest: none. Two pictures of one size: one `Picture` difference, "3.2% of the picture", from `image` in `ide-host`, a pixel counting when a channel is off by more than 8. Another size: "another size, 1280×720 → 1920×1080". A drawing against a picture is not compared: the page shows them side by side, and what differs is what the Tester names. `design_compare` then needs `differences`.
- A Designer copies the picture frame and puts elements over it, or draws anew with the page's own styles.

Without `built: "browser"` there is no `screens/`.

### A project with its own capture

As planned: `capture` with `{frames}`. At setup a `package.json` script named `design:capture` is taken as one (`<its package manager> design:capture --only {frames}`), and only then. Whoever writes one hands a folder to `openidea design take`.

### Setup

**Written at the start of the factory**, by `design::begin` in `ide-host`, together with what `gather.rs` finds; undone by Undo as the book is today:

| File | Content |
| --- | --- |
| `book.json` | `format`, `built`, `capture` for `command`, `samples` |
| `.gitattributes` | the three lines of section 1 |
| `README.md` | below |
| `screens/open.json`, `screens/home/home.json` | with `browser` only: `run`, and the screen at `/` titled "Home" |
| `entries/`, `next/found-in-the-project/` | as in section 2 |

`built` is `command` when there is one, else `browser` when the kind's `surface` is `browser`, else `pictures`. A service with web pages is changed by the person.

**Shown in setup**: a tenth fact, `design`, in the third group of `factList.ts`: "Design" — "In .openidea/design. Built is filled by the browser" (… "by the Tester's pictures", … "by `pnpm design:capture`"). It is a menu of the three ways, like `finish`. No question is asked. Later: **How Built Is Filled…**.

**First run.** What was found is on Coming Next at once. Built says "Nothing is captured yet" with **Find Screens**, and **Capture** when a run configuration has a web address; without one: "No run configuration serves a page" with **Edit Run Configurations**.

**A factory of the version before**, at its next start: the book becomes format 2 (section 1). Then `design::ensure`: a missing `README.md`, `.gitattributes` or `screens/open.json` is written; a `README.md` that is byte for byte an older one of ours is replaced; anything else is left. `built` is written when it is missing. A project that has a book and no factory is not touched.

**`README.md`** (a constant in `ide-design/src/readme.rs`; `{…}` by way):

```
# The design book

How this project looks, as small files. OpenIDEA's Software Factory shows it under Design. An editor and git do as well.

- `built/` is what the product looks like now. {Built} Never edit it, nor `styles/`, `icons.html`, `fonts/`, `pictures/`.
- `next/` is what is proposed. Draw here.
- `entries/` has colours, type, spacing and components.

A drawing is one state of one screen: `<page>/<frame>.<state>.html`. It holds markup only; its classes are rules in `styles/`.
A proposal is a changed copy of a built drawing, so its difference says what to build.

    openidea design list orders
    openidea design copy orders/list --page "Refund an order"
    openidea design read refund-an-order/list
    openidea design read refund-an-order/list --part ".toolbar"
    openidea design change refund-an-order/list --edits edits.json
    openidea design read refund-an-order/list --diff
    openidea design check

`openidea design --help` has the rest. The command is there in OpenIDEA's terminal; elsewhere use
"Install 'openidea' Command" in OpenIDEA once.

Read the outline and the part you need, not whole drawings. Use the classes and tokens that are there; new rules go
in the page's `page.css` as `.new__name`. Show the empty, long and error state where they matter. Use made-up names.
Run `check` before you commit.
```

`{Built}`: `browser`: "OpenIDEA's browser draws the screens listed in `screens/`; add yours there." · `pictures`: "It holds the Tester's pictures." · `command`: "`<command>` writes it."

### The commands in every project

- `ide_design::cli::run(args: Vec<String>, name: &str) -> i32` is the whole command line. `name` is what the help and errors call it: `openidea design`, or `pnpm design`.
- **The app is the command.** `openidea design …` is answered in `src-tauri/src/cli.rs` before anything of a window or socket. `openidea-server design …` does the same on a host. The small program of `ide-design` stays for this repository's `pnpm design`. No further download, nothing to bundle.
- `openidea design` used to open a folder called `design`; that is now `openidea ./design`, as with `diff`.
- **On the path**: at start the app writes `<data>/bin/openidea` (a script that starts this very app with `--cli`; `openidea.cmd` on Windows), the server one that starts `openidea-server`. `tools_bin_dirs` in `ide-tools` gets that folder, so the IDE's terminals and all agents it starts have the command without an install.
- **How an agent outside the factory finds it**: the `README.md` in the book; and an agent session of the IDE reads one more line in the instructions of its tools when the project has a book: "Designs of this project are in .openidea/design. Before you change or propose how something looks, read its README.md." No file of the project outside the book is changed.
- New: `openidea design screens` (lists them), `openidea design screens add <page/frame> --title T --page P --address /orders [--width W]`. A capture is not a command yet: the shelf's button and the agents' tool do it.

### Types and calls

```rust
// ide-design/src/model.rs
pub enum DesignBuiltBy { Browser, Pictures, Command }
pub struct DesignScreen { pub id: String, pub title: String, pub page: String, pub group: Option<String>, pub row: Option<String>,
    pub caption: Option<String>, pub place: Option<f64>, pub address: String, pub width: f64, pub height: Option<f64>,
    pub part: Option<DesignTarget>, pub states: Vec<DesignScreenState>, pub problem: Option<String> }
pub struct DesignScreenState { pub id: String, pub title: String, pub address: Option<String>, pub width: Option<f64>, pub height: Option<f64>, pub steps: Vec<DesignStep> }
pub struct DesignTarget { pub role: String, pub name: String, pub nth: Option<u32> }
#[serde(tag = "do")]
pub enum DesignStep { Click(DesignTarget), Fill { #[serde(flatten)] target: DesignTarget, text: String }, Press { key: String }, Wait(DesignTarget) }
pub struct DesignOpening { pub run: Option<String>, pub scheme: DesignScheme, pub clock: Option<String>, pub fresh: bool }   // clock None: the usual one
pub enum DesignScheme { Light, Dark }

// ide-design/src/screens.rs
pub fn read(root: &Path) -> (Vec<DesignScreen>, DesignOpening, Vec<DesignTrouble>);
pub fn put(root: &Path, screen: &DesignScreen) -> IdeResult<()>;            // checks all of the table above; its error names the field
pub fn begin(root: &Path, start: &Beginning) -> IdeResult<Vec<String>>;     // Beginning { built_by, capture, samples, run }; paths written
pub fn ensure(root: &Path) -> IdeResult<Vec<String>>;
// ide-design/src/private.rs
pub fn values(text: &str, samples: &[String], words: &[String]) -> Vec<(u32, Kind, String)>;   // the String never leaves the host

// ide-factory: actions, the person's only
DesignBuiltBySet { by: DesignBuiltBy, capture: Option<String> }
DesignSampleAdd  { spot: String, line: u32 }                                // the host looks the value up
SetupEdit::SetDesign { by: DesignBuiltBy, capture: Option<String> }         // Setup.design: SetupDesign { by, capture }
```

Commands in `ops/factory.rs`, all `trusted`, beside `window`:

| Command | Input | Output |
| --- | --- | --- |
| `factory_design_capture` | `wanted: { screens: Vec<String>, find: bool }`, empty: all | `u32`, the job |
| `factory_design_capture_claim` | `job` | `Option<DesignCaptureJob { job, at: String, main: bool, find: bool, opening, screens }>` |
| `factory_design_capture_put` | `job, files: Vec<DesignRawFile { name, text: Option<String>, base64: Option<String> }>` | – |
| `factory_design_capture_end` | `job, found: Vec<DesignScreen>, problem: Option<String>`; `drop.json` is one of the files | `DesignCaptured { new, changed, gone: Vec<String>, same: u32, failed: Vec<DesignFailed { screen, why }>, refused: Vec<DesignRefused { spot, line, kind }>, notes: Vec<String> }` |

A file's name is checked to stay in the job's folder; a job takes 256 MB at most and 10 minutes. `FactoryClient` gets `capture(wanted)`.

Desktop commands (`src-tauri/src/commands/browser.rs`): `browser_capture_open { width, height, scheme, fresh, seed, clock } -> u32`, `browser_capture_run { view, call } -> String` with
`call: { type: "step", step } | { type: "settle" } | { type: "cut", part, width, height } | { type: "sheets" } | { type: "fonts" } | { type: "links" }`. `browser_navigate` and `browser_close` serve it as they are.

In `src/workbench/contributions/`: `webAppAt(configId: string, place: string | null): string | null` (answered by the run feature from `liveAppOf`), and the store `useDesignCapture: { job: number | null; done: number; of: number; screen: string | null; last: DesignCaptured | null }`, written by the browser feature, read by the factory's page.

### Agents

One more tool, **`design_capture`**, for Builder, Tester and Lead, only in a project with `browser` or `pictures`; its schema has at most 1,000 characters.

| Input | Does |
| --- | --- |
| `screens: ["orders/list"]` | captures them in the caller's copy. The Lead: in the main checkout |
| `add: { screen, title, page, address, width?, part?, states? }` | Builder and Lead: writes the list's file, then captures it |
| `check: true` | writes nothing; says what differs from the files. The Tester always has this |
| `screen, state, title, picture` | Tester, with `pictures`: a proof as a frame |

The answer has only what changed, at most 1,200 characters: `orders/list: usual same, empty same, refund new. orders/detail: usual 3 changes (.toolbar, .total, +1).` Reading more is `design_read`'s work. With a design, two calls more (`add`, `design_compare`) cost about 500 tokens.
Before it starts the product in a worktree, the host asks `running.permit` with the run configuration's command line as a `Bash` call: what the member may not run, the capture does not run for it.

Instructions. The const `CAPTURE` and the Tester's lines in `prompts.rs` become a choice by `built_by`:

- **Designer.** No change. With `pictures` one line more: "Built holds pictures here. Copy one and put your elements over it, or draw anew with css of your own."
- **Builder**, `browser`: "Before you hand over, call design_capture with the screens of the design, and commit what it wrote under `.openidea/design/`. Never write there by hand. A new screen: give it with `add`, under the name the design gives it, with the states of the design. If it says there is no window, go on; the Tester takes a screenshot." `pictures`: nothing. `command`: the text of section 6.
- **Tester**, `browser`: "When the task has a design: design_read with brief, then design_capture with `check` for its screens, then design_compare, before you report. Name what somebody would notice. If there is no window, take a screenshot at the same width and give it as `picture`." `pictures`: "Take a screenshot of each screen of the design with board_check, give each to design_capture under the design's name, and tell design_compare what differs." `command`: the text of section 6.
- **Lead.** One line, `browser`: "A screen people use and Built lacks: add it with design_capture when it exists. Don't make a task for it."

### Packages of wave 3

Rules of section 11. The signatures above are fixed. "(w1 x)" names the package that wrote a file before.

**`pagecode`** — reads 7, 14 (list, capture, types).
- Owns: `capture/inpage.ts`, `inpage-script.ts`, `sheets.ts`, `seed.ts` and their tests (w1 `capture`); new `capture/rules.ts`, `capture/write-script.ts` (`pnpm gen:capture`); `package.json` (w1 `capture`; one script), `knip.ts` (w1 `capture`). `crates/ide-browser/src/scripts.rs`, new `src/js/capture.js` (generated by the builder: leave it out and say so), `src/capture.rs` (`CaptureCall`, the start script with seed and clock). `src-tauri/src/browser.rs`, `browser_macos.rs`, `commands/browser.rs`. `src/features/browser/native.ts`, `index.ts`, new `src/features/browser/capture/{job,drop,find}.ts`; `src/features/run/webApp.ts` and `index.ts` (`webAppAt`); `src/workbench/contributions/shellServices.ts`, `contributions.ts`, new `contributions/designCapture.ts`.
- Writes: `moduleNames`, `fontsOf`, `linksOf`, `unread`, `step`; the view below the window; claiming, starting, stopping, sending.
- Tests: class names of the table; hashes in file names; `clock` runs on; a body as `div`; step by role and name, twice the same name, a password field; links that differ by a number; a job with one failing screen; product already running, started, failing; the committed script equals its source.

**`book`** — reads 1, 3, 6 (`pnpm design`), 9, 14.
- Owns in `crates/ide-design/`: `src/lib.rs`, `model.rs`, `names.rs`, `files.rs`, `saved.rs`, `check.rs`, `private.rs`, `tests/files.rs`, `tests/check.rs` (w1 `format`); `src/css.rs`, `compose.rs`, `markup.rs`, `take.rs`, `differ.rs`, `src/bin/openidea-design.rs`, `tests/take.rs`, `tests/cli.rs`, `tests/pieces.rs` (w1 `pieces`); new `src/screens.rs`, `src/readme.rs`, `src/cli.rs`. Also `src-tauri/src/cli.rs`, `src-tauri/Cargo.toml`, `crates/ide-cli/src/args.rs` (help), `crates/ide-host/src/bin/server.rs`, `crates/ide-tools/src/lib.rs` (`tools_bin_dirs`, writing the script).
- Tests: the table of the list, field by field; an address with a host refused; `begin` then `check` without a finding; `ensure` leaves a changed README; `built` left out; `data-window` with three `@media`; `md:flex` and `card__title` through cut and check; the CLI under both names; `values` never in a `Finding`.

**`filling`** — reads 2, 3, 4, 14.
- Owns in `crates/ide-factory/src/`: `model.rs`, `design.rs`, `design/tests.rs`, `design/task.rs`, `design/standing.rs`, `policy.rs`, `state.rs` (w1 `engine`), `setup.rs`, `kinds.rs`. In `crates/ide-host/`: `src/factory/design.rs`, `design/gather.rs`, `design/sync.rs`, `design/proof.rs`, `design/tests.rs`, `src/factory/mod.rs`, `runner.rs`, `landing.rs`, `undo_start.rs`, `src/ops/factory.rs`, `tests/integration/factory.rs` (w2 `host`), `src/factory/discovery.rs`; new `src/factory/design/capture.rs` (jobs), `design/pictures.rs`. `crates/ide-core/src/event.rs` (`DesignCapture`).
- For `agents`: `design::capture(running, actor, seat, CaptureAsk) -> IdeResult<String>`, `CaptureAsk { screens, add: Option<DesignScreen>, check, picture: Option<PictureAsk> }`.
- Tests: a job claimed once, unclaimed, too long; a file name that leaves the folder; `check` writes nothing; a picture waits for its candidate and is dropped; pixels; samples only from committed files; begin and Undo; each `built_by` at setup; a factory of the version before; after a landing nothing is started; Accept as Sample shows no value.

**`agents`** — reads 6, 14 (agents, commands).
- Owns: `crates/ide-host/src/factory/tools.rs`, `prompts.rs`, `steps/words.rs`, `steps/tests.rs` (w2 `tools`); `crates/ide-mcp/src/protocol.rs` (the line for sessions, in `ProjectSession::initialize`, when the root has `.openidea/design/book.json`).
- Tests: who has the tool in which way; schema size, and the six others still under 4,400; each input; permit refused; the texts by way; the line only with a book.

**`everywhere`** — reads 5, 14 (three ways, setup, private).
- Owns: `src/features/factory/client.ts`, `design/{CanvasView,DesignEditor,HistoryView}.tsx`, `design/{activate,state,model,standing}.ts`, `design/shelves.test.tsx`, new `design/{BuiltBy,CaptureBar,LeftOut}.tsx`, the sample `sample/{client,design}.ts`, `sample/scenes/design.ts`, `e2e/factory-design.spec.ts` (w1 `shelves`); `design/WorkStage.tsx`, `work.ts` (w1 `work`; the `Picture` difference); `setup/page/factList.ts`, `Facts.tsx`, `setup/store.ts` and their tests; the four locale files, `shared/hostSentences.ts`, `hostWords.ts`, the docs of section 10 in both languages, `CLAUDE.md`, `.agents/skills/design/SKILL.md` (w2 `words`); new `fixtures/shop-web/`.
- New scenes: `DesignBuiltEmpty`, `DesignCapturing`, `DesignLeftOut`, `DesignPictures`. New texts: those of this section, in both languages.
- `fixtures/shop-web/`: `package.json` (`dev`: `node server.mjs`, no dependencies), `server.mjs` (port from `PORT` or 4173, prints its address), pages `/`, `/orders`, `/orders/123`, `/login`; one CSS file with tokens and two `@media`, one CSS-module-like name, one `<style>`; a dialog behind the button "Refund ORD-123"; fixed made-up data, and `/people` with a made-up mail address outside the sample domains, put together in code.
- Tests: the bar in each of the three ways and without a window; progress; the list of what was left out; the setup fact and its menu; keyboard and focus after Capture.

### The one who builds: more than section 12

1. Before any `cargo`: `pnpm gen:capture`. Then the steps of section 12, with `cargo nextest run -p ide-browser -p ide-tools -p ide-cli` and `pnpm vitest run src/features/browser src/features/run capture`.
2. This repository first: `pnpm design:capture --check` must find nothing new. The split of `sheets.ts` and the new functions of `inpage.ts` may change no byte.
3. **A copy** of `fixtures/shop-web/` as its own git repository. Start a factory: look at what was written, `git status`, the setup's line. **Find Screens**, **Capture**, twice: the second changes no file. Look at each frame beside the page.
4. A Builder builds a small design there: `add`, compare, land, see the page leave. Give time per state and tokens spent.
5. Break it: a wrong step; `/people` left out, then accepted; the product that does not start; the window minimised; the window closed; signed out.
6. `fixtures/tailwind-app` (Tailwind) and `fixtures/aspnet-app` (scoped styles) in copies: one screen each, by eye.
7. `fixtures/ts-app` as a library: a log as a frame. In a terminal of the IDE and in one outside: `openidea design list`. On a host: `openidea-server design list`.
8. A factory from the version before: README and `built` are there after its start, a changed README stays.

### Left for later

- `openidea design capture` from a terminal, through the app's socket. Planned: first after this round, since it makes agents outside a factory able to fill Built.
- Windows and Linux: driving an installed Chrome or Edge without a window. It would also serve hosts and CI. Planned: the same job, another driver.
- The proof that a cut is right (section 7) for other projects; a light and a dark drawing of one screen; content of shadow DOM and of frames inside a page; sheets of another address; hover states.
- Pages behind a sign-in that a person cannot do once in the built-in browser.

### For the owner

1. An agent's capture runs the product from its worktree outside the agents' sandbox, as the Work tab's Browser does when a person presses Run. Planned: yes, when the member may run that command.
2. The first captures and those after a landing never start the product by themselves. Planned: yes. The other answer keeps Built fresher and starts programs unasked.
3. Built drawings of a private project show whatever its test data shows, and are committed there. Planned: yes, with the scan; the README and the list say to use sample data.
4. A line in the project's `AGENTS.md` or `CLAUDE.md` would make agents outside the IDE find the book sooner. Planned: no, a project's own files stay as they are.
5. Which scheme a product is captured in when `open.json` names none. Settled by the director against the plan's "light": the first capture uses the IDE's theme, and that is written into `open.json`, so later runs and other machines give the same bytes. It can be changed there.
