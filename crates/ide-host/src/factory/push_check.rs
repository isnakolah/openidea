//! What a push of the person would take along. The factory never sends a secret it knows of; the person
//! may, once they were told where it is.

use super::resources::Places;
use super::review::{base_in, base_ref, by_pull_request};
use super::{blocking, committer, erase, git, made, versions};
use crate::Host;
use ide_core::{IdeError, IdeResult};
use ide_factory::State;
use ide_factory::repositories::elsewhere;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Why the branch of a task should not leave this computer yet.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FactoryPushHold {
    /// A commit on the way holds a secret in `place`: a file, or a file with its line.
    Secret { task: u32, place: String },
    /// The message of a commit on the way holds one.
    Message { task: u32 },
    /// It could not be found out.
    Unknown { task: u32, why: String },
}

/// The tags of a push. Those that only follow its branch need no look: their commits go with the branch.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum FactoryPushTags {
    /// This one, and no branch.
    One { name: String },
    /// All of the repository, along with a branch.
    All,
}

/// What is pushed, as the page asks for it.
#[derive(Clone)]
pub struct Push {
    pub repo: Option<PathBuf>,
    /// `None` is the branch that is checked out.
    pub branch: Option<String>,
    /// `None` is the newest commit of the branch.
    pub commit: Option<String>,
    pub tags: Option<FactoryPushTags>,
}

struct Branch {
    task: u32,
    names: Vec<String>,
    path: Option<PathBuf>,
    not_secret: BTreeSet<String>,
}

/// What the factory says about the branches of one repository, read before Git is asked.
struct Ground {
    root: PathBuf,
    /// The one work there starts from.
    branch: String,
    pull_request: bool,
    is_home: bool,
    /// Why nothing may be pushed from it now, whatever it is.
    refused: Option<String>,
    branches: Vec<Branch>,
}

impl Ground {
    /// One for every repository that has a folder; home's is `root`.
    fn all(root: PathBuf, state: &State) -> Vec<Self> {
        let others = state.repositories.iter();
        let others = others.filter_map(|r| Some(Self::of(r.root.as_ref()?.0.clone(), state, Some(&r.id))));
        std::iter::once(Self::of(root, state, None)).chain(others).collect()
    }

    fn of(root: PathBuf, state: &State, repository: Option<&str>) -> Self {
        let there = |record: &ide_factory::TaskRecord| elsewhere(record.card.repository.as_deref()) == repository;
        let of = |(task, record): (&u32, &ide_factory::TaskRecord)| Branch {
            task: *task,
            names: record.workspace.branch.iter().cloned().collect(),
            path: record.workspace.path.as_ref().map(|p| p.0.clone()),
            not_secret: record.not_secret.clone(),
        };
        Self {
            root,
            branch: state.terms(repository).branch,
            pull_request: by_pull_request(state, repository),
            is_home: repository.is_none(),
            refused: None,
            branches: state.tasks.iter().filter(|(_, record)| there(record)).map(of).collect(),
        }
    }

    /// What the work there is measured from. Only home has a workflow that names it.
    fn base(&self) -> String {
        if self.is_home {
            return base_ref(&self.root, self.pull_request, &self.branch, false);
        }
        // Only the repository matters for this, and that it is not home.
        let none = PathBuf::new;
        let there = Places { root: self.root.clone(), data: none(), worktrees: none(), tag: "elsewhere-".into() };
        base_in(&there, self.pull_request, &self.branch, false)
    }

    /// `top`: where the push starts, on the branch `head` at the commit `tip`.
    fn hold(
        &self,
        top: &Path,
        (head, tip): (Option<String>, Option<String>),
        push: Push,
    ) -> IdeResult<Option<FactoryPushHold>> {
        if !versions::same(&main_of(top), &main_of(&git::top(&self.root)?)) {
            return Ok(None);
        }
        if !matches!(push.tags, Some(FactoryPushTags::One { .. })) {
            let branch = Push { tags: None, ..push.clone() };
            if let Some(hold) = self.hold_branch(top, (head, tip), branch)? {
                return Ok(Some(hold));
            }
        }
        match &push.tags {
            Some(tags) => self.hold_tags(top, tags),
            None => Ok(None),
        }
    }

