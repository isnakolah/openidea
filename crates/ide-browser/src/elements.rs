//! A page as Claude reads it: elements with roles, names, values and refs (`e12`), never pixels.
//! The DOM walk runs in an isolated script world (`scripts::DOM`) that keeps each element's ref
//! for as long as the document lives, so a ref from `browser_read` or `browser_find` stays valid
//! until the page navigates.

use serde::{Deserialize, Serialize};
use specta::Type;
use std::fmt::Write as _;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn center(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Element {
    #[serde(rename = "ref")]
    pub reference: String,
    pub role: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default)]
    pub level: Option<u8>,
    #[serde(default)]
    pub checked: Option<bool>,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default)]
    pub href: Option<String>,
    /// At least partly inside the viewport.
    #[serde(default)]
    pub in_view: bool,
}

impl Element {
    /// `button "Try it out"`, as results and the agent trail name an element.
    pub fn describe(&self) -> String {
        if self.name.is_empty() { self.role.clone() } else { format!("{} \"{}\"", self.role, self.name) }
    }

    /// `[e4] button "Execute"`, as `render` lists it.
    pub fn line(&self) -> String {
        let mut line = format!("[{}] {}", self.reference, self.role);
        if !self.name.is_empty() {
            let _ = write!(line, " \"{}\"", self.name);
        }
        if let Some(level) = self.level {
            let _ = write!(line, " level {level}");
        }
        if let Some(value) = self.value.as_deref().filter(|v| !v.is_empty()) {
            let _ = write!(line, " value \"{value}\"");
        }
        match self.checked {
            Some(true) => line.push_str(" checked"),
            Some(false) => line.push_str(" unchecked"),
            None => {}
        }
        if self.disabled {
            line.push_str(" disabled");
        }
        if let Some(href) = self.href.as_deref().filter(|h| !h.is_empty()) {
            let _ = write!(line, " → {href}");
        }
        if !self.in_view {
            line.push_str(" (offscreen)");
        }
        line
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PageRead {
    pub url: String,
    pub title: String,
    pub elements: Vec<Element>,
    /// More elements than the walk returns; the rest are left out.
    #[serde(default)]
    pub truncated: bool,
}

impl PageRead {
    pub fn parse(json: &str) -> Result<Self, String> {
        serde_json::from_str(json).map_err(|e| format!("could not read the page: {e}"))
    }

    /// The page as structured text: one element per line with its ref.
    pub fn render(&self) -> String {
        let mut out = format!("{} — {}\n", if self.title.is_empty() { "(untitled)" } else { &self.title }, self.url);
        for element in &self.elements {
            out.push_str(&element.line());
            out.push('\n');
        }
        if self.truncated {
            out.push_str("… more elements left out; use browser_find to look for one.\n");
        }
        out
    }

    /// Elements matching a description (`the Execute button`, `email field`), best first.
    pub fn find(&self, query: &str, limit: usize) -> Vec<&Element> {
        let tokens = tokens(query);
        if tokens.is_empty() {
            return Vec::new();
        }
        let whole = query.trim().to_lowercase();
        let mut scored: Vec<(i32, usize, &Element)> = self
            .elements
            .iter()
            .enumerate()
            .filter_map(|(i, e)| {
                let s = score(e, &tokens, &whole);
                (s > 0).then_some((s, i, e))
            })
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        scored.into_iter().take(limit).map(|(_, _, e)| e).collect()
    }
}

const STOP_WORDS: &[&str] = &["the", "a", "an", "to", "of", "on", "in", "for", "with", "and", "or", "that", "this"];

/// Words that name a role rather than a label.
fn role_synonyms(token: &str) -> &'static [&'static str] {
    match token {
        "button" | "btn" => &["button"],
        "link" => &["link"],
        "field" | "input" | "box" | "textbox" | "textarea" => &["textbox", "searchbox", "combobox", "spinbutton"],
        "checkbox" | "check" => &["checkbox", "switch"],
        "dropdown" | "select" | "menu" => &["combobox", "listbox", "menu", "menuitem"],
        "tab" => &["tab"],
        "heading" | "title" | "header" => &["heading"],
        "image" | "img" | "picture" => &["img"],
        "radio" => &["radio"],
        "option" => &["option"],
        _ => &[],
    }
}

fn tokens(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty() && !STOP_WORDS.contains(t))
        .map(str::to_owned)
        .collect()
}

fn score(e: &Element, tokens: &[String], whole: &str) -> i32 {
    let name = e.name.to_lowercase();
    let value = e.value.as_deref().unwrap_or_default().to_lowercase();
    let name_words = self::tokens(&name);
    let mut total = 0;
    let mut label_hits = 0;
    for t in tokens {
        if name_words.iter().any(|w| w == t) {
            total += 4;
            label_hits += 1;
        } else if name.contains(t.as_str()) {
            total += 2;
            label_hits += 1;
        } else if value.contains(t.as_str()) {
            total += 1;
            label_hits += 1;
        }
        if role_synonyms(t).contains(&e.role.as_str()) || e.role == *t {
            total += 2;
        }
    }
    if label_hits == 0 {
        return 0;
    }
    if !name.is_empty() && (name == whole || whole.contains(&name) && name.len() > 2) {
        total += 6;
    }
    if e.role != "text" {
        total += 1;
    }
    if e.disabled {
        total -= 1;
    }
    total
}

