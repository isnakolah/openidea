//! One whole still document from a drawing and the book's shared styles, icons, fonts and pictures.

use crate::css::{self, Item, Sheets};
use crate::markup::{self, Element, Node};
use crate::model::{DesignPage, DesignShelf};
use crate::{FOLDER, screens, used_classes};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use ide_core::{IdeError, IdeResult};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::Path;

/// The largest picture of the book.
pub(crate) const MOST_PICTURE: u64 = 2 << 20;
/// Nothing is loaded from anywhere and nothing runs. The app says the same once more around it.
const POLICY: &str =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
/// What stands where a picture is missing.
const NO_PICTURE: &str = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
const STILL: &str = "*, *::before, *::after {\n  animation: none !important;\n  transition: none !important;\n}\n";

/// What all drawings of a book share, read once.
pub struct Shared {
    pub sheets: Sheets,
    icons: BTreeMap<String, Element>,
    /// `data:` addresses by file name.
    fonts: HashMap<String, String>,
    pub(crate) theme: &'static str,
}

impl Shared {
    pub fn read(root: &Path) -> IdeResult<Self> {
        let folder = root.join(FOLDER);
        let icons = match fs::read_to_string(folder.join("icons.html")) {
            Ok(text) => icons_of(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(e.into()),
        };
        let mut fonts = HashMap::new();
        for file in fs::read_dir(folder.join("fonts")).into_iter().flatten().flatten() {
            let Ok(name) = file.file_name().into_string() else { continue };
            if css::is_font(&name) && file.file_type().is_ok_and(|kind| kind.is_file()) {
                fonts.insert(name, format!("data:font/woff2;base64,{}", STANDARD.encode(fs::read(file.path())?)));
            }
        }
        Ok(Self { sheets: Sheets::read(root)?, icons, fonts, theme: screens::theme(root) })
    }

    pub fn has_icon(&self, name: &str) -> bool {
        self.icons.contains_key(name)
    }

    /// The names of the book's icons, sorted.
    pub fn icons(&self) -> impl Iterator<Item = &str> {
        self.icons.keys().map(String::as_str)
    }
}

/// The icons of `icons.html` by name. A line that can't be read is left out.
pub(crate) fn icons_of(text: &str) -> BTreeMap<String, Element> {
    let icons = text.lines().filter_map(|line| markup::parse(line).ok());
    icons.filter_map(|icon| Some((icon.attr("data-icon")?.to_owned(), icon))).collect()
}

/// The icons a drawing names.
pub(crate) fn icons_in(el: &Element, out: &mut std::collections::BTreeSet<String>) {
    out.extend(el.attr("data-icon").map(str::to_owned));
    for child in el.elements() {
        icons_in(child, out);
    }
}

/// A whole still document of one drawing. A sheet, icon or picture the book lacks is left out.
pub fn compose(root: &Path, shared: &Shared, page: &DesignPage, html: &str, size: (f64, f64)) -> IdeResult<String> {
    let (styles, body) = laid_out(root, shared, page, html, size)?;
    Ok(format!(
        "<!doctype html>\n<html lang=\"en\" data-theme=\"{theme}\">\n<head>\n<meta charset=\"utf-8\">\n\
         <meta http-equiv=\"Content-Security-Policy\" content=\"{POLICY}\">\n<style>\n{styles}</style>\n</head>\n\
         <body>\n{body}</body>\n</html>\n",
        theme = shared.theme
    ))
}

/// The styles and the markup of a drawing with everything it names put in.
pub(crate) fn laid_out(
    root: &Path,
    shared: &Shared,
    page: &DesignPage,
    html: &str,
    (width, height): (f64, f64),
) -> IdeResult<(String, String)> {
    let mut drawing = markup::parse(html)?;
    let mut pictures = Pictures { root, read: HashMap::new() };
    fill(&mut drawing, shared, &mut pictures);
    let body = markup::raw(&drawing);

    let classes = used_classes(html);
    let mut items = if page.own_styles { shared.sheets.needed_fonts() } else { shared.sheets.needed(&classes, true) };
    items.extend(css::needed_here(&css::parse(&page_css(root, page)?)?, &classes));
    if let Some(window) = drawing.attr(css::WINDOW).and_then(|w| w.trim().parse::<f64>().ok()) {
        items = css::settled(items, window);
    }
    let items = without_unused_fonts(css::without_unused_tokens(items, &body), &body);
    let styles = css::map_addresses(&css::written(&items), |address| {
        if let Some(name) = address.strip_prefix("book:fonts/") {
            return shared.fonts.get(name).cloned();
        }
        address.strip_prefix("book:pictures/").map(|name| pictures.data(name))
    });
    let window = format!(
        "html, body {{\n  margin: 0;\n  width: {}px;\n  height: {}px;\n  overflow: hidden;\n}}\n",
        width.max(1.0).round(),
        height.max(1.0).round()
    );
    // `</style` in a string would end the element.
    Ok((format!("{styles}{STILL}{window}").replace("</", "<\\/"), format!("{body}\n")))
}

/// The page's own styles; empty when it has none.
pub(crate) fn page_css(root: &Path, page: &DesignPage) -> IdeResult<String> {
    if page.shelf == DesignShelf::Built {
        return Ok(String::new());
    }
    let path = root.join(FOLDER).join("next").join(&page.id).join("page.css");
    match fs::symlink_metadata(&path) {
        Ok(m) if m.is_file() => {
            let css = fs::read_to_string(&path)?;
            match css::outside(&css) {
                Some(address) => Err(IdeError::invalid(format!(
                    "{FOLDER}/next/{}/page.css names only the book's own pictures, not {address}",
                    page.id
                ))),
                None => Ok(css),
            }
        }
        _ => Ok(String::new()),
    }
}

struct Pictures<'a> {
    root: &'a Path,
    read: HashMap<String, String>,
}

