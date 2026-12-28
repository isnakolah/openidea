# What the Design page is and can hold today

A map of the code before all designs of this project move into one design book. Read from the code at commit `ac97ceda7`. Nothing was run. Numbers marked "estimate" are calculations, not measurements. What was concluded without proof is in section 10.

**In short**

- The factory's record (a SQLite database outside the repository) leads. The files in `.openidea/design/` are a copy of it. They are read only when the record's book is empty.
- A book that arrives through git never replaces or joins a record that is not empty. The next change in the app writes over it.
- A drawing is one static HTML document. No scripts, no links to other files, no fonts from the web, no imports.
- The whole book, with all HTML, is held in memory, copied on every change, and sent whole to the UI. At 1,000 frames that is what breaks first.

## 1. The files

```
.openidea/design/
  book.json              everything except the drawings
  frames/<name>.html     one file per frame
  versions/<digest>      older and current contents, no extension
```

Folder and file name: `crates/ide-host/src/factory/design.rs:18-19`. The writer makes `frames` and `versions`: `crates/ide-host/src/factory/design.rs:56-67`.

### `book.json`

Pretty-printed JSON with a final newline (`crates/ide-host/src/factory/design.rs:144-146`). All names are camelCase, and so are all enum values (`crates/ide-factory/src/model.rs:20-33`, `crates/ide-host/src/factory/design.rs:24`).

| Top level | Type | Notes |
| --- | --- | --- |
| `format` | number | Always `1` (`crates/ide-host/src/factory/design.rs:144`) |
| `book` | object | The book, below |
| `frames` | object | Frame id → `{ "file", "digest" }` (`crates/ide-host/src/factory/design.rs:29-36`). Must be there. Not used to find or check a drawing when reading (`crates/ide-host/src/factory/design.rs:168-176`). Used at the next write to tell a hand edit from the factory's own file (`crates/ide-host/src/factory/design.rs:112-128`) |

`book` (`crates/ide-factory/src/model.rs:3266-3277`): `revision` number, `entries` list, `pages` list, `frames` list, `comments` list, `present` list, `history` list, `savedMs` number or null.

| Object | Fields | Where |
| --- | --- | --- |
| Entry | `id`, `kind`, `name`, `state`, `version` number, `value` text or null, `frame` frame id or null, `uses` list of entry ids, `width` number or null, `comments` number, `versions` list, `path` text or null | `crates/ide-factory/src/model.rs:3159-3176` |
| Entry version | `number`, `atMs`, `by`, `note`, `digest` | `crates/ide-factory/src/model.rs:3178` |
| Page | `id`, `title`, `task` number or null, `inUse` true or false, `choice` or null, `built` or null | `crates/ide-factory/src/model.rs:3220-3229` |
| Choice | `question`, `options` list of `{letter, title, tradeoff, pick}`, `state`, `chosen`, `by`, `mix`, `atMs` | `crates/ide-factory/src/model.rs:3206-3218` |
| Built | `candidate`, `picture`, `checked`, `differences` list, `by`, `atMs`, `accepted` | `crates/ide-factory/src/model.rs:3232-3246` |
| Frame | `id`, `page`, `title`, `note`, `x`, `y`, `width`, `height`, `html`, `holder`, `option`, `entry`, `revision` | `crates/ide-factory/src/model.rs:3180-3202` |
| Comment | `id`, `page`, `frame` or null, `number`, `x`, `y`, `state`, `messages` list | `crates/ide-factory/src/model.rs:3249-3262` |
| Message | `id`, `task`, `kind`, `author`, `text`, `atMs`, `editedMs`, `earlier`, `replyTo`, `round`, `candidate`, `deliveries`, `proof`, `grant`, `decision`, `change`, `links`, `pin`, `trail`, `about`, `passed`, `through` | `crates/ide-factory/src/model.rs:718-755` |
| History line | `text`, `task`, `message`, `atMs` | `crates/ide-factory/src/model.rs:1514` |

| Enum | Values as written | Where |
| --- | --- | --- |
| Entry `kind` | `colour`, `type`, `spacing`, `component`, `screen`, `asset` | `crates/ide-factory/src/model.rs:3155` |
| Entry `state` | `inUse`, `proposed`, `drawing`, `retired` | `crates/ide-factory/src/model.rs:3156` |
| Choice `state` | `open`, `chosen` | `crates/ide-factory/src/model.rs:3204` |
| Comment `state` | `open`, `drawing`, `changed`, `resolved` | `crates/ide-factory/src/model.rs:3264` |

**Cleared before saving** (`crates/ide-host/src/factory/design.rs:138-143`): `present` becomes an empty list. Every frame's `html` becomes `""` and its `holder` becomes null.

**What a hand-written file may leave out.** Fields that can be null may be missing. Lists, texts, numbers and true/false must be there, so a frame needs `"html": ""`. Of the message's lists only `passed` may be missing (`crates/ide-factory/src/model.rs:747-754`). Unknown fields are ignored and are lost at the next write. This follows from the plain serde derive (`crates/ide-factory/src/model.rs:20-33`).

**An entry with a `path`, version 0 and no versions counts as a file still to be read** (`crates/ide-factory/src/design.rs:710-716`). The next `sync` would read that file and draw it anew. Give written entries version 1.

**Order counts.** Frames, pages and entries keep their order in the file. The first page is the one the canvas opens (`src/features/factory/design/state.ts:154-157`).

### Names and ids

