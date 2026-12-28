---
name: design
description: Propose or change how a screen of this project looks, in its design book. Use for any mockup, design, option or UI idea, before drawing anything else.
---

# Draw in the design book

`.openidea/design/` has two parts. **Built** (`built/`) is what the product shows today; only the
capture writes it. **Coming Next** (`next/`) is yours. A design is a changed copy of a built screen.
A drawn design is a proposal until the person approves it; build only designs that are tasks.
A place is written `page/frame/state`. In every other project the commands are `openidea design …`, and
its book has a README.

## Change a screen

```sh
pnpm design list commit                      # find it
pnpm design copy commit/window --page "Commit by ticket"
pnpm design read commit-by-ticket/window     # the outline
pnpm design read commit-by-ticket/window --part .CommitView__bar
pnpm design change commit-by-ticket/window --edits - <<'EOF'
[{"at": ".CommitView__bar", "after": "<p>For ORD-123</p>"}, {"text": "Commit", "to": "Commit All"}]
EOF
pnpm design read commit-by-ticket/window --diff
pnpm design check
```

The names above are examples: take yours from `list` and `read`. An edit has `at` or `text`, and one of
`replace`, `inside`, `before`, `after`, `remove`, `to`. `styles <class>` shows a class's rules.

## A new screen

`pnpm design new --page <page> --title <title> --size 980x640 --parts <file>`: markup, mixed with
`{"from": "page/frame", "part": ".a__b"}` for parts of built frames. When it stands for a built
screen, name it with `--becomes page/frame`.

## States and options

- Another state is this one plus changes: `change <place> --edits <file> --as "Empty"`.
- Options stand on one page: `--option A`, `--option B`. Say in each caption what it costs.

## A good proposal

- Starts from the built screen, and only what the idea changes differs.
- Uses tokens and parts that exist. A new part needs a reason.
- Shows the empty, long, error and narrow states that matter.
- Has a caption that says why: `page <id> --frame <frame> --caption "…"`. Few words on the screen.
- Holds sample data only (Noor Bakr, Acme, `ORD-123`, `example.com`): no real name, host, key or path.

## Rules

- Read parts, not whole drawings. Do not write `built/`, `styles/` or `icons.html`.
- A canvas is a view: `pnpm design canvas <page> --out <folder>`, then publish the folder. Bring what is
  decided there back into the book. Never draw there first.
- Commit `next/` only. Built comes from `pnpm design:capture`, after the product changed.
- As a member of a factory use the tools `design_read` and `design_draw` instead. The words are the same.
