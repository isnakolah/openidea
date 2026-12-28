//! What is different between two drawings, as a list a person or an agent can work from.
//!
//! Elements are paired level by level, so what is reported as added or removed is always a whole
//! piece. What is left over is then looked for in other places: that has moved.

use crate::css::{self, Item, Look, NEW, Sheets};
use crate::markup::{self, Element, Index, Node, cut};
use crate::model::{DesignDifference, DifferenceKind};
use ide_core::IdeResult;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::hash::{DefaultHasher, Hash, Hasher};

/// The most of a piece that is kept with a difference.
const MOST_PIECE: usize = 4_000;
const MOST_TOLD: usize = 600;
/// Pairs of children that are weighed; above it only equal ones are found.
const MOST_WEIGHED: usize = 10_000;
const MOST_PAIRED: usize = 1_000_000;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Compared {
    pub differences: Vec<DesignDifference>,
    /// The page's own rules that these drawings use.
    pub css: String,
    /// The tokens that what is new takes its values from.
    pub tokens: Vec<String>,
    /// The source files of what changed and what is around it.
    pub sources: Vec<String>,
}

/// Compares two drawings. `page_css` is that of the page they are on; a class it adds (`new__…`) is the
/// same as one of the product with the same declarations.
pub fn compare(was: &str, now: &str, page_css: &str, sheets: &Sheets) -> IdeResult<Compared> {
    let (old, new) = (markup::parse(was)?, markup::parse(now)?);
    let page = css::parse(page_css)?;
    let (old, new) = (Side::new(&old), Side::new(&new));
    let mut work = Work {
        old: &old,
        new: &new,
        page: &page,
        sheets,
        found: Vec::new(),
        removed: Vec::new(),
        added: Vec::new(),
        touched: BTreeSet::from([0]),
        paired: HashMap::new(),
    };
    if old.el(0).tag == new.el(0).tag {
        work.pair(0, 0);
    } else {
        work.removed.push(0);
        work.added.push(0);
    }
    work.settle();

    let mut found = work.found;
    found.sort_by_key(|(place, _)| *place);
    let mut differences: Vec<_> = found.into_iter().map(|(_, difference)| difference).collect();
    let mut sources = Vec::new();
    for class in work.touched.iter().flat_map(|at| new.el(*at).classes()) {
        if let Some(source) = sheets.source(class).filter(|source| !sources.iter().any(|s| s == source)) {
            sources.push(source.to_owned());
        }
    }

    let mut classes = crate::used_classes(now);
    let rules = css::needed_here(&page, &classes);
    classes.extend(crate::used_classes(was));
    differences.extend(changed_rules(&css::needed_here(&page, &classes), sheets));
    let css = css::written(&rules);
    let mut tokens = css::tokens_in(&css);
    for now in differences.iter().filter_map(|d| d.now.as_deref()) {
        tokens.extend(css::tokens_in(now));
    }
    Ok(Compared { differences, css, tokens: tokens.into_iter().collect(), sources })
}

/// Rules of the page for a class the product has already, where they say something else.
fn changed_rules(rules: &[Item], sheets: &Sheets) -> Vec<DesignDifference> {
    let mut out = Vec::new();
    for item in rules {
        let Item::Block(block) = item else { continue };
        if block.head.contains(NEW) || block.head.starts_with('@') {
            continue;
        }
        for selector in block.head.split(", ") {
            let there = sheets.declared(selector);
            let said = block.items.iter().filter_map(|item| match item {
                Item::Line(line) => css::declarations(line).pop(),
                Item::Block(_) => None,
            });
            let other: BTreeMap<_, _> = said.filter(|(name, value)| there.get(name) != Some(value)).collect();
            if !other.is_empty() {
                let was: BTreeMap<_, _> = there.into_iter().filter(|(name, _)| other.contains_key(name)).collect();
                out.push(difference(
                    DifferenceKind::Rule,
                    selector.to_owned(),
                    some(joined(&was)),
                    some(joined(&other)),
                ));
            }
        }
    }
    out
}

fn joined(declarations: &BTreeMap<String, String>) -> String {
    declarations.iter().map(|(name, value)| format!("{name}: {value}")).collect::<Vec<_>>().join("; ")
}

fn some(text: String) -> Option<String> {
    Some(text).filter(|text| !text.is_empty())
}

fn difference(kind: DifferenceKind, at: String, was: Option<String>, now: Option<String>) -> DesignDifference {
    DesignDifference { kind, at, was, now }
}

