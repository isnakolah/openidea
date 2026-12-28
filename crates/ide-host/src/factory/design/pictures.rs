//! The Tester's pictures and logs as the Built side of a project no browser can draw.
//!
//! A picture shows a candidate, so it waits in the record until that one has landed and is dropped with it.

use super::proof::Held;
use super::sync::{desk, look, look_now};
use super::{FOLDER, PictureAsk};
use crate::factory::runner::Running;
use crate::ops::blocking;
use base64::Engine as _;
use ide_agent::AgentTaskFactory;
use ide_core::{IdeError, IdeResult};
use ide_design::{MOST_DRAWING, Shared, compose};
use ide_factory::design as engine;
use ide_factory::{
    DesignBook, DesignBuiltFrame, DesignDifference, DesignFrame, DesignPage, DesignPicture, DesignShelf,
    DifferenceKind, Drawings, Factory, FactoryPaths, secrets,
};
use image::GenericImageView;
use serde_json::json;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

/// The widest a picture is shown, in the drawing's own pixels.
const WIDEST: f64 = 1600.0;
/// Lines of a log.
const MOST_LINES: usize = 200;
/// A channel may be off by this much: two runs never draw an edge quite alike.
const ALIKE: u8 = 8;
const LOG_WIDTH: f64 = 800.0;
const LOG_LINE: f64 = 18.0;

fn decode(bytes: &[u8]) -> IdeResult<image::DynamicImage> {
    let unread = |e: &dyn std::fmt::Display| IdeError::invalid(format!("The picture can't be read: {e}"));
    let mut reader =
        image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().map_err(|e| unread(&e))?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(256 << 20);
    reader.limits(limits);
    reader.decode().map_err(|e| unread(&e))
}