    fn hold_branch(
        &self,
        top: &Path,
        (head, tip): (Option<String>, Option<String>),
        push: Push,
    ) -> IdeResult<Option<FactoryPushHold>> {
        // A commit that is pushed by itself belongs to the task whose folder it is in.
        let name = push.branch.or(if push.commit.is_none() { head } else { None });
        let is_pushed = |b: &&Branch| match &name {
            Some(name) => b.names.contains(name),
            None => self.is_folder_of(b, top),
        };
        let Some(pushed) = self.branches.iter().find(is_pushed) else { return Ok(None) };
        let commit = match (push.commit, &name) {
            (Some(commit), _) => Some(commit),
            (None, Some(name)) => git::commit_of(top, &git::branch_ref(name))?,
            (None, None) => tip,
        };
        let Some(commit) = commit else { return Ok(None) };
        Ok(self.look(pushed, &commit))
    }

    /// A tag is a task's when it is on the task's branch, or when it is pushed from the task's folder:
    /// commits that were taken off the branch again can still have one.
    fn hold_tags(&self, top: &Path, tags: &FactoryPushTags) -> IdeResult<Option<FactoryPushHold>> {
        let pattern = match tags {
            FactoryPushTags::One { name } => format!("refs/tags/{name}"),
            FactoryPushTags::All => "refs/tags".to_owned(),
        };
        let tagged = |on: Option<&str>| -> IdeResult<BTreeSet<String>> {
            let merged = on.map(|commit| format!("--merged={commit}"));
            let mut args = vec!["for-each-ref", "--format=%(refname)"];
            args.extend(merged.as_deref());
            args.push(&pattern);
            Ok(git::text(top, &args)?.lines().map(str::to_owned).collect())
        };
        let mut open = tagged(None)?;
        if open.is_empty() {
            return Ok(None);
        }
        // What is in the project already is no task's.
        if let Some(base) = git::commit_of(top, &self.base())? {
            let settled = tagged(Some(&base))?;
            open.retain(|tag| !settled.contains(tag));
        }
        for branch in &self.branches {
            if open.is_empty() {
                break;
            }
            let theirs = if self.is_folder_of(branch, top) {
                open.clone()
            } else {
                let mut on = BTreeSet::new();
                for name in &branch.names {
                    if let Some(tip) = git::commit_of(top, &git::branch_ref(name))? {
                        on.extend(tagged(Some(&tip))?);
                    }
                }
                open.intersection(&on).cloned().collect()
            };
            for tag in theirs {
                // One on a file or a folder has no commit.
                let Some(commit) = git::commit_of(top, &tag)? else { continue };
                if let Some(hold) = self.look(branch, &commit) {
                    return Ok(Some(hold));
                }
            }
        }
        Ok(None)
    }

    fn is_folder_of(&self, branch: &Branch, top: &Path) -> bool {
        branch.path.as_ref().is_some_and(|at| at.starts_with(top) && !self.root.starts_with(top))
    }

    fn look(&self, of: &Branch, commit: &str) -> Option<FactoryPushHold> {
        let task = of.task;
        if let Some(why) = &self.refused {
            return Some(FactoryPushHold::Unknown { task, why: why.clone() });
        }
        match committer::secret_on_the_way(&self.root, &self.branch, self.pull_request, commit, &of.not_secret) {
            Ok(None) => None,
            Ok(Some(place)) if place == committer::IN_MESSAGE => Some(FactoryPushHold::Message { task }),
            Ok(Some(place)) => Some(FactoryPushHold::Secret { task, place }),
            Err(e) => Some(FactoryPushHold::Unknown { task, why: e.message }),
        }
    }
}