/// One of the two drawings, with a number for each element that is the same when the element is.
struct Side<'a> {
    index: Index<'a>,
    whole: Vec<u64>,
    /// Without what is inside.
    own: Vec<u64>,
}

impl<'a> Side<'a> {
    fn new(root: &'a Element) -> Self {
        let index = Index::new(root);
        let count = index.places.len();
        let mut side = Self { index, whole: vec![0; count], own: vec![0; count] };
        // Backwards: what is inside an element comes after it.
        for at in (0..count).rev() {
            let el = side.index.places[at].el;
            let mut whole = DefaultHasher::new();
            (&el.tag, &el.attrs).hash(&mut whole);
            let mut inside = side.index.children(at).into_iter();
            for child in &el.children {
                match child {
                    Node::Element(_) => {
                        if let Some(child) = inside.next() {
                            side.whole[child].hash(&mut whole);
                        }
                    }
                    Node::Text(text) => {
                        let text = markup::collapse(text);
                        let text = text.trim_matches(' ');
                        if !text.is_empty() {
                            text.hash(&mut whole);
                        }
                    }
                }
            }
            side.whole[at] = whole.finish();
            let mut own = DefaultHasher::new();
            (&el.tag, el.attr("class"), el.attr("id"), el.attr("data-icon"), el.own_text()).hash(&mut own);
            side.own[at] = own.finish();
        }
        side
    }

    fn el(&self, at: usize) -> &'a Element {
        self.index.places[at].el
    }

    fn size(&self, at: usize) -> usize {
        self.index.places[at].end - at
    }

    /// Enough of it to know it again in another place.
    fn is_known(&self, at: usize) -> bool {
        self.size(at) > 2 || !self.el(at).full_text().is_empty() || self.el(at).attr("data-icon").is_some()
    }

    /// Where an element stands, by what is beside it.
    fn place(&self, at: usize) -> String {
        let Some(parent) = self.index.places[at].parent else { return "the whole drawing".into() };
        let siblings = self.index.children(parent);
        let n = siblings.iter().position(|s| *s == at).unwrap_or_default();
        if n > 0 {
            format!("after {}", self.index.selector(siblings[n - 1]))
        } else if let Some(next) = siblings.get(1) {
            format!("before {}", self.index.selector(*next))
        } else {
            format!("in {}", self.index.selector(parent))
        }
    }
}

struct Work<'a> {
    old: &'a Side<'a>,
    new: &'a Side<'a>,
    page: &'a [Item],
    sheets: &'a Sheets,
    /// With the place in the new drawing they are sorted by.
    found: Vec<(usize, DesignDifference)>,
    removed: Vec<usize>,
    added: Vec<usize>,
    /// Elements of the new drawing that changed, or that something in them did.
    touched: BTreeSet<usize>,
    /// Old to new.
    paired: HashMap<usize, usize>,
}

