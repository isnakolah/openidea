//! Merges a proven candidate. It is merged in a copy, the build the person agreed to and the project's
//! own tests (and a game's play tests) run there on the merged result, and only then the branch moves forward, in one step and only from
//! where the copy began. What the person has open and not committed is never touched.

use super::checks;
use super::game::{Played, Playing};
use super::resources::Places;
use super::runner::Running;
use super::{committer, confine, gate, git, names, quick};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::comments;
use ide_factory::line::Start;
use ide_factory::policy::{self, Access};
use ide_factory::repositories::elsewhere;
use ide_factory::state::EffectOutcome;
use ide_factory::{
    Candidate, Factory, Fault, GrantState, Landing, LeftDecision, OwnFiles, Proof, ProofKind, StartKind, State,
    SuiteProgress, TaskCheck, TaskRecord, Unchecked, secrets,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Names the merge of a candidate in the history, so that a repeated landing finds it.
const TRAILER: &str = "Factory-Landing";
const SUITES: &str = "suites.json";
/// What the factory itself writes into the project. The design book is the project's.
const OWN: [&str; 1] = [ide_factory::policy::AGREEMENT];
const DESIGN: &str = super::design::FOLDER;
const BOOK: &str = "book.json";
const TWICE: &str = "Run the capture again: two tasks changed the same built screens.";
/// Stands before our lines in `info/exclude`: only what follows it is ours to take away.
const EXCLUDED: &str = "# OpenIDEA: the factory's own files stay out of the history";
/// The same before the line for what is known about the repositories.
const KNOWLEDGE_EXCLUDED: &str = "# OpenIDEA: what the factory knows about repositories stays out of the history";

/// What is known of a landing besides its commit, kept until the record has it.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Found {
    commit: String,
    rechecked: u32,
    suite: Option<(u32, u32)>,
    #[serde(default)]
    unsteady: Vec<String>,
    #[serde(default)]
    unchecked: Vec<Unchecked>,
    #[serde(default)]
    built: bool,
}

/// How the project's own tests ended on a commit of the branch.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Suite {
    pub(crate) commit: String,
    pub(crate) command: String,
    pub(crate) passed: bool,
    pub(crate) counts: Option<(u32, u32)>,
}

enum Merge {
    /// The copy holds the merge; its commit.
    Made(String),
    /// The same, but both sides had changed the same built screens of the design book.
    Twice(String),
    /// Files that could not be merged, and the conflict itself.
    Conflict { files: Vec<String>, diff: String },
}

pub async fn integrate(
    running: &Arc<Running>,
    task: u32,
    letter: &str,
    cancel: &CancellationToken,
) -> IdeResult<EffectOutcome> {
    let (name, candidate, branch, kind, tests, made_in, own_files, not_secret, wrong, is_quick) = running
        .factory
        .read(|s| {
            let record = s.tasks.get(&task)?;
            let candidate = record.candidates.iter().find(|k| k.letter == letter)?.clone();
            // Checks with a test in the project are run again with it.
            let tests: Vec<TaskCheck> = record.checks.iter().filter(|k| k.test.is_some()).cloned().collect();
            let made_in = record.workspace.path.as_ref().map(|p| p.0.clone());
            let repository = elsewhere(record.card.repository.as_deref());
            let branch = s.terms(repository).branch;
            // The agreement and the design book are home's.
            let own_files = repository.is_none().then_some((s.delegation.own_files, s.delegation.knowledge_files));
            let not_secret = record.not_secret.clone();
            let wrong = committer::on_another_branch(record);
            let is_quick = record.quick.is_some();
            let kind = s.kind.clone();
            Some((name_of(record), candidate, branch, kind, tests, made_in, own_files, not_secret, wrong, is_quick))
        })
        .await?
        .ok_or_else(|| IdeError::not_found(format!("#{task} has no candidate {letter}")))?;
    let refused = |reason: String, proof: Vec<Proof>| EffectOutcome::Rejected {
        reason,
        proof,
        conflict: false,
        files: vec![],
        fault: None,
        failed: None,
    };
    let landed = |found: Found| EffectOutcome::Integrated {
        landing: Landing {
            // The record gives the number.
            version: 0,
            commit: found.commit,
            branch: branch.clone(),
            at_ms: super::now_ms(),
            candidate: letter.to_owned(),
            rechecked: found.rechecked,
            suite_passed: found.suite.map(|s| s.0),
            suite_total: found.suite.map(|s| s.1),
            // The commit is kept as a version; a copy that runs without a build is not made.
            recovery_kept: false,
            unsteady: found.unsteady,
            unchecked: found.unchecked,
            built: found.built,
        },
    };

    let places = running.places_of(task).await?;
    let mark = format!("{TRAILER}: #{task}{letter} {}", candidate.commit);
    let note = places.data.join(format!("landing-{task}-{letter}.json"));
    let (root, target, sought, kept) = (places.root.clone(), branch.clone(), mark.clone(), note.clone());
    let (head, already) = super::blocking(move || {
        let head = git::commit_of(&root, &git::branch_ref(&target))?
            .ok_or_else(|| IdeError::unavailable(format!("The branch {target} does not exist")))?;
        Ok((head.clone(), landed_before(&root, &head, &sought, &kept)?))
    })
    .await?;
    if let Some(found) = already {
        return Ok(landed(found));
    }

    // Nothing lands before the person has said which branch is right.
    if let Some(question) = wrong {
        return Ok(EffectOutcome::Failed { reason: question });
    }

    let (root, target, commit) = (places.root.clone(), branch.clone(), candidate.commit.clone());
    if let Some(reason) = super::blocking(move || holds_secret(&root, &target, &commit, &not_secret)).await? {
        return Ok(refused(reason, vec![]));
    }

    let agreed = running.commands_of(task).await?;
    let build = agreed.build.clone();
    let stage = stage(&places, task);
    let (there, copy, from, with) = (places.clone(), stage.clone(), head.clone(), candidate.clone());
    let message = format!("{name}\n\n{mark}\n");
    let builds = build.is_some();
    let merged = super::blocking(move || {
        let root = &there.root;
        rescue(&there, &copy)?;
        if builds {
            // What an earlier try built there must not stand in for this one.
            git::drop_checkout(root, &copy)?;
        }
        merge(root, &copy, &from, &with, &message)
    })
    .await?;
    let is_twice = matches!(merged, Merge::Twice(_));
    let commit = match merged {
        Merge::Made(commit) | Merge::Twice(commit) => commit,
        Merge::Conflict { files, diff } => {
            let bytes = diff.len() as f64;
            let digest = running.factory.keep_proof(diff.into_bytes(), "text/plain").await?;
            let proof = Proof {
                digest,
                kind: ProofKind::Diff,
                title: "What could not be merged".into(),
                detail: Some(files.join(", ")),
                moment_ms: None,
                bytes,
                available: true,
            };
            let reason = format!(
                "it conflicts with what landed on {branch} meanwhile, in {}. Merge {branch} into your branch and solve it there",
                files.join(", ")
            );
            return Ok(EffectOutcome::Rejected {
                reason,
                proof: vec![proof],
                conflict: true,
                files,
                fault: None,
                failed: None,
            });
        }
    };

    let (root, from, to) = (places.root.clone(), head.clone(), commit.clone());
    let changed = super::blocking(move || changed(&root, &from, &to)).await?;
    if let Some(reason) = refused_now(running, task, &candidate, &changed).await? {
        return Ok(refused(reason, vec![]));
    }

    // The tests that came with it are part of the project now. What its Tester ran besides says nothing
    // about the merge that they don't.
    let project = stage.join(git_folder(&places.root).await?);
    let mut unsteady = Vec::new();
    let mut played = Held::default();
    let plays = kind == super::game::kind().id;
    let merged = project.clone();
    let line = super::blocking(move || Ok(suite_line(agreed.tests, &merged))).await?;
    let _room = if plays || build.is_some() || line.is_some() {
        let what = line.clone().or_else(|| build.clone());
        let start = Start { kind: StartKind::Landing, task: Some(task), member: None, what };
        let there = |s: &State| s.tasks.contains_key(&task);
        let room = super::erase(gate::room(running, start, there, cancel)).await?;
        Some(room.ok_or_else(|| IdeError::not_found(format!("There is no task #{task}")))?)
    } else {
        None
    };
    if plays {
        let at = At { stage: &stage, project: &project, before: &head, merged: &commit, candidate: &candidate.commit };
        match play(&places, at, &branch, cancel, &mut unsteady).await? {
            Plays::Held(held) => played = held,
            Plays::NotNow(reason) => return Ok(EffectOutcome::Failed { reason }),
            Plays::Broke { reason, log } => {
                let proof = plays_log(running, log).await?;
                return Ok(refused(reason, vec![proof]));
            }
        }
    }

    let mut suite = None;
    let mut tested = None;
    let merged = Merged {
        places: &places,
        made_in: made_in.as_deref(),
        stage: &stage,
        project: &project,
        branch: &branch,
        head: &head,
        commit: &commit,
        is_quick,
        watch: line.as_deref().filter(|_| is_quick).map(|line| {
            let known = known_suite(&places.data, &head, line).and_then(|s| s.counts);
            show_suite(running, task, known.map(|(_, all)| all))
        }),
    };
    match merged.check(build.as_deref(), line.as_deref(), cancel, &mut unsteady).await? {
        Checked::Held(None) => {}
        Checked::Held(Some(now)) => {
            suite = now.counts;
            tested = Some(now);
        }
        Checked::NotNow(reason) => return Ok(EffectOutcome::Failed { reason }),
        Checked::Broke { reason, line, ran, fault, failed } => {
            let proof = log(running, &line, &commit, &ran).await?;
            return Ok(EffectOutcome::Rejected {
                reason,
                proof: vec![proof],
                conflict: false,
                files: vec![],
                fault,
                failed,
            });
        }
    }
    // What the card shows of the suite ends with it.
    drop(merged);
    if cancel.is_cancelled() {
        return Err(IdeError::cancelled());
    }
    // The tests take a while, and the person may have closed something meanwhile.
    if let Some(reason) = refused_now(running, task, &candidate, &changed).await? {
        return Ok(refused(reason, vec![]));
    }

    // The factory's own files join only now: a check like “only these files changed” is about the work.
    let (there, copy) = (places.clone(), stage.clone());
    let commit = super::blocking(move || {
        let root = &there.root;
        renew(&there, &copy, &commit)?;
        let Some((own_files, knowledge)) = own_files else { return Ok(commit) };
        if let Err(e) = keep_own_files(root, own_files).and_then(|()| keep_knowledge(root, own_files, knowledge)) {
            // It only shows them as changes.
            tracing::warn!("the factory's own files in {}: {}", root.display(), e.message);
        }
        let folder = git::project_folder(root)?;
        with_own_files(root, &copy.join(folder), own_files, knowledge)
    })
    .await?;
    let rechecked = played.rechecked(task, &tests, tested.is_some());
    if let Some(now) = tested {
        remember_suite(&places.data, &Suite { commit: commit.clone(), ..now });
    }

    let home = places.root.clone();
    let found = Found {
        commit: commit.clone(),
        rechecked,
        suite,
        unsteady,
        unchecked: played.told(),
        // Nothing lands that does not build.
        built: builds,
    };
    let (copy, target, saved) = (stage, branch.clone(), found.clone());
    super::blocking(move || {
        let text = serde_json::to_vec(&saved).map_err(|e| IdeError::internal(e.to_string()))?;
        ide_vfs::write_atomic_private(&note, &text)?;
        advance(&places.root, &target, &head, &commit)?;
        if let Err(e) = drop_copy(&places, &copy) {
            tracing::warn!("removing the landing copy {}: {}", copy.display(), e.message);
        }
        Ok(())
    })
    .await?;
    if is_twice {
        super::design::split(running, &home, &changed);
        let told = running.factory.record(|c| {
            ide_factory::design::note(c, TWICE);
            Ok(())
        });
        if let Err(e) = told.await {
            tracing::warn!("factory: the design's history: {}", e.message);
        }
    }
    // Later, when the task is done on record: its page can leave Coming Next then.
    super::design::on_disk(running);
    super::design::when_running(running);
    Ok(landed(found))
}

/// What the merge of a task is called in the history: with its ticket, never with the factory's own
/// number, which reads as the number of a pull request there.
fn name_of(record: &TaskRecord) -> String {
    let title = record.card.title.trim();
    match comments::ticket_of(record).filter(|key| !title.contains(key.as_str())) {
        Some(key) => format!("{title} ({key})"),
        None => title.to_owned(),
    }
}

fn stage(places: &Places, task: u32) -> PathBuf {
    places.worktrees.join(names::land_folder(places, task))
}

/// What a merge changes on the branch, by paths of the project. A renamed file counts at both places.
fn changed(root: &Path, from: &str, to: &str) -> IdeResult<Vec<String>> {
    let project = git::project_folder(root)?;
    let paths = git::text(root, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to])?;
    Ok(paths.split('\0').filter(|p| !p.is_empty()).map(|p| git::in_project(p, &project)).collect())
}

/// Why the merge must not land by the rules as they are now; they may be others than at the hand-over.
async fn refused_now(
    running: &Arc<Running>,
    task: u32,
    candidate: &Candidate,
    changed: &[String],
) -> IdeResult<Option<String>> {
    let root = running.places_of(task).await?.root;
    let project = git_folder(&root).await?;
    let Some(record) = running.factory.read(|s| s.tasks.get(&task).cloned()).await? else { return Ok(None) };
    let commit = candidate.commit.clone();
    let contents = super::blocking(move || committer::contents_at(&root, &commit, &record)).await?;
    running.factory.read(|s| refusal(s, task, &candidate.by, changed, &project, &contents)).await
}

/// `contents`: digests of the candidate's files. What the person included counts only as they saw it.
fn refusal(
    state: &State,
    task: u32,
    by: &str,
    changed: &[String],
    project: &str,
    contents: &BTreeMap<String, String>,
) -> Option<String> {
    let record = state.tasks.get(&task)?;
    let decided = ide_factory::engine::commits::decided(record, contents);
    // The sheet names files from the top of the repository.
    let taken_in = |path: &str| {
        let whole = git::in_repository(path, project);
        decided.get(&whole) == Some(&LeftDecision::Included)
    };
    let refused = |state: &State| {
        let mut out: Vec<String> = Vec::new();
        for path in changed.iter().filter(|p| !taken_in(p)) {
            if let Access::Refused(why) = policy::may_write(state, by, task, path)
                && !out.contains(&why)
            {
                out.push(why);
            }
        }
        out
    };
    if refused(state).is_empty() {
        return None;
    }
    // An access that ended with the hand-over it was used for still counts for it. One that was taken
    // back does not.
    let mut then = state.clone();
    for grant in then.grants.iter_mut().filter(|g| g.task == task && g.used.is_some()) {
        if matches!(grant.state, GrantState::Used | GrantState::Ended) {
            grant.state = GrantState::Active;
        }
    }
    let why = refused(&then);
    (!why.is_empty()).then(|| {
        format!("it changes files it may not any more: {}. Undo those changes, or ask for access first", why.join("; "))
    })
}

