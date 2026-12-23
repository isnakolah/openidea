//! A repository for a project that has none: which files its first commit would have, and making it.

use super::*;
use ide_factory::{FirstCommitFile, GitState, secrets};
use std::collections::BTreeSet;

/// A folder with more files than this has something in it that is no source.
const MOST: usize = 50_000;
/// A file that is longer is not looked through for passwords.
const MOST_READ: u64 = 1 << 20;
const BUILT: &str = "Made by a build";
const SECRET: &str = "It may hold secrets";
const FOUND_SECRET: &str = "Something in it looks like a password or a key";
const OWN: &str = "A repository of its own";
const ENDINGS: [&str; 3] = [".csproj", ".fsproj", ".vbproj"];

/// What a first commit would have.
#[derive(Default)]
struct Plan {
    /// Every file that goes in, relative to the project, with `/`.
    files: BTreeSet<String>,
    /// Files and folders that stay out, and why.
    left: Vec<Left>,
}

struct Left {
    path: String,
    folder: bool,
    why: &'static str,
}

/// The files a first commit would have, the folders as one each; empty when there is a commit.
pub(crate) async fn first_commit(host: &Arc<Host>, window: &str) -> IdeResult<Vec<FirstCommitFile>> {
    let paths = host.factory.paths(host, window)?;
    host.blocking(move || {
        if git::commit_of(&paths.root, "HEAD").is_ok_and(|commit| commit.is_some()) {
            return Ok(Vec::new());
        }
        Ok(rows(&planned(&paths.root, true, &CancellationToken::new())?))
    })
    .await
}

/// Makes the repository and its first commit of `files`, or changes nothing.
pub(crate) async fn create(host: &Arc<Host>, window: &str, files: Vec<String>, message: String) -> IdeResult<()> {
    let project = host.project(window)?;
    let paths = host.factory.paths(host, window)?;
    let open = host.factory.discovery().open(&paths)?;
    let (root, window_project) = (paths.root.clone(), project.clone());
    host.blocking(move || {
        create_at(&root, &files, &message)?;
        // The rest of the window sees the repository too.
        window_project.refresh_repositories();
        Ok(())
    })
    .await?;
    if open.unaccepted().is_ok() {
        open.change(|r, rules| {
            r.facts().git = GitState::Ready;
            for id in [source::COMMITS, source::WORKTREES] {
                // There was nothing to read, and now there is.
                if let Some(s) = r.source(id).filter(|s| s.state == SourceState::Skipped && s.detail != LEFT_OUT) {
                    s.state = SourceState::Waiting;
                    s.detail = String::new();
                }
            }
            r.conclude(rules);
            Ok(())
        })?;
    }
    told(&project.sink);
    Ok(())
}

/// How many files a first commit would have, and the names of what it leaves out. Opens no file.
pub(super) fn counted(root: &Path, cancel: &CancellationToken) -> IdeResult<(u32, Vec<String>)> {
    let plan = planned(root, false, cancel)?;
    let mut left: Vec<String> = Vec::new();
    for l in &plan.left {
        let name = l.path.rsplit('/').next().unwrap_or(&l.path);
        if !left.iter().any(|known| known == name) {
            left.push(name.to_owned());
        }
    }
    Ok((plan.files.len() as u32, left))
}

/// Whether a build or a package manager made the folder `dir`, by its name and what stands beside it.
fn made_by_build(dir: &Path) -> bool {
    let Some(name) = dir.file_name().map(|n| n.to_string_lossy()) else { return false };
    let beside = |names: &[&str]| dir.parent().is_some_and(|p| names.iter().any(|n| p.join(n).is_file()));
    match name.as_ref() {
        "node_modules" | "__pycache__" | ".venv" | ".pytest_cache" | ".gradle" | ".dart_tool" | ".godot" | ".vs"
        | "TestResults" => true,
        "venv" => dir.join("pyvenv.cfg").is_file(),
        "bin" | "obj" => {
            let all = dir.parent().and_then(|p| std::fs::read_dir(p).ok()).into_iter().flatten().flatten();
            all.into_iter().any(|e| ENDINGS.iter().any(|end| e.file_name().to_string_lossy().ends_with(end)))
        }
        "target" => beside(&["Cargo.toml", "pom.xml"]),
        "dist" | "coverage" => beside(&["package.json"]),
        "build" => beside(&["package.json", "build.gradle", "build.gradle.kts", "pubspec.yaml"]),
        "vendor" => beside(&["composer.json"]),
        ".build" => beside(&["Package.swift"]),
        _ => false,
    }
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    let parts = path.strip_prefix(root).ok()?.components().map(|c| c.as_os_str().to_str());
    Some(parts.collect::<Option<Vec<_>>>()?.join("/"))
}