impl Work<'_> {
    fn say(&mut self, place: usize, kind: DifferenceKind, at: String, was: Option<String>, now: Option<String>) {
        self.touched.insert(place);
        self.touched.extend(self.new.index.places[place].parent);
        self.found.push((place, difference(kind, at, was, now)));
    }

    fn pair(&mut self, a: usize, b: usize) {
        self.paired.insert(a, b);
        if self.old.whole[a] == self.new.whole[b] {
            return;
        }
        let before = (self.found.len(), self.removed.len(), self.added.len());
        self.own(a, b);
        let (left, right) = (self.old.index.children(a), self.new.index.children(b));
        let pairs = self.matched(&left, &right);
        self.removed.extend(left.iter().filter(|x| !pairs.iter().any(|(a, _)| a == *x)));
        self.added.extend(right.iter().filter(|y| !pairs.iter().any(|(_, b)| b == *y)));
        for (a, b) in pairs {
            self.pair(a, b);
        }
        if before == (self.found.len(), self.removed.len(), self.added.len()) && self.same_inside(a, b) {
            // The same texts and elements in another order.
            let (was, now) = (markup::line(self.old.el(a)), markup::line(self.new.el(b)));
            let at = self.new.index.selector(b);
            self.say(b, DifferenceKind::Text, at, Some(cut(&was, MOST_PIECE)), Some(cut(&now, MOST_PIECE)));
        }
    }

    /// Every element inside is as it was, so what differs is between them.
    fn same_inside(&self, a: usize, b: usize) -> bool {
        let whole = |side: &Side<'_>, at| side.index.children(at).iter().map(|c| side.whole[*c]).collect::<Vec<_>>();
        self.old.el(a).attrs == self.new.el(b).attrs && whole(self.old, a) == whole(self.new, b)
    }

    /// The children of two elements that are the same ones, in order.
    fn matched(&self, left: &[usize], right: &[usize]) -> Vec<(usize, usize)> {
        let same = |a: &usize, b: &usize| self.old.whole[*a] == self.new.whole[*b];
        let start = left.iter().zip(right).take_while(|(a, b)| same(a, b)).count();
        let most = left.len().min(right.len()) - start;
        let end = left.iter().rev().zip(right.iter().rev()).take(most).take_while(|(a, b)| same(a, b)).count();
        let (l, r) = (&left[start..left.len() - end], &right[start..right.len() - end]);
        let mut pairs: Vec<_> = left.iter().copied().zip(right.iter().copied()).take(start).collect();
        pairs.extend(self.aligned(l, r));
        pairs.extend(left[left.len() - end..].iter().copied().zip(right[right.len() - end..].iter().copied()));
        pairs
    }

    /// The pairing, in order, that weighs most.
    fn aligned(&self, left: &[usize], right: &[usize]) -> Vec<(usize, usize)> {
        let (n, m) = (left.len(), right.len());
        if n == 0 || m == 0 {
            return Vec::new();
        }
        if n * m > MOST_PAIRED {
            let pairs = left.iter().copied().zip(right.iter().copied());
            return pairs.filter(|(a, b)| self.old.el(*a).tag == self.new.el(*b).tag).collect();
        }
        let close = n * m <= MOST_WEIGHED;
        let weights: Vec<u32> = left.iter().flat_map(|a| right.iter().map(|b| self.weight(*a, *b, close))).collect();
        let mut best = vec![0u32; (n + 1) * (m + 1)];
        let at = |i: usize, j: usize| i * (m + 1) + j;
        for i in (0..n).rev() {
            for j in (0..m).rev() {
                let weight = weights[i * m + j];
                let both = if weight > 0 { best[at(i + 1, j + 1)] + weight } else { 0 };
                best[at(i, j)] = both.max(best[at(i + 1, j)]).max(best[at(i, j + 1)]);
            }
        }
        let (mut i, mut j) = (0, 0);
        let mut pairs = Vec::new();
        while i < n && j < m {
            let weight = weights[i * m + j];
            if weight > 0 && best[at(i, j)] == best[at(i + 1, j + 1)] + weight {
                pairs.push((left[i], right[j]));
                i += 1;
                j += 1;
            } else if best[at(i, j)] == best[at(i + 1, j)] {
                i += 1;
            } else {
                j += 1;
            }
        }
        pairs
    }

    /// How much two elements look like the same one. 0: they are two.
    fn weight(&self, a: usize, b: usize, close: bool) -> u32 {
        if self.old.whole[a] == self.new.whole[b] {
            return 1000;
        }
        let (x, y) = (self.old.el(a), self.new.el(b));
        if x.tag != y.tag {
            return 0;
        }
        let (mine, other): (BTreeSet<&str>, BTreeSet<&str>) = (x.classes().collect(), y.classes().collect());
        let most = mine.len().max(other.len());
        let share = (200 * mine.intersection(&other).count()).checked_div(most).unwrap_or(0);
        let text = x.own_text();
        let text = !text.is_empty() && text == y.own_text();
        let alike = if close { self.alike(a, b) } else { 0 };
        if share < 100 && most > 0 && !text && alike <= 50 {
            return 0;
        }
        10 + share as u32 + if text { 200 } else { 0 } + 3 * alike
    }

    /// How many of a hundred elements in two pieces are the same.
    fn alike(&self, a: usize, b: usize) -> u32 {
        let mut count: HashMap<u64, i32> = HashMap::new();
        for own in &self.old.own[a..a + self.old.size(a)] {
            *count.entry(*own).or_default() += 1;
        }
        let mut same = 0;
        for own in &self.new.own[b..b + self.new.size(b)] {
            if let Some(left) = count.get_mut(own).filter(|left| **left > 0) {
                *left -= 1;
                same += 1;
            }
        }
        (200 * same / (self.old.size(a) + self.new.size(b))) as u32
    }

    /// What differs on two paired elements themselves.
    fn own(&mut self, a: usize, b: usize) {
        let (x, y) = (self.old.el(a), self.new.el(b));
        let at = self.new.index.selector(b);
        let (was, now) = (x.own_text(), y.own_text());
        if was != now {
            self.say(b, DifferenceKind::Text, at.clone(), some(was), some(now));
        }
        self.classes(a, b);
        if x.attr("data-icon") != y.attr("data-icon") {
            let name = |el: &Element| el.attr("data-icon").map(str::to_owned);
            self.say(b, DifferenceKind::Icon, at.clone(), name(x), name(y));
        }
        let styles = |el: &Element| -> BTreeMap<String, String> {
            css::declarations(el.attr("style").unwrap_or_default()).into_iter().collect()
        };
        let (was, now) = (styles(x), styles(y));
        if was != now {
            let only = |one: &BTreeMap<String, String>, other: &BTreeMap<String, String>| {
                let changed = one.iter().filter(|(name, value)| other.get(*name) != Some(value));
                some(joined(&changed.map(|(name, value)| (name.clone(), value.clone())).collect()))
            };
            self.say(b, DifferenceKind::Style, at.clone(), only(&was, &now), only(&now, &was));
        }
        let named: BTreeSet<&String> = x.attrs.iter().chain(&y.attrs).map(|(name, _)| name).collect();
        for name in named {
            let known = matches!(name.as_str(), "class" | "style" | "data-icon" | css::WINDOW);
            if known || x.attr(name) == y.attr(name) {
                continue;
            }
            let said = |el: &Element| el.attr(name).map(|value| format!("{name}=\"{value}\""));
            self.say(b, DifferenceKind::Attribute, at.clone(), said(x), said(y));
        }
    }

    fn classes(&mut self, a: usize, b: usize) {
        let (mine, other): (Vec<&str>, Vec<&str>) =
            (self.old.el(a).classes().collect(), self.new.el(b).classes().collect());
        let mut gone: Vec<&str> = mine.iter().filter(|class| !other.contains(class)).copied().collect();
        let mut come: Vec<&str> = other.iter().filter(|class| !mine.contains(class)).copied().collect();
        // The proposal's own class became one of the product.
        let looks: Vec<(&str, Look)> = gone
            .iter()
            .filter(|class| class.starts_with(NEW))
            .map(|class| (*class, css::look_of(self.page.iter(), class)))
            .collect();
        for (class, look) in &looks {
            if !look.is_empty()
                && let Some(same) = come.iter().position(|c| self.sheets.look(c) == *look)
            {
                come.remove(same);
                gone.retain(|c| c != class);
            }
        }
        if gone.is_empty() && come.is_empty() {
            return;
        }
        let with_look = gone.iter().any(|class| class.starts_with(NEW));
        let told = |classes: &[&str]| {
            let words = classes.iter().map(|class| {
                let look = if class.starts_with(NEW) {
                    css::look_of(self.page.iter(), class)
                } else {
                    self.sheets.look(class)
                };
                match look.get("&") {
                    Some(declarations) if with_look => format!("{class} {{ {} }}", joined(declarations)),
                    _ => (*class).to_owned(),
                }
            });
            some(words.collect::<Vec<_>>().join(" "))
        };
        let (was, now) = (told(&gone), told(&come));
        // By the name it has in the product, where somebody will look for it.
        let at = self.old.index.selector(a);
        self.say(b, DifferenceKind::Class, at, was, now);
    }

    /// Finds what moved among what is left over, and reports the rest.
    fn settle(&mut self) {
        loop {
            self.find_moved();
            let alike = self.removed.iter().enumerate().find_map(|(n, a)| {
                let same = |b: &usize| {
                    self.old.el(*a).tag == self.new.el(*b).tag && *a != 0 && *b != 0 && self.alike(*a, *b) > 50
                };
                self.added.iter().position(same).map(|m| (n, m))
            });
            // Taken out and put back somewhere else, with a change: one thing, not two.
            let Some((n, m)) = alike else { break };
            let (a, b) = (self.removed.remove(n), self.added.remove(m));
            self.moved(a, b);
            self.pair(a, b);
        }
        for a in std::mem::take(&mut self.removed) {
            let mut around =
                std::iter::successors(self.old.index.places[a].parent, |at| self.old.index.places[*at].parent);
            let place = around.find_map(|at| self.paired.get(&at)).copied().unwrap_or(0);
            let piece = cut(&markup::line(self.old.el(a)), MOST_PIECE);
            self.say(place, DifferenceKind::Removed, self.old.index.selector(a), Some(piece), None);
        }
        for b in std::mem::take(&mut self.added) {
            let piece = cut(&markup::line(self.new.el(b)), MOST_PIECE);
            self.say(b, DifferenceKind::Added, self.new.place(b), None, Some(piece));
        }
    }

    fn moved(&mut self, a: usize, b: usize) {
        let (was, now) = (self.old.place(a), self.new.place(b));
        if was != now {
            self.say(b, DifferenceKind::Moved, self.new.index.selector(b), Some(was), Some(now));
        }
    }

    /// A piece that is gone here and there again in another place, alone or inside something new.
    fn find_moved(&mut self) {
        let mut taken = BTreeSet::new();
        let mut moved = Vec::new();
        for a in self.removed.clone() {
            let inside = self.added.iter().flat_map(|b| *b..self.new.index.places[*b].end);
            let mut inside = inside.filter(|b| self.new.whole[*b] == self.old.whole[a] && !taken.contains(b));
            if self.old.is_known(a)
                && let Some(b) = inside.next()
            {
                taken.insert(b);
                moved.push((a, b));
            }
        }
        // Something was around it and is gone.
        for b in self.added.clone() {
            if taken.contains(&b) || !self.new.is_known(b) {
                continue;
            }
            let mut inside = self.removed.iter().flat_map(|a| a + 1..self.old.index.places[*a].end);
            if let Some(a) = inside.find(|a| self.old.whole[*a] == self.new.whole[b]) {
                moved.push((a, b));
            }
        }
        self.removed.retain(|a| !moved.iter().any(|(gone, _)| gone == a));
        self.added.retain(|b| !moved.iter().any(|(_, come)| come == b));
        for (a, b) in moved {
            self.paired.insert(a, b);
            self.moved(a, b);
        }
    }
}

