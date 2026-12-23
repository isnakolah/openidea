//! The overview of a task: what it is for and where it stands, in a few lines the Lead wrote.
//!
//! The words fit one state of the task ([`stand`]) and are not shown once that is another. The
//! person asks for other words in the task's own conversation. Going back to earlier words is done
//! here, without the Lead.

use super::{talk, view, work};
use crate::change::Change;
use crate::model::*;
use crate::policy::denied;
use crate::standup;
use crate::state::{KeptOverview, State, TaskRecord};
use ide_core::{IdeError, IdeResult};

const LINES: usize = 5;
const LINE: usize = 240;
/// Requests about one overview that are remembered; the oldest goes first.
const ASKED: usize = 20;
/// How the note to the Lead begins. It is also how [`tell_old`] finds what it said before.
const OLD: &str = "Old overviews: ";

fn wish(tone: OverviewTone) -> &'static str {
    match tone {
        OverviewTone::Shorter => "Shorter, please.",
        OverviewTone::Plainer => "Plainer words, please.",
        OverviewTone::Detailed => "More detail, please.",
    }
}

/// The tone a request asks for: it begins with its sentence.
fn tone_of(text: &str) -> Option<OverviewTone> {
    [OverviewTone::Shorter, OverviewTone::Plainer, OverviewTone::Detailed]
        .into_iter()
        .find(|tone| text.starts_with(wish(*tone)))
}

/// What the task looks like now. An overview holds while this stays the same.
fn stand(state: &State, task: &TaskRecord) -> String {
    let card = &task.card;
    let check = |k: &TaskCheck| {
        // A check that runs has said nothing new yet.
        let result = if k.state == CheckState::Running { CheckState::NotRun } else { k.state };
        format!("{}={result:?}", k.id)
    };
    let checks: Vec<String> = task.checks.iter().map(check).collect();
    let candidate = task.candidate().map(|k| format!("{}={:?}", k.letter, k.state)).unwrap_or_default();
    let asks: Vec<&str> = state.waiting().filter(|d| d.task == Some(card.id)).map(|d| d.id.as_str()).collect();
    let hold = card.hold.as_ref().map(|h| format!("{:?}", h.reason)).unwrap_or_default();
    let request = |p: &PullRequest| format!("{} {:?} {} {} {}", p.id, p.state, p.approvals, p.rejections, p.threads);
    let pull_request = card.pull_request.as_ref().map(request).unwrap_or_default();
    let landing = task.landing.as_ref().map(|l| l.version.to_string()).unwrap_or_default();
    let ticket = card.mirror.as_ref().map(|m| m.status.as_str()).unwrap_or_default();
    format!(
        "{:?}|{}|{candidate}|{}|{hold}|{pull_request}|{landing}|{ticket}",
        card.state,
        checks.join(","),
        asks.join(",")
    )
}

fn is_open(state: &State, message: &str) -> bool {
    state.message(message).is_some_and(|m| m.deliveries.iter().any(|d| talk::is_open(d.state)))
}

fn is_pending(state: &State, kept: &KeptOverview) -> bool {
    kept.asked.iter().any(|id| is_open(state, id))
}

fn fits(state: &State, task: &TaskRecord, kept: &KeptOverview) -> bool {
    !kept.lines.is_empty() && kept.stand == stand(state, task)
}

/// The overview as the page shows it. `None`: nobody wrote one, or it no longer fits. While a
/// request waits it stays, with no lines when there never were any.
pub fn shown(state: &State, task: &TaskRecord) -> Option<TaskOverview> {
    let kept = task.overview.as_ref()?;
    let pending = is_pending(state, kept);
    if !pending && !fits(state, task, kept) {
        return None;
    }
    let other = |words: &Option<Vec<OverviewLine>>| words.as_ref().is_some_and(|w| *w != kept.lines);
    Some(TaskOverview {
        lines: kept.lines.clone(),
        tone: kept.tone,
        reworded: other(&kept.first),
        at_ms: kept.at_ms,
        asked: kept.asked.clone(),
        pending,
        can_undo: other(&kept.before),
    })
}

/// Tasks whose overview was written for a state they are not in any more.
pub fn stale(state: &State) -> Vec<u32> {
    let old = |t: &&TaskRecord| {
        !t.is_aside() && t.overview.as_ref().is_some_and(|k| !k.lines.is_empty() && !fits(state, t, k))
    };
    state.tasks.values().filter(old).map(|t| t.card.id).collect()
}

