//! Reads again by itself what was read before and has moved since, and puts copies away that nobody reads
//! any more. It looks only at what is on this computer: a branch moves here with a landing or a fetch.
//! How soon one may be read again, and whether at all, is decided in [`record::refresh`].

use super::super::runner::Running;
use super::super::{blocking, erase, git, now_ms, paths_of, spawn};
use super::copies;
use ide_core::IdeResult;
use ide_factory::engine::network as record;
use ide_factory::{ExternalMode, HOME, NetworkRepository, ReadState, RepositoryId, State, limits};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

const LOOK: Duration = Duration::from_secs(60);

/// A repository with a branch on this computer.
#[derive(Clone, Debug, PartialEq)]
struct Watched {
    id: RepositoryId,
    root: PathBuf,
    /// The ref its newest version is at.
    at: String,
    /// The commit that was read.
    read: Option<String>,
}

/// Looks beside the loop of the factory, once a minute.
pub(in crate::factory) fn look(running: &Arc<Running>) {
    {
        let mut at = running.reading.looks.lock();
        if Instant::now() < *at {
            return;
        }
        *at = Instant::now() + LOOK;
    }
    let running = running.clone();
    let runtime = running.runtime().clone();
    spawn(&runtime, async move {
        tokio::select! {
            _ = running.stop.cancelled() => {}
            looked = erase(looked(&running)) => if let Err(e) = looked {
                tracing::info!("factory: looking for repositories that moved: {}", e.message);
            },
        }
    });
}

async fn looked(running: &Running) -> IdeResult<()> {
    tidy(running).await?;
    let home = running.places.root.clone();
    let watched = running.factory.read(|s| watched(s, &home, now_ms())).await?;
    if watched.is_empty() {
        return Ok(());
    }
    let moved = blocking(move || Ok(moved(&watched))).await?;
    let new = not_asked(&running.reading.asked_for.lock(), moved);
    if new.is_empty() {
        return Ok(());
    }
    let ids: Vec<RepositoryId> = new.keys().cloned().collect();
    let taken = running.factory.record(|c| {
        record::refresh(c, &ids);
        Ok(ids.into_iter().filter(|id| record::is_wanted(c.state, id)).collect::<Vec<_>>())
    });
    let taken = taken.await?;
    let asked = new.into_iter().filter(|(id, _)| taken.contains(id));
    running.reading.asked_for.lock().extend(asked);
    Ok(())
}

/// What may be read again now, as far as the record says.
fn watched(state: &State, home: &Path, now: f64) -> Vec<Watched> {
    let stopped = record::now(state).reading.is_some_and(|run| run.stopped);
    if state.paused || stopped || state.external == ExternalMode::Inspect {
        return Vec::new();
    }
    let rested = |r: &NetworkRepository| r.read_ms.is_none_or(|at| now - at >= record::REST_MS);
    let mut out = Vec::new();
    // Home is read by rules, which cost nothing, also when nobody asked for it.
    let of_home = state.network.iter().find(|r| r.home);
    if of_home.is_none_or(|r| rested(r)) {
        let branch = state.terms(None).branch;
        out.push(Watched {
            id: HOME.into(),
            root: home.to_path_buf(),
            at: if branch.is_empty() { "HEAD".into() } else { git::branch_ref(&branch) },
            read: of_home.and_then(|r| r.commit.clone()),
        });
    }
    if limits::stop(state).is_some() {
        return out;
    }
    for r in state.network.iter().filter(|r| !r.home && r.state != ReadState::LeftOut && rested(r)) {
        let there = state.repository(Some(&r.id)).and_then(|known| Some((known, known.root.as_ref()?)));
        let (Some(read), Some((known, root))) = (&r.commit, there) else { continue };
        if !known.terms.branch.is_empty() {
            out.push(Watched {
                id: r.id.clone(),
                root: root.0.clone(),
                at: format!("refs/remotes/origin/{}", known.terms.branch),
                read: Some(read.clone()),
            });
        }
    }
    out
}

/// Those whose branch has something that was not read, with the commit it is at.
fn moved(watched: &[Watched]) -> BTreeMap<RepositoryId, String> {
    let tip = |w: &Watched| {
        let tip = git::commit_of(&w.root, &w.at).ok().flatten()?;
        // One that is behind what was read has nothing new.
        let known =
            w.read.as_ref().is_some_and(|read| *read == tip || git::contains(&w.root, read, &tip).unwrap_or(false));
        (!known).then(|| (w.id.clone(), tip))
    };
    watched.iter().filter_map(tip).collect()
}

/// Without those that were read again for this commit already: the default branch that is read may be
/// another one than the team's, and would never have it.
fn not_asked(
    asked: &BTreeMap<RepositoryId, String>,
    moved: BTreeMap<RepositoryId, String>,
) -> BTreeMap<RepositoryId, String> {
    moved.into_iter().filter(|(id, tip)| asked.get(id) != Some(tip)).collect()
}

