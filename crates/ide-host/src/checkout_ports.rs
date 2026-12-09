//! Each checkout of a repository runs on its own endpoints, so the main checkout and its
//! worktrees can run the same app at once: a linked worktree gets a stable slot (1, 2, …; the
//! main checkout and folders outside Git are 0), and a run started in it gets its framework's
//! port moved by that slot, and its own Docker Compose project, unless its configuration sets
//! them. The main checkout runs exactly as configured.

use ide_run::RunConfig;
use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Slots by repository (its main working tree), each linked worktree at its slot's index - 1.
pub(crate) struct CheckoutSlots {
    file: PathBuf,
    slots: Mutex<Option<BTreeMap<PathBuf, Vec<PathBuf>>>>,
    /// The main working tree of each checkout asked about, so git runs once per checkout.
    mains: Mutex<std::collections::HashMap<PathBuf, Option<PathBuf>>>,
}

impl CheckoutSlots {
    pub(crate) fn new(data_dir: &Path) -> Self {
        Self { file: data_dir.join("checkout-slots.json"), slots: Mutex::new(None), mains: Mutex::default() }
    }

    /// The slot of the checkout at `root`: 0 for a main working tree or a folder outside Git.
    pub(crate) fn slot(&self, root: &Path) -> u16 {
        let main = self.mains.lock().get(root).cloned();
        let main = main.unwrap_or_else(|| {
            let main = ide_vcs::ref_state::main_worktree(root);
            self.mains.lock().insert(root.to_path_buf(), main.clone());
            main
        });
        let Some(main) = main else { return 0 };
        let mut guard = self.slots.lock();
        let slots = guard.get_or_insert_with(|| {
            std::fs::read(&self.file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
        });
        let list = slots.entry(main).or_default();
        if let Some(at) = list.iter().position(|p| p == root) {
            return at as u16 + 1;
        }
        // A removed worktree's slot goes to the next new one.
        let at = match list.iter().position(|p| !p.exists()) {
            Some(free) => {
                list[free] = root.to_path_buf();
                free
            }
            None => {
                list.push(root.to_path_buf());
                list.len() - 1
            }
        };
        if let Ok(bytes) = serde_json::to_vec_pretty(&*slots) {
            let _ = std::fs::create_dir_all(self.file.parent().unwrap_or(Path::new(".")));
            let _ = std::fs::write(&self.file, bytes);
        }
        at as u16 + 1
    }
}

/// The run `config` of the checkout at `root` with slot `slot`, moved onto its own endpoints.
pub(crate) fn apply(config: &mut RunConfig, root: &Path, slot: u16) {
    if slot == 0 {
        return;
    }
    let text = std::iter::once(config.command.as_str())
        .chain(config.args.iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ");
    let set = |config: &RunConfig, key: &str| config.env.contains_key(key) || std::env::var_os(key).is_some();
    if config.kind == "spring-boot" || text.contains("bootRun") || text.contains("spring-boot:run") {
        if !set(config, "SERVER_PORT") {
            config.env.insert("SERVER_PORT".into(), port(8080, slot).to_string());
        }
    } else if config.kind == "flask" || text.contains("flask run") {
        if !set(config, "FLASK_RUN_PORT") {
            config.env.insert("FLASK_RUN_PORT".into(), port(5000, slot).to_string());
        }
    } else if text.contains("runserver") {
        // `manage.py runserver` takes the address as its argument.
        let at = config.args.iter().position(|a| a == "runserver");
        if let Some(at) = at
            && config.args.get(at + 1).is_none_or(|next| next.starts_with('-'))
        {
            config.args.insert(at + 1, format!("127.0.0.1:{}", port(8000, slot)));
        }
    } else if text.contains("uvicorn") || config.kind == "fastapi" {
        if !config.args.iter().any(|a| a == "--port" || a.starts_with("--port=")) {
            config.args.extend(["--port".into(), port(8000, slot).to_string()]);
        }
    } else if (matches!(config.kind.as_str(), "npm" | "node" | "bun" | "deno")
        || ["npm ", "yarn ", "pnpm ", "node ", "bun ", "deno ", "next ", "rails "]
            .iter()
            .any(|t| format!("{text} ").contains(t)))
        && !set(config, "PORT")
    {
        config.env.insert("PORT".into(), port(3000, slot).to_string());
    }
    if (text.contains("docker compose") || text.contains("docker-compose") || config.kind.contains("compose"))
        && !set(config, "COMPOSE_PROJECT_NAME")
    {
        config.env.insert("COMPOSE_PROJECT_NAME".into(), compose_project(root));
    }
}

/// `base` moved by `slot`, or a free port when that one is taken.
fn port(base: u16, slot: u16) -> u16 {
    let wanted = base.saturating_add(slot);
    if std::net::TcpListener::bind(("127.0.0.1", wanted)).is_ok() {
        return wanted;
    }
    std::net::TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map(|a| a.port()).unwrap_or(wanted)
}

/// A Compose project name of the checkout at `root`: its repository's folder and its own,
/// lower case, as Compose accepts.
fn compose_project(root: &Path) -> String {
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let repo = ide_vcs::ref_state::main_worktree(root).map(|m| name(&m)).unwrap_or_default();
    let raw = if repo.is_empty() { name(root) } else { format!("{repo}-{}", name(root)) };
    let clean: String = raw
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    clean.trim_matches('-').to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(kind: &str, command: &str, args: &[&str]) -> RunConfig {
        RunConfig {
            id: "app".into(),
            name: "app".into(),
            kind: kind.into(),
            command: command.into(),
            args: args.iter().map(|a| a.to_string()).collect(),
            cwd: None,
            env: Default::default(),
            detected: false,
            is_test: false,
            debug_adapter: None,
            allow_parallel: false,
            extras: Default::default(),
        }
    }

    #[test]
    fn the_main_checkout_runs_as_configured() {
        let mut c = config("npm", "npm", &["run", "dev"]);
        apply(&mut c, Path::new("/p"), 0);
        assert!(c.env.is_empty());
    }

    #[test]
    fn a_worktree_gets_its_frameworks_port_moved_by_its_slot() {
        let mut node = config("npm", "npm", &["run", "start"]);
        apply(&mut node, Path::new("/p.worktrees/a"), 2);
        let port: u16 = node.env["PORT"].parse().unwrap();
        assert!(port == 3002 || port != 3000, "3002, or a free one when it is taken");

        let mut spring = config("spring-boot", "./gradlew", &["bootRun"]);
        apply(&mut spring, Path::new("/p.worktrees/a"), 1);
        assert!(spring.env.contains_key("SERVER_PORT"));

        let mut django = config("python", "python", &["manage.py", "runserver"]);
        apply(&mut django, Path::new("/p.worktrees/a"), 1);
        assert!(django.args[2].starts_with("127.0.0.1:"));

        let mut own = config("npm", "npm", &["start"]);
        own.env.insert("PORT".into(), "9999".into());
        apply(&mut own, Path::new("/p.worktrees/a"), 1);
        assert_eq!(own.env["PORT"], "9999", "a port the configuration sets stays");
    }

    #[test]
    fn a_worktree_gets_its_own_compose_project() {
        let mut c = config("shell", "docker compose up", &[]);
        apply(&mut c, Path::new("/p.worktrees/Feature A"), 1);
        assert_eq!(c.env["COMPOSE_PROJECT_NAME"], "feature-a");
    }

    #[test]
    fn worktrees_keep_their_slots_and_reuse_a_removed_ones() {
        let tmp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(tmp.path()).unwrap();
        let repo = base.join("repo");
        std::fs::create_dir_all(&repo).unwrap();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git").current_dir(&repo).args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        };
        git(&["init", "-q"]);
        git(&["-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "one"]);
        git(&["worktree", "add", "-q", "--detach", "../a"]);
        git(&["worktree", "add", "-q", "--detach", "../b"]);
        let slots = CheckoutSlots::new(&base.join("data"));
        assert_eq!(slots.slot(&repo), 0);
        assert_eq!(slots.slot(&base.join("a")), 1);
        assert_eq!(slots.slot(&base.join("b")), 2);
        assert_eq!(CheckoutSlots::new(&base.join("data")).slot(&base.join("a")), 1, "kept across restarts");
        git(&["worktree", "remove", "../a"]);
        git(&["worktree", "add", "-q", "--detach", "../c"]);
        assert_eq!(slots.slot(&base.join("c")), 1, "the removed worktree's slot");
    }
}
