//! Search over everything the factory remembers.
//!
//! The record is in memory already, so a search reads it once instead of keeping an index that
//! could disagree with it. Every word of the query has to be found somewhere in an item; where it
//! was found decides the order and is said in [`MemoryHit::why`].
//!
//! [`MemoryHit::id`] names what to open: `message:<id>`, `task:42`, `decision:<id>`,
//! `change:<id>`, `grant:<id>`, `candidate:42:A`, `check:42:<id>`, `version:7`, `edit:<id>`,
//! `design:<entry>`, `design-page:<id>`, `design-comment:<id>`, `retro:<id>` or `session:<id>`.

use crate::model::*;
use crate::state::State;
use std::borrow::Cow;
use std::collections::HashMap;

const MOST_HITS: usize = 60;
const AROUND: usize = 70;

struct Item<'a> {
    id: String,
    kind: MemoryKind,
    text: Cow<'a, str>,
    who: Option<&'a str>,
    task: Option<u32>,
    /// Other tasks it is about.
    links: &'a [u32],
    files: Vec<&'a str>,
    at_ms: f64,
    message: Option<&'a str>,
    version: Option<u32>,
    partial: bool,
}

impl<'a> Item<'a> {
    fn new(id: String, kind: MemoryKind, text: impl Into<Cow<'a, str>>, at_ms: f64) -> Self {
        Self {
            id,
            kind,
            text: text.into(),
            who: None,
            task: None,
            links: &[],
            files: Vec::new(),
            at_ms,
            message: None,
            version: None,
            partial: false,
        }
    }

    fn by(mut self, who: &'a str) -> Self {
        self.who = (!who.is_empty()).then_some(who);
        self
    }

    fn on(mut self, task: Option<u32>) -> Self {
        self.task = task;
        self
    }

    fn in_message(mut self, message: Option<&'a str>) -> Self {
        self.message = message;
        self
    }
}

enum Term {
    Words(String),
    Task(u32),
}

struct Query {
    terms: Vec<Term>,
    /// All words in a row, when there are several.
    phrase: Option<String>,
}

fn parse(text: &str) -> Query {
    let mut terms = Vec::new();
    let mut words = Vec::new();
    // Odd pieces stand between quotes: they are looked for as they are.
    for (i, piece) in text.split('"').enumerate() {
        if i % 2 == 1 {
            let phrase = lower(piece.trim());
            if !phrase.is_empty() {
                terms.push(Term::Words(phrase));
            }
            continue;
        }
        for word in piece.split_whitespace() {
            let word = word.trim_matches([',', ';', '(', ')', '?', '!', ':']).trim_end_matches('.');
            if let Some(task) = word.strip_prefix('#').and_then(|n| n.parse().ok()) {
                terms.push(Term::Task(task));
                continue;
            }
            let word = lower(word.trim_start_matches('@'));
            if !word.is_empty() {
                words.push(word);
            }
        }
    }
    let phrase = (words.len() > 1).then(|| words.join(" "));
    terms.extend(words.into_iter().map(Term::Words));
    Query { terms, phrase }
}

/// Lower case, character by character, so that positions stay comparable.
fn lower(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    text.chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect()
}

/// 3 for a whole word, 2 for the beginning of one, 1 inside one, 0 when it is not there.
fn quality(text: &str, word: &str) -> u32 {
    let mut best = 0;
    let mut from = 0;
    while let Some(at) = text[from..].find(word).map(|i| i + from) {
        let end = at + word.len();
        let starts = text[..at].chars().next_back().is_none_or(|c| !c.is_alphanumeric());
        let ends = text[end..].chars().next().is_none_or(|c| !c.is_alphanumeric());
        best = best.max(if starts && ends {
            3
        } else if starts {
            2
        } else {
            1
        });
        if best == 3 {
            break;
        }
        from = at + text[at..].chars().next().map_or(1, char::len_utf8);
    }
    best
}

