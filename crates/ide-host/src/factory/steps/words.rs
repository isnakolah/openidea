//! What a call of a member is in plain words. One table for the agents' tools ([`of_tool`]), one
//! for the board's ([`of_board`]); a raw tool name is in none of what they make.

use super::super::{checks, git};
use super::model::{
    MaskedText, StepBody, StepCommit, StepEnd, StepFile, StepLeft, StepLines, StepNote, StepOf, StepRow, StepRowState,
    StepTests, StepTexts, StepVerb, WorkStep, WorkStepKind,
};
use super::store;
use base64::Engine as _;
use ide_agent::factory::BOARD;
use ide_agent::mcp::BUILTIN_MCP_NAME;
use ide_agent::{AgentEntry, AgentImage, AgentToolAttribution, AgentToolDiff, AgentToolStatus};
use ide_core::project_roots;
use ide_factory::secrets::{self, Hidden};
use ide_factory::{CommitSheet, CommitState, RepositoryId, Role, SheetFile};
use ide_mcp::descriptors::{Surface, descriptor};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

/// The raw end of an output that is looked at. It is kept in memory only.
pub(super) const RAW: usize = 64 * 1024;
/// A diff longer than this is cut before it is masked.
const RAW_DIFF: usize = 256 * 1024;
/// Masking one body may take this long. A build for tests is many times slower.
const SLOW: Duration = if cfg!(debug_assertions) { Duration::from_secs(5) } else { Duration::from_millis(200) };
const OBJECT: usize = 200;
/// What a card has room for.
const ACTIVITY: usize = 80;
const ROWS: usize = 200;

/// What the factory's record says of a task.
#[derive(Clone, Debug, Default)]
pub(super) struct Facts {
    pub repository: Option<RepositoryId>,
    pub build: Option<String>,
    pub tests: Option<String>,
    /// The criteria by their ids, in their order.
    pub checks: Vec<(String, String)>,
    /// The files of the change, from the top of its repository.
    pub files: Vec<String>,
    /// The first and the last commit of the change.
    pub commits: Option<(String, String)>,
}

/// What is known where a call was made.
pub(super) struct Ground<'a> {
    pub place: &'a Path,
    /// `place` without links, when it is another path.
    pub real: &'a Path,
    pub hidden: &'a Hidden,
    pub role: Role,
    pub facts: &'a Facts,
    /// The page that is open in the member's browser.
    pub page: Option<&'a str>,
    pub now_ms: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Picture {
    pub ending: &'static str,
    pub bytes: Vec<u8>,
}

/// A step on its way to its list: without number, member and task.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Draft {
    pub step: WorkStep,
    pub body: StepBody,
    pub picture: Option<Picture>,
    /// The page it opened, as it is.
    pub page: Option<String>,
    /// Its texts are left out until the values to hide in them are known.
    pub withheld: bool,
}

impl Draft {
    pub fn new(kind: WorkStepKind, verb: StepVerb) -> Self {
        Self { step: WorkStep::new(kind, verb), body: StepBody::default(), picture: None, page: None, withheld: false }
    }

    /// Leaves only what was done, without any text of the member, a file or a command. `waits`: they
    /// may still come.
    pub fn withhold(&mut self, waits: bool) {
        self.step.texts = if waits { StepTexts::Waiting } else { StepTexts::NotKept };
        self.step.object = None;
        self.step.hidden = true;
        self.body = StepBody::default();
        self.picture = None;
        self.withheld = waits;
    }

    /// Its content can't be shown; that there was one is said.
    fn hide(&mut self) {
        self.body.diff = None;
        self.body.output = None;
        self.body.hidden_lines.clear();
        self.step.hidden = true;
    }
}

// ---------------------------------------------------------------------------------------------
// The agents' tools

/// Which tool was called, as far as anyone can tell.
struct Called<'a> {
    server: Option<&'a str>,
    name: Option<&'a str>,
}

impl<'a> Called<'a> {
    fn of(title: &'a str, attribution: Option<&'a AgentToolAttribution>) -> Self {
        if let Some(a) = attribution
            && a.mcp_server.is_some()
        {
            return Self { server: a.mcp_server.as_deref(), name: a.mcp_tool.as_deref() };
        }
        let title = title.trim();
        if let Some((server, name)) = title.strip_prefix("mcp__").and_then(|rest| rest.split_once("__")) {
            return Self { server: Some(server), name: Some(name) };
        }
        // As some agents write it.
        if let Some((server, name)) = title.split_once(": ")
            && (server == BOARD || server.eq_ignore_ascii_case(BUILTIN_MCP_NAME))
        {
            return Self { server: Some(server), name: name.split_whitespace().next() };
        }
        let bare = title.split(|c: char| !(c.is_ascii_lowercase() || c == '_')).next().unwrap_or_default();
        let is_board = bare.starts_with("board_") || bare.starts_with("design_");
        Self { server: is_board.then_some(BOARD), name: is_board.then_some(bare) }
    }

