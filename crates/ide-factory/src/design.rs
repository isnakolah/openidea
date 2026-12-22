//! The design book, its canvas, comments and choices.
//!
//! One hand per frame: whoever draws it holds it, everyone else comments. Every accepted drawing
//! is a version, named by the digest of its content, and stays.

use crate::change::Change;
use crate::model::*;
use crate::state::{Actor, State};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};

/// The largest frame; a drawing is one page of HTML with its pictures inside.
pub const MOST_HTML: usize = 2 << 20;
/// The canvas that shows every entry. A comment there names an entry where others name a frame.
pub const WHOLE_BOOK: &str = "book";
const MOST_HISTORY: usize = 500;
/// Where a note given with a choice sits on the chosen frame.
const NOTE_AT: (f64, f64) = (0.92, 0.08);

/// The digest a version of `content` (a frame's HTML or an entry's value) is kept under.
pub fn digest(content: &str) -> String {
    blake3::hash(content.as_bytes()).to_hex()[..32].to_owned()
}

/// Applies the actions of this module; the engine has already checked who asks.
pub fn apply(change: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    match action {
        FactoryAction::DesignFrameSave { frame } => save_frame(change, frame)?,
        FactoryAction::DesignFrameMove { frame, x, y } => {
            if !(x.is_finite() && y.is_finite()) {
                return Err(IdeError::invalid("A frame needs a place"));
            }
            let at = free_frame(change, &frame)?;
            // Its place is not its drawing: the revision stays, so a drawing being made still fits.
            let f = &mut change.state.design.frames[at];
            (f.x, f.y) = (x, y);
        }
        FactoryAction::DesignFrameRemove { frame } => remove_frame(change, &frame)?,
        FactoryAction::DesignHold { frame, hold } => hold_frame(change, &frame, hold)?,
        FactoryAction::DesignPageAdd { title, task } => {
            let title = named(&title, "page")?;
            if let Some(task) = task {
                task_exists(change.state, task)?;
                change.touch(task);
            }
            let id = new_id("page");
            note(change, format!("{} started the page {title}", change.author()), task);
            let page = DesignPage { id: id.clone(), title, task, in_use: false, choice: None, built: None };
            change.state.design.pages.push(page);
            change.made = Some(id);
        }
        FactoryAction::DesignComment { page, frame, x, y, text } => {
            let id = comment(change, &page, frame, (x, y), &text)?;
            change.made = Some(id);
        }
        FactoryAction::DesignReply { comment, text } => reply(change, &comment, &text)?,
        FactoryAction::DesignResolve { comment } => resolve(change, &comment)?,
        FactoryAction::DesignOffer { page, question, options } => offer(change, &page, &question, options)?,
        FactoryAction::DesignChoose { page, option, note } => choose(change, &page, &option, note.as_deref())?,
        FactoryAction::DesignMix { page, text } => mix(change, &page, &text)?,
        FactoryAction::DesignCompare { page, picture, checked, differences } => {
            compare(change, &page, picture, checked, differences)?;
        }
        FactoryAction::DesignAccept { page, candidate } => accept(change, &page, candidate)?,
        FactoryAction::DesignEntrySave { entry, note } => save_entry(change, entry, &note)?,
        FactoryAction::DesignAdd { paths } => add(change, paths)?,
        _ => return Err(IdeError::internal("not a design action")),
    }
    let now = change.now_ms;
    let book = &mut change.state.design;
    book.revision += 1;
    book.saved_ms = Some(now);
    count_comments(book);
    Ok(())
}

fn new_id(kind: &str) -> String {
    format!("{kind}-{}", &uuid::Uuid::new_v4().simple().to_string()[..12])
}

fn named(text: &str, what: &str) -> IdeResult<String> {
    let text = text.trim();
    if text.is_empty() { Err(IdeError::invalid(format!("The {what} needs a name"))) } else { Ok(text.to_owned()) }
}

fn said(text: &str) -> IdeResult<String> {
    let text = text.trim();
    if text.is_empty() { Err(IdeError::invalid("The comment is empty")) } else { Ok(text.to_owned()) }
}

fn task_exists(state: &State, task: u32) -> IdeResult<()> {
    if state.tasks.contains_key(&task) { Ok(()) } else { Err(IdeError::not_found(format!("There is no task #{task}"))) }
}

