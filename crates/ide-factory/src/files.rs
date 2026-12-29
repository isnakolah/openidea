//! The versioned agreement under `.openidea/factory/`: what was agreed and how it ended, readable
//! without the database and travelling with the code.
//!
//! The record is the source; these files are written from it, each as a whole. Every digest ever
//! written is remembered, so anything else on disk is a hand edit: it is taken over where the
//! agreement is still open and otherwise left alone and reported, never overwritten.

use crate::limits::day;
use crate::model::*;
use crate::network::files as knowledge;
use crate::policy::AGREEMENT;
use crate::state::{State, TaskRecord};
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

/// Grows when the files change their meaning.
const FORMAT: u32 = 1;
const CONFIG: &str = "factory.toml";
const PLAN: &str = "plan.md";
const LOCK: &str = "checks.lock";
const VERSIONS: &str = "versions.jsonl";
/// In the data folder: where the files of an earlier agreement were put, by their path here.
pub(crate) const SET_BY: &str = "set-by.json";

/// Files by their path below `.openidea/factory/`.
pub(crate) type Files = BTreeMap<String, String>;

pub fn digest(text: &str) -> String {
    blake3::hash(text.as_bytes()).to_hex().to_string()
}

fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
        if out.len() >= 40 {
            break;
        }
    }
    let out = out.trim_end_matches('-');
    if out.is_empty() { "card".into() } else { out.into() }
}

// ---------------------------------------------------------------------------------------------
// A card

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Front {
    id: u32,
    title: String,
    size: TaskSize,
    priority: TaskPriority,
    #[serde(default)]
    after: Vec<u32>,
    #[serde(default)]
    may_touch: Vec<String>,
    #[serde(default)]
    must_not_touch: Vec<String>,
    /// Only when it is not the project's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    repository: Option<String>,
    created: String,
}

/// What a card file agrees on.
#[derive(Clone, Debug, PartialEq)]
pub struct Card {
    pub id: u32,
    pub title: String,
    pub size: TaskSize,
    pub priority: TaskPriority,
    pub after: Vec<u32>,
    pub may_touch: Vec<String>,
    pub must_not_touch: Vec<String>,
    /// `None` for the project's own.
    pub repository: Option<String>,
    pub goal: String,
    pub includes: Vec<String>,
    pub excludes: Vec<String>,
    pub checks: Vec<String>,
    pub person_judges: Vec<String>,
}

impl Card {
    pub(crate) fn of(task: &TaskRecord) -> Self {
        let lines = |list: &[String]| list.iter().map(|l| l.trim().to_owned()).filter(|l| !l.is_empty()).collect();
        Self {
            id: task.card.id,
            title: task.card.title.clone(),
            size: task.card.size,
            priority: task.card.priority,
            after: task.card.after.clone(),
            may_touch: task.may_touch.clone(),
            must_not_touch: task.must_not_touch.clone(),
            repository: task.repository().map(str::to_owned),
            goal: task.goal.trim().into(),
            includes: lines(&task.includes),
            excludes: lines(&task.excludes),
            checks: task.checks.iter().map(|k| k.text.trim().to_owned()).collect(),
            person_judges: lines(&task.person_judges),
        }
    }
}

/// The digest `checks.lock` keeps for the checks of a card.
pub fn checks_digest<T: AsRef<str>>(checks: &[T]) -> String {
    let mut hash = blake3::Hasher::new();
    for check in checks {
        hash.update(check.as_ref().trim().as_bytes());
        hash.update(b"\0");
    }
    format!("blake3:{}", hash.finalize().to_hex())
}

fn front<T: Serialize>(value: &T) -> String {
    let text = toml::to_string(value).unwrap_or_default();
    format!("+++\n{text}+++\n")
}

/// An item on one line, or with its further lines indented below it.
fn item(out: &mut String, mark: &str, text: &str) {
    let mut lines = text.trim().lines();
    let _ = writeln!(out, "{mark} {}", lines.next().unwrap_or_default().trim());
    for line in lines.filter(|l| !l.trim().is_empty()) {
        let _ = writeln!(out, "   {}", line.trim());
    }
}

fn list(out: &mut String, title: &str, items: &[String]) {
    if items.is_empty() {
        return;
    }
    let _ = writeln!(out, "\n## {title}");
    for text in items {
        item(out, "-", text);
    }
}

/// Free text that can't be mistaken for a section of its own.
fn prose(text: &str) -> String {
    text.lines()
        .map(|l| if l.starts_with(['#', '\\']) { format!("\\{l}") } else { l.to_owned() })
        .collect::<Vec<_>>()
        .join("\n")
}

fn unprose(text: &str) -> String {
    text.lines().map(|l| l.strip_prefix('\\').unwrap_or(l)).collect::<Vec<_>>().join("\n").trim().to_owned()
}

const GOAL: &str = "Goal";
const INCLUDES: &str = "Part of this card";
const EXCLUDES: &str = "Not part of this card";
const CHECKS: &str = "Checks";
const JUDGES: &str = "Only the person can judge";
const OUTCOME: &str = "Outcome";

fn card(state: &State, task: &TaskRecord) -> String {
    let card = Card::of(task);
    let mut out = front(&Front {
        id: card.id,
        title: card.title.clone(),
        size: card.size,
        priority: card.priority,
        after: card.after,
        may_touch: card.may_touch,
        must_not_touch: card.must_not_touch,
        repository: card.repository,
        created: day(task.created_ms),
    });
    let _ = writeln!(out, "\n# {}", card.title);
    if !card.goal.is_empty() {
        let _ = writeln!(out, "\n## {GOAL}\n{}", prose(&card.goal));
    }
    list(&mut out, INCLUDES, &card.includes);
    list(&mut out, EXCLUDES, &card.excludes);
    if !card.checks.is_empty() {
        let _ = writeln!(out, "\n## {CHECKS}");
        for (i, check) in card.checks.iter().enumerate() {
            item(&mut out, &format!("{}.", i + 1), check);
        }
    }
    list(&mut out, JUDGES, &card.person_judges);
    let outcome = outcome(state, task);
    list(&mut out, OUTCOME, &outcome);
    out
}

