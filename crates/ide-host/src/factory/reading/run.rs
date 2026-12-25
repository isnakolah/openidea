//! One repository is read: its copy is brought up to date, the rules read it, the Architect says what
//! rules can't tell, and what it uses is joined with what the others give. Which ones are read, and in
//! which order, is the record's ([`ide_factory::engine::network`]).

use super::super::runner::Running;
use super::super::{blocking, erase, git, spawn};
use super::architect::{self, Asked, Desk, Found, Other};
use super::copies::{self, NeighbourCopy};
use super::githost::{self, NamedRepository};
use super::{matching, rules};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::network as record;
use ide_factory::repositories::without_credentials;
use ide_factory::{
    EffectOutcome, KnownBy, LinkMark, NetworkRepository, Owner, ReadState, Reading, RepositoryId, RepositoryLink, State,
};
use parking_lot::Mutex;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

const COPYING: &str = "Getting its newest version";
const LOOKING: &str = "Looking through its code";
const ASKING: &str = "The Architect reads it";

/// What a running factory keeps of its reading.
pub struct Now {
    pub(super) desk: Desk,
    /// When it is looked for branches that moved again.
    pub(super) looks: Mutex<Instant>,
    /// The commit each repository was last read again for.
    pub(super) asked_for: Mutex<BTreeMap<RepositoryId, String>>,
}

impl Default for Now {
    fn default() -> Self {
        Self { desk: Desk::default(), looks: Mutex::new(Instant::now()), asked_for: Mutex::default() }
    }
}

/// Carries out [`ide_factory::EffectKind::ReadRepository`]. After a cut-off all of it is done again:
/// nothing outside was changed.
pub async fn perform(running: &Arc<Running>, repository: &str) -> EffectOutcome {
    match erase(read(running, repository)).await {
        Ok(outcome) => outcome,
        Err(e) => EffectOutcome::Failed { reason: e.message },
    }
}

/// `Done` when nobody wants it any more: nothing is taken in, and it is read when the person goes on.
async fn read(running: &Arc<Running>, id: &str) -> IdeResult<EffectOutcome> {
    let cancel = running.stop.child_token();
    let _watch = watch(running, id, &cancel);
    match erase(read_until(running, id, &cancel)).await {
        Err(e) if cancel.is_cancelled() || e.kind == ErrorKind::Cancelled => Ok(EffectOutcome::Done),
        read => read,
    }
}

async fn read_until(running: &Arc<Running>, id: &str, cancel: &CancellationToken) -> IdeResult<EffectOutcome> {
    step(running, id, COPYING).await?;
    let state = running.factory.read(State::clone).await?;
    let of = state.network.iter().find(|r| r.id == id).ok_or_else(IdeError::cancelled)?;
    let host = running.host()?;
    let copy = match copies::fresh(&host, &running.places.root, of, cancel).await {
        Err(e) if !cancel.is_cancelled() => return Ok(unread(id, &e)),
        copy => copy?,
    };
    let before = state.readings.iter().find(|r| r.repository == id && !r.commit.is_empty());
    let look = Look::of(before, &copy, record::anew(&state, id)).await;
    if let (Look::Nothing, Some(before)) = (&look, before) {
        // The others may know more by now.
        let reading = Reading { cost_usd: 0.0, ..before.clone() };
        let named = named(running, &state, &reading, cancel).await?;
        return joined(running, &state, reading, None, &named).await.map(|(outcome, _)| outcome);
    }
    step(running, id, LOOKING).await?;
    let (dir, commit, stop) = (copy.dir.clone(), copy.commit.clone(), cancel.clone());
    let mut reading = match blocking(move || rules::read(&dir, &commit, &stop)).await {
        Err(e) if !cancel.is_cancelled() => return Ok(unread(id, &e)),
        reading => Reading { repository: id.to_owned(), ..reading? },
    };
    let remote = if of.home { home_address(running, of).await } else { of.remote.clone() };
    let branch = Some(state.terms(Some(id)).branch).filter(|b| !b.is_empty());
    match githost::owner(&host, remote.as_deref(), branch.as_deref(), Some(&copy.dir), cancel).await {
        Ok(owner) => {
            reading.owner = owner.map(|(owner, why)| (Owner { why: Some(why), ..owner }, KnownBy::Rules));
        }
        Err(e) if cancel.is_cancelled() => return Err(e),
        Err(e) => tracing::info!("factory: whose {id} is: {}", e.message),
    }
    let named = named(running, &state, &reading, cancel).await?;
    let (outcome, open_ends) = joined(running, &state, reading.clone(), None, &named).await?;

    let closer = record::closer(&state, id);
    let changed = match look {
        Look::Files(files) => Some(files),
        Look::Everything | Look::Nothing => None,
    };
    let is_news = changed.as_ref().is_none_or(|files| concerns(of, &state, files) || has_new_ends(before, &reading));
    // The rules alone read home, which costs nothing, until the person asks for more.
    if closer.is_empty() && (of.home || !is_news) {
        return Ok(outcome);
    }
    step(running, id, ASKING).await?;
    let asked = Asked {
        name: of.name.clone(),
        reading: reading.clone(),
        open_ends,
        closer,
        others: others(&state, id, &copies::home_key(&host, &running.places.root)).await,
        changed,
        copy,
    };
    let (found, cost) = match architect::ask(running, asked, cancel).await {
        Ok(answer) => answer,
        Err(e) if cancel.is_cancelled() => return Err(e),
        Err(e) => {
            tracing::warn!("factory: the Architect reading {id}: {}", e.message);
            (None, 0.0)
        }
    };
    reading.cost_usd = cost;
    joined(running, &state, reading, found, &named).await.map(|(outcome, _)| outcome)
}