fn page_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    book.pages.iter().position(|p| p.id == id).ok_or_else(|| IdeError::not_found(format!("There is no page {id}")))
}

fn frame_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    book.frames.iter().position(|f| f.id == id).ok_or_else(|| IdeError::not_found(format!("There is no frame {id}")))
}

/// Adds a line to the book's history, the newest on top.
pub fn note(change: &mut Change<'_>, text: String, task: Option<u32>) {
    let at = change.now_ms;
    let history = &mut change.state.design.history;
    history.insert(0, BriefLine { text, task, message: None, at_ms: Some(at) });
    history.truncate(MOST_HISTORY);
}

/// Shows where a member is on the canvas. The person's own window needs no mark.
fn present(change: &mut Change<'_>, page: &str, frame: Option<&str>, x: f64, y: f64) {
    let Actor::Member { name, .. } = change.actor else { return };
    let here = DesignPresence { member: name.clone(), page: page.into(), frame: frame.map(Into::into), x, y };
    let all = &mut change.state.design.present;
    all.retain(|p| p.member != *name);
    all.push(here);
}

/// Takes a member off the canvas and lets go of its frames: its session ended.
pub fn leave(state: &mut State, member: &str) {
    state.design.present.retain(|p| p.member != member);
    for f in state.design.frames.iter_mut().filter(|f| f.holder.as_deref() == Some(member)) {
        f.holder = None;
    }
}

/// Whose doing it was, as the person hears it.
fn voice(name: &str) -> &'static str {
    match name {
        "You" => "You",
        "Lead" => "The Lead",
        _ => "The team",
    }
}

/// Whoever holds a frame now; a member that left holds nothing.
fn holder<'a>(state: &'a State, frame: &'a DesignFrame) -> Option<&'a str> {
    frame
        .holder
        .as_deref()
        .filter(|h| *h == "You" || state.member(h).is_some_and(|m| !matches!(m.state, MemberState::Gone)))
}

fn held(state: &State, by: &str, title: &str) -> IdeError {
    let who = if by == "You" { "The person".to_owned() } else { state.label(by) };
    IdeError::new(ErrorKind::PermissionDenied, format!("{who} is drawing {title}. Leave a comment on it instead."))
}

/// The frame, when nobody else is drawing it.
fn free_frame(change: &Change<'_>, id: &str) -> IdeResult<usize> {
    let at = frame_at(&change.state.design, id)?;
    let frame = &change.state.design.frames[at];
    match holder(change.state, frame) {
        Some(by) if by != change.author() => Err(held(change.state, by, &frame.title)),
        _ => Ok(at),
    }
}

fn hold_frame(change: &mut Change<'_>, id: &str, hold: bool) -> IdeResult<()> {
    let author = change.author();
    let at = frame_at(&change.state.design, id)?;
    let frame = &change.state.design.frames[at];
    let by = holder(change.state, frame).map(str::to_owned);
    // The person can always take the pencil or put it down for someone.
    if by.as_deref().is_some_and(|b| b != author) && !change.is_person() {
        return Err(held(change.state, by.as_deref().unwrap_or_default(), &frame.title));
    }
    let (page, x, y) = (frame.page.clone(), frame.x, frame.y);
    change.state.design.frames[at].holder = hold.then_some(author);
    if hold {
        present(change, &page, Some(id), x, y);
    } else if let Some(by) = by {
        change.state.design.present.retain(|p| p.member != by || p.frame.as_deref() != Some(id));
    }
    change.made = Some(id.to_owned());
    Ok(())
}