- **Frame file:** `<id>.html` when the id has 1 to 64 characters of `a-z`, `0-9` and `-`. Any other id: `<digest of the id>.html` (`crates/ide-host/src/factory/design.rs:72-77`).
- **Digest:** 32 hex characters, the first half of blake3 of the text (`crates/ide-factory/src/design.rs:21-23`).
- **Ids the product makes:** `<kind>-<12 hex>` (`crates/ide-factory/src/design.rs:77-79`); `page-first`, titled "Everything" (`crates/ide-factory/src/design.rs:775-785`); `read-<12 hex>` for entries read from the project (`crates/ide-factory/src/design.rs:796-798`) and `frame-<entry id>` for their frames (`crates/ide-factory/src/design.rs:843`).
- **Taken id:** a page id `book` means the whole book (`crates/ide-factory/src/design.rs:15`, `src/features/factory/design/model.ts:16`). Do not use it for a page.

### `versions/`

One file per content, named by its digest, without extension (`crates/ide-host/src/factory/design.rs:90-93`). It holds:

1. Each frame's HTML at every write, the current one too (`crates/ide-host/src/factory/design.rs:129`).
2. Each entry's `value` (`crates/ide-host/src/factory/design.rs:133-137`).
3. A drawing changed by hand, before the record's drawing takes its place (`crates/ide-host/src/factory/design.rs:119-127`).

Nothing removes a version. An entry that has only a `path` has no content kept there.

### A small example that would load

`.openidea/design/book.json`:

```json
{
  "format": 1,
  "book": {
    "revision": 1,
    "entries": [
      {
        "id": "colour-accent",
        "kind": "colour",
        "name": "Accent",
        "state": "inUse",
        "version": 1,
        "value": "#4a88c7",
        "frame": null,
        "uses": [],
        "width": null,
        "comments": 0,
        "versions": [],
        "path": null
      },
      {
        "id": "screen-orders",
        "kind": "screen",
        "name": "Orders",
        "state": "inUse",
        "version": 1,
        "value": null,
        "frame": "orders-dark",
        "uses": ["colour-accent"],
        "width": 1440,
        "comments": 0,
        "versions": [],
        "path": null
      }
    ],
    "pages": [
      { "id": "page-orders", "title": "Orders", "task": null, "inUse": true, "choice": null, "built": null }
    ],
    "frames": [
      {
        "id": "orders-dark",
        "page": "page-orders",
        "title": "Orders, dark",
        "note": "The list with one order open",
        "x": 0,
        "y": 0,
        "width": 1440,
        "height": 900,
        "html": "",
        "holder": null,
        "option": null,
        "entry": "screen-orders",
        "revision": 1
      }
    ],
    "comments": [],
    "present": [],
    "history": [],
    "savedMs": null
  },
  "frames": {
    "orders-dark": { "file": "orders-dark.html", "digest": "00000000000000000000000000000000" }
  }
}
```

`.openidea/design/frames/orders-dark.html`:

```html
<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#1e1f22;color:#dfe1e5;font:13px system-ui}</style><main>Orders</main>
```

The digest is a placeholder. Reading does not check it. The first write replaces it.

### What `read_book` refuses

One bad frame refuses the whole book.

| It refuses | Where |
| --- | --- |
| `.openidea` or `.openidea/design` is a link | `crates/ide-host/src/factory/design.rs:43-55` |
| `book.json` can't be read, is no valid JSON, misses a needed field or has an unknown enum value | `crates/ide-host/src/factory/design.rs:95-104` |
| `format` is not 1: "written by a newer OpenIDEA" | `crates/ide-host/src/factory/design.rs:164-166` |
| A frame's file is missing | `crates/ide-host/src/factory/design.rs:170` |
| A frame's file is a link, a folder, or larger than 2 MiB | `crates/ide-host/src/factory/design.rs:171-173`, `crates/ide-factory/src/design.rs:13` |
| A frame's file is not UTF-8 | `crates/ide-host/src/factory/design.rs:174` |

No `book.json` is no error: there is no book (`crates/ide-host/src/factory/design.rs:97-101`, `crates/ide-host/src/factory/design.rs:163`).

It does **not** check: digests, the `file` name in the map, a frame whose page or entry does not exist, or two frames with one id. Two equal ids fail later, when the record is stored (`crates/ide-factory/src/store.rs:218-224`).

Tests of this: `crates/ide-host/src/factory/design/tests.rs:108-147`.

## 2. The parts of the page

All parts read one thing: the answer of `factory_design`, a copy of the whole book with all drawings (`crates/ide-host/src/ops/factory.rs:497-500`, `src/features/factory/design/state.ts:104-126`). Only versions and pictures of what was built are read apart.

The editor has three views: Book, Canvas, History (`src/features/factory/design/DesignEditor.tsx:34-38`).

### The book

| Part | What it does | Data | Where |
| --- | --- | --- | --- |
| List of kinds | Counts per kind, "5 + 1" for proposed ones | `entries` | `src/features/factory/design/SideList.tsx:97-123` |
| Overview | 6 colours, 2 type styles, 4 spacings, then the rest | `entries` | `src/features/factory/design/BookView.tsx:66-105` |
| Cards of one kind | All entries of the kind. Retired ones are behind a button | `entries`, the `html` of their `frame` | `src/features/factory/design/BookView.tsx:157-181` |
| One entry | Value, parts it uses, where it is used, path, up to 6 earlier versions, what changed | `uses`, `versions`, `path` | `src/features/factory/design/BookView.tsx:187-291` |
| Retire, Use Again | The only edits of an entry in the UI | `state` | `src/features/factory/design/BookView.tsx:195-207` |
| Search | Name, value, path | `entries` | `src/features/factory/design/model.ts:39-45` |