/// `None` when nothing holds it back, and for every branch that is not a task's.
pub async fn check(host: &Arc<Host>, window: &str, push: Push) -> IdeResult<Option<FactoryPushHold>> {
    let work = async {
        let project = host.project(window)?;
        let Some(factory) = host.factory.of(host, window).await? else { return Ok(None) };
        let paths = host.factory.paths(host, window)?;
        let root = paths.root.clone();
        let grounds = factory.read(move |s| Ground::all(root, s)).await?;
        let at_host = host.clone();
        blocking(move || {
            let (top, at) = project.with_repo_at(push.repo.as_deref(), |r| Ok((r.root().to_path_buf(), r.head()?)))?;
            let main = main_of(&top);
            // One whose folder is gone has nothing that is pushed here.
            let is_there = |ground: &Ground| git::top(&ground.root).is_ok_and(|t| versions::same(&main_of(&t), &main));
            let Some(mut ground) = grounds.into_iter().find(is_there) else { return Ok(None) };
            ground.refused = may_push(&at_host, &paths.root, &ground.root).err().map(|e| e.message);
            // Branches made before the record had them.
            for made in made::read(&paths.data).unwrap_or_default().branches {
                if let Some(branch) = ground.branches.iter_mut().find(|b| b.task == made.task) {
                    branch.names.push(made.name);
                }
            }
            ground.hold(&top, at, push)
        })
        .await
    };
    erase(work).await
}

/// Refuses to push from the repository at `root` beside the project at `home` when the person does not
/// trust it: a push runs its hooks. The project itself was asked about when its factory began.
pub(super) fn may_push(host: &Host, home: &Path, root: &Path) -> IdeResult<()> {
    if versions::same(home, root) || super::trusted(host, root) {
        return Ok(());
    }
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Err(IdeError::invalid(format!(
        "{name} is not trusted on this computer, and a push runs its hooks. Open {name} and trust it first."
    )))
}