fn save_frame(change: &mut Change<'_>, mut frame: DesignFrame) -> IdeResult<()> {
    let author = change.author();
    frame.title = named(&frame.title, "frame")?;
    if frame.html.len() > MOST_HTML {
        return Err(IdeError::invalid("The drawing is over 2 MB. Make its pictures smaller."));
    }
    if ![frame.x, frame.y, frame.width, frame.height].iter().all(|n| n.is_finite())
        || frame.width <= 0.0
        || frame.height <= 0.0
    {
        return Err(IdeError::invalid("A frame needs a place and a size"));
    }
    let page = page_at(&change.state.design, &frame.page)?;
    if let Some(entry) = &frame.entry
        && !change.state.design.entries.iter().any(|e| e.id == *entry)
    {
        return Err(IdeError::not_found(format!("There is no design {entry} in the book")));
    }
    let task = change.state.design.pages[page].task;
    let known = !frame.id.is_empty() && change.state.design.frames.iter().any(|f| f.id == frame.id);
    if known {
        let at = free_frame(change, &frame.id)?;
        let now = change.state.design.frames[at].revision;
        if now != frame.revision {
            return Err(IdeError::new(
                ErrorKind::OutOfSync,
                format!(
                    "You drew on revision {} of {}. It is now at revision {now}. Nothing changed.",
                    frame.revision, frame.title
                ),
            ));
        }
        let drawn = change.state.design.frames[at].html != frame.html;
        frame.revision = now + 1;
        frame.holder = Some(author.clone());
        let id = frame.id.clone();
        change.state.design.frames[at] = frame.clone();
        if drawn {
            // What was asked on the frame has an answer to look at.
            for c in change.state.design.comments.iter_mut().filter(|c| c.frame.as_deref() == Some(&id)) {
                if matches!(c.state, CommentState::Open | CommentState::Drawing)
                    && first_author(c) != Some(author.as_str())
                {
                    c.state = CommentState::Changed;
                }
            }
            note(change, format!("{} changed {}", voice(&author), frame.title), task);
        }
    } else {
        if frame.id.is_empty() {
            frame.id = new_id("frame");
        }
        frame.revision = 1;
        frame.holder = Some(author.clone());
        change.state.design.frames.push(frame.clone());
        note(change, format!("{} drew {}", voice(&author), frame.title), task);
    }
    present(change, &frame.page, Some(&frame.id), frame.x, frame.y);
    change.tasks.extend(task);
    change.made = Some(frame.id);
    Ok(())
}

fn remove_frame(change: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let at = free_frame(change, id)?;
    let shown =
        change.state.design.entries.iter().find(|e| e.frame.as_deref() == Some(id) && e.state == DesignState::InUse);
    if let Some(entry) = shown {
        return Err(IdeError::invalid(format!("{} in the design book is drawn by this frame", entry.name)));
    }
    let frame = change.state.design.frames.remove(at);
    for c in change.state.design.comments.iter_mut().filter(|c| c.frame.as_deref() == Some(id)) {
        c.frame = None;
    }
    for e in change.state.design.entries.iter_mut().filter(|e| e.frame.as_deref() == Some(id)) {
        e.frame = None;
    }
    for p in change.state.design.present.iter_mut().filter(|p| p.frame.as_deref() == Some(id)) {
        p.frame = None;
    }
    note(change, format!("{} removed {}", voice(&change.author()), frame.title), None);
    Ok(())
}

fn message(change: &Change<'_>, task: Option<u32>, text: String) -> Message {
    Message {
        id: new_id("dm"),
        task,
        kind: MessageKind::Text,
        author: change.author(),
        text,
        at_ms: change.now_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: None,
        candidate: None,
        deliveries: Vec::new(),
        proof: Vec::new(),
        grant: None,
        decision: None,
        change: None,
        links: Vec::new(),
        pin: None,
        trail: None,
        about: None,
        passed: Vec::new(),
        through: None,
    }
}

fn first_author(c: &DesignComment) -> Option<&str> {
    c.messages.first().map(|m| m.author.as_str())
}

fn comment(
    change: &mut Change<'_>,
    page: &str,
    frame: Option<String>,
    at: (f64, f64),
    text: &str,
) -> IdeResult<String> {
    let text = said(text)?;
    let book = &change.state.design;
    let task = if page == WHOLE_BOOK {
        if let Some(entry) = frame.as_ref().filter(|id| !book.entries.iter().any(|e| e.id == **id)) {
            return Err(IdeError::not_found(format!("There is no entry {entry} in the design book")));
        }
        None
    } else {
        let task = book.pages[page_at(book, page)?].task;
        if let Some(frame) = &frame
            && book.frames[frame_at(book, frame)?].page != page
        {
            return Err(IdeError::invalid("That frame is on another page"));
        }
        task
    };
    let place = |n: f64| if n.is_finite() { n.clamp(0.0, 1.0) } else { 0.0 };
    // On the canvas itself a comment sits where it was put, not in a frame.
    let (x, y) = if frame.is_some() { (place(at.0), place(at.1)) } else { at };
    if !(x.is_finite() && y.is_finite()) {
        return Err(IdeError::invalid("A comment needs a place"));
    }
    let number =
        change.state.design.comments.iter().filter(|c| c.page == page).map(|c| c.number).max().unwrap_or(0) + 1;
    let id = new_id("comment");
    let first = message(change, task, text);
    let shown = frame.clone();
    change.state.design.comments.push(DesignComment {
        id: id.clone(),
        page: page.into(),
        frame,
        number,
        x,
        y,
        state: CommentState::Open,
        messages: vec![first],
    });
    present(change, page, shown.as_deref(), x, y);
    change.tasks.extend(task);
    Ok(id)
}