States: `inUse`, `proposed`, `drawing`, `retired`. Nothing in the product sets `drawing` on an entry.

### The canvas

| Part | How it works | Where |
| --- | --- | --- |
| Pages | One flat list | `src/features/factory/design/SideList.tsx:125-130` |
| Pan and zoom | Wheel, pinch, space. 5% to 800% | `src/features/factory/design/Canvas.tsx:175-205`, `src/features/factory/design/viewport.ts:17-18` |
| First view | Fits the whole page, enlarges nothing | `src/features/factory/design/viewport.ts:87-92` |
| Select, area, move, snap | Snaps to edges and centres of other frames | `src/features/factory/design/Canvas.tsx:238-330`, `src/features/factory/design/snap.ts:34-77` |
| Keys | V, C, N, space, arrows, zoom keys | `src/features/factory/design/Canvas.tsx:332-386` |
| What is drawn | Only frames that meet the screen plus half a screen on each side. Each is a full iframe at every zoom | `src/features/factory/design/viewport.ts:110-115`, `src/features/factory/design/Canvas.tsx:388-391` |
| Titles | Title and then `note`, only when the frame is at least 44 px wide on screen | `src/features/factory/design/Canvas.tsx:91`, `src/features/factory/design/Canvas.tsx:464`, `src/features/factory/design/Canvas.tsx:564-582` |
| Frame menu | Comment, Show in the Book, Earlier Versions, Hold or Let Go, Remove with Undo | `src/features/factory/design/CanvasView.tsx:160-198` |
| Whole book | All entries laid out by kind | `src/features/factory/design/CanvasView.tsx:276-337`, `src/features/factory/design/model.ts:158-234` |
| Who is here | A cursor, without a name | `src/features/factory/design/Canvas.tsx:619-631` |

A move is one action per frame, one after another. Each one reads the whole book again (`src/features/factory/design/state.ts:198-213`, `src/features/factory/design/state.ts:145-149`).

**Drawings are still pictures.** The iframe has an empty `sandbox` (`src/features/factory/design/frameDocument.ts:8`). On a page nothing in it reacts. In "Try them" and in the Work tab it can scroll, hover and take typing (`src/features/factory/design/CanvasView.tsx:351-355`, `src/features/factory/design/WorkStage.tsx:149-157`).

### Comments and threads

- A comment is a point: 0 to 1 of a frame, or a place on the page (`src/features/factory/design/anchor.ts:12-29`, `crates/ide-factory/src/design.rs:295-342`). Numbers count per page (`crates/ide-factory/src/design.rs:324-325`).
- Data: `comments`, with `messages` as the thread.
- The panel filters open, resolved, all pages, and by person (`src/features/factory/design/CommentsPanel.tsx:66-124`).

| State | How it is reached | Where |
| --- | --- | --- |
| `open` | A new comment, or the asker or the person answers after `changed` or `resolved` | `crates/ide-factory/src/design.rs:366-367` |
| `drawing` | A Designer replies to somebody else's open comment | `crates/ide-factory/src/design.rs:364-365` |
| `changed` | The frame is drawn again by somebody other than the asker | `crates/ide-factory/src/design.rs:217-225` |
| `resolved` | Resolved. Only the person closes the person's own | `crates/ide-factory/src/design.rs:378-391` |

### Choices

| Step | What happens | Where |
| --- | --- | --- |
| Offer | At least 2 options with different letters, each with a frame on the page, at most one recommended | `crates/ide-factory/src/design.rs:393-424` |
| Choose | Entries of the chosen frames become `inUse`, those of the others `retired`. A line goes into the task's includes. A note becomes a comment. The Lead can't change the person's choice | `crates/ide-factory/src/design.rs:440-510` |
| Mix | Keeps the wish as `mix` | `crates/ide-factory/src/design.rs:586-601` |
| After | The other options' frames are hidden on the page | `src/features/factory/design/model.ts:89-93` |

Data: the page's `choice` and the frames' `option`. The view: `src/features/factory/design/CanvasView.tsx:357-477`.

### Versions

An entry can be compared with an earlier version, side by side or one over the other (`src/features/factory/design/Versions.tsx`).

**This does not work in the real product.** The view asks for a proof with the version's digest (`src/features/factory/design/Picture.tsx:55-59`). A proof's digest has 64 characters, the book's has 32, so the host answers "not found" (`crates/ide-host/src/ops/factory.rs:541-545`, `crates/ide-factory/src/store.rs:895-897`). The person reads "This version is not kept on this host" (`src/features/factory/design/Picture.tsx:107-110`). The right command exists, `factory_design_version` (`crates/ide-host/src/ops/factory.rs:794-799`, `crates/ide-host/src/factory/design.rs:181-193`), and the UI never calls it.

Drawing a frame again adds no version to its entry (`crates/ide-factory/src/design.rs:180-241`). A version is added only when the entry itself is saved after its content changed (`crates/ide-factory/src/design/tests.rs:303-341`). No tool or button does that for a drawing.

### History

Lines of text, newest first, cut at 500 (`crates/ide-factory/src/design.rs:16`, `crates/ide-factory/src/design.rs:104-109`, `src/features/factory/design/HistoryView.tsx`). Data: `history`.

### Built beside its design

- A Tester, a Designer or the Lead records a picture of the built product with a list of differences. The page must belong to a task that has a candidate, and the picture must be a recorded proof (`crates/ide-factory/src/design.rs:513-560`).
- The person accepts it (`crates/ide-factory/src/design.rs:562-584`).
- Data: the page's `built`, and the picture by its digest.

