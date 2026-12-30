//! The Committer's half in Git: it turns what a Builder hands over into commits, and carries out what
//! the person decides about them.
//!
//! The order of a hand-over. A computer that stops between two steps loses nothing: what is named in
//! brackets is what there is then, and the next hand-over begins at 1 again.
//!
//! 1. The folder is saved on a hidden ref, without files that hold a secret. (Nothing else changed.)
//! 2. The record says that the files are sorted. (A sheet that sorts; the next one replaces it.)
//! 3. An agent without tools groups them. A secret in a file that is needed ends it here.
//! 4. A checkout of its own is made at the newest commit that stays as it is. (A folder too many; the
//!    next hand-over removes it.)
//! 5. The commits are made there, with the project's hooks. (Commits no branch names.)
//! 6. The checkout goes away, and the commits are compared with the saved folder.
//! 7. The branch moves, if it is still where it was. (The index is behind; nothing reads it before
//!    it is set.)
//! 8. The index follows. What the person staged of a file that is in none of the commits stays staged.
//!    From here the hand-over is done in Git.
//! 9. What a hook changed is written into the folder, where the file is still as it was saved. (The
//!    folder has the version from before the hook. A hand-over begins again; an include does it then.)
//! 10. The record gets the sheet.
//!
//! An error up to 8 puts the branch and the index back. Files of the folder are written in 9 only.
//! The one exception is the person's own word: a file they discard or move to another task goes back
//! to the project's version once its copy, and for a move its patch, is on the disk ([`moves`]).
//!
//! Whatever leaves this module went through [`secrets::mask`].

mod ask;
mod diff;
mod folder;
mod ignore;
mod moves;
pub mod own;
mod sheet;
mod snapshot;
mod stage;
#[cfg(test)]
mod tests;

use super::resources::Places;
use super::runner::Running;
use super::{blocking, erase, git, made, names, review, versions};
use ask::{Agents, Ask};
pub(crate) use diff::{masked as masked_diff, masked_proposal};
use futures::future::BoxFuture;
use ide_agent::AgentTaskFactory;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::commits::{self, Changed, Grouped, Scope};
use ide_factory::engine::{self, commits as record, rules};
use ide_factory::repositories::elsewhere;
use ide_factory::{
    CandidateFacts, CommitFallback, CommitFileState, CommitGroup, CommitRules, CommitSheet, CommitState, Factory,
    FactoryAction, LeftDecision, LeftReason, Message, MessageKind, Role, RoleSetup, State, TaskRecord, TaskState,
    secrets, usage,
};
use parking_lot::Mutex;
use snapshot::{Asked, Past, Place, Taken, which_branch};
use stage::{Hooked, Planned, Stage};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

const IGNORE_FILE: &str = ".gitignore";
/// Where [`secret_on_the_way`] says a secret is that no file holds.
pub const IN_MESSAGE: &str = "its message";
/// Subjects of the history the messages are written like.
const HISTORY: &str = "-20";

/// The steps after which a test stops the work.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Step {
    Saved,
    /// The record says that they are sorted now.
    Noted,
    Sorted,
    Staged,
    Committed,
    Moved,
    Indexed,
    /// What belongs into the folder is written. For a file that goes to another task: its patch is.
    Kept,
    Written,
}

type Watch = Arc<dyn Fn(Step) -> IdeResult<()> + Send + Sync>;

/// Whose the changes in a task's folder are. Asked again whenever something depends on it, because
/// the person may edit at any time. It reads files and blocks.
#[derive(Clone)]
struct Whose {
    /// The person's own edits in the folder of a task, from the project's folder.
    own: Arc<dyn Fn(u32) -> BTreeSet<String> + Send + Sync>,
    /// Whether it can be known in this folder at all.
    is_known: Arc<dyn Fn(&Path) -> bool + Send + Sync>,
}

impl Whose {
    fn of(running: &Arc<Running>) -> Self {
        let (own, known) = (running.clone(), running.clone());
        Self {
            own: Arc::new(move |task| versions::by_hand(&own, task)),
            is_known: Arc::new(move |folder| known.knows_whose(folder)),
        }
    }

    /// [`Self::own`] from the top of the repository.
    fn own_in(&self, place: &Place, task: u32) -> BTreeSet<String> {
        from_top(&(self.own)(task), place)
    }
}

fn from_top(paths: &BTreeSet<String>, place: &Place) -> BTreeSet<String> {
    paths.iter().map(|p| git::in_repository(p, &place.project)).collect()
}

/// All the work needs of a running factory.
#[derive(Clone)]
struct Bench {
    factory: Factory,
    places: Places,
    ask: Arc<dyn Ask>,
    whose: Whose,
    watch: Watch,
}

/// What the record says about a task and how its commits are made.
struct Case {
    task: u32,
    record: TaskRecord,
    rules: CommitRules,
    /// The project's own branch.
    branch: String,
    pull_request: bool,
    /// Lines the person wants in `.gitignore`.
    wanted: Vec<String>,
    /// Those of them another task has made a commit for.
    elsewhere: BTreeSet<String>,
    /// Who wrote the change, as the last line of a message names them.
    author: String,
    /// The person's own edits in the task's folder, from the project's folder.
    by_hand: BTreeSet<String>,
}

impl Case {
    fn past(&self, places: &Places) -> IdeResult<Past> {
        let r = &self.record;
        let repository = elsewhere(r.card.repository.as_deref());
        let own = |b: &made::MadeBranch| b.task == self.task && elsewhere(b.repository.as_deref()) == repository;
        Ok(Past {
            pushed: r.card.pull_request.as_ref().map(|p| p.pushed.clone()),
            start: r.start_commit.clone(),
            branch: self.own_branch().map(str::to_owned),
            made: made::read(&places.data)?.branches.into_iter().filter(own).map(|b| b.name).collect(),
            sorted: r.sheet.iter().flat_map(|s| &s.commits).map(|k| k.commit.clone()).collect(),
            called: called(r),
        })
    }

    /// The branch its commits belong on. A task that only finds something out has no use for one.
    fn own_branch(&self) -> Option<&str> {
        self.record.workspace.branch.as_deref().filter(|_| !self.record.finds)
    }

    fn place(&self, places: &Places, folder: &Path) -> IdeResult<Place> {
        let base = review::base_in(places, self.pull_request, &self.branch, false);
        Place::find(places, folder, &base, &self.branch, &self.past(places)?)
    }