/// How a landed card ended, from the record.
fn outcome(state: &State, task: &TaskRecord) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(closed) = &task.card.closed {
        let on = day(closed.at_ms);
        out.push(match &closed.merged {
            Some(label) => format!("Merged outside the factory in {label}, seen on {on}."),
            None => format!("Marked done by the person on {on}. Nothing was merged by it."),
        });
        outcome_of_checks(&mut out, task);
        return out;
    }
    let Some(landing) = &task.landing else {
        if task.card.state == TaskState::Done {
            out.push("Done before the factory started.".into());
        }
        return out;
    };
    let commit: String = landing.commit.chars().take(12).collect();
    out.push(format!("Landed as Version {} on {}, commit `{commit}`.", landing.version, day(landing.at_ms)));
    outcome_of_checks(&mut out, task);
    for candidate in task.candidates.iter().filter(|k| k.state == CandidateState::Returned) {
        let why = candidate.note.as_deref().unwrap_or("no reason was recorded");
        out.push(format!("Candidate {} was sent back: {why}.", candidate.letter));
    }
    if let Some(cost) = task.card.cost_usd {
        out.push(format!("Cost: {}.", crate::limits::money(cost)));
    }
    let versions: Vec<u32> = state.versions.iter().filter(|v| v.task == Some(task.card.id)).map(|v| v.number).collect();
    if versions.len() > 1 {
        let all: Vec<String> = versions.iter().map(ToString::to_string).collect();
        out.push(format!("Its versions: {}.", all.join(", ")));
    }
    out
}

fn outcome_of_checks(out: &mut Vec<String>, task: &TaskRecord) {
    for (i, check) in task.checks.iter().enumerate() {
        let n = i + 1;
        let note = check.note.as_deref().map(|n| format!(": {}", n.trim())).unwrap_or_default();
        out.push(match check.state {
            CheckState::Passed => {
                let proof: Vec<String> = check
                    .proof
                    .iter()
                    .map(|p| format!("`{}`", p.digest.chars().take(12).collect::<String>()))
                    .collect();
                let candidate = check.candidate.as_deref().map(|c| format!(" on candidate {c}")).unwrap_or_default();
                let shown = if proof.is_empty() { String::new() } else { format!(". Proof: {}", proof.join(", ")) };
                format!("Check {n} passed{candidate}{shown}.")
            }
            CheckState::Failed => format!("Check {n} failed{note}."),
            CheckState::NoRunner | CheckState::NotRun | CheckState::Running => format!("Check {n} was not run{note}."),
        });
    }
}

/// Reads a card file back.
pub fn parse_card(text: &str) -> Result<Card, String> {
    let text = text.replace("\r\n", "\n");
    let rest = text.strip_prefix("+++\n").ok_or("it does not begin with +++")?;
    let (head, body) = rest.split_once("\n+++\n").ok_or("its first part does not end with +++")?;
    let front: Front = toml::from_str(head).map_err(|e| e.message().to_owned())?;
    let mut sections: Vec<(String, String)> = Vec::new();
    for line in body.lines() {
        if let Some(title) = line.strip_prefix("## ") {
            sections.push((title.trim().into(), String::new()));
        } else if let Some((_, text)) = sections.last_mut() {
            text.push_str(line);
            text.push('\n');
        }
    }
    let known = [GOAL, INCLUDES, EXCLUDES, CHECKS, JUDGES, OUTCOME];
    if let Some((title, _)) = sections.iter().find(|(t, _)| !known.contains(&t.as_str())) {
        return Err(format!("it has a section the factory does not know: {title}"));
    }
    let section = |title: &str| sections.iter().find(|(t, _)| t == title).map(|(_, s)| s.as_str()).unwrap_or_default();
    let items = |title: &str| -> Result<Vec<String>, String> {
        let mut out: Vec<String> = Vec::new();
        for line in section(title).lines().filter(|l| !l.trim().is_empty()) {
            let numbered = line.split_once(". ").filter(|(n, _)| n.parse::<u32>().is_ok()).map(|(_, t)| t);
            if let Some(text) = line.strip_prefix("- ").or(numbered) {
                out.push(text.trim().into());
            } else if let Some(last) = out.last_mut().filter(|_| line.starts_with([' ', '\t'])) {
                last.push('\n');
                last.push_str(line.trim());
            } else {
                return Err(format!("“{}” is not in the list under {title}", line.trim()));
            }
        }
        Ok(out)
    };
    Ok(Card {
        id: front.id,
        title: front.title,
        size: front.size,
        priority: front.priority,
        after: front.after,
        may_touch: front.may_touch,
        must_not_touch: front.must_not_touch,
        repository: front.repository,
        goal: unprose(section(GOAL)),
        includes: items(INCLUDES)?,
        excludes: items(EXCLUDES)?,
        checks: items(CHECKS)?,
        person_judges: items(JUDGES)?,
    })
}

// ---------------------------------------------------------------------------------------------
// The other files

#[derive(Debug, Serialize, Deserialize)]
struct Config {
    format: u32,
    project: String,
    title: String,
    kind: String,
    /// How the project is built, and how all of its tests run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    build: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tests: Option<String>,
    delegation: DelegationPart,
    limits: LimitsPart,
    #[serde(default)]
    team: Vec<TeamPart>,
}