### Add designs

- The picker and a drop take html, htm, svg, png, jpg, jpeg, webp, gif (`src/features/factory/design/addFiles.ts:7`, `src/features/factory/design/DesignEditor.tsx:50-62`). The host would also take css and json (`crates/ide-factory/src/design.rs:719-729`).
- Each file becomes an entry, `proposed`, version 0 until it is read (`crates/ide-factory/src/design.rs:675-707`), and one frame. All frames go on the page "Everything", in one row to the right, at `y` 0 (`crates/ide-factory/src/design.rs:834-859`).
- An HTML file always gets 1280 × 800 (`crates/ide-host/src/factory/design/gather.rs:218`). It is wrapped in a page with its own policy, and `http-equiv` is renamed (`crates/ide-host/src/factory/design/gather.rs:53-57`, `crates/ide-host/src/factory/design/gather.rs:182-195`).
- The file must be in the project and be no secret file (`crates/ide-host/src/factory/design/gather.rs:384-424`).
- A file that fails is taken out again, with a history line (`crates/ide-host/src/factory/design.rs:243-246`).

So this is no way to bring in 40 laid-out pages: it knows no page, no place, no size and no title.

### The Work tab's Design view

- Shows a card's pages in four steps: Brief, Options, Chosen, Built (`src/features/factory/design/work.ts:58-66`).
- Takes only pages that have a task or a choice (`src/features/factory/design/work.ts:55-56`). **Migrated pages without either never appear there.**
- "Built" is there when the card is in testing, review, waiting for the person, or done (`src/features/factory/design/work.ts:24-28`).
- "Ask for a Change" opens the Lead (`src/features/factory/design/WorkStage.tsx:496-507`). Pins can be sent back with the work (`src/features/factory/design/WorkStage.tsx:635-649`).

The team's memory search also reads the book: entries, page titles, choices and comments, but not the drawings (`crates/ide-factory/src/memory.rs:424-455`).

## 3. Who may do what

| Action | Person | Lead | Designer | Others | Where |
| --- | --- | --- | --- | --- | --- |
| Comment, reply | yes | yes | yes | yes | `crates/ide-factory/src/policy.rs:141-153` |
| Draw, move, remove, hold a frame | yes | yes | yes | no | `crates/ide-factory/src/policy.rs:254-265` |
| Add a page, offer a choice, save an entry, add files, resolve | yes | yes | yes | no | `crates/ide-factory/src/policy.rs:254-265` |
| Choose, ask for a mix | yes | yes | no | no | `crates/ide-factory/src/policy.rs:266` |
| Compare built with design | yes, but the UI has no button | yes | yes | Tester only | `crates/ide-factory/src/policy.rs:267-270`, `crates/ide-factory/src/policy.rs:501-533` |
| Accept what was built | yes | no | no | no | `crates/ide-factory/src/policy.rs:308` |

This is what the rules allow. The UI and the tools offer less, see below. While the factory is paused the Lead's design actions wait, except comments, replies, holding, resolving and comparing (`crates/ide-factory/src/policy.rs:137-139`, `crates/ide-factory/src/policy.rs:377-425`). The Designer's do not wait by this rule.

**One hand per frame.** Whoever saves a frame holds it (`crates/ide-factory/src/design.rs:214`, `crates/ide-factory/src/design.rs:233`). Nobody else can save, move or remove it, not even the person (`crates/ide-factory/src/design.rs:137-178`). The person can take or free the hold (`crates/ide-factory/src/design.rs:165-168`). It ends with the member's session (`crates/ide-factory/src/design.rs:121-126`, `crates/ide-host/src/factory/runner.rs:2764-2783`). Agents have no tool to let go.

### The agents' tools

| Tool | Takes | Returns | Where |
| --- | --- | --- | --- |
| `design_read` | `frame`, or nothing | Without: the whole book as one text list. With: title, size, revision and full HTML of one frame | `crates/ide-host/src/factory/tools.rs:708-714`, `crates/ide-host/src/factory/tools.rs:2511-2547` |
| `design_save` | `title`, `html` (whole), and `frame`, `page`, `width`, `height`, `option` | "Done. Made …" | `crates/ide-host/src/factory/tools.rs:715-725`, `crates/ide-host/src/factory/tools.rs:1005-1013`, `crates/ide-host/src/factory/tools.rs:2549-2610` |
| `design_comment` | `text`, and `page`, `frame`, `x`, `y`, `reply_to` | "Done. …" | `crates/ide-host/src/factory/tools.rs:726-736`, `crates/ide-host/src/factory/tools.rs:1015-1022` |
| `design_offer` | `page`, `question`, `options` (letters A and B only) | "Done." | `crates/ide-host/src/factory/tools.rs:737-756`, `crates/ide-host/src/factory/tools.rs:1032-1036` |
| `design_compare` | `page`, `differences`, and `picture`, `checked` | "Done." | `crates/ide-host/src/factory/tools.rs:757-769`, `crates/ide-host/src/factory/tools.rs:1042-1047` |
| `board_lead` | `designChoose`, `designMix` | "Done." | `crates/ide-host/src/factory/tools.rs:64-65`, `crates/ide-host/src/factory/tools.rs:690` |