/// Best matches first.
pub fn search(state: &State, query: &MemoryQuery) -> Vec<MemoryHit> {
    let wanted = parse(&query.text);
    let person = query.person.as_deref().map(|p| name_key(p.trim_start_matches('@'))).filter(|p| !p.is_empty());
    let filtered = query.task.is_some()
        || person.is_some()
        || query.version.is_some()
        || query.since_ms.is_some()
        || query.until_ms.is_some();
    if wanted.terms.is_empty() && !filtered {
        return Vec::new();
    }
    let version = match query.version {
        Some(number) => match state.versions.iter().find(|v| v.number == number) {
            Some(version) => Some(version),
            None => return Vec::new(),
        },
        None => None,
    };

    let labels: HashMap<&str, String> = state.members.iter().map(|m| (m.name.as_str(), lower(&m.label))).collect();
    let titles: HashMap<u32, String> = state.tasks.iter().map(|(id, t)| (*id, lower(&t.card.title))).collect();
    let newest = state.alive_ms;
    let mut hits: Vec<(f64, Item<'_>, Vec<String>)> = Vec::new();
    items(state, |item| {
        if query.since_ms.is_some_and(|since| item.at_ms < since)
            || query.until_ms.is_some_and(|until| item.at_ms > until)
            || query.task.is_some_and(|task| item.task != Some(task) && !item.links.contains(&task))
            || person.as_ref().is_some_and(|p| item.who.is_none_or(|who| name_key(who) != *p))
            || version.is_some_and(|v| {
                item.version != Some(v.number) && (v.task.is_none() || item.task != v.task || item.at_ms > v.at_ms)
            })
        {
            return;
        }
        if let Some((score, why)) = matches(&item, &wanted, &labels, &titles) {
            // Of two equal matches the newer one: a month takes away about as much as a weaker match.
            let days = ((newest - item.at_ms) / 86_400_000.0).max(0.0);
            hits.push((score - (days / 30.0).min(2.0), item, why));
        }
    });
    hits.sort_by(|a, b| b.0.total_cmp(&a.0).then(b.1.at_ms.total_cmp(&a.1.at_ms)));
    hits.truncate(MOST_HITS);
    hits.into_iter().map(|(_, item, why)| hit(state, item, why, &wanted)).collect()
}

/// `Builder-1`, `@builder-1` and `Builder 1` are one person.
fn name_key(name: &str) -> String {
    lower(name.trim()).replace('-', " ")
}

fn matches(
    item: &Item<'_>,
    query: &Query,
    labels: &HashMap<&str, String>,
    titles: &HashMap<u32, String>,
) -> Option<(f64, Vec<String>)> {
    let text = lower(&item.text);
    let mut score = 0.0;
    let mut why: Vec<String> = Vec::new();
    let mut say = |reason: String| {
        if !why.contains(&reason) {
            why.push(reason);
        }
    };
    for term in &query.terms {
        match term {
            Term::Task(task) => {
                if item.task == Some(*task) {
                    score += 6.0;
                    say(format!("On #{task}"));
                } else if item.links.contains(task) || quality(&text, &format!("#{task}")) == 3 {
                    score += 5.0;
                    say(format!("Mentions #{task}"));
                } else {
                    return None;
                }
            }
            Term::Words(word) => {
                let in_text = f64::from(quality(&text, word)) * 3.0;
                let file = item
                    .files
                    .iter()
                    .map(|f| (quality(&lower(f), word), *f))
                    .filter(|(q, _)| *q > 0)
                    .max_by_key(|(q, _)| *q);
                let in_file = file.map_or(0.0, |(q, _)| f64::from(q) * 2.5);
                let who = item.who.map_or(0, |who| {
                    let label = labels.get(who).map_or(0, |l| quality(l, word));
                    label.max(quality(&lower(who), word))
                });
                let by = f64::from(who) * 1.5;
                let in_title =
                    item.task.and_then(|t| titles.get(&t)).map_or(0.0, |title| f64::from(quality(title, word)));
                let best = in_text.max(in_file).max(by).max(in_title);
                if best == 0.0 {
                    return None;
                }
                score += best;
                if in_text > 0.0 {
                    say("In the text".into());
                }
                if let Some((_, file)) = file {
                    say(format!("Changes {}", file.rsplit('/').next().unwrap_or(file)));
                }
                if best == by
                    && let Some(who) = item.who
                {
                    say(format!("By {who}"));
                }
                if best == in_title
                    && in_text == 0.0
                    && let Some(task) = item.task
                {
                    say(format!("In the title of #{task}"));
                }
            }
        }
    }
    if query.phrase.as_ref().is_some_and(|p| text.contains(p.as_str())) {
        score += 6.0;
    }
    Some((score, why))
}

fn hit(state: &State, item: Item<'_>, mut why: Vec<String>, query: &Query) -> MemoryHit {
    if let Some(by) = item.who.and_then(|who| state.members.iter().find(|m| m.name == who))
        && by.replaced_by.is_some()
    {
        why.push("Somebody else went on with it later".into());
    }
    MemoryHit {
        text: around(&item.text, query),
        id: item.id,
        kind: item.kind,
        who: item.who.map(str::to_owned),
        task: item.task,
        task_title: item.task.and_then(|t| state.tasks.get(&t)).map(|t| t.card.title.clone()),
        at_ms: item.at_ms,
        message: item.message.map(str::to_owned),
        partial: item.partial,
        why,
    }
}

/// One line around the first match.
fn around(text: &str, query: &Query) -> String {
    let chars: Vec<char> = text.chars().map(|c| if c.is_whitespace() { ' ' } else { c }).collect();
    if chars.len() <= AROUND * 2 {
        return chars.into_iter().collect::<String>().trim().to_owned();
    }
    let lowered = lower(text);
    let at = query
        .phrase
        .iter()
        .chain(query.terms.iter().filter_map(|t| if let Term::Words(w) = t { Some(w) } else { None }))
        .find_map(|w| lowered.find(w.as_str()))
        .map_or(0, |byte| lowered[..byte].chars().count());
    let mut from = at.saturating_sub(AROUND);
    let mut to = (from + AROUND * 2).min(chars.len());
    // Whole words at both ends.
    if from > 0 {
        from = (from..at).find(|i| chars[*i] == ' ').map_or(from, |i| i + 1);
    }
    if to < chars.len() {
        to = (at..to).rev().find(|i| chars[*i] == ' ').filter(|i| *i > at).unwrap_or(to);
    }
    let middle: String = chars[from..to].iter().collect();
    format!("{}{}{}", if from > 0 { "…" } else { "" }, middle.trim(), if to < chars.len() { "…" } else { "" })
}

/// Everything there is to find. A closure instead of a list: most items match nothing.
fn items<'a>(state: &'a State, mut each: impl FnMut(Item<'a>)) {
    for m in &state.messages {
        let mut item = Item::new(format!("message:{}", m.id), MemoryKind::Message, m.text.as_str(), m.at_ms)
            .by(&m.author)
            .on(m.task)
            .in_message(Some(&m.id));
        if !m.proof.is_empty() {
            let mut text = m.text.clone();
            for p in &m.proof {
                text.push_str(" · ");
                text.push_str(&p.title);
            }
            item.text = text.into();
        }
        item.links = &m.links;
        item.partial = m.proof.iter().any(|p| !p.available);
        each(item);
        if let Some(trail) = &m.trail {
            each(
                Item::new(
                    format!("session:{}", trail.session),
                    MemoryKind::Transcript,
                    trail.summary.as_str(),
                    m.at_ms,
                )
                .by(&m.author)
                .on(m.task)
                .in_message(Some(&m.id)),
            );
        }
    }
    for (id, t) in &state.tasks {
        let mut text = format!("{} · {}", t.card.title, t.goal);
        for part in t.includes.iter().chain(&t.excludes) {
            text.push_str(" · ");
            text.push_str(part);
        }
        let mut item = Item::new(format!("task:{id}"), MemoryKind::Message, text, t.ended_ms().unwrap_or(t.created_ms))
            .on(Some(*id));
        item.files = t.may_touch.iter().map(String::as_str).collect();
        item.version = t.card.version;
        each(item);
        for c in &t.checks {
            let text = match &c.note {
                Some(note) => Cow::Owned(format!("{}: {} · {note}", c.text, result_word(c.state))),
                None => Cow::Owned(format!("{}: {}", c.text, result_word(c.state))),
            };
            let at =
                t.candidates.iter().find(|k| Some(&k.letter) == c.candidate.as_ref()).map_or(t.created_ms, |k| k.at_ms);
            let mut item = Item::new(format!("check:{id}:{}", c.id), MemoryKind::Run, text, at).on(Some(*id));
            item.partial = c.proof.iter().any(|p| !p.available);
            each(item);
        }
        for c in &t.candidates {
            let note = c.note.as_deref().unwrap_or_default();
            let text = format!(
                "Candidate {} · {} · {} files, +{} −{} {note}",
                c.letter,
                short_commit(&c.commit),
                c.files,
                c.added,
                c.removed
            );
            each(
                Item::new(format!("candidate:{id}:{}", c.letter), MemoryKind::Diff, text, c.at_ms)
                    .by(&c.by)
                    .on(Some(*id)),
            );
        }
    }
    for d in &state.decisions {
        let text = [Some(d.question.as_str()), d.recommendation.as_deref(), d.why.as_deref(), d.answer.as_deref()]
            .into_iter()
            .flatten()
            .chain(d.impact.iter().map(String::as_str))
            .collect::<Vec<_>>()
            .join(" · ");
        let message = state.messages.iter().rev().find(|m| m.decision.as_ref() == Some(&d.id)).map(|m| m.id.as_str());
        let mut item =
            Item::new(format!("decision:{}", d.id), MemoryKind::Decision, text, d.answered_ms.unwrap_or(d.asked_ms))
                .by(&d.by)
                .on(d.task)
                .in_message(message);
        item.links = &d.blocks;
        each(item);
    }
    for c in state.changes.iter().chain(&state.plan.changes) {
        let message = state.messages.iter().rev().find(|m| m.change.as_ref() == Some(&c.id)).map(|m| m.id.as_str());
        each(
            Item::new(format!("change:{}", c.id), MemoryKind::Decision, format!("{} · {}", c.what, c.why), c.at_ms)
                .by("Lead")
                .on(c.task)
                .in_message(message),
        );
    }
    for g in &state.grants {
        let text = format!("{} {} · {} · {}", g.action, g.target, g.why, g.note.as_deref().unwrap_or_default());
        let mut item =
            Item::new(format!("grant:{}", g.id), MemoryKind::Decision, text, g.asked_ms).by(&g.by).on(Some(g.task));
        item.message = state.messages.iter().rev().find(|m| m.grant.as_ref() == Some(&g.id)).map(|m| m.id.as_str());
        each(item);
    }
    for v in &state.versions {
        let text = format!("Version {} · {} · {}", v.number, v.title, short_commit(&v.commit));
        let mut item = Item::new(format!("version:{}", v.number), MemoryKind::Version, text, v.at_ms).on(v.task);
        item.version = Some(v.number);
        each(item);
    }
    for e in &state.edits {
        let text = format!("Edited by hand: {} (+{} −{})", e.files.join(", "), e.added, e.removed);
        let mut item = Item::new(format!("edit:{}", e.id), MemoryKind::Diff, text, e.at_ms).by("You").on(e.task);
        item.files = e.files.iter().map(String::as_str).collect();
        each(item);
    }
    for entry in &state.design.entries {
        let last = entry.versions.last();
        let notes: Vec<&str> = entry.versions.iter().map(|v| v.note.as_str()).collect();
        let text = format!("{} · {} · {}", entry.name, entry.value.as_deref().unwrap_or_default(), notes.join(" · "));
        let mut item =
            Item::new(format!("design:{}", entry.id), MemoryKind::Design, text, last.map_or(0.0, |v| v.at_ms));
        item.who = last.map(|v| v.by.as_str());
        item.files = entry.path.iter().map(String::as_str).collect();
        each(item);
    }
    let page_task =
        |page: &str| state.design.pages.iter().find(|p| p.id == page).and_then(|p| crate::design::own_task(state, p));
    for p in &state.design.pages {
        let mut text = p.title.clone();
        let mut at = 0.0;
        if let Some(c) = &p.choice {
            at = c.at_ms.unwrap_or(0.0);
            text.push_str(&format!(" · {}", c.question));
            for o in &c.options {
                text.push_str(&format!(" · {}: {}, {}", o.letter, o.title, o.tradeoff));
            }
        }
        each(Item::new(format!("design-page:{}", p.id), MemoryKind::Design, text, at).on(page_task(&p.id)));
    }
    for c in &state.design.comments {
        for m in &c.messages {
            each(
                Item::new(format!("design-comment:{}", c.id), MemoryKind::Design, m.text.as_str(), m.at_ms)
                    .by(&m.by)
                    .on(page_task(&c.page)),
            );
        }
    }
    for r in &state.retros {
        let mut text = format!("Retrospective {}", r.title);
        for line in r.returns.iter().chain(&r.found_late).map(|l| &l.text).chain(r.proposals.iter().map(|p| &p.title)) {
            text.push_str(" · ");
            text.push_str(line);
        }
        each(Item::new(format!("retro:{}", r.id), MemoryKind::Decision, text, r.to_ms));
    }
}

fn result_word(state: CheckState) -> &'static str {
    match state {
        CheckState::NotRun => "not run",
        CheckState::Running => "running",
        CheckState::Passed => "passed",
        CheckState::Failed => "failed",
        CheckState::NoRunner => "no runner",
    }
}