/// The main checkout of the one at `top`.
fn main_of(top: &Path) -> PathBuf {
    ide_vcs::ref_state::linked_worktree_main(top).unwrap_or_else(|| top.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::super::versions::tests::{commit, git_in, project};
    use super::*;

    /// Made up, and in two parts so that no scanner takes this file for a leak.
    fn fake_key() -> String {
        ["f2Lm9Pz4", "Rt8Wn3Vb"].concat()
    }

    fn push(branch: Option<&str>) -> Push {
        Push { repo: None, branch: branch.map(str::to_owned), commit: None, tags: None }
    }

    fn tag(name: &str) -> Push {
        Push { tags: Some(FactoryPushTags::One { name: name.to_owned() }), ..push(None) }
    }

    fn at(top: &Path) -> (Option<String>, Option<String>) {
        (Some(git_in(top, &["branch", "--show-current"])), Some(git_in(top, &["rev-parse", "HEAD"])))
    }

    #[test]
    fn only_the_branch_of_a_task_that_holds_a_secret_is_held_back() {
        let mut p = project();
        let (one, two) = (p.worktree(1), p.worktree(2));
        for text in [format!("const token: string = \"{}\";\n", fake_key()), "const token = read();\n".to_owned()] {
            std::fs::write(one.join("pay.ts"), text).unwrap();
            commit(&one, "Pay");
        }
        std::fs::write(two.join("menu.ts"), "soup\n").unwrap();
        commit(&two, "The menu");
        let ground = Ground::of(p.root.clone(), &p.state, None);

        let held = ground.hold(&one, at(&one), push(None)).unwrap();
        let there = FactoryPushHold::Secret { task: 1, place: "pay.ts, line 1".into() };
        assert_eq!(held, Some(there.clone()), "a later commit took it out, and it still goes along");
        assert!(!format!("{held:?}").contains(&fake_key()));
        // Also from the project's folder, by its name.
        assert_eq!(ground.hold(&p.root, at(&p.root), push(Some("factory/1"))).unwrap(), Some(there));
        assert_eq!(ground.hold(&two, at(&two), push(None)).unwrap(), None);

        // The same commits on a branch of the person.
        git_in(&p.root, &["branch", "mine", "factory/1"]);
        assert_eq!(ground.hold(&p.root, at(&p.root), push(Some("mine"))).unwrap(), None);
        assert_eq!(ground.hold(&p.root, at(&p.root), push(None)).unwrap(), None);
    }

    #[test]
    fn a_tag_on_the_commits_of_a_task_is_checked_like_its_branch() {
        let mut p = project();
        let (one, two) = (p.worktree(1), p.worktree(2));
        git_in(&p.root, &["tag", "released"]);
        std::fs::write(one.join("pay.ts"), format!("const token: string = \"{}\";\n", fake_key())).unwrap();
        commit(&one, "Pay");
        git_in(&one, &["tag", "-a", "try-1", "-m", "A try"]);
        std::fs::write(two.join("menu.ts"), "soup\n").unwrap();
        commit(&two, "The menu");
        git_in(&two, &["tag", "try-2"]);
        let ground = Ground::of(p.root.clone(), &p.state, None);
        let there = Some(FactoryPushHold::Secret { task: 1, place: "pay.ts, line 1".into() });
        let held = |top: &Path, push: Push| ground.hold(top, at(top), push).unwrap();

        for top in [&one, &p.root] {
            assert_eq!(held(top, tag("try-1")), there, "from {}", top.display());
        }
        for (top, name) in [(&two, "try-2"), (&one, "released"), (&p.root, "none")] {
            assert_eq!(held(top, tag(name)), None, "{name}");
        }
        // The project's branch holds nothing, and all tags go along with it.
        assert_eq!(held(&p.root, push(None)), None);
        assert_eq!(held(&p.root, Push { tags: Some(FactoryPushTags::All), ..push(None) }), there);

        // Taken off the branch again, the tag still has it.
        git_in(&one, &["reset", "-q", "--hard", "main"]);
        assert_eq!(held(&one, push(None)), None);
        assert_eq!(held(&one, tag("try-1")), there);
    }

    #[test]
    fn another_repository_is_not_the_factorys() {
        let mut p = project();
        p.worktree(1);
        let other = project();
        git_in(&other.root, &["branch", "factory/1"]);
        let ground = Ground::of(p.root.clone(), &p.state, None);
        assert_eq!(ground.hold(&other.root, at(&other.root), push(Some("factory/1"))).unwrap(), None);
    }

    #[test]
    fn a_branch_belongs_to_the_task_in_its_own_repository() {
        let mut p = project();
        let path = p.worktree(1);
        std::fs::write(path.join("a.ts"), format!("const token: string = \"{}\";\n", fake_key())).unwrap();
        commit(&path, "Read the token");
        p.state.tasks.get_mut(&1).unwrap().card.repository = Some("payments".into());
        let hold = |ground: Ground| ground.hold(&p.root, at(&p.root), push(Some("factory/1"))).unwrap();
        assert_eq!(hold(Ground::of(p.root.clone(), &p.state, None)), None, "home has no such task");
        // Where the folder of the test stands for payments.
        p.state.delegation.branch = "main".into();
        let mut there = Ground::of(p.root.clone(), &p.state, Some("payments"));
        there.branch = "main".into();
        assert!(matches!(hold(there), Some(FactoryPushHold::Secret { task: 1, .. })));
    }

    #[tokio::test]
    async fn nothing_is_pushed_from_a_repository_that_is_not_trusted() {
        let mut p = project();
        let path = p.worktree(1);
        std::fs::write(path.join("a.ts"), "read();\n").unwrap();
        commit(&path, "Read it");
        let base = p.dir.path().join("host");
        std::fs::create_dir_all(&base).unwrap();
        let host = crate::Host::new(crate::HostConfig::for_test(&base)).shared();
        assert!(may_push(&host, &p.root, &p.root).is_ok(), "the project itself is asked about elsewhere");
        let why = may_push(&host, &p.root.with_file_name("orders"), &p.root).unwrap_err().message;
        assert!(why.starts_with("shop is not trusted on this computer"), "{why}");
        let ground = Ground { refused: Some(why.clone()), ..Ground::of(p.root.clone(), &p.state, None) };
        let held = ground.hold(&path, at(&path), push(None)).unwrap();
        assert_eq!(held, Some(FactoryPushHold::Unknown { task: 1, why }));
        // A branch of the person's own is no task's.
        assert_eq!(ground.hold(&p.root, at(&p.root), push(None)).unwrap(), None);
    }

    #[test]
    fn a_task_without_a_worktree_yet_holds_nothing_back() {
        let mut p = project();
        p.state.tasks.insert(1, ide_factory::TaskRecord::new(1, "Refuse orders after closing", 0.0));
        let ground = Ground::of(p.root.clone(), &p.state, None);
        assert_eq!(ground.hold(&p.root, at(&p.root), push(None)).unwrap(), None);
    }
}
