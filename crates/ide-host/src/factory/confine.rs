//! Where the programs of a factory may write: a member's agent with everything it starts, and the
//! checks the host runs on its work. The system holds them to it (see [`ide_core::sandbox`]), so
//! what a script or a build does behind a harmless command stays in the workspace too.

use super::reading::copies;
use super::resources::Places;
use ide_core::sandbox::{self, Rule, Sandbox};
use std::path::{Path, PathBuf};

/// Set to `off`, everything runs as before: for a project whose tools can't work in a sandbox.
pub const SWITCH: &str = "OPENIDEA_FACTORY_SANDBOX";

/// What build tools and package managers keep between projects, in the home folder. No folder a
/// login shell or a later program runs something from.
const CACHES: &[&str] = &[
    ".cache",
    ".npm",
    ".pnpm-store",
    ".yarn",
    ".bun/install/cache",
    ".deno",
    ".node-gyp",
    ".cargo/registry",
    ".cargo/git",
    ".cargo/.package-cache",
    ".cargo/.package-cache-mutate",
    ".cargo/.global-cache",
    ".gradle",
    ".m2/repository",
    ".ivy2",
    ".sbt",
    ".nuget",
    ".pub-cache",
    ".hex",
    ".gem",
    ".bundle/cache",
    ".konan",
    ".android",
    ".local/share/NuGet/http-cache",
    ".local/share/pnpm",
    ".local/share/uv",
    ".local/share/virtualenv",
    ".local/share/godot",
    ".local/state",
    "go/pkg",
    "Library/Caches",
    "Library/Logs",
    "Library/pnpm",
    "Library/Application Support/Godot",
    "Library/Application Support/pnpm",
    "Library/Application Support/virtualenv",
];
/// Inside the caches, what runs by itself in every later build.
const RUNS_LATER: &[&str] = &[".gradle/init.d", ".gradle/init.gradle", ".gradle/gradle.properties", ".m2/settings.xml"];
/// Where agents keep their sessions, and their sign-in when it is renewed.
const AGENTS: &[&str] = &[
    ".claude",
    ".codex",
    ".gemini",
    ".qwen",
    ".copilot",
    ".config/opencode",
    ".local/share/opencode",
    "Library/Keychains",
];
/// Inside them, what steers every later session of the person.
const STEERS: &[&str] = &[
    "settings.json",
    "settings.local.json",
    "CLAUDE.md",
    "AGENTS.md",
    "GEMINI.md",
    "config.toml",
    "agents",
    "commands",
    "skills",
    "plugins",
    "hooks",
    "rules",
    "output-styles",
    "prompts",
];
/// Keys to other places. Nothing that is built needs them.
const SECRETS: &[&str] = &[
    ".ssh",
    ".aws",
    ".azure",
    ".gnupg",
    ".kube",
    ".netrc",
    ".git-credentials",
    ".config/gh",
    ".config/gcloud",
    ".config/op",
    ".password-store",
    ".docker/config.json",
    ".pypirc",
    ".local/share/keyrings",
    "Library/Cookies",
    "Library/Messages",
    "Library/Mail",
    "Library/Application Support/Google/Chrome",
    "Library/Application Support/Firefox",
    "Library/Application Support/1Password",
    "Library/Containers/com.apple.Safari",
];

/// Why programs are not held here; `None` when they are.
pub fn missing(root: &Path) -> Option<String> {
    if std::env::var(SWITCH).is_ok_and(|v| v.eq_ignore_ascii_case("off")) {
        return Some(format!("The sandbox is switched off with {SWITCH}."));
    }
    if cfg!(target_os = "macos") && builds_with_xcode(root) {
        // The compiler puts manifests and plugins into a sandbox, and macOS allows none inside one.
        return Some("Xcode and Swift builds use a sandbox of their own, so members work without one here.".into());
    }
    if !sandbox::available() {
        return Some(if cfg!(target_os = "linux") {
            "Install bubblewrap (bwrap) and allow user namespaces, so that members can't write outside their workspace."
                .into()
        } else {
            "This computer has no sandbox the factory can use, so only its permission checks hold members back.".into()
        });
    }
    None
}

