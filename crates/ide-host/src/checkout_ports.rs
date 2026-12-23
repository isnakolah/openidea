//! Each checkout of a repository runs on its own endpoints, so the main checkout and its
//! worktrees can run the same app at once: a linked worktree gets a stable slot (1, 2, …; the
//! main checkout and folders outside Git are 0), and a run started in it gets its framework's
//! port moved by that slot, and its own Docker Compose project, unless its configuration sets
//! them. The main checkout runs exactly as configured. A run's checkout is the one it runs in,
//! which need not be the one its window shows.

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
    if let Some(served) = Aspnet::of(config, root) {
        served.shift(config, slot);
    } else if let Some(vite) = Vite::of(config, root) {
        vite.shift(config, slot);
    } else if config.kind == "spring-boot" || text.contains("bootRun") || text.contains("spring-boot:run") {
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

/// The port `config` says it serves on when it runs for the checkout at `root`; `None` when only
/// the process can tell.
pub(crate) fn declared(config: &RunConfig, root: &Path) -> Option<u16> {
    if let Some(served) = Aspnet::of(config, root) {
        return url_port(served.urls.split(';').next()?).map(|(port, _)| port);
    }
    if let Some(vite) = Vite::of(config, root) {
        return vite.own;
    }
    let args = &config.args;
    let env = |key: &str| config.env.get(key).and_then(|v| v.parse().ok());
    let runs = |words: [&str; 2]| args.windows(2).any(|w| w == words);
    match config.kind.as_str() {
        "spring-boot" => env("SERVER_PORT"),
        "fastapi" => option(args, "--port").and_then(|p| p.parse().ok()),
        _ if stem(&config.command) == "uvicorn" || runs(["-m", "uvicorn"]) => {
            option(args, "--port").and_then(|p| p.parse().ok())
        }
        "flask" => option(args, "--port").and_then(|p| p.parse().ok()).or_else(|| env("FLASK_RUN_PORT")),
        _ => {
            let at = args.iter().position(|a| a == "runserver")?;
            let address = args.get(at + 1).filter(|a| !a.starts_with('-'))?;
            address.rsplit(':').next()?.parse().ok()
        }
    }
}

/// The value of `name` in `args`: `--port 80` or `--port=80`.
fn option<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.iter().enumerate().find_map(|(at, arg)| {
        if arg == name {
            return args.get(at + 1).map(String::as_str);
        }
        arg.strip_prefix(name)?.strip_prefix('=')
    })
}

/// The program `command` names, without its folder and extension.
fn stem(command: &str) -> String {
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command).to_ascii_lowercase();
    [".exe", ".cmd", ".bat"].iter().find_map(|e| name.strip_suffix(e)).map(str::to_owned).unwrap_or(name)
}

fn folder(config: &RunConfig, root: &Path) -> PathBuf {
    root.join(config.cwd.as_deref().unwrap_or(Path::new("")))
}

/// The port of `http://localhost:5000/` and where its digits are.
fn url_port(url: &str) -> Option<(u16, std::ops::Range<usize>)> {
    let host = url.find("://")? + 3;
    let end = url[host..].find('/').map_or(url.len(), |at| host + at);
    let digits = host + url[host..end].rfind(':')? + 1;
    Some((url[digits..end].parse().ok()?, digits..end))
}

/// An ASP.NET Core app started with `dotnet run` or `dotnet watch`, and the addresses it is told
/// to serve.
struct Aspnet {
    urls: String,
    /// The configuration itself names them, not its launch profile or the default.
    own: bool,
    /// `dotnet run` applies the launch profile, whose addresses win over the environment's.
    by_profile: bool,
}

const URLS: &str = "ASPNETCORE_URLS";

impl Aspnet {
    fn of(config: &RunConfig, root: &Path) -> Option<Self> {
        let args = &config.args;
        let run = stem(&config.command) == "dotnet"
            && matches!(args.first().map(String::as_str), Some("run" | "watch"))
            && !(args[0] == "watch" && args.iter().any(|a| a == "test"));
        if !run {
            return None;
        }
        if let Some(urls) = option(args, "--urls") {
            return Some(Self { urls: urls.to_owned(), own: true, by_profile: false });
        }
        let dir = folder(config, root);
        let named = option(args, "--project").or_else(|| config.extras.params.get("project").map(String::as_str));
        let file = match named.map(|p| dir.join(p)) {
            Some(path) if path.is_dir() => project_in(&path)?,
            // Detected configurations name it relative to the project, not to their folder.
            Some(path) if !path.is_file() => root.join(named?),
            Some(path) => path,
            None => project_in(&dir)?,
        };
        let project = ide_run::dotnet::parse_project_file(&file, root)?;
        if !project.web {
            return None;
        }
        let settings = file.parent()?.join("Properties/launchSettings.json");
        let settings = std::fs::read_to_string(settings).unwrap_or_default();
        let profiles = ide_run::dotnet::parse_profiles(&settings);
        // Without a name `dotnet run` takes the first one of the file that starts the project.
        let first = || {
            let listed = &settings[settings.find("\"profiles\"")?..];
            let projects = profiles.iter().filter(|(_, p)| p.command_name == "Project");
            projects.min_by_key(|(name, _)| listed.find(&format!("\"{name}\"")).unwrap_or(usize::MAX)).map(|(_, p)| p)
        };
        let by_profile = !args.iter().any(|a| a == "--no-launch-profile");
        let profile = match option(args, "--launch-profile").or_else(|| {
            let resolved = config.env.get("DOTNET_LAUNCH_PROFILE").or(config.extras.params.get("launchProfile"));
            resolved.map(String::as_str).filter(|name| !name.is_empty())
        }) {
            Some(name) => profiles.get(name),
            None if by_profile => first(),
            None => None,
        };
        let of_profile = profile.map(|p| p.application_url.as_str()).filter(|urls| !urls.is_empty());
        let by_profile = by_profile && of_profile.is_some();
        let set = config.env.get(URLS).cloned().or_else(|| std::env::var(URLS).ok());
        Some(match (set, of_profile) {
            // Resolving a launch profile puts its addresses into the environment.
            (Some(set), _) if !by_profile && Some(set.as_str()) != of_profile => {
                Self { urls: set, own: true, by_profile }
            }
            (_, Some(urls)) => Self { urls: urls.to_owned(), own: false, by_profile },
            (_, None) => Self { urls: "http://localhost:5000".into(), own: false, by_profile },
        })
    }

