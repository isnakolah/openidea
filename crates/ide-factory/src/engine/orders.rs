//! What the person plainly orders in a message is done at once: "Set #6 and #7 aside." The Lead reads
//! the message all the same and sees to what follows from it. Anything that could mean something
//! else is left to the Lead.

use super::{talk, view, work};
use crate::change::Change;
use crate::model::*;

/// A sentence with one of these is not an order to carry out now.
const DEPENDS: &[&str] = &["unless", "until", "if", "when", "after", "before", "or", "except", "but"];
/// In front of the tasks these make it no order at all; behind them they give the reason.
const DENIES: &[&str] =
    &["not", "don't", "dont", "never", "should", "could", "would", "why", "maybe", "was", "were", "instead"];

/// Tasks the text orders to leave alone.
fn left_alone(text: &str) -> Vec<u32> {
    let mut out = Vec::new();
    for sentence in text.replace('\u{2019}', "'").split(['.', '!', ';', '\n']) {
        if sentence.contains('?') {
            continue;
        }
        let words: Vec<String> = sentence
            .replace(',', " , ")
            .split(|c: char| c.is_whitespace() || matches!(c, ':' | '(' | ')'))
            .map(|w| w.trim_matches(['"', '*', '`', '\u{201c}', '\u{201d}']).to_lowercase())
            .filter(|w| !w.is_empty())
            .collect();
        let last = words.iter().rposition(|w| w.starts_with('#')).unwrap_or_default();
        if words.iter().any(|w| DEPENDS.contains(&w.as_str()))
            || words[..last].iter().any(|w| DENIES.contains(&w.as_str()))
        {
            continue;
        }
        let has = |w: &str| words.iter().any(|o| o == w);
        // The order itself comes first, a "please" aside: "The tester set #6 aside" reports.
        let begins = words.iter().find(|w| !matches!(w.as_str(), "please" | "and" | "ok" | "okay" | "also" | "@lead"));
        let Some(begins) = begins else { continue };
        let ordered = match begins.as_str() {
            "set" | "put" | "leave" => has("aside") || begins == "leave" && has("out"),
            "hold" | "drop" | "skip" | "park" | "shelve" => true,
            _ => false,
        };
        let behind = words.iter().skip_while(|w| *w != begins).skip(1).map(String::as_str);
        // "Drop the title from #6" is about something in the task, not about the task.
        let direct = words.iter().skip_while(|w| *w != begins).nth(1).is_some_and(|w| {
            w.starts_with('#') || matches!(w.as_str(), "aside" | "out" | "task" | "tasks" | "off" | "both")
        });
        if ordered && direct {
            out.extend(named(behind));
        }
    }
    out.dedup();
    out
}

/// The tasks an order is about: those named right behind it. "Hold #4, #5 is more important" begins
/// something new without saying so, and then none of it is plain.
fn named<'a>(words: impl Iterator<Item = &'a str>) -> Vec<u32> {
    let mut out = Vec::new();
    let mut joined = true;
    for word in words {
        if let Some(id) = word.strip_prefix('#').and_then(|n| n.parse().ok()) {
            out.push(id);
            joined = false;
            continue;
        }
        match word {
            "task" | "tasks" | "both" | "and" | "&" | "," => joined = true,
            "aside" | "out" | "off" if out.is_empty() => {}
            "aside" | "out" | "off" | "for" | "please" | "now" | "because" | "since" | "as" | "they" | "it" => {
                return out;
            }
            _ if joined => return out,
            _ => return Vec::new(),
        }
    }
    out
}

pub(super) fn carry_out(c: &mut Change<'_>, said_in: Option<u32>, text: &str) {
    let about = c.task;
    let mut done = Vec::new();
    for id in left_alone(text) {
        let open = c.state.tasks.get(&id).is_some_and(|t| t.card.state != TaskState::Done && !t.is_aside());
        if open && work::set_aside(c, id, "You set it aside.").is_ok() {
            done.push(format!("#{id}"));
        }
    }
    c.task = about;
    if !done.is_empty() {
        let text = format!("{} set aside.", view::listed(&done));
        talk::say(c, said_in, MessageKind::Notice, "Factory", &text);
    }
}

#[cfg(test)]
mod tests {
    use super::left_alone;

    #[test]
    fn only_a_plain_order_is_carried_out() {
        assert_eq!(left_alone("Set #6 and #7 aside, I don't need them."), [6, 7]);
        assert_eq!(left_alone("Set #6 and #7 aside. They are more than I asked for."), [6, 7]);
        assert_eq!(left_alone("please leave out #3"), [3]);
        assert_eq!(left_alone("Hold #4 for now"), [4]);
        assert_eq!(left_alone("Set #6 aside and build #7 next"), [6]);
        assert_eq!(left_alone("Hold #4 and start #5"), [4]);
        assert_eq!(left_alone("Drop #4, #5 and #6"), [4, 5, 6]);
        assert_eq!(left_alone("Hold #4, #5 is more important"), [0u32; 0]);
        assert_eq!(left_alone("Don't set #6 aside"), [0u32; 0]);
        assert_eq!(left_alone("Should we drop #6?"), [0u32; 0]);
        assert_eq!(left_alone("Drop the title from #6"), [0u32; 0]);
        assert_eq!(left_alone("Hold #4 until #5 is done"), [0u32; 0]);
        assert_eq!(left_alone("The tester set #6 aside"), [0u32; 0]);
    }
}