- `design_read` has no filter and no pages. It names no entry ids. It shows open comments of each page, but not those on the whole book, so agents can't see them there (`crates/ide-host/src/factory/tools.rs:2511-2547`).
- `design_save` takes a page by id or title. A new title makes a new page for the caller's task. A new frame goes 80 px to the right of the last, 1280 × 800 unless told (`crates/ide-host/src/factory/tools.rs:2564-2610`).
- `design_save` reads the current revision itself (`crates/ide-host/src/factory/tools.rs:2550-2563`). An agent is never told that it drew over a newer drawing.
- What the roles are told: `crates/ide-host/src/factory/prompts.rs:346-365`.

### What nobody can do today

| Missing | Proof |
| --- | --- |
| Make a book entry from a drawn frame | `DesignEntrySave` is sent only by Retire and Use Again (`src/features/factory/design/BookView.tsx:195-196`) |
| Add an empty page by hand | `designPageAdd` is not sent by the UI |
| Rename, order, group or delete a page | There is no such action |
| Mark a page as in use | Only "Everything" gets it (`crates/ide-factory/src/design.rs:783-785`) |
| Set a frame's `note` or an entry's `uses` | No tool and no UI. A written `book.json` can |
| Move or remove a frame as an agent | The rules allow it, no tool does it |

## 4. Life of the book

### How it starts

`start` runs once each time this process becomes the one that writes the factory (`crates/ide-host/src/factory/runner.rs:768-779`).

| The record's book | `book.json` | What happens |
| --- | --- | --- |
| Empty: no entries, frames or pages (`crates/ide-host/src/factory/design.rs:201`) | is there | The files are read into the record (`crates/ide-host/src/factory/design.rs:212`, `crates/ide-host/src/factory/design.rs:224-227`) |
| Empty | missing | The project is searched for tokens, components, pictures and pages (`crates/ide-host/src/factory/design.rs:213`, `crates/ide-host/src/factory/design.rs:228`) |
| Empty | is there, but is refused | A warning in the log and nothing else (`crates/ide-host/src/factory/runner.rs:775-776`). The record stays empty |
| Not empty | any | `sync`: the record is written over the files (`crates/ide-host/src/factory/design.rs:202-204`) |

For this project the second case is a trap. The search takes HTML from folders whose name starts with `design` (`crates/ide-host/src/factory/design/gather.rs:36-41`). It would take in up to 40 raw boards from `design/` (`crates/ide-host/src/factory/design/gather.rs:16`), and from then on the book is not empty.

### How it goes on

`sync` runs after every change of the design (`crates/ide-host/src/factory/mod.rs:948-952`, `crates/ide-host/src/ops/factory.rs:262-264`, `crates/ide-host/src/factory/tools.rs:1321-1323`, `crates/ide-host/src/factory/tools.rs:2607`). It reads files that were added, then writes the whole book (`crates/ide-host/src/factory/design.rs:236-265`). Nothing watches the folder.

### When the files change outside the app

| What happened | At the next start or design action |
| --- | --- |
| A drawing was edited by hand | The edit is kept in `versions/` and named in the history. The record's drawing takes its place (`crates/ide-host/src/factory/design.rs:119-127`) |
| `book.json` was edited by hand | It is written over. Nothing is kept or said (`crates/ide-host/src/factory/design.rs:144-146`) |
| `git pull` brought a changed drawing **and** its `book.json` | The pulled drawing matches the pulled digest, so it does not count as a hand edit. **It is written over without a copy or a word** (`crates/ide-host/src/factory/design.rs:121`) |
| `git pull` brought a new frame | The record does not know it. **Its file is deleted** (`crates/ide-host/src/factory/design.rs:147-156`) |
| `git pull` brought comments, choices, entries | Gone from the working files with the next `book.json` (`crates/ide-host/src/factory/design.rs:144-146`) |
| The branch was switched | The record stays. The next action writes its book into the files of that branch |

What was committed stays in git. Only the working files are lost.

**Can a book that arrives through git replace a record that is not empty? No, never.** It is not merged either. The only door is an empty record.

**The worst case.** The record is empty and one frame's file is missing or too large. `read_book` refuses, only the log knows. The next design action writes the nearly empty book over `book.json` (`crates/ide-host/src/factory/design.rs:112`, `crates/ide-host/src/factory/design.rs:144-146`) and deletes the frame files it named (`crates/ide-host/src/factory/design.rs:147-156`).

### Worktrees

A window on a linked worktree shows the factory of the main checkout (`crates/ide-host/src/factory/window.rs:49-53`, `crates/ide-host/src/factory/mod.rs:246-250`). The book is read and written in the main checkout only. **A book in a worktree's `.openidea/design/` is never read** until it is in the main checkout.

### Off, on, over again, another computer

| Case | What happens | Where |
| --- | --- | --- |
| Turned off | Record and files stay | `crates/ide-factory/src/factory.rs:391-438` |
| Turned on | Goes on with the record. Files changed meanwhile are written over | `crates/ide-host/src/factory/mod.rs:804-822` |
| Start Over | The record is set aside, the new one is empty, so **the files are read** | `crates/ide-factory/src/factory.rs:479-512` |
| The start is undone | The folder goes only when it is untouched, has no frames or comments, and is not in git | `crates/ide-host/src/factory/undo_start.rs:584-603` |
| Going back to a version | Leaves the design files as they are | `crates/ide-host/src/factory/versions.rs:271-274`, `crates/ide-host/src/factory/versions.rs:345-347` |
| A second computer | The record is not in the repository. A new factory there reads the files once. From then on the two go apart | `crates/ide-host/src/factory/mod.rs:271-273` |
| Moving a factory | Not supported | `docs/en/guide/software-factory/known-limits.mdx:101-102` |