fn comment_at(book: &DesignBook, id: &str) -> IdeResult<usize> {
    book.comments
        .iter()
        .position(|c| c.id == id)
        .ok_or_else(|| IdeError::not_found(format!("There is no comment {id}")))
}

fn reply(change: &mut Change<'_>, id: &str, text: &str) -> IdeResult<()> {
    let text = said(text)?;
    let at = comment_at(&change.state.design, id)?;
    let task = change.state.design.comments[at].messages.first().and_then(|m| m.task);
    let answer = Message {
        reply_to: change.state.design.comments[at].messages.first().map(|m| m.id.clone()),
        ..message(change, task, text)
    };
    let draws = matches!(change.actor, Actor::Member { role: Role::Designer, .. });
    let author = change.author();
    let c = &mut change.state.design.comments[at];
    let own = first_author(c) == Some(&author);
    c.state = match c.state {
        // The Designer took it on.
        CommentState::Open if draws && !own => CommentState::Drawing,
        // Whoever asked is not satisfied yet.
        CommentState::Changed | CommentState::Resolved if own || author == "You" => CommentState::Open,
        state => state,
    };
    change.made = Some(answer.id.clone());
    c.messages.push(answer);
    let (page, frame, x, y) = (c.page.clone(), c.frame.clone(), c.x, c.y);
    present(change, &page, frame.as_deref(), x, y);
    change.tasks.extend(task);
    Ok(())
}

fn resolve(change: &mut Change<'_>, id: &str) -> IdeResult<()> {
    let at = comment_at(&change.state.design, id)?;
    let asked = first_author(&change.state.design.comments[at]).unwrap_or_default().to_owned();
    // Who drew the change doesn't decide that it is what the person meant.
    if asked == "You" && !change.is_person() {
        return Err(IdeError::new(
            ErrorKind::PermissionDenied,
            "The person closes their own comments. Reply to it instead.",
        ));
    }
    change.state.design.comments[at].state = CommentState::Resolved;
    change.made = Some(id.to_owned());
    Ok(())
}

fn offer(change: &mut Change<'_>, page: &str, question: &str, options: Vec<ChoiceOption>) -> IdeResult<()> {
    let question = named(question, "question")?;
    let at = page_at(&change.state.design, page)?;
    if options.len() < 2 {
        return Err(IdeError::invalid("A choice needs at least two designs"));
    }
    for (i, o) in options.iter().enumerate() {
        if options[..i].iter().any(|b| b.letter == o.letter) {
            return Err(IdeError::invalid(format!("Two designs are called {}", o.letter)));
        }
        let drawn = |f: &&DesignFrame| f.page == page && f.option.as_deref() == Some(&o.letter);
        if !change.state.design.frames.iter().any(|f| drawn(&f)) {
            return Err(IdeError::invalid(format!("Design {} has no frame on this page yet", o.letter)));
        }
    }
    if options.iter().filter(|o| o.pick).count() > 1 {
        return Err(IdeError::invalid("Recommend one design at most"));
    }
    let task = change.state.design.pages[at].task;
    note(change, format!("{} asked: {question}", voice(&change.author())), task);
    change.state.design.pages[at].choice = Some(DesignChoice {
        question,
        options,
        state: ChoiceState::Open,
        chosen: None,
        by: None,
        mix: None,
        at_ms: None,
    });
    change.tasks.extend(task);
    Ok(())
}

fn open_choice(change: &Change<'_>, page: &str) -> IdeResult<(usize, DesignChoice)> {
    let at = page_at(&change.state.design, page)?;
    let choice = change.state.design.pages[at]
        .choice
        .clone()
        .ok_or_else(|| IdeError::invalid("There is nothing to choose on this page"))?;
    Ok((at, choice))
}