    fn by_hand(&self, place: &Place) -> BTreeSet<String> {
        from_top(&self.by_hand, place)
    }

    /// What the person decided, for the files as the folder has them now: one they included and that was
    /// changed since counts like any other.
    fn decided(&self, top: &Path) -> IdeResult<BTreeMap<String, LeftDecision>> {
        Ok(record::decided(&self.record, &snapshot::in_folder(top, self.record.sheet_included.keys())?))
    }

    fn asked<'a>(
        &'a self,
        by_hand: &'a BTreeSet<String>,
        decided: &'a BTreeMap<String, LeftDecision>,
        before: Option<&'a str>,
    ) -> Asked<'a> {
        Asked { task: self.task, not_secret: &self.record.not_secret, decided, by_hand, before }
    }

    fn limit(&self) -> u64 {
        u64::from(self.rules.larger_than_kb) * 1024
    }

    fn key(&self) -> Option<&str> {
        self.record.ticket.as_ref().map(|t| t.key.as_str())
    }

    fn scope(&self) -> Scope {
        let r = &self.record;
        Scope {
            title: r.card.title.clone(),
            key: self.key().map(str::to_owned),
            goal: r.goal.clone(),
            includes: r.includes.clone(),
            excludes: r.excludes.clone(),
            may_touch: r.may_touch.clone(),
            checks: r.checks.iter().map(|c| c.text.clone()).collect(),
        }
    }
}

/// How messages are written here.
struct Style {
    history: Vec<String>,
    person: String,
}

impl Style {
    fn read(top: &Path, from: &str) -> IdeResult<Self> {
        let history = git::text(top, &["log", "--no-merges", "--format=%s", HISTORY, from])?;
        let set = |key: &str| Ok::<_, IdeError>(git::run(top, &["config", key])?.stdout.trim().to_owned());
        let (name, address) = (set("user.name")?, set("user.email")?);
        let person = if address.is_empty() { String::new() } else { format!("{name} <{address}>") };
        Ok(Self { history: history.lines().map(secrets::mask).collect(), person })
    }
}

/// Everything about one hand-over that is read before anything is decided.
struct Read {
    place: Place,
    taken: Taken,
    style: Style,
    ignore: ignore::Ignore,
    /// What the person decided and still holds for what the files are now.
    decided: BTreeMap<String, LeftDecision>,
    /// Nothing changed since the last one.
    same: bool,
}

/// One task's commits are worked on by one at a time.
fn turn_of(root: &Path, task: u32) -> Arc<tokio::sync::Mutex<()>> {
    type Turns = Mutex<HashMap<(PathBuf, u32), Arc<tokio::sync::Mutex<()>>>>;
    static TURNS: OnceLock<Turns> = OnceLock::new();
    TURNS.get_or_init(Turns::default).lock().entry((root.to_path_buf(), task)).or_default().clone()
}

/// An error as it may be read anywhere: without secrets, and only one that comes from a hook of the
/// project says so in its first line.
fn told(mut e: IdeError) -> IdeError {
    let hook = stage::is_refusal(&e.message);
    e.message = secrets::mask(&e.message);
    let first = e.message.lines().next().unwrap_or_default().to_lowercase();
    if !hook && first.contains("hook") {
        e.message = format!("The commits could not be made.\n{}", e.message);
    }
    e
}

/// What a task is called where the person reads it: its ticket, else its number.
fn called(record: &TaskRecord) -> String {
    let ticket = record.ticket.as_ref().map(|t| &t.key).or(record.card.ticket.as_ref());
    ticket.cloned().unwrap_or_else(|| format!("#{}", record.card.id))
}

/// The question the person has to answer first when the folder of a task is on another branch than
/// the task. Until then nothing is committed and nothing lands.
pub(super) fn on_another_branch(record: &TaskRecord) -> Option<String> {
    let (on, own) = (record.workspace.on.as_ref()?, record.workspace.branch.as_ref()?);
    (on != own && !record.finds).then(|| which_branch(&called(record), on, own))
}

/// Commits what the member of `session` built, and says what there is to test.
pub async fn hand_over(
    running: &Arc<Running>,
    session: &str,
    seat: &AgentTaskFactory,
    task: u32,
    cancel: &CancellationToken,
) -> IdeResult<CandidateFacts> {
    let _stop = running.stop_with(cancel);
    let work = async {
        let folder = running.ground(session)?.worktree;
        let bench = Bench::of(running, task).await?;
        let before = sheet_of(running, task).await;
        let done = bench.hand_over(folder, task, &seat.member, cancel).await;
        show_sorted(running, task, before.as_ref(), done.is_ok()).await;
        done
    };
    erase(work).await.map_err(told)
}

async fn sheet_of(running: &Arc<Running>, task: u32) -> Option<CommitSheet> {
    running.factory.read(|s| s.tasks.get(&task)?.sheet.clone()).await.ok().flatten()
}

/// Whoever follows the task sees what was sorted. Nothing is said when it stayed as it was.
async fn show_sorted(running: &Arc<Running>, task: u32, before: Option<&CommitSheet>, is_done: bool) {
    let sheet = sheet_of(running, task).await;
    if let Some(sheet) = sheet.filter(|now| is_news(before, now, is_done)) {
        running.steps.sorted(task, &sheet);
    }
}

/// Work that failed is only news when it holds something back: then its sheet asks the person.
fn is_news(before: Option<&CommitSheet>, now: &CommitSheet, is_done: bool) -> bool {
    before != Some(now) && now.state != CommitState::Sorting && (is_done || now.state == CommitState::HeldBack)
}

/// Carries out a move of the person. One that can't be carried out is refused in the record, which is
/// an answer too; an error means that it can be tried again.
pub async fn recommit(running: &Arc<Running>, task: u32, move_id: &str, cancel: &CancellationToken) -> IdeResult<()> {
    let _stop = running.stop_with(cancel);
    let work = async {
        let bench = Bench::of(running, task).await?;
        let before = sheet_of(running, task).await;
        bench.recommit(task, move_id, cancel).await?;
        // A move that was refused leaves the commits as they are.
        let now = sheet_of(running, task).await;
        let commits = |sheet: &Option<CommitSheet>| sheet.as_ref().map(|s| s.commits.clone());
        if commits(&before) != commits(&now) {
            show_sorted(running, task, before.as_ref(), true).await;
        }
        Ok(())
    };
    erase(work).await.map_err(told)
}

