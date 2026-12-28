//! Changing a drawing by naming the piece and what replaces it.

use crate::css;
use crate::markup::{self, At, Element, Node};
use ide_core::{IdeError, IdeResult};
use serde::Deserialize;

/// One change of a drawing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Edit {
    Replace {
        at: At,
        with: String,
    },
    /// As the last thing in it.
    Inside {
        at: At,
        with: String,
    },
    Before {
        at: At,
        with: String,
    },
    After {
        at: At,
        with: String,
    },
    Remove {
        at: At,
    },
    /// Text that occurs once in the drawing.
    Text {
        old: String,
        new: String,
    },
    Class {
        at: At,
        add: Vec<String>,
        remove: Vec<String>,
    },
    /// Without a value the attribute goes.
    Attribute {
        at: At,
        name: String,
        value: Option<String>,
    },
}

/// Markup, or a part of another drawing.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(try_from = "PartInput")]
pub enum Part {
    Html(String),
    Of { spot: String, at: At },
}

#[derive(Deserialize)]
#[serde(untagged)]
enum PartInput {
    Html(String),
    Of(PartOf),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PartOf {
    from: String,
    part: Option<String>,
    text: Option<String>,
}

impl TryFrom<PartInput> for Part {
    type Error = String;
    fn try_from(input: PartInput) -> Result<Self, String> {
        match input {
            PartInput::Html(html) => Ok(Self::Html(html)),
            PartInput::Of(PartOf { from, part: Some(part), text: None }) => {
                Ok(Self::Of { spot: from, at: At::Selector(part) })
            }
            PartInput::Of(PartOf { from, part: None, text: Some(text) }) => {
                Ok(Self::Of { spot: from, at: At::Text(text) })
            }
            PartInput::Of(_) => {
                Err("A part of another drawing is {from, part} with a selector, or {from, text}".into())
            }
        }
    }
}

/// An edit as the tools and the command line take it: one place (`at` or `text`) and one thing to do.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct EditInput {
    pub at: Option<String>,
    pub text: Option<String>,
    pub replace: Option<Part>,
    pub inside: Option<Part>,
    pub before: Option<Part>,
    pub after: Option<Part>,
    pub remove: bool,
    /// The new text.
    pub to: Option<String>,
    pub add: Words,
    pub drop: Words,
    pub attribute: Option<String>,
    pub value: Option<String>,
}

/// Class names, as a list or in one text.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum Words {
    Many(Vec<String>),
    One(String),
}

impl Default for Words {
    fn default() -> Self {
        Self::Many(Vec::new())
    }
}

impl Words {
    fn list(&self) -> Vec<String> {
        match self {
            Self::Many(words) => words.iter().flat_map(|w| w.split_ascii_whitespace()).map(str::to_owned).collect(),
            Self::One(words) => words.split_ascii_whitespace().map(str::to_owned).collect(),
        }
    }
}

impl EditInput {
    /// The edit it asks for. `part` gets the markup of a part; `root` is the drawing as it is now.
    pub(crate) fn settle(&self, root: &Element, part: &dyn Fn(&Part) -> IdeResult<String>) -> IdeResult<Edit> {
        let at = match (&self.at, &self.text) {
            (Some(selector), None) => At::Selector(selector.clone()),
            (None, Some(text)) => At::Text(text.clone()),
            _ => return Err(IdeError::invalid("Name one place: at (a selector) or text")),
        };
        let (add, remove) = (self.add.list(), self.drop.list());
        let classes = !(add.is_empty() && remove.is_empty());
        let asked = [
            self.replace.is_some(),
            self.inside.is_some(),
            self.before.is_some(),
            self.after.is_some(),
            self.remove,
            self.to.is_some(),
            classes,
            self.attribute.is_some(),
        ];
        if asked.iter().filter(|asked| **asked).count() != 1 {
            return Err(IdeError::invalid(
                "Say one thing to do: replace, inside, before, after, remove, to, add and drop, or attribute",
            ));
        }
        Ok(if let Some(with) = &self.replace {
            Edit::Replace { at, with: part(with)? }
        } else if let Some(with) = &self.inside {
            Edit::Inside { at, with: part(with)? }
        } else if let Some(with) = &self.before {
            Edit::Before { at, with: part(with)? }
        } else if let Some(with) = &self.after {
            Edit::After { at, with: part(with)? }
        } else if self.remove {
            Edit::Remove { at }
        } else if let Some(new) = &self.to {
            match at {
                At::Text(old) => Edit::Text { old, new: new.clone() },
                At::Selector(_) => with_text(root, at, new)?,
            }
        } else if let Some(name) = &self.attribute {
            Edit::Attribute { at, name: name.clone(), value: self.value.clone() }
        } else {
            Edit::Class { at, add, remove }
        })
    }
}