/// A ref as the DOM walk names elements: `e` and a number.
pub fn valid_ref(reference: &str) -> bool {
    reference.len() > 1
        && reference.len() < 12
        && reference.starts_with('e')
        && reference[1..].bytes().all(|b| b.is_ascii_digit())
}

/// An element looked up by ref just before Claude acts on it, scrolled into view.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    pub ok: bool,
    /// `stale` (the page changed since the ref was read), `notEditable`…
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub rect: Rect,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub input_type: Option<String>,
    #[serde(default)]
    pub autocomplete: Option<String>,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default)]
    pub editable: bool,
    /// What sits on top of the element's centre, when something else does (a cookie banner).
    #[serde(default)]
    pub covered_by: Option<String>,
}

impl Resolved {
    pub fn parse(json: &str) -> Result<Self, String> {
        serde_json::from_str(json).map_err(|e| format!("could not look up the element: {e}"))
    }

    pub fn describe(&self) -> String {
        let role = if self.role.is_empty() { self.tag.as_str() } else { self.role.as_str() };
        if self.name.is_empty() { role.to_owned() } else { format!("{role} \"{}\"", self.name) }
    }

    /// Why Claude can't act on it, if it can't.
    pub fn problem(&self, reference: &str) -> Option<String> {
        if self.ok {
            return None;
        }
        Some(match self.error.as_deref() {
            Some("stale") | None => format!(
                "{reference} is no longer on the page (it changed or navigated since you read it): call browser_read or browser_find again."
            ),
            Some("notEditable") => format!("{} can't take text: pick a text field.", self.describe()),
            Some(other) => format!("{reference}: {other}"),
        })
    }

    pub fn is_select(&self) -> bool {
        self.tag.eq_ignore_ascii_case("select")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn el(reference: &str, role: &str, name: &str) -> Element {
        Element {
            reference: reference.into(),
            role: role.into(),
            name: name.into(),
            value: None,
            level: None,
            checked: None,
            disabled: false,
            href: None,
            in_view: true,
        }
    }

    fn page() -> PageRead {
        let mut email = el("e3", "textbox", "Email");
        email.value = Some("amina@example.com".into());
        let mut heading = el("e1", "heading", "VerticalSlice.Api");
        heading.level = Some(1);
        let mut later = el("e5", "button", "Execute later");
        later.disabled = true;
        later.in_view = false;
        PageRead {
            url: "https://localhost:57293/swagger".into(),
            title: "Swagger UI".into(),
            elements: vec![
                heading,
                el("e2", "button", "Try it out"),
                email,
                el("e4", "button", "Execute"),
                later,
                el("e6", "text", "Execute the request to see a response"),
            ],
            truncated: true,
        }
    }

    #[test]
    fn renders_one_element_per_line_with_refs() {
        let text = page().render();
        assert!(text.starts_with("Swagger UI — https://localhost:57293/swagger\n"));
        assert!(text.contains("[e1] heading \"VerticalSlice.Api\" level 1\n"));
        assert!(text.contains("[e3] textbox \"Email\" value \"amina@example.com\"\n"));
        assert!(text.contains("[e5] button \"Execute later\" disabled (offscreen)\n"));
        assert!(text.ends_with("use browser_find to look for one.\n"));
    }

    #[test]
    fn finds_by_description() {
        let p = page();
        let refs = |q: &str| p.find(q, 3).into_iter().map(|e| e.reference.as_str()).collect::<Vec<_>>();
        assert_eq!(refs("the Execute button")[0], "e4");
        assert_eq!(refs("email field")[0], "e3");
        assert_eq!(refs("try it out")[0], "e2");
        assert_eq!(refs("amina")[0], "e3", "matches values too");
        assert!(refs("checkout").is_empty());
        assert!(refs("the button").is_empty(), "a role alone matches nothing");
    }

    #[test]
    fn refs_and_resolution() {
        assert!(valid_ref("e12"));
        assert!(!valid_ref("e"));
        assert!(!valid_ref("12"));
        assert!(!valid_ref("e1;alert(1)"));
        let parsed: PageRead = PageRead::parse(
            r#"{"url":"u","title":"t","elements":[{"ref":"e1","role":"button","name":"Go","inView":true}]}"#,
        )
        .unwrap();
        assert_eq!(parsed.elements[0].describe(), "button \"Go\"");
        let stale = Resolved::parse(r#"{"ok":false,"error":"stale"}"#).unwrap();
        assert!(stale.problem("e9").unwrap().contains("browser_read"));
        let ok = Resolved::parse(
            r#"{"ok":true,"rect":{"x":10,"y":20,"width":100,"height":30},"tag":"select","role":"combobox","name":"Country"}"#,
        )
        .unwrap();
        assert_eq!(ok.problem("e1"), None);
        assert_eq!(ok.rect.center(), (60.0, 35.0));
        assert!(ok.is_select());
        assert_eq!(ok.describe(), "combobox \"Country\"");
    }
}