#[derive(Debug, Serialize, Deserialize)]
struct DelegationPart {
    goal: String,
    branch: String,
    auto_land: bool,
    lead_may_add_tasks: bool,
    lead_may_add_specialists: bool,
    may_change: Vec<String>,
    by_request: Vec<String>,
    protected: Vec<String>,
    always_ask: Vec<String>,
    /// `merge`, or `pull-request` into `pull_request_target` (the default branch when unset).
    #[serde(default)]
    landing: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pull_request_target: Option<String>,
    /// Whether the factory's own files enter the history. An agreement that doesn't say has them there.
    #[serde(default)]
    own_files: OwnFiles,
    /// The same for what is known about the repositories. It is here only, unless the agreement says more.
    #[serde(default = "kept_out", skip_serializing_if = "is_kept_out")]
    knowledge_files: OwnFiles,
    #[serde(default)]
    commit: CommitPart,
    /// The steps of a new task, when they are not all of them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    steps: Option<WorkSteps>,
}

fn is_kept_out(own: &OwnFiles) -> bool {
    *own == OwnFiles::KeptOut
}

/// What the Committer keeps to.
#[derive(Debug, Serialize, Deserialize)]
#[serde(default)]
struct CommitPart {
    never: Vec<String>,
    larger_than_kb: u32,
    group: CommitGroup,
    message: CommitMessageStyle,
    last_line: CommitLastLine,
}

impl CommitPart {
    fn of(rules: &CommitRules) -> Self {
        Self {
            never: rules.never.clone(),
            larger_than_kb: rules.larger_than_kb,
            group: rules.group,
            message: rules.message,
            last_line: rules.last_line,
        }
    }
}

impl Default for CommitPart {
    fn default() -> Self {
        Self::of(&CommitRules::default())
    }
}

/// The project's own commands, as the plan had them when the team was started.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Commands {
    pub build: Option<String>,
    pub tests: Option<String>,
}

impl Commands {
    pub(crate) fn of(setup: &Setup) -> Self {
        let line = |c: &TriedCommand| c.command.as_deref().and_then(one_line);
        let facts = setup.facts.as_ref();
        Self { build: facts.and_then(|f| line(&f.build)), tests: facts.and_then(|f| line(&f.tests)) }
    }
}

fn one_line(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty() && !text.contains(['\n', '\r'])).then(|| text.to_owned())
}

/// How the project at `root` is built and tested, as its agreement says. Without one, or in one of
/// an earlier version, both are unknown and the caller finds out by itself. Reads a file.
pub fn commands(root: &Path) -> Commands {
    let read = std::fs::read_to_string(root.join(AGREEMENT).join(CONFIG));
    let known: Commands = read.ok().and_then(|text| toml::from_str(&text).ok()).unwrap_or_default();
    Commands { build: known.build.as_deref().and_then(one_line), tests: known.tests.as_deref().and_then(one_line) }
}