    fn shift(self, config: &mut RunConfig, slot: u16) {
        if self.own {
            return;
        }
        let shifted = |url: &str| match url_port(url) {
            Some((port_of, digits)) => {
                format!("{}{}{}", &url[..digits.start], port(port_of, slot), &url[digits.end..])
            }
            None => url.to_owned(),
        };
        let urls = self.urls.split(';').map(shifted).collect::<Vec<_>>().join(";");
        if self.by_profile {
            if !config.args.iter().any(|a| a == "--") {
                config.args.push("--".into());
            }
            config.args.extend(["--urls".into(), urls]);
        } else {
            config.env.insert(URLS.into(), urls);
        }
    }
}

/// The one project file in `dir`, which `dotnet run` takes there.
fn project_in(dir: &Path) -> Option<PathBuf> {
    let mut files = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| {
        p.extension().and_then(|e| e.to_str()).is_some_and(|e| matches!(e, "csproj" | "fsproj" | "vbproj"))
    });
    files.next().filter(|_| files.next().is_none())
}

/// Vite's dev server, named by the command or by the `package.json` script it runs. Vite takes
/// its port from `--port` or its configuration file, never from `PORT`.
struct Vite {
    /// The port the command line names.
    own: Option<u16>,
    /// The port of its configuration file, or Vite's own.
    base: u16,
    /// npm passes only what follows `--` on to the script.
    npm: bool,
    fixed: bool,
}

impl Vite {
    fn of(config: &RunConfig, root: &Path) -> Option<Self> {
        let words: Vec<String> = if config.args.is_empty() {
            config.command.split_whitespace().map(str::to_owned).collect()
        } else {
            std::iter::once(config.command.clone()).chain(config.args.iter().cloned()).collect()
        };
        let mut program = stem(words.first()?);
        let mut rest = &words[1..];
        if matches!(program.as_str(), "npx" | "bunx") && !rest.is_empty() {
            program = stem(&rest[0]);
            rest = &rest[1..];
        }
        let dir = folder(config, root);
        let own = |args: &[String]| option(args, "--port").map(str::to_owned);
        let (npm, named) = if program == "vite" {
            serves(rest).then(|| (false, own(rest)))?
        } else {
            if !matches!(program.as_str(), "npm" | "pnpm" | "yarn" | "bun") {
                return None;
            }
            let run = rest.first().is_some_and(|a| matches!(a.as_str(), "run" | "run-script"));
            let script = rest.get(usize::from(run)).filter(|a| !a.starts_with('-'))?;
            let package = std::fs::read(dir.join("package.json")).ok()?;
            let package: serde_json::Value = serde_json::from_slice(&package).ok()?;
            let line = package["scripts"][script.as_str()].as_str()?;
            // Arguments go to the last command of a script that has several.
            if line.contains(['&', '|', ';']) {
                return None;
            }
            let mut line = line.split_whitespace().map(str::to_owned);
            if stem(&line.next()?) != "vite" {
                return None;
            }
            let line: Vec<String> = line.collect();
            serves(&line).then(|| (program == "npm", own(rest).or_else(|| own(&line))))?
        };
        let base = configured_port(&dir).unwrap_or(5173);
        Some(Self { own: named.as_deref().and_then(|p| p.parse().ok()), base, npm, fixed: named.is_some() })
    }

    fn shift(self, config: &mut RunConfig, slot: u16) {
        let shell = config.args.is_empty() && config.command.contains(char::is_whitespace);
        if self.fixed || (shell && config.command.contains(['&', '|', ';', '<', '>', '#'])) {
            return;
        }
        let given = config.args.iter().any(|a| a == "--")
            || (shell && config.command.split_whitespace().any(|word| word == "--"));
        let mut more = if self.npm && !given { vec!["--".to_owned()] } else { Vec::new() };
        more.extend(["--port".into(), port(self.base, slot).to_string()]);
        if shell {
            config.command = format!("{} {}", config.command.trim_end(), more.join(" "));
        } else {
            config.args.extend(more);
        }
    }
}