/// The copy of a merge that was turned down: its task may be set aside and never come back.
pub async fn forget(running: &Arc<Running>, task: u32) {
    let gone = async {
        let places = running.places_of(task).await?;
        super::blocking(move || drop_copy(&places, &stage(&places, task))).await
    };
    if let Err(e) = gone.await {
        tracing::warn!("removing the copy of a merge: {}", e.message);
    }
}

/// Saves what is in no commit in the copy, which is about to go: somebody may have written it there.
/// After an error the copy has to stay as it is.
fn rescue(places: &Places, copy: &Path) -> IdeResult<()> {
    let mut known = BTreeSet::new();
    // Git would answer for another repository where the copy is none of its own.
    if copy.is_dir() && git::top(copy).is_ok_and(|top| super::versions::same(&top, copy)) {
        if !git::text(copy, &["ls-files", "--unmerged"])?.is_empty() {
            // Cut off in the middle of a merge: what it left becomes an ordinary change.
            git::text(copy, &["add", "-u", "--", ":(top)"])?;
        }
        // The merge itself is on no branch, and is made again when it is needed.
        if git::text(copy, &["log", "-n", "1", "--format=%B"])?.lines().any(|l| l.starts_with(TRAILER)) {
            known.insert(git::head(copy)?);
        }
    }
    if let Some(kept) = super::saved::keep(&places.data, copy, &known, super::saved::Kind::Land)? {
        tracing::info!("factory: {}", kept.said());
    }
    Ok(())
}

/// Makes the copy exactly `commit`.
fn renew(places: &Places, copy: &Path, commit: &str) -> IdeResult<()> {
    rescue(places, copy)?;
    git::detached(&places.root, copy, commit)
}

fn drop_copy(places: &Places, copy: &Path) -> IdeResult<()> {
    rescue(places, copy)?;
    git::drop_checkout(&places.root, copy)
}

async fn note_suite(factory: &Factory, task: u32, progress: Option<SuiteProgress>) {
    let noted = factory.record(|c| {
        ide_factory::engine::quick::suite_at(c, task, progress);
        Ok(())
    });
    if let Err(e) = noted.await {
        tracing::debug!("factory: how far the suite of #{task} is: {}", e.message);
    }
}

enum Checked {
    /// Nothing speaks against the candidate. How the tests ended, when there are any.
    Held(Option<Suite>),
    /// Nothing can be said about it now, and that is not its fault: tried again later.
    NotNow(String),
    Broke {
        reason: String,
        line: String,
        ran: checks::Ran,
        /// Where, for the person who is asked about a quick task.
        fault: Option<Fault>,
        /// How many tests failed, of how many. `None` for a build.
        failed: Option<(u32, u32)>,
    },
}

/// Hears the output of a run that goes on.
type Watch = Arc<dyn Fn(&str) + Send + Sync>;

/// Shows on the card how far the suite of a quick task is, until what it returns is dropped.
fn show_suite(running: &Arc<Running>, task: u32, total: Option<u32>) -> Watch {
    let (said, mut heard) = tokio::sync::watch::channel(0);
    let factory = running.factory.clone();
    super::spawn(running.runtime(), async move {
        while heard.changed().await.is_ok() {
            let done: u32 = *heard.borrow_and_update();
            let progress = SuiteProgress { done: total.map_or(done, |all| done.min(all)), total };
            note_suite(&factory, task, Some(progress)).await;
        }
        note_suite(&factory, task, None).await;
    });
    Arc::new(move |output| {
        let done = checks::passed_so_far(output);
        // A second run of the suite counts from the start again.
        said.send_if_modified(|known| {
            let more = done > *known;
            *known = done.max(*known);
            more
        });
    })
}

/// A candidate merged in the copy, and the commit of the branch it was merged into.
struct Merged<'a> {
    places: &'a Places,
    made_in: Option<&'a Path>,
    stage: &'a Path,
    project: &'a Path,
    branch: &'a str,
    head: &'a str,
    commit: &'a str,
    /// The person is asked when it fails, and wants to see where.
    is_quick: bool,
    /// Hears the suite of the merged result.
    watch: Option<Watch>,
}

impl Merged<'_> {
    /// Builds and tests it. What fails is compared with the branch as it was: only what this
    /// candidate broke is its fault.
    async fn check(
        &self,
        build: Option<&str>,
        line: Option<&str>,
        cancel: &CancellationToken,
        unsteady: &mut Vec<String>,
    ) -> IdeResult<Checked> {
        if build.is_some() || line.is_some() {
            self.packages(cancel).await?;
        }
        if let Some(build) = build {
            // The Lead is told about tests that come and go, not about builds.
            let mut twice = Vec::new();
            let ran = run_twice(self.places, self.project, build, None, cancel, &mut twice).await?;
            if !twice.is_empty() {
                tracing::warn!("`{build}` for a landing failed and then passed on the same result");
            }
            if not_here(&ran) {
                return Ok(Checked::NotNow(no_build_here(build, &ran)));
            }
            if !ran.passed() {
                let fault = self.fault(&ran).await?;
                // Built again even when it is known to have worked: that may have changed since.
                let before = self.build_before(build, cancel).await?;
                return Ok(if not_here(&before) {
                    Checked::NotNow(no_build_here(build, &before))
                } else if before.passed() {
                    let reason = format!("the project's build (`{build}`) fails with it: {}", ran.how());
                    Checked::Broke { reason, line: build.to_owned(), ran, fault, failed: None }
                } else {
                    Checked::NotNow(format!(
                        "{} does not build by itself (`{build}`: {}), so nothing can be merged into it. The task is not the \
                         cause",
                        self.branch,
                        before.how()
                    ))
                });
            }
        }
        let Some(line) = line else { return Ok(Checked::Held(None)) };
        let ran = run_twice(self.places, self.project, line, self.watch.as_ref(), cancel, unsteady).await?;
        // One that never ends may be the candidate's doing: what was there before tells.
        if not_here(&ran) {
            // This computer's fault: tried again later, and nobody's work goes back for it.
            return Ok(Checked::NotNow(format!("the project's tests (`{line}`) could not be run here: {}", ran.how())));
        }
        let now = suite_of(self.commit, line, &ran);
        // Read before the copy goes back to what was there before.
        let fault = if now.passed { None } else { self.fault(&ran).await? };
        if !now.passed
            && let Some(before) = self.tests_before(build, line, cancel).await?
            && worse(&before, &now)
        {
            let count = now.counts.map(|(p, all)| format!(", {} of {all} failed", all - p)).unwrap_or_default();
            let reason = format!("the project's tests (`{line}`) fail with it{count}");
            let failed = now.counts.map(|(passed, all)| (all - passed, all)).filter(|(failed, _)| *failed > 0);
            return Ok(Checked::Broke { reason, line: line.to_owned(), ran, fault, failed });
        }
        Ok(Checked::Held(Some(now)))
    }

    /// Where a run failed, for a quick task; the copy has to be as it was then.
    async fn fault(&self, ran: &checks::Ran) -> IdeResult<Option<Fault>> {
        if !self.is_quick {
            return Ok(None);
        }
        let (output, project) = (ran.output.clone(), self.project.to_path_buf());
        super::blocking(move || Ok(quick::fault(&output, &project))).await
    }

    /// How the tests ended on the branch before. `None`: it does not build, so they say nothing.
    async fn tests_before(
        &self,
        build: Option<&str>,
        line: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<Option<Suite>> {
        if let Some(before) = known_suite(&self.places.data, self.head, line) {
            return Ok(Some(before));
        }
        match build {
            Some(build) if !self.build_before(build, cancel).await?.passed() => return Ok(None),
            Some(_) => {}
            None => self.go_back().await?,
        }
        let ran = run_in(self.places, self.project, line, None, cancel).await?;
        let before = suite_of(self.head, line, &ran);
        remember_suite(&self.places.data, &before);
        Ok(Some(before))
    }

    async fn build_before(&self, build: &str, cancel: &CancellationToken) -> IdeResult<checks::Ran> {
        self.go_back().await?;
        // The copy is a new one: without its packages the branch would seem not to build.
        self.packages(cancel).await?;
        run_in(self.places, self.project, build, None, cancel).await
    }

    /// Makes the copy what the branch was before.
    async fn go_back(&self) -> IdeResult<()> {
        let (places, copy, head) = (self.places.clone(), self.stage.to_path_buf(), self.head.to_owned());
        super::blocking(move || renew(&places, &copy, &head)).await
    }

    async fn packages(&self, cancel: &CancellationToken) -> IdeResult<()> {
        packages(self.places, self.made_in.map(Path::to_path_buf), self.stage, self.project, cancel).await
    }
}

fn suite_of(commit: &str, line: &str, ran: &checks::Ran) -> Suite {
    Suite { commit: commit.into(), command: line.into(), passed: ran.passed(), counts: checks::counts(&ran.output) }
}

/// This computer can't run it. One that took its whole time did run.
fn not_here(ran: &checks::Ran) -> bool {
    checks::could_not_run(ran) && !ran.timed_out
}

fn no_build_here(build: &str, ran: &checks::Ran) -> String {
    format!("the project's build (`{build}`) could not be run here: {}", ran.how())
}

/// How the merged result is tested: as the person agreed at the start, else as its own files say. The
/// agreement (`agreed`) is never read in the copy: it may have none, or another one.
fn suite_line(agreed: Option<String>, merged: &Path) -> Option<String> {
    agreed.or_else(|| checks::suite(merged))
}

async fn git_folder(root: &Path) -> IdeResult<String> {
    let root = root.to_path_buf();
    super::blocking(move || git::project_folder(&root)).await
}

/// The packages the merged result needs: those of the workspace it was made in, then whatever else
/// landed meanwhile asks for. Without them the tests say what is missing.
pub(crate) async fn packages(
    places: &Places,
    made_in: Option<PathBuf>,
    stage: &Path,
    project: &Path,
    cancel: &CancellationToken,
) -> IdeResult<()> {
    let Some(line) = checks::install(project) else { return Ok(()) };
    if let Some(from) = made_in.filter(|p| p.is_dir()) {
        let to = stage.to_path_buf();
        let copied = super::blocking(move || match ide_vcs::Repo::discover(&from)? {
            Some(repo) => repo.clone_dependencies(&to).map(|copy| copy.warning),
            None => Ok(None),
        });
        if let Some(warning) = copied.await.unwrap_or_else(|e| Some(e.message)) {
            tracing::warn!("packages for a landing: {warning}");
        }
    }
    let ran = run_in(places, project, line, None, cancel).await?;
    if !ran.passed() {
        tracing::warn!("`{line}` for a landing: {}\n{}", ran.how(), ran.tail(10));
    }
    Ok(())
}

async fn run_in(
    places: &Places,
    dir: &Path,
    line: &str,
    watch: Option<&Watch>,
    cancel: &CancellationToken,
) -> IdeResult<checks::Ran> {
    let (places, dir, line, cancel) = (places.clone(), dir.to_path_buf(), line.to_owned(), cancel.clone());
    let watch = watch.cloned();
    super::blocking(move || {
        let sandbox = confine::check(&places, &dir);
        let show = |output: &str| {
            if let Some(watch) = &watch {
                watch(output);
            }
        };
        let show: &(dyn Fn(&str) + Sync) = &show;
        let show = watch.is_some().then_some(show);
        checks::run_watched(&dir, &line, sandbox.as_ref(), checks::TIMEOUT, &cancel, show)
    })
    .await
}

/// A run that failed is repeated once on the same result: one that passes then says nothing
/// against the candidate, and is remembered as unsteady. One that took its whole time is not.
async fn run_twice(
    places: &Places,
    dir: &Path,
    line: &str,
    watch: Option<&Watch>,
    cancel: &CancellationToken,
    unsteady: &mut Vec<String>,
) -> IdeResult<checks::Ran> {
    let first = run_in(places, dir, line, watch, cancel).await?;
    if first.passed() || first.timed_out {
        return Ok(first);
    }
    let second = run_in(places, dir, line, watch, cancel).await?;
    if !second.passed() {
        return Ok(first);
    }
    unsteady.push(line.to_owned());
    Ok(second)
}

async fn log(running: &Arc<Running>, line: &str, commit: &str, ran: &checks::Ran) -> IdeResult<Proof> {
    let text = ran.log(line, commit);
    let bytes = text.len() as f64;
    let digest = running.factory.keep_proof(text, "text/plain").await?;
    Ok(Proof {
        digest,
        kind: ProofKind::Log,
        title: line.to_owned(),
        detail: Some(format!("{}, on the merged result", ran.how())),
        moment_ms: None,
        bytes,
        available: true,
    })
}

/// What the play tests proved of the merged result.
#[derive(Debug, Default, PartialEq)]
struct Held {
    /// Checks that held, as the play tests name them.
    held: Vec<String>,
    /// Checks that did not run: the play test, the check and why.
    unchecked: Vec<(String, String, String)>,
}

impl Held {
    /// How many of the task's checks ran again: with the project's own tests (`suite`) all of them, else
    /// those a play test proved. One that did not run counts for nothing.
    fn rechecked(&self, task: u32, checks: &[TaskCheck], suite: bool) -> u32 {
        let named = |check: &TaskCheck, said: &str| super::game::names(check, task, said);
        let ran = |k: &&TaskCheck| {
            !self.unchecked.iter().any(|(_, said, _)| named(k, said))
                && (suite || self.held.iter().any(|said| named(k, said)))
        };
        checks.iter().filter(ran).count() as u32
    }

    fn told(self) -> Vec<Unchecked> {
        let told = |(test, check, why): (String, String, String)| Unchecked { what: format!("{test}: {check}"), why };
        self.unchecked.into_iter().map(told).collect()
    }
}

#[derive(Debug, PartialEq)]
enum Plays {
    /// Nothing speaks against the candidate.
    Held(Held),
    /// Nothing can be said about it now, and that is not its fault: tried again later.
    NotNow(String),
    Broke {
        reason: String,
        log: String,
    },
}

/// The copy a merge is made in, and the commits it is played at.
#[derive(Clone, Copy)]
struct At<'a> {
    stage: &'a Path,
    project: &'a Path,
    before: &'a str,
    merged: &'a str,
    candidate: &'a str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Which {
    Merged,
    /// The branch without this candidate.
    Before,
    /// The candidate by itself.
    Candidate,
}

/// Runs of the play tests, of those named in `only` or all.
trait Player: Send {
    fn play(&mut self, which: Which, only: Option<Vec<String>>) -> impl Future<Output = IdeResult<Playing>> + Send;
}

/// Plays in the copy a merge is made in, which it moves to what is asked for.
struct Stage<'a> {
    places: &'a Places,
    at: At<'a>,
    now: Which,
    cancel: &'a CancellationToken,
}