#[derive(Debug, Serialize, Deserialize)]
struct LimitsPart {
    builders: u32,
    testers: u32,
    spend_usd: Option<f64>,
    cpu_cores: Option<u32>,
    memory_gb: Option<f64>,
    disk_gb: Option<f64>,
    review: Option<String>,
    /// Where a quick task asks, when it is not where every factory begins.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    quick_tokens: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize)]
struct TeamPart {
    role: Role,
    count: u32,
    provider: String,
    model: Option<String>,
    effort: Option<String>,
    fallback: Vec<String>,
    when: String,
    responsibility: String,
    tools: Vec<String>,
}

fn config(state: &State, commands: &Commands) -> String {
    let (d, l) = (&state.delegation, &state.limits);
    let config = Config {
        format: FORMAT,
        project: state.project_id.clone(),
        title: state.title.clone(),
        kind: state.kind.clone(),
        build: commands.build.clone(),
        tests: commands.tests.clone(),
        delegation: DelegationPart {
            goal: d.goal.clone(),
            branch: d.branch.clone(),
            auto_land: d.auto_land,
            lead_may_add_tasks: d.lead_may_add_tasks,
            lead_may_add_specialists: d.lead_may_add_specialists,
            may_change: d.may_change.clone(),
            by_request: d.by_request.clone(),
            protected: d.protected.clone(),
            always_ask: d.always_ask.clone(),
            landing: match d.landing {
                LandingMode::Merge => "merge",
                LandingMode::PullRequest { .. } => "pull-request",
            }
            .into(),
            pull_request_target: match &d.landing {
                LandingMode::PullRequest { target } => target.clone(),
                LandingMode::Merge => None,
            },
            own_files: d.own_files,
            knowledge_files: d.knowledge_files,
            commit: CommitPart::of(&d.commit),
            steps: Some(d.steps).filter(|s| *s != WorkSteps::default()),
        },
        limits: LimitsPart {
            builders: l.builders,
            testers: l.testers,
            spend_usd: l.spend_usd,
            cpu_cores: l.cpu_cores,
            memory_gb: l.memory_gb,
            disk_gb: l.disk_gb,
            review: l.review_ms.map(day),
            quick_tokens: Some(l.quick_tokens).filter(|t| *t != quick_tokens()).map(|t| t as u64),
        },
        team: state
            .team
            .iter()
            .map(|r| TeamPart {
                role: r.role,
                count: r.count,
                provider: r.provider.clone(),
                model: r.model.clone(),
                effort: r.effort.clone(),
                fallback: r.fallback.clone(),
                when: r.when.clone(),
                responsibility: r.responsibility.clone(),
                tools: r.tools.clone(),
            })
            .collect(),
    };
    let text = toml::to_string(&config).unwrap_or_default();
    format!("# The software factory of this project. OpenIDEA writes this file; change it in the app.\n{text}")
}

/// The plan's own text with the parts that differ between `before` and `after` written into it, so
/// that whatever else it says stays. Empty when the plan has none: it is then made from its parts.
pub(crate) fn plan_text(before: &Plan, after: &Plan) -> String {
    let mut text = before.text.trim_end().to_owned();
    if text.is_empty() {
        return text;
    }
    let bullets = |items: &[String]| items.iter().map(|i| format!("- {i}")).collect::<Vec<_>>().join("\n");
    if before.summary != after.summary {
        let titled = section(&text, &["In short"]).is_some();
        if !titled && !before.summary.is_empty() && text.contains(&before.summary) {
            text = text.replacen(&before.summary, &after.summary, 1);
        } else {
            put_section(&mut text, &["In short"], &after.summary);
        }
    }
    let parts: [(&[&str], String, String); 6] = [
        (&["Goal", "Outcome"], before.outcome.clone(), after.outcome.clone()),
        (
            &["First working result", "The first thing that works"],
            before.first_working.clone(),
            after.first_working.clone(),
        ),
        (&["In", "In scope"], bullets(&before.in_scope), bullets(&after.in_scope)),
        (&["Later"], bullets(&before.later), bullets(&after.later)),
        (&["Left out", "Not in scope"], bullets(&before.out_of_scope), bullets(&after.out_of_scope)),
        (&["Riskiest", "The riskiest part"], before.riskiest.clone(), after.riskiest.clone()),
    ];
    for (titles, was, is) in parts {
        if was != is {
            put_section(&mut text, titles, &is);
        }
    }
    text
}

/// Where the section with one of these titles starts and ends.
fn section(text: &str, titles: &[&str]) -> Option<(usize, usize)> {
    let mut at = 0;
    let mut start = None;
    for line in text.split_inclusive('\n') {
        if let Some(title) = line.strip_prefix("## ") {
            if let Some(from) = start {
                return Some((from, at));
            }
            if titles.iter().any(|t| title.trim().eq_ignore_ascii_case(t)) {
                start = Some(at);
            }
        }
        at += line.len();
    }
    start.map(|from| (from, text.len()))
}

fn put_section(text: &mut String, titles: &[&str], body: &str) {
    let new = |title: &str| if body.is_empty() { String::new() } else { format!("## {title}\n\n{body}\n") };
    match section(text, titles) {
        Some((from, to)) => {
            let title = text[from..to].lines().next().and_then(|l| l.strip_prefix("## ")).unwrap_or(titles[0]).trim();
            let mut part = new(title);
            if to < text.len() && !part.is_empty() {
                part.push('\n');
            }
            text.replace_range(from..to, &part);
        }
        None if !body.is_empty() => {
            let end = text.trim_end().len();
            text.truncate(end);
            text.push_str(&format!("\n\n{}", new(titles[0])));
        }
        None => {}
    }
    let end = text.trim_end().len();
    text.truncate(end);
}

fn plan(state: &State) -> String {
    let p = &state.plan;
    if !p.text.trim().is_empty() {
        return format!("{}\n", p.text.trim_end());
    }
    let mut out = format!("# {}\n", state.title);
    for (title, text) in [
        ("Outcome", &p.outcome),
        ("In short", &p.summary),
        ("The first thing that works", &p.first_working),
        ("The riskiest part", &p.riskiest),
    ] {
        if !text.trim().is_empty() {
            let _ = writeln!(out, "\n## {title}\n{}", text.trim());
        }
    }
    list(&mut out, "In scope", &p.in_scope);
    list(&mut out, "Later", &p.later);
    list(&mut out, "Not in scope", &p.out_of_scope);
    out
}

fn lock(state: &State) -> String {
    let mut out = String::from(
        "# Digests of the checks that were approved. A card whose checks don't match is not what was agreed.\n",
    );
    for task in state.tasks.values().filter(|t| t.checks_locked) {
        let texts: Vec<&str> = task.checks.iter().map(|k| k.text.as_str()).collect();
        let _ = writeln!(out, "{} = \"{}\"", task.card.id, checks_digest(&texts));
    }
    out
}

fn decision(number: usize, d: &Decision) -> String {
    #[derive(Serialize)]
    struct Head<'a> {
        number: usize,
        kind: DecisionKind,
        task: Option<u32>,
        asked_by: &'a str,
        asked: String,
        answered: Option<String>,
    }
    let mut out = front(&Head {
        number,
        kind: d.kind,
        task: d.task,
        asked_by: &d.by,
        asked: day(d.asked_ms),
        answered: d.answered_ms.map(day),
    });
    let _ = writeln!(out, "\n# {}", d.question.trim());
    if let Some(why) = &d.why {
        let _ = writeln!(out, "\n{}", why.trim());
    }
    let options: Vec<String> = d
        .options
        .iter()
        .map(|o| match &o.detail {
            Some(detail) => format!("{}: {detail}", o.label),
            None => o.label.clone(),
        })
        .collect();
    list(&mut out, "Options", &options);
    let answer = d.answer.as_ref().map(|a| d.options.iter().find(|o| o.id == *a).map_or(a, |o| &o.label));
    if let Some(answer) = answer {
        let _ = writeln!(out, "\n## Answer\n{answer}");
    }
    out
}

fn versions(state: &State) -> String {
    #[derive(Serialize)]
    struct Line<'a> {
        version: u32,
        task: Option<u32>,
        title: &'a str,
        commit: &'a str,
        date: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        restores: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        repository: Option<&'a str>,
    }
    let mut out = String::new();
    for v in &state.versions {
        let line = Line {
            version: v.number,
            task: v.task,
            title: &v.title,
            commit: &v.commit,
            date: day(v.at_ms),
            restores: v.restores,
            repository: v.repository.as_deref(),
        };
        let _ = writeln!(out, "{}", serde_json::to_string(&line).unwrap_or_default());
    }
    out
}

/// A file keeps the name it was first written under, whatever its title becomes.
fn path_of<'a>(folder: &str, number: String, title: &str, known: impl Iterator<Item = &'a String>) -> String {
    let start = format!("{folder}/{number}-");
    let mut known: Vec<&String> = known.filter(|p| p.starts_with(&start)).collect();
    known.sort();
    known.first().map_or_else(|| format!("{start}{}.md", slug(title)), |p| (*p).clone())
}

