//! Reads what the project already has of a design: tokens, components, screens and pictures.

use crate::factory::discovery::files;
use base64::Engine as _;
use ide_core::{CancellationToken, IdeResult};
use ide_factory::DesignKind;
use ide_factory::design::{Gathered, GatheredEntry, MOST_HTML, kind_of, name_of};
use ide_factory::setup::{is_secret_file, scrub};
use serde_json::Value;
use std::collections::BTreeMap;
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

/// A page that can show itself and load nothing.
fn closed_page(body: &str) -> String {
    format!(
        "<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'\">{body}"
    )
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
        "<style>body{font:13px system-ui;margin:24px;display:grid;grid-template-columns:repeat(4,1fr);gap:16px}i{display:block;height:48px;border:1px solid #8884;border-radius:6px;margin-bottom:6px}small{opacity:.7}</style>",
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
    closed_page(&body)
}

// ---------------------------------------------------------------------------------------------
// Pictures and pages

/// Without the tags that could send the page elsewhere.
fn without_http_equiv(html: &str) -> String {
    const NAME: &str = "http-equiv";
    // ASCII only, so the places stay the same.
    let lower = html.to_ascii_lowercase();
    let mut out = String::with_capacity(html.len());
    let mut from = 0;
    while let Some(at) = lower[from..].find(NAME).map(|at| at + from) {
        out.push_str(&html[from..at]);
        out.push_str("data-was");
        from = at + NAME.len();
    }
    out.push_str(&html[from..]);
    out
}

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
            let html = String::from_utf8_lossy(&bytes);
            let page = closed_page(&without_http_equiv(&html));
            if page.len() > MOST_HTML {
                return Err(format!("{path} is larger than {} MB", MOST_HTML >> 20));
            }
            Ok(Drawn { html: page, width: 1280, height: 800 })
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
            if width <= WIDEST && bytes.len() * 4 / 3 < MOST_HTML - 4096 {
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
    let body = format!(
        "<style>body{{margin:0}}img{{display:block;width:100%}}</style><img alt=\"{}\" src=\"data:{mime};base64,{data}\">",
        escape(&name_of(path))
    );
    let page = closed_page(&body);
    if page.len() > MOST_HTML { Err(format!("{path} is too large to keep")) } else { Ok(page) }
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
    GatheredEntry { kind, name, value: None, html: None, width: None, height: None, path: path.into(), entry: None }
}

fn drawn(kind: DesignKind, path: &str, d: Drawn) -> GatheredEntry {
    GatheredEntry {
        html: Some(d.html),
        width: Some(d.width),
        height: Some(d.height),
        ..entry(kind, name_of(path), path)
    }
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

/// What the whole project has. Everything left out is said.
pub(super) fn project(root: &Path, cancel: &CancellationToken) -> IdeResult<Gathered> {
    let listing = files::list(root, cancel)?;
    let mut out = Gathered::default();
    let mut paths: Vec<&String> = listing.paths.iter().filter(|p| !is_secret_file(p) && !is_test(p)).collect();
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
            match draw(root, path) {
                Ok(d) => {
                    *count += 1;
                    out.entries.push(drawn(kind, path, d));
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
pub(super) fn added(root: &Path, wanted: &[(String, String)]) -> (Gathered, Vec<(String, String)>) {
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
            let html = swatches(&list);
            out.entries.push(GatheredEntry {
                html: Some(html),
                width: Some(720),
                height: Some(120 + 90 * (list.len() as u32).div_ceil(4)),
                entry: Some(id.clone()),
                ..entry(DesignKind::Colour, name_of(path), path)
            });
            out.entries.extend(list.into_iter().take(MOST_TOKENS).map(|t| token(t, path)));
            continue;
        }
        match kind_of(path)
            .ok_or_else(|| format!("{path} can't be shown"))
            .and_then(|kind| Ok((kind, draw(root, path)?)))
        {
            Ok((kind, d)) => out.entries.push(GatheredEntry { entry: Some(id.clone()), ..drawn(kind, path, d) }),
            Err(why) => failed.push((id.clone(), why)),
        }
    }
    (out, failed)
}