fn short_commit(commit: &str) -> &str {
    commit.get(..7).unwrap_or(commit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::limits::fixture::{T0, message, state, task};

    fn ask(text: &str) -> MemoryQuery {
        MemoryQuery { text: text.into(), task: None, person: None, since_ms: None, until_ms: None, version: None }
    }

    fn ids(state: &State, query: &MemoryQuery) -> Vec<String> {
        search(state, query).into_iter().map(|h| h.id).collect()
    }

    fn table() -> State {
        let mut s = state();
        let mut t = task(42, TaskSize::Medium);
        t.card.title = "Finish mobile checkout".into();
        s.tasks.insert(42, t);
        s.messages = vec![
            message("a", Some(42), "Tester-1", "The footer covers Pay at 375 px. Recording attached.", T0),
            message("b", Some(42), "Builder-1", "Scoped the subfooters.", T0 - 1.0),
            message("c", None, "You", "See #42 before the release", T0 - 2.0),
        ];
        s.edits.push(ManualEdit {
            id: "e".into(),
            files: vec!["src/checkout/PayFooter.tsx".into()],
            added: 2,
            removed: 2,
            at_ms: T0,
            worktree: std::path::PathBuf::from("/w").into(),
            task: Some(42),
            suggestion: None,
        });
        s.versions.push(Version {
            number: 7,
            task: Some(42),
            title: "Mobile checkout".into(),
            commit: "e2b7a90ffff".into(),
            at_ms: T0,
            current: true,
            playable: true,
            restores: None,
            needed_by: Vec::new(),
            repository: None,
        });
        s
    }

    #[test]
    fn a_whole_word_comes_before_a_part_of_one() {
        let s = table();
        let hits = search(&s, &ask("FOOTER"));
        assert_eq!(hits.iter().map(|h| h.id.as_str()).collect::<Vec<_>>(), ["message:a", "edit:e", "message:b"]);
        assert_eq!((hits[0].message.as_deref(), hits[0].task), (Some("a"), Some(42)));
        assert_eq!(hits[0].why, ["In the text"]);
        assert!(hits[1].why.contains(&"Changes PayFooter.tsx".to_owned()));
    }

    #[test]
    fn every_word_has_to_be_found_somewhere() {
        let s = table();
        assert_eq!(ids(&s, &ask("footer checkout tester")), ["message:a"]);
        assert!(ids(&s, &ask("footer giraffe")).is_empty());
        assert!(ids(&s, &ask("\"covers pay\"")) == ["message:a"]);
        assert!(ids(&s, &ask("\"pay covers\"")).is_empty());
        assert!(ids(&s, &ask("  ")).is_empty());
    }

    #[test]
    fn tasks_people_files_and_versions_narrow_it() {
        let s = table();
        assert!(ids(&s, &ask("#42 release")).contains(&"message:c".to_owned()));
        assert_eq!(ids(&s, &ask("PayFooter.tsx")), ["edit:e"]);
        assert_eq!(ids(&s, &MemoryQuery { person: Some("builder 1".into()), ..ask("") }), ["message:b"]);
        assert_eq!(ids(&s, &ask("e2b7a90")), ["version:7"]);
        assert!(!ids(&s, &MemoryQuery { version: Some(7), ..ask("") }).contains(&"message:c".to_owned()));
        assert!(ids(&s, &MemoryQuery { version: Some(8), ..ask("footer") }).is_empty());
    }

    #[test]
    fn missing_proof_is_said() {
        let mut s = table();
        s.messages[0].proof.push(Proof {
            digest: "d".into(),
            kind: ProofKind::Recording,
            title: "Narrow run".into(),
            detail: None,
            moment_ms: None,
            bytes: 1.0,
            available: false,
        });
        let hits = search(&s, &ask("narrow run"));
        assert!(hits[0].partial && hits[0].id == "message:a");
    }

    #[test]
    fn a_long_text_is_cut_around_the_match_on_any_script() {
        let long = format!("{} İstanbul 店铺 needle 之后 {}", "wort ".repeat(60), "ende ".repeat(60));
        let cut = around(&long, &parse("needle"));
        assert!(cut.contains("needle") && cut.starts_with('…') && cut.ends_with('…'), "{cut}");
        assert!(cut.chars().count() <= AROUND * 2 + 2);
    }

    #[test]
    fn ten_thousand_messages_answer_while_typing() {
        let mut s = table();
        for i in 0..10_000 {
            let text = format!(
                "Message {i}: the menu page loads its photos lazily and the header keeps its spacing, run {}",
                i * 7
            );
            s.messages.push(message(&format!("m{i}"), Some(42), "Builder-1", &text, T0 - f64::from(i)));
        }
        let start = std::time::Instant::now();
        let hits = search(&s, &ask("photos 700"));
        // About 10 ms in a release build; generous for a debug build on a busy machine.
        assert!(start.elapsed().as_millis() < 1500, "{:?}", start.elapsed());
        assert_eq!(hits[0].id, "message:m100");
        assert!(hits.len() <= MOST_HITS);
    }
}