fn card_path(task: &TaskRecord, written: &HashMap<String, Vec<String>>) -> String {
    path_of("cards", format!("{:03}", task.card.id), &task.card.title, written.keys())
}

/// The agreement as the record has it now, with the project's own commands.
pub(crate) fn agreement(state: &State, written: &HashMap<String, Vec<String>>, commands: &Commands) -> Files {
    let mut out = render(state, written);
    out.insert(CONFIG.into(), config(state, commands));
    out
}

/// [`agreement`] for a project whose commands nobody knows.
pub(crate) fn render(state: &State, written: &HashMap<String, Vec<String>>) -> Files {
    let mut out = Files::new();
    out.insert(CONFIG.into(), config(state, &Commands::default()));
    out.insert(PLAN.into(), plan(state));
    out.insert(LOCK.into(), lock(state));
    // What the person keeps, a ticket or work of their own, is no part of what was agreed.
    for task in state.tasks.values().filter(|t| !t.is_mirror()) {
        out.insert(card_path(task, written), card(state, task));
    }
    for (i, d) in state.decisions.iter().enumerate().filter(|(_, d)| d.state == DecisionState::Answered) {
        let path = path_of("decisions", format!("{:04}", i + 1), &d.question, written.keys());
        out.insert(path, decision(i + 1, d));
    }
    if !state.versions.is_empty() {
        out.insert(VERSIONS.into(), versions(state));
    }
    match crate::health::learned(state) {
        Some(text) => drop(out.insert(crate::health::FILE.into(), text)),
        // What was taken back must not stay in the file.
        None if written.contains_key(crate::health::FILE) => {
            let text = "# What this project learned\n\nNothing is in effect now.\n";
            out.insert(crate::health::FILE.into(), text.into());
        }
        None => {}
    }
    out.extend(knowledge::render(state, written));
    out
}

/// The files that accepting this review would write, exactly.
pub fn preview(root: &Path, setup: &Setup) -> Vec<SetupFile> {
    let state = crate::engine::begin(&title_of(root), setup, false, crate::factory::now_ms());
    agreement(&state, &HashMap::new(), &Commands::of(setup))
        .into_iter()
        .map(|(path, text)| {
            let path = format!("{AGREEMENT}/{path}");
            SetupFile { exists: root.join(&path).exists(), path, text }
        })
        .collect()
}

pub(crate) fn title_of(root: &Path) -> String {
    root.file_name().map_or_else(|| "Project".into(), |n| n.to_string_lossy().into_owned())
}

// ---------------------------------------------------------------------------------------------
// The files on disk

/// What the files on disk need.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Look {
    /// Behind the record or missing.
    pub write: Vec<(String, String)>,
    /// Neither the record's nor any earlier writing of it.
    pub edited: Vec<(String, String)>,
}