impl Stage<'_> {
    async fn go(&mut self, to: Which) -> IdeResult<()> {
        if self.now == to {
            return Ok(());
        }
        let commit = match to {
            Which::Merged => self.at.merged,
            Which::Before => self.at.before,
            Which::Candidate => self.at.candidate,
        };
        let (places, copy, commit) = (self.places.clone(), self.at.stage.to_path_buf(), commit.to_owned());
        super::blocking(move || renew(&places, &copy, &commit)).await?;
        self.now = to;
        Ok(())
    }
}

impl Player for Stage<'_> {
    async fn play(&mut self, which: Which, only: Option<Vec<String>>) -> IdeResult<Playing> {
        self.go(which).await?;
        super::game::play_suite(self.at.project, only.as_deref(), self.cancel).await
    }
}

/// Plays all of the game's play tests on the merged result, and leaves the copy at it.
async fn play(
    places: &Places,
    at: At<'_>,
    branch: &str,
    cancel: &CancellationToken,
    unsteady: &mut Vec<String>,
) -> IdeResult<Plays> {
    let mut stage = Stage { places, at, now: Which::Merged, cancel };
    let ended = weigh(branch, unsteady, &mut stage).await;
    stage.go(Which::Merged).await?;
    ended
}

/// What the play tests say about a candidate. One that fails is played once more, and then on what was
/// there before: only what this candidate broke is its fault. One that could not run proves nothing: it
/// is told, and it is the candidate's fault when it ran before the merge.
async fn weigh(branch: &str, unsteady: &mut Vec<String>, player: &mut impl Player) -> IdeResult<Plays> {
    let not_here = |why: String| Ok(Plays::NotNow(format!("the game's play tests could not be run here: {why}")));
    let mut first = player.play(Which::Merged, None).await?;
    if matches!(first, Playing::Broken(_)) {
        let second = player.play(Which::Merged, None).await?;
        if matches!(second, Playing::Ran(_)) {
            unsteady.push("The game".into());
            first = second;
        }
    }
    let mut tests = match first {
        Playing::Ran(tests) => tests,
        Playing::NoRunner(why) => return not_here(why),
        Playing::NoGame => {
            return Ok(match player.play(Which::Before, Some(Vec::new())).await? {
                Playing::NoGame => Plays::Held(Held::default()),
                _ => {
                    let reason = "the game is gone with it: there is no project.godot any more".to_owned();
                    Plays::Broke { log: reason.clone(), reason }
                }
            });
        }
        Playing::Broken(why) => {
            return match player.play(Which::Before, None).await? {
                Playing::NoRunner(why) => not_here(why),
                Playing::Broken(before) => Ok(Plays::NotNow(format!(
                    "the game on {branch} does not run by itself ({}), so nothing can be merged into it. The task is not \
                     the cause",
                    line(&before)
                ))),
                Playing::Ran(_) | Playing::NoGame => {
                    Ok(Plays::Broke { reason: format!("the game does not run with it ({})", line(&why)), log: why })
                }
            };
        }
    };

    let failed: Vec<String> = tests.iter().filter(|t| t.wrong.is_some()).map(|t| t.name.clone()).collect();
    if !failed.is_empty() {
        match player.play(Which::Merged, Some(failed)).await? {
            Playing::Ran(again) => {
                for second in again {
                    let Some(test) = tests.iter_mut().find(|t| t.name == second.name) else { continue };
                    // Only what ran again and held has passed.
                    let passed = test.wrong.as_ref().is_some_and(|(check, _)| second.held.contains(check));
                    if passed && second.wrong.is_none() {
                        unsteady.push(second.name.clone());
                        *test = second;
                    }
                }
            }
            Playing::NoRunner(why) => return not_here(why),
            Playing::Broken(_) | Playing::NoGame => {}
        }
    }
    let mut wrong: Vec<(String, String, String)> = Vec::new();
    for test in &tests {
        wrong.extend(test.wrong.iter().map(|(check, why)| (test.name.clone(), check.clone(), why.clone())));
    }

    let mut held = Held::default();
    for test in &tests {
        held.held.extend(test.held.iter().cloned());
        held.unchecked
            .extend(test.unchecked.iter().map(|(check, why)| (test.name.clone(), check.clone(), why.clone())));
    }
    let asked: Vec<String> = wrong.iter().chain(&held.unchecked).map(|(name, ..)| name.clone()).collect();
    if asked.is_empty() {
        return Ok(Plays::Held(held));
    }
    let broke = |wrong: &[(String, String, String)]| {
        wrong.first().map(|(name, check, why)| Plays::Broke {
            reason: format!("“{name}” does not hold any more ({check}: {why}){}", more(wrong.len())),
            log: listed(wrong),
        })
    };
    let mut ran_before: Vec<Played> = Vec::new();
    // What fails now while the game did not run before.
    let mut unclear = Vec::new();
    match player.play(Which::Before, Some(asked)).await? {
        Playing::Ran(before) => {
            wrong.retain(|(name, ..)| !before.iter().any(|t| t.name == *name && t.wrong.is_some()));
            ran_before = before;
        }
        Playing::NoRunner(why) => return not_here(why),
        Playing::Broken(_) => unclear = std::mem::take(&mut wrong),
        Playing::NoGame => {}
    }
    if let Some(broke) = broke(&wrong) {
        return Ok(broke);
    }

    // What the branch can't tell, the candidate by itself may: its own checks ran there, if anywhere.
    let mut lost = held_there(&held.unchecked, &ran_before);
    let new: Vec<String> = held
        .unchecked
        .iter()
        .chain(&unclear)
        .filter(|(name, ..)| !ran_before.iter().any(|t| t.name == *name))
        .map(|(name, ..)| name.clone())
        .collect();
    if lost.is_empty()
        && !new.is_empty()
        && let Playing::Ran(alone) = player.play(Which::Candidate, Some(new)).await?
    {
        if let Some(broke) = broke(&held_there(&unclear, &alone)) {
            return Ok(broke);
        }
        lost = held_there(&held.unchecked, &alone);
    }
    if let Some((name, check, why)) = lost.first() {
        let why = why.trim_end_matches('.');
        let reason = format!("“{name}: {check}” ran before and can't be checked any more ({why}){}", more(lost.len()));
        return Ok(Plays::Broke { reason, log: listed(&lost) });
    }
    // Who repairs the game is not blamed for what nobody could see before; it is told.
    held.unchecked.extend(unclear.into_iter().map(|(name, check, why)| {
        let why = format!("The game did not run before, so nobody can tell since when it fails ({why})");
        (name, check, why)
    }));
    Ok(Plays::Held(held))
}

fn listed(checks: &[(String, String, String)]) -> String {
    checks.iter().map(|(name, check, why)| format!("{name}\n{check}: {why}\n")).collect::<Vec<_>>().join("\n")
}

fn more(all: usize) -> String {
    if all > 1 { format!(", and {} more", all - 1) } else { String::new() }
}

/// The first line of an error: the log has the rest.
fn line(text: &str) -> &str {
    text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default().trim_end_matches(['.', ':'])
}

/// Those of `checks` that held `there`.
fn held_there(checks: &[(String, String, String)], there: &[Played]) -> Vec<(String, String, String)> {
    let held = |name: &str, check: &str| there.iter().any(|t| t.name == name && t.held.iter().any(|c| c == check));
    checks.iter().filter(|(name, check, _)| held(name, check)).cloned().collect()
}

async fn plays_log(running: &Arc<Running>, text: String) -> IdeResult<Proof> {
    let bytes = text.len() as f64;
    let digest = running.factory.keep_proof(text.into_bytes(), "text/plain").await?;
    Ok(Proof {
        digest,
        kind: ProofKind::Log,
        title: "Play tests on the merged result".into(),
        detail: None,
        moment_ms: None,
        bytes,
        available: true,
    })
}

/// Whether tests that passed before fail now. Without counts only a red suite over a green one
/// says so.
pub(crate) fn worse(before: &Suite, now: &Suite) -> bool {
    match (before.passed, before.counts, now.counts) {
        (true, _, _) => true,
        (false, Some((old, old_all)), Some((new, new_all))) => new < old || new_all - new > old_all - old,
        // It failed before and nobody can tell what is new: don't blame the candidate, and the
        // landing carries no count.
        (false, _, _) => false,
    }
}

fn suites(data: &Path) -> Vec<Suite> {
    std::fs::read(data.join(SUITES)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub(crate) fn known_suite(data: &Path, commit: &str, command: &str) -> Option<Suite> {
    suites(data).into_iter().find(|s| s.commit == commit && s.command == command)
}

pub(crate) fn remember_suite(data: &Path, suite: &Suite) {
    let mut all = suites(data);
    all.retain(|s| s.commit != suite.commit || s.command != suite.command);
    all.push(suite.clone());
    let from = all.len().saturating_sub(20);
    let written = serde_json::to_vec(&all[from..]).map_err(|e| e.to_string());
    let written =
        written.and_then(|b| ide_vfs::write_atomic_private(&data.join(SUITES), &b).map_err(|e| e.to_string()));
    if let Err(e) = written {
        tracing::warn!("remembering the test result: {e}");
    }
}

/// The landing of this candidate, when the branch already has it.
fn landed_before(root: &Path, head: &str, mark: &str, note: &Path) -> IdeResult<Option<Found>> {
    let found =
        git::text(root, &["log", "-n", "1", "--format=%H", "--fixed-strings", &format!("--grep={mark}"), head, "--"])?;
    let Some(commit) = found.lines().next().map(str::to_owned) else { return Ok(None) };
    let saved: Option<Found> = std::fs::read(note).ok().and_then(|b| serde_json::from_slice(&b).ok());
    Ok(Some(saved.filter(|s| s.commit == commit).unwrap_or(Found { commit, ..Default::default() })))
}

/// Why `commit` must not be merged: a commit on the way to it holds a secret, also one that a later
/// commit took out again. An error says that nobody could look, which is not the candidate's fault.
fn holds_secret(root: &Path, branch: &str, commit: &str, not_secret: &BTreeSet<String>) -> IdeResult<Option<String>> {
    match committer::may_leave(root, branch, false, commit, not_secret) {
        Ok(()) => Ok(None),
        Err(e) if e.kind == ErrorKind::InvalidInput => Ok(Some(e.message)),
        Err(e) => Err(e),
    }
}

/// What could not be merged in the copy, with no secret of either side in it. Such a diff has a sign
/// for each side before every line, and may show only the middle of a key: what the secrets are is
/// read from the whole files.
fn conflict_diff(stage: &Path) -> IdeResult<String> {
    let unmerged = git::text(stage, &["ls-files", "--unmerged", "-z"])?;
    let objects: Vec<&str> = unmerged.split('\0').filter_map(|entry| entry.split(' ').nth(1)).collect();
    let mut text = String::new();
    for bytes in git::contents(stage, &objects)?.into_iter().flatten().filter(|b| !b.contains(&0)) {
        text.push_str(&String::from_utf8_lossy(&bytes));
        text.push('\n');
    }
    let above = text.matches('\n').count();

    let diff = git::text(stage, &["diff", "--no-ext-diff"])?;
    let mut signs: Vec<&str> = Vec::new();
    let (mut columns, mut named) = (0, false);
    for mut line in diff.split('\n') {
        if line.starts_with("diff ") {
            let path = line.strip_prefix("diff --cc ").unwrap_or(line);
            (columns, named) = (0, secrets::by_name(path.trim_end_matches('"')));
        } else if line.starts_with("@@") {
            // One sign for a plain diff, one more for each further side. After the numbers stands a line
            // of the file, cut short: a value could not be known by the part of it.
            let marks = line.bytes().take_while(|b| *b == b'@').count();
            columns = marks - 1;
            line = line[marks..].find(&line[..marks]).map_or(&line[..marks], |at| &line[..at + 2 * marks]);
        } else if named && columns > 0 {
            // A file that is a secret by its name: only that it is in the way is told.
            continue;
        }
        let sign = line.get(..columns).filter(|s| s.bytes().all(|b| matches!(b, b' ' | b'+' | b'-'))).unwrap_or("");
        if !signs.is_empty() {
            text.push('\n');
        }
        signs.push(sign);
        text.push_str(&line[sign.len()..]);
    }
    let clean = secrets::mask(&text);
    let lines = signs.iter().zip(clean.split('\n').skip(above)).map(|(sign, line)| format!("{sign}{line}"));
    Ok(lines.collect::<Vec<_>>().join("\n"))
}

/// Merges the candidate in a copy of the branch.
fn merge(root: &Path, stage: &Path, head: &str, candidate: &Candidate, message: &str) -> IdeResult<Merge> {
    if git::commit_of(root, &candidate.commit)?.is_none() {
        return Err(IdeError::not_found(format!("The commit of candidate {} is gone", candidate.letter)));
    }
    git::detached(root, stage, head)?;
    let identity = git::identity(stage)?;
    let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
    args.extend(["merge", "--no-ff", "--no-verify", "--quiet", "-m", message, &candidate.commit]);
    let out = git::run(stage, &args)?;
    if out.ok {
        let commit = git::head(stage)?;
        if commit == head {
            return Err(IdeError::invalid("The branch already has everything in this candidate"));
        }
        return Ok(Merge::Made(commit));
    }
    let conflicts = git::text(stage, &["diff", "--name-only", "--diff-filter=U", "-z"])?;
    let files: Vec<String> = conflicts.split('\0').filter(|f| !f.is_empty()).map(str::to_owned).collect();
    let project = git::project_folder(root)?;
    if let Some(is_twice) = settle_design(stage, &project, head, &candidate.commit, &files)? {
        let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
        args.extend(["commit", "--no-verify", "--quiet", "-m", message]);
        git::text(stage, &args)?;
        let commit = git::head(stage)?;
        return Ok(if is_twice { Merge::Twice(commit) } else { Merge::Made(commit) });
    }
    let diff = conflict_diff(stage)?;
    git::run(stage, &["merge", "--abort"])?;
    if files.is_empty() {
        return Err(IdeError::unavailable(format!("Git could not merge it: {} {}", out.stderr, out.stdout.trim())));
    }
    Ok(Merge::Conflict { files, diff })
}

/// The path in the design book of a file of the repository; `project` is the project's folder in it.
fn in_design<'a>(path: &'a str, project: &str) -> Option<&'a str> {
    let path = if project.is_empty() { path } else { path.strip_prefix(project)?.strip_prefix('/')? };
    path.strip_prefix(DESIGN)?.strip_prefix('/')
}

/// Whether the capture writes it. Comments on a built screen are everyone's.
fn is_captured(path: &str) -> bool {
    ide_design::is_built_side(path) && !super::design::is_comment(path)
}

