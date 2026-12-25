use super::*;
use crate::HostConfig;
use crate::factory::resources::tests::{called, whole};
use crate::factory::versions::tests::{Project, commit, git_in, project};
use ide_factory::{ConnectionKind, Depth, KnownBy, LinkMark};

/// A repository called `name` and its bare remote, with the address of that one.
struct Remote {
    source: Project,
    url: String,
}

fn remote(name: &str) -> Remote {
    let source = called(name);
    let bare = source.dir.path().join("hub").join(format!("{name}.git"));
    git_in(&source.root, &["clone", "-q", "--bare", ".", bare.to_str().unwrap()]);
    let url = ide_core::canonicalize(&bare).unwrap().to_string_lossy().into_owned();
    Remote { source, url }
}

impl Remote {
    fn write(&self, path: &str, text: &str) {
        let at = self.source.root.join(path);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }

    /// Commits what was written and sends it; answers the commit.
    fn send(&self) -> String {
        let made = commit(&self.source.root, "more");
        git_in(&self.source.root, &["push", "-q", &self.url, "main"]);
        made
    }
}

/// The private folder of a factory, where the app has it.
fn data(p: &Project) -> PathBuf {
    let data = p.dir.path().join("app/factory/k1");
    std::fs::create_dir_all(&data).unwrap();
    data
}

fn get(data: &Path, remote: &Remote) -> IdeResult<NeighbourCopy> {
    bring(data, "payments", "payments", &Origin::remote(&remote.url)?, &CancellationToken::new())
}

/// A copy of a small repository for the factory of `data`; answers its folder.
pub fn made(data: &Path, id: &str) -> PathBuf {
    let from = remote(id);
    let copy = bring(data, id, id, &Origin::remote(&from.url).unwrap(), &CancellationToken::new()).unwrap();
    copy.dir.parent().unwrap().to_path_buf()
}

fn read(copy: &NeighbourCopy, path: &str) -> String {
    std::fs::read_to_string(copy.dir.join(path)).unwrap()
}

fn neighbour(id: &str, url: Option<&str>) -> NetworkRepository {
    NetworkRepository {
        id: id.into(),
        name: id.into(),
        remote: url.map(str::to_owned),
        home: id == HOME,
        depth: Depth::Full,
        state: ReadState::Reading,
        what: None,
        what_by: KnownBy::Rules,
        owner: None,
        owner_by: KnownBy::Rules,
        built_with: vec![],
        provides: vec![],
        places: vec![],
        good: vec![],
        commit: None,
        read_ms: None,
        trouble: None,
        why: None,
    }
}

#[test]
fn a_copy_is_made_and_moves_on_with_its_remote() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    let first = get(&data, &from).unwrap();
    assert_eq!(first.dir, p.dir.path().join("app/factory-reading/k1/payments").join(CHECKOUT));
    assert_eq!(first.commit, git_in(&from.source.root, &["rev-parse", "HEAD"]));
    assert_eq!(read(&first, "a.txt"), "one\n");
    assert_eq!(get(&data, &from).unwrap(), first, "nothing new");

    from.write("a.txt", "two\n");
    from.write("src/new.txt", "new\n");
    std::fs::remove_file(from.source.root.join("own.txt")).unwrap();
    let tip = from.send();
    let next = get(&data, &from).unwrap();
    assert_eq!((next.commit.as_str(), next.dir.as_path()), (tip.as_str(), first.dir.as_path()));
    assert_eq!((read(&next, "a.txt"), read(&next, "src/new.txt")), ("two\n".into(), "new\n".into()));
    assert!(!next.dir.join("own.txt").exists());

    // Another address for the same name: nothing of the old one is left.
    let other = remote("payments");
    other.write("a.txt", "other\n");
    other.send();
    assert_eq!(read(&get(&data, &other).unwrap(), "a.txt"), "other\n");
}

#[test]
fn a_server_that_can_leave_contents_out_is_asked_to() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    let folder = get(&data, &from).unwrap().dir.parent().unwrap().to_path_buf();
    assert!(Marker::read(&folder).unwrap().unwrap().shallow, "only the newest commit of one that can't");
    remove(&folder, &data).unwrap();

    for setting in ["uploadpack.allowFilter", "uploadpack.allowAnySHA1InWant"] {
        git_in(Path::new(&from.url), &["config", setting, "true"]);
    }
    let copy = get(&data, &from).unwrap();
    assert!(!Marker::read(&folder).unwrap().unwrap().shallow);
    assert_eq!(read(&copy, "a.txt"), "one\n");
}