/// The diff of one commit of the sheet, or of everything that is in none. Masked.
pub async fn sheet_diff(running: &Arc<Running>, task: u32, commit: Option<String>) -> IdeResult<String> {
    let work = async {
        let bench = Bench::of(running, task).await?;
        bench.sheet_diff(task, commit).await
    };
    erase(work).await.map_err(told)
}

/// Whether `commit` may be pushed or merged: no commit on the way to it that is only here holds a
/// secret, also not one that a later commit took out again. Whoever pushes or merges asks this first.
/// When it can't be found out the answer is no. `branch`: the project's own.
pub fn may_leave(
    root: &Path,
    branch: &str,
    pull_request: bool,
    commit: &str,
    not_secret: &BTreeSet<String>,
) -> IdeResult<()> {
    match secret_on_the_way(root, branch, pull_request, commit, not_secret)? {
        None => Ok(()),
        Some(place) => Err(told(IdeError::invalid(format!(
            "An earlier commit on this branch holds a secret in {place}. Nothing was pushed or merged. \
             Hand over again, so that the commits are made without it."
        )))),
    }
}

/// Refuses a move of the person that the folder does not allow and the record can't know about. Asked
/// before anything is recorded: the record has no size of a file.
pub async fn check(factory: &Factory, action: &FactoryAction) -> IdeResult<()> {
    let FactoryAction::CommitMoveToTask { task, paths } = action else { return Ok(()) };
    let folder = factory.read(|s| s.tasks.get(task).and_then(|t| folder_of(t).ok())).await?;
    // Without its folder nothing is moved: that is said when it is carried out.
    let Some(folder) = folder else { return Ok(()) };
    let paths = paths.clone();
    blocking(move || {
        let top = git::top(&folder)?;
        match paths.iter().find(|p| !snapshot::has_copy(&top, p)) {
            Some(path) => Err(IdeError::invalid(format!(
                "{} is too large to be moved to another task.",
                secrets::mask(path.rsplit('/').next().unwrap_or(path))
            ))),
            None => Ok(()),
        }
    })
    .await
}

/// Where the secret is that [`may_leave`] refuses `commit` for: a file with its line, or
/// [`IN_MESSAGE`].
pub fn secret_on_the_way(
    root: &Path,
    branch: &str,
    pull_request: bool,
    commit: &str,
    not_secret: &BTreeSet<String>,
) -> IdeResult<Option<String>> {
    let look = || {
        let base = review::base_ref(root, pull_request, branch, false);
        snapshot::secret_in(&git::top(root)?, &[&base, "--remotes"], commit, not_secret)
    };
    Ok(look().map_err(told)?.map(|place| secrets::mask(&place)))
}

/// Whether the file at `path` in the checkout at `top` is exactly `entry`.
pub(super) fn has_exactly(top: &Path, path: &str, entry: &git::Entry) -> IdeResult<bool> {
    folder::is(top, path, entry)
}

/// What the work in a folder that is in no commit would be as one commit.
#[derive(Debug, PartialEq)]
pub(super) struct Uncommitted {
    pub tree: String,
    /// Repositories inside this one. They are not in the tree.
    pub modules: BTreeSet<String>,
    /// Of every file that differs, also of those that are left out.
    pub digest: String,
}

/// The tree a commit of all that is in no commit would have. What the rules leave out has the version
/// of the last commit there, and a secret is not written into the repository's store. The person's own
/// edits do count: nothing else has them once the folder is gone.
pub(super) fn uncommitted(
    top: &Path,
    record: &TaskRecord,
    rules: &CommitRules,
    index: &Path,
) -> IdeResult<Uncommitted> {
    let head = git::head(top)?;
    let new = git::bytes(top, &["ls-files", "-z", "--others", "--exclude-standard"], None, None)?;
    let known = git::differences(top, &["--no-renames", &head, "--"], None)?.into_iter().map(|d| d.path);
    let paths: BTreeSet<String> = known.chain(git::parts(&new)).collect();
    let (mut changed, modules, digest) = snapshot::own(top, &head, &paths)?;
    let is_gone = |c: &Changed| c.file.state == CommitFileState::Deleted;
    // One that is too large to be read was not searched for secrets.
    changed.retain(|c| is_gone(c) || c.bytes <= commits::LARGEST_COPY);
    changed.retain(|c| c.file.state != CommitFileState::Added || !git::made_by_ide(&c.file.path));
    let decided = record::decided(record, &snapshot::in_folder(top, record.sheet_included.keys())?);
    let mut kept = commits::sort(changed, rules, &decided, &record.not_secret).open;
    kept.retain(|c| c.secrets.is_empty());

    let (gone, there): (Vec<_>, Vec<_>) = kept.iter().partition(|c| is_gone(c));
    let at = Some(index);
    git::bytes(top, &["read-tree", &head], at, None)?;
    let nothing = snapshot::nothing(&head);
    snapshot::set_entries(top, at, gone.iter().map(|c| (&c.file.path, &nothing)))?;
    let add = ["-c", "core.safecrlf=false", "update-index", "--add", "--remove", "--replace", "-z", "--stdin"];
    git::bytes(top, &add, at, Some(&git::listed(there.iter().map(|c| c.file.path.as_str()))))?;
    let tree = String::from_utf8_lossy(&git::bytes(top, &["write-tree"], at, None)?).trim().to_owned();
    Ok(Uncommitted { tree, modules, digest })
}

/// Removes what was kept of a task's folder, once the folder is cleaned up.
pub fn forget(places: &Places, task: u32) -> IdeResult<()> {
    match stage::clear(places, task) {
        Ok(None) => {}
        Ok(Some(folder)) => tracing::info!("what the commits of #{task} left is in {}", folder.display()),
        Err(e) => tracing::warn!("the checkout for the commits of #{task}: {}", secrets::mask(&e.message)),
    }
    snapshot::forget(places, task).map_err(told)
}

impl Bench {
    async fn of(running: &Arc<Running>, task: u32) -> IdeResult<Self> {
        let role = |s: &ide_factory::State| engine::allowed_setup(s, Role::Committer);
        let setup: Option<RoleSetup> = running.factory.read(role).await?;
        let (host, root) = (running.host()?, running.places.root.clone());
        Ok(Self {
            factory: running.factory.clone(),
            places: running.places_of(task).await?,
            ask: Arc::new(Agents {
                host,
                agents: None,
                root,
                setup,
                task: Some(task),
                factory: Some(running.factory.clone()),
            }),
            whose: Whose::of(running),
            watch: Arc::new(|_| Ok(())),
        })
    }