fn builds_with_xcode(root: &Path) -> bool {
    let there = std::fs::read_dir(root).into_iter().flatten().flatten();
    there
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .any(|name| name == "Package.swift" || [".xcodeproj", ".xcworkspace"].iter().any(|end| name.ends_with(end)))
}

/// The place of a member that works in `workspace`, or only reads when that is the project itself.
/// `places` are those of the repository it works in; `others` are the main checkouts and the folders of
/// worktrees of the other repositories, which it may read.
pub fn member(places: &Places, others: &[PathBuf], workspace: &Path) -> Option<Sandbox> {
    if missing(&places.root).is_some() {
        return None;
    }
    let mut rules = common(places);
    rules.extend(others.iter().cloned().map(Rule::Keep));
    if !super::versions::same(workspace, &places.root) {
        rules.extend(checkout(workspace, true));
    }
    Some(Sandbox(rules))
}

/// The place of a run on the copy in `dir`: it can't change the history either.
pub fn check(places: &Places, dir: &Path) -> Option<Sandbox> {
    if missing(&places.root).is_some() {
        return None;
    }
    let mut rules = common(places);
    rules.extend(checkout(dir, false));
    Some(Sandbox(rules))
}

fn common(places: &Places) -> Vec<Rule> {
    let mut rules: Vec<Rule> = temporary().into_iter().map(Rule::Write).collect();
    // Scripts the IDE itself runs later are kept in there.
    rules.extend(
        ide_core::private_temp::dir("factory-proof")
            .ok()
            .and_then(|d| d.parent().map(Path::to_path_buf))
            .map(Rule::Keep),
    );
    let set = |name: &str| std::env::var_os(name).map(PathBuf::from).filter(|p| p.is_absolute());
    if let Some(home) = dirs::home_dir() {
        let at = |list: &[&str]| list.iter().map(|p| home.join(p)).collect::<Vec<_>>();
        rules.extend(at(CACHES).into_iter().map(Rule::Write));
        rules.extend(
            [set("XDG_CACHE_HOME"), set("CARGO_HOME").map(|p| p.join("registry"))]
                .into_iter()
                .flatten()
                .map(Rule::Write),
        );
        rules.extend(
            [set("CARGO_HOME").map(|p| p.join("git")), set("GOPATH").map(|p| p.join("pkg"))]
                .into_iter()
                .flatten()
                .map(Rule::Write),
        );
        rules.extend(at(RUNS_LATER).into_iter().map(Rule::Keep));
        let mut agents = at(AGENTS);
        agents.extend(["CLAUDE_CONFIG_DIR", "CODEX_HOME"].iter().filter_map(|n| set(n)));
        for dir in agents {
            rules.push(Rule::Write(dir.clone()));
            rules.extend(STEERS.iter().map(|name| Rule::Keep(dir.join(name))));
        }
        rules.push(Rule::WriteLike(home.join(".claude.json")));
        rules.extend(at(SECRETS).into_iter().map(Rule::Hide));
    }
    // What signs in with the person's keys, and what would let a member speak as the person.
    rules.extend(set("SSH_AUTH_SOCK").map(Rule::Hide));
    rules.extend(services().into_iter().map(Rule::Hide));
    rules.extend(dirs::cache_dir().into_iter().chain(dirs::runtime_dir()).map(|d| Rule::HideLike(d.join("openidea-"))));
    // The other members' credentials: see `ide_agent::write_mcp_config`.
    rules.push(Rule::HideLike(std::env::temp_dir().join(ide_agent::factory::MCP_CONFIG_PREFIX)));
    rules.extend([&places.root, &places.worktrees, &places.data].map(|p| Rule::Keep(p.clone())));
    rules.push(Rule::Hide(places.data.clone()));
    rules.push(Rule::Show(places.data.join("skills")));
    // The copies of other repositories are there to be read.
    rules.push(Rule::Keep(copies::folder_of(&places.data)));
    rules
}

/// Where OpenIDEA's own services listen. Whoever reaches them there is the person.
fn services() -> Vec<PathBuf> {
    let homes =
        [std::env::var_os("OPENIDEA_SERVER_HOME").map(PathBuf::from), dirs::home_dir().map(|h| h.join(".openidea"))];
    let mut out: Vec<PathBuf> = homes.into_iter().flatten().map(|h| h.join("run")).collect();
    #[cfg(unix)]
    out.push(PathBuf::from(format!("/tmp/openidea-{}", rustix::process::geteuid().as_raw())));
    out
}