#[test]
fn nothing_the_repository_brings_runs() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    from.write(".gitattributes", "*.bin filter=evil\n*.txt text eol=crlf\n");
    from.write("model.bin", "version https://git-lfs.github.com/spec/v1\n");
    let inside = git_in(&from.source.root, &["rev-parse", "HEAD"]);
    from.write(".gitmodules", &format!("[submodule \"lib\"]\n\tpath = lib\n\turl = {}\n", from.url));
    git_in(&from.source.root, &["update-index", "--add", "--cacheinfo", &format!("160000,{inside},lib")]);
    std::fs::create_dir_all(from.source.root.join("lib")).unwrap();
    git_in(&from.source.root, &["add", ".gitattributes", ".gitmodules", "model.bin"]);
    git_in(&from.source.root, &["commit", "-q", "-m", "traps"]);
    git_in(&from.source.root, &["push", "-q", &from.url, "main"]);
    let copy = get(&data, &from).unwrap();
    assert!(read(&copy, "model.bin").starts_with("version https"));
    assert_eq!(read(&copy, "a.txt"), "one\n", "every byte as in the commit");
    assert!(!copy.dir.join("lib/a.txt").exists() && !copy.dir.join(".git/modules").exists());

    // Also when this computer has a filter of that name, and a hook found its way in.
    let ran = p.dir.path().join("ran");
    let line = format!("touch '{}'; cat", ran.display());
    for key in ["filter.evil.smudge", "filter.evil.clean"] {
        git_in(&copy.dir, &["config", key, &line]);
    }
    let hook = copy.dir.join(".git/hooks/post-checkout");
    std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
    std::fs::write(&hook, format!("#!/bin/sh\n{line} </dev/null\n")).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    from.write("model.bin", "changed\n");
    git_in(&from.source.root, &["add", "model.bin"]);
    git_in(&from.source.root, &["commit", "-q", "-m", "next"]);
    git_in(&from.source.root, &["push", "-q", &from.url, "main"]);
    assert_eq!(read(&get(&data, &from).unwrap(), "model.bin"), "changed\n");
    assert!(!ran.exists(), "something ran");
}

#[cfg(unix)]
#[test]
fn a_link_leads_nowhere() {
    let (p, from) = (project(), remote("payments"));
    let secret = p.dir.path().join("secret.txt");
    std::fs::write(&secret, "mine\n").unwrap();
    std::os::unix::fs::symlink(&secret, from.source.root.join("out.txt")).unwrap();
    from.send();
    let copy = get(&data(&p), &from).unwrap();
    assert!(!copy.dir.join("out.txt").symlink_metadata().unwrap().is_symlink());
    assert_ne!(read(&copy, "out.txt"), "mine\n");
}

#[test]
fn one_that_was_cut_off_is_made_again_unless_somebody_wrote_in_it() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    let copy = get(&data, &from).unwrap();
    let folder = copy.dir.parent().unwrap();
    let cut_off = |between: &[&str]| {
        let mut marker = Marker::read(folder).unwrap().unwrap();
        // No process has this number.
        (marker.commit, marker.process) = (None, u32::MAX - 1);
        marker.between = between.iter().map(|c| (*c).to_owned()).collect();
        marker.write(folder).unwrap();
    };
    cut_off(&[&copy.commit]);
    std::fs::write(copy.dir.join("a.txt"), "on").unwrap();
    std::fs::write(copy.dir.join(".git/index.lock"), "").unwrap();
    assert_eq!(get(&data, &from).unwrap(), copy);
    assert_eq!(read(&copy, "a.txt"), "one\n");

    cut_off(&[&copy.commit]);
    std::fs::write(copy.dir.join("notes.md"), "mine").unwrap();
    for refused in [get(&data, &from).map(drop), remove(folder, &data)] {
        let why = refused.unwrap_err().message;
        assert!(why.contains("notes.md") && why.contains(&*folder.to_string_lossy()), "{why}");
    }
    assert_eq!(read(&copy, "notes.md"), "mine");
    std::fs::remove_file(copy.dir.join("notes.md")).unwrap();

    // Cut off while Git was only beginning, and while it was being deleted.
    cut_off(&[]);
    std::fs::remove_dir_all(&copy.dir).unwrap();
    assert_eq!(get(&data, &from).unwrap(), copy);
    let mut marker = Marker::read(folder).unwrap().unwrap();
    marker.leaving = true;
    marker.write(folder).unwrap();
    std::fs::remove_file(copy.dir.join(".git/HEAD")).unwrap();
    assert_eq!(get(&data, &from).unwrap(), copy);

    #[cfg(unix)]
    {
        let mut marker = Marker::read(folder).unwrap().unwrap();
        (marker.commit, marker.process) = (None, std::os::unix::process::parent_id());
        marker.write(folder).unwrap();
        let why = get(&data, &from).unwrap_err().message;
        assert!(why.contains("Another OpenIDEA"), "{why}");
        assert!(copy.dir.is_dir());
    }
}