### Git

- A new factory keeps `.openidea/design/` **out of git**, with `.git/info/exclude` (`crates/ide-factory/src/setup.rs:1220-1222`, `crates/ide-host/src/factory/landing.rs:1002-1004`, `crates/ide-host/src/factory/landing.rs:1036-1085`).
- One switch covers both `.openidea/factory` and `.openidea/design` (`crates/ide-host/src/factory/landing.rs:30`).
- When they are kept in the history, they enter only with a landed version, inside its merge (`crates/ide-host/src/factory/landing.rs:1087-1125`). The copy replaces the whole folder in that merge (`crates/ide-host/src/factory/landing.rs:1098-1101`), so what another branch brought there is replaced too.
- The exclude does not touch files that are committed already. New files beside them would be ignored.

## 5. Limits

| Limit | Value | Past it | Silent? | Where |
| --- | --- | --- | --- | --- |
| One drawing | 2 MiB | Refused when saved. When read, the whole book is refused | Reading: only the log | `crates/ide-factory/src/design.rs:13`, `crates/ide-factory/src/design.rs:183`, `crates/ide-host/src/factory/design.rs:171` |
| History | 500 lines | Oldest dropped | yes | `crates/ide-factory/src/design.rs:16`, `crates/ide-factory/src/design.rs:104-109` |
| Tokens, components, screens, assets found by the search | 200, 150, 40, 60 | Left out | In the history | `crates/ide-host/src/factory/design/gather.rs:14-17`, `crates/ide-host/src/factory/design/gather.rs:370-379` |
| A file that is added | 20 MiB | Refused | In the history | `crates/ide-host/src/factory/design/gather.rs:18`, `crates/ide-host/src/factory/design/gather.rs:207-209` |
| Width of a picture | 1600 px | Made smaller | yes | `crates/ide-host/src/factory/design/gather.rs:20` |
| A token's value | 300 characters | Left out | yes | `crates/ide-host/src/factory/design/gather.rs:108` |
| Files the search looks at | 40,000, and 512 KiB of text each | Left out | yes | `crates/ide-host/src/factory/discovery/files.rs:11-12` |
| Folders the search skips | `.openidea`, `build`, `dist`, `target` and more | Left out | yes | `crates/ide-host/src/factory/discovery/files.rs:26-31` |
| Tests and fixtures | - | Left out | yes | `crates/ide-host/src/factory/design/gather.rs:43-46` |
| Files of design programs | fig, sketch, xd, penpot, psd, ai, afdesign | Not read | In the history | `crates/ide-host/src/factory/design/gather.rs:23`, `crates/ide-host/src/factory/design/gather.rs:330-331` |
| Letters of options for agents | A and B | Refused | no | `crates/ide-host/src/factory/tools.rs:737-756` |
| Earlier versions shown | 6 | Not shown | yes | `src/features/factory/design/BookView.tsx:187-291` |
| Kept version pictures in the UI | 60 | Read again | yes | `src/features/factory/design/Picture.tsx:61` |
| Zoom | 5% to 800% | Stops | no | `src/features/factory/design/viewport.ts:17-18` |

**Taken out of a drawing when it is shown, without a word** (`src/features/factory/design/frameDocument.ts:10-34`): `script`, `iframe`, `frame`, `object`, `embed`, `portal`, `base`, `link`, `meta http-equiv`, `noscript`, `template`, all `on…` attributes, and every link or source that is not `#…` or `data:`. Only inline styles and `data:` images, fonts and media load. The file keeps them.

There is no limit on the number of pages, frames, comments or added files, and none on the size of the book.

## 6. Scale

Assumed: 1,000 frames of 150 KB, 40 pages. That is **150 MB** of HTML. The upper end, 1,500 frames of 200 KB, is **300 MB**. All of it is in the factory's state in memory.

| Where the book goes | How often | What it costs at 1,000 frames | Code |
| --- | --- | --- | --- |
| The state is cloned | Every change, and **every 5 seconds** while the factory is open, even when nothing happens | 150 MB copied | `crates/ide-factory/src/factory.rs:208`, `crates/ide-factory/src/factory.rs:859-875`, `crates/ide-host/src/factory/runner.rs:48` |
| The clone is compared with the original | Every 5 seconds when idle | 150 MB compared | `crates/ide-factory/src/factory.rs:226-227` |
| More clones of the state | Every 60 seconds, and in many commands | 150 MB each | `crates/ide-host/src/factory/runner.rs:55`, `crates/ide-host/src/factory/runner.rs:3726`, `crates/ide-host/src/ops/factory.rs:108`, `crates/ide-host/src/ops/factory.rs:784` |
| Frames compared before storing | Every stored change | All frames | `crates/ide-factory/src/store.rs:194-217` |
| Written to the database | Only frames that changed, each as one row with its HTML | One frame | `crates/ide-factory/src/store.rs:212-216` |
| Read from the database | Opening the factory | All rows parsed | `crates/ide-factory/src/store.rs:558-630` |
| Copied to write the files | After every design action | Twice 150 MB | `crates/ide-host/src/factory/design.rs:251`, `crates/ide-host/src/factory/design.rs:138` |
| Files read and hashed | After every design action | Every frame's file twice, every drawing hashed twice | `crates/ide-host/src/factory/design.rs:115-132`, `crates/ide-host/src/factory/design.rs:84` |
| `book.json` written | After every design action | All of it: `revision` and `savedMs` always change | `crates/ide-factory/src/design.rs:69-72` |
| **Sent to the UI** | After **every change of the factory**, once any design view was opened. After an own design action too | **150 MB or more as JSON** | `crates/ide-host/src/ops/factory.rs:497-500`, `src/features/factory/design/state.ts:121-131`, `src/features/factory/design/state.ts:145-149` |

