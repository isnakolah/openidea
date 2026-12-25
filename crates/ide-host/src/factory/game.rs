//! The game kind of the software factory: its words and defaults, and the prover that plays a
//! candidate's play tests in runs of their own and keeps the clips as proof.

use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::{CheckResult, CheckState, Factory, FactoryKind, Proof, ProofKind, TaskCheck};
use ide_game::build;
use ide_game::play::{self, How, Outcome, PlayTest, Report};
use ide_game::registry::Who;
use std::path::{Path, PathBuf};

/// What a game supplies to the factory.
pub fn kind() -> FactoryKind {
    let stages = ["Idea", "Plan", "Prototype", "First playable", "Production", "Playtest", "Polish", "Release", "Live"];
    FactoryKind {
        id: "game".into(),
        title: "Game".into(),
        surface: "game".into(),
        surface_title: "Game".into(),
        product_word: "In the game".into(),
        tester_word: "Playtester".into(),
        stages: stages.map(Into::into).into(),
        prover: "play".into(),
        pins: true,
        runners: vec!["godot".into()],
    }
}

/// Files a Builder of a game may change without asking.
pub fn may_change() -> Vec<String> {
    ["**/*.cs", "**/*.gd", "**/*.tscn", "**/*.tres", "**/*.gdshader", "playtests/**"].map(Into::into).into()
}

/// Files that decide how the whole game is built and shipped: asked for one at a time.
pub fn by_request() -> Vec<String> {
    ["project.godot", "**/*.csproj", "export_presets.cfg"].map(Into::into).into()
}

/// Why this machine can't prove a game, or `None` when it can. Blocks.
pub fn missing_runner(root: &Path) -> Option<String> {
    let Some(game) = build::find_game(root) else {
        return Some("There is no Godot game in this project yet.".into());
    };
    build::godot(&game).err().map(|e| e.message)
}

/// Keeps `bytes` as recorded proof.
pub async fn keep(
    factory: &Factory,
    kind: ProofKind,
    title: String,
    mime: &str,
    bytes: Vec<u8>,
    detail: Option<String>,
) -> IdeResult<Proof> {
    let size = bytes.len() as f64;
    let digest = factory.keep_proof(bytes, mime).await?;
    Ok(Proof { digest, kind, title, detail, moment_ms: None, bytes: size, available: true })
}

/// Plays the candidate checked out at `root` (its exact commit, nothing uncommitted) and answers
/// for every check whether a play test proved it. A check no play test names stays not run.
/// `shown_as` is who plays, for the Game tab.
pub async fn results(
    factory: &Factory,
    root: &Path,
    task: u32,
    checks: &[TaskCheck],
    shown_as: Option<Who>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<CheckResult>> {
    let (from, token) = (root.to_owned(), cancel.clone());
    let asked = checks.to_vec();
    let of_these = move |test: &PlayTest| test.expect.iter().any(|e| asked.iter().any(|c| names(c, task, &e.check)));
    let played = tokio::task::spawn_blocking(move || play_all(&from, of_these, true, shown_as.as_ref(), &token))
        .await
        .map_err(|e| IdeError::internal(e.to_string()))?;
    let reports = match played {
        Ok(reports) => reports,
        Err(Unplayed::NoRunner(why)) => {
            return Ok(checks.iter().map(|c| result(c, CheckState::NoRunner, why.clone(), Vec::new())).collect());
        }
        // A candidate that doesn't build or can't be played has failed, with the reason as its proof.
        Err(Unplayed::Broken(why)) => {
            let log =
                keep(factory, ProofKind::Log, "The game did not run".into(), "text/plain", why.clone().into(), None);
            let log = log.await?;
            return Ok(checks.iter().map(|c| result(c, CheckState::Failed, why.clone(), vec![log.clone()])).collect());
        }
        Err(Unplayed::Error(e)) => return Err(e),
    };
    let mut kept = Vec::new();
    for report in reports {
        let mut proof = Vec::new();
        if let Some(clip) = &report.clip {
            let (mime, bytes) = (ide_game::clip::MIME, clip.to_bytes());
            let detail = Some(length(clip.duration_ms));
            proof.push(keep(factory, ProofKind::Recording, report.name.clone(), mime, bytes, detail).await?);
        }
        let text = serde_json::to_vec_pretty(&report).unwrap_or_default();
        let title = format!("{}: what was played and found", report.name);
        proof.push(keep(factory, ProofKind::Log, title, "application/json", text, report.no_clip.clone()).await?);
        kept.push((report, proof));
    }
    Ok(checks.iter().map(|check| judge(check, task, &kept)).collect())
}

/// How one of the game's play tests ended. Every check it has is in one of the three.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Played {
    pub name: String,
    pub held: Vec<String>,
    /// The first check that did not hold, and how.
    pub wrong: Option<(String, String)>,
    /// Checks that did not run, and why.
    pub unchecked: Vec<(String, String)>,
}

/// What came of playing a game's play tests.
#[derive(Clone, Debug, PartialEq)]
pub enum Playing {
    Ran(Vec<Played>),
    /// The game does not build or start, or a play test can't be played to its end.
    Broken(String),
    /// There is no game there.
    NoGame,
    /// This computer can't run it.
    NoRunner(String),
}