/// Puts the copies away of repositories that were left out or are not known any more.
async fn tidy(running: &Running) -> IdeResult<()> {
    let (host, root) = (running.host()?, &running.places.root);
    let state = running.factory.read(State::clone).await?;
    let (data, known) = (paths_of(&host, root).data, state.clone());
    if blocking(move || copies::unneeded(&data, &known)).await?.is_empty() {
        return Ok(());
    }
    let read = state.network.iter().filter(|r| r.state != ReadState::LeftOut).map(|r| r.id.clone());
    let out = |id: &str| state.network.iter().any(|r| r.id == id && r.state == ReadState::LeftOut);
    let worked_in = state.repositories.iter().map(|r| r.id.clone()).filter(|id| !out(id));
    let keep: Vec<RepositoryId> = std::iter::once(HOME.to_owned()).chain(read).chain(worked_in).collect();
    copies::clean(&host, root, &keep).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::super::review::tests::payments;
    use super::super::super::versions::tests::{commit, git_in, project};
    use super::*;
    use ide_factory::engine::network::Run;
    use ide_factory::{Depth, KnownBy};

    const MINUTE: f64 = 60_000.0;
    const NOW: f64 = 100.0 * MINUTE;

    fn read_at(id: &str, at: f64) -> NetworkRepository {
        NetworkRepository {
            id: id.into(),
            name: id.into(),
            remote: None,
            home: id == HOME,
            depth: Depth::Full,
            state: ReadState::Read,
            what: None,
            what_by: KnownBy::Rules,
            owner: None,
            owner_by: KnownBy::Rules,
            built_with: Vec::new(),
            provides: Vec::new(),
            places: Vec::new(),
            good: Vec::new(),
            commit: Some("4e1c09b".into()),
            read_ms: Some(at),
            trouble: None,
            why: None,
        }
    }

    fn ids(state: &State, now: f64) -> Vec<String> {
        watched(state, Path::new("/work/orders"), now).into_iter().map(|w| w.id).collect()
    }

    #[test]
    fn nothing_is_read_again_within_a_quarter_of_an_hour() {
        let mut state = State::new("p", "Orders", "web");
        assert_eq!(ids(&state, NOW), [HOME], "it was never read");
        state.repositories.push(payments(Some("/work/payments")));
        state.network = vec![read_at(HOME, NOW - 14.0 * MINUTE), read_at("payments", NOW - 15.0 * MINUTE)];
        assert_eq!(ids(&state, NOW), ["payments"]);
        assert_eq!(ids(&state, NOW + MINUTE), [HOME, "payments"]);
        let there = watched(&state, Path::new("/work/orders"), NOW).remove(0);
        assert_eq!((there.root, there.at.as_str()), (PathBuf::from("/work/payments"), "refs/remotes/origin/develop"));
    }

    #[test]
    fn what_the_person_stopped_or_left_out_is_not_read_by_itself() {
        let mut state = State::new("p", "Orders", "web");
        state.repositories.push(payments(Some("/work/payments")));
        state.network = vec![read_at(HOME, 0.0), read_at("payments", 0.0)];
        assert_eq!(ids(&state, NOW), [HOME, "payments"]);

        let mut never = state.clone();
        never.network[1].commit = None;
        assert_eq!(ids(&never, NOW), [HOME], "only the person has a repository read for the first time");
        let mut spent = state.clone();
        spent.limits.spend_usd = Some(0.0);
        assert_eq!(ids(&spent, NOW), [HOME], "home costs nothing");
        let mut left = state.clone();
        left.network[1].state = ReadState::LeftOut;
        assert_eq!(ids(&left, NOW), [HOME]);
        let mut paused = state.clone();
        paused.paused = true;
        assert!(ids(&paused, NOW).is_empty());
        state.book.network.run = Some(Run { ids: vec!["payments".into()], stopped: true, ..Run::default() });
        assert!(ids(&state, NOW).is_empty());
    }

    #[test]
    fn a_branch_that_moved_is_read_once_for_each_commit() {
        let p = project();
        let first = git_in(&p.root, &["rev-parse", "HEAD"]);
        let at = |read: Option<&str>| {
            let read = read.map(str::to_owned);
            moved(&[Watched { id: HOME.into(), root: p.root.clone(), at: git::branch_ref("main"), read }])
        };
        assert!(at(Some(&first)).is_empty());
        assert_eq!(at(None)[HOME], first);
        std::fs::write(p.root.join("a.txt"), "two\n").unwrap();
        let second = commit(&p.root, "Two");
        let new = at(Some(&first));
        assert_eq!(new[HOME], second);
        assert!(not_asked(&new, at(Some(&first))).is_empty(), "it was asked for already");
        // What was read has more than this branch: there is nothing new in it.
        git_in(&p.root, &["reset", "-q", "--hard", &first]);
        assert!(at(Some(&second)).is_empty());
    }
}
