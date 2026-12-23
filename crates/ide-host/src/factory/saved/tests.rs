use super::super::versions::tests::{Project, commit, git_in, project};
use super::*;

/// A checkout of the project on no branch, as a check or a try has it.
fn copy_of(p: &Project, name: &str) -> PathBuf {
    let at = p.worktrees.join(name);
    git_in(&p.root, &["worktree", "add", "-q", "--detach", at.to_str().unwrap(), "main"]);
    at
}

fn data(p: &Project) -> PathBuf {
    let data = p.dir.path().join("data");
    std::fs::create_dir_all(&data).unwrap();
    data
}

fn kept(p: &Project, at: &Path) -> IdeResult<Option<Saved>> {
    keep(&data(p), at, &BTreeSet::new(), Kind::Check)
}

fn text(path: PathBuf) -> String {
    std::fs::read_to_string(path).unwrap()
}

#[test]
fn a_checkout_without_changes_needs_no_folder() {
    let p = project();
    let at = copy_of(&p, "try");
    // Git ignores one, and the IDE makes the other by itself.
    std::fs::write(at.join(".env.local"), "MODE=test\n").unwrap();
    std::fs::write(at.join(".openidea/changelists.json"), "{}").unwrap();
    assert_eq!(kept(&p, &at).unwrap(), None);
    assert_eq!(kept(&p, &p.worktrees.join("not-there")).unwrap(), None);
    assert!(!data(&p).join(FOLDER).exists());
}

#[test]
fn what_is_staged_and_then_changed_again_is_kept_twice() {
    let p = project();
    let at = copy_of(&p, "try");
    std::fs::write(at.join("a.txt"), "staged\n").unwrap();
    git_in(&at, &["add", "a.txt"]);
    std::fs::write(at.join("a.txt"), "newer\n").unwrap();
    let saved = kept(&p, &at).unwrap().unwrap();
    assert_eq!(saved.files, 1);
    assert!(text(saved.folder.join(PATCH)).contains("+newer"));
    assert!(text(saved.folder.join(STAGED)).contains("+staged"));
    assert_eq!(text(saved.folder.join(FILES).join("a.txt")), "newer\n");
    assert_eq!(text(at.join("a.txt")), "newer\n", "the checkout is as it was");
    assert_eq!(git_in(&at, &["diff", "--cached", "--name-only"]), "a.txt");
}

#[test]
fn how_the_persons_git_shows_changes_does_not_matter() {
    let p = project();
    for (key, value) in [
        ("diff.noprefix", "true"),
        ("diff.external", "false"),
        ("color.ui", "always"),
        ("diff.context", "0"),
        ("apply.whitespace", "fix"),
        ("status.showUntrackedFiles", "no"),
        ("diff.renames", "copies"),
    ] {
        git_in(&p.root, &["config", key, value]);
    }
    let at = copy_of(&p, "try");
    git_in(&at, &["mv", "own.txt", "moved.txt"]);
    std::fs::write(at.join("a.txt"), "ends with spaces   \n").unwrap();
    std::fs::write(at.join("new.txt"), "new\n").unwrap();
    let saved = kept(&p, &at).unwrap().unwrap();
    assert_eq!(saved.files, 4);
    let files = |name: &str| text(saved.folder.join(FILES).join(name));
    assert_eq!((files("a.txt"), files("moved.txt")), ("ends with spaces   \n".into(), "own\n".into()));
    assert_eq!(files("new.txt"), "new\n");
    assert!(text(saved.folder.join(PATCH)).starts_with("diff --git a/"));
}

#[test]
fn the_same_files_are_kept_once() {
    let p = project();
    let at = copy_of(&p, "check-1");
    std::fs::write(at.join("report.txt"), "1 passed\n").unwrap();
    let first = kept(&p, &at).unwrap().unwrap();
    assert_eq!(kept(&p, &at).unwrap(), Some(first.clone()));
    std::fs::write(at.join("report.txt"), "2 passed\n").unwrap();
    let second = kept(&p, &at).unwrap().unwrap();
    assert_eq!(second.folder, data(&p).join(FOLDER).join("check-1-2"));
    assert_eq!(text(first.folder.join("files/report.txt")), "1 passed\n");
    assert_eq!(std::fs::read_dir(data(&p).join(FOLDER)).unwrap().count(), 2);
}

#[test]
fn a_saved_folder_says_what_kind_of_checkout_it_came_from() {
    let words = ["land", "check", "pr", "commit", "setup", "task", "start"];
    for (kind, word) in Kind::ALL.into_iter().zip(words) {
        let p = project();
        let at = copy_of(&p, "copy");
        std::fs::write(at.join("new.txt"), "new\n").unwrap();
        let folder = keep(&data(&p), &at, &BTreeSet::new(), kind).unwrap().unwrap().folder;
        assert_eq!(text(folder.join("from")), word, "exactly this word, for the clean-up");
        assert_eq!(Kind::of(&folder), Some(kind));
        assert_eq!(kind.is_temporary(), !["task", "start"].contains(&word));

        // Whatever does not clearly say so is a person's.
        for other in ["", "Land", "land check", "try"] {
            std::fs::write(folder.join(FROM), other).unwrap();
            assert_eq!(Kind::of(&folder), None, "{other}");
        }
        std::fs::remove_file(folder.join(FROM)).unwrap();
        assert_eq!(Kind::of(&folder), None);
    }
}