fn played(report: Report) -> Played {
    let mut out = Played { name: report.name, ..Played::default() };
    for c in report.checks {
        match c.outcome {
            Outcome::Passed => out.held.push(c.check),
            Outcome::Failed => out.wrong = out.wrong.or(Some((c.check, c.note))),
            Outcome::NotRun => out.unchecked.push((c.check, c.note)),
        }
    }
    out
}

/// Plays the play tests of the game at `root`, for a merge: those named in `only`, else all.
pub async fn play_suite(root: &Path, only: Option<&[String]>, cancel: &CancellationToken) -> IdeResult<Playing> {
    let (from, token) = (root.to_owned(), cancel.clone());
    let only = only.map(<[String]>::to_vec);
    let wanted = move |test: &PlayTest| only.as_ref().is_none_or(|names| names.contains(&test.name));
    let ended = tokio::task::spawn_blocking(move || {
        build::find_game(&from).is_some().then(|| play_all(&from, wanted, false, None, &token))
    })
    .await
    .map_err(|e| IdeError::internal(e.to_string()))?;
    match ended {
        None => Ok(Playing::NoGame),
        Some(Ok(reports)) => Ok(Playing::Ran(reports.into_iter().map(played).collect())),
        Some(Err(Unplayed::NoRunner(why))) => Ok(Playing::NoRunner(why)),
        Some(Err(Unplayed::Broken(why))) => Ok(Playing::Broken(why)),
        Some(Err(Unplayed::Error(e))) => Err(e),
    }
}

/// "0:14".
pub(crate) fn length(ms: f64) -> String {
    let seconds = (ms / 1000.0).round() as u64;
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

enum Unplayed {
    NoRunner(String),
    Broken(String),
    Error(IdeError),
}

fn play_all(
    root: &Path,
    wanted: impl Fn(&PlayTest) -> bool,
    clip: bool,
    shown_as: Option<&Who>,
    cancel: &CancellationToken,
) -> Result<Vec<Report>, Unplayed> {
    if let Some(why) = missing_runner(root) {
        return Err(Unplayed::NoRunner(why));
    }
    let game = build::find_game(root).unwrap_or_else(|| root.to_owned());
    let godot = build::godot(&game).map_err(Unplayed::Error)?;
    build::prepare(&godot, &game).map_err(|e| Unplayed::Broken(e.message))?;
    let mut out = Vec::new();
    for file in play::tests(&game) {
        let test = PlayTest::read(&file).map_err(|e| Unplayed::Broken(e.message))?;
        if !wanted(&test) {
            continue;
        }
        let how = How { clip, update: false };
        out.push(play::run(&godot, &game, &test, how, shown_as, cancel).map_err(|e| match e.kind {
            ide_core::error::ErrorKind::Cancelled => Unplayed::Error(e),
            _ => Unplayed::Broken(e.message),
        })?);
    }
    Ok(out)
}

/// What a play test writes as `check` to prove a check of a task: "#3 c1".
pub fn name_of(task: u32, check: &str) -> String {
    format!("#{task} {check}")
}

/// Whether a play test's `check` means this one: by its name ([`name_of`]), with or without words
/// about what it looks at, or by the check's own words, whatever the capitals and punctuation. An id
/// alone says too little, because every task has its own `c1`.
pub(super) fn names(check: &TaskCheck, task: u32, said: &str) -> bool {
    let words = |s: &str| {
        s.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_lowercase).collect::<Vec<_>>()
    };
    let said = words(said);
    said.starts_with(&words(&name_of(task, &check.id))) || said == words(&check.text)
}

fn result(check: &TaskCheck, state: CheckState, note: String, proof: Vec<Proof>) -> CheckResult {
    CheckResult {
        check: check.id.clone(),
        state,
        note: (!note.is_empty()).then_some(note),
        expected: None,
        proof,
        cause: None,
    }
}

/// Failed when any play test failed it, passed when one proved it and none failed. A play test proves
/// it with everything it expects of it.
fn judge(check: &TaskCheck, task: u32, played: &[(Report, Vec<Proof>)]) -> CheckResult {
    let mut best: Option<(CheckState, String, Vec<Proof>)> = None;
    for (report, proof) in played {
        let worst = report.checks.iter().filter(|c| names(check, task, &c.check)).max_by_key(|c| match c.outcome {
            Outcome::Passed => 0,
            Outcome::NotRun => 1,
            Outcome::Failed => 2,
        });
        if let Some(found) = worst {
            let state = match found.outcome {
                Outcome::Passed => CheckState::Passed,
                Outcome::Failed => CheckState::Failed,
                Outcome::NotRun => CheckState::NotRun,
            };
            let rank = |s: CheckState| match s {
                CheckState::Failed => 2,
                CheckState::Passed => 1,
                _ => 0,
            };
            if best.as_ref().is_none_or(|(b, ..)| rank(state) > rank(*b)) {
                let moment = found.tick.map(|t| f64::from(t) * 1000.0 / f64::from(report.ticks_per_second.max(1)));
                let mut proof = proof.clone();
                for p in proof.iter_mut().filter(|p| p.kind == ProofKind::Recording) {
                    p.moment_ms = moment;
                }
                best = Some((state, found.note.clone(), proof));
            }
        }
    }
    match best {
        Some((state, note, proof)) => result(check, state, note, proof),
        None => {
            let why = format!("No play test has the check “{}”.", name_of(task, &check.id));
            result(check, CheckState::NotRun, why, Vec::new())
        }
    }
}