#[test]
fn only_what_is_ours_and_holds_nothing_else_is_removed() {
    let p = project();
    let data = data(&p);
    let folder = made(&data, "payments");
    let dir = folder.join(CHECKOUT);
    let refused = |what: &str| {
        let why = remove(&folder, &data).unwrap_err().message;
        assert!(why.contains(what) && dir.join("a.txt").is_file(), "{why}");
    };
    // Another factory's, by its private folder.
    assert!(remove(&folder, &data.with_file_name("k2")).is_err());
    let marker = std::fs::read(folder.join(MARKER)).unwrap();
    std::fs::write(folder.join(MARKER), "{").unwrap();
    refused("could not be checked");
    std::fs::remove_file(folder.join(MARKER)).unwrap();
    refused("not a copy this factory made");
    // Moved here from another factory's folder, or from another repository's name.
    let is_of = |key: &str, value: serde_json::Value| {
        let mut said: serde_json::Value = serde_json::from_slice(&marker).unwrap();
        assert!(said[key].is_string());
        said[key] = value;
        std::fs::write(folder.join(MARKER), said.to_string()).unwrap();
        refused("not a copy this factory made");
    };
    is_of("factory", data.with_file_name("k2").to_string_lossy().into());
    is_of("repository", "orders".into());
    std::fs::write(folder.join(MARKER), &marker).unwrap();

    std::fs::write(folder.join("mine.txt"), "x").unwrap();
    refused("mine.txt");
    std::fs::remove_file(folder.join("mine.txt")).unwrap();
    std::fs::write(dir.join("own.txt"), "changed").unwrap();
    refused("own.txt");
    std::fs::write(dir.join("own.txt"), "own\n").unwrap();
    std::fs::write(dir.join(".env.local"), "ignored").unwrap();
    refused(".env.local");
    std::fs::remove_file(dir.join(".env.local")).unwrap();
    git_in(&dir, &["branch", "mine"]);
    refused("refs/heads/mine");
    git_in(&dir, &["branch", "-D", "mine"]);

    let index = std::fs::read(dir.join(".git/index")).unwrap();
    std::fs::write(dir.join(".git/index"), "broken").unwrap();
    refused("could not be checked");
    std::fs::write(dir.join(".git/index"), index).unwrap();
    {
        let _reading = Alone::now(&folder).unwrap();
        refused("being read");
    }

    std::fs::write(folder.join(".DS_Store"), "").unwrap();
    remove(&folder, &data).unwrap();
    assert!(!folder.exists());
}

#[test]
fn a_name_that_leads_elsewhere_is_no_copy() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    let origin = Origin::remote(&from.url).unwrap();
    for id in ["", "..", "a/b", "../k2/payments"] {
        assert!(bring(&data, id, "x", &origin, &CancellationToken::new()).is_err(), "{id}");
    }
    for url in ["ext::sh -c id", "--upload-pack=id", "payments"] {
        assert!(Origin::remote(url).is_err(), "{url}");
    }
}

#[test]
fn stopped_or_not_there_leaves_nothing() {
    let (p, from) = (project(), remote("payments"));
    let data = data(&p);
    let stop = CancellationToken::new();
    stop.cancel();
    let origin = Origin::remote(&from.url).unwrap();
    let stopped = bring(&data, "payments", "payments", &origin, &stop).unwrap_err();
    assert_eq!(stopped.kind, ErrorKind::Cancelled);
    let gone = Origin::remote(p.dir.path().join("nothing.git").to_str().unwrap()).unwrap();
    let failed = bring(&data, "payments", "payments", &gone, &CancellationToken::new()).unwrap_err();
    assert_eq!(state_after(&failed), ReadState::Failed, "{failed:?}");
    assert_eq!(all(&data).unwrap(), Vec::<PathBuf>::new());

    // One that is there outlives a remote that is gone.
    let copy = get(&data, &from).unwrap();
    std::fs::remove_dir_all(&from.url).unwrap();
    assert!(get(&data, &from).is_err());
    assert_eq!(read(&copy, "a.txt"), "one\n");
}