/// Whether the page has options the person has not answered. A mix is with the Designer.
pub fn waits(page: &DesignPage) -> bool {
    page.choice.as_ref().is_some_and(|c| c.state == ChoiceState::Open && c.mix.is_none())
}

fn choose(change: &mut Change<'_>, page: &str, option: &str, asked: Option<&str>) -> IdeResult<()> {
    let asked = asked.map(str::trim).filter(|t| !t.is_empty());
    let (at, mut choice) = open_choice(change, page)?;
    let chosen = choice
        .options
        .iter()
        .find(|o| o.letter == option)
        .cloned()
        .ok_or_else(|| IdeError::not_found(format!("There is no design {option} here")))?;
    // The Lead doesn't change what the person picked.
    if choice.by.as_deref() == Some("You") && !change.is_person() {
        return Err(IdeError::new(ErrorKind::PermissionDenied, "The person already chose here. Ask them."));
    }
    let before = choice.chosen.replace(option.to_owned());
    choice.state = ChoiceState::Chosen;
    choice.by = Some(change.author());
    choice.at_ms = Some(change.now_ms);
    choice.mix = None;
    let (title, task) = (change.state.design.pages[at].title.clone(), change.state.design.pages[at].task);
    change.state.design.pages[at].choice = Some(choice);

    // The book: what the chosen frames draw is used, what the others draw is not.
    let drawn: Vec<(String, bool)> = change
        .state
        .design
        .frames
        .iter()
        .filter(|f| f.page == page)
        .filter_map(|f| Some((f.entry.clone()?, f.option.as_deref()? == option)))
        .collect();
    for (id, used) in &drawn {
        let kept = drawn.iter().any(|(other, u)| other == id && *u);
        if let Some(e) = change.state.design.entries.iter_mut().find(|e| e.id == *id) {
            if *used {
                e.state = DesignState::InUse;
            } else if !kept && e.state != DesignState::InUse {
                e.state = DesignState::Retired;
            }
        }
    }
    // The task it feeds builds the chosen one.
    let who = change.author();
    let mut line = format!("{} chose {option}, {}, for {title}", voice(&who), chosen.title);
    if let Some(before) = before.filter(|b| b != option) {
        line.push_str(&format!(" instead of {before}"));
    }
    if let Some(id) = task
        && let Some(record) = change.state.tasks.get_mut(&id)
    {
        let mark = format!("Design of {title}: ");
        record.includes.retain(|i| !i.starts_with(&mark));
        let mut include = format!("{mark}{option}, {}", chosen.title);
        if let Some(asked) = asked {
            include.push_str(&format!(". Change in it: {asked}"));
        }
        record.includes.push(include);
        record.card.revision += 1;
        line.push_str(&format!(". It goes into #{id}"));
        change.touch(id);
    }
    note(change, line, task);
    // What to change is asked on the chosen drawing, where the Designer answers.
    if let Some(asked) = asked {
        let shown = |f: &&DesignFrame| f.page == page && f.option.as_deref() == Some(option);
        let frame = change.state.design.frames.iter().find(shown).map(|f| f.id.clone());
        let at = if frame.is_some() { NOTE_AT } else { (0.0, 0.0) };
        comment(change, page, frame, at, asked)?;
    }
    change.made = Some(page.to_owned());
    Ok(())
}

/// The candidate of the page's task that can be looked at now.
fn built_now(change: &Change<'_>, page: usize) -> IdeResult<(u32, String)> {
    let design = &change.state.design.pages[page];
    let task = design.task.ok_or_else(|| IdeError::invalid(format!("No task builds {}", design.title)))?;
    let letter = change.state.tasks.get(&task).and_then(|t| t.card.candidate.clone());
    let letter = letter.ok_or_else(|| IdeError::invalid(format!("#{task} has nothing built yet")))?;
    Ok((task, letter))
}