/// Says what is done there now. An error when nobody wants it any more.
async fn step(running: &Running, id: &str, text: &str) -> IdeResult<()> {
    let wanted = running.factory.record(|c| Ok(record::began(c, id, text))).await?;
    if wanted { Ok(()) } else { Err(IdeError::cancelled()) }
}

/// Ends `cancel` when the person stops the reading or leaves the repository out.
fn watch(running: &Arc<Running>, id: &str, cancel: &CancellationToken) -> impl Drop + use<> {
    struct Watch(tokio::task::JoinHandle<()>);
    impl Drop for Watch {
        fn drop(&mut self) {
            self.0.abort();
        }
    }
    let (factory, id, cancel) = (running.factory.clone(), id.to_owned(), cancel.clone());
    let mut changed = factory.changed();
    Watch(spawn(running.runtime(), async move {
        use tokio::sync::broadcast::error::RecvError;
        loop {
            if !factory.read(|s| record::is_wanted(s, &id)).await.unwrap_or(true) {
                cancel.cancel();
                return;
            }
            if matches!(changed.recv().await, Err(RecvError::Closed)) {
                return;
            }
        }
    }))
}

/// One that can't be read stops none of the others, and nothing that is known of it is lost.
fn unread(id: &str, error: &IdeError) -> EffectOutcome {
    let reading = Reading {
        repository: id.to_owned(),
        commit: String::new(),
        what: None,
        owner: None,
        built_with: Vec::new(),
        provides: Vec::new(),
        uses: Vec::new(),
        places: Vec::new(),
        cost_usd: 0.0,
        trouble: Some(error.message.clone()),
    };
    EffectOutcome::RepositoryRead {
        reading: Box::new(reading),
        links: Vec::new(),
        neighbours: Vec::new(),
        no_access: copies::state_after(error) == ReadState::NoAccess,
    }
}

/// Where home comes from. The others may call it by that name, so the record keeps it.
async fn home_address(running: &Running, of: &NetworkRepository) -> Option<String> {
    let root = running.places.root.clone();
    let url = blocking(move || git::text(&root, &["remote", "get-url", "origin"])).await.ok()?;
    let url = Some(without_credentials(&url)).filter(|url| !url.is_empty())?;
    if of.remote.as_ref() != Some(&url) {
        let kept = running.factory.record(|c| {
            record::home_is(c, Some(&url));
            Ok(())
        });
        if let Err(e) = kept.await {
            tracing::warn!("factory: the address of the project: {}", e.message);
        }
    }
    Some(url)
}

/// Every reading there is, with this one. Others may have been read since it began.
async fn with(running: &Running, state: &State, reading: &Reading) -> IdeResult<Vec<Reading>> {
    let mut readings = running.factory.read(|s| s.readings.clone()).await?;
    readings.retain(|r| r.repository != reading.repository && !is_left_out(state, &r.repository));
    readings.push(reading.clone());
    Ok(readings)
}