/// Whether Vite with these arguments is the dev server, not a build.
fn serves(args: &[String]) -> bool {
    match args.first() {
        Some(first) if !first.starts_with('-') => matches!(first.as_str(), "dev" | "serve"),
        _ => !args.iter().any(|a| matches!(a.as_str(), "--help" | "-h" | "--version" | "-v")),
    }
}

/// `server: { port: 3000 }` of the Vite configuration in `dir`, when it is a plain number.
fn configured_port(dir: &Path) -> Option<u16> {
    let text = ["ts", "js", "mts", "mjs", "cts", "cjs"]
        .iter()
        .find_map(|ext| std::fs::read_to_string(dir.join(format!("vite.config.{ext}"))).ok())?;
    let server = &text[text.find("server:")?..];
    let value = server[server.find("port:")? + "port:".len()..].trim_start();
    let end = value.find(|c: char| !c.is_ascii_digit()).unwrap_or(value.len());
    value[..end].parse().ok()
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
    fn an_aspnet_app_in_a_worktree_serves_its_profiles_addresses_moved() {
        let tmp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(tmp.path()).unwrap();
        std::fs::create_dir_all(root.join("Api/Properties")).unwrap();
        let project = r#"<Project Sdk="Microsoft.NET.Sdk.Web"></Project>"#;
        std::fs::write(root.join("Api/Api.csproj"), project).unwrap();
        let profiles = r#"{"profiles":{
            "http":{"commandName":"Project","applicationUrl":"http://localhost:5120"},
            "admin":{"commandName":"Project","applicationUrl":"http://localhost:5130"}}}"#;
        std::fs::write(root.join("Api/Properties/launchSettings.json"), profiles).unwrap();
        let run = ["run", "--project", "Api/Api.csproj"];

        let plain = config("dotnet", "dotnet", &[&run[..], &["--no-launch-profile"]].concat());
        let mut moved = plain.clone();
        apply(&mut moved, &root, 0);
        assert_eq!(moved, plain);
        assert_eq!(declared(&plain, &root), Some(5000));
        apply(&mut moved, &root, 2);
        assert_eq!(moved.args, plain.args);
        assert_eq!(moved.env[URLS], format!("http://localhost:{}", declared(&moved, &root).unwrap()));
        assert_ne!(declared(&moved, &root), Some(5000));

        // `dotnet run` lets the profile win over the variable, so the app is told itself.
        let mut by_profile = config("dotnet", "dotnet", &[&run[..], &["--launch-profile", "http"]].concat());
        assert_eq!(declared(&by_profile, &root), Some(5120));
        apply(&mut by_profile, &root, 1);
        assert_eq!(by_profile.args[5..7], ["--", "--urls"]);
        assert_ne!(declared(&by_profile, &root), Some(5120));

        let first = config("dotnet", "dotnet", &run);
        assert_eq!(declared(&first, &root), Some(5120), "the first profile of the file");

        // As the Run tool window starts it: the profile is in the environment already.
        let mut resolved = plain.clone();
        resolved.env.insert("DOTNET_LAUNCH_PROFILE".into(), "http".into());
        resolved.env.insert(URLS.into(), "http://localhost:5120".into());
        apply(&mut resolved, &root, 1);
        assert_ne!(resolved.env[URLS], "http://localhost:5120");

        let mut own = plain;
        own.env.insert(URLS.into(), "http://localhost:7000".into());
        apply(&mut own, &root, 1);
        assert_eq!(own.env[URLS], "http://localhost:7000");
    }

    #[test]
    fn vite_in_a_worktree_is_told_its_port() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let scripts = r#"{"scripts":{"dev":"vite","build":"vite build","own":"vite --port 4000","start":"node ."}}"#;
        std::fs::write(root.join("package.json"), scripts).unwrap();
        let run = |command: &str, args: &[&str]| {
            let mut c = config("npm", command, args);
            apply(&mut c, root, 3);
            c
        };
        let npm = run("npm", &["run", "dev"]);
        assert_eq!(npm.args[2..4], ["--", "--port"]);
        assert_ne!(npm.args[4], "5173");
        assert_eq!(declared(&npm, root), npm.args[4].parse().ok());
        assert_eq!(run("pnpm", &["dev"]).args[1], "--port");
        assert!(run("npm run dev", &[]).command.starts_with("npm run dev -- --port "));
        assert_eq!(run("npm", &["run", "own"]).args, ["run", "own"]);
        assert_eq!(run("npm", &["run", "build"]).args, ["run", "build"]);
        assert!(run("npm", &["start"]).env.contains_key("PORT"));
        std::fs::write(root.join("vite.config.ts"), "export default { server: { port: 6100 } }").unwrap();
        assert_ne!(run("npx", &["vite"]).args[2], "6100");
        assert_eq!(Vite::of(&config("npm", "npm", &["run", "dev"]), root).unwrap().base, 6100);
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