/// The named element with other text: its only text, wherever in it that stands.
fn with_text(root: &Element, at: At, new: &str) -> IdeResult<Edit> {
    fn texts<'a>(el: &'a mut Element, out: &mut Vec<&'a mut String>) {
        for child in &mut el.children {
            match child {
                Node::Text(text) if !markup::collapse(text).trim_matches(' ').is_empty() => out.push(text),
                Node::Text(_) => {}
                Node::Element(el) => texts(el, out),
            }
        }
    }
    let way = markup::way_to(root, markup::one(root, &at)?);
    let mut root = root.clone();
    let el = markup::element_mut(&mut root, &way).ok_or_else(|| IdeError::internal("a part without a place"))?;
    let mut found = Vec::new();
    texts(el, &mut found);
    match found.len() {
        0 => {
            drop(found);
            el.children.push(Node::Text(new.to_owned()));
        }
        1 => new.clone_into(found[0]),
        n => {
            return Err(IdeError::invalid(format!("That element holds {n} texts. Name the one to change with text")));
        }
    }
    Ok(Edit::Replace { at, with: markup::raw(el) })
}

/// The drawing with these changes, in order. Either all are made or none; an error names the change by
/// its number.
pub fn edit(html: &str, edits: &[Edit]) -> IdeResult<String> {
    let mut root = markup::parse(html)?;
    for (n, change) in edits.iter().enumerate() {
        root = applied(&root, change).map_err(|e| numbered(n, e))?;
    }
    Ok(markup::written(&root))
}

/// [`edit`] for changes as they are asked for. Each sees the drawing as the ones before it left it.
pub(crate) fn edit_asked(
    html: &str,
    edits: &[EditInput],
    part: &dyn Fn(&Part) -> IdeResult<String>,
) -> IdeResult<String> {
    let mut root = markup::parse(html)?;
    for (n, asked) in edits.iter().enumerate() {
        let next = asked.settle(&root, part).and_then(|change| applied(&root, &change));
        root = next.map_err(|e| numbered(n, e))?;
    }
    Ok(markup::written(&root))
}

fn numbered(n: usize, e: IdeError) -> IdeError {
    IdeError::new(e.kind, format!("Edit {}: {}. Nothing was changed", n + 1, e.message.trim_end_matches('.')))
}

fn applied(root: &Element, change: &Edit) -> IdeResult<Element> {
    let mut root = root.clone();
    match change {
        Edit::Replace { at, with } => {
            let way = markup::way_to(&root, markup::one(&root, at)?);
            match way.split_last() {
                None => return markup::parse(with),
                Some((n, above)) => put(&mut root, above, *n, 1, with)?,
            }
        }
        Edit::Inside { at, with } => {
            let way = markup::way_to(&root, markup::one(&root, at)?);
            let end = markup::element_mut(&mut root, &way).map_or(0, |el| el.children.len());
            put(&mut root, &way, end, 0, with)?;
        }
        Edit::Before { at, with } | Edit::After { at, with } => {
            let way = markup::way_to(&root, markup::one(&root, at)?);
            let Some((n, above)) = way.split_last() else {
                return Err(IdeError::invalid("A drawing has one outer element. Nothing stands beside it"));
            };
            let after = usize::from(matches!(change, Edit::After { .. }));
            put(&mut root, above, n + after, 0, with)?;
        }
        Edit::Remove { at } => {
            let way = markup::way_to(&root, markup::one(&root, at)?);
            let Some((n, above)) = way.split_last() else {
                return Err(IdeError::invalid("The outer element can't be removed. Remove the state instead"));
            };
            if let Some(parent) = markup::element_mut(&mut root, above) {
                parent.children.remove(*n);
            }
        }
        Edit::Text { old, new } => new_text(&mut root, old, new)?,
        Edit::Class { at, add, remove } => {
            let way = markup::way_to(&root, markup::one(&root, at)?);
            if let Some(el) = markup::element_mut(&mut root, &way) {
                if let Some(missing) = remove.iter().find(|class| !el.classes().any(|c| c == *class)) {
                    return Err(IdeError::not_found(format!("That element has no class {missing}")));
                }
                let mut classes: Vec<String> =
                    el.classes().filter(|c| !remove.iter().any(|r| r == c)).map(str::to_owned).collect();
                for class in add {
                    if !classes.contains(class) {
                        classes.push(class.clone());
                    }
                }
                el.set_attr("class", Some(&classes.join(" ")));
            }
        }
        Edit::Attribute { at, name, value } => {
            let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':');
            if name.is_empty() || !name.chars().all(plain) {
                return Err(IdeError::invalid(format!("\"{name}\" is no attribute")));
            }
            let way = markup::way_to(&root, markup::one(&root, at)?);
            if let Some(el) = markup::element_mut(&mut root, &way) {
                el.set_attr(name, value.as_deref());
            }
        }
    }
    // What was put in is held to the same rules as a drawing that is written whole.
    markup::parse(&markup::raw(&root))
}