/// The play tests of the game at `root`, for a Tester's briefing.
pub fn tests(root: &Path) -> Vec<PathBuf> {
    build::find_game(root).map(|game| play::tests(&game)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_game::play::Checked;

    fn check(text: &str) -> TaskCheck {
        TaskCheck {
            id: "c1".into(),
            text: text.into(),
            state: CheckState::NotRun,
            note: None,
            expected: None,
            candidate: None,
            proof: Vec::new(),
            from_comment: false,
            test: None,
            untested: None,
            cause: None,
            by: None,
            at_ms: None,
        }
    }

    fn reports(outcomes: &[Outcome]) -> Vec<(Report, Vec<Proof>)> {
        let clip = Proof {
            digest: "d".into(),
            kind: ProofKind::Recording,
            title: "Three coins".into(),
            detail: None,
            moment_ms: None,
            bytes: 1.0,
            available: true,
        };
        let report = |outcome| Report {
            name: "Three coins".into(),
            checks: vec![Checked {
                check: "Collect 3 coins: score should be 30".into(),
                outcome,
                note: "12".into(),
                tick: Some(720),
            }],
            ticks: 840,
            ticks_per_second: 60,
            end_state: String::new(),
            engine: String::new(),
            seed: 1,
            scene: String::new(),
            log: Vec::new(),
            clip: None,
            pictures: Vec::new(),
            no_clip: None,
        };
        outcomes.iter().map(|o| (report(*o), vec![clip.clone()])).collect()
    }

    #[test]
    fn one_failed_play_fails_the_check_and_points_at_the_moment() {
        let found =
            judge(&check("collect 3 coins, score should be 30."), 3, &reports(&[Outcome::Passed, Outcome::Failed]));
        assert_eq!((found.state, found.proof[0].moment_ms), (CheckState::Failed, Some(12_000.0)));
        assert_eq!(
            judge(&check("Collect 3 coins: score should be 30"), 3, &reports(&[Outcome::Passed])).state,
            CheckState::Passed
        );
    }

    #[test]
    fn a_check_that_did_not_run_is_never_said_to_hold() {
        let mut report = reports(&[Outcome::Passed]).remove(0).0;
        let checked = |check: &str, outcome| Checked { check: check.into(), outcome, note: "why".into(), tick: None };
        report.checks = vec![
            checked("score", Outcome::Passed),
            checked("glow", Outcome::NotRun),
            checked("lid", Outcome::Failed),
            checked("jar", Outcome::Failed),
        ];
        let expected = Played {
            name: "Three coins".into(),
            held: vec!["score".into()],
            wrong: Some(("lid".into(), "why".into())),
            unchecked: vec![("glow".into(), "why".into())],
        };
        assert_eq!(played(report), expected);
    }

    #[test]
    fn a_play_test_names_a_check_by_task_and_id() {
        let one = check("The jar closes after the last firefly");
        assert!(names(&one, 3, "#3 c1") && names(&one, 3, "The jar closes after the last firefly."));
        // The first check of another task.
        assert!(!names(&one, 3, "#4 c1") && !names(&one, 3, "c1"));
        // What the expectation looks at may follow the name.
        assert!(names(&one, 3, "#3 c1 the lid is on") && !names(&one, 3, "#3 c12 the lid is on"));
    }

    #[test]
    fn a_play_test_proves_a_check_with_everything_it_expects_of_it() {
        let outcomes = |list: &[(&str, Outcome)]| {
            let mut one = reports(&[Outcome::Passed]);
            let as_checked = |(said, outcome): &(&str, Outcome)| Checked {
                check: (*said).into(),
                outcome: *outcome,
                note: String::new(),
                tick: None,
            };
            one[0].0.checks = list.iter().map(as_checked).collect();
            judge(&check("The jar closes"), 3, &one).state
        };
        assert_eq!(outcomes(&[("#3 c1 lid", Outcome::Passed), ("#3 c1 glow", Outcome::Failed)]), CheckState::Failed);
        assert_eq!(outcomes(&[("#3 c1 lid", Outcome::NotRun), ("#3 c1 glow", Outcome::Passed)]), CheckState::NotRun);
        assert_eq!(outcomes(&[("#3 c1 lid", Outcome::Passed), ("#3 c1 glow", Outcome::Passed)]), CheckState::Passed);
    }

    #[test]
    fn a_check_without_a_play_test_never_passes() {
        let found = judge(&check("Jumping feels right"), 3, &reports(&[Outcome::Passed]));
        assert_eq!((found.state, found.proof.len()), (CheckState::NotRun, 0));
    }
}