/// Walks the folder the way Git would. `read`: also looks into the files for passwords.
fn planned(root: &Path, read: bool, cancel: &CancellationToken) -> IdeResult<Plan> {
    let left: Arc<Mutex<Vec<Left>>> = Arc::default();
    let (seen, top) = (left.clone(), root.to_path_buf());
    let walk = ignore::WalkBuilder::new(root)
        .hidden(false)
        .parents(false)
        .ignore(false)
        .require_git(false)
        .filter_entry(move |e| {
            if e.depth() == 0 || !e.file_type().is_some_and(|t| t.is_dir()) {
                return true;
            }
            let name = e.file_name();
            if name == ".git" || name == ide_core::project_dir::DIR {
                return false;
            }
            let why = match () {
                () if e.path().join(".git").exists() => OWN,
                () if made_by_build(e.path()) => BUILT,
                () => return true,
            };
            if let Some(path) = relative(&top, e.path()) {
                seen.lock().push(Left { path, folder: true, why });
            }
            false
        })
        .build();
    let mut plan = Plan::default();
    for entry in walk {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let entry = entry.map_err(|e| IdeError::unavailable(format!("The folder could not be read: {e}")))?;
        let Some(kind) = entry.file_type().filter(|t| t.is_file() || t.is_symlink()) else { continue };
        let name = entry.file_name().to_string_lossy();
        // `.git` is a file in a checkout of its own.
        if matches!(name.as_ref(), ".git" | ".DS_Store" | "Thumbs.db") {
            continue;
        }
        let path = relative(root, entry.path())
            .ok_or_else(|| IdeError::unavailable(format!("{name} has a name Git can't take from here")))?;
        let why = if secrets::by_name(&path) {
            Some(SECRET)
        } else if read && kind.is_file() && holds_secret(entry.path(), &path) {
            Some(FOUND_SECRET)
        } else {
            None
        };
        match why {
            Some(why) => plan.left.push(Left { path, folder: false, why }),
            None => {
                plan.files.insert(path);
            }
        }
        if plan.files.len() > MOST {
            return Err(IdeError::unavailable(format!(
                "There are more than {MOST} files here. Leave out what is no source with a .gitignore first"
            )));
        }
    }
    plan.left.append(&mut left.lock());
    plan.left.sort_by(|a, b| (!a.folder, &a.path).cmp(&(!b.folder, &b.path)));
    Ok(plan)
}

fn holds_secret(at: &Path, path: &str) -> bool {
    if !std::fs::metadata(at).is_ok_and(|m| m.len() <= MOST_READ) {
        return false;
    }
    let bytes = std::fs::read(at).unwrap_or_default();
    // A picture has no lines.
    !bytes.contains(&0) && !secrets::scan(path, &String::from_utf8_lossy(&bytes)).is_empty()
}

fn rows(plan: &Plan) -> Vec<FirstCommitFile> {
    let mut top: BTreeSet<(bool, &str)> = BTreeSet::new();
    for file in &plan.files {
        top.insert(match file.split_once('/') {
            Some((folder, _)) => (false, folder),
            None => (true, file),
        });
    }
    let wanted = top.into_iter().map(|(file, path)| FirstCommitFile {
        path: path.to_owned(),
        folder: !file,
        wanted: true,
        why: None,
    });
    let left = plan.left.iter().map(|l| FirstCommitFile {
        path: l.path.clone(),
        folder: l.folder,
        wanted: false,
        why: Some(l.why.to_owned()),
    });
    wanted.chain(left).collect()
}