    async fn saw(&self, step: Step) -> IdeResult<()> {
        let watch = self.watch.clone();
        blocking(move || watch(step)).await
    }

    async fn own(&self, task: u32) -> IdeResult<BTreeSet<String>> {
        let whose = self.whose.clone();
        blocking(move || Ok((whose.own)(task))).await
    }

    async fn case(&self, task: u32, author: Option<&str>, by_hand: BTreeSet<String>) -> IdeResult<Arc<Case>> {
        let read = self.factory.read(move |s| {
            let record = s.tasks.get(&task)?.clone();
            let author = author.map(str::to_owned).or_else(|| record.candidates.last().map(|k| k.by.clone()));
            let author = author.unwrap_or_else(|| "Builder".to_owned());
            let others =
                s.tasks.values().filter(|t| t.card.id != task && !t.is_aside() && t.card.state != TaskState::Done);
            let elsewhere =
                others.filter_map(|t| t.sheet.as_ref()).flat_map(|sheet| ignore::made(&sheet.commits)).collect();
            let repository = ide_factory::repositories::elsewhere(record.card.repository.as_deref());
            let terms = s.terms(repository);
            let pull_request = review::by_pull_request(s, repository);
            Some(Case {
                task,
                rules: terms.commit,
                branch: s.branch_of(&record),
                pull_request,
                record,
                wanted: rules::to_ignore(s),
                elsewhere,
                author: format!("{author} <factory@localhost>"),
                by_hand,
            })
        });
        read.await?.map(Arc::new).ok_or_else(|| IdeError::not_found(format!("There is no task #{task}.")))
    }

    /// Asks the person when the folder is on another branch than the task, before anything is made
    /// there.
    async fn right_branch(&self, case: &Case, folder: &Path) -> IdeResult<()> {
        let Some(own) = case.own_branch().map(str::to_owned) else { return Ok(()) };
        let (at, task) = (folder.to_path_buf(), case.task);
        let on = blocking(move || {
            let out = git::run(&at, &["symbolic-ref", "-q", "--short", "HEAD"])?;
            Ok(out.ok.then(|| out.stdout.trim().to_owned()))
        });
        // Without a branch it is refused where the folder is read.
        let Some(on) = on.await? else { return Ok(()) };
        if on == own && case.record.workspace.on.is_none() {
            return Ok(());
        }
        let name = on.clone();
        let asks = self.factory.record(move |c| Ok(engine::ask_which_branch(c, task, &name))).await?;
        if !asks && on == own {
            return Ok(());
        }
        Err(IdeError::invalid(format!(
            "{} Nothing was committed: that is for the person to say.",
            which_branch(&called(&case.record), &on, &own)
        )))
    }