    fn is_board(&self) -> bool {
        self.server == Some(BOARD)
    }

    fn is_ide(&self) -> bool {
        self.server.is_some_and(|s| s.eq_ignore_ascii_case(BUILTIN_MCP_NAME))
    }
}

/// A name as a person writes it: `my_tracker` is "my tracker".
fn readable(name: &str) -> String {
    let words = name.split(['_', '-', '.', ':', '/']).filter(|w| !w.is_empty());
    words.collect::<Vec<_>>().join(" ")
}

/// The step that a call of an agent is; `None` when nobody needs to see it, and for the board's
/// tools, which [`of_board`] knows better.
pub(super) fn of_tool(entry: &AgentEntry, ground: &Ground<'_>) -> Option<Draft> {
    let AgentEntry::Tool {
        title,
        kind,
        status,
        locations,
        images,
        output,
        diffs,
        started_ms,
        ended_ms,
        command,
        focus,
        surface,
        attribution,
        compaction,
        ..
    } = entry
    else {
        return None;
    };
    let called = Called::of(title, attribution.as_deref());
    if compaction.is_some() || called.is_board() || matches!(kind.as_str(), "think" | "switch_mode") {
        return None;
    }
    let known = called.name.filter(|_| called.is_ide()).and_then(descriptor);
    let surface = surface.as_deref().map(String::as_str).or(known.map(|d| d.surface.as_str()));
    let surface = surface.filter(|s| *s != Surface::None.as_str());
    let kind = match (kind.as_str(), known) {
        ("other" | "", Some(known)) => known.kind.as_str(),
        (kind, _) => kind,
    };
    let end = match status {
        AgentToolStatus::Completed => Some(StepEnd::Done),
        AgentToolStatus::Failed => Some(StepEnd::Failed),
        AgentToolStatus::Pending | AgentToolStatus::Running => None,
    };
    // A command that is still being written may end within a secret.
    let command = command.as_deref().map(|c| whole(c, *status == AgentToolStatus::Pending));
    let raw = Raw { text: output.as_deref().unwrap_or_default(), grows: end.is_none() };
    let paths: Vec<&Path> = locations.iter().map(|p| p.0.as_path()).collect();
    let is_foreign = called.server.is_some() && !called.is_ide();

    let mut draft = if !diffs.is_empty() || matches!(kind, "edit" | "move" | "delete") {
        edit(kind, diffs, &paths, raw, ground)
    } else if is_foreign {
        used(called.server, ground)
    } else if matches!(surface, Some("browser" | "preview")) || (surface == Some("game") && !images.is_empty()) {
        page(kind, title, raw, images, &paths, ground, surface != Some("game"))
    } else if surface == Some("build") {
        run(command, true, raw, end, ground)
    } else {
        match kind {
            "execute" => run(command, false, raw, end, ground),
            "read" => read(&paths, focus.as_ref().and_then(|f| f.line), raw, ground),
            "search" => {
                let mut draft = Draft::new(WorkStepKind::Read, StepVerb::Search);
                put_output(&mut draft, raw, ground.hidden);
                draft
            }
            "fetch" => page(kind, title, raw, images, &paths, ground, true),
            _ => {
                let skill = attribution.as_deref().and_then(|a| a.skill_name.as_deref());
                used(if called.is_ide() { Some("OpenIDEA") } else { skill }, ground)
            }
        }
    };
    let step = &mut draft.step;
    step.started_ms = started_ms.unwrap_or(ground.now_ms);
    step.end = end;
    step.ended_ms = end.map(|_| ended_ms.unwrap_or(ground.now_ms).max(step.started_ms));
    Some(draft)
}

fn used(what: Option<&str>, ground: &Ground<'_>) -> Draft {
    let mut draft = Draft::new(WorkStepKind::Other, StepVerb::Use);
    // Masked first: a name that is a secret is none any more once its signs are gone.
    draft.step.object = what.map(|w| MaskedText::of(w, ground.hidden).part(readable).short(OBJECT));
    draft
}

/// `path` as a step names it: from the member's folder on, or its last part when it is elsewhere.
pub(super) fn relative(path: &Path, ground: &Ground<'_>) -> String {
    let last = || path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let whole = project_roots::resolve(ground.place, path);
    let inside = [ground.place, ground.real].into_iter().find_map(|folder| whole.strip_prefix(folder).ok());
    match inside {
        Some(path) if path.as_os_str().is_empty() => last(),
        Some(path) if path.components().all(|c| matches!(c, std::path::Component::Normal(_))) => {
            path.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
        }
        _ => last(),
    }
}