/// Solves a merge that conflicts only in the design book. The capture writes built screens again anyway, so
/// the candidate's are taken; the rest is settled in [`with_design`]. Answers whether there were built
/// ones, and `None` when something else is in the way.
fn settle_design(stage: &Path, project: &str, head: &str, of: &str, files: &[String]) -> IdeResult<Option<bool>> {
    let designs: Option<Vec<&str>> = files.iter().map(|f| in_design(f, project)).collect();
    let Some(designs) = designs.filter(|all| !all.is_empty()) else { return Ok(None) };
    for (file, path) in files.iter().zip(&designs) {
        as_in(stage, file, if is_captured(path) { of } else { head })?;
    }
    let is_solved = git::text(stage, &["ls-files", "--unmerged"])?.is_empty();
    Ok(is_solved.then(|| designs.iter().any(|path| is_captured(path))))
}

/// Keeps the factory's own files out of what Git shows as changes, or lets it show them again, as
/// the project chose. It changes nothing when that is so already.
pub(crate) fn keep_own_files(root: &Path, own: OwnFiles) -> IdeResult<()> {
    exclude(root, |text, folder| excluded(text, folder, own))
}

/// The same for what is known about the repositories. Where all of the factory's files are kept out
/// (`own`), it needs no line of its own.
pub(crate) fn keep_knowledge(root: &Path, own: OwnFiles, knowledge: OwnFiles) -> IdeResult<()> {
    let line = if own == OwnFiles::InHistory { knowledge } else { OwnFiles::InHistory };
    exclude(root, |text, folder| marked(text, folder, line, KNOWLEDGE_EXCLUDED, &[&knowledge_folder()], &[]))
}

fn knowledge_folder() -> String {
    format!("{}/{}", ide_factory::policy::AGREEMENT, ide_factory::network::files::FOLDER)
}

/// Writes `info/exclude` where `change` makes something else of it, for the project's folder.
fn exclude(root: &Path, change: impl FnOnce(&str, &str) -> String) -> IdeResult<()> {
    let file = root.join(git::text(root, &["rev-parse", "--git-path", "info/exclude"])?.trim_end_matches(['\r', '\n']));
    let before = match std::fs::read_to_string(&file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    let after = change(&before, &git::project_folder(root)?);
    if after == before {
        return Ok(());
    }
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    ide_vfs::write_atomic(&file, after.as_bytes()).map(drop)
}

/// The lines of `info/exclude` with ours for the project in `folder` added or taken away.
fn excluded(text: &str, folder: &str, own: OwnFiles) -> String {
    // Earlier versions kept the design book out as well.
    marked(text, folder, own, EXCLUDED, &OWN, &[DESIGN])
}

/// `folders` under the line `ours_after`; those that are `gone` are taken away.
fn marked(text: &str, folder: &str, own: OwnFiles, ours_after: &str, folders: &[&str], gone: &[&str]) -> String {
    let mut top = String::from("/");
    for letter in folder.chars() {
        if matches!(letter, '\\' | '*' | '?' | '[') {
            top.push('\\');
        }
        top.push(letter);
    }
    if !folder.is_empty() {
        top.push('/');
    }
    let line = |own: &&str| format!("{top}{own}/");
    let ours: Vec<String> = folders.iter().map(line).collect();
    let gone: Vec<String> = gone.iter().map(line).collect();
    let mut out: Vec<&str> = Vec::new();
    let mut after_mark = false;
    for line in text.lines() {
        if after_mark && ours.iter().chain(&gone).any(|o| o == line) {
            // Another project of the repository may have lines under the same mark.
            continue;
        }
        after_mark = line == ours_after || after_mark && line.starts_with('/');
        out.push(line);
    }
    let mark = out.iter().position(|l| *l == ours_after);
    match (own, mark) {
        (OwnFiles::KeptOut, Some(at)) => {
            out.splice(at + 1..at + 1, ours.iter().map(String::as_str));
        }
        (OwnFiles::KeptOut, None) => {
            out.push(ours_after);
            out.extend(ours.iter().map(String::as_str));
        }
        (OwnFiles::InHistory, Some(at)) if !out.get(at + 1).is_some_and(|l| l.starts_with('/')) => {
            out.remove(at);
        }
        (OwnFiles::InHistory, _) => {}
    }
    if own == OwnFiles::InHistory && mark.is_none() {
        return text.to_owned();
    }
    let mut lines = out.join("\n");
    if !lines.is_empty() {
        lines.push('\n');
    }
    lines
}

/// Adds the design book and, where they enter the history, the factory's own files to the merge in the
/// copy, as they are now: with a version, never by themselves. Answers the commit that has them. Ignored
/// ones stay out, and what is known about the repositories where `knowledge` says so.
fn with_own_files(root: &Path, project: &Path, own: OwnFiles, knowledge: OwnFiles) -> IdeResult<String> {
    with_design(root, project)?;
    let kept_out = format!(":(exclude){}", knowledge_folder());
    for folder in OWN.into_iter().filter(|_| own == OwnFiles::InHistory) {
        let (from, to) = (root.join(folder), project.join(folder));
        // A link would bring in something else.
        if !std::fs::symlink_metadata(&from).is_ok_and(|m| m.is_dir()) {
            continue;
        }
        if std::fs::symlink_metadata(&to).is_ok() {
            std::fs::remove_dir_all(&to)?;
        }
        copy_files(&from, &to)?;
        // An ignored folder is an error to name, not to have.
        if git::run(project, &["check-ignore", "--quiet", "--no-index", "--", folder])?.ok {
            continue;
        }
        let mut args = vec!["add", "-A", "--", folder];
        // Git refuses to be told to leave out what it ignores already.
        let is_ignored =
            |path: &str| IdeResult::Ok(git::run(project, &["check-ignore", "--quiet", "--no-index", "--", path])?.ok);
        if folder == ide_factory::policy::AGREEMENT
            && knowledge == OwnFiles::KeptOut
            && !is_ignored(&knowledge_folder())?
        {
            args.push(&kept_out);
        }
        git::text(project, &args)?;
    }
    if !git::run(project, &["diff", "--cached", "--quiet"])?.ok {
        let identity = git::identity(project)?;
        let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
        args.extend(["commit", "--amend", "--no-edit", "--no-verify", "--quiet"]);
        git::text(project, &args)?;
    }
    git::head(project)
}

/// Settles the design book in the merge file by file. What the branch captured is the branch's. All else
/// is the main checkout's, also what is not committed there yet, and a task can't change it.
fn with_design(root: &Path, project: &Path) -> IdeResult<()> {
    let (top, folder) = (git::top(project)?, git::project_folder(project)?);
    let whole = |path: &str| git::in_repository(&format!("{DESIGN}/{path}"), &folder);
    let (head, branch) = ("HEAD^1", "HEAD^2");
    let base = git::text(project, &["merge-base", head, branch])?.trim().to_owned();
    let changed = git::text(&top, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", &base, branch])?;
    let changed: BTreeSet<&str> = changed.split('\0').filter_map(|p| in_design(p, &folder)).collect();

    // Where the book is gone or a link, nothing is to be learned from it.
    let home = root.join(DESIGN);
    let is_there = std::fs::symlink_metadata(&home).is_ok_and(|m| m.is_dir());
    let status = if is_there {
        let whole = "--untracked-files=all";
        git::text(root, &["--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", whole, "--", DESIGN])?
    } else {
        String::new()
    };
    let here = git::project_folder(root)?;
    let open: BTreeSet<&str> = status.split('\0').filter_map(|l| in_design(l.get(3..)?, &here)).collect();

    let is_branchs = |path: &str| is_captured(path) && changed.contains(path);
    let has_book = git::run(&top, &["rev-parse", "--verify", "--quiet", &format!("{head}:{}", whole(BOOK))])?.ok;
    for path in changed.iter().filter(|p| !is_branchs(p) && !open.contains(*p)) {
        // A book that began on the branch has its first file from there.
        if *path != BOOK || has_book {
            as_in(&top, &whole(path), head)?;
        }
    }
    let mut copied = false;
    for path in open.into_iter().filter(|p| !is_branchs(p)) {
        let (from, to) = (home.join(path), project.join(DESIGN).join(path));
        match std::fs::symlink_metadata(&from) {
            Ok(m) if m.is_file() => {
                if let Some(folder) = to.parent() {
                    std::fs::create_dir_all(folder)?;
                }
                std::fs::copy(&from, &to)?;
            }
            Ok(_) => continue,
            Err(_) if to.exists() => std::fs::remove_file(&to)?,
            Err(_) => continue,
        }
        copied = true;
    }
    if changed.contains(BOOK) {
        let of = |commit: &str| git::run(&top, &["show", &format!("{commit}:{}", whole(BOOK))]);
        let (theirs, before) = (of(branch)?, of(&base)?);
        let file = project.join(DESIGN).join(BOOK);
        if let Ok(ours) = std::fs::read(&file)
            && let Some(both) = with_groups(&ours, theirs.stdout.as_bytes(), before.stdout.as_bytes())
        {
            ide_vfs::write_atomic(&file, &both)?;
            copied = true;
        }
    }
    if copied {
        git::text(project, &["add", "-A", "--", DESIGN])?;
    }
    Ok(())
}

/// `ours`, a `book.json`, with the groups that `theirs` has and `before` had not; `None` when that is none.
fn with_groups(ours: &[u8], theirs: &[u8], before: &[u8]) -> Option<Vec<u8>> {
    use serde_json::Value;
    let read = |bytes: &[u8]| serde_json::from_slice::<Value>(bytes).ok();
    let groups = |book: &Value| book["groups"].as_array().cloned().unwrap_or_default();
    let has = |all: &[Value], group: &Value| all.iter().any(|g| g["id"] == group["id"]);
    let mut book = read(ours)?;
    let (mut all, earlier) = (groups(&book), read(before).map(|b| groups(&b)).unwrap_or_default());
    let new: Vec<Value> = groups(&read(theirs)?).into_iter().filter(|g| !has(&earlier, g) && !has(&all, g)).collect();
    if new.is_empty() {
        return None;
    }
    all.extend(new);
    book.as_object_mut()?.insert("groups".into(), Value::Array(all));
    ide_design::written(BOOK, &serde_json::to_vec(&book).ok()?).ok()
}

fn copy_files(from: &Path, to: &Path) -> IdeResult<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let at = to.join(entry.file_name());
        if kind.is_dir() {
            copy_files(&entry.path(), &at)?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), at)?;
        }
    }
    Ok(())
}