async fn named(
    running: &Running,
    state: &State,
    reading: &Reading,
    cancel: &CancellationToken,
) -> IdeResult<Vec<NamedRepository>> {
    let readings = with(running, state, reading).await?;
    let named = githost::all(&running.host()?, &running.places, &running.factory, &readings, cancel).await?;
    if let Some(why) = &named.trouble {
        tracing::warn!("factory: the repositories of the Git host: {why}");
    }
    Ok(named.repositories)
}

/// The reading with every connection there is now, and those of its own that end nowhere for sure.
async fn joined(
    running: &Running,
    state: &State,
    mut reading: Reading,
    found: Option<Found>,
    named: &[NamedRepository],
) -> IdeResult<(EffectOutcome, Vec<RepositoryLink>)> {
    let found = found.unwrap_or_default();
    if let Some(what) = found.what {
        reading.what = Some((what, KnownBy::Architect));
    }
    if !found.places.is_empty() {
        reading.places = found.places;
    }
    let readings = with(running, state, &reading).await?;
    let (id, repositories) = (reading.repository.clone(), named.to_vec());
    let (links, neighbours) = blocking(move || {
        let mut links = matching::join(&readings, &repositories);
        let neighbours = matching::neighbours(&readings, &repositories);
        for link in found.links {
            // What the rules made of the same name. Both ends seen say more than one word of an agent.
            let same = |l: &RepositoryLink| {
                l.by != KnownBy::Architect && (&l.from, l.kind, &l.name) == (&link.from, link.kind, &link.name)
            };
            if links.iter().any(|l| same(l) && (l.mark == LinkMark::Both || link.to.is_none())) {
                continue;
            }
            links.retain(|l| !same(l));
            links.push(link);
        }
        Ok((links, neighbours))
    })
    .await?;
    let mut open: Vec<_> = links.iter().filter(|l| l.from == id && l.mark != LinkMark::Both).cloned().collect();
    open.extend(matching::nameless(&reading));
    Ok((EffectOutcome::RepositoryRead { reading: Box::new(reading), links, neighbours, no_access: false }, open))
}

fn is_left_out(state: &State, id: &str) -> bool {
    state.network.iter().any(|r| r.id == id && r.state == ReadState::LeftOut)
}

/// The repositories a connection of `id` can lead to, with those that can be looked into.
async fn others(state: &State, id: &str, key: &str) -> Vec<Other> {
    let mut out = Vec::new();
    for r in state.network.iter().filter(|r| r.id != id && r.state != ReadState::LeftOut) {
        out.push(Other { id: r.id.clone(), name: r.name.clone(), copy: copies::known(key, &r.id).await });
    }
    out
}

/// How much of a repository has to be looked at.
#[derive(Clone, Debug, PartialEq)]
enum Look {
    Nothing,
    /// These files changed since the last reading.
    Files(Vec<String>),
    Everything,
}

impl Look {
    async fn of(before: Option<&Reading>, copy: &NeighbourCopy, anew: bool) -> Self {
        let Some(before) = before.filter(|_| !anew) else { return Self::Everything };
        if before.commit == copy.commit {
            return Self::Nothing;
        }
        let (dir, from, to) = (copy.dir.clone(), before.commit.clone(), copy.commit.clone());
        match blocking(move || changed(&dir, &from, &to)).await {
            Ok(files) => Self::Files(files),
            // A copy of the newest commit alone doesn't have the one before.
            Err(e) => {
                tracing::debug!("factory: what changed in {}: {}", copy.repository, e.message);
                Self::Everything
            }
        }
    }
}

/// The files that differ between two commits. No contents are fetched for it.
pub(super) fn changed(dir: &Path, from: &str, to: &str) -> IdeResult<Vec<String>> {
    let names = git::text(dir, &["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", from, to, "--"])?;
    Ok(names.split('\0').filter(|n| !n.is_empty()).map(str::to_owned).collect())
}