    async fn hand_over(
        &self,
        folder: PathBuf,
        task: u32,
        member: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<CandidateFacts> {
        let turn = turn_of(&self.places.root, task);
        let _turn = turn.lock().await;
        let case = self.case(task, Some(member), self.own(task).await?).await?;
        self.right_branch(&case, &folder).await?;
        let (places, c, at, whose) = (self.places.clone(), case.clone(), folder.clone(), self.whose.clone());
        let read = blocking(move || read(&places, &c, &at, &whose)).await?;
        self.saw(Step::Saved).await?;
        if read.same {
            // The sheet stands as it is.
            return blocking(move || facts(&read, &case, &read.place, &folder, case.record.sheet.as_ref())).await;
        }
        let done = self.sort(&case, Arc::new(read), folder, cancel).await;
        if done.is_err() {
            let stopped = self.factory.record(move |c| {
                record::stopped(c, task);
                Ok(())
            });
            if let Err(e) = stopped.await {
                tracing::warn!("the sorting of #{task} ended: {}", secrets::mask(&e.message));
            }
        }
        done
    }

    async fn sort(
        &self,
        case: &Arc<Case>,
        read: Arc<Read>,
        folder: PathBuf,
        cancel: &CancellationToken,
    ) -> IdeResult<CandidateFacts> {
        let task = case.task;
        let mut changed = read.taken.changed.clone();
        if read.ignore.ours {
            changed.retain(|c| c.file.path != IGNORE_FILE);
        }
        let files = changed.iter().map(|c| c.file.clone()).collect();
        self.factory.record(move |c| record::sorting(c, task, files)).await?;
        self.saw(Step::Noted).await?;

        let sorted = commits::sort(changed, &case.rules, &read.decided, &case.record.not_secret);
        let mut grouped = Grouped::default();
        if !sorted.open.is_empty() && !case.record.work_steps.commits {
            grouped = in_one(&case.scope(), &sorted.open, &read.style);
        } else if !sorted.open.is_empty() {
            let (r, files, limit) =
                (read.clone(), sorted.open.iter().map(|c| c.file.clone()).collect::<Vec<_>>(), case.limit());
            let diff = blocking(move || diff::from_disk(&r.place.top, &r.taken.floor, &files, limit)).await?;
            grouped = self.group(&case.scope(), &sorted.open, &diff, &read.style, &case.rules, cancel).await?;
        }
        self.saw(Step::Sorted).await?;

        let mut left = sorted.left;
        left.append(&mut grouped.left);
        let planned: BTreeSet<&str> = grouped.commits.iter().flat_map(|c| &c.files).map(|f| f.path.as_str()).collect();
        let held: Vec<&Changed> =
            sorted.open.iter().filter(|f| !f.secrets.is_empty() && planned.contains(f.file.path.as_str())).collect();
        if let Some(first) = held.first() {
            let error = waits(first);
            let others = planned.len() - held.len();
            let (r, c, known) = (read.clone(), case.clone(), case.record.sheet.clone());
            let mut commits = blocking(move || sheet::commits(&r.place, &c.wanted)).await?;
            // What the Builder committed on the way is no commit of the Committer.
            commits.retain(|k| known.as_ref().is_some_and(|s| s.commits.iter().any(|old| old.commit == k.commit)));
            // The question is about the first one, so those that are needed come before the others.
            left.splice(0..0, held.iter().map(|f| sheet::holds(f)));
            let mut sheet = sheet::of(CommitState::HeldBack, commits, left, &read.place);
            let wait = match others {
                0 => None,
                1 => Some("1 other file waits with it.".to_owned()),
                n => Some(format!("{n} other files wait with it.")),
            };
            sheet.note = wait.into_iter().chain(read.taken.note.clone()).reduce(|a, b| format!("{a} {b}"));
            let contents = read.taken.contents.clone();
            self.factory
                .record(move |c| {
                    c.contents = contents;
                    record::sorted(c, task, sheet)
                })
                .await?;
            return Err(error);
        }

        // What goes in, and what may differ from the saved folder in the end.
        let mut except = read.taken.aside.clone();
        for file in &left {
            except.insert(file.file.path.clone());
            except.extend(file.file.from.clone());
        }
        let ignores = &read.ignore;
        let mut all = Vec::new();
        let mut write = Hooked::new();
        if !grouped.commits.is_empty() || ignores.ours {
            for (pattern, entry) in &ignores.commits {
                let message = ignore::message(pattern, case, &read.style);
                all.push(Planned { message, entries: [(IGNORE_FILE.to_owned(), entry.clone())].into() });
                except.insert(IGNORE_FILE.to_owned());
            }
            if let Some(change) = ignores.folder.clone().filter(|_| !left.iter().any(|f| f.file.path == IGNORE_FILE)) {
                write.insert(IGNORE_FILE.to_owned(), change);
            }
        }
        for commit in &grouped.commits {
            let mut entries = BTreeMap::new();
            for file in &commit.files {
                let new = read.taken.entries.get(&file.path).ok_or_else(changed_meanwhile)?;
                entries.insert(file.path.clone(), new.clone());
                if let Some(from) = &file.from
                    && let Some(old) = read.taken.entries.get(from)
                {
                    entries.insert(from.clone(), old.clone());
                }
            }
            if let (Some(entry), Some((_, with))) = (entries.get_mut(IGNORE_FILE), &ignores.folder) {
                entry.clone_from(with);
                except.insert(IGNORE_FILE.to_owned());
            }
            let message = commits::message(commit, &case.rules, &read.style.person, &case.author);
            all.push(Planned { message, entries });
        }

        let check = Check { tree: read.taken.commit.clone(), except };
        // The sorting took a while: whoever lost the task meanwhile changes no commit of it.
        self.still_held(case).await?;
        let place = self.build(case, &read.place, &read.taken.floor, all, check, write, cancel).await?;
        let (r, c, note) = (read.clone(), case.clone(), read.taken.note.clone());
        let (sheet, facts) = blocking(move || {
            let mut sheet = sheet::of(CommitState::Ready, sheet::commits(&place, &c.wanted)?, left, &place);
            sheet.note = note;
            let facts = facts(&r, &c, &place, &folder, Some(&sheet))?;
            Ok((sheet, facts))
        })
        .await?;
        let given = read.taken.contents.clone();
        let contents = shown(&given, &sheet, &facts.contents);
        self.factory
            .record(move |c| {
                if let Some(record) = c.state.tasks.get_mut(&task) {
                    // What a hook of the project made of a file is still the file the person included.
                    for (path, seen) in &mut record.sheet_included {
                        if given.get(path) == Some(&*seen)
                            && let Some(made) = contents.get(path)
                        {
                            seen.clone_from(made);
                        }
                    }
                }
                c.contents = contents;
                record::sorted(c, task, sheet)
            })
            .await?;
        Ok(facts)
    }

    async fn still_held(&self, case: &Case) -> IdeResult<()> {
        let (task, before) = (case.task, case.record.holder().map(str::to_owned));
        let now = self.factory.read(move |s| {
            let holder = s.tasks.get(&task)?.holder().map(str::to_owned);
            Some((holder.as_deref().map(|h| s.label(h)), holder))
        });
        let (label, holder) = now.await?.unwrap_or_default();
        match label {
            _ if holder == before => Ok(()),
            Some(label) => Err(IdeError::unavailable(format!(
                "{label} holds #{task} now, so this result is not taken. Your work stays on its branch."
            ))),
            None => Err(IdeError::unavailable(format!("You no longer hold #{task}, so this result is not taken."))),
        }
    }

    /// Asks how the open files belong together, twice at most. Without a usable answer they are one
    /// commit.
    async fn group(
        &self,
        scope: &Scope,
        open: &[Changed],
        diff: &str,
        style: &Style,
        rules: &CommitRules,
        cancel: &CancellationToken,
    ) -> IdeResult<Grouped> {
        let factory = self.factory.clone();
        let note = move |used: Vec<ask::Used>| -> BoxFuture<'static, ()> { Box::pin(note_use(factory.clone(), used)) };
        Ok(group(&*self.ask, &note, scope, open, diff, style, rules, cancel).await?.0)
    }

    /// Makes the commits beside the folder, then moves the branch to them. Where it stands then.
    #[allow(clippy::too_many_arguments)]
    async fn build(
        &self,
        case: &Arc<Case>,
        place: &Place,
        start: &str,
        planned: Vec<Planned>,
        mut check: Check,
        mut write: Hooked,
        cancel: &CancellationToken,
    ) -> IdeResult<Place> {
        let mut new = start.to_owned();
        if !planned.is_empty() {
            self.clear(case.task).await?;
            let made = self.stage(case, place, start, planned, cancel).await;
            if let Err(e) = self.clear(case.task).await {
                tracing::warn!("the checkout for the commits of #{}: {}", case.task, secrets::mask(&e.message));
            }
            let (head, hooked) = made?;
            new = head;
            check.except.extend(hooked.keys().cloned());
            for (path, (given, made)) in hooked {
                // Of a file that is written anyway the folder has the version from before that.
                let given = write.remove(&path).map_or(given, |(before, _)| before);
                write.insert(path, (given, made));
            }
        }
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let (place, watch) = (place.clone(), self.watch.clone());
        let (by_hand, task) = (case.by_hand(&place), case.task);
        let (place, staged) = blocking(move || {
            let staged = advance(&place, task, &new, &check, &watch)?;
            for (path, (before, after)) in &write {
                if let Err(e) = bring(&place.top, path, before, after) {
                    // It stays in the folder as it was, and shows as changed.
                    tracing::warn!("{}: {}", secrets::mask(path), secrets::mask(&e.message));
                }
            }
            Ok((Place { head: new, ..place }, staged))
        })
        .await?;
        self.tell_staged(task, staged.intersection(&by_hand).cloned().collect()).await;
        self.saw(Step::Written).await?;
        Ok(place)
    }

    /// Says where a version is that the person had staged of a file that was committed as a whole.
    async fn tell_staged(&self, task: u32, paths: Vec<String>) {
        let Some(first) = paths.first() else { return };
        let more = if paths.len() > 1 { format!(" and {} more", paths.len() - 1) } else { String::new() };
        self.notice(
            task,
            format!(
                "What was staged of {first}{more} was another version than the file. The file was committed as it is; \
                 the staged version is kept in {}/{task}.",
                names::staged_refs(&self.places)
            ),
        )
        .await;
    }

    async fn notice(&self, task: u32, text: String) {
        let noted = self.factory.record(move |c| {
            let notice = notice(c.state, task, secrets::mask(&text), c.now_ms);
            c.state.messages.push(notice);
            c.touch(task);
            Ok(())
        });
        if let Err(e) = noted.await {
            tracing::warn!("a line in the history of #{task}: {}", secrets::mask(&e.message));
        }
    }

    /// Makes room for the checkout of a task's commits. When an old one had to be moved, the task's
    /// history says where it is.
    async fn clear(&self, task: u32) -> IdeResult<()> {
        let places = self.places.clone();
        let Some(folder) = blocking(move || stage::clear(&places, task)).await? else { return Ok(()) };
        let text = format!(
            "A temporary folder for the commits could not be saved file by file, so all of it was moved to {}.",
            folder.display()
        );
        self.notice(task, text).await;
        Ok(())
    }

    async fn stage(
        &self,
        case: &Arc<Case>,
        place: &Place,
        start: &str,
        planned: Vec<Planned>,
        cancel: &CancellationToken,
    ) -> IdeResult<(String, Hooked)> {
        let stage = Stage::open(&self.places, &case.record, place, start, cancel).await?;
        self.saw(Step::Staged).await?;
        let (case, cancel, start) = (case.clone(), cancel.clone(), start.to_owned());
        let made = blocking(move || {
            let none = BTreeSet::new();
            // What is planned was decided by its content already.
            let asked = case.asked(&none, &case.record.sheet_decided, None);
            let (mut head, mut all) = (start, Hooked::new());
            for one in stage::joined(planned) {
                if cancel.is_cancelled() {
                    return Err(IdeError::cancelled());
                }
                let Some((commit, hooked)) = stage.commit(&one, &asked, &cancel)? else { continue };
                head = commit;
                for (path, (given, made)) in hooked {
                    all.entry(path).and_modify(|kept| kept.1.clone_from(&made)).or_insert((given, made));
                }
            }
            Ok((head, all))
        })
        .await?;
        self.saw(Step::Committed).await?;
        Ok(made)
    }

    async fn sheet_diff(&self, task: u32, commit: Option<String>) -> IdeResult<String> {
        let case = self.case(task, None, BTreeSet::new()).await?;
        let places = self.places.clone();
        blocking(move || {
            let none = || IdeError::not_found(format!("Nothing is sorted for #{task} yet."));
            let sheet = case.record.sheet.as_ref().ok_or_else(none)?;
            match commit {
                // Its folder may be gone; the commits are in the project.
                Some(commit) => diff::of_commit(&git::top(&places.root)?, sheet, &commit, case.limit()),
                None => {
                    let place = case.place(&places, &folder_of(&case.record)?)?;
                    diff::of_rest(&place, task, sheet, case.limit())
                }
            }
        })
        .await
    }

    async fn recommit(&self, task: u32, move_id: &str, cancel: &CancellationToken) -> IdeResult<()> {
        let turn = turn_of(&self.places.root, task);
        let _turn = turn.lock().await;
        let case = self.case(task, None, self.own(task).await?).await?;
        let wanted: Vec<_> = case.record.moves_wanted.iter().filter(|m| m.id == move_id).cloned().collect();
        if wanted.is_empty() {
            // It was taken back, or carried out before the computer stopped.
            return Ok(());
        }
        let asked = wanted.clone();
        let work = async {
            self.right_branch(&case, &folder_of(&case.record)?).await?;
            erase(moves::carry_out(self, &case, wanted, cancel)).await
        };
        match work.await {
            Ok((done, contents)) => {
                let included: Vec<String> =
                    asked.iter().filter(|m| m.decision == LeftDecision::Included).map(|m| m.path.clone()).collect();
                self.factory
                    .record(move |c| {
                        if let Some(record) = c.state.tasks.get_mut(&task) {
                            // Only what they saw went in, and a hook may have rewritten it.
                            for path in &included {
                                if record.sheet_decided.get(path) == Some(&LeftDecision::Included)
                                    && let Some(made) = contents.get(path)
                                {
                                    record.sheet_included.insert(path.clone(), made.clone());
                                }
                            }
                        }
                        c.contents = contents;
                        record::committed(c, task, done)
                    })
                    .await
            }
            // Trying again changes nothing about these.
            Err(e) if matches!(e.kind, ErrorKind::InvalidInput | ErrorKind::NotFound | ErrorKind::OutOfSync) => {
                let (why, id) = (told(e).message, move_id.to_owned());
                self.factory.record(move |c| record::refused(c, task, &id, &why)).await
            }
            Err(e) => Err(e),
        }
    }
}

/// A line in the task's history that asks nobody for anything.
fn notice(state: &State, task: u32, text: String, at_ms: f64) -> Message {
    let record = state.tasks.get(&task);
    Message {
        id: uuid::Uuid::new_v4().simple().to_string(),
        task: Some(task),
        kind: MessageKind::Notice,
        // The page shows a notice of the factory itself as a line of the history.
        author: "Factory".into(),
        text,
        at_ms,
        edited_ms: None,
        earlier: Vec::new(),
        reply_to: None,
        round: record.and_then(|t| t.rounds.last()).map(|r| r.number),
        candidate: record.and_then(TaskRecord::candidate).map(|k| k.letter.clone()),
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
        design: None,
    }
}

type NoteUse<'a> = &'a (dyn Fn(Vec<ask::Used>) -> BoxFuture<'static, ()> + Send + Sync);

async fn note_use(factory: Factory, used: Vec<ask::Used>) {
    if used.is_empty() {
        return;
    }
    let noted = factory.record(move |c| {
        for one in used {
            let paid = usage::settled(c, one.spent);
            usage::note(c, &one.note, paid);
        }
        Ok(())
    });
    if let Err(e) = noted.await {
        tracing::warn!("what the Committer used: {}", secrets::mask(&e.message));
    }
}

/// When nobody sorts them they are one commit, and it says why.
#[allow(clippy::too_many_arguments)]
async fn group(
    ask: &dyn Ask,
    note: NoteUse<'_>,
    scope: &Scope,
    open: &[Changed],
    diff: &str,
    style: &Style,
    rules: &CommitRules,
    cancel: &CancellationToken,
) -> IdeResult<(Grouped, Option<CommitFallback>)> {
    let question = commits::question(scope, open, diff, &style.history, rules);
    let mut prompt = question.clone();
    let mut fallback = CommitFallback::NoAnswer;
    for _ in 0..2 {
        let answer = ask.ask(prompt, cancel).await;
        note(answer.used).await;
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let why = match answer.said {
            Ok(text) => match read_answer(&text, open, rules) {
                Ok(grouped) => return Ok((commits::with_key(grouped, scope.key.as_deref(), &style.history), None)),
                Err(why) => why,
            },
            Err(silence) => {
                tracing::info!("the Committer's question: {}", secrets::mask(&silence.error.message));
                fallback = silence.why;
                break;
            }
        };
        prompt = secrets::mask(&format!("{question}\nYour last answer could not be used: {why}\nAnswer again."));
    }
    let one = commits::with_key(commits::one_commit(scope, open), scope.key.as_deref(), &style.history);
    Ok((one, Some(fallback)))
}

/// All of a task that is not sorted, with its whole title as the subject. Nobody is asked.
fn in_one(scope: &Scope, open: &[Changed], style: &Style) -> Grouped {
    let mut one = commits::one_commit(scope, open);
    let title = secrets::mask(&scope.title.split_whitespace().collect::<Vec<_>>().join(" "));
    for commit in one.commits.iter_mut().filter(|_| !title.is_empty()) {
        commit.subject.clone_from(&title);
    }
    commits::with_key(one, scope.key.as_deref(), &style.history)
}

fn read_answer(text: &str, open: &[Changed], rules: &CommitRules) -> Result<Grouped, String> {
    let grouped = commits::read_answer(text, open)?;
    if rules.group == CommitGroup::HandOver && grouped.commits.len() > 1 {
        return Err("Everything that belongs to the task goes into exactly one commit.".to_owned());
    }
    Ok(grouped)
}

fn changed_meanwhile() -> IdeError {
    IdeError::new(ErrorKind::OutOfSync, "The files changed since they were read. Hand over again.")
}

/// What the Builder hears of a file that holds everything back: where the secret is, never what.
fn waits(file: &Changed) -> IdeError {
    let value = file.secrets.iter().find(|s| s.kind != ide_factory::SecretKind::FileName);
    let place = value.map(|s| format!(", line {}", s.line + 1)).unwrap_or_default();
    IdeError::invalid(format!(
        "{}{place} holds a secret, so nothing was committed. The person decides about it first. Wait for their answer.",
        file.file.path
    ))
}

fn folder_of(record: &TaskRecord) -> IdeResult<PathBuf> {
    let path = record.workspace.path.as_ref().map(|p| p.0.clone()).filter(|p| p.is_dir());
    path.ok_or_else(|| IdeError::not_found(format!("The folder of #{} is gone.", record.card.id)))
}

fn read(places: &Places, case: &Case, folder: &Path, whose: &Whose) -> IdeResult<Read> {
    if versions::same(folder, &places.root) {
        return Err(IdeError::invalid("This session has no workspace of its own, so there is nothing to hand over."));
    }
    let place = case.place(places, folder)?;
    if versions::same(&place.top, &git::top(&places.root)?) {
        return Err(IdeError::invalid("This session has no workspace of its own, so there is nothing to hand over."));
    }
    let is_here = |p: &Path| git::top(p).is_ok_and(|top| versions::same(&top, &place.top));
    let own = case.record.workspace.path.as_ref().is_none_or(|p| is_here(&p.0));
    if !own {
        return Err(IdeError::invalid(format!(
            "This session is not in the folder of {}, so nothing was committed.",
            called(&case.record)
        )));
    }
    versions::in_same_repository(&places.root, folder)?;
    let by_hand = case.by_hand(&place);
    let before = case.decided(&place.top)?;
    let mut taken = snapshot::take(&place, &case.asked(&by_hand, &before, None))?;
    let decided = record::decided(&case.record, &taken.contents);
    // The person may have saved a file while the copy was made, and then it has their version.
    let since = whose.own_in(&place, case.task);
    for one in &mut taken.changed {
        one.by_hand |= since.contains(&one.file.path) || one.file.from.as_ref().is_some_and(|f| since.contains(f));
    }
    let style = Style::read(&place.top, &place.base)?;
    let ignore = ignore::Ignore::read(&place.top, &taken, case)?;
    let same = is_same(case, &place, &taken, &ignore, &decided)?;
    Ok(Read { place, taken, style, ignore, decided, same })
}

/// Whether the last hand-over already made of this folder what this one would.
fn is_same(
    case: &Case,
    place: &Place,
    taken: &Taken,
    ignore: &ignore::Ignore,
    decided: &BTreeMap<String, LeftDecision>,
) -> IdeResult<bool> {
    let Some(sheet) = &case.record.sheet else { return Ok(false) };
    let done = matches!(sheet.state, CommitState::Ready | CommitState::Asks)
        && sheet.commits.last().is_some_and(|k| k.commit == place.head)
        && git::contains(&place.top, &place.head, &taken.floor)?;
    let Some(earlier) = taken.earlier.as_ref().filter(|_| done) else { return Ok(false) };
    let decided = |f: &ide_factory::SheetFile| decided.get(&f.path).copied();
    if sheet.commits.iter().flat_map(|k| &k.files).any(|f| decided(f) == Some(LeftDecision::LeftOut)) {
        return Ok(false);
    }
    let had = ignore::made(&sheet.commits);
    if ignore.commits.iter().any(|(pattern, _)| !had.contains(pattern)) {
        return Ok(false);
    }
    let left: BTreeMap<&str, &ide_factory::LeftFile> = sheet.left.iter().map(|f| (f.file.path.as_str(), f)).collect();
    let wants = |f: &ide_factory::LeftFile| {
        decided(&f.file) == Some(LeftDecision::Included)
            || matches!(f.decision, Some(LeftDecision::Discarded | LeftDecision::Moved))
    };
    let out: BTreeSet<&str> = sheet
        .left
        .iter()
        .flat_map(|f| [Some(&f.file.path), f.file.from.as_ref()])
        .flatten()
        .map(String::as_str)
        .collect();
    for d in git::differences(&place.top, &["--no-renames", &place.head, &taken.commit, "--"], None)? {
        let known = taken.aside.contains(&d.path)
            || (out.contains(d.path.as_str()) && snapshot::entry_at(&place.top, earlier, &d.path)? == d.new);
        if !known {
            return Ok(false);
        }
    }
    // Files that are only in the folder: a new find is asked about, one that is gone goes in.
    let prints = |found: &[ide_factory::SecretFound]| found.iter().map(|s| s.print.clone()).collect::<BTreeSet<_>>();
    let kept =
        taken.changed.iter().filter(|c| taken.held.contains(&c.file.path) || taken.unread.contains(&c.file.path));
    for file in kept {
        let as_before = left.get(file.file.path.as_str()).is_some_and(|f| {
            prints(&file.secrets).is_subset(&prints(&f.secrets))
                && (f.file.added, f.file.removed) == (file.file.added, file.file.removed)
        });
        if !as_before {
            return Ok(false);
        }
    }
    let secret = |f: &&ide_factory::LeftFile| f.reason == LeftReason::Secret && !f.secrets.is_empty();
    let still = sheet.left.iter().filter(secret).all(|f| taken.changed.iter().any(|c| c.file.path == f.file.path));
    Ok(still && !sheet.left.iter().any(wants))
}

/// Git's word on what is handed over. Files the sheet leaves out are no forgotten ones.
fn facts(
    read: &Read,
    case: &Case,
    place: &Place,
    folder: &Path,
    sheet: Option<&CommitSheet>,
) -> IdeResult<CandidateFacts> {
    let mut quiet: BTreeSet<String> = read.taken.aside.union(&read.taken.modules).cloned().collect();
    quiet.extend(sheet::left_paths(sheet));
    facts_of(case, place, folder, &quiet)
}

fn facts_of(case: &Case, place: &Place, folder: &Path, quiet: &BTreeSet<String>) -> IdeResult<CandidateFacts> {
    let mut facts = git::facts(folder, &place.base_ref, &place.project)?;
    facts.contents = snapshot::between(&place.top, &facts.base, &facts.commit)?;
    // Staged in another version than the file, which is as it was committed.
    let there = |args: &[&str]| -> IdeResult<BTreeSet<String>> {
        Ok(git::differences(&place.top, args, None)?.into_iter().map(|d| d.path).collect())
    };
    let staged = there(&["--cached", "--no-renames", "HEAD", "--"])?;
    let changed = if staged.is_empty() { BTreeSet::new() } else { there(&["--no-renames", "HEAD", "--"])? };
    let quiet: BTreeSet<&String> = quiet.iter().chain(staged.difference(&changed)).collect();
    facts.uncommitted.retain(|p| {
        let path = git::in_repository(p, &place.project);
        !quiet.contains(&path.trim_end_matches('/').to_owned())
    });
    // The person asked for these lines, so the limits of the task are not about them.
    if ignore::only_ours(&place.top, &facts.base, &facts.commit, &case.wanted)? {
        let own = place.inside(IGNORE_FILE);
        facts.files.retain(|f| f.path != own);
    }
    Ok(facts)
}

/// The digests of the files as the sheet shows them: of those it left out what `seen` has, of the others
/// what is committed.
fn shown(
    seen: &BTreeMap<String, String>,
    sheet: &CommitSheet,
    committed: &BTreeMap<String, String>,
) -> BTreeMap<String, String> {
    let left: BTreeSet<&String> = sheet.left.iter().map(|f| &f.file.path).collect();
    let mut all = seen.clone();
    for file in sheet.commits.iter().flat_map(|k| &k.files).filter(|f| !left.contains(&f.path)) {
        if let Some(made) = committed.get(&file.path) {
            all.insert(file.path.clone(), made.clone());
        }
    }
    all
}

/// The digests of files the person decided about, as a commit has them, for `engine::commits::decided`.
pub(super) fn contents_at(root: &Path, commit: &str, record: &TaskRecord) -> IdeResult<BTreeMap<String, String>> {
    snapshot::in_commit(root, commit, record.sheet_included.keys())
}

/// What the new commits have to be like, but for some files.
struct Check {
    tree: String,
    except: BTreeSet<String>,
}

/// Moves the branch to `new`, and the index with it. On an error both are as before. Answers which
/// files were staged in a version of their own ([`folder::follow`]).
fn advance(place: &Place, task: u32, new: &str, check: &Check, watch: &Watch) -> IdeResult<BTreeSet<String>> {
    let top = &place.top;
    let odd = git::differences(top, &["--no-renames", new, &check.tree, "--"], None)?;
    if let Some(odd) = odd.iter().find(|d| !check.except.contains(&d.path)) {
        return Err(IdeError::unavailable(format!(
            "The new commits do not hold what was handed over: {} is not the same. Nothing was changed.",
            odd.path
        )));
    }
    git::leads_nowhere(top, &place.base, new)?;
    if new == place.head {
        // An interruption may have left the index behind.
        return folder::follow(place, task, new).map(|f| f.saved);
    }
    let index = folder::index(top)?;
    let moved =
        git::run(top, &["update-ref", "--create-reflog", "-m", "commit: sorted", &place.branch, new, &place.head])?;
    if !moved.ok {
        return Err(match git::head(top)? {
            head if head == place.head => {
                IdeError::unavailable(format!("The branch could not be moved.\n{}", moved.stderr))
            }
            _ => changed_meanwhile(),
        });
    }
    let done = watch(Step::Moved)
        .and_then(|()| folder::follow(place, task, new))
        .and_then(|followed| watch(Step::Indexed).map(|()| followed))
        .and_then(|followed| {
            let staged = git::differences(top, &["--cached", "--no-renames", new, "--"], None)?;
            if git::head(top)? == new && staged.iter().all(|d| followed.stays.contains(&d.path)) {
                return Ok(followed.saved);
            }
            Err(IdeError::unavailable("The branch did not take the new commits, so it was put back."))
        });
    if done.is_err() {
        if let Err(e) = git::text(top, &["update-ref", &place.branch, &place.head, new]) {
            tracing::warn!("putting a branch back: {}", secrets::mask(&e.message));
        } else if let Some(Err(e)) = index.map(|bytes| folder::put_index(top, &bytes)) {
            tracing::warn!("putting an index back: {}", secrets::mask(&e.message));
        }
    }
    done
}

/// Writes a version into the folder, over exactly the one it was made from.
fn bring(top: &Path, path: &str, before: &git::Entry, after: &git::Entry) -> IdeResult<()> {
    if before != after && folder::is(top, path, before)? { folder::write(top, path, after) } else { Ok(()) }
}