/// The differences and what a Builder needs with them, as an agent reads it.
pub fn told(compared: &Compared) -> String {
    let mut out = lines(&compared.differences, usize::MAX);
    if out.is_empty() {
        out.push_str("  No difference.\n");
    }
    out.push_str(&told_styles(&compared.css));
    if !compared.tokens.is_empty() {
        out.push_str(&format!("Tokens: {}\n", compared.tokens.join(", ")));
    }
    if !compared.sources.is_empty() {
        out.push_str(&format!("From: {}\n", compared.sources.join(", ")));
    }
    out
}

pub(crate) fn told_styles(css: &str) -> String {
    let Ok(items) = css::parse(css) else { return String::new() };
    if items.is_empty() {
        return String::new();
    }
    let rules: String = items.iter().map(|item| format!("  {}\n", css::short(std::slice::from_ref(item)))).collect();
    format!("Styles to write (page.css)\n{rules}")
}

/// One line per difference, in at most `most` characters; then how many are missing.
pub fn lines(differences: &[DesignDifference], most: usize) -> String {
    let mut out = String::new();
    let mut size = 0;
    for (n, d) in differences.iter().enumerate() {
        let line = line(d);
        size += line.chars().count() + 1;
        if size > most.saturating_sub(24) {
            out.push_str(&format!("  … {} more\n", differences.len() - n));
            break;
        }
        out.push_str(&line);
        out.push('\n');
    }
    out
}