fn compare(
    change: &mut Change<'_>,
    page: &str,
    picture: Option<String>,
    checked: Option<String>,
    differences: Vec<String>,
) -> IdeResult<()> {
    let at = page_at(&change.state.design, page)?;
    let (task, candidate) = built_now(change, at)?;
    if let Some(digest) = &picture
        && !change.proof.get(digest).is_some_and(|p| p.mime.starts_with("image/"))
    {
        return Err(IdeError::invalid(format!("{digest} is not a picture the factory recorded")));
    }
    let before = change.state.design.pages[at].built.as_ref();
    if before.is_some_and(|b| b.accepted && b.candidate == candidate) && !change.is_person() {
        return Err(IdeError::new(ErrorKind::PermissionDenied, "The person already said this one looks right."));
    }
    let trimmed = |text: String| Some(text.trim().to_owned()).filter(|t| !t.is_empty());
    let differences: Vec<String> = differences.into_iter().filter_map(trimmed).collect();
    let title = change.state.design.pages[at].title.clone();
    let found = match differences.len() {
        0 => "It matches".to_owned(),
        1 => "One thing differs".to_owned(),
        n => format!("{n} things differ"),
    };
    note(change, format!("{} held {title} beside its design. {found}", voice(&change.author())), Some(task));
    change.state.design.pages[at].built = Some(DesignBuilt {
        candidate,
        picture,
        checked: checked.and_then(trimmed),
        differences,
        by: change.author(),
        at_ms: change.now_ms,
        accepted: false,
    });
    change.touch(task);
    change.made = Some(page.to_owned());
    Ok(())
}

fn accept(change: &mut Change<'_>, page: &str, candidate: String) -> IdeResult<()> {
    let at = page_at(&change.state.design, page)?;
    let (task, now) = built_now(change, at)?;
    if now != candidate {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!("You looked at {candidate}. {now} is built now, so look at that one."),
        ));
    }
    let kept = change.state.design.pages[at].built.take().filter(|b| b.candidate == candidate);
    let (by, at_ms) = (change.author(), change.now_ms);
    change.state.design.pages[at].built = Some(match kept {
        Some(built) => DesignBuilt { accepted: true, ..built },
        None => DesignBuilt {
            candidate,
            picture: None,
            checked: None,
            differences: Vec::new(),
            by,
            at_ms,
            accepted: true,
        },
    });
    let title = change.state.design.pages[at].title.clone();
    note(change, format!("{} said {title} looks right", voice(&change.author())), Some(task));
    change.touch(task);
    change.made = Some(page.to_owned());
    Ok(())
}

fn mix(change: &mut Change<'_>, page: &str, text: &str) -> IdeResult<()> {
    let text = said(text)?;
    let (at, mut choice) = open_choice(change, page)?;
    choice.mix = Some(text.clone());
    choice.state = ChoiceState::Open;
    choice.chosen = None;
    choice.by = None;
    choice.at_ms = Some(change.now_ms);
    change.state.design.pages[at].choice = Some(choice);
    // Asked on the canvas, where the Designer works.
    let id = comment(change, page, None, (0.0, 0.0), &text)?;
    let task = change.state.design.pages[at].task;
    note(change, format!("{} asked for a mix: {text}", voice(&change.author())), task);
    change.made = Some(id);
    Ok(())
}

fn save_entry(change: &mut Change<'_>, mut entry: DesignEntry, why: &str) -> IdeResult<()> {
    entry.name = named(&entry.name, "design")?;
    let author = change.author();
    let content = match (&entry.frame, &entry.value) {
        (Some(frame), _) => change.state.design.frames[frame_at(&change.state.design, frame)?].html.clone(),
        (None, Some(value)) => value.clone(),
        (None, None) if entry.path.is_some() => entry.path.clone().unwrap_or_default(),
        (None, None) => return Err(IdeError::invalid("A design needs a value, a frame or a file")),
    };
    for used in &entry.uses {
        if *used == entry.id || !change.state.design.entries.iter().any(|e| e.id == *used) {
            return Err(IdeError::not_found(format!("There is no design {used} to be made of")));
        }
    }
    let digest = digest(&content);
    let known = change.state.design.entries.iter().position(|e| e.id == entry.id && !entry.id.is_empty());
    let (mut versions, number) = match known {
        Some(at) => {
            let old = &change.state.design.entries[at];
            // Someone else's newer version is not written over.
            if entry.version != old.version {
                return Err(IdeError::new(
                    ErrorKind::OutOfSync,
                    format!(
                        "You read version {} of {}. It is now at version {}. Nothing changed.",
                        entry.version, old.name, old.version
                    ),
                ));
            }
            (old.versions.clone(), old.version)
        }
        None => (Vec::new(), 0),
    };
    let changed = versions.last().is_none_or(|v| v.digest != digest);
    entry.version = if changed { number + 1 } else { number };
    if changed {
        versions.push(DesignVersion {
            number: entry.version,
            at_ms: change.now_ms,
            by: author.clone(),
            note: why.trim().to_owned(),
            digest,
        });
    }
    entry.versions = versions;
    if entry.id.is_empty() {
        entry.id = new_id("design");
    }
    let task = entry
        .frame
        .as_ref()
        .and_then(|f| change.state.design.frames.iter().find(|x| x.id == *f))
        .and_then(|f| change.state.design.pages.iter().find(|p| p.id == f.page))
        .and_then(|p| p.task);
    if let Some(frame) = &entry.frame
        && let Some(f) = change.state.design.frames.iter_mut().find(|f| f.id == *frame)
    {
        f.entry = Some(entry.id.clone());
    }
    if changed {
        note(change, format!("{} saved version {} of {}", voice(&author), entry.version, entry.name), task);
    }
    change.made = Some(entry.id.clone());
    match known {
        Some(at) => change.state.design.entries[at] = entry,
        None => change.state.design.entries.push(entry),
    }
    Ok(())
}