/// Whether what the Architect said may be different now: its places, the lines it named or what tells
/// about the repository as a whole.
fn concerns(of: &NetworkRepository, state: &State, files: &[String]) -> bool {
    if of.what_by != KnownBy::Architect && of.what_by != KnownBy::You {
        return true;
    }
    let is_about = |file: &String| {
        let name = file.rsplit('/').next().unwrap_or(file).to_ascii_lowercase();
        name.starts_with("readme") || file.to_ascii_lowercase().starts_with("docs/")
    };
    let in_places = |file: &String| {
        of.places.iter().any(|p| {
            let at = p.at.rsplit_once(':').filter(|(_, line)| line.parse::<u32>().is_ok()).map_or(&*p.at, |(at, _)| at);
            file == at || at.ends_with('/') && file.starts_with(at)
        })
    };
    let own = state.connections.iter().filter(|c| c.from == of.id && c.by == KnownBy::Architect);
    let lines: BTreeSet<&str> = own.filter_map(|c| Some(c.uses.as_ref()?.path.as_str())).collect();
    files.iter().any(|f| is_about(f) || in_places(f) || lines.contains(f.as_str()))
}

/// Whether it uses something it did not use before.
fn has_new_ends(before: Option<&Reading>, now: &Reading) -> bool {
    let known: BTreeSet<_> = before.iter().flat_map(|r| &r.uses).map(|u| (u.kind, u.name.as_str())).collect();
    now.uses.iter().any(|u| !known.contains(&(u.kind, u.name.as_str())))
}

#[cfg(test)]
mod tests {
    use super::super::super::resources::tests::called;
    use super::super::super::versions::tests::{Project, commit, git_in, project};
    use super::super::super::{paths_of, testing};
    use super::*;
    use crate::{Host, HostConfig};
    use ide_factory::{Actor, Depth, EffectKind, Factory, FactoryAction, FactoryRequest, HOME, Whereabouts};
    use std::path::PathBuf;

    struct Shop {
        p: Project,
        host: Arc<Host>,
        running: Arc<Running>,
        there: Project,
    }

    impl Drop for Shop {
        fn drop(&mut self) {
            self.running.halt();
        }
    }

    fn write(root: &Path, path: &str, text: &str) {
        let at = root.join(path);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }

    fn bare(of: &Project) -> PathBuf {
        let bare = of.dir.path().join("hub/payments.git");
        git_in(&of.root, &["clone", "-q", "--bare", ".", bare.to_str().unwrap()]);
        ide_core::canonicalize(&bare).unwrap()
    }

    impl Shop {
        /// `orders`, the project, and `payments`, which the person added.
        async fn new() -> Self {
            let p = project();
            write(&p.root, "README.md", "# Orders\n\nTakes orders of the kitchen.\n");
            commit(&p.root, "Say what it is");
            let there = called("payments");
            write(&there.root, "README.md", "# Payments\n\nTakes payments and refunds.\n");
            commit(&there.root, "Say what it is");
            let base = p.dir.path().join("host");
            std::fs::create_dir_all(&base).unwrap();
            let host = Host::new(HostConfig::for_test(&base)).shared();
            let running = testing::running(&host, &p.root).await;
            let shop = Self { host, running, p, there };
            shop.add("payments", &bare(&shop.there)).await;
            shop
        }

        async fn add(&self, id: &str, remote: &Path) {
            let (id, remote) = (id.to_owned(), remote.to_string_lossy().into_owned());
            let added = self.running.factory.record(move |c| {
                let known = super::super::super::review::tests::payments(None);
                c.state.repositories.push(ide_factory::RepositoryRecord {
                    name: id.clone(),
                    id,
                    remote: Some(remote),
                    work: ide_factory::RepositoryWork::ReadOnly,
                    approved_ms: None,
                    ..known
                });
                Ok(())
            });
            added.await.unwrap();
        }

        async fn act(&self, action: FactoryAction) {
            let id = uuid::Uuid::new_v4().simple().to_string();
            self.running.factory.act(Actor::Person, FactoryRequest { id, action }).await.unwrap();
        }

        async fn order(&self, ids: &[&str]) {
            let ids = ids.iter().map(|id| (*id).to_owned()).collect();
            self.act(FactoryAction::ReadRepositories { ids, anew: false }).await;
        }

        /// The readings that are handed out now, by the ids of their effects.
        async fn handed_out(&self) -> Vec<(String, String)> {
            let effects = self.running.factory.take_effects().await.unwrap();
            let reading = effects.into_iter().filter_map(|e| match e.kind {
                EffectKind::ReadRepository { repository } => Some((e.id, repository)),
                _ => None,
            });
            reading.collect()
        }