fn line(d: &DesignDifference) -> String {
    let short = |text: &Option<String>, most| text.as_deref().map_or_else(|| "nothing".into(), |t| cut(t, most));
    let quoted = |text: &Option<String>| {
        text.as_deref().map_or_else(|| "nothing".into(), |t| format!("\"{}\"", cut(t, MOST_TOLD / 2)))
    };
    let change = |word: &str| format!("{word} {} → {}", short(&d.was, MOST_TOLD / 2), short(&d.now, MOST_TOLD / 2));
    let (mark, said) = match d.kind {
        DifferenceKind::Added => ('+', short(&d.now, MOST_TOLD)),
        DifferenceKind::Removed => ('-', short(&d.was, 160)),
        DifferenceKind::Moved => ('>', change("from")),
        DifferenceKind::Text => ('~', format!("text {} → {}", quoted(&d.was), quoted(&d.now))),
        DifferenceKind::Class => ('~', change("class")),
        DifferenceKind::Style => ('~', change("style")),
        DifferenceKind::Attribute => ('~', change("attribute")),
        DifferenceKind::Icon => ('~', change("icon")),
        DifferenceKind::Rule => ('~', change("rule")),
        // How much of it differs is one text, "3.2% of the picture".
        DifferenceKind::Picture if d.was.is_none() => ('~', short(&d.now, MOST_TOLD)),
        DifferenceKind::Picture => ('~', change("picture")),
    };
    format!("  {mark} {:<26}  {said}", d.at)
}