/// What two pictures of one screen differ in; `None` when nobody would see it.
pub(super) fn difference(was: &[u8], now: &[u8]) -> IdeResult<Option<String>> {
    if was == now {
        return Ok(None);
    }
    let (was, now) = (decode(was)?, decode(now)?);
    let ((w, h), (nw, nh)) = (was.dimensions(), now.dimensions());
    if (w, h) != (nw, nh) {
        return Ok(Some(format!("another size, {w}×{h} → {nw}×{nh}")));
    }
    let (was, now) = (was.to_rgba8(), now.to_rgba8());
    let is_off = |a: &image::Rgba<u8>, b: &image::Rgba<u8>| a.0.iter().zip(b.0).any(|(a, b)| a.abs_diff(b) > ALIKE);
    let off = was.pixels().zip(now.pixels()).filter(|(a, b)| is_off(a, b)).count();
    let share = off as f64 * 100.0 / (f64::from(w) * f64::from(h)).max(1.0);
    Ok(match off {
        0 => None,
        _ if share < 0.1 => Some("less than 0.1% of the picture".into()),
        _ => Some(format!("{share:.1}% of the picture")),
    })
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// `text` without the colours and moves of a terminal.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            if c == '\n' || c == '\t' || !c.is_control() {
                out.push(c);
            }
            continue;
        }
        match chars.next() {
            Some('[') => while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {},
            // A title or a link, up to the bell or the next escape.
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' || c == '\u{1b}' && chars.next_if_eq(&'\\').is_some() {
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// A proof as a drawing, and its size.
struct Drawn {
    html: String,
    width: f64,
    height: f64,
    /// Name and content of its picture.
    picture: Option<(String, Vec<u8>)>,
}

fn drawn(title: &str, mime: &str, bytes: &[u8]) -> IdeResult<Drawn> {
    if !mime.starts_with("image/") {
        let text = plain(&secrets::mask(&String::from_utf8_lossy(bytes)));
        let all: Vec<&str> = text.lines().map(str::trim_end).collect();
        let mut lines: Vec<String> = all.iter().take(MOST_LINES).map(|line| escape(line)).collect();
        if all.len() > MOST_LINES {
            lines.push(format!("… {} more lines", all.len() - MOST_LINES));
        }
        let height = (lines.len() as f64 * LOG_LINE).max(LOG_LINE);
        let html = format!("<div><pre>{}</pre></div>", lines.join("\n"));
        return Ok(Drawn { html, width: LOG_WIDTH, height, picture: None });
    }
    let (w, h) = decode(bytes)?.dimensions();
    let scale = (WIDEST / f64::from(w.max(1))).min(1.0);
    let (width, height) = ((f64::from(w) * scale).round(), (f64::from(h) * scale).round().max(1.0));
    let name = ide_design::digest(bytes);
    let html = format!(
        "<div style=\"height: {height}px; width: {width}px\"><img alt=\"{}\" src=\"{name}\" \
         style=\"height: 100%; width: 100%\"></div>",
        escape(title)
    );
    Ok(Drawn { html, width, height, picture: Some((name, bytes.to_vec())) })
}

/// Records a proof as what a screen of the design looks like in the seat's candidate.
pub(super) async fn keep(running: &Arc<Running>, seat: &AgentTaskFactory, ask: PictureAsk) -> IdeResult<String> {
    let factory = &running.factory;
    let task = seat.task.ok_or_else(|| IdeError::invalid("A picture belongs to a task, and you have none."))?;
    let built = factory.read(|s| s.tasks.get(&task).and_then(|t| t.card.candidate.clone())).await?;
    let candidate = seat.candidate.clone().or(built);
    let candidate = candidate.ok_or_else(|| IdeError::invalid(format!("#{task} has no candidate to show yet.")))?;
    let (bytes, mime) = proof(factory, &ask.picture).await?;
    // One that can't be drawn is said now, not after the landing.
    let title = ask.title.clone();
    blocking(move || drawn(&title, &mime, &bytes).map(drop)).await?;
    let said = format!("{}/{}: kept. It goes on Built when candidate {candidate} lands.", ask.screen, ask.state);
    let PictureAsk { screen, state, title, picture } = ask;
    let picture = DesignPicture { screen, state, title, proof: picture, task, candidate };
    factory.record(|c| engine::keep_picture(c, picture)).await?;
    Ok(said)
}

async fn proof(factory: &Factory, digest: &str) -> IdeResult<(Vec<u8>, String)> {
    let gone = || IdeError::not_found(format!("The proof {digest} is not kept any more"));
    let info = factory.proof_info(digest).await?.ok_or_else(gone)?;
    let path = factory.proof_path(digest).ok_or_else(gone)?;
    let bytes = blocking(move || Ok(std::fs::read(path).ok())).await?.ok_or_else(gone)?;
    Ok((bytes, info.mime))
}

/// Puts the pictures of what has landed on the Built shelf, and forgets those of what never will.
pub(super) async fn land(running: &Arc<Running>) -> IdeResult<()> {
    settle(&running.factory, &running.paths()).await
}

pub(super) async fn settle(factory: &Factory, paths: &FactoryPaths) -> IdeResult<()> {
    let desk = desk(paths);
    let mut memory = desk.work.lock().await;
    // Read with the desk held: two who look at once take a picture once.
    let (landed, gone) = factory.read(engine::settled_pictures).await?;
    if landed.is_empty() && gone.is_empty() {
        return Ok(());
    }
    if !landed.is_empty() {
        look_now(factory, paths, &mut memory).await?;
        let mut files = Vec::new();
        let mut notes = Vec::new();
        for picture in &landed {
            match proof(factory, &picture.proof).await {
                Ok((bytes, mime)) => files.push((picture.clone(), bytes, mime)),
                Err(e) => notes.push(format!("{}: {}", picture.screen, e.message)),
            }
        }
        let root = paths.root.clone();
        notes.extend(blocking(move || put(&root, &files)).await?);
        if !notes.is_empty() {
            factory
                .record(|c| {
                    notes.into_iter().for_each(|line| engine::note(c, line));
                    Ok(())
                })
                .await?;
        }
        look(factory, paths, &mut memory, None).await?;
    }
    factory
        .record(|c| {
            engine::forget_pictures(c.state, &landed);
            engine::forget_pictures(c.state, &gone);
            Ok(())
        })
        .await
}

/// Takes them into the book like a capture. A frame keeps its other states. Answers what was not taken.
fn put(root: &Path, all: &[(DesignPicture, Vec<u8>, String)]) -> IdeResult<Vec<String>> {
    let book = ide_design::read(root)?.map_or_else(DesignBook::default, |read| read.book);
    let temp = tempfile::tempdir()?;
    let mut notes = Vec::new();
    let mut pictures = Vec::new();
    let mut pages: BTreeMap<&str, String> = BTreeMap::new();
    // Id, title and states of each frame, with its size.
    let mut frames: BTreeMap<&str, DesignFrame> = BTreeMap::new();
    let mut of: BTreeMap<String, String> = BTreeMap::new();
    for (i, (p, bytes, mime)) in all.iter().enumerate() {
        let drawn = match drawn(&p.title, mime, bytes) {
            Ok(drawn) => drawn,
            Err(e) => {
                notes.push(format!("{}: {}", p.screen, e.message));
                continue;
            }
        };
        let page = p.screen.split('/').next().unwrap_or_default();
        let known = book.pages.iter().find(|k| k.id == page && k.shelf == DesignShelf::Built);
        pages.insert(page, known.map_or_else(|| p.title.clone(), |k| k.title.clone()));
        let there = known.and_then(|_| book.frames.iter().find(|f| f.id == p.screen));
        let frame = frames.entry(&p.screen).or_insert_with(|| {
            there.cloned().unwrap_or_else(|| DesignFrame {
                id: p.screen.clone(),
                title: p.title.clone(),
                width: drawn.width,
                height: drawn.height,
                ..DesignFrame::default()
            })
        });
        let state = ide_factory::DesignFrameState {
            id: p.state.clone(),
            title: p.title.clone(),
            width: Some(drawn.width),
            height: Some(drawn.height),
            ..Default::default()
        };
        match frame.states.iter_mut().find(|s| s.id == p.state) {
            // Its title is the page's; the picture may be called after the whole screen.
            Some(s) => (s.width, s.height) = (state.width, state.height),
            None => frame.states.push(state),
        }
        let file = format!("picture-{i}.html");
        std::fs::write(temp.path().join(&file), &drawn.html)?;
        of.insert(format!("{}/{}", p.screen, p.state), file);
        if let Some((name, bytes)) = drawn.picture {
            let file = format!("picture-{i}");
            std::fs::write(temp.path().join(&file), bytes)?;
            pictures.push(json!({ "name": name, "file": file }));
        }
    }
    let mut out = Vec::new();
    for (i, frame) in frames.values().enumerate() {
        let mut states = Vec::new();
        for (j, s) in frame.states.iter().enumerate() {
            let spot = format!("{}/{}", frame.id, s.id);
            let file = match of.get(&spot) {
                Some(file) => file.clone(),
                None => {
                    // It stays as it is, and the drop names every state a frame has.
                    let Some(html) = ide_design::drawing(root, &spot.parse()?).ok() else { continue };
                    let file = format!("there-{i}-{j}.html");
                    std::fs::write(temp.path().join(&file), html)?;
                    file
                }
            };
            states.push(json!({ "id": s.id, "title": s.title, "width": s.width, "height": s.height, "file": file }));
        }
        out.push(json!({
            "id": frame.id, "title": frame.title, "caption": frame.caption, "row": frame.row,
            "width": frame.width, "height": frame.height, "entry": frame.entry, "states": states,
        }));
    }
    if out.is_empty() {
        return Ok(notes);
    }
    let group = |id: &str| {
        let group = book.pages.iter().find(|p| p.id == id && p.shelf == DesignShelf::Built)?.group.clone()?;
        let title = book.groups.iter().find(|g| g.id == group)?.title.clone();
        Some(json!({ "id": group, "title": title }))
    };
    let pages: Vec<_> = pages
        .iter()
        .map(|(id, title)| json!({ "id": id, "title": title, "ownStyles": true, "group": group(id) }))
        .collect();
    let drop = json!({ "full": false, "pages": pages, "frames": out, "pictures": pictures });
    std::fs::write(temp.path().join("drop.json"), drop.to_string())?;
    let only: Vec<String> = frames.keys().map(|id| (*id).to_owned()).collect();
    let taken = ide_design::take(root, temp.path(), DesignShelf::Built, Some(&only))?;
    for f in &taken.refused {
        let spot = of.iter().find(|(_, file)| **file == f.path).map_or("A picture", |(spot, _)| spot.as_str());
        notes.push(format!("{spot} was left out: {}", f.text));
    }
    Ok(notes)
}

/// Holds the Tester's pictures of a task beside the design. Two pictures are compared by their pixels, two
/// logs by their text. A drawing beside a picture is only shown: what differs there somebody has to say.
pub(super) fn held(
    root: &Path,
    drawings: &Drawings,
    page: &DesignPage,
    frames: &[DesignFrame],
    pictures: &[(DesignPicture, Vec<u8>, String)],
) -> IdeResult<Held> {
    let mut out = Held::default();
    let shared = Shared::read(root)?;
    let own = DesignPage { shelf: DesignShelf::Built, own_styles: true, ..page.clone() };
    for frame in frames {
        for state in &frame.states {
            let spot = format!("{}/{}", frame.id, state.id);
            let screen = frame.screen();
            let shown = pictures.iter().find(|(p, ..)| p.screen == screen && p.state == state.id);
            let Some((p, bytes, mime)) = shown else {
                out.missing.push(spot);
                continue;
            };
            let built = drawn(&p.title, mime, bytes)?;
            let designed =
                ide_design::files::drawing_file(root, &super::merge::drawing_of(&page.id, frame.name(), &state.id))?;
            let designed = designed.unwrap_or_default();
            let said = match picture_in(&designed) {
                Some(name) if built.picture.is_some() => {
                    let was = std::fs::read(root.join(FOLDER).join("pictures").join(name))?;
                    Some(difference(&was, bytes)?.into_iter().map(|now| picture_differs(&p.title, now)).collect())
                }
                None if built.picture.is_none() && is_log(&designed) => {
                    let html = ide_design::tidy(&built.html)?;
                    Some(ide_design::compare(&designed, &html, "", &shared.sheets)?.differences)
                }
                _ => None,
            };
            let html = match &built.picture {
                Some((name, bytes)) => {
                    let shown = format!("src=\"{}\"", data(mime, bytes)?);
                    built.html.replace(&format!("src=\"{name}\""), &shown)
                }
                None => built.html.clone(),
            };
            let document = drawings.put(&compose(root, &shared, &own, &html, (built.width, built.height))?)?;
            match &said {
                None => out.told.push_str(&format!("{spot}: a picture. Say what differs.\n")),
                Some(all) if all.is_empty() => out.told.push_str(&format!("{spot}: as designed.\n")),
                Some(all) => {
                    let now = all.iter().map(|d: &DesignDifference| d.now.as_deref().unwrap_or("nothing"));
                    out.told.push_str(&format!("{spot}: {}\n", now.collect::<Vec<_>>().join(", ")));
                }
            }
            out.unsaid |= said.is_none();
            out.frames.push(DesignBuiltFrame {
                frame: frame.id.clone(),
                state: state.id.clone(),
                document: Some(document),
                differences: said.unwrap_or_default(),
            });
        }
    }
    Ok(out)
}

fn picture_differs(title: &str, now: String) -> DesignDifference {
    DesignDifference { kind: DifferenceKind::Picture, at: title.to_owned(), was: None, now: Some(now) }
}

/// Small enough for the drawing it stands in.
fn data(mime: &str, bytes: &[u8]) -> IdeResult<String> {
    let encoded = |mime: &str, bytes: &[u8]| {
        format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
    };
    let most = MOST_DRAWING * 3 / 4 - 4096;
    if bytes.len() <= most {
        return Ok(encoded(mime, bytes));
    }
    let whole = decode(bytes)?;
    for widest in [1600, 1000, 600, 300] {
        let mut out = std::io::Cursor::new(Vec::new());
        let small = whole.thumbnail(widest.min(whole.width()), u32::MAX);
        small.write_to(&mut out, image::ImageFormat::Png).map_err(|e| IdeError::invalid(e.to_string()))?;
        if out.get_ref().len() <= most {
            return Ok(encoded("image/png", out.get_ref()));
        }
    }
    Err(IdeError::invalid("The picture is too large to be shown"))
}

/// The one picture a drawing is, when nothing else is on it.
fn picture_in(html: &str) -> Option<&str> {
    let is_alone = html.matches("<img").count() == 1 && html.matches('<').count() == 3;
    let from = html.find("src=\"book:pictures/").filter(|_| is_alone)? + "src=\"book:pictures/".len();
    let name = &html[from..from + html[from..].find('"')?];
    (!name.contains(['/', '\\']) && !name.starts_with('.')).then_some(name)
}

fn is_log(html: &str) -> bool {
    html.matches("<pre").count() == 1 && html.matches('<').count() == 4
}

/// What the record keeps of a task's candidate, with the content.
pub(super) async fn of_task(
    factory: &Factory,
    task: u32,
    candidate: Option<&str>,
) -> IdeResult<Vec<(DesignPicture, Vec<u8>, String)>> {
    let kept = factory.read(|s| s.design_local.pictures.clone()).await?;
    let mut out = Vec::new();
    for p in kept.into_iter().filter(|p| p.task == task && candidate.is_none_or(|c| c == p.candidate)) {
        let (bytes, mime) = proof(factory, &p.proof).await?;
        out.push((p, bytes, mime));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn png(width: u32, height: u32, spots: &[(u32, u32, [u8; 4])]) -> Vec<u8> {
        let mut image = image::RgbaImage::from_pixel(width, height, image::Rgba([200, 200, 200, 255]));
        for (x, y, colour) in spots {
            image.put_pixel(*x, *y, image::Rgba(*colour));
        }
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::from(image).write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn pictures_differ_by_what_is_seen() {
        let was = png(10, 10, &[]);
        let differs = |now: &[u8]| difference(&was, now).unwrap();
        assert_eq!(differs(&was), None);
        assert_eq!(differs(&png(10, 10, &[(1, 1, [208, 192, 200, 255])])), None, "off by 8 is not seen");
        assert_eq!(differs(&png(10, 10, &[(1, 1, [209, 200, 200, 255])])).unwrap(), "1.0% of the picture");
        let four = [(0, 0, [0; 4]), (1, 0, [0; 4]), (2, 0, [0; 4])];
        assert_eq!(differs(&png(10, 10, &four)).unwrap(), "3.0% of the picture");
        assert_eq!(differs(&png(12, 10, &[])).unwrap(), "another size, 10×10 → 12×10");
        let large = difference(&png(100, 100, &[]), &png(100, 100, &[(5, 5, [0; 4])])).unwrap().unwrap();
        assert_eq!(large, "less than 0.1% of the picture");
        assert!(difference(&was, b"no picture").is_err());
    }

    #[test]
    fn a_picture_is_drawn_in_its_own_size_and_a_log_as_text() {
        let d = drawn("Bag \"1\"", "image/png", &png(3200, 1000, &[])).unwrap();
        assert_eq!((d.width, d.height), (1600.0, 500.0));
        assert!(d.html.contains("height: 500px; width: 1600px") && d.html.contains("alt=\"Bag &quot;1&quot;\""));

        let text = format!("\u{1b}[31mred\u{1b}[0m <b>\n\u{1b}]0;title\u{7}{}", "line\n".repeat(300));
        let d = drawn("Log", "text/plain", text.as_bytes()).unwrap();
        assert!(d.html.starts_with("<div><pre>red &lt;b&gt;\nline\n"), "{}", &d.html[..60]);
        assert!(d.html.ends_with("… 101 more lines</pre></div>"));
        assert!(d.picture.is_none());
    }

    #[test]
    fn only_a_picture_by_itself_is_compared() {
        let alone = "<div style=\"height: 1px\">\n  <img alt=\"\" src=\"book:pictures/abc.png\">\n</div>\n";
        assert_eq!(picture_in(alone), Some("abc.png"));
        assert_eq!(picture_in(&alone.replace("</div>", "<b>new</b></div>")), None, "somebody drew over it");
        assert_eq!(picture_in(&alone.replace("abc.png", "../abc.png")), None);
        assert_eq!(picture_in("<div>\n</div>\n"), None);
    }
}