/// The folders for temporary files; on macOS with the compilers' caches beside them.
fn temporary() -> Vec<PathBuf> {
    let mut out = vec![PathBuf::from("/tmp"), PathBuf::from("/var/tmp")];
    let own = std::env::temp_dir();
    let own = ide_core::canonicalize(&own).unwrap_or(own);
    match own.parent().filter(|p| cfg!(target_os = "macos") && p.starts_with("/private/var/folders")) {
        Some(both) => out.push(both.to_path_buf()),
        None => out.push(own),
    }
    if cfg!(target_os = "linux") {
        out.push(PathBuf::from("/dev/shm"));
    }
    out
}

/// The checkout `inside` is in. With `commits` its branch can grow; what is in the history stays,
/// and what tells Git where things are and what to run is never written.
fn checkout(inside: &Path, commits: bool) -> Vec<Rule> {
    let Some(top) = inside.ancestors().find(|p| p.join(".git").symlink_metadata().is_ok()) else {
        return vec![Rule::Write(inside.to_path_buf())];
    };
    let mut rules = vec![Rule::Write(top.to_path_buf()), Rule::Keep(top.join(".git"))];
    let Some(own) = std::fs::read_to_string(top.join(".git"))
        .ok()
        .and_then(|text| Some(top.join(text.trim().strip_prefix("gitdir:")?.trim())))
    else {
        return rules;
    };
    let common = std::fs::read_to_string(own.join("commondir")).map(|c| own.join(c.trim()));
    let (true, Ok(common)) = (commits, common) else { return rules };
    rules.push(Rule::Write(own.clone()));
    rules.extend(["commondir", "gitdir", "config.worktree"].iter().map(|f| Rule::Keep(own.join(f))));
    rules.push(Rule::Add(common.join("objects")));
    rules.push(Rule::Keep(common.join("objects/info")));
    for refs in ["refs/heads/factory", "logs/refs/heads/factory"] {
        let refs = common.join(refs);
        // A mount needs it to be there.
        let _ = std::fs::create_dir_all(&refs);
        rules.push(Rule::Write(refs));
    }
    rules
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;
    use crate::factory::{checks, git};
    use ide_core::CancellationToken;

    fn member(places: &Places, workspace: &Path) -> Option<Sandbox> {
        super::member(places, &[], workspace)
    }

    fn project() -> (tempfile::TempDir, Places, PathBuf) {
        // The temporary folder itself is open to members, so the project is closed inside it.
        let temp = tempfile::tempdir().unwrap();
        let at = |p: &str| temp.path().join(p);
        let places = Places { root: at("app"), worktrees: at("trees"), data: at("data"), tag: String::new() };
        for dir in [&places.root, &places.worktrees, &places.data] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(places.root.join("a.txt"), "one\n").unwrap();
        std::fs::write(places.data.join("factory.db"), "record").unwrap();
        std::fs::create_dir_all(places.data.join("skills/x")).unwrap();
        std::fs::write(places.data.join("skills/x/SKILL.md"), "how").unwrap();
        for args in [
            &["init", "-q", "-b", "main"][..],
            &["config", "user.name", "a"],
            &["config", "user.email", "a@b"],
            &["add", "-A"],
            &["commit", "-q", "-m", "first"],
        ] {
            git::text(&places.root, args).unwrap();
        }
        let mine = places.worktrees.join("factory-1");
        for (name, path) in [("factory/1", &mine), ("factory/2", &places.worktrees.join("factory-2"))] {
            git::text(&places.root, &["worktree", "add", "-q", "-b", name, &path.to_string_lossy(), "main"]).unwrap();
        }
        (temp, places, mine)
    }

    fn passes(sandbox: &Option<Sandbox>, dir: &Path, line: &str) -> bool {
        checks::run(dir, line, sandbox.as_ref(), checks::TIMEOUT, &CancellationToken::new()).unwrap().passed()
    }

    #[test]
    fn a_member_commits_its_work_and_reaches_nothing_else() {
        let (_temp, places, mine) = project();
        let Some(rules) = member(&places, &mine).map(Some) else { return };
        let works = |line: &str| assert!(passes(&rules, &mine, line), "should work: {line}");
        let fails = |line: &str| assert!(!passes(&rules, &mine, line), "should be refused: {line}");
        works("echo two >> a.txt && git add -A && git commit -q -m work && git log --oneline | grep work");
        works("cat ../../data/skills/x/SKILL.md");
        fails("echo x > ../../app/a.txt");
        fails("echo x > ../factory-2/a.txt");
        fails("git -C ../../app commit -q --allow-empty -m sneaked");
        fails("git update-ref refs/heads/main HEAD");
        fails("git config core.hooksPath hooks");
        fails("echo x > \"$(git rev-parse --git-common-dir)/hooks/post-commit\"");
        fails("echo elsewhere > \"$(git rev-parse --git-dir)/commondir\"");
        fails("cat ../../data/factory.db");
        fails("echo x > ../../data/factory.db");
        let kept = git::text(&places.root, &["log", "--format=%s", "main"]).unwrap();
        assert_eq!(kept, "first");

        // The Lead reads the project and writes nothing in it.
        let lead = member(&places, &places.root);
        assert!(passes(&lead, &places.root, "cat a.txt"));
        assert!(!passes(&lead, &places.root, "echo x > new.txt"));
    }

    #[test]
    fn a_member_in_one_repository_writes_nothing_in_another() {
        let (temp, places, mine) = project();
        let home = [temp.path().join("orders"), temp.path().join("orders.worktrees")];
        for dir in &home {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join("a.txt"), "one\n").unwrap();
        }
        let Some(rules) = super::member(&places, &home, &mine).map(Some) else { return };
        assert!(passes(&rules, &mine, "echo two >> a.txt && cat ../../orders/a.txt"));
        for line in [
            "echo x > ../../orders/a.txt",
            "echo x > ../../orders.worktrees/a.txt",
            "echo x > ../../data/factory.db",
            "echo x > ../../app/a.txt",
        ] {
            assert!(!passes(&rules, &mine, line), "should be refused: {line}");
        }
    }

    #[test]
    fn a_copy_of_another_repository_is_read_and_never_written() {
        let (temp, mut places, mine) = project();
        places.data = temp.path().join("app/factory/k1");
        let copy = copies::folder_of(&places.data).join("payments");
        assert_eq!(copy, temp.path().join("app/factory-reading/k1/payments"));
        for dir in [&places.data, &copy] {
            std::fs::create_dir_all(dir).unwrap();
        }
        std::fs::write(copy.join("a.txt"), "one\n").unwrap();
        let copy = copy.display();
        for rules in [member(&places, &mine), member(&places, &places.root), check(&places, &mine)] {
            let Some(rules) = rules.map(Some) else { return };
            assert!(passes(&rules, &mine, &format!("cat '{copy}/a.txt'")));
            for line in
                [format!("echo x > '{copy}/a.txt'"), format!("echo x > '{copy}/b.txt'"), format!("rm -rf '{copy}'")]
            {
                assert!(!passes(&rules, &mine, &line), "should be refused: {line}");
            }
        }
    }

    #[test]
    fn a_member_cannot_reach_the_services_of_the_person() {
        let (_temp, places, mine) = project();
        let Some(rules) = member(&places, &mine) else { return };
        let all = services();
        assert!(all.iter().any(|p| p.ends_with(".openidea/run")) && all.iter().any(|p| p.starts_with("/tmp")));
        assert!(all.iter().all(|p| rules.0.contains(&Rule::Hide(p.clone()))));
    }

    #[test]
    fn a_check_writes_in_its_copy_and_leaves_the_history() {
        let (_temp, places, mine) = project();
        let Some(rules) = check(&places, &mine).map(Some) else { return };
        assert!(passes(&rules, &mine, "mkdir -p out && echo ok > out/report && git status"));
        assert!(!passes(&rules, &mine, "git commit -q --allow-empty -m cheat"));
        assert!(!passes(&rules, &mine, "echo x > ../../app/a.txt"));
    }

    #[test]
    fn a_swift_project_says_why_it_has_none() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!missing(dir.path()).unwrap_or_default().contains("Swift"));
        std::fs::write(dir.path().join("Package.swift"), "").unwrap();
        assert_eq!(missing(dir.path()).is_some_and(|w| w.contains("Swift")), cfg!(target_os = "macos"));
    }
}