/// Names files to take into the book. The host reads them and fills the entries in, so a file
/// that can't be read says so on its entry.
fn add(change: &mut Change<'_>, paths: Vec<String>) -> IdeResult<()> {
    if paths.is_empty() {
        return Err(IdeError::invalid("No files were given"));
    }
    let mut added = 0;
    for path in paths {
        let path = path.trim().replace('\\', "/");
        if path.is_empty() || change.state.design.entries.iter().any(|e| e.path.as_deref() == Some(&path)) {
            continue;
        }
        change.state.design.entries.push(DesignEntry {
            id: new_id("design"),
            kind: kind_of(&path)
                .ok_or_else(|| IdeError::invalid(format!("{path} is not a design file that can be read")))?,
            name: name_of(&path),
            state: DesignState::Proposed,
            version: 0,
            value: None,
            frame: None,
            uses: Vec::new(),
            width: None,
            comments: 0,
            versions: Vec::new(),
            path: Some(path),
        });
        added += 1;
    }
    if added > 0 {
        let files = if added == 1 { "1 file".to_owned() } else { format!("{added} files") };
        note(change, format!("{} added {files}", voice(&change.author())), None);
    }
    Ok(())
}

/// Entries whose file the host still has to read.
pub fn unread(book: &DesignBook) -> Vec<(String, String)> {
    book.entries
        .iter()
        .filter(|e| e.version == 0 && e.versions.is_empty())
        .filter_map(|e| Some((e.id.clone(), e.path.clone()?)))
        .collect()
}

/// What a file is taken as; `None` for one the book can't show.
pub fn kind_of(path: &str) -> Option<DesignKind> {
    let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => Some(DesignKind::Screen),
        "png" | "jpg" | "jpeg" | "webp" | "gif" => Some(DesignKind::Screen),
        "svg" => Some(DesignKind::Asset),
        // Exported tokens.
        "css" | "json" => Some(DesignKind::Colour),
        _ => None,
    }
}