/// Moves `branch` from `from` to `to`, together with the checkout that has it. Git itself refuses
/// where that would touch a file with changes that are not committed.
fn advance(root: &Path, branch: &str, from: &str, to: &str) -> IdeResult<()> {
    let Some(checkout) = git::checkout_of(root, branch)? else {
        git::text(root, &["update-ref", "-m", "factory: landed", &git::branch_ref(branch), to, from])?;
        return Ok(());
    };
    if git::head(&checkout)? != from {
        return Err(IdeError::unavailable(format!("{branch} moved while the merge was tested. It is merged again.")));
    }
    let busy = git::text(&checkout, &["rev-parse", "--git-dir"])?;
    let busy = checkout.join(busy);
    if ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]
        .iter()
        .any(|f| busy.join(f).exists())
    {
        return Err(IdeError::unavailable(format!(
            "You are in the middle of a merge or rebase on {branch}. The version waits until that is finished."
        )));
    }
    let changed = git::text(&checkout, &["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to])?;
    let changed: BTreeSet<&str> = changed.split('\0').filter(|f| !f.is_empty()).collect();
    let status = git::text(&checkout, &["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"])?;
    let folder = git::project_folder(root)?;
    let own: Vec<PathBuf> = OWN.iter().map(|f| Path::new(&folder).join(f)).collect();
    let mut in_the_way = Vec::new();
    let mut newer = Vec::new();
    let mut there = Vec::new();
    for line in status.split('\0') {
        let (Some(state), Some(path)) = (line.get(..2), line.get(3..)) else { continue };
        if !changed.contains(path) {
            continue;
        }
        // Left by a landing that was cut off: the file already is what it is about to become.
        if state.starts_with([' ', '?']) && is_as_in(&checkout, path, to)? {
            there.push(path);
        } else if own.iter().any(|f| Path::new(path).starts_with(f)) || in_design(path, &folder).is_some() {
            newer.push(path.to_owned());
        } else {
            in_the_way.push(path.to_owned());
        }
    }
    if !in_the_way.is_empty() {
        let more = in_the_way.len().saturating_sub(3);
        in_the_way.truncate(3);
        let rest = if more > 0 { format!(" and {more} more") } else { String::new() };
        return Err(IdeError::unavailable(format!(
            "You have changes in {}{rest} that are not committed, and this version changes the same files. Commit them or put \
             them aside, and it lands. Nothing was changed.",
            in_the_way.join(", ")
        )));
    }
    // The factory went on writing its own files and the design meanwhile. The version gets what was
    // tested, the folder keeps what is there now. Only a built screen is as the branch captured it.
    let mut kept: Vec<(&String, Option<Vec<u8>>)> = Vec::new();
    for path in &newer {
        use std::io::ErrorKind::{NotADirectory, NotFound};
        match std::fs::read(checkout.join(path)) {
            Ok(bytes) => kept.push((path, Some(bytes))),
            Err(e) if matches!(e.kind(), NotFound | NotADirectory) => kept.push((path, None)),
            Err(e) => return Err(e.into()),
        }
    }
    let staged = there
        .iter()
        .try_for_each(|path| git::text(&checkout, &["--literal-pathspecs", "add", "-A", "--", path]).map(drop));
    let moved = staged.and_then(|()| newer.iter().try_for_each(|path| as_in(&checkout, path, to))).and_then(|()| {
        git::text(
            &checkout,
            &["-c", "merge.autostash=false", "merge", "--ff-only", "--no-overwrite-ignore", "--quiet", to],
        )
        .map(drop)
    });
    if moved.is_err() {
        // Nothing of these was staged before. The error to tell is the one that stopped the landing.
        for path in &there {
            let _ = git::run(&checkout, &["--literal-pathspecs", "reset", "--quiet", "--", path]);
        }
    }
    for (path, mut bytes) in kept {
        let design = in_design(path, &folder);
        if moved.is_ok() && design.is_some_and(is_captured) {
            continue;
        }
        if moved.is_ok() && design == Some(BOOK) {
            let of = |commit: &str| {
                let shown = git::run(&checkout, &["show", &format!("{commit}:{path}")]);
                shown.map(|out| out.stdout).unwrap_or_default()
            };
            let both = |ours: &Vec<u8>| with_groups(ours, of(to).as_bytes(), of(from).as_bytes());
            bytes = bytes.as_ref().and_then(both).or(bytes);
        }
        let at = checkout.join(path);
        match bytes {
            Some(bytes) => ide_vfs::write_atomic(&at, &bytes).map(drop)?,
            None if at.exists() => std::fs::remove_file(&at)?,
            None => {}
        }
        if moved.is_err() {
            git::run(&checkout, &["--literal-pathspecs", "reset", "--quiet", "--", path])?;
        }
    }
    moved
}

/// Makes one file, and what is staged of it, what `commit` has.
fn as_in(checkout: &Path, path: &str, commit: &str) -> IdeResult<()> {
    if git::run(checkout, &["rev-parse", "--verify", "--quiet", &format!("{commit}:{path}")])?.ok {
        return git::text(checkout, &["--literal-pathspecs", "checkout", "--quiet", commit, "--", path]).map(drop);
    }
    git::text(checkout, &["--literal-pathspecs", "rm", "--quiet", "--force", "--ignore-unmatch", "--", path])?;
    match std::fs::remove_file(checkout.join(path)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

fn is_as_in(checkout: &Path, path: &str, commit: &str) -> IdeResult<bool> {
    let wanted = git::run(checkout, &["rev-parse", "--verify", "--quiet", &format!("{commit}:{path}")])?;
    let at: PathBuf = checkout.join(path);
    if std::fs::symlink_metadata(&at).is_err() {
        return Ok(!wanted.ok);
    }
    let have = git::run(checkout, &["hash-object", "--", path])?;
    Ok(wanted.ok && have.ok && have.stdout == wanted.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn suite_line(root: &Path, merged: &Path) -> Option<String> {
        super::suite_line(ide_factory::files::commands(root).tests, merged)
    }

    struct Shop {
        _dir: tempfile::TempDir,
        root: PathBuf,
        stage: PathBuf,
    }

    fn shop() -> Shop {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let root = base.join("shop");
        std::fs::create_dir(&root).unwrap();
        let shop = Shop { _dir: dir, stage: base.join("shop.worktrees/land-1"), root };
        shop.git(&["init", "-q", "-b", "main"]);
        shop.git(&["config", "user.email", "a@example.com"]);
        shop.git(&["config", "user.name", "A"]);
        shop.write("a.txt", "one\n");
        shop.write("b.txt", "one\n");
        git::commit_all(&shop.root, "first").unwrap();
        shop
    }

    impl Shop {
        fn git(&self, args: &[&str]) -> String {
            git::text(&self.root, args).unwrap()
        }
        fn write(&self, path: &str, text: &str) {
            std::fs::write(self.root.join(path), text).unwrap();
        }
        fn read(&self, path: &str) -> String {
            std::fs::read_to_string(self.root.join(path)).unwrap()
        }
        /// A commit on a branch of its own that writes `path`; `main` stays checked out.
        fn candidate(&self, path: &str, text: &str) -> Candidate {
            self.git(&["checkout", "-q", "-b", "work"]);
            self.write(path, text);
            git::commit_all(&self.root, "work").unwrap();
            let commit = git::head(&self.root).unwrap();
            self.git(&["checkout", "-q", "main"]);
            Candidate {
                letter: "A".into(),
                round: 1,
                commit,
                base: String::new(),
                branch: "work".into(),
                by: "Builder-1".into(),
                at_ms: 0.0,
                files: 1,
                added: 1,
                removed: 1,
                state: ide_factory::CandidateState::Passed,
                note: None,
            }
        }
        fn merged(&self, candidate: &Candidate) -> (String, String) {
            let head = git::head(&self.root).unwrap();
            match merge(&self.root, &self.stage, &head, candidate, "Work\n\nFactory-Landing: #1A x\n").unwrap() {
                Merge::Made(commit) | Merge::Twice(commit) => (head, commit),
                Merge::Conflict { files, .. } => panic!("{files:?}"),
            }
        }
    }

    #[test]
    fn a_merge_lands_beside_open_edits_and_never_over_them() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        assert_eq!(shop.read("a.txt"), "one\n", "the copy is not the person's checkout");

        shop.write("a.txt", "mine\n");
        let refused = advance(&shop.root, "main", &head, &commit).unwrap_err().message;
        assert!(refused.contains("a.txt"), "{refused}");
        assert_eq!((shop.read("a.txt"), git::head(&shop.root).unwrap()), ("mine\n".into(), head.clone()));

        shop.write("a.txt", "one\n");
        shop.write("b.txt", "mine\n");
        advance(&shop.root, "main", &head, &commit).unwrap();
        assert_eq!((shop.read("a.txt"), shop.read("b.txt")), ("two\n".into(), "mine\n".into()));
        let found = landed_before(&shop.root, &commit, "Factory-Landing: #1A x", Path::new("none")).unwrap();
        assert_eq!(found.unwrap().commit, commit);
    }

    #[test]
    fn a_landing_cut_off_half_way_is_finished() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        // The file was written, the branch did not move.
        shop.write("a.txt", "two\n");
        advance(&shop.root, "main", &head, &commit).unwrap();
        assert_eq!(git::head(&shop.root).unwrap(), commit);
        assert!(shop.git(&["status", "--porcelain"]).is_empty());
    }

    #[test]
    fn a_refused_landing_stages_nothing() {
        let shop = shop();
        shop.write("b.txt", "two\n");
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        shop.write("a.txt", "two\n");
        shop.write("b.txt", "mine\n");
        let refused = advance(&shop.root, "main", &head, &commit).unwrap_err().message;
        assert!(refused.contains("b.txt") && !refused.contains("a.txt"), "{refused}");
        assert_eq!(shop.git(&["diff", "--cached", "--name-only"]), "");
        assert_eq!((shop.read("a.txt"), shop.read("b.txt")), ("two\n".into(), "mine\n".into()));
        assert_eq!(git::head(&shop.root).unwrap(), head);
    }

    #[test]
    fn a_landing_that_git_refuses_leaves_nothing_staged() {
        let shop = shop();
        shop.write("c.txt", "two\n");
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        shop.write("a.txt", "two\n");
        // An ignored file is in no status; only the merge itself finds it in the way.
        std::fs::create_dir_all(shop.root.join(".git/info")).unwrap();
        shop.write(".git/info/exclude", "c.txt\n");
        shop.write("c.txt", "mine\n");
        let refused = advance(&shop.root, "main", &head, &commit).unwrap_err().message;
        assert!(refused.contains("c.txt"), "{refused}");
        assert_eq!(shop.git(&["diff", "--cached", "--name-only"]), "");
        assert_eq!((shop.read("a.txt"), shop.read("c.txt")), ("two\n".into(), "mine\n".into()));
        assert_eq!(git::head(&shop.root).unwrap(), head);
    }

    #[test]
    fn an_own_file_that_cannot_be_read_stops_the_landing() {
        let shop = shop();
        let plan = ".openidea/factory/plan.md";
        std::fs::create_dir_all(shop.root.join(".openidea/factory")).unwrap();
        shop.write(plan, "plan 1\n");
        shop.git(&["add", "--", plan]);
        shop.git(&["commit", "-q", "-m", "plan"]);
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, _) = shop.merged(&candidate);
        shop.write(plan, "plan 2\n");
        let to = with_own_files(&shop.root, &shop.stage, OwnFiles::InHistory, OwnFiles::KeptOut).unwrap();

        // A folder in its place cannot be read as a file on any system.
        std::fs::remove_file(shop.root.join(plan)).unwrap();
        std::fs::create_dir(shop.root.join(plan)).unwrap();
        shop.write("a.txt", "two\n");
        assert!(advance(&shop.root, "main", &head, &to).is_err());
        assert!(shop.root.join(plan).is_dir());
        assert_eq!(shop.git(&["diff", "--cached", "--name-only"]), "");
        assert_eq!(git::head(&shop.root).unwrap(), head);
    }

    #[test]
    fn a_conflict_names_its_files_and_a_moved_branch_is_not_overwritten() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        let (head, commit) = shop.merged(&candidate);
        shop.write("a.txt", "three\n");
        git::commit_all(&shop.root, "meanwhile").unwrap();
        assert!(advance(&shop.root, "main", &head, &commit).is_err());
        assert_eq!(shop.read("a.txt"), "three\n");
        let now = git::head(&shop.root).unwrap();
        let Merge::Conflict { files, diff } = merge(&shop.root, &shop.stage, &now, &candidate, "x").unwrap() else {
            panic!("no conflict")
        };
        assert_eq!(files, ["a.txt"]);
        assert!(diff.contains("three") && diff.contains("two"));
    }

    #[test]
    fn a_suite_that_was_red_before_blames_only_new_failures() {
        let suite = |passed, counts| Suite { commit: String::new(), command: String::new(), passed, counts };
        assert!(worse(&suite(true, None), &suite(false, None)));
        assert!(!worse(&suite(false, Some((40, 42))), &suite(false, Some((41, 43)))));
        assert!(worse(&suite(false, Some((40, 42))), &suite(false, Some((39, 42)))));
        assert!(!worse(&suite(false, None), &suite(false, None)));
    }

    /// What each run of the play tests gives, in the order they are asked for.
    struct Script(std::vec::IntoIter<(Which, Playing)>);

    impl Player for Script {
        async fn play(&mut self, which: Which, _: Option<Vec<String>>) -> IdeResult<Playing> {
            let (expected, gives) = self.0.next().unwrap_or_else(|| panic!("nobody expected a run of {which:?}"));
            assert_eq!(which, expected);
            Ok(gives)
        }
    }

    async fn weighed(runs: Vec<(Which, Playing)>) -> (Plays, Vec<String>) {
        let (mut script, mut unsteady) = (Script(runs.into_iter()), Vec::new());
        let ended = weigh("main", &mut unsteady, &mut script).await.unwrap();
        assert!(script.0.next().is_none(), "fewer runs than expected");
        (ended, unsteady)
    }

    const NO_PICTURE: &str = "There is no picture to compare with yet.";

    fn held(name: &str, check: &str) -> Played {
        Played { name: name.into(), held: vec![check.into()], ..Played::default() }
    }

    fn failed(name: &str, why: &str) -> Played {
        Played { name: name.into(), wrong: Some(("score".into(), why.into())), ..Played::default() }
    }

    fn unchecked(name: &str, check: &str) -> Played {
        Played { name: name.into(), unchecked: vec![(check.into(), NO_PICTURE.into())], ..Played::default() }
    }

    fn task_check(id: &str) -> TaskCheck {
        TaskCheck {
            id: id.into(),
            text: format!("What {id} asks for"),
            state: ide_factory::CheckState::Passed,
            note: None,
            expected: None,
            candidate: None,
            proof: Vec::new(),
            from_comment: false,
            test: Some("playtests/coins.play.json".into()),
            untested: None,
            cause: None,
            by: None,
            at_ms: None,
        }
    }

    #[test]
    fn a_rule_that_came_after_the_hand_over_stops_the_landing() {
        let shop = shop();
        let (head, commit) = shop.merged(&shop.candidate("a.txt", "two\n"));
        let files = changed(&shop.root, &head, &commit).unwrap();
        assert_eq!(files, ["a.txt"]);

        let mut state = State::new("orders", "Orders", "app");
        state.tasks.insert(1, TaskRecord::new(1, "Refuse late orders", 0.0));
        let refused = |state: &State| refusal(state, 1, "Builder-1", &files, "", &BTreeMap::new());
        assert_eq!(refused(&state), None);

        state.delegation.protected = vec!["a.txt".into()];
        let why = refused(&state).expect("it is protected now");
        assert_eq!(
            why,
            "it changes files it may not any more: a.txt: a.txt is protected. Undo those changes, or ask for access first"
        );
        // What the person took in themselves stays theirs to decide.
        state.tasks.get_mut(&1).unwrap().sheet_decided.insert("a.txt".into(), LeftDecision::Included);
        assert_eq!(refused(&state), None);
        // Only with the content they saw.
        let seen = git::text(&shop.root, &["rev-parse", &format!("{commit}:a.txt")]).unwrap().trim().to_owned();
        let record = state.tasks.get_mut(&1).unwrap();
        record.sheet_included.insert("a.txt".into(), seen);
        let contents = committer::contents_at(&shop.root, &commit, record).unwrap();
        assert_eq!(refusal(&state, 1, "Builder-1", &files, "", &contents), None);
        let before = committer::contents_at(&shop.root, &head, &state.tasks[&1]).unwrap();
        assert!(refusal(&state, 1, "Builder-1", &files, "", &before).is_some());
    }

    #[test]
    fn an_access_counts_until_the_landing_unless_it_was_taken_back() {
        let mut state = State::new("orders", "Orders", "app");
        let mut task = TaskRecord::new(1, "Refuse late orders", 0.0);
        task.may_touch = vec!["src/**".into()];
        state.tasks.insert(1, task);
        let mut grant = ide_factory::Grant {
            id: "g1".into(),
            task: 1,
            by: "Builder-1".into(),
            action: "Edit".into(),
            target: "a.txt".into(),
            why: String::new(),
            until: "until handoff".into(),
            state: GrantState::Ended,
            asked_ms: 0.0,
            answered_ms: Some(1.0),
            ended_ms: Some(2.0),
            answered_by: Some("Lead".into()),
            note: None,
            used: Some("1 file, +1 −1".into()),
            revision: 1,
        };
        let files = ["a.txt".to_owned()];
        state.grants = vec![grant.clone()];
        assert_eq!(refusal(&state, 1, "Builder-1", &files, "", &BTreeMap::new()), None, "it ended with the hand-over");
        grant.state = GrantState::Revoked;
        state.grants = vec![grant];
        assert!(refusal(&state, 1, "Builder-1", &files, "", &BTreeMap::new()).is_some());
    }

    #[test]
    fn what_is_written_into_the_copy_after_it_was_saved_stays() {
        let shop = shop();
        shop.merged(&shop.candidate("a.txt", "two\n"));
        std::fs::write(shop.stage.join("mine.txt"), "one\n").unwrap();
        rescue(&shop.places(), &shop.stage).unwrap();
        std::fs::write(shop.stage.join("late.txt"), "late\n").unwrap();
        let error = git::drop_checkout(&shop.root, &shop.stage).unwrap_err();
        assert!(error.message.contains("something was written there"), "{}", error.message);
        assert!(shop.stage.join("late.txt").is_file() && shop.stage.join("mine.txt").is_file());
        // The next time it is saved too.
        drop_copy(&shop.places(), &shop.stage).unwrap();
        assert!(!shop.stage.exists());
        assert!(shop.recovered().iter().any(|folder| folder.join("files/late.txt").is_file()));
    }

    #[tokio::test]
    async fn a_play_test_check_that_did_not_run_is_told_and_never_counted() {
        use Playing::Ran;
        use Which::{Before, Candidate, Merged};
        let mut both = held("Coins", "#3 c1");
        both.unchecked = unchecked("", "#3 c2").unchecked;
        // Neither the branch nor the candidate could check it here.
        let runs = vec![(Merged, Ran(vec![both.clone()])), (Before, Ran(vec![])), (Candidate, Ran(vec![both.clone()]))];
        let (Plays::Held(found), _) = weighed(runs).await else { panic!("nobody broke anything") };
        let checks = ["c1", "c2", "c3"].map(task_check);
        assert_eq!(found.rechecked(3, &checks, false), 1, "c2 did not run, and nothing plays c3");
        assert_eq!(found.rechecked(3, &checks, true), 2, "the project's own tests ran as well");
        assert_eq!(found.told(), [Unchecked { what: "Coins: #3 c2".into(), why: NO_PICTURE.into() }]);
        assert_eq!(Held::default().rechecked(3, &checks, false), 0);
    }

    #[tokio::test]
    async fn a_check_that_ran_before_the_merge_and_can_not_run_after_it_goes_back() {
        use Playing::Ran;
        use Which::{Before, Candidate, Merged};
        let gone = || (Merged, Ran(vec![unchecked("Coins", "glow")]));
        let on_the_branch = vec![gone(), (Before, Ran(vec![held("Coins", "glow")]))];
        let came_with_it = vec![gone(), (Before, Ran(vec![])), (Candidate, Ran(vec![held("Coins", "glow")]))];
        for runs in [on_the_branch, came_with_it] {
            let (Plays::Broke { reason, .. }, _) = weighed(runs).await else { panic!("the check is lost") };
            assert_eq!(
                reason,
                "“Coins: glow” ran before and can't be checked any more (There is no picture to compare with yet)"
            );
        }
        let never = vec![gone(), (Before, Ran(vec![unchecked("Coins", "glow")]))];
        assert!(matches!(weighed(never).await.0, Plays::Held(held) if held.unchecked.len() == 1));
    }

    #[tokio::test]
    async fn a_game_this_computer_can_not_run_waits() {
        use Which::{Before, Merged};
        let no = || Playing::NoRunner("Godot was not found".into());
        let (Plays::NotNow(reason), _) = weighed(vec![(Merged, no())]).await else { panic!("nothing was played") };
        assert_eq!(reason, "the game's play tests could not be run here: Godot was not found");

        let broken = || Playing::Broken("The game's C# doesn't build:\nMain.cs(1,1): error".into());
        let runs = vec![(Merged, broken()), (Merged, broken()), (Before, broken())];
        let (Plays::NotNow(reason), _) = weighed(runs).await else { panic!("the branch is broken") };
        assert_eq!(
            reason,
            "the game on main does not run by itself (The game's C# doesn't build), so nothing can be merged into it. The \
             task is not the cause"
        );
        let runs = vec![(Merged, broken()), (Merged, broken()), (Before, Playing::Ran(vec![]))];
        let (Plays::Broke { reason, log }, _) = weighed(runs).await else { panic!("it broke the game") };
        assert_eq!(reason, "the game does not run with it (The game's C# doesn't build)");
        assert!(log.contains("Main.cs(1,1)"));

        // The first tasks of a game may come before there is one.
        let runs = vec![(Merged, Playing::NoGame), (Before, Playing::NoGame)];
        assert_eq!(weighed(runs).await.0, Plays::Held(Held::default()));
        let runs = vec![(Merged, Playing::NoGame), (Before, Playing::Ran(vec![]))];
        assert!(matches!(weighed(runs).await.0, Plays::Broke { .. }));
    }

    #[tokio::test]
    async fn only_a_play_test_the_candidate_broke_speaks_against_it() {
        use Playing::Ran;
        use Which::{Before, Candidate, Merged};
        let now = || Ran(vec![failed("Coins", "12, expected 30"), held("Jump", "height")]);
        let bad = |why: &str| Ran(vec![failed("Coins", why)]);
        let runs = vec![(Merged, now()), (Merged, bad("12")), (Before, Ran(vec![held("Coins", "score")]))];
        let (Plays::Broke { reason, .. }, _) = weighed(runs).await else { panic!("it worked before") };
        assert_eq!(reason, "“Coins” does not hold any more (score: 12, expected 30)");

        let runs = vec![(Merged, now()), (Merged, bad("12")), (Before, bad("12"))];
        assert!(matches!(weighed(runs).await.0, Plays::Held(held) if held.unchecked.is_empty()));
        let (ended, unsteady) = weighed(vec![(Merged, now()), (Merged, Ran(vec![held("Coins", "score")]))]).await;
        assert!(matches!(ended, Plays::Held(_)));
        assert_eq!(unsteady, ["Coins"]);

        // A second run that could not check it says nothing for it.
        let runs = vec![
            (Merged, now()),
            (Merged, Ran(vec![unchecked("Coins", "score")])),
            (Before, Ran(vec![held("Coins", "score")])),
        ];
        let (ended, unsteady) = weighed(runs).await;
        assert!(matches!(ended, Plays::Broke { .. }) && unsteady.is_empty());

        // It makes a game run that did not: what it did not break itself is told, not held against it.
        let repaired = |alone| {
            vec![(Merged, now()), (Merged, bad("12")), (Before, Playing::Broken("No".into())), (Candidate, Ran(alone))]
        };
        assert!(matches!(weighed(repaired(vec![held("Coins", "score")])).await.0, Plays::Broke { .. }));
        let runs = repaired(vec![failed("Coins", "12, expected 30")]);
        let (Plays::Held(held), _) = weighed(runs).await else { panic!("it repaired the game") };
        assert_eq!(
            held.told(),
            [Unchecked {
                what: "Coins: score".into(),
                why: "The game did not run before, so nobody can tell since when it fails (12, expected 30)".into()
            }]
        );
    }

    #[test]
    fn the_factorys_own_files_enter_the_history_with_a_version_only() {
        let shop = shop();
        shop.git(&["switch", "-q", "-c", "work"]);
        shop.write("a.txt", "two\n");
        git::commit_all(&shop.root, "work").unwrap();
        let commit = git::head(&shop.root).unwrap();
        shop.git(&["switch", "-q", "main"]);
        let head = git::head(&shop.root).unwrap();
        std::fs::create_dir_all(shop.root.join(".openidea/factory")).unwrap();
        shop.write(".openidea/factory/plan.md", "plan 1\n");
        shop.write(".openidea/other.txt", "mine\n");
        shop.write("b.txt", "not committed\n");

        shop.git(&["worktree", "add", "-q", "--detach", &shop.stage.to_string_lossy(), &head]);
        git::text(&shop.stage, &["merge", "--no-ff", "-q", "-m", "landing", &commit]).unwrap();
        let to = with_own_files(&shop.root, &shop.stage, OwnFiles::InHistory, OwnFiles::KeptOut).unwrap();
        // The record moved on while the merge was tested.
        shop.write(".openidea/factory/plan.md", "plan 2\n");
        advance(&shop.root, "main", &head, &to).unwrap();

        assert_eq!(git::head(&shop.root).unwrap(), to);
        assert_eq!(shop.git(&["show", "HEAD:.openidea/factory/plan.md"]), "plan 1");
        assert_eq!(
            (shop.read(".openidea/factory/plan.md").as_str(), shop.read("a.txt").as_str()),
            ("plan 2\n", "two\n")
        );
        let status = shop.git(&["status", "--porcelain", "--untracked-files=all"]);
        assert_eq!(status, " M .openidea/factory/plan.md\n M b.txt\n?? .openidea/other.txt");
        assert_eq!(shop.git(&["log", "-1", "--format=%P"]), format!("{head} {commit}"));
    }

    /// A candidate merged in the copy, with files of the factory in the person's folder.
    fn with_plan(shop: &Shop) -> (String, String) {
        let candidate = shop.candidate("a.txt", "two\n");
        std::fs::create_dir_all(shop.root.join(".openidea/factory")).unwrap();
        shop.write(".openidea/factory/plan.md", "plan 1\n");
        shop.merged(&candidate)
    }

    fn status(shop: &Shop) -> String {
        shop.git(&["status", "--porcelain", "--untracked-files=all"])
    }

    const DRAWN: &str = "built/work-board/bar.usual.html";

    impl Shop {
        /// Writes a file of the design book.
        fn draw(&self, path: &str, text: &str) {
            let at = self.root.join(DESIGN).join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        }
        fn drawn(&self, path: &str) -> String {
            self.read(&format!("{DESIGN}/{path}"))
        }
        fn landed(&self, path: &str) -> String {
            self.git(&["show", &format!("HEAD:{DESIGN}/{path}")])
        }
        /// Commits everything. [`git::commit_all`] leaves out what is new under `.openidea/`.
        fn commit(&self, message: &str) {
            self.git(&["add", "-A"]);
            self.git(&["commit", "-q", "-m", message]);
        }
        /// A committed book with one built screen and one page of Coming Next.
        fn with_book(&self) {
            self.draw("book.json", "{\n  \"format\": 2\n}\n");
            self.draw(DRAWN, "<div>first</div>\n");
            self.draw("built/work-board/list.usual.html", "<div>first list</div>\n");
            self.draw("next/refunds/bar.usual.html", "<div>first idea</div>\n");
            self.commit("book");
        }
        /// A candidate that writes these files of the book.
        fn designs(&self, files: &[(&str, &str)]) -> Candidate {
            self.git(&["checkout", "-q", "-b", "work"]);
            files.iter().for_each(|(path, text)| self.draw(path, text));
            self.commit("work");
            let commit = git::head(&self.root).unwrap();
            self.git(&["checkout", "-q", "main"]);
            Candidate { commit, ..shop().candidate("a.txt", "two\n") }
        }
        /// Lands it, with the book of the main checkout as it is now.
        fn land(&self, candidate: &Candidate, own: OwnFiles) {
            let (head, _) = self.merged(candidate);
            let to = with_own_files(&self.root, &self.stage, own, OwnFiles::InHistory).unwrap();
            advance(&self.root, "main", &head, &to).unwrap();
            assert_eq!(git::head(&self.root).unwrap(), to);
        }
    }

    #[test]
    fn a_landing_takes_built_from_the_branch_and_the_rest_from_the_main_checkout() {
        for own in [OwnFiles::KeptOut, OwnFiles::InHistory] {
            let shop = shop();
            shop.with_book();
            let candidate = shop.designs(&[
                (DRAWN, "<div>of the branch</div>\n"),
                ("next/refunds/bar.usual.html", "<div>of the branch</div>\n"),
                ("next/of-the-branch/page.json", "{}\n"),
                ("built/work-board/comments/c-1.json", "{\"of\": \"the branch\"}\n"),
            ]);
            shop.draw("next/refunds/bar.usual.html", "<div>second idea</div>\n");
            shop.draw("next/late-orders/page.json", "{}\n");
            shop.draw("built/work-board/comments/c-2.json", "{}\n");
            shop.land(&candidate, own);

            for (path, text) in [
                (DRAWN, "<div>of the branch</div>"),
                ("built/work-board/list.usual.html", "<div>first list</div>"),
                ("next/refunds/bar.usual.html", "<div>second idea</div>"),
                ("next/late-orders/page.json", "{}"),
                ("built/work-board/comments/c-2.json", "{}"),
            ] {
                assert_eq!((shop.landed(path).as_str(), shop.drawn(path).trim_end()), (text, text), "{own:?} {path}");
            }
            let files = shop.git(&["ls-tree", "-r", "--name-only", "HEAD"]);
            assert!(!files.contains("of-the-branch") && !files.contains("c-1.json"), "{files}");
            assert_eq!(status(&shop), "", "nothing of the book is left to commit");
        }
    }

    /// `commit_all` leaves out what the IDE makes by the same rule as the factory does.
    #[test]
    fn new_screens_a_builder_captured_land_with_its_work() {
        let shop = shop();
        shop.with_book();
        shop.git(&["checkout", "-q", "-b", "work"]);
        let new = ["screens/orders/list.json", "built/orders/list.usual.html", "styles/orders.css"];
        new.iter().for_each(|path| shop.draw(path, &format!("{path}\n")));
        shop.write(".openidea/changelists.json", "{}\n");
        assert!(git::commit_all(&shop.root, "work").unwrap());
        let commit = git::head(&shop.root).unwrap();
        shop.git(&["checkout", "-q", "main"]);
        let candidate = Candidate { commit, ..self::shop().candidate("a.txt", "two\n") };
        shop.land(&candidate, OwnFiles::KeptOut);
        for path in new {
            assert_eq!((shop.landed(path).as_str(), shop.drawn(path).trim_end()), (path, path));
        }
        assert!(!shop.git(&["ls-tree", "-r", "--name-only", "HEAD"]).contains("changelists"));
    }

    #[test]
    fn a_newer_capture_of_the_main_checkout_lands_where_the_branch_changed_nothing() {
        let shop = shop();
        shop.with_book();
        let candidate = shop.designs(&[(DRAWN, "<div>of the branch</div>\n")]);
        // Captured here, and in no commit yet: one screen again, one new, one gone.
        shop.draw(DRAWN, "<div>captured here</div>\n");
        shop.draw("built/work-board/late.usual.html", "<div>late</div>\n");
        std::fs::remove_file(shop.root.join(DESIGN).join("built/work-board/list.usual.html")).unwrap();
        shop.draw("styles/board.css", ".board__bar {}\n");
        shop.land(&candidate, OwnFiles::KeptOut);

        assert_eq!(shop.landed(DRAWN), "<div>of the branch</div>", "the branch changed this one");
        assert_eq!(shop.drawn(DRAWN), "<div>of the branch</div>\n");
        assert_eq!(shop.landed("built/work-board/late.usual.html"), "<div>late</div>");
        assert_eq!(shop.landed("styles/board.css"), ".board__bar {}");
        assert!(!shop.git(&["ls-tree", "-r", "--name-only", "HEAD"]).contains("list.usual.html"));
        assert_eq!(status(&shop), "");
    }

    #[test]
    fn a_group_the_branch_added_is_kept_beside_those_of_the_main_checkout() {
        let book = |groups: &str| format!("{{\n  \"format\": 2,\n  \"groups\": [{groups}]\n}}\n");
        let (shop_group, gone) = (r#"{ "id": "shop", "title": "Shop" }"#, r#"{ "id": "old", "title": "Old" }"#);
        let (theirs, ours) = (r#"{ "id": "back", "title": "Back" }"#, r#"{ "id": "mail", "title": "Mail" }"#);
        for open in [false, true] {
            let shop = shop();
            shop.with_book();
            shop.draw(BOOK, &book(&[shop_group, gone].join(", ")));
            shop.commit("groups");
            let candidate = shop.designs(&[(BOOK, &book(&[shop_group, gone, theirs].join(", ")))]);
            shop.draw(BOOK, &book(&[ours, shop_group].join(", ")));
            if !open {
                shop.commit("main went on");
            }
            shop.land(&candidate, OwnFiles::KeptOut);
            for text in [shop.landed(BOOK), shop.drawn(BOOK)] {
                let read: serde_json::Value = serde_json::from_str(&text).unwrap();
                let ids: Vec<&str> =
                    read["groups"].as_array().unwrap().iter().map(|g| g["id"].as_str().unwrap()).collect();
                assert_eq!(ids, ["mail", "shop", "back"], "open: {open}");
            }
        }
    }

    #[test]
    fn a_book_that_moves_on_while_the_merge_is_tested_keeps_what_it_has() {
        let shop = shop();
        shop.with_book();
        let group = |id: &str| format!("{{\"format\": 2, \"groups\": [{{\"id\": \"{id}\", \"title\": \"{id}\"}}]}}\n");
        let candidate = shop.designs(&[(BOOK, &group("back")), (DRAWN, "<div>of the branch</div>\n")]);
        let next = "next/refunds/bar.usual.html";
        shop.draw(next, "<div>second idea</div>\n");
        let (head, _) = shop.merged(&candidate);
        let to = with_own_files(&shop.root, &shop.stage, OwnFiles::KeptOut, OwnFiles::InHistory).unwrap();
        shop.draw(next, "<div>third idea</div>\n");
        shop.draw(BOOK, &group("mail"));
        advance(&shop.root, "main", &head, &to).unwrap();
        assert_eq!(
            (shop.landed(next).as_str(), shop.drawn(next).as_str()),
            ("<div>second idea</div>", "<div>third idea</div>\n")
        );
        let book = shop.drawn(BOOK);
        assert!(book.contains("mail") && book.contains("back"), "{book}");
    }

    #[test]
    fn a_merge_that_conflicts_only_in_built_screens_goes_on() {
        let shop = shop();
        shop.with_book();
        let candidate = shop.designs(&[(DRAWN, "<div>of the branch</div>\n")]);
        shop.draw(DRAWN, "<div>of another task</div>\n");
        shop.commit("landed meanwhile");
        let head = git::head(&shop.root).unwrap();
        let merged = merge(&shop.root, &shop.stage, &head, &candidate, "Work\n\nFactory-Landing: #1A x\n").unwrap();
        assert!(matches!(merged, Merge::Twice(_)));
        let to = with_own_files(&shop.root, &shop.stage, OwnFiles::KeptOut, OwnFiles::InHistory).unwrap();
        advance(&shop.root, "main", &head, &to).unwrap();
        assert_eq!(shop.landed(DRAWN), "<div>of the branch</div>");
        assert_eq!(shop.git(&["log", "-1", "--format=%P"]), format!("{head} {}", candidate.commit));

        // With code in the way as well it goes back to its Builder.
        shop.git(&["checkout", "-q", "-b", "more"]);
        shop.write("a.txt", "two\n");
        shop.draw(DRAWN, "<div>more</div>\n");
        shop.commit("more");
        let more = Candidate { commit: git::head(&shop.root).unwrap(), ..candidate };
        shop.git(&["checkout", "-q", "main"]);
        shop.write("a.txt", "three\n");
        shop.draw(DRAWN, "<div>again</div>\n");
        shop.commit("main went on");
        let head = git::head(&shop.root).unwrap();
        let merged = merge(&shop.root, &shop.stage, &head, &more, "More").unwrap();
        assert!(matches!(merged, Merge::Conflict { files, .. } if files.len() == 2));
    }

    #[test]
    fn a_landing_puts_the_book_back_when_the_main_checkout_lost_its_folder() {
        let shop = shop();
        shop.with_book();
        let candidate = shop.designs(&[("next/refunds/bar.usual.html", "<div>of the branch</div>\n")]);
        shop.merged(&candidate);
        std::fs::remove_dir_all(shop.root.join(DESIGN)).unwrap();
        with_own_files(&shop.root, &shop.stage, OwnFiles::KeptOut, OwnFiles::InHistory).unwrap();
        let at = |path: &str| std::fs::read_to_string(shop.stage.join(DESIGN).join(path)).unwrap();
        assert_eq!(at("next/refunds/bar.usual.html"), "<div>first idea</div>\n");
        assert_eq!(at(DRAWN), "<div>first</div>\n");
    }

    #[test]
    fn the_line_an_earlier_version_kept_the_book_out_with_goes() {
        let before = format!("mine.txt\n{EXCLUDED}\n/.openidea/factory/\n/.openidea/design/\n");
        let kept = excluded(&before, "", OwnFiles::KeptOut);
        assert_eq!(kept, format!("mine.txt\n{EXCLUDED}\n/.openidea/factory/\n"));
        assert_eq!(excluded(&before, "", OwnFiles::InHistory), "mine.txt\n");
        let own = "/.openidea/design/\n";
        assert_eq!(excluded(own, "", OwnFiles::InHistory), own, "a line of the person stays");
    }

    #[test]
    fn a_new_project_lands_without_the_factorys_own_files_and_shows_no_changes() {
        let shop = shop();
        let (head, commit) = with_plan(&shop);
        assert!(status(&shop).contains("plan.md"));
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        advance(&shop.root, "main", &head, &commit).unwrap();
        assert_eq!(shop.read("a.txt"), "two\n");
        assert_eq!(shop.git(&["ls-tree", "-r", "--name-only", "HEAD"]), "a.txt\nb.txt");
        assert_eq!((status(&shop).as_str(), shop.read(".openidea/factory/plan.md").as_str()), ("", "plan 1\n"));
    }

    #[test]
    fn own_files_that_enter_the_history_are_shown_again() {
        let shop = shop();
        let exclude = shop.root.join(".git/info/exclude");
        std::fs::create_dir_all(exclude.parent().unwrap()).unwrap();
        std::fs::write(&exclude, "# mine\nnotes.txt").unwrap();
        let (head, _) = with_plan(&shop);
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        let once = std::fs::read_to_string(&exclude).unwrap();
        assert!(once.starts_with("# mine\nnotes.txt\n"), "{once}");
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        assert_eq!(std::fs::read_to_string(&exclude).unwrap(), once, "the lines are added once");

        keep_own_files(&shop.root, OwnFiles::InHistory).unwrap();
        assert_eq!(std::fs::read_to_string(&exclude).unwrap(), "# mine\nnotes.txt\n");
        let to = with_own_files(&shop.root, &shop.stage, OwnFiles::InHistory, OwnFiles::KeptOut).unwrap();
        advance(&shop.root, "main", &head, &to).unwrap();
        assert_eq!(shop.git(&["show", "HEAD:.openidea/factory/plan.md"]), "plan 1");
    }

    #[test]
    fn what_is_known_about_repositories_enters_the_history_only_when_chosen() {
        const KNOWN: &str = ".openidea/factory/repositories/payments.toml";
        for chosen in [OwnFiles::KeptOut, OwnFiles::InHistory] {
            let shop = shop();
            let (head, _) = with_plan(&shop);
            std::fs::create_dir_all(shop.root.join(".openidea/factory/repositories")).unwrap();
            shop.write(KNOWN, "format = 1\n");
            keep_own_files(&shop.root, OwnFiles::InHistory).unwrap();
            keep_knowledge(&shop.root, OwnFiles::InHistory, chosen).unwrap();
            assert_eq!(status(&shop).contains("payments.toml"), chosen == OwnFiles::InHistory);
            assert!(status(&shop).contains("plan.md"), "the rest is shown");

            let to = with_own_files(&shop.root, &shop.stage, OwnFiles::InHistory, chosen).unwrap();
            advance(&shop.root, "main", &head, &to).unwrap();
            let landed = shop.git(&["ls-tree", "-r", "--name-only", "HEAD"]);
            assert!(landed.contains("plan.md"), "{landed}");
            assert_eq!(landed.contains("payments.toml"), chosen == OwnFiles::InHistory, "{landed}");
            assert_eq!(shop.read(KNOWN), "format = 1\n");
        }
    }

    #[test]
    fn the_line_for_what_is_known_comes_and_goes_by_itself() {
        let shop = shop();
        let file = shop.root.join(".git/info/exclude");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "mine.txt\n").unwrap();
        let text = || std::fs::read_to_string(&file).unwrap();
        for _ in 0..2 {
            keep_knowledge(&shop.root, OwnFiles::InHistory, OwnFiles::KeptOut).unwrap();
            assert_eq!(text(), format!("mine.txt\n{KNOWLEDGE_EXCLUDED}\n/.openidea/factory/repositories/\n"));
        }
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        keep_knowledge(&shop.root, OwnFiles::KeptOut, OwnFiles::KeptOut).unwrap();
        assert!(text().contains(EXCLUDED) && !text().contains(KNOWLEDGE_EXCLUDED), "{}", text());
        keep_own_files(&shop.root, OwnFiles::InHistory).unwrap();
        assert_eq!(text(), "mine.txt\n");
    }

    #[test]
    fn the_merged_result_is_tested_with_the_agreed_command() {
        let shop = shop();
        let agree = |at: &Path, text: &str| {
            let folder = at.join(ide_factory::policy::AGREEMENT);
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join("factory.toml"), text).unwrap();
        };
        std::fs::create_dir_all(&shop.stage).unwrap();
        assert_eq!(suite_line(&shop.root, &shop.stage), None);
        // What a candidate brings along is not what the person agreed to.
        agree(&shop.stage, "tests = \"true\"\n");
        assert_eq!(suite_line(&shop.root, &shop.stage), None);
        std::fs::write(shop.stage.join("go.mod"), "module orders\n").unwrap();
        assert_eq!(suite_line(&shop.root, &shop.stage).as_deref(), Some("go test ./..."));

        for unknown in ["", "build = \"make\"\n", "tests = \" \"\n"] {
            agree(&shop.root, unknown);
            assert_eq!(suite_line(&shop.root, &shop.stage).as_deref(), Some("go test ./..."), "{unknown:?}");
        }
        agree(&shop.root, "build = \"make\"\ntests = \"make check\"\n");
        assert_eq!(suite_line(&shop.root, &shop.stage).as_deref(), Some("make check"));
    }

    impl Shop {
        fn places(&self) -> Places {
            let base = self.root.parent().unwrap();
            let places = Places {
                root: self.root.clone(),
                data: base.join("data"),
                worktrees: base.join("shop.worktrees"),
                tag: String::new(),
            };
            std::fs::create_dir_all(&places.data).unwrap();
            places
        }

        /// The folders that keep what was in a copy, by name.
        fn recovered(&self) -> Vec<PathBuf> {
            let all = std::fs::read_dir(self.places().data.join(super::super::saved::FOLDER));
            let mut all: Vec<PathBuf> = all.into_iter().flatten().map(|e| e.unwrap().path()).collect();
            all.sort();
            all
        }
    }

    #[cfg(unix)]
    impl Shop {
        /// Merges a candidate that makes `a.txt` say "two", then builds and tests it. Answers what
        /// came of it and the commit it was merged into.
        async fn checks(&self, build: Option<&str>, line: Option<&str>) -> (Checked, String) {
            let (head, commit) = self.merged(&self.candidate("a.txt", "two\n"));
            let checked = self.check(&head, &commit, build, line, &CancellationToken::new()).await.unwrap();
            (checked, head)
        }

        async fn check(
            &self,
            head: &str,
            commit: &str,
            build: Option<&str>,
            line: Option<&str>,
            cancel: &CancellationToken,
        ) -> IdeResult<Checked> {
            let places = self.places();
            let (stage, project) = (self.stage.as_path(), self.stage.as_path());
            let merged = Merged {
                places: &places,
                made_in: None,
                stage,
                project,
                branch: "main",
                head,
                commit,
                is_quick: true,
                watch: None,
            };
            merged.check(build, line, cancel, &mut Vec::new()).await
        }
    }

    #[cfg(unix)]
    fn suite_at(commit: &str, command: &str, passed: bool) -> Suite {
        Suite { commit: commit.into(), command: command.into(), passed, counts: None }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_agreed_build_runs_before_the_tests_in_the_same_copy() {
        let shop = shop();
        let (checked, _) = shop.checks(Some("cp a.txt built.txt"), Some("grep -q two built.txt")).await;
        let Checked::Held(Some(suite)) = checked else { panic!("the tests did not find what was built") };
        assert!(suite.passed);
        assert_eq!(suite.command, "grep -q two built.txt");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_build_the_candidate_broke_is_not_called_failed_tests() {
        let shop = shop();
        let (build, tests) = ("grep -q one a.txt", "exit 1");
        let (checked, head) = shop.checks(Some(build), Some(tests)).await;
        let Checked::Broke { reason, line, ran, failed, .. } = checked else { panic!("it does not build") };
        assert_eq!(failed, None, "no test was counted");
        assert_eq!(reason, "the project's build (`grep -q one a.txt`) fails with it: exit code 1");
        assert_eq!((line.as_str(), ran.passed()), (build, false));
        assert_eq!(known_suite(&shop.places().data, &head, tests), None, "no test was run");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_branch_that_does_not_build_is_not_the_candidates_fault() {
        let shop = shop();
        let (build, tests) = ("grep -q never a.txt", "grep -q one a.txt");
        // Setup tried both on this commit, and they worked then.
        let head = git::head(&shop.root).unwrap();
        for line in [build, tests] {
            remember_suite(&shop.places().data, &suite_at(&head, line, true));
        }
        let (checked, tried) = shop.checks(Some(build), Some(tests)).await;
        assert_eq!(tried, head, "the branch has not moved");
        let Checked::NotNow(reason) = checked else { panic!("the candidate got the blame") };
        assert_eq!(
            reason,
            "main does not build by itself (`grep -q never a.txt`: exit code 1), so nothing can be merged into it. The task \
             is not the cause"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn tests_that_could_not_run_before_are_not_held_against_who_repairs_the_build() {
        let shop = shop();
        let (checked, head) = shop.checks(Some("grep -q two a.txt"), Some("exit 1")).await;
        assert!(matches!(checked, Checked::Held(Some(Suite { passed: false, .. }))));
        assert_eq!(known_suite(&shop.places().data, &head, "exit 1"), None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_build_this_computer_can_not_run_is_tried_again() {
        let shop = shop();
        let (checked, _) = shop.checks(Some("exit 127"), None).await;
        let Checked::NotNow(reason) = checked else { panic!("nobody's work is at fault") };
        assert_eq!(reason, "the project's build (`exit 127`) could not be run here: exit code 127");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn without_an_agreed_build_only_the_tests_run() {
        let nothing = shop().checks(None, None).await.0;
        assert!(matches!(nothing, Checked::Held(None)));

        let shop = shop();
        let tests = "grep -q one a.txt";
        let (checked, head) = shop.checks(None, Some(tests)).await;
        let Checked::Broke { reason, line, .. } = checked else { panic!("its tests fail") };
        assert_eq!(reason, "the project's tests (`grep -q one a.txt`) fail with it");
        assert_eq!(line, tests);
        assert_eq!(known_suite(&shop.places().data, &head, tests), Some(suite_at(&head, tests, true)));
    }

    /// The place is read in the merged result, not in the branch the copy goes back to.
    #[cfg(unix)]
    #[tokio::test]
    async fn what_a_candidate_broke_says_where_and_how_much() {
        let says = "grep -q one a.txt && exit 0; echo 'test late::refuses ... FAILED'; echo '---- late::refuses stdout ----'; \
                    echo \"thread 'late::refuses' panicked at a.txt:1:1:\"; echo 'it was taken'; \
                    echo 'test result: FAILED. 4 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out'; exit 1";
        let (checked, _) = shop().checks(None, Some(says)).await;
        let Checked::Broke { fault, failed, .. } = checked else { panic!("its tests fail") };
        let fault = fault.unwrap();
        assert_eq!((fault.file.as_deref(), fault.line, fault.code.as_deref()), (Some("a.txt"), Some(0), Some("two")));
        assert_eq!(fault.text.as_deref(), Some("refuses: it was taken"));
        assert_eq!(failed, Some((1, 5)));

        let builds = "grep -q one a.txt || { echo 'a.txt:1:1: error: not one'; exit 1; }";
        let (checked, _) = shop().checks(Some(builds), None).await;
        let Checked::Broke { fault, failed, .. } = checked else { panic!("it does not build") };
        assert_eq!((fault.unwrap().text.as_deref(), failed), (Some("not one"), None));

        // With nothing to show, the question gives the reason instead.
        let (checked, _) = shop().checks(None, Some("grep -q one a.txt")).await;
        let Checked::Broke { fault, .. } = checked else { panic!("its tests fail") };
        assert_eq!(fault, None);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_build_can_be_cancelled() {
        let shop = shop();
        let (head, commit) = shop.merged(&shop.candidate("a.txt", "two\n"));
        let cancel = CancellationToken::new();
        let stop = cancel.clone();
        let stopped = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(300));
            stop.cancel();
        });
        let from = std::time::Instant::now();
        let ended = shop.check(&head, &commit, Some("sleep 60"), Some("exit 0"), &cancel).await;
        assert!(matches!(ended, Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled));
        assert!(from.elapsed() < std::time::Duration::from_secs(30));
        stopped.join().unwrap();
    }

    #[test]
    fn what_somebody_wrote_in_the_copy_is_saved_before_it_goes() {
        let shop = shop();
        let places = shop.places();
        let (head, commit) = shop.merged(&shop.candidate("b.txt", "two\n"));
        drop_copy(&places, &shop.root.join("not there")).unwrap();
        renew(&places, &shop.stage, &commit).unwrap();
        assert!(shop.recovered().is_empty(), "nothing was written there");

        std::fs::write(shop.stage.join("notes.txt"), "mine\n").unwrap();
        std::fs::write(shop.stage.join("a.txt"), "changed by hand\n").unwrap();
        renew(&places, &shop.stage, &head).unwrap();
        assert_eq!(std::fs::read_to_string(shop.stage.join("a.txt")).unwrap(), "one\n");
        let kept = shop.recovered();
        assert_eq!(kept.len(), 1);
        let read = |path: &str| std::fs::read_to_string(kept[0].join("files").join(path)).unwrap();
        assert_eq!((read("notes.txt").as_str(), read("a.txt").as_str()), ("mine\n", "changed by hand\n"));

        // Written into the commit the copy is at already, which is only reset.
        std::fs::write(shop.stage.join("a.txt"), "again\n").unwrap();
        renew(&places, &shop.stage, &head).unwrap();
        assert_eq!(shop.recovered().len(), 2);
        std::fs::write(shop.stage.join("a.txt"), "again\n").unwrap();
        drop_copy(&places, &shop.stage).unwrap();
        assert_eq!((shop.recovered().len(), shop.stage.exists()), (2, false), "the same is kept once");
    }

    #[test]
    fn a_copy_with_a_commit_made_by_hand_stays() {
        let shop = shop();
        shop.merged(&shop.candidate("b.txt", "two\n"));
        std::fs::write(shop.stage.join("a.txt"), "mine\n").unwrap();
        git::text(&shop.stage, &["commit", "-q", "-a", "-m", "Mine"]).unwrap();
        let error = drop_copy(&shop.places(), &shop.stage).unwrap_err();
        assert!(error.message.contains("it has a commit that is on no branch"), "{}", error.message);
        assert_eq!(std::fs::read_to_string(shop.stage.join("a.txt")).unwrap(), "mine\n");
    }

    #[test]
    fn a_copy_that_was_cut_off_in_a_merge_does_not_stop_the_next_one() {
        let shop = shop();
        let candidate = shop.candidate("a.txt", "two\n");
        shop.write("a.txt", "three\n");
        git::commit_all(&shop.root, "ours").unwrap();
        let head = git::head(&shop.root).unwrap();
        git::detached(&shop.root, &shop.stage, &head).unwrap();
        assert!(!git::run(&shop.stage, &["merge", "--no-edit", &candidate.commit]).unwrap().ok);
        rescue(&shop.places(), &shop.stage).unwrap();
        let kept = std::fs::read_to_string(shop.recovered()[0].join("files/a.txt")).unwrap();
        assert!(kept.contains("two") && kept.contains("three"), "{kept}");
        let again = merge(&shop.root, &shop.stage, &head, &candidate, "Work").unwrap();
        assert!(matches!(again, Merge::Conflict { .. }));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn going_back_to_the_branch_saves_what_is_in_the_copy() {
        let shop = shop();
        shop.checks(None, Some("echo left > left.txt; exit 1")).await;
        let kept = shop.recovered();
        assert_eq!(std::fs::read_to_string(kept[0].join("files/left.txt")).unwrap(), "left\n");
    }

    #[test]
    fn the_own_files_are_kept_out_beside_the_lines_of_the_person() {
        let shop = shop();
        let file = shop.root.join(".git/info/exclude");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "mine.txt\n*.log\n").unwrap();
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("mine.txt\n*.log\n"), "{text}");
        for own in OWN {
            assert_eq!(text.lines().filter(|l| *l == format!("/{own}/")).count(), 1, "{text}");
        }
        keep_own_files(&shop.root, OwnFiles::KeptOut).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), text, "nothing twice");
        keep_own_files(&shop.root, OwnFiles::InHistory).unwrap();
        let after = std::fs::read_to_string(&file).unwrap();
        assert!(after.contains("mine.txt\n*.log\n") && !OWN.iter().any(|own| after.contains(own)), "{after}");
    }

    /// Looks like a secret and is none.
    fn fake(n: u32) -> String {
        format!("{}{n}{}", "f2Lm9Pz4", "Rt8Wn3Vb")
    }

    fn with_token(value: &str) -> String {
        format!("export const token = \"{value}\";\n")
    }

    #[test]
    fn a_landing_is_refused_while_a_commit_on_the_way_holds_a_secret() {
        let shop = shop();
        let mut candidate = shop.candidate("a.txt", "two\n");
        let look =
            |commit: &str, known: &[String]| holds_secret(&shop.root, "main", commit, &known.iter().cloned().collect());
        assert_eq!(look(&candidate.commit, &[]).unwrap(), None);

        shop.git(&["checkout", "-q", "work"]);
        for text in [with_token(&fake(1)), "export const token = read();\n".to_owned()] {
            shop.write("step.ts", &text);
            git::commit_all(&shop.root, "A step").unwrap();
        }
        candidate.commit = git::head(&shop.root).unwrap();
        shop.git(&["checkout", "-q", "main"]);
        let reason = look(&candidate.commit, &[]).unwrap().expect("the first step has it still");
        assert_eq!(
            reason,
            "An earlier commit on this branch holds a secret in step.ts, line 1. Nothing was pushed or merged. Hand over \
             again, so that the commits are made without it."
        );
        let prints: Vec<String> =
            secrets::scan("step.ts", &with_token(&fake(1))).into_iter().map(|found| found.print).collect();
        assert_eq!(look(&candidate.commit, &prints).unwrap(), None, "the person said that it is none");

        let error = look(&"0".repeat(40), &[]).unwrap_err();
        assert_ne!(error.kind, ErrorKind::InvalidInput, "who can't look blames nobody");
    }

    fn ticket(key: &str) -> ide_factory::Ticket {
        ide_factory::Ticket { key: key.into(), title: "Late orders".into(), kind: None, url: None }
    }

    #[test]
    fn a_merge_is_named_by_its_ticket_and_never_by_the_factorys_number() {
        let mut record = TaskRecord::new(52, "Refuse late orders", 0.0);
        assert_eq!(name_of(&record), "Refuse late orders");
        record.ticket = Some(ticket("ORD-733"));
        assert_eq!(name_of(&record), "Refuse late orders (ORD-733)");
        record.card.title = "ORD-733 Refuse late orders".into();
        assert_eq!(name_of(&record), "ORD-733 Refuse late orders", "the key stands once");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_secret_in_a_step_is_refused_before_anything_is_merged_and_a_clean_candidate_lands() {
        use ide_factory::{FactoryPaths, TaskState};
        let shop = shop();
        let clean = Candidate { letter: "B".into(), ..shop.candidate("a.txt", "two\n") };
        shop.git(&["checkout", "-q", "work"]);
        for text in [with_token(&fake(1)), "export const token = read();\n".to_owned()] {
            shop.write("step.ts", &text);
            git::commit_all(&shop.root, "A step").unwrap();
        }
        let secret = Candidate { letter: "A".into(), commit: git::head(&shop.root).unwrap(), ..clean.clone() };
        shop.git(&["checkout", "-q", "main"]);
        let before = git::head(&shop.root).unwrap();

        let places = shop.places();
        let base = shop.root.parent().unwrap().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = crate::Host::new(crate::HostConfig::for_test(&base)).shared();
        let paths = FactoryPaths { root: places.root.clone(), data: places.data.clone() };
        let factory = Factory::activate(paths, super::super::on_word::tests::setup()).await.unwrap();
        let landed = clean.commit.clone();
        let known = factory.record(move |c| {
            let mut record = TaskRecord::new(1, "Refuse late orders", c.now_ms);
            record.card.state = TaskState::NeedsYou;
            record.ticket = Some(ticket("ORD-733"));
            record.may_touch = vec!["a.txt".into(), "step.ts".into()];
            record.candidates = vec![secret, clean];
            c.state.tasks.insert(1, record);
            c.touch(1);
            Ok(())
        });
        known.await.unwrap();
        let running = Running::start(&host, factory, places, "shop".into(), false);
        let cancel = CancellationToken::new();

        // The build would fail and say so. It is never asked, and neither are the tests.
        let agreement = shop.root.join(ide_factory::policy::AGREEMENT).join("factory.toml");
        let agreed = std::fs::read(&agreement).ok();
        std::fs::create_dir_all(agreement.parent().unwrap()).unwrap();
        std::fs::write(&agreement, "build = \"exit 1\"\ntests = \"exit 1\"\n").unwrap();
        let outcome = integrate(&running, 1, "A", &cancel).await.unwrap();
        let EffectOutcome::Rejected { reason, proof, conflict, files, .. } = outcome else { panic!("{outcome:?}") };
        assert!(reason.starts_with("An earlier commit on this branch holds a secret in step.ts, line 1."), "{reason}");
        assert!(!reason.contains(&fake(1)) && proof.is_empty() && !conflict && files.is_empty());
        assert!(!shop.stage.exists(), "nothing was merged, so nothing was built or tested");
        assert_eq!(git::commit_of(&shop.root, "refs/heads/main").unwrap(), Some(before));

        match agreed {
            Some(text) => std::fs::write(&agreement, text).unwrap(),
            None => std::fs::remove_file(&agreement).unwrap(),
        }
        let outcome = integrate(&running, 1, "B", &cancel).await.unwrap();
        let EffectOutcome::Integrated { landing } = outcome else { panic!("{outcome:?}") };
        assert_eq!(git::commit_of(&shop.root, "refs/heads/main").unwrap().as_ref(), Some(&landing.commit));
        assert!(!landing.built, "no build was agreed");
        assert_eq!(shop.read("a.txt"), "two\n");
        assert_eq!(
            shop.git(&["log", "-1", "--format=%B", "main"]).trim_end(),
            format!("Refuse late orders (ORD-733)\n\nFactory-Landing: #1B {landed}")
        );
        // The mark is what a landing that was cut off is found by.
        let EffectOutcome::Integrated { landing: again } = integrate(&running, 1, "B", &cancel).await.unwrap() else {
            panic!("it landed")
        };
        assert_eq!(again.commit, landing.commit);
        running.halt();
    }

    /// The conflict of a file that both sides changed after `base`.
    fn conflict(path: &str, base: &str, theirs: &str, ours: &str) -> String {
        let shop = shop();
        // Whoever runs this may ignore such files everywhere.
        shop.git(&["config", "core.excludesFile", ".git/none"]);
        shop.write(path, base);
        git::commit_all(&shop.root, "base").unwrap();
        let candidate = shop.candidate(path, theirs);
        shop.write(path, ours);
        git::commit_all(&shop.root, "ours").unwrap();
        let head = git::head(&shop.root).unwrap();
        match merge(&shop.root, &shop.stage, &head, &candidate, "Work").unwrap() {
            Merge::Conflict { files, diff } => {
                assert_eq!(files, [path]);
                diff
            }
            Merge::Made(_) | Merge::Twice(_) => panic!("both changed it"),
        }
    }

    #[test]
    fn the_diff_of_a_conflict_never_carries_a_secret() {
        let diff = conflict("step.ts", "one\ntwo\n", &with_token(&fake(1)), &with_token(&fake(2)));
        assert!(diff.starts_with("diff --cc step.ts\n"), "{diff}");
        assert!(diff.contains("\n++<<<<<<< ") && diff.contains("\n++>>>>>>> "), "{diff}");
        assert_eq!(diff.matches("export const token = \"f2Lm••••••••\";").count(), 2, "{diff}");
        assert!(!diff.contains(&fake(1)) && !diff.contains(&fake(2)), "{diff}");

        let plain = conflict("b.txt", "one\n", "two\n", "three\n");
        assert!(plain.contains("\n+ two") && plain.contains("\n +three"), "{plain}");
    }

    #[test]
    fn a_conflict_in_the_middle_of_a_key_shows_none_of_it() {
        let key = |changed: &str| {
            let line = |n: u32| format!("{}{n:02}{}", "MIIEfakefake", "KeyTextKeyText");
            let mut lines: Vec<String> = (0..20).map(line).collect();
            lines[10] = format!("{changed}{}", "KeyTextKeyText99");
            let mark = |word: &str| format!("-----{word} {}-----", "PRIVATE KEY");
            format!("{}\n{}\n{}\n", mark("BEGIN"), lines.join("\n"), mark("END"))
        };
        let diff = conflict("server.txt", &key("base"), &key("theirs"), &key("ours"));
        assert!(!diff.contains("BEGIN"), "only the middle is shown: {diff}");
        assert!(diff.contains("<<<<<<<") && !diff.contains("KeyText"), "{diff}");
    }

    #[test]
    fn a_conflict_in_a_file_of_secrets_shows_only_its_name() {
        let diff = conflict(".env", "PLACE=one\n", "PLACE=two\n", "PLACE=three\n");
        assert!(diff.starts_with("diff --cc .env\n") && !diff.contains("PLACE"), "{diff}");
    }

    #[test]
    fn two_projects_of_a_repository_keep_their_own_lines() {
        let one = excluded("", "web [1]", OwnFiles::KeptOut);
        assert!(one.contains("/web \\[1]/.openidea/factory/\n"), "{one}");
        let both = excluded(&one, "api", OwnFiles::KeptOut);
        assert_eq!(excluded(&both, "api", OwnFiles::InHistory), one);
        assert_eq!(excluded(&one, "web [1]", OwnFiles::InHistory), "");
        assert_eq!(excluded("*.log", "", OwnFiles::InHistory), "*.log", "nothing of ours was in it");
    }
}