#[test]
fn what_has_to_stay_does_not_share_a_folder_that_may_go() {
    let p = project();
    let at = copy_of(&p, "check-1");
    let saved_as = |kind| keep(&data(&p), &at, &BTreeSet::new(), kind).unwrap().unwrap().folder;
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(20 * 24 * 3600);
    let age = |folder: &Path| {
        std::fs::File::options().write(true).open(folder.join(FROM)).unwrap().set_modified(long_ago).unwrap();
    };
    let is_new = |folder: &Path| {
        let at = std::fs::metadata(folder.join(FROM)).unwrap().modified().unwrap();
        at > long_ago + std::time::Duration::from_secs(24 * 3600)
    };
    std::fs::write(at.join("report.txt"), "1 passed\n").unwrap();
    let passing = saved_as(Kind::Check);
    age(&passing);
    assert_eq!(saved_as(Kind::Check), passing);
    assert!(is_new(&passing), "its age starts again");

    let stays = saved_as(Kind::Task);
    assert_ne!(stays, passing);
    assert_eq!((Kind::of(&passing), Kind::of(&stays)), (Some(Kind::Check), Some(Kind::Task)));

    // The other way round one folder is enough, and it stays what it is.
    std::fs::remove_dir_all(&passing).unwrap();
    age(&stays);
    assert_eq!(saved_as(Kind::Check), stays);
    assert!(Kind::of(&stays) == Some(Kind::Task) && is_new(&stays));
}

#[test]
fn a_checkout_that_was_moved_whole_keeps_its_own_file() {
    let dir = tempfile::tempdir().unwrap();
    mark_whole(dir.path(), Kind::Commit);
    assert_eq!(Kind::of(dir.path()), Some(Kind::Commit));
    std::fs::write(dir.path().join(FROM), "Noor\n").unwrap();
    mark_whole(dir.path(), Kind::Commit);
    assert_eq!(text(dir.path().join(FROM)), "Noor\n");
    assert_eq!(Kind::of(dir.path()), None);
}

#[test]
fn a_repository_inside_is_kept_whole() {
    let p = project();
    let at = copy_of(&p, "try");
    let inner = at.join("inner");
    std::fs::create_dir_all(&inner).unwrap();
    git_in(&inner, &["init", "-q", "-b", "main"]);
    git_in(&inner, &["config", "user.name", "Test"]);
    git_in(&inner, &["config", "user.email", "test@example.invalid"]);
    std::fs::write(inner.join("x.txt"), "x\n").unwrap();
    commit(&inner, "first");
    let saved = kept(&p, &at).unwrap().unwrap();
    assert_eq!(text(saved.folder.join("files/inner/x.txt")), "x\n");
    assert!(saved.folder.join("files/inner/.git/HEAD").exists());
}

#[test]
fn what_git_does_not_show_is_refused() {
    let p = project();
    let at = copy_of(&p, "try");
    git_in(&at, &["update-index", "--assume-unchanged", "a.txt"]);
    std::fs::write(at.join("a.txt"), "hidden\n").unwrap();
    let why = kept(&p, &at).unwrap_err().message;
    assert!(why.contains("stays as it is") && why.contains("a.txt"), "{why}");

    // A folder that is no checkout, and one whose commit is nowhere else.
    let plain = p.worktrees.join("plain");
    std::fs::create_dir_all(&plain).unwrap();
    std::fs::write(plain.join("x.txt"), "x\n").unwrap();
    assert!(kept(&p, &plain).is_err());
    let at = copy_of(&p, "check-1");
    std::fs::write(at.join("own.txt"), "mine\n").unwrap();
    let mine = commit(&at, "My own fix");
    assert!(kept(&p, &at).unwrap_err().message.contains("on no branch"));
    assert_eq!(keep(&data(&p), &at, &BTreeSet::from([mine]), Kind::Check).unwrap(), None, "that one is on record");
}

#[cfg(unix)]
#[test]
fn links_are_kept_as_links_and_only_the_owner_reads_the_folder() {
    use std::os::unix::fs::PermissionsExt;
    let p = project();
    let at = copy_of(&p, "try");
    std::os::unix::fs::symlink("nowhere/else", at.join("way")).unwrap();
    let saved = kept(&p, &at).unwrap().unwrap();
    assert_eq!(std::fs::read_link(saved.folder.join("files/way")).unwrap(), Path::new("nowhere/else"));
    for folder in [saved.folder.as_path(), saved.folder.parent().unwrap()] {
        assert_eq!(std::fs::metadata(folder).unwrap().permissions().mode() & 0o777, 0o700);
    }
}

#[cfg(unix)]
#[test]
fn a_file_that_cannot_be_read_leaves_nothing_half_saved() {
    use std::os::unix::fs::PermissionsExt;
    let p = project();
    let at = copy_of(&p, "try");
    let shut = at.join("shut.txt");
    std::fs::write(&shut, "mine\n").unwrap();
    std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o000)).unwrap();
    if std::fs::read(&shut).is_ok() {
        // The administrator reads everything.
        return;
    }
    assert!(kept(&p, &at).is_err());
    assert_eq!(std::fs::read_dir(data(&p).join(FOLDER)).unwrap().count(), 0);
    std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o600)).unwrap();
    assert_eq!(text(shut), "mine\n");
}