/// "booking-form.html" → "Booking form".
pub fn name_of(path: &str) -> String {
    let file = path.rsplit('/').next().unwrap_or(path);
    let stem = file.rsplit_once('.').map_or(file, |(s, _)| s);
    let mut out = String::new();
    let mut before = ' ';
    for c in stem.chars() {
        if matches!(c, '-' | '_' | '.' | ' ') {
            out.push(' ');
        } else if c.is_uppercase() && before.is_lowercase() {
            out.push(' ');
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
        before = c;
    }
    let flat = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = flat.chars();
    chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

/// What the host read from the project's files.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Gathered {
    pub entries: Vec<GatheredEntry>,
    /// What was left out and why.
    pub skipped: Vec<String>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GatheredEntry {
    pub kind: DesignKind,
    pub name: String,
    pub value: Option<String>,
    /// Drawn on the "Everything" page.
    pub html: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub path: String,
    /// Set when it answers an added file.
    pub entry: Option<String>,
}

/// The page that shows what the project had on day one.
pub const FIRST_PAGE: &str = "page-first";

/// Puts what was read into the book. Reading the same files again changes nothing; a changed
/// file becomes a new version, and what a member drew itself is left alone.
pub fn take_in(change: &mut Change<'_>, gathered: Gathered) -> IdeResult<()> {
    let now = change.now_ms;
    let mut new = 0;
    if gathered.entries.iter().any(|e| e.html.is_some()) && page_at(&change.state.design, FIRST_PAGE).is_err() {
        change.state.design.pages.push(DesignPage {
            id: FIRST_PAGE.into(),
            title: "Everything".into(),
            task: None,
            in_use: true,
            choice: None,
            built: None,
        });
    }
    for g in gathered.entries {
        let content = g.html.as_deref().or(g.value.as_deref()).unwrap_or(&g.path);
        let digest = digest(content);
        let book = &mut change.state.design;
        let id = g.entry.clone().unwrap_or_else(|| {
            format!("read-{}", &blake3::hash(format!("{:?}\0{}\0{}", g.kind, g.path, g.name).as_bytes()).to_hex()[..12])
        });
        let at = match book.entries.iter().position(|e| e.id == id) {
            Some(at) => at,
            None => {
                new += 1;
                book.entries.push(DesignEntry {
                    id: id.clone(),
                    kind: g.kind,
                    name: g.name.clone(),
                    state: DesignState::InUse,
                    version: 0,
                    value: None,
                    frame: None,
                    uses: Vec::new(),
                    width: None,
                    comments: 0,
                    versions: Vec::new(),
                    path: Some(g.path.clone()),
                });
                book.entries.len() - 1
            }
        };
        let entry = &book.entries[at];
        let known = entry.versions.iter().any(|v| v.digest == digest);
        let drawn_here = entry.versions.last().is_some_and(|v| v.by != "Factory");
        if known || drawn_here {
            continue;
        }
        let mut frame_id = entry.frame.clone();
        if let Some(html) = g.html {
            let (width, height) = (f64::from(g.width.unwrap_or(375)), f64::from(g.height.unwrap_or(600)));
            match frame_id.as_deref().and_then(|f| book.frames.iter_mut().find(|x| x.id == f)) {
                Some(frame) => {
                    frame.html = html;
                    frame.revision += 1;
                }
                None => {
                    // To the right of what is there.
                    let x = book
                        .frames
                        .iter()
                        .filter(|f| f.page == FIRST_PAGE)
                        .map(|f| f.x + f.width + 40.0)
                        .fold(0.0, f64::max);
                    let frame = DesignFrame {
                        id: format!("frame-{id}"),
                        page: FIRST_PAGE.into(),
                        title: g.name.clone(),
                        note: None,
                        x,
                        y: 0.0,
                        width,
                        height,
                        html,
                        holder: None,
                        option: None,
                        entry: Some(id.clone()),
                        revision: 1,
                    };
                    frame_id = Some(frame.id.clone());
                    book.frames.push(frame);
                }
            }
        }
        let entry = &mut book.entries[at];
        entry.kind = g.kind;
        entry.frame = frame_id;
        entry.value = g.value.or(entry.value.take());
        entry.width = g.width.or(entry.width);
        entry.version += 1;
        entry.versions.push(DesignVersion {
            number: entry.version,
            at_ms: now,
            by: "Factory".into(),
            note: format!("Read from {}", g.path),
            digest,
        });
    }
    if new > 0 {
        let what = if new == 1 { "1 design".to_owned() } else { format!("{new} designs") };
        note(change, format!("The project's own files gave {what}"), None);
    }
    for line in gathered.skipped {
        note(change, line, None);
    }
    let book = &mut change.state.design;
    book.revision += 1;
    book.saved_ms = Some(now);
    count_comments(book);
    Ok(())
}

/// Open comments on what draws each entry.
fn count_comments(book: &mut DesignBook) {
    for e in &mut book.entries {
        e.comments = book
            .comments
            .iter()
            .filter(|c| c.state != CommentState::Resolved)
            .filter(|c| match &c.frame {
                Some(id) if c.page == WHOLE_BOOK => *id == e.id,
                Some(id) => e.frame.as_ref() == Some(id),
                None => false,
            })
            .count() as u32;
    }
}

#[cfg(test)]
mod tests;