fn file_name(path: &str, hidden: &Hidden) -> MaskedText {
    MaskedText::of(path.rsplit('/').next().unwrap_or(path), hidden).short(OBJECT)
}

fn file(path: String) -> StepFile {
    StepFile { path, lines: None, added: None, removed: None }
}

fn edit(kind: &str, diffs: &[AgentToolDiff], paths: &[&Path], raw: Raw<'_>, ground: &Ground<'_>) -> Draft {
    let mut files: Vec<StepFile> = Vec::new();
    for diff in diffs {
        let path = relative(&diff.path.0, ground);
        let lines = diff.preview.as_ref().filter(|p| p.numbered).and_then(|p| lines_of(&p.patch));
        match files.iter_mut().find(|f| f.path == path) {
            Some(file) => {
                file.added = file.added.map(|n| n + diff.added);
                file.removed = file.removed.map(|n| n + diff.removed);
            }
            None => files.push(StepFile { path, lines, added: Some(diff.added), removed: Some(diff.removed) }),
        }
    }
    if files.is_empty() {
        files.extend(paths.iter().take(1).map(|p| file(relative(p, ground))));
    }
    let is_new = |d: &AgentToolDiff| {
        d.preview.as_ref().is_some_and(|p| p.numbered) && d.removed == 0 && d.old_text.as_deref() == Some("")
    };
    let is_gone = |d: &AgentToolDiff| {
        d.preview.as_ref().is_some_and(|p| p.numbered) && d.added == 0 && d.new_text.as_deref() == Some("")
    };
    let verb = match () {
        () if kind == "delete" => StepVerb::Delete,
        () if !diffs.is_empty() && diffs.iter().all(is_new) => StepVerb::Write,
        () if !diffs.is_empty() && diffs.iter().all(is_gone) => StepVerb::Delete,
        () => StepVerb::Edit,
    };
    let mut draft = Draft::new(WorkStepKind::Edit, verb);
    let step = &mut draft.step;
    step.object = files.first().map(|f| file_name(&f.path, ground.hidden));
    if let [one] = files.as_slice() {
        step.path = Some(one.path.clone());
        step.lines = one.lines;
    } else {
        step.count = (files.len() > 1).then_some(files.len() as u32);
    }
    let sum = |of: fn(&StepFile) -> Option<u32>| files.iter().filter_map(of).reduce(|a, b| a + b);
    step.added = sum(|f| f.added);
    step.removed = sum(|f| f.removed);
    // A diff that is still being written may end within a secret, so it is shown when it is whole.
    if !raw.grows {
        put_diff(&mut draft, diffs, &files, ground);
    }
    if files.iter().any(|f| secrets::by_name(&f.path)) && files.len() == 1 {
        draft.hide();
    } else {
        draft.body.files = files;
    }
    draft
}

fn put_diff(draft: &mut Draft, diffs: &[AgentToolDiff], files: &[StepFile], ground: &Ground<'_>) {
    let mut text = String::new();
    // Hunks of one file stand together under its name.
    for file in files {
        let own = diffs.iter().filter(|d| relative(&d.path.0, ground) == file.path);
        let patches: Vec<&str> = own.filter_map(|d| d.preview.as_ref()).map(|p| p.patch.as_str()).collect();
        if patches.iter().any(|p| !p.is_empty()) {
            text.push_str(&format!("--- a/{0}\n+++ b/{0}\n", file.path));
            for patch in patches.iter().filter(|p| !p.is_empty()) {
                text.push_str(patch.trim_end_matches('\n'));
                text.push('\n');
            }
        }
    }
    let texts: Vec<&str> =
        diffs.iter().flat_map(|d| [d.old_text.as_deref(), d.new_text.as_deref()]).flatten().collect();
    mask_diff(draft, &text, &texts, ground.hidden);
}

fn mask_diff(draft: &mut Draft, text: &str, texts: &[&str], hidden: &Hidden) {
    if text.is_empty() {
        return;
    }
    let text = store::cut_diff(text, RAW_DIFF);
    let Some(masked) = in_time(|| secrets::mask_diff_hiding(&text, texts, hidden)) else { return draft.hide() };
    draft.step.hidden |= !masked.lines.is_empty();
    draft.body.diff = Some(MaskedText::made(masked).part(|text| store::cut_diff(text, store::OUTPUT)));
}

/// The lines of the new file that a patch is about.
fn lines_of(patch: &str) -> Option<StepLines> {
    let hunks = patch.lines().filter_map(|line| {
        let (_, new) = line.strip_prefix("@@ -")?.split_once(" +")?;
        let mut numbers = new.split_whitespace().next()?.split(',');
        let from = numbers.next()?.parse::<u32>().ok()?.saturating_sub(1);
        let long = numbers.next().map_or(Some(1), |n| n.parse::<u32>().ok())?;
        Some(StepLines { from, to: from + long.saturating_sub(1) })
    });
    hunks.reduce(|a, b| StepLines { from: a.from.min(b.from), to: a.to.max(b.to) })
}