/// Adds a note about old overviews to what the Lead is woken for. Each is named once, however
/// often it is woken before it writes again.
pub(super) fn tell_old(c: &mut Change<'_>, lead: &str) {
    let named = |id: u32, since: f64| {
        let said = |m: &&Message| m.author == "Factory" && m.task.is_none() && m.text.starts_with(OLD);
        let newer = c.state.messages.iter().rev().take_while(|m| m.at_ms >= since);
        newer.filter(said).any(|m| standup::numbers(&m.text, "#").contains(&id))
    };
    let untold = |id: &u32| {
        let kept = c.state.tasks.get(id).and_then(|t| t.overview.as_ref());
        // Of one that is asked about the Lead hears anyway.
        kept.is_some_and(|k| !is_pending(c.state, k) && !named(*id, k.at_ms))
    };
    let old: Vec<String> = stale(c.state).into_iter().filter(untold).map(|id| format!("#{id}")).collect();
    if old.is_empty() {
        return;
    }
    let text = format!("{OLD}{}. The work went on since they were written.", view::listed(&old));
    let message = talk::say(c, None, MessageKind::Notice, "Factory", &text);
    let delivery = talk::deliver(c, &message, "Lead", Some(lead), DeliveryState::ForInformation, None);
    c.state.book.untold.push(delivery);
}

/// The person wants to know something about the overview, or wants it to read otherwise.
pub(super) fn ask(c: &mut Change<'_>, task: u32, text: &str, tone: Option<OverviewTone>) -> IdeResult<()> {
    let text = text.trim();
    let text = match tone {
        None if text.is_empty() => return Err(IdeError::invalid("The question is empty")),
        None => text.to_owned(),
        Some(tone) if text.is_empty() => wish(tone).to_owned(),
        Some(tone) => format!("{} {text}", wish(tone)),
    };
    let record = work::get(c.state, task)?;
    let label = format!("#{task} {}", record.card.title);
    let lead = talk::lead_name(c.state).ok_or_else(|| IdeError::unavailable("There is no Lead to ask."))?;
    let message = talk::say(c, Some(task), MessageKind::Text, "You", &text);
    if let Some(m) = c.state.message_mut(&message) {
        m.about = Some(TalkAbout {
            label,
            task: Some(task),
            ticket: None,
            file: None,
            quote: None,
            place: Some(TalkPlace::Overview),
            of: None,
        });
    }
    let now = c.now_ms;
    let kept = work::get_mut(c.state, task)?.overview.get_or_insert_with(|| KeptOverview {
        lines: Vec::new(),
        first: None,
        before: None,
        tone: None,
        stand: String::new(),
        at_ms: now,
        asked: Vec::new(),
    });
    kept.asked.push(message.clone());
    let extra = kept.asked.len().saturating_sub(ASKED);
    kept.asked.drain(..extra);
    talk::send(c, &message, "Lead", Some(&lead), DeliveryState::Queued, None);
    c.task = Some(task);
    c.message = Some(message);
    c.next = Some("The Lead answers under the overview.".into());
    Ok(())
}

fn checked(state: &State, lines: Vec<OverviewLine>) -> IdeResult<Vec<OverviewLine>> {
    if lines.is_empty() || lines.len() > LINES {
        return Err(IdeError::invalid(format!("An overview has 1 to {LINES} lines.")));
    }
    let line = |(at, line): (usize, OverviewLine)| {
        let what = format!("Line {}", at + 1);
        if line.text.trim().contains(['\n', '\r']) {
            return Err(IdeError::invalid(format!("{what} has a line break. Make it two lines, each with its mark.")));
        }
        Ok(OverviewLine { mark: line.mark, text: standup::checked(state, &what, &line.text, LINE)? })
    };
    lines.into_iter().enumerate().map(line).collect()
}