/// The files behind the rows the person chose. One that stays out goes in only when it was chosen
/// itself.
fn chosen(root: &Path, plan: &Plan, rows: &[String]) -> IdeResult<BTreeSet<String>> {
    let mut out = BTreeSet::new();
    for row in rows {
        let row = row.trim_end_matches('/');
        if let Some(left) = plan.left.iter().find(|l| l.path == row) {
            if left.why == OWN {
                return Err(IdeError::invalid(format!(
                    "{row} is a repository of its own, so it can't be part of this one"
                )));
            }
            if left.folder {
                out.extend(everything_in(root, row)?);
            } else {
                out.insert(row.to_owned());
            }
            continue;
        }
        let inside = format!("{row}/");
        let before = out.len();
        out.extend(plan.files.iter().filter(|f| *f == row || f.starts_with(&inside)).cloned());
        if out.len() == before && !out.iter().any(|f| f == row || f.starts_with(&inside)) {
            return Err(IdeError::not_found(format!("{row} is not there any more. Choose the files again")));
        }
    }
    Ok(out)
}

/// The files of a folder that a build made and the person wants all the same.
fn everything_in(root: &Path, folder: &str) -> IdeResult<Vec<String>> {
    let mut out = Vec::new();
    for entry in ignore::WalkBuilder::new(root.join(folder)).standard_filters(false).build() {
        let entry = entry.map_err(|e| IdeError::unavailable(format!("{folder} could not be read: {e}")))?;
        let is_file = entry.file_type().is_some_and(|t| t.is_file() || t.is_symlink());
        out.extend(relative(root, entry.path()).filter(|path| is_file && !secrets::by_name(path)));
    }
    Ok(out)
}

/// What Git should never take, for what the project is made with.
fn ignored(root: &Path, files: &BTreeSet<String>) -> String {
    let named = |name: &str| files.iter().any(|f| f.rsplit('/').next() == Some(name));
    let ends = |ends: &[&str]| files.iter().any(|f| ends.iter().any(|end| f.ends_with(end)));
    let mut lines: Vec<&str> = Vec::new();
    let mut add = |uses: bool, new: &[&'static str]| {
        if uses {
            lines.extend(new);
        }
    };
    add(ends(&ENDINGS), &["bin/", "obj/", ".vs/", "TestResults/", "*.user"]);
    add(named("package.json"), &["node_modules/", "dist/", "coverage/"]);
    add(named("Cargo.toml") || named("pom.xml"), &["target/"]);
    add(ends(&[".py"]), &["__pycache__/", ".venv/", "venv/", ".pytest_cache/"]);
    add(named("build.gradle") || named("build.gradle.kts"), &[".gradle/", "build/"]);
    add(named("Package.swift"), &[".build/"]);
    add(named("pubspec.yaml"), &[".dart_tool/", "build/"]);
    add(named("composer.json"), &["vendor/"]);
    add(root.join("project.godot").is_file(), &[".godot/"]);
    add(true, &[".env*", "!.env.example", "!.env.sample", "!.env.template", ".DS_Store"]);
    // A folder of the person's own that is called like one a build makes.
    let mut kept: BTreeSet<String> = BTreeSet::new();
    for file in files {
        for (at, _) in file.match_indices('/') {
            let folder = &file[..=at];
            let name = folder[..at].rfind('/').map_or(folder, |i| &folder[i + 1..]);
            if lines.contains(&name) {
                kept.insert(format!("!/{folder}"));
            }
        }
    }
    let mut out = String::new();
    for (i, line) in lines.iter().enumerate() {
        if !lines[..i].contains(line) {
            out.push_str(line);
            out.push('\n');
        }
    }
    for line in kept {
        out.push_str(&line);
        out.push('\n');
    }
    out
}