fn read(paths: &[&Path], line: Option<u32>, raw: Raw<'_>, ground: &Ground<'_>) -> Draft {
    let mut files: Vec<String> = Vec::new();
    for path in paths.iter().map(|p| relative(p, ground)) {
        if !files.contains(&path) {
            files.push(path);
        }
    }
    let verb = if files.is_empty() { StepVerb::Look } else { StepVerb::Read };
    let mut draft = Draft::new(WorkStepKind::Read, verb);
    draft.step.object = files.first().map(|path| file_name(path, ground.hidden));
    draft.step.count = (files.len() > 1).then_some(files.len() as u32);
    if let [one] = files.as_slice() {
        draft.step.path = Some(one.clone());
        draft.step.lines = line.map(|n| StepLines { from: n, to: n });
    }
    if files.iter().any(|f| secrets::by_name(f)) {
        draft.hide();
        if files.len() == 1 {
            return draft;
        }
    } else {
        put_output(&mut draft, raw, ground.hidden);
    }
    draft.body.files = files.into_iter().map(file).collect();
    if let ([one], true) = (draft.body.files.as_mut_slice(), draft.step.lines.is_some()) {
        one.lines = draft.step.lines;
    }
    draft
}

/// Whether `command` runs `wanted`, alone or after others (`cd web && pnpm build`).
fn runs(command: &str, wanted: Option<&str>) -> bool {
    let Some(wanted) = wanted.map(str::trim).filter(|w| !w.is_empty()) else { return false };
    command.trim() == wanted || command.split("&&").any(|part| part.trim() == wanted)
}

fn run(command: Option<&str>, builds: bool, raw: Raw<'_>, end: Option<StepEnd>, ground: &Ground<'_>) -> Draft {
    let line = command.unwrap_or_default();
    let plain = checks::plain(raw.text);
    let counts = checks::counts(&plain);
    let is_build = builds || runs(line, ground.facts.build.as_deref());
    let is_test = !is_build && (counts.is_some() || runs(line, ground.facts.tests.as_deref()));
    let mut draft = match () {
        () if is_build => Draft::new(WorkStepKind::Build, StepVerb::Build),
        () if is_test => Draft::new(WorkStepKind::Tests, StepVerb::Test),
        () => Draft::new(WorkStepKind::Run, StepVerb::Run),
    };
    let step = &mut draft.step;
    // "Built the project" says more than the name of its build tool.
    let shown = command.filter(|c| !is_build && !c.trim().is_empty());
    step.object = shown.map(|c| MaskedText::of(c, ground.hidden).short(OBJECT));
    step.exit = plain.lines().rev().take(3).chain(plain.lines().take(1)).find_map(exit_code);
    if is_build && end == Some(StepEnd::Failed) {
        let errors = plain.lines().filter(|l| is_error(l)).map(str::trim).collect::<BTreeSet<_>>();
        step.count = (!errors.is_empty()).then_some(errors.len() as u32);
    }
    if is_test {
        step.tests = counts.map(|(passed, all)| StepTests {
            passed,
            failed: all.saturating_sub(passed),
            total: end.map(|_| all),
        });
        // Their names come from the output, so they wait for its end.
        if end.is_some() {
            draft.body.rows = checks::failing(&plain)
                .into_iter()
                .take(ROWS)
                .map(|test| StepRow {
                    state: StepRowState::Failed,
                    name: MaskedText::of(&test.name, ground.hidden),
                    message: test.why.map(|why| MaskedText::of(&why, ground.hidden)),
                    ms: None,
                })
                .collect();
        }
    }
    put_output(&mut draft, raw, ground.hidden);
    draft
}

/// The part of a text that can be masked for good.
fn whole(text: &str, grows: bool) -> &str {
    if grows { secrets::settled(text) } else { text }
}

/// "Exit code 1", as agents write it above or below an output.
fn exit_code(line: &str) -> Option<i32> {
    let line = line.trim().trim_matches(['(', ')', '[', ']']).to_ascii_lowercase();
    let rest = ["exit code", "exited with code", "exit status"].iter().find_map(|start| line.strip_prefix(start))?;
    rest.trim_start_matches([':', ' ']).split_whitespace().next()?.trim_end_matches(['.', ',']).parse().ok()
}