`wanted` stays true after the design view is closed (`src/features/factory/design/state.ts:121-131`). From then on every message and step of the team sends the whole book again. Moving 10 frames is 10 changes, 10 writes and at least 10 sendings (`src/features/factory/design/state.ts:198-213`).

### What the canvas draws

- **Out of view:** not mounted (`src/features/factory/design/Canvas.tsx:388-391`). Coming back into view it is parsed again (`src/features/factory/design/frameDocument.ts:24`).
- **Zoomed out:** the first view fits the page, so all 25 to 40 frames of a page are full iframes at once.
- **The book:** no such rule. Every entry of a kind mounts its iframe (`src/features/factory/design/BookView.tsx:164-169`, `src/features/factory/design/Picture.tsx:137-143`). With one screen entry per frame that is 1,000 iframes.
- **The whole book on the canvas**, fitted to the screen, has the same problem.

### Weight on disk (estimates)

| Part | 1,000 to 1,500 frames |
| --- | --- |
| `book.json` | 1.2 to 2 MB: about 0.6 KB per frame, 0.7 KB per entry, 0.8 KB per comment |
| `frames/` | 150 to 300 MB |
| `versions/` | The same again at the start, since every current drawing is there too. Then one whole drawing more for each redraw, forever |
| `design_read` without a frame | About 70 KB of text into an agent's context |

Git stores equal contents once, so `versions/` costs little there until drawings change. But two branches that both touch the design always conflict in `book.json`, on `revision`, `savedMs` and `history`.

### What breaks first

1. **The sending of the whole book to the UI.** 150 MB of JSON per change.
2. **The clone and comparison of the state every 5 seconds**, for as long as the factory is open. It slows all of the factory, not only the Design page.
3. **The Book view**: up to 1,000 iframes.
4. **Every design action**: 2,000 file reads and 150 MB hashed.

## 7. A design canvas against the Design page

### What our boards are

There are 397 `*.dc.html` boards in `design/`, 36.8 MB, the largest 642 KB. More are generated and not committed: `design/work-board/README.md` gives 175 boards of about 1.35 MB each.

A board is not a plain page. It loads `support.js`, fonts from the web, and pictures from `/_blob/…`, which exist only on the canvas. It has `<x-dc>`, `<sc-if>`, `<sc-for>` and `{{…}}`, which a script fills in. In the Design page a raw board would show `{{name}}` as text, both sides of every switch, no pictures and no web fonts.

**So every board must first be rendered to plain, closed HTML: styles inline, pictures and fonts as `data:`, one frame per state worth keeping.** Each embedded picture then weighs in every frame that shows it.

| A canvas has | The Design page has |
| --- | --- |
| Named pages | Pages with a title. No order by hand, no groups, no rename |
| Rows with a title (`notes` of kind `title1` in `canvas.json`) | **Nothing.** Only `x` and `y`. A frame with only text could stand in |
| A caption per board | The frame's `title`, and `note` after it. Only a written file can set `note` |
| Switches: dark or light, time of day, narrow | **Nothing.** One frame per state |
| Things that answer a click | **Nothing.** No scripts. CSS hover, scrolling and typing work in "Try them" and in the Work tab |
| A board imports another as a part (`<dc-import>`, 18 of our boards) | **Nothing.** The part must be copied in. `uses` only lists names |
| A comment pinned to an element | A point, 0 to 1 of the frame. When the layout changes, the point stays and the element moves |
| Boards placed by `x`, `y`, `w`, `h` | The same: `x`, `y`, `width`, `height` |

### What the page has and a canvas lacks

- A book: colours, type, spacing, components, screens and assets, each with a state and versions.
- Pages that belong to a task, and the Work tab that shows them there.
- Choices with a recommendation, a decision, a mix, and a line in the task.
- What was built, beside its design, accepted by the person.
- One hand per frame, comment states that follow the work, a history.
- Tools for the team's agents, and memory search.

## 8. Designed but not built, and the reverse

The boards of the page: `design/software-factory/canvas-source/v2/out/project/` (`DesignStart`, `DesignBook`, `DesignChange`, `DesignChoose`). Decisions: `design/software-factory/design-decisions.md:103-112`.

| Designed | In the code |
| --- | --- |
| Life of an entry: Proposed, Approved, Being built, Checked, In use | `proposed`, `inUse`, `drawing`, `retired`, and nothing sets `drawing` (`crates/ide-factory/src/model.rs:3156`) |
| "Being built by #47", "Drawing now" on a frame | The field is there (`crates/ide-factory/src/model.rs:3184`). Nothing sets it outside the sample |
| Cursors with names | A cursor without a name (`src/features/factory/design/Canvas.tsx:619-631`) |
| Pictures of earlier versions | Shown on sample data only. Broken in the product, see section 2 |
| Parts and where they are used | Shown when `uses` is filled. Nothing fills it |
| Without an answer in time, the Lead takes the recommended option, with Undo | No timer found |
| React Flow for the canvas (`design/software-factory/implementation-plan.md:257-263`) | An own canvas |
| `design-agent-prompt.md`, named in the documents | The file is not in the repository |