fn create_at(root: &Path, rows: &[String], message: &str) -> IdeResult<()> {
    let message = message.trim();
    if message.is_empty() {
        return Err(IdeError::invalid("Write a message for the first commit"));
    }
    let is_new = ide_vcs::Repo::discover(root)?.is_none();
    if !is_new && git::commit_of(root, "HEAD")?.is_some() {
        return Err(IdeError::new(ErrorKind::OutOfSync, "The project has a commit already"));
    }
    let plan = planned(root, true, &CancellationToken::new())?;
    let mut files = chosen(root, &plan, rows)?;
    if files.is_empty() {
        return Err(IdeError::invalid("Choose at least one file"));
    }
    let own = root.join(".git");
    if is_new && own.symlink_metadata().is_ok() {
        return Err(IdeError::unavailable("There is a .git here that is no repository. Look at it first"));
    }
    let ignore = root.join(".gitignore");
    let writes_ignore = ignore.symlink_metadata().is_err();
    let made = (|| {
        if is_new {
            ide_vcs::init(root)?;
        }
        if writes_ignore {
            std::fs::write(&ignore, ignored(root, &plan.files))?;
            files.insert(".gitignore".into());
        }
        commit(root, &files, message)
    })();
    if made.is_err() {
        // Only what was made just now.
        let undo = |done: std::io::Result<()>| {
            if let Err(e) = done
                && e.kind() != std::io::ErrorKind::NotFound
            {
                tracing::warn!("undoing the new repository: {e}");
            }
        };
        if writes_ignore {
            undo(std::fs::remove_file(&ignore));
        }
        if is_new {
            undo(std::fs::remove_dir_all(&own));
        }
    }
    made
}