/// As compilers mark an error: `error: …`, `error[E0308]: …`, `a.cs(3,1): error CS0103: …`.
fn is_error(line: &str) -> bool {
    let line = line.trim();
    let starts = line.strip_prefix("error").is_some_and(|rest| rest.starts_with([':', '[']));
    // Cargo's last line counts the others.
    (starts || line.contains(": error ") || line.contains(": error:")) && !line.contains("could not compile")
}

/// The first address in a text, as it is.
fn address(text: &str) -> Option<&str> {
    let at = ["https://", "http://", "file://"].iter().filter_map(|start| text.find(start)).min()?;
    let rest = &text[at..];
    let end = rest
        .find(|c: char| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\'' | '`' | '<' | '>' | ')' | ']'));
    Some(rest[..end.unwrap_or(rest.len())].trim_end_matches(['.', ',', ';', ':']))
}

/// An address as people say it: "localhost:5174/checkout". What stands after the path is left out.
fn said_address(address: &str) -> &str {
    let bare = address.split(['?', '#']).next().unwrap_or(address);
    if bare.starts_with("file://") {
        return bare.trim_end_matches('/').rsplit('/').next().unwrap_or_default();
    }
    bare.split_once("://").map_or(bare, |(_, rest)| rest).trim_end_matches('/')
}

fn page(
    kind: &str,
    title: &str,
    raw: Raw<'_>,
    images: &[AgentImage],
    paths: &[&Path],
    ground: &Ground<'_>,
    is_browser: bool,
) -> Draft {
    let opened = address(title).filter(|_| kind == "fetch").or_else(|| {
        // The title may leave it out; the browser says where it is now.
        address(raw.text).filter(|_| kind == "fetch" && !raw.grows)
    });
    let verb = if kind == "fetch" { StepVerb::Open } else { StepVerb::Look };
    let mut draft = Draft::new(WorkStepKind::Page, verb);
    let at = opened.or(ground.page);
    let shown = at.map(said_address).filter(|a| !a.is_empty());
    let own = paths.first().map(|p| relative(p, ground));
    draft.step.object = match (shown, &own) {
        (Some(address), _) => Some(MaskedText::of(address, ground.hidden).short(OBJECT)),
        (None, Some(path)) => Some(file_name(path, ground.hidden)),
        (None, None) => None,
    };
    draft.page = opened.map(str::to_owned);
    let bare = |a: &str| a.split(['?', '#']).next().unwrap_or(a).to_owned();
    let is_secret = at.is_some_and(|a| a.starts_with("file:") && secrets::by_name(&bare(a)))
        || own.as_deref().is_some_and(secrets::by_name);
    if is_secret {
        draft.hide();
        return draft;
    }
    put_output(&mut draft, raw, ground.hidden);
    // Nobody can mask a picture. The Tester's browser shows the product only.
    if ground.role == Role::Tester && !raw.grows && is_browser {
        draft.picture = images.last().and_then(picture);
    }
    draft
}

fn picture(image: &AgentImage) -> Option<Picture> {
    if image.data.len() > store::PICTURE * 4 / 3 + 4 {
        return None;
    }
    let ending = match image.media_type() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => return None,
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(image.data.trim()).ok()?;
    (bytes.len() <= store::PICTURE).then_some(Picture { ending, bytes })
}

// ---------------------------------------------------------------------------------------------
// Outputs

#[derive(Clone, Copy)]
struct Raw<'a> {
    text: &'a str,
    /// More of it will come.
    grows: bool,
}

/// Runs a masker; `None` when it fails or takes too long. Then nothing of the text is shown.
fn in_time<T>(mask: impl FnOnce() -> T) -> Option<T> {
    let began = Instant::now();
    let done = catch_unwind(AssertUnwindSafe(mask)).ok()?;
    (began.elapsed() <= SLOW).then_some(done)
}

/// The end of `text` that is at most `most` bytes long, and whether something was cut off.
pub(super) fn end_of(text: &str, most: usize) -> (&str, bool) {
    if text.len() <= most {
        return (text, false);
    }
    let mut at = text.len() - most;
    while !text.is_char_boundary(at) {
        at += 1;
    }
    (&text[at..], true)
}

/// Puts the end of an output into the body, masked as a whole.
fn put_output(draft: &mut Draft, raw: Raw<'_>, hidden: &Hidden) {
    let (mut text, mut is_cut) = end_of(raw.text, RAW);
    let mut earlier = raw.text[..raw.text.len() - text.len()].matches('\n').count();
    if !is_cut && let Some(rest) = text.strip_prefix('…') {
        // The agent has cut it already.
        (text, is_cut) = (rest, true);
    }
    if is_cut {
        // The beginning of its first line is missing, and with it perhaps what tells a secret.
        text = text.split_once('\n').map_or("", |(_, rest)| rest);
        earlier += 1;
    }
    let text = whole(text, raw.grows).trim_end_matches(['\n', '\r']);
    if text.trim().is_empty() {
        return;
    }
    let Some(masked) = in_time(|| secrets::mask_output(text, hidden)) else { return draft.hide() };
    let lines = masked.lines.clone();
    let mut left_out = 0;
    let kept = MaskedText::made(masked).part(|text| {
        let (end, n) = store::cut_output(text);
        left_out = n;
        end.to_owned()
    });
    draft.step.hidden |= !lines.is_empty();
    draft.body.hidden_lines = lines.iter().filter_map(|n| n.checked_sub(left_out as u32)).collect();
    draft.body.earlier_lines = (earlier + left_out) as u32;
    draft.body.output = Some(kept);
}

