//! The complete small book of the plan, with the shared files its drawings name.

// Each test binary takes what it needs.
#![allow(dead_code)]

use std::path::Path;

pub const PAGE: &str = r#"{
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
"#;

pub const BAR: &str = r#"<div class="board__bar">
  <button class="Button__button Button__primary">
    <svg class="icons__icon" data-icon="add" height="16" width="16"></svg>
    New Task
  </button>
</div>
"#;

pub const PROPOSAL: &str = r#"<div class="board__bar">
  <button class="Button__button Button__primary">
    <svg class="icons__icon" data-icon="add" height="16" width="16"></svg>
    New Task
  </button>
  <button class="Button__button new__fromTicket">From Ticket…</button>
</div>
"#;

pub const FILES: &[(&str, &str)] = &[
    (
        "book.json",
        r#"{
  "format": 2,
  "groups": [
    { "id": "factory", "title": "Software Factory" }
  ],
  "capture": "pnpm design:capture --only {frames}",
  "samples": ["ORD", "Acme", "Contoso"]
}
"#,
    ),
    ("styles/order.txt", "tokens\nbase\nicons\nButton\nboard\n"),
    ("styles/tokens.css", ":root {\n  --space-4: 4px;\n  --space-8: 8px;\n}\n"),
    ("styles/base.css", "/* src/styles/global.css */\nbody {\n  margin: 0;\n}\n"),
    ("styles/icons.css", "/* src/ui/icons.module.css */\n.icons__icon {\n  flex: none;\n}\n"),
    (
        "styles/Button.css",
        "/* src/ui/Button.module.css */\n.Button__button {\n  border: 0;\n}\n.Button__primary {\n  font-weight: 600;\n}\n",
    ),
    (
        "styles/board.css",
        "/* src/features/factory/board/board.module.css */\n.board__bar {\n  display: flex;\n  gap: var(--space-8);\n}\n",
    ),
    ("icons.html", "<svg data-icon=\"add\" viewBox=\"0 0 16 16\"><path d=\"M8 3v10M3 8h10\"></path></svg>\n"),
    (
        "built/work-board/page.json",
        r#"{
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
"#,
    ),
    ("built/work-board/bar.usual.html", BAR),
    ("built/work-board/bar.paused.html", BAR),
    ("next/add-from-ticket/page.json", PAGE),
    ("next/add-from-ticket/page.css", ".new__fromTicket {\n  margin-left: var(--space-4);\n}\n"),
    ("next/add-from-ticket/bar.usual.html", PROPOSAL),
    ("next/add-from-ticket/from/bar.usual.html", BAR),
];

pub fn put(root: &Path, path: &str, content: impl AsRef<[u8]>) {
    let path = root.join(ide_design::FOLDER).join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}

/// A project with the example, and `more` files over it.
pub fn project(more: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, content) in FILES.iter().chain(more) {
        put(dir.path(), path, content);
    }
    dir
}