impl Pictures<'_> {
    fn data(&mut self, name: &str) -> String {
        if let Some(known) = self.read.get(name) {
            return known.clone();
        }
        let data = self.load(name).unwrap_or_else(|| NO_PICTURE.to_owned());
        self.read.insert(name.to_owned(), data.clone());
        data
    }

    fn load(&self, name: &str) -> Option<String> {
        if !markup::is_picture(name) {
            return None;
        }
        let path = self.root.join(FOLDER).join("pictures").join(name);
        let plain = fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= MOST_PICTURE);
        let bytes = plain.then(|| fs::read(&path).ok()).flatten()?;
        let kind = match name.rsplit('.').next()? {
            "svg" => "svg+xml",
            "jpg" => "jpeg",
            kind => kind,
        };
        Some(format!("data:image/{kind};base64,{}", STANDARD.encode(bytes)))
    }
}

fn fill(el: &mut Element, shared: &Shared, pictures: &mut Pictures<'_>) {
    if el.tag == "svg"
        && el.children.is_empty()
        && let Some(icon) = el.attr("data-icon").and_then(|name| shared.icons.get(name))
    {
        el.children.clone_from(&icon.children);
        let missing: Vec<_> = icon.attrs.iter().filter(|(name, _)| el.attr(name).is_none()).cloned().collect();
        el.attrs.extend(missing);
    }
    for (_, value) in &mut el.attrs {
        if let Some(name) = value.strip_prefix("book:pictures/") {
            *value = pictures.data(name);
        } else if value.contains("book:pictures/") {
            *value = with_pictures(value, pictures);
        }
    }
    let is_style = el.tag == "style";
    for child in &mut el.children {
        match child {
            Node::Element(child) => fill(child, shared, pictures),
            Node::Text(text) if is_style => *text = with_pictures(text, pictures),
            Node::Text(_) => {}
        }
    }
}

fn with_pictures(css: &str, pictures: &mut Pictures<'_>) -> String {
    css::map_addresses(css, |address| address.strip_prefix("book:pictures/").map(|name| pictures.data(name)))
}

/// A font the drawing's styles do not name would only make the document larger.
fn without_unused_fonts(items: Vec<Item>, body: &str) -> Vec<Item> {
    fn family(item: &Item) -> Option<String> {
        let Item::Block(block) = item else { return None };
        if block.head != "@font-face" {
            return None;
        }
        block.items.iter().find_map(|item| match item {
            Item::Line(line) => {
                line.strip_prefix("font-family:").map(|name| name.trim().trim_matches(['"', '\'']).to_lowercase())
            }
            Item::Block(_) => None,
        })
    }
    let others: Vec<Item> = items.iter().filter(|item| family(item).is_none()).cloned().collect();
    let said = format!("{}{body}", css::written(&others)).to_lowercase();
    items.into_iter().filter(|item| family(item).is_none_or(|name| said.contains(&name))).collect()
}