// ---------------------------------------------------------------------------------------------
// The board's tools

/// The step that a call of a board tool is; `None` for what only reads or talks.
pub(super) fn of_board(name: &str, args: &Value, ground: &Ground<'_>) -> Option<Draft> {
    let text = |key: &str| args.get(key).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty());
    let clean = |t: &str| MaskedText::of(t, ground.hidden);
    let new = |kind, verb, object: Option<MaskedText>| {
        let mut draft = Draft::new(kind, verb);
        draft.step.object = object.map(|o| o.short(OBJECT));
        draft.step.started_ms = ground.now_ms;
        draft
    };
    let task = || args.get("task").and_then(Value::as_u64).map(|n| clean(&format!("#{n}")));
    Some(match name {
        "board_check" => new(WorkStepKind::Criteria, StepVerb::Check, None),
        "board_result" => {
            let mut draft = new(WorkStepKind::Criteria, StepVerb::Check, None);
            let results = args.get("results").and_then(Value::as_array);
            let mut states = BTreeMap::new();
            for result in results.into_iter().flatten() {
                let said = |key: &str| result.get(key).and_then(Value::as_str);
                let (Some(id), Some(state)) = (said("check"), said("state")) else { continue };
                let state = match state {
                    "passed" => StepRowState::Passed,
                    "failed" => StepRowState::Failed,
                    _ => StepRowState::Waiting,
                };
                states.insert(id.to_owned(), Checked { state, message: said("note").map(clean), ms: None });
            }
            put_criteria(&mut draft, &states, ground);
            draft
        }
        "board_built" => new(WorkStepKind::Talk, StepVerb::HandOver, None),
        "board_push" => new(WorkStepKind::Run, StepVerb::Run, text("command").map(clean)),
        "board_review" => {
            let mut draft = new(WorkStepKind::Review, StepVerb::Review, None);
            let findings = args.get("findings").and_then(Value::as_array);
            draft.body.notes = findings.into_iter().flatten().filter_map(|f| note(f, "path", ground)).collect();
            draft.step.count = Some(draft.body.notes.len() as u32).filter(|n| *n > 0);
            draft.body.output = text("summary").map(clean);
            draft
        }
        "board_comment" if text("file").is_some() => {
            let note = note(args, "file", ground)?;
            let mut draft =
                new(WorkStepKind::Review, StepVerb::Note, text("file").map(|f| file_name(f, ground.hidden)));
            draft.step.count = Some(1);
            draft.body.notes = vec![note];
            draft
        }
        "design_comment" => new(WorkStepKind::Review, StepVerb::Note, None),
        "board_comment" if text("text").is_some() => new(WorkStepKind::Talk, StepVerb::Answer, None),
        "board_propose" => new(WorkStepKind::Plan, StepVerb::Plan, text("title").map(clean)),
        "board_rule" => new(WorkStepKind::Plan, StepVerb::Plan, None),
        "board_land" => new(WorkStepKind::Plan, StepVerb::Plan, task()),
        "board_assign" => new(WorkStepKind::Plan, StepVerb::Assign, task()),
        "board_repository" => {
            let named = ["name", "repository"].iter().find_map(|key| text(key));
            new(WorkStepKind::Plan, StepVerb::Repository, named.map(clean))
        }
        "board_wrong_repository" => new(WorkStepKind::Talk, StepVerb::Ask, None),
        "board_learned" | "board_brief" => new(WorkStepKind::Plan, StepVerb::Brief, None),
        // Without an object the person is asked.
        "board_ask" => {
            let whom = text("to").filter(|to| !to.eq_ignore_ascii_case("person"));
            let whom = whom.or((text("to").is_none() && args.is_object()).then_some("Lead"));
            let mut draft = new(WorkStepKind::Talk, StepVerb::Ask, whom.map(|w| clean(&readable(w))));
            draft.body.output = text("question").map(clean);
            draft
        }
        "board_access" | "board_stuck" => {
            let mut draft = new(WorkStepKind::Talk, StepVerb::Ask, Some(clean("Lead")));
            draft.body.output = ["why", "reason"].iter().find_map(|key| text(key)).map(clean);
            draft
        }
        "design_read" => new(WorkStepKind::Read, StepVerb::Read, Some(clean(DESIGN))),
        "design_draw" => {
            let new_one = text("new").or_else(|| text("as"));
            let title = new_one.or_else(|| text("title")).map(str::to_owned);
            let title = title.or_else(|| text("at").or_else(|| text("copy")).map(frame_word));
            let verb = if new_one.is_some() || text("copy").is_some() { StepVerb::Write } else { StepVerb::Edit };
            new(WorkStepKind::Other, verb, Some(clean(title.as_deref().unwrap_or(DESIGN))))
        }
        "design_page" => new(WorkStepKind::Other, StepVerb::Edit, Some(clean(DESIGN))),
        "design_compare" => new(WorkStepKind::Review, StepVerb::Review, Some(clean(DESIGN))),
        // A Tester only looks, unless it gives a picture.
        "design_capture" => {
            let is_picture = text("picture").is_some();
            let looks = args.get("check").and_then(Value::as_bool) == Some(true) || ground.role == Role::Tester;
            if looks && !is_picture {
                return Some(new(WorkStepKind::Review, StepVerb::Review, Some(clean(DESIGN))));
            }
            let added = args.get("add").and_then(|add| add.get("title")).and_then(Value::as_str);
            let title = added.or_else(|| text("title")).map(str::to_owned);
            let title = title.or_else(|| match args.get("screens")?.as_array()?.as_slice() {
                [one] => one.as_str().map(frame_word),
                _ => None,
            });
            new(WorkStepKind::Other, StepVerb::Write, Some(clean(title.as_deref().unwrap_or(DESIGN))))
        }
        "design_offer" => new(WorkStepKind::Other, StepVerb::Use, Some(clean("Designs"))),
        _ => return None,
    })
}