/// Stores the Lead's words and answers what the person asked about the earlier ones.
pub(super) fn write(c: &mut Change<'_>, task: u32, lines: Vec<OverviewLine>) -> IdeResult<()> {
    if !c.is_lead() {
        return Err(denied("Only the Lead writes the overview of a task."));
    }
    let record = work::get(c.state, task)?;
    let lines = checked(c.state, lines)?;
    let stand = stand(c.state, record);
    let (before, first, asked) = match &record.overview {
        // Words about another state are not an earlier wording of these.
        Some(k) if k.stand == stand && !k.lines.is_empty() => {
            let before = if k.lines == lines { k.before.clone() } else { Some(k.lines.clone()) };
            (before, k.first.clone(), k.asked.clone())
        }
        Some(k) => (None, None, k.asked.clone()),
        None => (None, None, Vec::new()),
    };
    let open: Vec<String> = asked.iter().filter(|id| is_open(c.state, id)).cloned().collect();
    let tone = open.iter().rev().find_map(|id| tone_of(&c.state.message(id)?.text));
    let reworded = before.is_some();
    let first = first.or_else(|| Some(lines.clone()));
    let now = c.now_ms;
    work::get_mut(c.state, task)?.overview =
        Some(KeptOverview { lines, first, before, tone, stand, at_ms: now, asked });
    if !open.is_empty() {
        let author = c.author();
        let done = if reworded {
            "Reworded. The facts are the same, and the old wording is one click away."
        } else {
            "The overview is written for where the work is now."
        };
        let reply = talk::say(c, Some(task), MessageKind::Told, &author, done);
        if let Some(m) = c.state.message_mut(&reply) {
            m.reply_to = open.last().cloned();
        }
        for question in &open {
            talk::answer(c, question, &author, &reply);
        }
        c.message = Some(reply);
    }
    c.task = Some(task);
    c.next = Some("The person can read it in the task.".into());
    c.touch(task);
    Ok(())
}

/// The words of `task` for its present state, to swap them.
fn present<'a>(c: &'a mut Change<'_>, task: u32) -> IdeResult<&'a mut KeptOverview> {
    let record = work::get(c.state, task)?;
    let there = record.overview.as_ref().filter(|k| !k.lines.is_empty());
    let kept = there.ok_or_else(|| IdeError::not_found(format!("Nobody wrote an overview of #{task} yet.")))?;
    if !fits(c.state, record, kept) {
        return Err(IdeError::unavailable(format!("The work on #{task} went on. Its earlier words no longer fit.")));
    }
    c.task = Some(task);
    c.touch(task);
    let kept = work::get_mut(c.state, task)?.overview.as_mut();
    kept.ok_or_else(|| IdeError::internal("the overview is gone"))
}

/// Puts the words before these back. Done twice, these are there again.
pub(super) fn undo(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let kept = present(c, task)?;
    let before = kept.before.take().ok_or_else(|| IdeError::not_found("There is no earlier wording."))?;
    kept.before = Some(std::mem::replace(&mut kept.lines, before));
    (kept.tone, kept.at_ms) = (None, now);
    Ok(())
}

