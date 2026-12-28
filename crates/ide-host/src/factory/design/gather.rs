//! Reads what the project already has of a design: tokens, components, screens and pictures. What it
//! draws of them goes to the drawings of the factory, in the form the book has.

use crate::factory::discovery::files;
use crate::factory::git;
use base64::Engine as _;
use ide_core::{CancellationToken, IdeResult};
use ide_factory::design::{Gathered, GatheredDrawing, GatheredEntry, MOST_DRAWING, kind_of, name_of};
use ide_factory::setup::{is_secret_file, scrub};
use ide_factory::{DesignKind, Drawings};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::path::Path;

const MOST_TOKENS: usize = 200;
const MOST_COMPONENTS: usize = 150;
const MOST_SCREENS: usize = 40;
const MOST_ASSETS: usize = 60;
const MOST_FILE: u64 = 20 << 20;
/// The widest a picture is kept.
const WIDEST: u32 = 1600;

/// Files of design programs. Their formats are closed, or nothing here reads them.
const CLOSED: &[&str] = &["fig", "sketch", "xd", "penpot", "psd", "ai", "afdesign"];

struct Token {
    kind: DesignKind,
    name: String,
    value: String,
}

fn ext(path: &str) -> String {
    path.rsplit('/').next().and_then(|f| f.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

/// A folder where people keep designs, not the pictures the product itself shows.
fn of_design(path: &str) -> bool {
    path.split('/').rev().skip(1).any(|p| {
        let p = p.to_ascii_lowercase();
        ["screenshot", "design", "mockup", "wireframe"].iter().any(|w| p.starts_with(w))
    })
}

fn is_test(path: &str) -> bool {
    let p = path.to_ascii_lowercase();
    [".test.", ".spec.", ".stories.", "__tests__/", "fixtures/", "/tests/"].iter().any(|t| p.contains(t))
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// A whole document as one drawing of the book: the way a book of format 1 is brought over. Nothing in it
/// runs, and nothing is loaded from outside.
pub(super) fn fragment(document: &str) -> IdeResult<String> {
    let temp = tempfile::tempdir()?;
    let folder = temp.path().join(ide_design::FOLDER);
    let page = json!({ "id": "p", "title": "P" });
    let frame = json!({ "id": "f", "page": "p", "title": "F", "x": 0, "y": 0, "width": 1, "height": 1 });
    let book = json!({ "format": 1, "book": { "pages": [page], "frames": [frame] } });
    std::fs::create_dir_all(folder.join("frames"))?;
    std::fs::write(folder.join("book.json"), book.to_string())?;
    std::fs::write(folder.join("frames/f.html"), document)?;
    let brought = ide_design::old::read(temp.path())?.unwrap_or_else(|| unreachable!("format 1 was written"));
    let (mut drawing, mut pictures) = (String::new(), Vec::new());
    for (path, bytes) in brought.files {
        if path.ends_with(".html") {
            drawing = String::from_utf8_lossy(&bytes).into_owned();
        } else {
            pictures.push((path, bytes));
        }
    }
    // The capture keeps the book's pictures, so those of this one stay in it.
    for (path, bytes) in pictures {
        let kind = match ext(&path).as_str() {
            "jpg" => "jpeg".to_owned(),
            "svg" => "svg+xml".to_owned(),
            other => other.to_owned(),
        };
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        drawing = drawing.replace(&format!("book:{path}"), &format!("data:image/{kind};base64,{data}"));
    }
    ide_design::tidy(&drawing)
}

// ---------------------------------------------------------------------------------------------
// How the book begins

/// The project's own capture: a script of that very name in its `package.json`, run by its package manager.
pub fn capture_command(root: &Path) -> Option<String> {
    let manifest: Value = serde_json::from_slice(&std::fs::read(root.join("package.json")).ok()?).ok()?;
    manifest["scripts"].get("design:capture")?.as_str().filter(|script| !script.trim().is_empty())?;
    let has = |file: &str| root.join(file).is_file();
    let run = if has("pnpm-lock.yaml") {
        "pnpm design:capture"
    } else if has("yarn.lock") {
        "yarn design:capture"
    } else if has("bun.lockb") || has("bun.lock") {
        "bun run design:capture"
    } else {
        // Without the two dashes npm keeps the rest for itself.
        "npm run design:capture --"
    };
    Some(format!("{run} --only {{frames}}"))
}

/// The run configuration that serves the product: the only one with an address of its own, else the first
/// that is no test.
pub(super) fn serving(root: &Path) -> Option<String> {
    let mut all = ide_run::load_user_configs(root).unwrap_or_default();
    all.extend(ide_run::detect(root));
    all.retain(|c| !c.is_test);
    let has_address = |c: &&ide_run::RunConfig| {
        let says = |text: &str| ["http://", "https://", "localhost:", "--port"].iter().any(|w| text.contains(w));
        c.env.keys().any(|key| matches!(key.as_str(), "PORT" | "ASPNETCORE_URLS" | "SERVER_PORT"))
            || says(&c.command)
            || c.args.iter().any(|arg| says(arg))
    };
    let mut with = all.iter().filter(has_address);
    let only = with.next().filter(|_| with.next().is_none());
    only.or_else(|| all.first()).map(|c| c.name.clone())
}

/// The most of these words that a book begins with.
const MOST_SAMPLES: usize = 30;

/// Words the privacy scan may let through because everyone who has the project reads them already: owner and
/// name of its repository where its manifest or README says them, and prefixes of tickets that three files
/// have. Only what is committed counts, never a remote, a branch or an account.
pub(super) fn samples(root: &Path) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |word: &str| {
        let is_word =
            (2..=60).contains(&word.len()) && word.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
        if is_word && out.len() < MOST_SAMPLES && !out.iter().any(|w| w.eq_ignore_ascii_case(word)) {
            out.push(word.to_owned());
        }
    };
    let Ok(folder) = git::project_folder(root) else { return out };
    let committed = |file: &str| {
        let object = format!("HEAD:{}", git::in_repository(file, &folder));
        let bytes = git::contents(root, &[&object]).ok()?.pop()??;
        String::from_utf8(bytes).ok()
    };
    if let Some(json) = committed("package.json").and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        let said = &json["repository"];
        let said = said.as_str().or_else(|| said["url"].as_str()).unwrap_or_default();
        match repository_of(said) {
            Some((owner, name)) => [owner, name].into_iter().for_each(&mut add),
            // `owner/name` alone is GitHub's.
            None if !said.contains(':') => said.splitn(2, '/').for_each(&mut add),
            None => {}
        }
    }
    for file in ["Cargo.toml", "pyproject.toml"] {
        let text = committed(file).unwrap_or_default();
        let named = text.lines().filter(|l| l.trim_start().to_ascii_lowercase().starts_with("repository"));
        named.filter_map(repository_of).flat_map(|(owner, name)| [owner, name]).for_each(&mut add);
    }
    const TICKET: &str = "[A-Z][A-Z0-9]{1,9}-[0-9]{1,6}";
    let args = ["grep", "-I", "-o", "-w", "-z", "-E", TICKET, "HEAD", "--", ".", ":(exclude).openidea"];
    if let Ok(found) = git::run(root, &args) {
        let mut files: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
        for line in found.stdout.lines() {
            let Some((file, ticket)) = line.split_once('\0') else { continue };
            let Some((prefix, _)) = ticket.rsplit_once('-') else { continue };
            files.entry(prefix).or_default().insert(file);
        }
        files.iter().filter(|(_, files)| files.len() >= 3).for_each(|(prefix, _)| add(prefix));
    }
    if let Some(text) = ["README.md", "Readme.md", "readme.md", "README"].iter().find_map(|file| committed(file)) {
        for link in text.split("https://").skip(1) {
            repository_of(link).into_iter().flat_map(|(owner, name)| [owner, name]).for_each(&mut add);
        }
    }
    out
}

/// Owner and name in an address of a public host of repositories.
fn repository_of(text: &str) -> Option<(&str, &str)> {
    let at = ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"]
        .iter()
        .find_map(|host| Some(text.find(host)? + host.len()))?;
    let mut parts =
        text[at..].strip_prefix(['/', ':'])?.split(|c: char| !(c.is_ascii_alphanumeric() || "-_.".contains(c)));
    let (owner, name) = (parts.next()?, parts.next()?);
    let name = name.strip_suffix(".git").unwrap_or(name).trim_end_matches('.');
    (!owner.is_empty() && !name.is_empty()).then_some((owner, name))
}

// ---------------------------------------------------------------------------------------------
// Tokens

fn kind_of_token(name: &str, value: &str) -> Option<DesignKind> {
    let (n, v) = (name.to_ascii_lowercase(), value.trim().to_ascii_lowercase());
    let colour =
        v.starts_with('#') && matches!(v.len(), 4 | 5 | 7 | 9) && v[1..].bytes().all(|b| b.is_ascii_hexdigit())
            || ["rgb(", "rgba(", "hsl(", "hsla(", "oklch(", "oklab(", "lab(", "lch(", "color("]
                .iter()
                .any(|f| v.starts_with(f));
    if colour {
        return Some(DesignKind::Colour);
    }
    if ["font", "text", "type", "line-height", "leading"].iter().any(|w| n.contains(w)) {
        return Some(DesignKind::Type);
    }
    let length = ["px", "rem", "em"].iter().any(|u| v.strip_suffix(u).is_some_and(|x| x.trim().parse::<f64>().is_ok()));
    let place = ["space", "spacing", "gap", "radius", "size", "inset", "pad"].iter().any(|w| n.contains(w));
    (length && place).then_some(DesignKind::Spacing)
}

/// The value itself where `value` only names another token.
fn real<'a>(mut value: &'a str, known: &BTreeMap<&str, &'a str>) -> &'a str {
    for _ in 0..8 {
        let Some(inner) = value.strip_prefix("var(--").and_then(|v| v.strip_suffix(')')) else { break };
        match known.get(inner.split(',').next().unwrap_or(inner).trim()) {
            Some(next) => value = next,
            None => break,
        }
    }
    value
}

/// The first value of every custom property; later ones belong to other themes.
fn css_tokens(css: &str) -> Vec<Token> {
    let mut clean = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(at) = rest.find("/*") {
        clean.push_str(&rest[..at]);
        rest = rest[at + 2..].find("*/").map_or("", |end| &rest[at + 2 + end + 2..]);
    }
    clean.push_str(rest);
    let mut values: Vec<(&str, &str)> = Vec::new();
    for part in clean.split([';', '{', '}']) {
        let Some((name, value)) = part.trim().split_once(':') else { continue };
        let (name, value) = (name.trim(), value.trim());
        if let Some(name) = name.strip_prefix("--")
            && !name.is_empty()
            && !value.is_empty()
            && value.len() <= 300
            && !values.iter().any(|(n, _)| *n == name)
        {
            values.push((name, value));
        }
    }
    let known: BTreeMap<&str, &str> = values.iter().copied().collect();
    values
        .iter()
        .filter_map(|(name, value)| {
            let value = real(value, &known).to_owned();
            Some(Token { kind: kind_of_token(name, &value)?, name: (*name).to_owned(), value })
        })
        .collect()
}

/// Exported design tokens: `{ "colour": { "brand": { "$value": "#345" } } }`, also without `$`.
fn json_tokens(value: &Value, name: &str, out: &mut Vec<Token>) {
    let Some(map) = value.as_object() else { return };
    if out.len() >= MOST_TOKENS {
        return;
    }
    if let Some(v) = map.get("$value").or_else(|| map.get("value")).filter(|v| v.is_string() || v.is_number()) {
        let v = v.as_str().map_or_else(|| v.to_string(), str::to_owned);
        let said = map.get("$type").or_else(|| map.get("type")).and_then(Value::as_str).unwrap_or_default();
        let kind = kind_of_token(&format!("{said}-{name}"), &v);
        if let Some(kind) = kind.filter(|_| v.len() <= 300) {
            out.push(Token { kind, name: name.to_owned(), value: v });
        }
        return;
    }
    for (key, inner) in map.iter().filter(|(k, _)| !k.starts_with('$')) {
        json_tokens(inner, &if name.is_empty() { key.clone() } else { format!("{name}-{key}") }, out);
    }
}

fn tokens(path: &str, text: &str) -> Vec<Token> {
    let mut out = match ext(path).as_str() {
        "json" => {
            let mut out = Vec::new();
            if let Ok(value) = serde_json::from_str(text) {
                json_tokens(&value, "", &mut out);
            }
            out
        }
        _ => css_tokens(text),
    };
    // A value that looks like a secret is no design.
    out.retain(|t| scrub(&t.value) == t.value);
    out
}

/// A picture of a token file: its colours, type and distances.
fn swatches(tokens: &[Token]) -> String {
    let mut body = String::from(
        "<div class=\"swatches\"><style>.swatches{font:13px system-ui;padding:24px;display:grid;grid-template-columns:repeat(4,1fr);gap:16px}i{display:block;height:48px;border:1px solid #8884;border-radius:6px;margin-bottom:6px}small{opacity:.7}</style>",
    );
    for t in tokens.iter().take(MOST_TOKENS) {
        // Only a plain value may stand in a style.
        let safe = !t.value.contains(['"', '<', '>', ';', '{', '}', '\\']);
        let swatch = if t.kind == DesignKind::Colour && safe {
            format!("<i style=\"background:{}\"></i>", t.value)
        } else {
            String::new()
        };
        let _ = write!(body, "<div>{swatch}<b>{}</b><br><small>{}</small></div>", escape(&t.name), escape(&t.value));
    }
    body.push_str("</div>");
    body
}

// ---------------------------------------------------------------------------------------------
// Pictures and pages

struct Drawn {
    html: String,
    width: u32,
    height: u32,
}

/// Draws a picture or page file, or says why it can't be shown.
fn draw(root: &Path, path: &str) -> Result<Drawn, String> {
    let full = root.join(path);
    let size = std::fs::metadata(&full).map_err(|e| format!("{path}: {e}"))?.len();
    if size > MOST_FILE {
        return Err(format!("{path} is larger than {} MB", MOST_FILE >> 20));
    }
    let bytes = std::fs::read(&full).map_err(|e| format!("{path}: {e}"))?;
    match ext(path).as_str() {
        "html" | "htm" => {
            let html = fragment(&String::from_utf8_lossy(&bytes)).map_err(|e| format!("{path}: {}", e.message))?;
            if html.len() > MOST_DRAWING {
                return Err(format!("{path} is larger than {} KB", MOST_DRAWING >> 10));
            }
            Ok(Drawn { html, width: 1280, height: 800 })
        }
        "svg" => {
            let (width, height) = svg_size(&String::from_utf8_lossy(&bytes)).unwrap_or((240, 240));
            Ok(Drawn { html: picture(path, "image/svg+xml", &bytes)?, width, height })
        }
        _ => {
            let mut reader = image::ImageReader::new(std::io::Cursor::new(&bytes))
                .with_guessed_format()
                .map_err(|e| format!("{path}: {e}"))?;
            let mut limits = image::Limits::default();
            limits.max_alloc = Some(256 << 20);
            reader.limits(limits);
            let mime = reader.format().map(|f| f.to_mime_type()).ok_or_else(|| format!("{path} is not a picture"))?;
            let decoded = reader.decode().map_err(|e| format!("{path} can't be read: {e}"))?;
            let (width, height) = (decoded.width(), decoded.height());
            if width <= WIDEST && bytes.len() * 4 / 3 < MOST_DRAWING - 4096 {
                return Ok(Drawn { html: picture(path, mime, &bytes)?, width, height });
            }
            for widest in [WIDEST, 1000, 600] {
                let small = decoded.thumbnail(widest.min(width), u32::MAX);
                let mut out = std::io::Cursor::new(Vec::new());
                small.write_to(&mut out, image::ImageFormat::Png).map_err(|e| format!("{path}: {e}"))?;
                if let Ok(html) = picture(path, "image/png", out.get_ref()) {
                    return Ok(Drawn { html, width: small.width(), height: small.height() });
                }
            }
            Err(format!("{path} is too large to keep"))
        }
    }
}

/// As an image: a drawing in it can run no script and load nothing.
fn picture(path: &str, mime: &str, bytes: &[u8]) -> Result<String, String> {
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    let html = format!(
        "<div><img alt=\"{}\" style=\"display:block;width:100%\" src=\"data:{mime};base64,{data}\"></div>",
        escape(&name_of(path))
    );
    if html.len() > MOST_DRAWING - 1024 { Err(format!("{path} is too large to keep")) } else { Ok(html) }
}

fn svg_size(svg: &str) -> Option<(u32, u32)> {
    let tag = &svg[svg.find("<svg")?..];
    let tag = &tag[..tag.find('>')?];
    let attribute = |name: &str| {
        let at = tag.find(&format!(" {name}="))? + name.len() + 2;
        let quote = tag[at..].chars().next().filter(|c| matches!(c, '"' | '\''))?;
        tag[at + 1..].split(quote).next()
    };
    let number =
        |text: &str| text.trim().trim_end_matches("px").parse::<f64>().ok().filter(|n| *n >= 1.0 && *n <= 4000.0);
    let both = |w: f64, h: f64| Some((w.round() as u32, h.round() as u32));
    if let (Some(w), Some(h)) = (attribute("width").and_then(number), attribute("height").and_then(number)) {
        return both(w, h);
    }
    let sides: Vec<f64> = attribute("viewBox")?.split([' ', ',']).filter_map(|n| n.parse().ok()).collect();
    match sides.as_slice() {
        [_, _, w, h] if *w >= 1.0 && *h >= 1.0 && *w <= 4000.0 && *h <= 4000.0 => both(*w, *h),
        _ => None,
    }
}

// ---------------------------------------------------------------------------------------------

fn entry(kind: DesignKind, name: String, path: &str) -> GatheredEntry {
    GatheredEntry { kind, name, value: None, drawing: None, width: None, height: None, path: path.into(), entry: None }
}

/// The entry of something that is shown, with its drawing in `drawings`.
fn drawn(drawings: &Drawings, kind: DesignKind, path: &str, d: &Drawn) -> Result<GatheredEntry, String> {
    let refused = |e: ide_core::IdeError| format!("{path}: {}", e.message);
    let html = ide_design::tidy(&d.html).map_err(refused)?;
    if html.len() > MOST_DRAWING {
        return Err(format!("{path} is too large to keep"));
    }
    let digest = drawings.put(&html).map_err(refused)?;
    Ok(GatheredEntry {
        drawing: Some(GatheredDrawing { digest, bytes: html.len() as u32 }),
        width: Some(d.width),
        height: Some(d.height),
        ..entry(kind, name_of(path), path)
    })
}

fn token(t: Token, path: &str) -> GatheredEntry {
    GatheredEntry { value: Some(t.value), ..entry(t.kind, t.name, path) }
}

/// A component's name, when `path` is the file of one.
fn component(path: &str) -> Option<&str> {
    let in_place = path.split('/').rev().skip(1).any(|p| matches!(p, "components" | "ui" | "widgets"));
    let (stem, ext) = path.rsplit('/').next()?.rsplit_once('.')?;
    let known = matches!(ext, "tsx" | "jsx" | "vue" | "svelte" | "swift" | "kt" | "dart");
    let dir = path.rsplit('/').nth(1)?;
    let stem = if stem == "index" { dir } else { stem };
    (in_place && known && !is_test(path) && stem.starts_with(|c: char| c.is_ascii_uppercase())).then_some(stem)
}

/// Whether a design tool wrote it, or it is in a folder one of them keeps: its boards are templates and no
/// screens. `boards` are the folders that have a `canvas.json`.
fn is_board(path: &str, boards: &BTreeSet<&str>) -> bool {
    let folders = path.match_indices('/').map(|(at, _)| &path[..at]);
    path.to_ascii_lowercase().ends_with(".dc.html")
        || boards.contains("")
        || folders.into_iter().any(|folder| boards.contains(folder))
}

/// What the whole project has. Everything left out is said.
pub(super) fn project(root: &Path, drawings: &Drawings, cancel: &CancellationToken) -> IdeResult<Gathered> {
    let listing = files::list(root, cancel)?;
    let mut out = Gathered::default();
    let of_boards = listing.paths.iter().filter_map(|p| match p.rsplit_once('/') {
        Some((folder, "canvas.json")) => Some(folder),
        None if p == "canvas.json" => Some(""),
        _ => None,
    });
    let boards: BTreeSet<&str> = of_boards.collect();
    let is_ours = |p: &str| !is_secret_file(p) && !is_test(p) && !p.starts_with(super::FOLDER) && !is_board(p, &boards);
    let mut paths: Vec<&String> = listing.paths.iter().filter(|p| is_ours(p)).collect();
    // The project's own design is near its top, and a token file says so in its name.
    let is_token_file = |p: &str| {
        let name = p.rsplit('/').next().unwrap_or(p).to_ascii_lowercase();
        ["token", "theme", "variables", "colors", "colours"].iter().any(|w| name.contains(w))
    };
    paths.sort_by_key(|p| (!is_token_file(p), p.matches('/').count(), (*p).clone()));

    let (mut found, mut screens, mut assets, mut components) = (Vec::new(), 0, 0, 0);
    let (mut more_screens, mut more_assets, mut more_components, mut more_tokens) = (0, 0, 0, 0);
    for path in paths {
        if cancel.is_cancelled() {
            return Err(ide_core::IdeError::cancelled());
        }
        let ext = ext(path);
        if CLOSED.contains(&ext.as_str()) {
            out.skipped.push(format!("{path} can't be read here. Export its screens as PNG, SVG or HTML and add them"));
        } else if matches!(ext.as_str(), "css" | "scss" | "less") || ext == "json" && is_token_file(path) {
            for t in files::text(root, path).map(|text| tokens(path, &text)).unwrap_or_default() {
                if found.contains(&t.name) {
                    continue;
                }
                if found.len() >= MOST_TOKENS {
                    more_tokens += 1;
                    continue;
                }
                found.push(t.name.clone());
                out.entries.push(token(t, path));
            }
        } else if let Some(name) = component(path) {
            if components >= MOST_COMPONENTS {
                more_components += 1;
                continue;
            }
            components += 1;
            out.entries.push(entry(DesignKind::Component, name.into(), path));
        } else if let Some(kind) = kind_of(path).filter(|k| matches!(k, DesignKind::Screen | DesignKind::Asset)) {
            let (count, most, more) = match kind {
                DesignKind::Screen if of_design(path) => (&mut screens, MOST_SCREENS, &mut more_screens),
                DesignKind::Asset => (&mut assets, MOST_ASSETS, &mut more_assets),
                _ => continue,
            };
            if *count >= most {
                *more += 1;
                continue;
            }
            match draw(root, path).and_then(|d| drawn(drawings, kind, path, &d)) {
                Ok(entry) => {
                    *count += 1;
                    out.entries.push(entry);
                }
                Err(why) => out.skipped.push(format!("Left out: {why}")),
            }
        }
    }
    for (count, what) in
        [(more_tokens, "tokens"), (more_components, "components"), (more_screens, "screens"), (more_assets, "assets")]
    {
        if count > 0 {
            out.skipped.push(format!("Left out: {count} more {what}. Add the ones that matter by hand"));
        }
    }
    if listing.cut {
        out.skipped.push("The project has more files than are read here".into());
    }
    Ok(out)
}

/// Reads added files (entry id and path); the second part says why some can't be shown.
pub(super) fn added(
    root: &Path,
    drawings: &Drawings,
    wanted: &[(String, String)],
) -> (Gathered, Vec<(String, String)>) {
    let mut out = Gathered::default();
    let mut failed = Vec::new();
    let real_root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    for (id, path) in wanted {
        let inside = root.join(path).canonicalize().is_ok_and(|p| p.starts_with(&real_root) && p.is_file());
        if !inside {
            failed.push((id.clone(), format!("{path} is not a file of this project")));
            continue;
        }
        if is_secret_file(path) {
            failed.push((id.clone(), format!("{path} may hold secrets, so it was not read")));
            continue;
        }
        if matches!(ext(path).as_str(), "css" | "json") {
            let list = files::text(root, path).map(|text| tokens(path, &text)).unwrap_or_default();
            if list.is_empty() {
                failed.push((id.clone(), format!("No colours, type or spacing were found in {path}")));
                continue;
            }
            let height = 120 + 90 * (list.len() as u32).div_ceil(4);
            match drawn(drawings, DesignKind::Colour, path, &Drawn { html: swatches(&list), width: 720, height }) {
                Ok(shown) => out.entries.push(GatheredEntry { entry: Some(id.clone()), ..shown }),
                Err(why) => {
                    failed.push((id.clone(), why));
                    continue;
                }
            }
            out.entries.extend(list.into_iter().take(MOST_TOKENS).map(|t| token(t, path)));
            continue;
        }
        match kind_of(path)
            .ok_or_else(|| format!("{path} can't be shown"))
            .and_then(|kind| drawn(drawings, kind, path, &draw(root, path)?))
        {
            Ok(shown) => out.entries.push(GatheredEntry { entry: Some(id.clone()), ..shown }),
            Err(why) => failed.push((id.clone(), why)),
        }
    }
    (out, failed)
}
