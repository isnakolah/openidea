//! Boards for a Claude Design canvas, made from a page of the book. The canvas is a view: what is
//! decided there comes back into the book.

use crate::compose::{Shared, laid_out};
use crate::draw::page_at;
use crate::files::{self, state_file};
use crate::place::alone;
use ide_core::{IdeError, IdeResult};
use serde_json::{Map, json};
use std::path::{Path, PathBuf};

/// Writes one board per state and `canvas.json` into `out`, and answers their paths.
pub fn canvas(root: &Path, page: &str, out: &Path) -> IdeResult<Vec<PathBuf>> {
    let book = files::read(root)?.ok_or_else(|| IdeError::not_found("This project has no design book"))?.book;
    let page = page_at(&book, page)?;
    let shared = Shared::read(root)?;
    std::fs::create_dir_all(out).map_err(files::io(out))?;

    let (mut boards, mut notes, mut order, mut written) = (Map::new(), Map::new(), Vec::new(), Vec::new());
    let mut rows = Vec::new();
    for row in std::iter::once(None).chain(page.rows.iter().map(Some)) {
        let mut frames =
            book.frames.iter().filter(|f| f.page == page.id && f.row.as_ref() == row.map(|r| &r.id)).peekable();
        if frames.peek().is_none() {
            continue;
        }
        let mut drawings = Vec::new();
        for frame in frames {
            for state in &frame.states {
                let path = state_file(page.shelf, &page.id, frame.name(), &state.id);
                let Some(html) = files::drawing_file(root, &path)? else { continue };
                let size = (state.width.unwrap_or(frame.width), state.height.unwrap_or(frame.height));
                drawings.push((frame, state, html, size));
            }
        }
        rows.push((row, drawings));
    }
    let sizes: Vec<Vec<_>> = rows.iter().map(|(_, drawings)| drawings.iter().map(|d| d.3).collect()).collect();
    for ((row, drawings), place) in rows.into_iter().zip(alone(&sizes)) {
        for ((frame, state, html, size), x) in drawings.into_iter().zip(place.xs) {
            let (styles, body) = laid_out(root, &shared, page, &html, size)?;
            let title =
                if frame.states.len() > 1 { format!("{}: {}", frame.title, state.title) } else { frame.title.clone() };
            let name = format!("{}_{}.dc.html", camel(frame.name()), camel(&state.id));
            let file = out.join(&name);
            ide_vfs::write_atomic(&file, board(&title, shared.theme, &styles, &body, size).as_bytes())?;
            written.push(file);
            boards.insert(
                name.clone(),
                json!({ "x": x as i64, "y": place.y as i64, "w": size.0 as i64, "h": size.1 as i64, "title": title, "page": page.id }),
            );
            order.push(name);
        }
        if let Some(row) = row {
            notes.insert(
                format!("title-{}", row.id),
                json!({ "x": 0, "y": place.title_y as i64, "text": row.title, "kind": "title1", "maxW": place.width as i64, "page": page.id }),
            );
        }
    }
    let canvas = json!({
        "v": 3,
        "title": page.title,
        "launch": { "view": "canvas", "page": page.id },
        "pages": [{ "id": page.id, "name": page.title }],
        "boards": boards,
        "order": order,
        "notes": notes,
        "designSystems": [],
    });
    let text = serde_json::to_string_pretty(&canvas).map_err(|e| IdeError::internal(e.to_string()))? + "\n";
    let file = out.join("canvas.json");
    ide_vfs::write_atomic(&file, text.as_bytes())?;
    written.push(file);
    Ok(written)
}

/// `from-ticket` as `FromTicket`.
fn camel(id: &str) -> String {
    let words = id.split('-').filter(|word| !word.is_empty());
    words.map(|word| word[..1].to_uppercase() + &word[1..]).collect()
}

fn board(title: &str, theme: &str, styles: &str, body: &str, (width, height): (f64, f64)) -> String {
    let title = title.replace('&', "&amp;").replace('<', "&lt;");
    // The canvas fills in what stands in double braces.
    let still = |text: &str| text.replace("{{", "{\u{200b}{");
    format!(
        "<!doctype html>\n<html lang=\"en\" data-theme=\"{theme}\">\n<head>\n<meta charset=\"utf-8\">\n<title>{title}</title>\n\
         <script src=\"./support.js\"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n<style>\n{styles}</style>\n</helmet>\n\
         {body}</x-dc>\n<script type=\"text/x-dc\" data-dc-script data-props='{{\"$preview\": {{\"width\": {width}, \"height\": {height}}}}}'>\n\
         class Component extends DCLogic {{\nrenderVals() {{\nreturn {{}};\n}}\n}}\n</script>\n</body>\n</html>\n",
        body = still(body)
    )
}