/// Puts the Lead's first words for this state back.
pub(super) fn first(c: &mut Change<'_>, task: u32) -> IdeResult<()> {
    let now = c.now_ms;
    let kept = present(c, task)?;
    let first = kept.first.clone().ok_or_else(|| IdeError::not_found("There is no earlier wording."))?;
    if first != kept.lines {
        kept.before = Some(std::mem::replace(&mut kept.lines, first));
        (kept.tone, kept.at_ms) = (None, now);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::tests::{lead, member, project};
    use crate::engine::{apply, settle};
    use crate::policy;
    use crate::state::{Actor, EffectKind};

    /// One task in review, with a check that passed.
    struct Work {
        state: State,
        now: f64,
        effects: Vec<EffectKind>,
    }

    impl Work {
        fn new() -> Self {
            let mut state = project(1, 1);
            let mut task = TaskRecord::new(1, "Refuse orders after closing", 1000.0);
            task.card.state = TaskState::Review;
            task.checks_locked = true;
            task.started_ms = Some(1000.0);
            task.checks = vec![
                serde_json::from_value(serde_json::json!({
                    "id": "k1", "text": "An order after closing is refused", "state": "passed", "proof": [],
                    "fromComment": false
                }))
                .unwrap(),
            ];
            state.tasks.insert(1, task);
            state.next_task = 2;
            // Only the Lead is woken then, so nothing but the overview happens here.
            state.paused = true;
            Self { state, now: 1e12, effects: Vec::new() }
        }

        fn change(&mut self, actor: &Actor, f: impl FnOnce(&mut Change<'_>) -> IdeResult<()>) -> IdeResult<()> {
            self.now += 1000.0;
            let mut after = self.state.clone();
            let mut c = Change::new(&mut after, actor, self.now);
            f(&mut c)?;
            settle(&mut c);
            self.effects = c.effects.iter().map(|(_, kind)| kind.clone()).collect();
            self.state = after;
            Ok(())
        }

        fn act(&mut self, actor: &Actor, action: FactoryAction) -> IdeResult<()> {
            policy::check(&self.state, actor, &action)?;
            self.change(actor, |c| apply(c, action))
        }

        fn ask(&mut self, text: &str, tone: Option<OverviewTone>) -> IdeResult<()> {
            self.act(&Actor::Person, FactoryAction::OverviewAsk { task: 1, text: text.into(), tone })
        }

        fn write(&mut self, texts: &[&str]) {
            self.act(&lead(), FactoryAction::OverviewWrite { task: 1, lines: lines(texts) }).unwrap();
        }

        fn shown(&self) -> Option<TaskOverview> {
            shown(&self.state, &self.state.tasks[&1])
        }

        fn texts(&self) -> Vec<String> {
            self.shown().unwrap().lines.into_iter().map(|l| l.text).collect()
        }

        fn check(&mut self, state: CheckState) {
            self.state.tasks.get_mut(&1).unwrap().checks[0].state = state;
        }

        /// What the Lead was woken for, when it was.
        fn woken(&self) -> Option<usize> {
            self.effects.iter().find_map(|k| match k {
                EffectKind::Wake { member, deliveries } if member == "Lead" => Some(deliveries.len()),
                _ => None,
            })
        }

        fn notes(&self) -> usize {
            self.state.messages.iter().filter(|m| m.text.starts_with(OLD)).count()
        }
    }

    fn lines(texts: &[&str]) -> Vec<OverviewLine> {
        texts.iter().map(|t| OverviewLine { mark: OverviewMark::Passed, text: (*t).into() }).collect()
    }

    #[test]
    fn what_the_lead_wrote_is_shown_until_a_check_fails() {
        let mut w = Work::new();
        assert_eq!(w.shown(), None);
        w.write(&["A late order is refused.", "Three checks pass."]);
        assert_eq!(w.texts(), ["A late order is refused.", "Three checks pass."]);
        let is = w.shown().unwrap();
        assert_eq!((is.reworded, is.can_undo, is.pending), (false, false, false));
        w.check(CheckState::Failed);
        assert_eq!(w.shown(), None);
        assert_eq!(stale(&w.state), [1]);
        // Words for the new state are first words again: the old ones would be wrong now.
        w.write(&["A late order slips through."]);
        let is = w.shown().unwrap();
        assert_eq!((is.reworded, is.can_undo), (false, false));
        assert!(stale(&w.state).is_empty());
    }

    #[test]
    fn a_tone_alone_is_a_request_in_the_tasks_conversation() {
        let mut w = Work::new();
        w.write(&["The hours are checked when the order is placed."]);
        assert!(w.ask("  ", None).is_err());
        w.ask("", Some(OverviewTone::Plainer)).unwrap();
        let is = w.shown().unwrap();
        assert!(is.pending);
        let asked = w.state.message(&is.asked[0]).unwrap().clone();
        assert_eq!(
            (asked.task, asked.author.as_str(), asked.text.as_str()),
            (Some(1), "You", "Plainer words, please.")
        );
        assert_eq!(asked.about.and_then(|a| a.place), Some(TalkPlace::Overview));
        assert_eq!(w.woken(), Some(1));

        w.write(&["Guests can no longer order once the shop has closed."]);
        let is = w.shown().unwrap();
        assert_eq!((is.tone, is.reworded, is.can_undo, is.pending), (Some(OverviewTone::Plainer), true, true, false));
        let answered = w.state.message(&is.asked[0]).unwrap().deliveries[0].clone();
        assert_eq!(answered.state, DeliveryState::Answered);
        let reply = w.state.message(&answered.answer.unwrap()).unwrap();
        assert!(reply.kind == MessageKind::Told && reply.text.starts_with("Reworded."), "{}", reply.text);
    }

    #[test]
    fn two_requests_in_a_row_are_answered_by_one_text() {
        let mut w = Work::new();
        w.write(&["One."]);
        w.ask("this goes to the business", Some(OverviewTone::Plainer)).unwrap();
        w.ask("Name the shop, too.", None).unwrap();
        let asked = w.shown().unwrap().asked;
        assert_eq!(asked.len(), 2);
        assert_eq!(w.state.message(&asked[0]).unwrap().text, "Plainer words, please. this goes to the business");
        w.write(&["Two."]);
        let is = w.shown().unwrap();
        assert_eq!((is.pending, is.tone), (false, Some(OverviewTone::Plainer)));
        let answers: Vec<_> =
            asked.iter().map(|id| w.state.message(id).unwrap().deliveries[0].answer.clone()).collect();
        assert!(answers[0].is_some() && answers[0] == answers[1]);
    }

    #[test]
    fn earlier_words_come_back_without_the_lead() {
        let mut w = Work::new();
        let undo = || FactoryAction::OverviewUndo { task: 1 };
        let first = || FactoryAction::OverviewFirst { task: 1 };
        assert!(w.act(&Actor::Person, undo()).is_err());
        w.write(&["One."]);
        assert!(w.act(&Actor::Person, undo()).is_err(), "there is nothing before the first");
        w.write(&["Two."]);
        w.write(&["Three."]);
        w.act(&Actor::Person, undo()).unwrap();
        assert_eq!(w.texts(), ["Two."]);
        assert_eq!(w.woken(), None);
        w.act(&Actor::Person, undo()).unwrap();
        assert_eq!(w.texts(), ["Three."]);
        w.act(&Actor::Person, first()).unwrap();
        assert_eq!(w.texts(), ["One."]);
        assert_eq!(w.woken(), None);
        let is = w.shown().unwrap();
        assert_eq!((is.reworded, is.can_undo), (false, true));
        w.check(CheckState::Failed);
        assert!(w.act(&Actor::Person, undo()).is_err(), "they are about another state");
    }

    #[test]
    fn a_request_shows_before_anything_was_written_and_while_the_work_goes_on() {
        let mut w = Work::new();
        w.ask("What is this for?", None).unwrap();
        let is = w.shown().unwrap();
        assert!(is.pending && is.lines.is_empty());
        w.write(&["A late order is refused."]);
        w.ask("", Some(OverviewTone::Shorter)).unwrap();
        w.check(CheckState::Failed);
        assert_eq!(w.texts(), ["A late order is refused."]);
    }

    #[test]
    fn only_the_lead_writes_and_only_a_few_short_lines() {
        let mut w = Work::new();
        let write = |texts: &[&str]| FactoryAction::OverviewWrite { task: 1, lines: lines(texts) };
        let builder = member(&w.state, "Builder-1");
        assert!(w.act(&builder, write(&["Mine."])).is_err());
        assert!(w.change(&builder, |c| super::write(c, 1, lines(&["Mine."]))).is_err());
        assert!(w.change(&Actor::Person, |c| super::write(c, 1, lines(&["Mine."]))).is_err());
        for bad in [&[] as &[&str], &["1", "2", "3", "4", "5", "6"], &["a\nb"], &[" "], &["See #99."]] {
            assert!(w.act(&lead(), write(bad)).is_err(), "{bad:?}");
        }
        assert!(w.act(&lead(), write(&[&"a".repeat(LINE + 1)])).is_err());
        assert!(w.act(&lead(), write(&[&"a".repeat(LINE)])).is_ok());
    }

    #[test]
    fn the_lead_hears_of_an_old_overview_with_the_next_thing_and_once() {
        let mut w = Work::new();
        w.write(&["One."]);
        w.check(CheckState::Failed);
        w.change(&Actor::Host, |_| Ok(())).unwrap();
        assert_eq!((w.woken(), w.notes()), (None, 0), "nobody is woken for it");
        let tell = |c: &mut Change<'_>| {
            talk::tell_lead(c, None, "Look at the board.");
            Ok(())
        };
        w.change(&Actor::Host, tell).unwrap();
        assert_eq!((w.woken(), w.notes()), (Some(2), 1));
        w.change(&Actor::Host, tell).unwrap();
        assert_eq!((w.woken(), w.notes()), (Some(1), 1));
        // Written again and old again, it is said again.
        w.write(&["Two."]);
        w.check(CheckState::Passed);
        w.change(&Actor::Host, tell).unwrap();
        assert_eq!(w.notes(), 2);
    }
}