| In the code, not in those documents | Where |
| --- | --- |
| The Work tab's Design view: Brief, Options, Chosen, Built | `src/features/factory/design/WorkDesign.tsx`, `src/features/factory/design/work.ts:58-66` |
| Compare and accept | `crates/ide-factory/src/design.rs:521-584` |
| Hold and Let Go, Undo of Remove | `src/features/factory/design/CanvasView.tsx:160-198` |
| Retire and Use Again | `src/features/factory/design/BookView.tsx:195-207` |
| "Try them" | `src/features/factory/design/CanvasView.tsx:351-355` |
| Comments on the whole book | `src/features/factory/design/CanvasView.tsx:276-337` |
| Memory search | `crates/ide-factory/src/memory.rs:424-455` |

The guide is wrong in two places. It promises CSS and JSON (`docs/en/guide/software-factory/design.mdx:13`), which the picker refuses. It says hand edits are kept (`docs/en/guide/software-factory/design.mdx:33-36`), which is true, but not that pulled drawings are written over.

The end-to-end tests of the page run on sample data only: `e2e/factory-design.spec.ts`, `e2e/factory-board.spec.ts:187-202`.

## 9. What would have to change

For the book to be the canonical design of the project, in git, with 1,000 frames.

**The smallest set.** Without all five, either work is lost or the app crawls.

| # | Change | Files | Size |
| --- | --- | --- | --- |
| 1 | Never write over a book that could not be read. Say so on the page | `crates/ide-host/src/factory/design.rs`, `crates/ide-host/src/factory/runner.rs`, `src/features/factory/design/DesignEditor.tsx` | small |
| 2 | An own git choice for `.openidea/design`, committed by itself and not only inside a landed version | `crates/ide-host/src/factory/landing.rs`, `crates/ide-factory/src/model.rs`, `crates/ide-factory/src/setup.rs`, the setup and settings UI, guide | medium |
| 3 | The files can lead: remember what was last written, take in what changed at the start and while running, keep both on a conflict | `crates/ide-host/src/factory/design.rs`, `crates/ide-factory/src/design.rs`, `crates/ide-host/src/factory/runner.rs`, `crates/ide-factory/src/store.rs` | medium |
| 4 | The UI reads the book without drawings, and each drawing by its digest when it is shown | `crates/ide-host/src/ops/factory.rs`, `src/features/factory/client.ts`, `src/bindings.ts` (generated), `src/features/factory/design/state.ts`, `src/features/factory/design/Picture.tsx`, `src/features/factory/design/Canvas.tsx`, `src/features/factory/design/WorkStage.tsx` | medium |
| 5 | Drawings out of the state: a frame keeps a digest, the content lies in a file or an own table | `crates/ide-factory/src/model.rs`, `crates/ide-factory/src/design.rs`, `crates/ide-factory/src/factory.rs`, `crates/ide-factory/src/store.rs`, `crates/ide-host/src/factory/design.rs`, `crates/ide-host/src/factory/tools.rs` | large |

**Soon after**

| # | Change | Files | Size |
| --- | --- | --- | --- |
| 6 | Book format 2: one small file per page, without `revision`, `savedMs` and history, so that git can merge | `crates/ide-host/src/factory/design.rs`, its tests, a step from format 1 | medium |
| 7 | Windowed list in the Book, still pictures when zoomed out | `src/features/factory/design/BookView.tsx`, `src/features/factory/design/Canvas.tsx`, `src/features/factory/design/Picture.tsx` | medium |
| 8 | Earlier versions through `factory_design_version` | `src/features/factory/design/Picture.tsx`, `src/features/factory/client.ts`, the sample client | small |
| 9 | Page groups, order and rename, row titles, captions | `crates/ide-factory/src/model.rs`, `crates/ide-factory/src/design.rs`, `crates/ide-factory/src/policy.rs`, `src/features/factory/design/SideList.tsx`, `src/features/factory/design/CanvasView.tsx` | medium |
| 10 | Agents' tools: one page at a time, entry ids, comments on the whole book, make an entry from a frame, let go | `crates/ide-host/src/factory/tools.rs`, `crates/ide-host/src/factory/prompts.rs` | medium |
| 11 | Bring in many frames with page, place, size and title | `crates/ide-factory/src/design.rs`, `crates/ide-host/src/factory/design/gather.rs`, `src/features/factory/design/addFiles.ts` | small to medium |

Changes 2, 6 and 9 change a default, a saved format or the navigation. They need the maintainer's decision first.

**Without any change:** a written `.openidea/design/` loads exactly once, in the main checkout, into a factory whose book is empty. After that the record leads and the files follow. With the full set of drawings it would load and then crawl.

## 10. Not verified

| Concluded | Why it is not certain |
| --- | --- |
| All sizes and costs in section 6 | Calculated. Nothing was run or measured |
| The example in section 1 loads | Checked against the types and the reader by eye, not loaded |
| Whether this project has a factory record, and whether its book is empty | Not looked at. It decides which row of section 4 applies |
| A limit on the size of an answer, in the app or over a remote connection | Searched for, none found. A very large answer may still fail |
| No timer takes an unanswered choice | Searched for, not exhaustively |
| Added files may leave an absolute local path in an entry's `path`, and so in `book.json` | Looks so from `src/features/factory/design/addFiles.ts:24-29` and `crates/ide-factory/src/design.rs:681-698`. **Check before the folder is committed** |
| Nothing sets `drawing` on an entry or `note` on a frame | From searching the code, not from running it |
| How many states each board has, and so the number of frames | Not counted |
| Boards from `design/work-board/canvas-source/` | The generator was only skimmed |