/// What is drawn on or looked at when no frame has a name.
const DESIGN: &str = "the design";

/// The frame of `page/frame/state`, as a person would call it.
fn frame_word(spot: &str) -> String {
    readable(spot.split('/').nth(1).unwrap_or(spot))
}

fn note(of: &Value, path: &str, ground: &Ground<'_>) -> Option<StepNote> {
    let text = of.get("text").and_then(Value::as_str)?;
    let path = of.get(path).and_then(Value::as_str).unwrap_or_default();
    let path = if path.is_empty() { String::new() } else { relative(Path::new(path), ground) };
    let line = of.get("line").and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok());
    Some(StepNote {
        path: MaskedText::of(&path, ground.hidden),
        line: line.map(|n| n.saturating_sub(1)),
        text: MaskedText::of(text, ground.hidden),
    })
}

/// How a criterion stands.
#[derive(Clone, Debug)]
pub(super) struct Checked {
    pub state: StepRowState,
    pub message: Option<MaskedText>,
    pub ms: Option<f64>,
}

/// Fills in the criteria of the task: `states` are those that were looked at, by their ids.
pub(super) fn put_criteria(draft: &mut Draft, states: &BTreeMap<String, Checked>, ground: &Ground<'_>) {
    let checks = &ground.facts.checks;
    let row = |id: &str, name: &str| {
        let known = states.get(id);
        StepRow {
            state: known.map_or(StepRowState::Waiting, |k| k.state),
            name: MaskedText::of(name, ground.hidden),
            message: known.and_then(|k| k.message.clone()),
            ms: known.and_then(|k| k.ms),
        }
    };
    draft.body.rows = checks.iter().take(ROWS).map(|(id, name)| row(id, name)).collect();
    // One that the record does not have by this id is shown by it: ids are the host's own.
    let others = states.keys().filter(|id| !checks.iter().any(|(known, _)| known == *id));
    draft.body.rows.extend(others.take(ROWS).map(|id| row(id, id)));
    let count = |state| draft.body.rows.iter().filter(|r| r.state == state).count() as u32;
    let (passed, failed) = (count(StepRowState::Passed), count(StepRowState::Failed));
    let all = draft.body.rows.len() as u32;
    if all > 0 {
        draft.step.tests = Some(StepTests { passed, failed, total: Some(all) });
        draft.step.of = Some(StepOf { done: passed + failed, all });
    }
}