/// Compares the files with the record. Reads files.
pub(crate) fn look(root: &Path, wanted: &Files, written: &HashMap<String, Vec<String>>) -> Look {
    let folder = root.join(AGREEMENT);
    // Another branch without the agreement may be checked out: nothing is put into it.
    if !written.is_empty() && !folder.is_dir() {
        return Look::default();
    }
    let mut out = Look::default();
    for (path, text) in wanted {
        match std::fs::read(folder.join(path)) {
            Ok(disk) => {
                let disk = String::from_utf8_lossy(&disk).into_owned();
                if disk == *text {
                    continue;
                }
                let of_disk = digest(&disk);
                // Git may have changed the line ends.
                let plain = digest(&disk.replace("\r\n", "\n"));
                let ours = written.get(path).is_some_and(|w| w.contains(&of_disk) || w.contains(&plain));
                if ours {
                    out.write.push((path.clone(), text.clone()));
                } else {
                    out.edited.push((path.clone(), disk));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => out.write.push((path.clone(), text.clone())),
            // Unreadable is not missing: leave it.
            Err(e) => tracing::warn!("factory: {path}: {e}"),
        }
    }
    out
}

/// Replaces one file of the agreement as a whole. Writes a file.
pub(crate) fn write(root: &Path, path: &str, text: &str) -> IdeResult<()> {
    let file = root.join(AGREEMENT).join(path);
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    ide_vfs::write_atomic(&file, text.as_bytes()).map(drop)
}

/// Moves the files of an earlier agreement to `to`, so that nobody takes them for this one. The
/// project's own kinds stay. Each is noted in `data` first, so that undoing the start brings it back.
/// Moves files.
pub(crate) fn set_by(root: &Path, data: &Path) -> IdeResult<()> {
    let (folder, to) = (root.join(AGREEMENT), data.join("replaced"));
    let mut noted = kept_before(data)?;
    for name in [CONFIG, PLAN, LOCK, VERSIONS, crate::health::FILE, "cards", "decisions", knowledge::FOLDER] {
        let from = folder.join(name);
        if !from.exists() {
            continue;
        }
        let files: Vec<_> = if from.is_dir() {
            std::fs::read_dir(&from)?.flatten().map(|e| e.path()).filter(|p| p.is_file()).collect()
        } else {
            vec![from]
        };
        for file in files {
            let Ok(rel) = file.strip_prefix(&folder) else { continue };
            let text = std::fs::read(&file)?;
            let mut kept = to.join(rel);
            // An even earlier one of that name is kept too.
            let mut n = 1;
            while std::fs::read(&kept).is_ok_and(|old| old != text) {
                n += 1;
                kept = to.join(format!("{}.{n}", rel.display()));
            }
            if let Some(parent) = kept.parent() {
                std::fs::create_dir_all(parent)?;
            }
            // Copied before it is removed: the data folder may be on another disk.
            ide_vfs::write_atomic(&kept, &text)?;
            noted.insert(rel.to_string_lossy().replace('\\', "/"), kept);
            let note = serde_json::to_vec(&noted).map_err(|e| IdeError::internal(e.to_string()))?;
            ide_vfs::write_atomic(&data.join(SET_BY), &note)?;
            std::fs::remove_file(&file)?;
        }
    }
    Ok(())
}

/// The files of an earlier agreement this factory put aside: where each is now, by its path here.
fn kept_before(data: &Path) -> IdeResult<BTreeMap<String, PathBuf>> {
    match std::fs::read(data.join(SET_BY)) {
        Ok(text) => {
            serde_json::from_slice(&text).map_err(|e| IdeError::internal(format!("{SET_BY} can't be read: {e}")))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(e.into()),
    }
}

/// A new factory begins: what an earlier one put aside is not this one's to bring back.
pub(crate) fn forget_before(data: &Path) -> IdeResult<()> {
    match std::fs::remove_file(data.join(SET_BY)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Whose the files under `.openidea/factory/` are, by their paths in it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sorted {
    /// The factory wrote them, and nobody changed them since.
    pub ours: Vec<String>,
    /// Everything else: edited by hand, added by somebody, committed or not readable.
    pub theirs: Vec<String>,
}

/// Tells the factory's files from everybody else's. `written`: every digest it wrote, by path
/// ([`crate::Factory::written`]). `committed`: files the history has exactly as they are. Reads files.
pub fn sort(
    root: &Path,
    data: &Path,
    written: &HashMap<String, Vec<String>>,
    committed: &BTreeSet<String>,
) -> IdeResult<Sorted> {
    let mut out = Sorted::default();
    let mut at = root.to_path_buf();
    for part in AGREEMENT.split('/') {
        at.push(part);
        match std::fs::symlink_metadata(&at) {
            // Whatever a link leads to is not the factory's.
            Ok(m) if !m.is_dir() => {
                out.theirs.push(String::new());
                return Ok(out);
            }
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(out),
            Err(e) => return Err(e.into()),
        }
    }
    let before = kept_before(data)?;
    let mut open = vec![at.clone()];
    while let Some(dir) = open.pop() {
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let (path, kind) = (entry.path(), entry.file_type()?);
            if kind.is_dir() {
                open.push(path);
                continue;
            }
            let Ok(rel) = path.strip_prefix(&at) else { continue };
            let rel = rel.to_string_lossy().replace('\\', "/");
            let text = if kind.is_file() { std::fs::read(&path).ok() } else { None };
            let wrote = |text: &Vec<u8>| {
                let text = String::from_utf8_lossy(text);
                let known = written.get(&rel);
                known.is_some_and(|w| w.contains(&digest(&text)) || w.contains(&digest(&text.replace("\r\n", "\n"))))
            };
            // It is back where it was before the start.
            let back = |text: &Vec<u8>| before.get(&rel).is_some_and(|b| std::fs::read(b).is_ok_and(|b| b == *text));
            match text {
                Some(text) if back(&text) => {}
                Some(text) if wrote(&text) && !committed.contains(&rel) => out.ours.push(rel),
                _ => out.theirs.push(rel),
            }
        }
    }
    out.ours.sort();
    out.theirs.sort();
    Ok(out)
}

/// Takes the factory's files out of the project, and puts back those of an earlier agreement that
/// were there before it. It can run again after it was cut off. Returns what stays, by its path in
/// the project. Removes files.
pub fn take_out(
    root: &Path,
    data: &Path,
    written: &HashMap<String, Vec<String>>,
    committed: &BTreeSet<String>,
) -> IdeResult<Vec<String>> {
    let folder = root.join(AGREEMENT);
    let sorted = sort(root, data, written, committed)?;
    let named = |rel: &String| if rel.is_empty() { AGREEMENT.to_owned() } else { format!("{AGREEMENT}/{rel}") };
    if sorted.theirs.iter().any(String::is_empty) {
        return Ok(sorted.theirs.iter().map(named).collect());
    }
    for rel in &sorted.ours {
        std::fs::remove_file(folder.join(rel))?;
    }
    for (rel, kept) in kept_before(data)? {
        let to = folder.join(&rel);
        if std::fs::symlink_metadata(&to).is_ok() {
            continue;
        }
        let text = std::fs::read(&kept)?;
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        ide_vfs::write_atomic(&to, &text)?;
    }
    // Only empty folders can be removed like this.
    for name in ["cards", "decisions", knowledge::FOLDER, ""] {
        let _ = std::fs::remove_dir(if name.is_empty() { folder.clone() } else { folder.join(name) });
    }
    Ok(sorted.theirs.iter().map(named).collect())
}

/// The agreement as a checkout holds it, for a machine without the record.
#[derive(Clone, Debug, PartialEq)]
pub struct Agreement {
    pub project: String,
    pub title: String,
    pub kind: String,
    pub plan: String,
    pub cards: Vec<Card>,
    /// Cards whose checks are not the approved ones.
    pub tampered: Vec<u32>,
    /// Files that can't be read, and why.
    pub problems: Vec<String>,
}

/// Reads the agreement of a checkout; `None` when it has none. Reads files.
pub fn read(root: &Path) -> IdeResult<Option<Agreement>> {
    let folder = root.join(AGREEMENT);
    let text = match std::fs::read_to_string(folder.join(CONFIG)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let broken = |file: &str, why: &str| IdeError::invalid(format!("{AGREEMENT}/{file} can't be read: {why}"));
    let table: toml::Table = toml::from_str(&text).map_err(|e| broken(CONFIG, e.message()))?;
    let format = table.get("format").and_then(toml::Value::as_integer).unwrap_or_default();
    if format > i64::from(FORMAT) {
        return Err(IdeError::unavailable(format!(
            "{AGREEMENT} was written by a newer OpenIDEA (format {format}). Update OpenIDEA to use it."
        )));
    }
    let config: Config = toml::from_str(&text).map_err(|e| broken(CONFIG, e.message()))?;
    let mut problems = Vec::new();
    let locks: BTreeMap<String, String> = match std::fs::read_to_string(folder.join(LOCK)) {
        Ok(text) => toml::from_str(&text).unwrap_or_else(|e| {
            problems.push(format!("{LOCK}: {}", e.message()));
            BTreeMap::new()
        }),
        Err(_) => BTreeMap::new(),
    };
    let mut cards = Vec::new();
    let mut files: Vec<_> =
        std::fs::read_dir(folder.join("cards")).into_iter().flatten().flatten().map(|e| e.path()).collect();
    files.sort();
    for file in files.into_iter().filter(|p| p.extension().is_some_and(|e| e == "md")) {
        let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
        match std::fs::read_to_string(&file).map_err(|e| e.to_string()).and_then(|t| parse_card(&t)) {
            Ok(card) => cards.push(card),
            Err(why) => problems.push(format!("cards/{name}: {why}")),
        }
    }
    let tampered = cards
        .iter()
        .filter(|c| locks.get(&c.id.to_string()).is_some_and(|l| *l != checks_digest(&c.checks)))
        .map(|c| c.id)
        .collect();
    Ok(Some(Agreement {
        project: config.project,
        title: config.title,
        kind: config.kind,
        plan: std::fs::read_to_string(folder.join(PLAN)).unwrap_or_default(),
        cards,
        tampered,
        problems,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_edited_plan_keeps_what_else_its_text_says() {
        let mut before = State::new("p", "Bookings", "web").plan;
        before.summary = "Book a table.".into();
        before.later = vec!["Pay".into()];
        before.text = "# Bookings\n\nBook a table.\n\n## Later\n\n- Pay\n\n## Other risks\n\n- None\n".into();
        let mut after = before.clone();
        after.summary = "Book a table online.".into();
        after.later.clear();
        after.riskiest = "The payment".into();
        assert_eq!(
            plan_text(&before, &after),
            "# Bookings\n\nBook a table online.\n\n## Other risks\n\n- None\n\n## Riskiest\n\nThe payment"
        );
        before.text.clear();
        assert_eq!(plan_text(&before, &after), "", "it is made from its parts then");
    }
    use crate::engine::tests::project;
    use ide_core::error::ErrorKind;

    fn state() -> State {
        let mut state = project(2, 1);
        let mut task = TaskRecord::new(14, "Gull Steps: up & down", 0.0);
        task.goal = "The third part.\n\n## Not a section\n\\ a backslash".into();
        task.includes = vec!["Two\nlines".into()];
        task.excludes = vec!["Sounds. New ones".into()];
        task.may_touch = vec!["src/**".into()];
        task.card.after = vec![3];
        task.person_judges = vec!["Does it feel fair?".into()];
        for (i, text) in ["Reach the door", "2. looks like a number"].into_iter().enumerate() {
            task.checks.push(TaskCheck {
                id: format!("c{i}"),
                text: text.into(),
                state: CheckState::NotRun,
                note: None,
                expected: None,
                candidate: None,
                proof: vec![],
                from_comment: false,
                test: None,
                untested: None,
                cause: None,
                by: None,
                at_ms: None,
            });
        }
        task.checks_locked = true;
        state.tasks.insert(14, task);
        state
    }

    fn put(root: &Path, files: &Files) -> HashMap<String, Vec<String>> {
        for (path, text) in files {
            write(root, path, text).unwrap();
        }
        files.iter().map(|(p, t)| (p.clone(), vec![digest(t)])).collect()
    }

    #[test]
    fn the_agreement_reads_back_as_it_was_written() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()).unwrap(), None);
        let state = state();
        put(dir.path(), &render(&state, &HashMap::new()));
        let back = read(dir.path()).unwrap().unwrap();
        assert_eq!(back.cards, [Card::of(&state.tasks[&14])]);
        assert_eq!((back.title.as_str(), back.kind.as_str()), ("Bookings", "web"));
        assert!(back.tampered.is_empty() && back.problems.is_empty(), "{:?}", back.problems);
    }

    #[test]
    fn a_card_names_its_repository_only_when_it_is_not_home() {
        let mut state = state();
        let text = card(&state, &state.tasks[&14]);
        assert!(!text.contains("repository"), "{text}");
        assert_eq!(parse_card(&text).unwrap().repository, None);
        state.repositories.push(crate::repositories::tests::payments(&state));
        state.tasks.get_mut(&14).unwrap().card.repository = Some("payments".into());
        let text = card(&state, &state.tasks[&14]);
        assert_eq!(parse_card(&text).unwrap(), Card::of(&state.tasks[&14]));
        assert_eq!(parse_card(&text).unwrap().repository.as_deref(), Some("payments"));
    }

    #[test]
    fn a_changed_check_does_not_match_its_lock() {
        let dir = tempfile::tempdir().unwrap();
        let files = render(&state(), &HashMap::new());
        put(dir.path(), &files);
        let (path, text) = files.iter().find(|(p, _)| p.starts_with("cards/")).unwrap();
        write(dir.path(), path, &text.replace("Reach the door", "Reach any door")).unwrap();
        assert_eq!(read(dir.path()).unwrap().unwrap().tampered, [14]);
    }

    #[test]
    fn the_commands_and_the_committers_rules_are_part_of_the_agreement() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(commands(dir.path()), Commands::default(), "nothing is agreed yet");
        let mut state = state();
        state.delegation.own_files = OwnFiles::KeptOut;
        state.delegation.commit.larger_than_kb = 500;
        state.delegation.commit.message = CommitMessageStyle::Conventional;
        let known =
            Commands { build: Some("dotnet build".into()), tests: Some("dotnet test --filter \"Fast\"".into()) };
        put(dir.path(), &agreement(&state, &HashMap::new(), &known));
        assert_eq!(commands(dir.path()), known);
        assert!(read(dir.path()).unwrap().is_some());

        let text = std::fs::read_to_string(dir.path().join(AGREEMENT).join(CONFIG)).unwrap();
        let config: Config = toml::from_str(&text).unwrap();
        let rules = &config.delegation.commit;
        assert_eq!(config.delegation.own_files, OwnFiles::KeptOut);
        assert_eq!((rules.larger_than_kb, rules.message), (500, CommitMessageStyle::Conventional));
        assert_eq!(rules.never, CommitRules::default().never);
    }

    #[test]
    fn an_agreement_from_before_the_committer_still_reads() {
        let dir = tempfile::tempdir().unwrap();
        let old = r#"
format = 1
project = "p"
title = "Bookings"
kind = "web"

[delegation]
goal = "People can book"
branch = "main"
auto_land = true
lead_may_add_tasks = true
lead_may_add_specialists = true
may_change = ["**"]
by_request = []
protected = []
always_ask = []

[limits]
builders = 1
testers = 1
"#;
        write(dir.path(), CONFIG, old).unwrap();
        assert_eq!(commands(dir.path()), Commands::default());
        assert_eq!(read(dir.path()).unwrap().unwrap().title, "Bookings");
        let config: Config = toml::from_str(old).unwrap();
        assert_eq!(config.delegation.own_files, OwnFiles::InHistory);
        assert_eq!(config.delegation.commit.larger_than_kb, CommitRules::default().larger_than_kb);
    }

    #[test]
    fn taking_the_files_out_leaves_everything_somebody_else_wrote() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("orders"), dir.path().join("data"));
        std::fs::create_dir_all(&data).unwrap();
        // An agreement a colleague had there before.
        write(&root, PLAN, "the plan of before").unwrap();
        set_by(&root, &data).unwrap();
        let files = render(&state(), &HashMap::new());
        let written = put(&root, &files);
        let card = files.keys().find(|p| p.starts_with("cards/")).unwrap().clone();
        write(&root, &card, "my own words").unwrap();
        write(&root, "notes.md", "mine").unwrap();
        write(&root, "kinds/orders.toml", "id = \"orders\"").unwrap();
        let committed = BTreeSet::from([LOCK.to_owned()]);

        let sorted = sort(&root, &data, &written, &committed).unwrap();
        assert_eq!(sorted.ours, [CONFIG, PLAN]);
        let theirs = [card.as_str(), LOCK, "kinds/orders.toml", "notes.md"];
        assert_eq!(sorted.theirs, theirs);
        let named: Vec<String> = theirs.iter().map(|p| format!("{AGREEMENT}/{p}")).collect();
        for _ in 0..2 {
            assert_eq!(take_out(&root, &data, &written, &committed).unwrap(), named, "it can run again");
        }
        let text = |path: &str| std::fs::read_to_string(root.join(AGREEMENT).join(path)).unwrap();
        assert_eq!(text(PLAN), "the plan of before");
        assert_eq!((text(&card).as_str(), text("notes.md").as_str()), ("my own words", "mine"));
        assert!(!root.join(AGREEMENT).join(CONFIG).exists());
    }

    #[test]
    fn nothing_is_left_of_an_agreement_nobody_touched() {
        let dir = tempfile::tempdir().unwrap();
        let (root, data) = (dir.path().join("orders"), dir.path().join("data"));
        let files = render(&state(), &HashMap::new());
        let written = put(&root, &files);
        // Git may have changed the line ends.
        let plan = root.join(AGREEMENT).join(PLAN);
        std::fs::write(&plan, files[PLAN].replace('\n', "\r\n")).unwrap();
        assert_eq!(take_out(&root, &data, &written, &BTreeSet::new()).unwrap(), Vec::<String>::new());
        assert!(!root.join(AGREEMENT).exists());
        assert!(root.join(".openidea").is_dir(), "the folder is not the factory's alone");
    }

    #[cfg(unix)]
    #[test]
    fn nothing_is_removed_through_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let (root, elsewhere) = (dir.path().join("orders"), dir.path().join("elsewhere"));
        let files = render(&state(), &HashMap::new());
        let written = put(&elsewhere, &files);
        std::fs::create_dir_all(root.join(".openidea")).unwrap();
        std::os::unix::fs::symlink(elsewhere.join(AGREEMENT), root.join(AGREEMENT)).unwrap();
        assert_eq!(take_out(&root, dir.path(), &written, &BTreeSet::new()).unwrap(), [AGREEMENT]);
        assert!(elsewhere.join(AGREEMENT).join(PLAN).exists());
    }

    #[test]
    fn a_newer_format_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), CONFIG, "format = 9\n").unwrap();
        assert_eq!(read(dir.path()).unwrap_err().kind, ErrorKind::Unavailable);
    }

    #[test]
    fn a_hand_edit_is_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = state();
        let first = render(&state, &HashMap::new());
        let written = put(dir.path(), &first);
        assert_eq!(look(dir.path(), &first, &written), Look::default());
        // The record moved on: what is on disk is an earlier writing.
        state.tasks.get_mut(&14).unwrap().card.title = "Another title".into();
        let next = render(&state, &written);
        assert_eq!(first.keys().collect::<Vec<_>>(), next.keys().collect::<Vec<_>>(), "a card keeps its file name");
        let looked = look(dir.path(), &next, &written);
        assert_eq!((looked.write.len(), looked.edited.len()), (1, 0));
        // Somebody wrote into it.
        let path = &looked.write[0].0;
        write(dir.path(), path, "mine").unwrap();
        let looked = look(dir.path(), &next, &written);
        assert_eq!((looked.write.len(), looked.edited.len()), (0, 1));
        // A branch without the agreement stays without it.
        std::fs::remove_dir_all(dir.path().join(".openidea")).unwrap();
        assert_eq!(look(dir.path(), &next, &written), Look::default());
    }
}