        /// Carries them out, and answers with what was read.
        async fn round(&self) -> Vec<String> {
            let mut read = Vec::new();
            for (effect, id) in self.handed_out().await {
                let outcome = perform(&self.running, &id).await;
                self.running.factory.finish_effect(&effect, outcome).await.unwrap();
                read.push(id);
            }
            read.sort();
            read
        }

        async fn known(&self, id: &str) -> NetworkRepository {
            let found = self.running.factory.read(|s| s.network.iter().find(|r| r.id == id).cloned());
            found.await.unwrap().unwrap()
        }

        /// Another process has the factory now.
        async fn restart(&mut self) {
            self.running.shut().await;
            self.host.factory.forget(&self.p.root);
            let paths = paths_of(&self.host, &self.p.root);
            let factory = Factory::open(paths.clone()).await.unwrap().unwrap();
            self.running = self.host.factory.adopt(&self.host, paths, factory).unwrap();
            // The one before has let go of the record only now: this one takes it over.
            self.running.factory.record(|_| Ok(())).await.unwrap();
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_stopped_reading_keeps_what_it_read_and_goes_on_also_after_a_restart() {
        let mut shop = Shop::new().await;
        shop.order(&["payments"]).await;
        assert_eq!(shop.round().await, [HOME], "home comes first");
        let home = shop.known(HOME).await;
        assert_eq!(home.commit.as_deref(), Some(git_in(&shop.p.root, &["rev-parse", "HEAD"]).as_str()));
        assert_eq!(home.what_by, KnownBy::Rules);

        let next = shop.handed_out().await;
        assert_eq!(next.len(), 1);
        shop.act(FactoryAction::StopReading).await;
        // Its step was under way when it was stopped.
        assert_eq!(perform(&shop.running, "payments").await, EffectOutcome::Done);
        shop.running.factory.finish_effect(&next[0].0, EffectOutcome::Done).await.unwrap();
        assert!(shop.round().await.is_empty());
        assert_eq!(shop.known("payments").await.commit, None);
        assert_eq!(shop.known(HOME).await.state, ReadState::Read);

        shop.restart().await;
        assert!(shop.round().await.is_empty(), "it stays stopped");
        shop.act(FactoryAction::GoOnReading).await;
        assert_eq!(shop.round().await, ["payments"], "home is not read twice");
        let payments = shop.known("payments").await;
        assert_eq!(payments.commit.as_deref(), Some(git_in(&shop.there.root, &["rev-parse", "HEAD"]).as_str()));
        assert_eq!(payments.state, ReadState::Read);
        assert_eq!(shop.running.factory.read(|s| record::now(s).reading).await.unwrap(), None);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_that_was_under_way_is_read_again_after_a_restart() {
        let mut shop = Shop::new().await;
        shop.order(&["payments"]).await;
        shop.round().await;
        assert_eq!(shop.handed_out().await.len(), 1);
        shop.restart().await;
        // What was handed out before is looked up and handed out once more.
        assert_eq!(shop.round().await, ["payments"]);
        assert_eq!(shop.known("payments").await.state, ReadState::Read);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn at_the_limit_it_stops_and_keeps_what_it_read() {
        let shop = Shop::new().await;
        shop.order(&["payments"]).await;
        let next = shop.handed_out().await;
        assert_eq!((next.len(), next[0].1.as_str()), (1, HOME));
        let read = perform(&shop.running, HOME).await;
        let limited = shop.running.factory.record(|c| {
            c.state.limits.spend_usd = Some(0.0);
            Ok(())
        });
        limited.await.unwrap();
        shop.running.factory.finish_effect(&next[0].0, read).await.unwrap();
        assert!(shop.handed_out().await.is_empty());
        let run = shop.running.factory.read(|s| record::now(s).reading).await.unwrap().unwrap();
        assert_eq!((run.stopped, run.step.as_str()), (true, "Stopped at the limit you set."));
        assert_eq!(shop.known(HOME).await.state, ReadState::Read);
        let request = FactoryRequest { id: "r".into(), action: FactoryAction::GoOnReading };
        assert!(shop.running.factory.act(Actor::Person, request).await.is_err(), "the limit is still reached");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn one_that_cannot_be_read_says_why_and_the_others_go_on() {
        let shop = Shop::new().await;
        shop.add("loyalty", &shop.there.dir.path().join("hub/loyalty.git")).await;
        shop.order(&["loyalty", "payments"]).await;
        shop.round().await;
        assert_eq!(shop.round().await, ["loyalty", "payments"]);
        let loyalty = shop.known("loyalty").await;
        assert!(matches!(loyalty.state, ReadState::Failed | ReadState::NoAccess), "{loyalty:?}");
        assert!(loyalty.trouble.is_some() && loyalty.commit.is_none());
        assert_eq!(shop.known("payments").await.state, ReadState::Read);
    }

    #[tokio::test]
    async fn only_what_changed_is_looked_at_again() {
        let p = project();
        let first = git_in(&p.root, &["rev-parse", "HEAD"]);
        let copy =
            |commit: &str| NeighbourCopy { repository: "payments".into(), dir: p.root.clone(), commit: commit.into() };
        let before = reading(&first, &[]);
        assert_eq!(Look::of(None, &copy(&first), false).await, Look::Everything);
        assert_eq!(Look::of(Some(&before), &copy(&first), false).await, Look::Nothing);
        assert_eq!(Look::of(Some(&before), &copy(&first), true).await, Look::Everything, "the person asked for all");

        write(&p.root, "src/größe.ts", "export {};\n");
        write(&p.root, "a.txt", "two\n");
        let second = commit(&p.root, "Two files");
        let files = Look::Files(vec!["a.txt".into(), "src/größe.ts".into()]);
        assert_eq!(Look::of(Some(&before), &copy(&second), false).await, files);
        let lost = reading("0123456789012345678901234567890123456789", &[]);
        assert_eq!(Look::of(Some(&lost), &copy(&second), false).await, Look::Everything);
    }

    fn reading(commit: &str, uses: &[&str]) -> Reading {
        let at = ide_factory::CodePlace { path: "a.ts".into(), line: 0, commit: commit.into(), digest: String::new() };
        let one = |name: &&str| ide_factory::Use {
            kind: ide_factory::ConnectionKind::Endpoint,
            name: (*name).to_owned(),
            at: at.clone(),
            hints: Vec::new(),
        };
        Reading {
            repository: "payments".into(),
            commit: commit.into(),
            what: None,
            owner: None,
            built_with: Vec::new(),
            provides: Vec::new(),
            uses: uses.iter().map(one).collect(),
            places: Vec::new(),
            cost_usd: 0.0,
            trouble: None,
        }
    }

    #[test]
    fn the_architect_is_asked_again_only_about_what_it_said() {
        let of = NetworkRepository {
            id: "payments".into(),
            name: "payments".into(),
            remote: None,
            home: false,
            depth: Depth::Full,
            state: ReadState::Read,
            what: Some("Takes payments".into()),
            what_by: KnownBy::Architect,
            owner: None,
            owner_by: KnownBy::Rules,
            built_with: Vec::new(),
            provides: Vec::new(),
            places: vec![
                Whereabouts { text: "Refund rules".into(), at: "src/Refunds/Rules/".into() },
                Whereabouts { text: "The clock".into(), at: "src/Clock.cs:4".into() },
            ],
            good: Vec::new(),
            commit: Some("4e1c09b".into()),
            read_ms: Some(1.0),
            trouble: None,
            why: None,
        };
        let state = State::new("p", "Orders", "web");
        let asks = |of: &NetworkRepository, file: &str| concerns(of, &state, &[file.to_owned()]);
        for file in ["README.md", "docs/refunds.md", "src/Refunds/Rules/Late.cs", "src/Clock.cs"] {
            assert!(asks(&of, file), "{file}");
        }
        assert!(!asks(&of, "src/Refunds/Late.cs"));
        assert!(asks(&NetworkRepository { what_by: KnownBy::Rules, ..of }, "src/Late.cs"), "it never said anything");

        let (before, more) = (reading("a", &["POST /points"]), reading("b", &["POST /points", "GET /menu"]));
        assert!(!has_new_ends(Some(&before), &before) && has_new_ends(Some(&before), &more));
    }
}