/// The Committer's step, from what it made of a hand-over.
pub(super) fn of_sheet(sheet: &CommitSheet, hidden: &Hidden, now_ms: f64) -> Draft {
    let mut draft = Draft::new(WorkStepKind::Commits, StepVerb::Sort);
    let file =
        |f: &SheetFile| StepFile { path: f.path.clone(), lines: None, added: Some(f.added), removed: Some(f.removed) };
    draft.body.commits = sheet
        .commits
        .iter()
        .map(|c| StepCommit { subject: MaskedText::of(&c.subject, hidden), files: c.files.iter().map(file).collect() })
        .collect();
    let left = |l: &ide_factory::LeftFile| StepLeft {
        path: l.file.path.clone(),
        reason: l.reason,
        why: MaskedText::of(&l.why, hidden),
    };
    draft.body.left = sheet.left.iter().map(left).collect();
    let committed: BTreeSet<&str> = sheet.commits.iter().flat_map(|c| &c.files).map(|f| f.path.as_str()).collect();
    let step = &mut draft.step;
    step.count = Some(sheet.commits.len() as u32);
    // The window reads the files that were left out from the difference.
    step.of = Some(StepOf { done: committed.len() as u32, all: (committed.len() + sheet.left.len()) as u32 });
    step.started_ms = now_ms;
    step.ended_ms = Some(now_ms);
    step.end = Some(if sheet.state == CommitState::HeldBack { StepEnd::Stopped } else { StepEnd::Done });
    draft
}

/// What a Reviewer's look at a file of the change shows: that file's part of the change.
pub(super) fn show_change(draft: &mut Draft, path: &str, ground: &Ground<'_>) {
    let Some((first, last)) = &ground.facts.commits else { return };
    if secrets::by_name(path) {
        return;
    }
    let (from, at) = (format!("{first}^"), format!(":(top,literal){path}"));
    let args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", &from, last, "--", &at];
    if let Ok(diff) = git::text(ground.place, &args) {
        let count = |sign: char, header: &str| {
            diff.lines().filter(|l| l.starts_with(sign) && !l.starts_with(header)).count() as u32
        };
        (draft.step.added, draft.step.removed) = (Some(count('+', "+++")), Some(count('-', "---")));
        draft.step.lines = lines_of(&diff);
        mask_diff(draft, &diff, &[], ground.hidden);
    }
}

// ---------------------------------------------------------------------------------------------
// Cards

/// What a card says of a member while it does this. The forms are those of `HOST_DOING` in
/// `src/features/factory/follow/hostDoing.ts`; for anything else it is empty.
pub(super) fn doing(step: &WorkStep) -> String {
    let object = step.object.as_ref().map(MaskedText::as_str).filter(|o| !o.is_empty());
    let with = |verb: &str| object.map(|o| format!("{verb} {o}"));
    let said = match step.verb {
        StepVerb::Read => match step.count {
            Some(n) if n > 1 => Some(format!("Reads {n} files")),
            _ => with("Reads").or_else(|| Some("Looks around".into())),
        },
        StepVerb::Edit | StepVerb::Write | StepVerb::Delete => with("Edits"),
        StepVerb::Run => with("Runs"),
        StepVerb::Test => Some("Runs the tests".into()),
        StepVerb::Check => Some("Checks the criteria".into()),
        StepVerb::Build => Some("Builds the project".into()),
        StepVerb::Open => with("Opens"),
        StepVerb::Look | StepVerb::Search => Some("Looks around".into()),
        StepVerb::Sort | StepVerb::Commit => Some("Sorts the changes".into()),
        StepVerb::Review | StepVerb::Note => with("Reviews"),
        StepVerb::Plan => Some("Writes the plan".into()),
        // Only the person is "you".
        StepVerb::Ask => object.is_none().then(|| "Asks you".into()),
        StepVerb::HandOver => Some("Hands over".into()),
        StepVerb::Assign
        | StepVerb::Answer
        | StepVerb::Think
        | StepVerb::Use
        | StepVerb::Repository
        | StepVerb::Brief => None,
    };
    said.unwrap_or_default()
}

/// [`doing`] for what a session has just begun; `None` when a card has nothing to say about it.
pub(in crate::factory) fn activity(entry: &AgentEntry) -> Option<String> {
    let AgentEntry::Tool { title, attribution, .. } = entry else { return None };
    let (nowhere, hidden, facts) = (PathBuf::new(), Hidden::default(), Facts::default());
    let ground = Ground {
        place: &nowhere,
        real: &nowhere,
        hidden: &hidden,
        role: Role::Lead,
        facts: &facts,
        page: None,
        now_ms: 0.0,
    };
    let called = Called::of(title, attribution.as_deref());
    // The arguments are not in the entry, so nobody knows here whom it asks.
    let board = called.name.filter(|name| called.is_board() && *name != "board_ask");
    let draft = match board {
        Some(name) => of_board(name, &Value::Null, &ground),
        None => of_tool(entry, &ground),
    };
    let said = draft.map(|d| doing(&d.step)).filter(|s| !s.is_empty())?;
    Some(if said.chars().count() > ACTIVITY {
        format!("{}…", said.chars().take(ACTIVITY - 1).collect::<String>().trim_end())
    } else {
        said
    })
}