#[test]
fn no_access_is_said_without_asking_for_a_password() {
    use std::io::Write as _;
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/shop/_git/payments", server.local_addr().unwrap());
    std::thread::spawn(move || {
        for client in server.incoming() {
            let Ok(mut client) = client else { return };
            let _ = client.read(&mut [0; 4096]);
            let _ = client.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"x\"\r\nContent-Length: 0\r\n\
                  Connection: close\r\n\r\n",
            );
        }
    });
    let p = project();
    let data = data(&p);
    let origin = Origin::remote(&url).unwrap();
    let refused = bring(&data, "payments", "payments", &origin, &CancellationToken::new()).unwrap_err();
    assert_eq!(state_after(&refused), ReadState::NoAccess, "{refused:?}");
    assert!(all(&data).unwrap().is_empty());

    for errors in [
        "remote: TF401019: The Git repository with name or identifier payments does not exist or you do not have \
         permissions for the operation you are attempting.",
        "fatal: repository 'https://git.example.com/shop/payments/' not found",
        "git@git.example.com: Permission denied (publickey).",
    ] {
        assert!(is_no_access(errors), "{errors}");
    }
    assert!(!is_no_access("ssh: Could not resolve hostname git.example.com"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn home_is_read_at_its_commit_and_no_folder_of_the_person_is_touched() {
    let (p, from) = (project(), remote("payments"));
    let base = p.dir.path().join("host");
    std::fs::create_dir_all(&base).unwrap();
    let host = Host::new(HostConfig::for_test(&base)).shared();
    let stop = CancellationToken::new();
    // The person's own checkout of the neighbour, beside home.
    let own = p.root.with_file_name("payments");
    git_in(&p.root, &["clone", "-q", &from.url, own.to_str().unwrap()]);
    std::fs::write(own.join("a.txt"), "being written\n").unwrap();
    std::fs::write(p.root.join("a.txt"), "being written\n").unwrap();
    let before = whole(&p);

    let copy = fresh(&host, &p.root, &neighbour(HOME, None), &stop).await.unwrap();
    assert_eq!(copy.commit, git_in(&p.root, &["rev-parse", "HEAD"]));
    assert_eq!(read(&copy, "a.txt"), "one\n");
    let there = fresh(&host, &p.root, &neighbour("payments", Some(&from.url)), &stop).await.unwrap();
    assert_eq!(read(&there, "a.txt"), "one\n");
    assert!(fresh(&host, &p.root, &neighbour("notify", None), &stop).await.is_err());

    let key = home_key(&host, &p.root);
    assert_eq!(known(&key, HOME).await, Some(copy.clone()));
    assert_eq!(known(&key, "payments").await, Some(there.clone()));
    assert_eq!(known(&key, "notify").await, None);

    std::fs::create_dir_all(Path::new(&key).join("menu")).unwrap();
    std::fs::write(Path::new(&key).join("menu/notes.txt"), "mine").unwrap();
    clean(&host, &p.root, &[HOME.to_owned()]).await;
    assert!(copy.dir.is_dir() && !there.dir.exists());
    assert!(Path::new(&key).join("menu/notes.txt").is_file(), "not ours");
    clean(&host, &p.root, &[]).await;
    assert!(!copy.dir.exists());

    assert_eq!(whole(&p), before);
    assert_eq!(std::fs::read_to_string(p.root.join("a.txt")).unwrap(), "being written\n");
    assert_eq!(std::fs::read_to_string(own.join("a.txt")).unwrap(), "being written\n");
    assert_eq!(git_in(&own, &["worktree", "list"]).lines().count(), 1);
}

#[test]
fn copies_of_repositories_that_are_known_are_needed() {
    let p = project();
    let data = data(&p);
    for id in ["home", "menu", "notify", "payments"] {
        std::fs::create_dir_all(folder_of(&data).join(id)).unwrap();
    }
    let mut state = State::new("p", "Orders", "web");
    state.network = vec![neighbour(HOME, None), neighbour("payments", None), neighbour("notify", None)];
    state.network[2].state = ReadState::LeftOut;
    let unneeded = unneeded(&data, &state).unwrap();
    let names: Vec<_> = unneeded.iter().map(|f| f.file_name().unwrap().to_str().unwrap()).collect();
    assert_eq!(names, ["menu", "notify"]);
}

// ---------------------------------------------------------------------------------------------
// Evidence

const CONTROLLER: &str = "src/RefundsController.cs";

/// A copy with 30 numbered lines and one that provides an endpoint, 0-based line 20.
fn with_lines(dir: &Path, lines: &[String]) -> NeighbourCopy {
    std::fs::create_dir_all(dir.join("src")).unwrap();
    std::fs::write(dir.join(CONTROLLER), lines.join("\n")).unwrap();
    NeighbourCopy { repository: "payments".into(), dir: dir.to_path_buf(), commit: "4e1c09b".into() }
}

fn lines() -> Vec<String> {
    let mut lines: Vec<String> = (0..30).map(|n| format!("    // line {n}")).collect();
    lines[20] = "    [HttpPost(\"/refunds\")]".into();
    lines
}

fn place(line: u32) -> CodePlace {
    let digest = digest("[HttpPost(\"/refunds\")]");
    CodePlace { path: CONTROLLER.into(), line, commit: "aaaaaaa".into(), digest }
}

fn link(gives: Option<CodePlace>) -> RepositoryLink {
    RepositoryLink {
        id: "c1".into(),
        from: HOME.into(),
        to: Some("payments".into()),
        kind: ConnectionKind::Endpoint,
        name: "POST /refunds".into(),
        mark: LinkMark::Half,
        uses: None,
        gives,
        by: KnownBy::Rules,
        steps: vec!["The same path and method".into()],
        unused: false,
    }
}

#[test]
fn a_line_holds_at_its_place_only() {
    let temp = tempfile::tempdir().unwrap();
    let mut text = lines();
    let copy = with_lines(temp.path(), &text);
    assert!(holds(&copy, &place(20)));
    assert!(!holds(&copy, &place(19)) && !holds(&copy, &place(900)));
    for path in ["src/None.cs", "../secret", "/etc/hosts", ".git/config"] {
        assert!(!holds(&copy, &CodePlace { path: path.into(), ..place(20) }), "{path}");
    }
    text.insert(3, "    // above".into());
    let copy = with_lines(temp.path(), &text);
    assert!(!holds(&copy, &place(20)), "it moved");
    text[21] = "        [HttpPost(\"/refunds\")]  ".into();
    assert!(holds(&with_lines(temp.path(), &text), &place(21)), "an indent is no change");
}

#[test]
fn evidence_has_the_line_with_some_around_it_and_no_secret() {
    let temp = tempfile::tempdir().unwrap();
    let mut text = lines();
    text[18] = "    password = \"kD93hsPq02mZx81LwQ\"".into();
    text[22] = "x".repeat(5000);
    let shown = evidence(None, Some(&with_lines(temp.path(), &text)), &link(Some(place(20))));
    assert_eq!((shown.uses, shown.steps.len()), (None, 1));
    let gives = shown.gives.unwrap();
    assert_eq!((gives.first_line, gives.lines.len(), gives.moved), (15, LINES, false));
    assert!(gives.lines[5].contains("/refunds"));
    assert!(!gives.lines.concat().contains("hsPq02mZx81LwQ"), "{:?}", gives.lines);
    assert!(gives.lines[7].chars().count() <= LONGEST_LINE + 1);

    text.insert(0, "// first".into());
    let copy = with_lines(temp.path(), &text);
    let moved = evidence(None, Some(&copy), &link(Some(place(20)))).gives.unwrap();
    assert_eq!((moved.place.line, moved.moved, moved.place.commit.as_str()), (21, true, "4e1c09b"));

    let gone = CodePlace { digest: digest("something else"), ..place(20) };
    let gone = evidence(None, Some(&copy), &link(Some(gone))).gives.unwrap();
    assert!(gone.moved && gone.lines.is_empty());
    std::fs::write(temp.path().join("src/.env"), "A=1\n").unwrap();
    let secret = CodePlace { path: "src/.env".into(), line: 0, digest: digest("A=1"), ..place(0) };
    assert_eq!(evidence(None, Some(&copy), &link(Some(secret))).gives, None);
    assert_eq!(evidence(None, None, &link(Some(place(20)))).gives, None);
}