/// The first commit, with an index of its own: until it is there, nothing of the repository changes.
fn commit(root: &Path, files: &BTreeSet<String>, message: &str) -> IdeResult<()> {
    let folder = PathBuf::from(git::text(root, &["rev-parse", "--absolute-git-dir"])?);
    let index = folder.join("openidea-first-commit");
    let made = (|| {
        let list = git::listed(files.iter().map(String::as_str));
        let add = ["--literal-pathspecs", "add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"];
        git::bytes(root, &add, Some(&index), Some(&list))?;
        let tree = git::bytes(root, &["write-tree"], Some(&index), None)?;
        let tree = String::from_utf8_lossy(&tree).trim().to_owned();
        let identity = git::identity(root)?;
        let mut args: Vec<&str> = identity.iter().map(String::as_str).collect();
        args.extend(["commit-tree", &tree, "-m", message]);
        let commit = git::text(root, &args)?;
        // Only when nobody else made one meanwhile.
        git::text(root, &["update-ref", "-m", "commit (initial)", "HEAD", &commit, ""])
    })();
    let _ = std::fs::remove_file(&index);
    made?;
    // The commit is made: without this the files only look changed until Git looks again.
    if let Err(e) = git::text(root, &["read-tree", "HEAD"]) {
        tracing::warn!("the index after the first commit: {}", e.message);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in [
            ("orders.sln", ""),
            ("src/Orders/Orders.csproj", "<Project/>"),
            ("src/Orders/Refunds.cs", "class Refunds {}\n"),
            ("src/Orders/bin/Debug/Orders.dll", "x"),
            ("src/Orders/obj/project.assets.json", "{}"),
            ("bin/start.sh", "echo start\n"),
            (".env", "PORT=8080\n"),
            ("README.md", "# Orders\n"),
        ] {
            write(dir.path(), path, text);
        }
        dir
    }

    fn write(root: &Path, path: &str, text: &str) {
        let at = root.join(path);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    }

    fn listed(root: &Path) -> Vec<(String, bool, Option<String>)> {
        let plan = planned(root, true, &CancellationToken::new()).unwrap();
        rows(&plan).into_iter().map(|r| (r.path, r.wanted, r.why)).collect()
    }

    fn committed(root: &Path) -> Vec<String> {
        let all = git::text(root, &["ls-tree", "-r", "--name-only", "HEAD"]).unwrap();
        all.lines().map(str::to_owned).collect()
    }

    #[test]
    fn what_is_built_and_what_is_secret_stays_out() {
        let dir = folder();
        let key = format!("var key = \"AKIA{}\";\n", "QX7TN2ZV5WJ8KD4R");
        write(dir.path(), "src/Orders/Mail.cs", &key);
        let out = |path: &str, why: &str| (path.to_owned(), false, Some(why.to_owned()));
        let goes = |path: &str| (path.to_owned(), true, None);
        assert_eq!(
            listed(dir.path()),
            [
                goes("bin"),
                goes("src"),
                goes("README.md"),
                goes("orders.sln"),
                out("src/Orders/bin", BUILT),
                out("src/Orders/obj", BUILT),
                out(".env", SECRET),
                out("src/Orders/Mail.cs", FOUND_SECRET),
            ]
        );
        let (count, left) = counted(dir.path(), &CancellationToken::new()).unwrap();
        // It opens no file, so it counts the one with the password.
        assert_eq!((count, left), (6, vec!["bin".to_owned(), "obj".to_owned(), ".env".to_owned()]));
    }

    #[test]
    fn the_first_commit_has_what_was_chosen() {
        let dir = folder();
        let root = dir.path();
        create_at(root, &["src".into(), "orders.sln".into()], "Begin").unwrap();
        assert_eq!(committed(root), [".gitignore", "orders.sln", "src/Orders/Orders.csproj", "src/Orders/Refunds.cs"]);
        assert_eq!(std::fs::read_to_string(root.join(".env")).unwrap(), "PORT=8080\n");
        assert_eq!(git::text(root, &["log", "-1", "--format=%s"]).unwrap(), "Begin");
        // What was not chosen is still there, and what is ignored is not offered.
        assert_eq!(git::text(root, &["status", "--porcelain"]).unwrap(), "?? README.md\n?? bin/");
        assert!(std::fs::read_to_string(root.join(".gitignore")).unwrap().starts_with("bin/\nobj/\n"));
        let again = create_at(root, &["README.md".into()], "Again").unwrap_err();
        assert_eq!(again.kind, ErrorKind::OutOfSync);
    }

    #[test]
    fn a_failure_leaves_no_trace() {
        let dir = folder();
        let root = dir.path();
        for (files, message) in
            [(vec![], "Begin"), (vec!["src"], "  "), (vec!["gone.txt"], "Begin"), (vec!["../x"], "Begin")]
        {
            let files: Vec<String> = files.into_iter().map(str::to_owned).collect();
            assert!(create_at(root, &files, message).is_err());
            assert!(!root.join(".git").exists() && !root.join(".gitignore").exists());
        }
        // Git itself fails: there is a repository without a commit, and its HEAD can't be written.
        ide_vcs::init(root).unwrap();
        std::fs::remove_dir_all(root.join(".git/refs/heads")).unwrap();
        std::fs::write(root.join(".git/refs/heads"), "not a folder").unwrap();
        assert!(create_at(root, &["src".into()], "Begin").is_err());
        assert!(root.join(".git").is_dir(), "it was there before");
        assert!(!root.join(".gitignore").exists() && !root.join(".git/openidea-first-commit").exists());
    }

    #[test]
    fn the_persons_own_ignore_file_and_repositories_stay() {
        let dir = folder();
        let root = dir.path();
        write(root, ".gitignore", "README.md\n");
        write(root, "web/.git/HEAD", "ref: refs/heads/main\n");
        write(root, "web/index.html", "");
        assert!(listed(root).contains(&("web".into(), false, Some(OWN.into()))));
        assert!(!listed(root).iter().any(|(path, ..)| path == "README.md"));
        assert!(create_at(root, &["web".into()], "Begin").is_err());
        create_at(root, &["orders.sln".into(), ".gitignore".into()], "Begin").unwrap();
        assert_eq!(committed(root), [".gitignore", "orders.sln"]);
        assert_eq!(std::fs::read_to_string(root.join(".gitignore")).unwrap(), "README.md\n");
    }
}