/// Puts markup among the children of the element at `way`, in place of `gone` of them.
fn put(root: &mut Element, way: &[usize], at: usize, gone: usize, html: &str) -> IdeResult<()> {
    let mut around = vec![root.tag.clone()];
    for depth in 1..=way.len() {
        if let Some(el) = markup::element_mut(root, &way[..depth]) {
            around.push(el.tag.clone());
        }
    }
    let around: Vec<&str> = around.iter().map(String::as_str).collect();
    let mut nodes = markup::nodes(html, &around)?;
    if nodes.iter().any(|node| matches!(node, Node::Element(_))) {
        // The blanks around markup in a file or a message are not meant.
        nodes.retain(|node| !matches!(node, Node::Text(text) if text.trim().is_empty()));
    }
    if nodes.is_empty() {
        return Err(IdeError::invalid("There is no markup to put there"));
    }
    if let Some(parent) = markup::element_mut(root, way) {
        parent.children.splice(at..at + gone, nodes);
    }
    Ok(())
}

fn new_text(root: &mut Element, old: &str, new: &str) -> IdeResult<()> {
    fn count(el: &Element, old: &str) -> usize {
        el.children
            .iter()
            .map(|child| match child {
                Node::Text(text) => markup::collapse(text).matches(old).count(),
                Node::Element(el) => count(el, old),
            })
            .sum()
    }
    fn change(el: &mut Element, old: &str, new: &str) {
        for child in &mut el.children {
            match child {
                Node::Text(text) => {
                    let said = markup::collapse(text);
                    if said.contains(old) {
                        *text = said.replacen(old, new, 1);
                    }
                }
                Node::Element(el) => change(el, old, new),
            }
        }
    }
    let old = markup::collapse(old);
    let old = old.trim_matches(' ');
    if old.is_empty() {
        return Err(IdeError::invalid("Say which text to change"));
    }
    match count(root, old) {
        1 => {
            change(root, old, new);
            Ok(())
        }
        0 => {
            // Says what there is instead.
            markup::one(root, &At::Text(old.to_owned()))?;
            Err(IdeError::not_found(format!("The text \"{old}\" goes over several elements. Change each part")))
        }
        n => Err(IdeError::invalid(format!("The text \"{old}\" stands there {n} times. Name the element with at"))),
    }
}

/// A page's styles with `rules` put in: a rule with a selector that is there takes its place, `{}`
/// takes it away, others are added.
pub fn css_edit(css: &str, rules: &str) -> IdeResult<String> {
    css::edited(css, rules)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = "<ul class=\"list\"><li class=\"row first\">One</li><li class=\"row\">Two</li></ul>";

    fn at(selector: &str) -> At {
        At::Selector(selector.into())
    }

    fn asked(json: &str) -> IdeResult<String> {
        let edits: Vec<EditInput> = serde_json::from_str(json).map_err(|e| IdeError::invalid(e.to_string()))?;
        edit_asked(LIST, &edits, &|part| match part {
            Part::Html(html) => Ok(html.clone()),
            Part::Of { spot, .. } => Ok(format!("<li>from {spot}</li>")),
        })
    }

    #[test]
    fn each_edit_does_one_thing() {
        let first = || at(".first");
        let with = || "<li>New</li>".to_owned();
        for (change, wanted) in [
            (Edit::Replace { at: first(), with: with() }, "<li>New</li><li class=\"row\">Two</li>"),
            (Edit::Before { at: first(), with: with() }, "<li>New</li><li class=\"row first\">One</li>"),
            (Edit::After { at: first(), with: with() }, "<li class=\"row first\">One</li><li>New</li>"),
            (Edit::Inside { at: at(".list"), with: with() }, "<li class=\"row\">Two</li><li>New</li></ul>"),
            (Edit::Remove { at: first() }, "<ul class=\"list\"><li class=\"row\">Two</li></ul>"),
            (Edit::Text { old: "Two".into(), new: "Three & four".into() }, "<li class=\"row\">Three &amp; four</li>"),
            (
                Edit::Class { at: first(), add: vec!["on".into()], remove: vec!["row".into()] },
                "<li class=\"first on\">One</li>",
            ),
            (
                Edit::Attribute { at: first(), name: "title".into(), value: Some("\"1\"".into()) },
                "<li class=\"row first\" title=\"&quot;1&quot;\">",
            ),
        ] {
            let out = edit(LIST, std::slice::from_ref(&change)).unwrap();
            let line: String = out.lines().map(str::trim).collect();
            assert!(line.contains(wanted), "{change:?}: {line}");
        }
    }

    #[test]
    fn the_outer_element_can_be_replaced_and_nothing_else() {
        let out = edit(LIST, &[Edit::Replace { at: at(".list"), with: "<p>Empty</p>".into() }]).unwrap();
        assert_eq!(out, "<p>Empty</p>\n");
        assert!(edit(LIST, &[Edit::Remove { at: at(".list") }]).is_err());
        assert!(edit(LIST, &[Edit::After { at: at(".list"), with: "<p></p>".into() }]).is_err());
    }

    #[test]
    fn rows_of_a_table_and_shapes_of_an_icon_stay_what_they_are() {
        let table = "<table><tbody><tr class=\"a\"><td>1</td></tr></tbody></table>";
        let out = edit(table, &[Edit::After { at: at(".a"), with: "<tr><td>2</td></tr>".into() }]).unwrap();
        assert_eq!(out.matches("<tr").count(), 2, "{out}");
        let svg = "<div><svg><g></g></svg></div>";
        let gradient = "<linearGradient id=\"g\"></linearGradient>".to_owned();
        let out = edit(svg, &[Edit::Inside { at: at("g"), with: gradient }]).unwrap();
        assert!(out.contains("<linearGradient id=\"g\">"), "{out}");
    }

    #[test]
    fn what_a_drawing_may_not_hold_does_not_come_in_by_an_edit() {
        let script = Edit::Inside { at: at(".list"), with: "<script>1</script>".into() };
        assert!(edit(LIST, &[script]).is_err());
        let handler = Edit::Attribute { at: at(".first"), name: "onclick".into(), value: Some("1".into()) };
        assert!(edit(LIST, &[handler]).is_err());
    }

    #[test]
    fn an_edit_is_read_from_json() {
        let out = asked(
            r#"[{"at": ".first", "to": "Uno"}, {"text": "Two", "after": {"from": "a/b/c", "part": "li"}},
                {"text": "Uno", "add": "on", "drop": ["row"]}]"#,
        )
        .unwrap();
        let line: String = out.lines().map(str::trim).collect();
        assert!(
            line.contains("<li class=\"first on\">Uno</li><li class=\"row\">Two</li><li>from a/b/c</li>"),
            "{line}"
        );
    }

    #[test]
    fn an_unclear_edit_is_refused_by_its_number() {
        for (json, words) in [
            (r#"[{"at": ".first", "remove": true}, {"at": ".row", "text": "Two", "remove": true}]"#, "Edit 2"),
            (r#"[{"at": ".row", "remove": true, "to": "x"}]"#, "one thing"),
            (r#"[{"at": ".row", "to": "x"}]"#, "2 elements"),
            (r#"[{"at": ".list", "to": "x"}]"#, "2 texts"),
            (r#"[{"at": ".row"}]"#, "one thing"),
            (r#"[{"at": ".row", "colour": "red"}]"#, "colour"),
        ] {
            let e = asked(json).unwrap_err();
            assert!(e.message.contains(words), "{json}: {}", e.message);
        }
    }

    #[test]
    fn a_page_s_styles_change_by_rule() {
        let css = ".new__a {\n  gap: 1px;\n}\n.new__b {\n  gap: 2px;\n}\n";
        let out = css_edit(css, ".new__a { gap: 3px } .new__b {} .new__c { gap: 4px }").unwrap();
        assert_eq!(out, ".new__a {\n  gap: 3px;\n}\n.new__c {\n  gap: 4px;\n}\n");
        assert!(css_edit(css, ".new__z {}").is_err());
        assert!(css_edit(css, ".new__a { background: url(https://example.com/a.png) }").is_err());
        let media = css_edit(
            "@media (min-width: 9px) { .new__a { gap: 1px } }",
            "@media (min-width: 9px) { .new__b { gap: 2px } }",
        );
        assert_eq!(media.unwrap().matches("@media").count(), 1);
    }
}
