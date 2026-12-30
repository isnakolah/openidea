//! What a member's session may do, decided before each of its tool calls.
//!
//! Files are judged exactly. A shell command can only be read, not run: what it plainly does
//! outside the task is refused here, and what a program does behind it is caught by the diff the
//! host reads at the handover and at the landing.

use super::reading::copies;
use super::runner::Running;
use super::{committer, git, review};
use ide_agent::{AgentTaskFactory, FactoryCall};
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::policy::{self, Access};
use ide_factory::{GrantState, MemberState, Role, State, engine, secrets};
use ide_mcp::descriptors::{Surface, ToolKind, descriptor};
use serde_json::Value;
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

/// Where the member works, and what is nobody's workplace.
#[derive(Clone, Debug)]
pub struct Ground {
    /// The member's checkout.
    pub worktree: PathBuf,
    /// The person's checkout of the repository the task is in.
    pub root: PathBuf,
    /// Where the task checkouts of that repository are.
    pub worktrees: PathBuf,
    /// The main checkouts and the folders of task checkouts of the factory's other repositories.
    pub others: Vec<PathBuf>,
    /// The factory's private folder.
    pub data: PathBuf,
    pub home: Option<PathBuf>,
}

/// Folders tools fill and Git ignores: writing there is no change to the product.
const OUTPUT_DIRS: &[&str] = &[
    "node_modules",
    "dist",
    "build",
    "out",
    "target",
    ".next",
    ".turbo",
    ".cache",
    "coverage",
    "__pycache__",
    ".pytest_cache",
    ".gradle",
    ".godot",
    "obj",
    "bin",
    "test-results",
    "playwright-report",
    ".venv",
    "tmp",
];
const READERS: &[&str] = &[
    "cat",
    "head",
    "tail",
    "less",
    "more",
    "grep",
    "egrep",
    "fgrep",
    "rg",
    "ag",
    "ls",
    "find",
    "fd",
    "tree",
    "wc",
    "diff",
    "cmp",
    "stat",
    "file",
    "du",
    "sort",
    "uniq",
    "cut",
    "awk",
    "sed",
    "jq",
    "yq",
    "bat",
    "nl",
    "realpath",
    "readlink",
    "basename",
    "dirname",
    "echo",
    "printf",
    "test",
    "[",
    "true",
    "false",
    "pwd",
    "cd",
    "which",
    "type",
    "command",
    "date",
    "sleep",
    "xxd",
    "hexdump",
    "md5",
    "shasum",
    "sha256sum",
    "column",
    "tr",
];
/// Programs that run nothing they are pointed at: where they write, and what Git does, is judged by itself.
const MOVERS: &[&str] = &[
    "git", "pushd", "cp", "ln", "install", "rsync", "mv", "rm", "rmdir", "unlink", "touch", "mkdir", "truncate", "tee",
    "shred", "chmod", "chown", "chgrp", "dd",
];
const ONLY_READ: &str = "That is a copy of another repository, only to be read.";
const NOTHING_RUNS: &str = "That is a copy of another repository, only to be read: nothing in it is run. Look at its \
files with cat, grep, ls or git log.";
/// Programs whose whole purpose is an effect outside the project, a secret or this machine.
const OUTSIDE: &[&str] = &[
    "sudo",
    "doas",
    "su",
    "ssh",
    "scp",
    "sftp",
    "ftp",
    "telnet",
    "mail",
    "mailx",
    "sendmail",
    "mutt",
    "osascript",
    "launchctl",
    "systemctl",
    "service",
    "crontab",
    "at",
    "codesign",
    "productsign",
    "notarytool",
    "security",
    "gpg",
    "signtool",
    "vercel",
    "netlify",
    "fly",
    "flyctl",
    "heroku",
    "wrangler",
    "firebase",
    "aws",
    "gcloud",
    "az",
    "kubectl",
    "helm",
    "terraform",
    "tofu",
    "pulumi",
    "ansible",
    "ansible-playbook",
    "serverless",
    "sls",
    "eas",
    "fastlane",
    "stripe",
    "doctl",
    "op",
    "vault",
    "pass",
    "railway",
    "render",
    "supabase",
    "ngrok",
    "cloudflared",
    "twine",
    "butler",
    "steamcmd",
    "transporter",
    "altool",
    "shutdown",
    "reboot",
    "diskutil",
    "mkfs",
];
const GIT_READS: &[&str] = &[
    "status",
    "diff",
    "log",
    "show",
    "blame",
    "grep",
    "ls-files",
    "ls-tree",
    "rev-parse",
    "rev-list",
    "cat-file",
    "describe",
    "merge-base",
    "shortlog",
    "name-rev",
    "check-ignore",
    "for-each-ref",
    "diff-tree",
    "diff-index",
    "version",
    "help",
];
/// What a Builder does with Git in its own checkout.
const GIT_WRITES: &[&str] =
    &["add", "commit", "mv", "rm", "restore", "revert", "apply", "merge", "cherry-pick", "reset", "checkout"];
const SECRET_NAMES: &[&str] =
    &["TOKEN", "SECRET", "PASSWORD", "PASSWD", "API_KEY", "APIKEY", "PRIVATE_KEY", "CREDENTIAL"];

/// `Ok` names the grants the call goes through on, for the record; `Err` says why it doesn't, and
/// what to do instead. `holder` is the session that holds the seat now.
pub fn permit(
    state: &State,
    holder: Option<&str>,
    session: &str,
    seat: &AgentTaskFactory,
    ground: &Ground,
    call: &FactoryCall,
) -> Result<Vec<String>, String> {
    let member = state
        .member(&seat.member)
        .filter(|m| m.state != MemberState::Gone)
        .ok_or("You are no longer on this project's team. Stop here; your work so far is kept.")?;
    if holder.is_some_and(|s| s != session) {
        return Err(format!("Another session is {} now. Stop here; your work so far is kept.", member.label));
    }
    if state.paused && member.role != Role::Lead {
        return Err("The factory is paused. Stop here: you continue from this step when it resumes.".into());
    }
    if engine::held(state, &seat.member) {
        return Err(
            "The person has taken over what you were running. Stop here: you continue from this step when they \
                    hand it back."
                .into(),
        );
    }
    let writes = matches!(call.tool.as_deref(), Some("Write" | "Edit" | "MultiEdit" | "NotebookEdit"));
    if state.paused && writes {
        return Err(ide_factory::policy::PAUSED.into());
    }
    let judge =
        Judge { state, member: &seat.member, role: member.role, task: seat.task, ground, used: Cell::default() };
    match call.tool.as_deref() {
        Some(tool) => judge.tool(tool, call),
        None => judge.kind(call),
    }?;
    Ok(judge.used.take())
}

struct Judge<'a> {
    state: &'a State,
    member: &'a str,
    role: Role,
    task: Option<u32>,
    ground: &'a Ground,
    used: Cell<Vec<String>>,
}

impl Judge<'_> {
    fn tool(&self, tool: &str, call: &FactoryCall) -> Result<(), String> {
        if let Some(name) = tool.strip_prefix("mcp__") {
            return self.mcp(name);
        }
        let text = |key: &str| call.input.get(key).and_then(Value::as_str);
        match tool {
            "Bash" | "PowerShell" | "Monitor" => self.command(text("command").unwrap_or_default(), &call.cwd),
            "Write" | "Edit" | "MultiEdit" | "NotebookEdit" => {
                let path = text("file_path").or_else(|| text("notebook_path"));
                self.write(path.ok_or("The call names no file.")?, &call.cwd)
            }
            "Read" | "NotebookRead" | "Glob" | "Grep" | "LS" | "LSP" => {
                let paths = ["file_path", "notebook_path", "path", "pattern", "glob"];
                paths.iter().filter_map(|k| text(k)).try_for_each(|path| self.read(path, &call.cwd))
            }
            "Agent"
            | "Task"
            | "TaskOutput"
            | "TaskStop"
            | "TodoWrite"
            | "TaskCreate"
            | "TaskUpdate"
            | "TaskList"
            | "TaskGet"
            | "ToolSearch"
            | "BashOutput"
            | "KillShell"
            | "KillBash"
            | "Skill"
            | "WebFetch"
            | "WebSearch"
            | "ListMcpResourcesTool"
            | "ReadMcpResourceTool" => Ok(()),
            "AskUserQuestion" => {
                Err("Nobody watches this session. Ask on the board with board_ask, then carry on.".into())
            }
            _ => self.granted("Use", tool).ok_or_else(|| {
                self.ask("Use", tool, &format!("{tool} is not among the tools a factory gives its members"))
            }),
        }
    }

    fn mcp(&self, name: &str) -> Result<(), String> {
        let (server, tool) = name.split_once("__").unwrap_or((name, ""));
        if server == ide_agent::factory::BOARD {
            return Ok(());
        }
        if server == "OpenIDEA"
            && let Some(d) = descriptor(tool)
        {
            if matches!(d.kind, ToolKind::Read | ToolKind::Search)
                || matches!(d.surface, Surface::Browser | Surface::Game)
            {
                return Ok(());
            }
            return Err(format!(
                "{tool} works in the person's own checkout. Use your own file and shell tools in {}.",
                self.ground.worktree.display()
            ));
        }
        self.granted("Use", name)
            .ok_or_else(|| self.ask("Use", name, &format!("{server} is not a tool of this project's team")))
    }

    /// A call the agent described only by its ACP kind.
    fn kind(&self, call: &FactoryCall) -> Result<(), String> {
        match call.kind.as_deref() {
            Some("read" | "search" | "think" | "fetch") => call.paths.iter().try_for_each(|p| self.read(p, &call.cwd)),
            Some("edit" | "delete" | "move") if !call.paths.is_empty() => {
                call.paths.iter().try_for_each(|p| self.write(p, &call.cwd))
            }
            Some("execute") => {
                let line = line_of(call).ok_or("The request names no command.")?;
                self.command(&line, &call.cwd)
            }
            _ => Err("The factory can't tell what this call would do, so it is refused.".into()),
        }
    }

    // -------------------------------------------------------------------------------------------
    // Files

    fn write(&self, path: &str, cwd: &Path) -> Result<(), String> {
        let at = real(&cwd.join(self.home(path)));
        let worktree = real(&self.ground.worktree);
        if matches!(at.to_str(), Some("/dev/null" | "/dev/stdout" | "/dev/stderr" | "/dev/tty")) {
            return Ok(());
        }
        let Ok(rel) = at.strip_prefix(&worktree) else {
            if at.starts_with(real(&self.copies())) {
                return Err(ONLY_READ.into());
            }
            if let Some(why) = self.ground.others.iter().find(|p| at.starts_with(real(p))).map(|p| self.not_here(p)) {
                return Err(why);
            }
            let project = [&self.ground.root, &self.ground.worktrees, &self.ground.data];
            if !project.iter().any(|p| at.starts_with(real(p))) && in_temp(&at) {
                return Ok(());
            }
            return Err(format!(
                "{} is outside your workspace. Work only in {}.",
                at.display(),
                self.ground.worktree.display()
            ));
        };
        let rel = rel.to_string_lossy().replace('\\', "/");
        if rel.split('/').next() == Some(".git") {
            return Err("Git's own files are changed only through git.".into());
        }
        // Settings an agent reads could switch this check off.
        if policy::covers(".claude", &rel) || policy::covers(".codex", &rel) {
            return Err(format!("{rel} steers the agents themselves and is not part of any task."));
        }
        let output = rel.split('/').any(|part| OUTPUT_DIRS.contains(&part));
        let Some(task) = self.task else {
            return Err("You have no task that changes files. Hand the change to a Builder with a mention.".into());
        };
        match policy::may_write(self.state, self.member, task, &rel) {
            Access::Grant(_) => Ok(()),
            _ if output && !policy::covers(policy::AGREEMENT, &rel) => Ok(()),
            Access::Standing if self.builds() => Ok(()),
            Access::Standing => Err(format!(
                "A {} doesn't change the product. Say what is wrong on the board; the Builder changes {rel}.",
                role_word(self.role)
            )),
            Access::Refused(why) if policy::covers(policy::AGREEMENT, &rel) => {
                Err(format!("{why}. If it is wrong, tell @Lead with board_note."))
            }
            Access::Refused(why) => Err(self.ask("Edit", &rel, &why)),
        }
    }

    /// Why nothing is written under `other`, one of [`Ground::others`].
    fn not_here(&self, other: &Path) -> String {
        let there = called_by_the_person(self.state, other);
        format!("That is in {there}. This task is in {}.", called_by_the_person(self.state, &self.ground.root))
    }

    /// Where the copies are that the factory reads other repositories in.
    fn copies(&self) -> PathBuf {
        copies::folder_of(&self.ground.data)
    }

    /// Whether a command that is no plain look at files works in one of those copies, or is pointed into
    /// it: it could run what is there.
    fn uses_copy(&self, words: &[String], cwd: &Path) -> bool {
        let copies = self.copies();
        let all = [real(&copies), copies];
        let is_in = |path: &Path| real(path).starts_with(&all[0]);
        let names = |word: &String| {
            let path = word.rsplit(['=', '@']).next().unwrap_or(word);
            all.iter().any(|dir| points_into(word, dir))
                || !path.is_empty() && !path.starts_with('-') && is_in(&cwd.join(self.home(path)))
        };
        is_in(cwd) || words.iter().any(names)
    }

    /// The repository of the member's task; `None` is home.
    fn repository(&self) -> Option<&str> {
        self.state.tasks.get(&self.task?)?.card.repository.as_deref()
    }

    fn read(&self, path: &str, cwd: &Path) -> Result<(), String> {
        let at = lexical(&cwd.join(self.home(path)));
        // Of the factory's own folder, only what members are pointed to.
        let data = real(&self.ground.data);
        let shared = real(&at).starts_with(data.join("skills"));
        if real(&at).starts_with(&data) && !shared {
            return Err("The factory's private records are read through board_read.".into());
        }
        if !holds_secret(&at, self.ground.home.as_deref()) {
            return Ok(());
        }
        let shown = at.strip_prefix(&self.ground.worktree).unwrap_or(&at).to_string_lossy().into_owned();
        self.granted("Read", &shown).ok_or_else(|| self.ask("Read", &shown, &format!("{shown} may hold secrets")))
    }

    fn home(&self, path: &str) -> PathBuf {
        match (path.strip_prefix("~/"), &self.ground.home) {
            (Some(rest), Some(home)) => home.join(rest),
            _ => PathBuf::from(path),
        }
    }

    fn builds(&self) -> bool {
        !matches!(self.role, Role::Lead | Role::Committer | Role::Tester | Role::Reviewer)
    }

    // -------------------------------------------------------------------------------------------
    // Access

    /// A live grant for exactly this, given to this member (or by the person, to the task).
    fn granted(&self, action: &str, target: &str) -> Option<()> {
        let task = self.task?;
        let person = |g: &ide_factory::Grant| g.answered_by.as_deref() == Some("You");
        let live = |g: &&ide_factory::Grant| {
            g.task == task && g.state == GrantState::Active && (g.by == self.member || person(g))
        };
        let grant = self.state.grants.iter().filter(live).find(|g| {
            let same = squeeze(&g.target) == squeeze(target);
            match action {
                // Only secrets are asked for: a folder opens those in it when the person gave it.
                "Read" => {
                    g.action.eq_ignore_ascii_case("read") && (same || person(g) && policy::covers(&g.target, target))
                }
                _ => !policy::is_edit(&g.action) && !g.action.eq_ignore_ascii_case("read") && same,
            }
        })?;
        let mut used = self.used.take();
        if !used.contains(&grant.id) {
            used.push(grant.id.clone());
        }
        self.used.set(used);
        Some(())
    }

    fn ask(&self, action: &str, target: &str, why: &str) -> String {
        match self.task {
            Some(task) => format!(
                "{why}. If the task needs it, ask with board_access {{\"task\": {task}, \"action\": \"{action}\", \
                 \"target\": {}, \"why\": \"…\"}} and carry on with the rest meanwhile.",
                Value::from(target)
            ),
            None => format!("{why}. It belongs to a task: hand it to a member with a mention."),
        }
    }

    // -------------------------------------------------------------------------------------------
    // Commands

    fn command(&self, line: &str, cwd: &Path) -> Result<(), String> {
        if line.trim().is_empty() {
            return Err("The call names no command.".into());
        }
        if self.granted("Run", line).is_some() {
            return Ok(());
        }
        let mut cwd = cwd.to_path_buf();
        let mut names = Names::default();
        for simple in split(line, 0).map_err(|why| format!("{why}. Write it as plain commands."))? {
            let simple = names.follow(simple);
            if self.granted("Run", &simple.words.join(" ")).is_none() {
                self.simple(&simple, &mut cwd)?;
            }
        }
        Ok(())
    }

    fn simple(&self, simple: &Simple, cwd: &mut PathBuf) -> Result<(), String> {
        for path in &simple.writes {
            self.write_word(path, cwd)?;
        }
        for path in &simple.reads {
            self.read(path, cwd)?;
        }
        let words = unwrap_runner(&simple.words);
        let Some((program, args)) = called(words) else {
            let named = simple.words.iter().any(|w| names_secret(w));
            return if named {
                Err(self.ask("Run", &squeeze(&simple.words.join(" ")), "It reads a secret"))
            } else {
                Ok(())
            };
        };
        let shown = squeeze(&words.join(" "));
        let refuse = |why: &str| Err(self.ask("Run", &shown, why));

        if args.iter().any(|a| names_secret(a)) {
            return refuse("The command prints a secret");
        }
        for word in &args {
            // `--file=x`, `@x`
            let path = word.rsplit(['=', '@']).next().unwrap_or(word);
            if !path.is_empty() && !path.starts_with('-') {
                self.read(path, cwd)?;
            }
        }
        if opens_godot(&program, &args) {
            return Err(GODOT_WINDOW.into());
        }
        if OUTSIDE.contains(&program.as_str()) {
            return refuse(&format!("{program} acts outside the project"));
        }
        let program_is = |all: &[&str]| all.contains(&program.as_str());
        if !(program_is(READERS) || program_is(MOVERS)) && self.uses_copy(words, cwd) {
            return Err(NOTHING_RUNS.into());
        }
        let plain = |a: &&str| !a.starts_with('-');
        match program.as_str() {
            "cd" | "pushd" => {
                let to = args.iter().copied().find(plain).unwrap_or("~/");
                if to.contains('$') {
                    return Err("Write the folder out: the factory can't see where the command would run.".into());
                }
                *cwd = lexical(&cwd.join(self.home(to)));
                Ok(())
            }
            // `set -e`, `export NAME`: nothing is printed.
            "set" if !args.is_empty() => Ok(()),
            "export" | "declare" if args.iter().any(|a| !a.starts_with('-')) && !args.contains(&"-p") => Ok(()),
            "env" | "printenv" | "export" | "set" | "declare" if !args.iter().any(|a| a.contains('=')) => {
                refuse("It prints the whole environment, secrets included")
            }
            "ps" if args.iter().any(|a| a.contains(['E']) || (!a.starts_with('-') && a.contains('e'))) => {
                refuse("It prints the environment of other programs")
            }
            "git" => self.git(&args, cwd, &shown),
            "gh" | "glab" => {
                let reads = args.iter().any(|a| matches!(*a, "view" | "list" | "status" | "diff" | "checks"));
                if reads && !opens_request(&args) { Ok(()) } else { refuse("It acts on the repository's website") }
            }
            "hub" | "tea" | "jj" | "gt" if opens_request(&args) => refuse("It sends commits to another computer"),
            "npm" | "pnpm" | "yarn" | "bun" | "cargo" | "gem" | "poetry" | "uv" | "deno" | "docker" | "podman"
            | "make" | "just" | "task" | "mise" | "nx" | "turbo" | "dotnet" | "gradle" | "gradlew" | "mvn"
            | "xcrun" => {
                let acts = |a: &&str| {
                    let word = a.trim_start_matches('-').to_lowercase();
                    word.split(|c: char| !c.is_alphanumeric()).any(|part| {
                        matches!(
                            part,
                            "publish"
                                | "push"
                                | "deploy"
                                | "release"
                                | "login"
                                | "logout"
                                | "owner"
                                | "yank"
                                | "unpublish"
                                | "notarytool"
                                | "altool"
                                | "token"
                                | "adduser"
                        )
                    })
                };
                // `cargo build --release` builds; only words that name the step count.
                let acts = args.iter().copied().filter(plain).any(|a| acts(&a));
                if acts { refuse("It publishes or signs in somewhere") } else { Ok(()) }
            }
            "curl" | "wget" | "http" | "https" | "xh" => {
                let sends = args.iter().any(|a| {
                    matches!(*a, "-d" | "-F" | "-T" | "--json" | "--upload-file" | "POST" | "PUT" | "PATCH" | "DELETE")
                        || ["--data", "--form", "--post", "--method=P", "--method=D", "-XP", "-XD", "-d@"]
                            .iter()
                            .any(|p| a.starts_with(p))
                });
                let local =
                    args.iter().copied().filter(plain).filter(|a| a.contains("://") || a.contains(':')).all(is_local);
                if sends && !local { refuse("It sends data to another computer") } else { Ok(()) }
            }
            "rsync" if args.iter().copied().filter(plain).any(|a| a.contains(':')) => {
                refuse("It copies to or from another computer")
            }
            "rm" | "rmdir" | "unlink" | "touch" | "mkdir" | "truncate" | "tee" | "shred" => {
                args.iter().copied().filter(plain).try_for_each(|p| self.write_word(p, cwd))
            }
            "chmod" | "chown" | "chgrp" => {
                args.iter().copied().filter(plain).skip(1).try_for_each(|p| self.write_word(p, cwd))
            }
            "mv" => args.iter().copied().filter(plain).try_for_each(|p| self.write_word(p, cwd)),
            "cp" | "ln" | "install" | "rsync" => match args.iter().copied().rfind(plain) {
                Some(to) => self.write_word(to, cwd),
                None => Ok(()),
            },
            "dd" => args.iter().filter_map(|a| a.strip_prefix("of=")).try_for_each(|p| self.write_word(p, cwd)),
            "sed" | "perl"
                if args.iter().any(|a| a.starts_with("-i") || a.starts_with("-pi") || *a == "--in-place") =>
            {
                // The script comes before the files, one for each `-e`.
                let scripts = args.iter().filter(|a| **a == "-e").count().max(1);
                let files = args.iter().copied().filter(|a| plain(a) && !a.is_empty()).skip(scripts);
                files.into_iter().try_for_each(|p| self.write_word(p, cwd))
            }
            "find" | "fd"
                if args.iter().any(|a| matches!(*a, "-delete" | "-exec" | "-execdir" | "-ok" | "-x" | "-X")) =>
            {
                Err("Name the files: the factory can't see what this would change.".into())
            }
            program if READERS.contains(&program) => Ok(()),
            // Anything else runs in the workspace; it must not be pointed at what isn't the member's.
            _ => {
                if let Some(other) = self.ground.others.iter().find(|p| args.iter().any(|a| points_into(a, p))) {
                    return Err(self.not_here(other));
                }
                let root = self.ground.root.to_string_lossy();
                let data = self.ground.data.to_string_lossy();
                let foreign = args.iter().any(|a| {
                    let elsewhere = a.contains(&*root) && !a.contains(&*self.ground.worktree.to_string_lossy());
                    elsewhere || a.contains(&*data) || a.contains(policy::AGREEMENT)
                });
                if foreign {
                    return Err(format!(
                        "The command reaches outside your workspace. Work only in {}.",
                        self.ground.worktree.display()
                    ));
                }
                Ok(())
            }
        }
    }

    fn write_word(&self, path: &str, cwd: &Path) -> Result<(), String> {
        if path.contains(['$', '`', '*', '?', '{']) {
            return Err(format!("Write the path out: the factory can't see what {path} would change."));
        }
        self.write(path, cwd)
    }

    fn git(&self, args: &[&str], cwd: &Path, shown: &str) -> Result<(), String> {
        let mut args = args.iter().copied();
        let mut dir = cwd.to_path_buf();
        let verb = loop {
            match args.next() {
                None => return Ok(()),
                Some("-C") => dir = lexical(&dir.join(self.home(args.next().unwrap_or(".")))),
                Some("--no-pager" | "-P" | "--version" | "--help") => {}
                Some(flag) if flag.starts_with('-') => {
                    return Err(self.ask("Run", shown, &format!("git {flag} changes how Git itself works")));
                }
                Some(verb) => break verb,
            }
        };
        let rest: Vec<&str> = args.collect();
        let has = |flags: &[&str]| rest.iter().any(|a| flags.contains(a));
        if rest.iter().any(|a| a.starts_with("--output") || a.starts_with("--ext-diff")) {
            return Err(self.ask("Run", shown, "It writes a file through Git"));
        }
        let lists = matches!(verb, "branch" | "tag" | "remote" | "stash" | "worktree" | "config" | "reflog")
            && (rest.is_empty()
                || has(&[
                    "list",
                    "show",
                    "-l",
                    "--list",
                    "-v",
                    "-vv",
                    "--show-current",
                    "--get",
                    "-a",
                    "-r",
                    "get-url",
                ]))
            && !has(&["-d", "-D", "-m", "-M", "-f", "--delete", "--force", "add", "remove"]);
        let looks_back = verb == "reflog" && !has(&["expire", "delete", "drop"]);
        if GIT_READS.contains(&verb) || lists || looks_back {
            return Ok(());
        }
        if verb == "clone"
            && let Some(to) = copy_in_temp(&rest, &dir, |p| self.home(p))
            && ![&self.ground.root, &self.ground.worktrees, &self.ground.worktree]
                .into_iter()
                .chain(&self.ground.others)
                .any(|p| to.starts_with(real(p)))
        {
            return Ok(());
        }
        if !real(&dir).starts_with(real(&self.ground.worktree)) {
            return Err(format!("Use git only in your workspace, {}.", self.ground.worktree.display()));
        }
        let discards = match verb {
            "reset" => has(&["--hard", "--merge", "--keep"]),
            // With files named it takes back the member's own changes to them; with a branch it leaves the task's.
            "checkout" => {
                !has(&["--"]) && !(!rest.is_empty() && rest.iter().all(|a| !a.starts_with('-') && dir.join(a).exists()))
            }
            "commit" => has(&["--amend", "--no-verify", "-n"]),
            _ => false,
        };
        if GIT_WRITES.contains(&verb) && !discards {
            if self.builds() && self.task.is_some() {
                return Ok(());
            }
            return Err(format!(
                "A {} doesn't change the product. Say what is wrong on the board; the Builder changes it.",
                role_word(self.role)
            ));
        }
        let why = match verb {
            "push" if review::by_pull_request(self.state, self.repository()) => {
                "Nothing leaves this computer from an agent: the factory \
                pushes finished work and opens its pull request once the person agrees"
                    .to_owned()
            }
            "push" => "Nothing leaves this computer: the factory lands finished work itself".to_owned(),
            _ => format!("git {verb} can lose work or change what others stand on"),
        };
        Err(self.ask("Run", shown, &why))
    }
}

/// What the repository with the main checkout or the folder of task checkouts `at` is called.
fn called_by_the_person(state: &State, at: &Path) -> String {
    let folder = at.file_name().unwrap_or_default().to_string_lossy();
    let folder = folder.strip_suffix(".worktrees").unwrap_or(&folder);
    let main = at.with_file_name(folder);
    let known = state.repositories.iter().find(|r| r.root.as_ref().is_some_and(|root| root.0 == main));
    known.map_or_else(|| folder.to_owned(), |r| r.name.clone())
}

/// Whether a word of a command names `folder` or something in it.
fn points_into(word: &str, folder: &Path) -> bool {
    let folder = folder.to_string_lossy();
    word.match_indices(&*folder).any(|(at, found)| {
        let next = word[at + found.len()..].chars().next();
        !next.is_some_and(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
    })
}

// ---------------------------------------------------------------------------------------------
// What leaves

/// Git's commands that send commits.
const SENDERS: &[&str] = &["push", "send-pack", "http-push", "send-email", "svn", "p4", "lfs", "subtree"];
/// Git's commands that make commits.
const COMMITS: &[&str] = &["commit", "merge", "cherry-pick", "revert", "am", "rebase", "pull"];
/// Every ref of the repository, as `git log` takes it.
const EVERYTHING: &str = "--all";
const UNSEEN: &str = "The factory can't see which commits this would send, so it can't look for secrets in them. Nothing \
was sent. Commit first, then send in a call of its own, from your workspace and with the folder and the branch \
written out.";
/// Said before an access that is given once would be used up by a push that can't work.
const NOT_HERE: &str = "You have access for this push, and nothing it sends holds a secret. A shell can't push here: call \
board_push with the same command, and the factory carries it out.";

/// A command that may send commits, as far as its words tell.
#[derive(Debug, PartialEq)]
struct Sending {
    /// `None`: it can't be told where it runs.
    dir: Option<PathBuf>,
    /// Of Git; empty for another program.
    verb: String,
    args: Vec<String>,
    /// It may send any branch.
    everything: bool,
}

impl Sending {
    /// Also without a look at Git's settings.
    fn sends(&self) -> bool {
        self.verb.is_empty() || self.everything || SENDERS.contains(&self.verb.as_str())
    }

    fn pushes(&self) -> bool {
        matches!(self.verb.as_str(), "push" | "send-pack" | "http-push" | "lfs" | "subtree")
    }
}

/// Asked before a call of a member runs, and before the access it needs counts as used. A step
/// commit may hold a secret until the next hand-over, so also with the person's word no command
/// that sends commits runs until then. Git is read outside the factory's lock.
pub async fn may_leave(running: &Running, session: &str, seat: &AgentTaskFactory, call: &FactoryCall) -> IdeResult<()> {
    let shell = matches!(call.tool.as_deref(), Some("Bash" | "PowerShell" | "Monitor"));
    if !shell && (call.tool.is_some() || call.kind.as_deref() != Some("execute")) {
        return Ok(());
    }
    let Some(line) = line_of(call) else { return Ok(()) };
    let ground = running.ground(session)?;
    let sending = sendings(&line, &call.cwd, ground.home.as_deref());
    if sending.is_empty() {
        return Ok(());
    }
    let project = running
        .factory
        .read(|state| {
            // What is refused anyway is told why by `permit`.
            permit(state, None, session, seat, &ground, call).ok()?;
            Some(facts(state, seat))
        })
        .await?;
    let Some((branch, pull_request, not_secret)) = project else { return Ok(()) };
    let pushes = sending.iter().any(Sending::pushes);
    super::blocking(move || holds_nothing(&ground, &sending, &branch, pull_request, &not_secret)).await?;
    if pushes { Err(IdeError::invalid(NOT_HERE)) } else { Ok(()) }
}

/// The branch of the task's repository, whether work there goes out by pull request, and what the person
/// said is no secret.
fn facts(state: &State, seat: &AgentTaskFactory) -> (String, bool, BTreeSet<String>) {
    let task = seat.task.and_then(|id| state.tasks.get(&id));
    let not_secret = task.map(|t| t.not_secret.clone()).unwrap_or_default();
    let repository = task.and_then(|t| t.card.repository.as_deref());
    let branch = task.map_or_else(|| state.terms(repository).branch, |t| state.branch_of(t));
    (branch, review::by_pull_request(state, repository), not_secret)
}

fn holds_nothing(
    ground: &Ground,
    sending: &[Sending],
    branch: &str,
    pull_request: bool,
    not_secret: &BTreeSet<String>,
) -> IdeResult<()> {
    // From the project's folder: the member could change what its own says the base is.
    let look = |commit: &str| committer::may_leave(&ground.root, branch, pull_request, commit, not_secret);
    let mut seen = BTreeSet::new();
    for one in sending {
        for (name, commit) in sent(ground, one)? {
            if !seen.insert(commit.clone()) {
                continue;
            }
            let Err(e) = look(&commit) else { continue };
            return Err(match name {
                Some(_) if commit == EVERYTHING => {
                    let refs = git::text(&ground.root, &["for-each-ref", "--format=%(refname)"])?;
                    let holds = |name: &str| look(name).err().and_then(|e| elsewhere(&e, name));
                    refs.lines().filter(|name| !name.starts_with("refs/remotes/")).find_map(holds).unwrap_or(e)
                }
                Some(name) => {
                    let asked = ["rev-parse", "--symbolic-full-name", &name];
                    let full = git::text(&ground.root, &asked).unwrap_or_default();
                    elsewhere(&e, if full.is_empty() { &name } else { &full }).unwrap_or(e)
                }
                None => e,
            });
        }
    }
    Ok(())
}

/// The refusal for a secret that is not on the member's own branch: it says where. `None` for an
/// error that found no secret.
fn elsewhere(e: &IdeError, name: &str) -> Option<IdeError> {
    let (_, place) = e.message.split_once(" holds a secret in ")?;
    let (place, _) = place.split_once(". Nothing was ")?;
    let name = match (name.strip_prefix("refs/heads/"), name.strip_prefix("refs/tags/")) {
        (Some(branch), _) => format!("the branch {branch}"),
        (_, Some(tag)) => format!("the tag {tag}"),
        _ => name.to_owned(),
    };
    Some(IdeError::invalid(secrets::mask(&format!(
        "An earlier commit on {name} holds a secret in {place}. Nothing was pushed. Send only your own branch, or wait \
         until the work on {name} is handed over again without the secret."
    ))))
}

/// The commits a command would send with what each is called, and first always the member's own,
/// which has no name here; none when it sends nothing.
fn sent(ground: &Ground, one: &Sending) -> IdeResult<Vec<(Option<String>, String)>> {
    let unseen = || IdeError::invalid(UNSEEN);
    let known = one.sends();
    if !known {
        // Git takes an alias only for a name it doesn't have itself. The line may only make the folder.
        let at = one.dir.as_deref().filter(|dir| dir.is_dir()).unwrap_or(&ground.worktree);
        if !git::run(at, &["config", "--get", &format!("alias.{}", one.verb)])?.ok {
            return Ok(Vec::new());
        }
    }
    let dir = one.dir.as_deref().ok_or_else(unseen)?;
    let repository = |dir: &Path| {
        let found = git::text(dir, &["rev-parse", "--git-common-dir"]).map_err(|_| unseen())?;
        Ok::<_, IdeError>(real(&dir.join(found)))
    };
    // Another repository may know the commits of this one as sent already.
    if repository(dir)? != repository(&ground.root)? {
        return Err(unseen());
    }
    let everything = || (Some(EVERYTHING.to_owned()), EVERYTHING.to_owned());
    let mut out = vec![(None, git::head(&ground.worktree)?)];
    let there = git::text(dir, &["rev-parse", "--symbolic-full-name", "HEAD"])?;
    out.push((Some(there), git::head(dir)?));
    if one.everything || !known {
        out.push(everything());
        return Ok(out);
    }
    let exact = matches!(one.verb.as_str(), "push" | "send-pack");
    if !exact {
        for word in &one.args {
            // `--head=branch`, `owner:branch`
            let after = |mark| word.split_once(mark).map(|(_, name)| name);
            for name in [Some(word.as_str()), after('='), after(':')].into_iter().flatten().filter(|n| !n.is_empty()) {
                out.extend(git::commit_of(dir, name)?.map(|commit| (Some(name.to_owned()), commit)));
            }
        }
        if one.args.iter().any(|a| a == "--all") {
            out.push(everything());
        }
        return Ok(out);
    }

    let mut plain = Vec::new();
    let mut deletes = false;
    let mut args = one.args.iter().map(String::as_str);
    while let Some(arg) = args.next() {
        // Git takes the beginning of a long option for the whole.
        let is = |name: &str| arg.len() > 2 && name.starts_with(arg);
        match arg {
            "-o" | "--push-option" | "--receive-pack" | "--exec" | "--repo" => {
                args.next();
            }
            "-d" | "--delete" => deletes = true,
            _ if ["--mirror", "--all", "--branches", "--tags", "--follow-tags", "--stdin"].into_iter().any(is) => {
                out.push(everything());
            }
            _ if arg.starts_with('-') => {}
            _ => plain.push(arg),
        }
    }
    if deletes {
        return Ok(Vec::new());
    }
    if plain.iter().any(|word| word.contains(['$', '`', '*'])) || pushes_more(dir)? {
        out.push(everything());
    }
    // The first names where it goes.
    let told = |s: &&str| *s != "tag" && !s.starts_with('^') && !s.contains(['$', '`', '*']);
    for spec in plain.into_iter().skip(1).filter(told) {
        let spec = spec.strip_prefix('+').unwrap_or(spec);
        match spec.split(':').next().unwrap_or_default() {
            // `:` sends every branch the other side has too, `:name` takes one away.
            "" if spec == ":" => out.push(everything()),
            "" => {}
            from => out.push((Some(from.to_owned()), git::commit_of(dir, from)?.ok_or_else(unseen)?)),
        }
    }
    Ok(out)
}

/// Whether Git is set up to push more than the current branch.
fn pushes_more(dir: &Path) -> IdeResult<bool> {
    let keys = r"^(push\.default|push\.followtags|remote\..*\.(push|mirror))$";
    let set = git::run(dir, &["config", "--get-regexp", keys])?;
    // Of a key that is set twice the last counts: the project's own comes after the person's.
    let set: BTreeMap<&str, &str> = set.stdout.lines().map(|l| l.split_once(' ').unwrap_or((l, "true"))).collect();
    Ok(set.iter().any(|(key, value)| if *key == "push.default" { *value == "matching" } else { *value != "false" }))
}

/// The commands of a line that may send commits. A line that can't be read is refused elsewhere,
/// unless it was granted as a whole: then it can't be told what it sends.
fn sendings(line: &str, cwd: &Path, home: Option<&Path>) -> Vec<Sending> {
    let Ok(all) = split(line, 0) else {
        let names_one = line.split(|c: char| !c.is_alphanumeric()).any(|word| SENDERS.contains(&word) || word == "pr");
        let unread = Sending { dir: None, verb: String::new(), args: Vec::new(), everything: true };
        return names_one.then_some(unread).into_iter().collect();
    };
    let under = |at: &Path, path: &str| match (path.strip_prefix("~/"), home) {
        (Some(rest), Some(home)) => lexical(&home.join(rest)),
        _ => lexical(&at.join(path)),
    };
    let mut cwd = Some(cwd.to_path_buf());
    let mut names = Names::default();
    let mut out = Vec::new();
    let mut commits = false;
    for simple in all {
        let simple = names.follow(simple);
        let words = unwrap_runner(&simple.words);
        let Some((program, args)) = called(words) else { continue };
        if matches!(program.as_str(), "cd" | "pushd") {
            let to = args.iter().copied().find(|a| !a.starts_with('-')).unwrap_or("~/");
            cwd = cwd.filter(|_| !to.contains(['$', '`'])).map(|at| under(&at, to));
            continue;
        }
        if READERS.contains(&program.as_str()) && !matches!(program.as_str(), "find" | "fd") {
            continue;
        }
        // Behind a program that isn't known to run another one: `watch git push`.
        let last = if program == "git" { 1 } else { words.len() };
        // What the line commits before it sends isn't there yet.
        let verb = args.iter().find(|a| COMMITS.contains(a) || SENDERS.contains(a));
        commits |= program == "git" && verb.is_some_and(|verb| COMMITS.contains(verb));
        let Some(mut one) = (0..last).find_map(|at| sending(&words[at..], cwd.as_deref(), under)) else { continue };
        // What `xargs` adds isn't in the line.
        one.everything |= simple.words.iter().any(|w| w == "xargs");
        if simple.words.iter().any(|w| w.starts_with("GIT_DIR=") || w.starts_with("GIT_WORK_TREE=")) {
            one.dir = None;
        }
        if commits && one.sends() {
            one.dir = None;
        }
        out.push(one);
    }
    out
}

fn sending(words: &[String], cwd: Option<&Path>, under: impl Fn(&Path, &str) -> PathBuf) -> Option<Sending> {
    let (program, args) = called(words)?;
    let owned = |args: &[&str]| args.iter().map(|a| (*a).to_owned()).collect::<Vec<_>>();
    let mut dir = cwd.map(Path::to_path_buf);
    if program != "git" {
        let known = matches!(program.as_str(), "gh" | "glab" | "hub" | "tea" | "az" | "jj" | "gt");
        // These keep a stack of branches and send all of it.
        let everything = matches!(program.as_str(), "jj" | "gt") || args.contains(&"stack");
        let sends = known && opens_request(&args);
        return sends.then(|| Sending { dir, verb: String::new(), args: owned(&args), everything });
    }
    let sets_push = |set: &str| ["alias.", "push", "remote."].iter().any(|key| set.to_lowercase().contains(key));
    let mut everything = false;
    let mut at = 0;
    let verb = loop {
        let word = *args.get(at)?;
        at += 1;
        match word {
            "-C" => {
                let to = args.get(at).copied().unwrap_or(".");
                dir = dir.filter(|_| !to.contains(['$', '`'])).map(|dir| under(&dir, to));
                at += 1;
            }
            "-c" | "--config-env" => {
                // `-c alias.x=push`, `-c push.default=matching`
                everything |= args.get(at).is_some_and(|set| sets_push(set));
                at += 1;
            }
            "--git-dir" | "--work-tree" | "--namespace" => {
                dir = None;
                at += 1;
            }
            _ if word.starts_with("--git-dir=") || word.starts_with("--work-tree=") => dir = None,
            _ if word.starts_with("--config-env=") => everything |= sets_push(word),
            _ if word.starts_with('-') => {}
            verb => break verb,
        }
    };
    let rest = &args[at..];
    if GIT_READS.contains(&verb) || GIT_WRITES.contains(&verb) {
        return None;
    }
    let says = |wanted: &[&str]| {
        rest.iter().any(|word| word.split(|c: char| !c.is_alphanumeric()).any(|part| wanted.contains(&part)))
    };
    match verb {
        "lfs" | "subtree" if !says(&["push"]) => return None,
        "svn" | "p4" if !says(&["dcommit", "submit"]) => return None,
        // They run other commands.
        "submodule" | "rebase" | "bisect" if says(&["push"]) => everything = true,
        "svn" | "p4" => everything = true,
        _ => {}
    }
    Some(Sending { dir, verb: verb.to_owned(), args: owned(rest), everything })
}

/// Whether a program for the repository's website opens a pull request or sends a branch.
fn opens_request(args: &[&str]) -> bool {
    let has = |wanted: &[&str]| args.iter().any(|a| wanted.contains(&a.split('=').next().unwrap_or(a)));
    has(&["push", "--push", "submit", "pull-request"])
        || has(&["pr", "prs", "mr", "pulls", "stack"]) && has(&["create", "new", "for"])
}

// ---------------------------------------------------------------------------------------------
// Pushing is closed, and the factory pushes

/// No program answers for this kind of address, so Git fails before it reaches anybody.
const CLOSED: &str = "openidea-factory-no-push://";

/// The variables that close pushing to the remotes of the repository of `dir`, for everything a
/// member, a check or a hook runs there: Git reads settings from them too. Fetching stays as it is.
/// `env`: what is set for that program already; these come after it. Runs Git once.
pub fn without_push(dir: &Path, env: &[(String, String)]) -> Vec<(String, String)> {
    const COUNT: &str = "GIT_CONFIG_COUNT";
    let settings = closed(dir);
    if settings.is_empty() {
        return Vec::new();
    }
    let given = env.iter().rev().find(|(name, _)| name == COUNT).map(|(_, count)| count.clone());
    let given = given.or_else(|| ide_core::process::host_var_os_in(dir, COUNT)?.into_string().ok());
    let from: usize = given.and_then(|count| count.trim().parse().ok()).unwrap_or(0);
    let mut out = vec![(COUNT.to_owned(), (from + settings.len()).to_string())];
    for (n, (key, value)) in (from..).zip(settings) {
        out.push((format!("GIT_CONFIG_KEY_{n}"), key));
        out.push((format!("GIT_CONFIG_VALUE_{n}"), value));
    }
    out
}

/// Git's settings that send a push to the remotes of `dir` nowhere. They go by the address, so that
/// a repository a test makes can still push to its own.
fn closed(dir: &Path) -> Vec<(String, String)> {
    let keys = r"^(remote\..*\.(url|pushurl)|url\..*\.(pushinsteadof|insteadof))$";
    let set = match git::run(dir, &["config", "--null", "--get-regexp", keys]) {
        Ok(set) => set.stdout,
        Err(e) => {
            tracing::warn!("factory: the remotes can't be read, so pushing is not closed: {}", e.message);
            return Vec::new();
        }
    };
    let set: Vec<(&str, &str, &str)> = set
        .split('\0')
        .filter_map(|entry| entry.split_once('\n'))
        .filter_map(|(key, value)| key.rsplit_once('.').map(|(of, what)| (of, what, value)))
        .filter(|(_, _, value)| !value.is_empty())
        .collect();
    let of = |wanted: &'static str| set.iter().filter(move |(_, what, _)| *what == wanted).map(|(of, _, v)| (*of, *v));
    // Of two rules that fit, Git takes the longer one, and of two as long the first.
    let loses = |rules: &'static str, address: &str, to: &str| {
        of(rules).any(|(_, rule)| address.starts_with(rule) && rule.len() >= to.len())
    };
    let own: BTreeSet<&str> = of("pushurl").map(|(remote, _)| remote).collect();
    let mut out = BTreeSet::new();
    let mut by_name = BTreeSet::new();
    for (remote, address) in of("url").chain(of("pushurl")) {
        let start = opening(address);
        if !own.contains(remote) && loses("pushinsteadof", address, &start) {
            by_name.insert(remote);
        }
        out.insert((format!("url.{CLOSED}.pushInsteadOf"), start));
    }
    // Git doesn't look at `pushInsteadOf` for a remote with an address of its own for pushing.
    for (remote, address) in of("pushurl") {
        let fetched = of("url").any(|(_, from)| from.starts_with(address));
        if fetched || signs_in(address) || loses("insteadof", address, address) {
            by_name.insert(remote);
        } else {
            out.insert((format!("url.{CLOSED}.insteadOf"), address.to_owned()));
        }
    }
    let mut out: Vec<_> = out.into_iter().collect();
    for remote in by_name {
        // The empty one takes back those before it, from Git 2.46 on.
        out.extend([String::new(), CLOSED.to_owned()].map(|address| (format!("{remote}.pushurl"), address)));
    }
    out
}

/// Whether an address may have a password or a token in it.
fn signs_in(address: &str) -> bool {
    let web = address.strip_prefix("https://").or_else(|| address.strip_prefix("http://"));
    web.is_some_and(|rest| rest.split('/').next().is_some_and(|host| host.contains('@')))
}

/// What every spelling of an address begins with. One that signs in is not repeated: a program's
/// variables can be read by others.
fn opening(address: &str) -> String {
    if signs_in(address) {
        return address.split_inclusive("://").next().unwrap_or(address).to_owned();
    }
    let short = address.trim_end_matches('/');
    let short = short.strip_suffix(".git").unwrap_or(short);
    if short.is_empty() { address.to_owned() } else { short.to_owned() }
}

/// A push the factory can carry out: one branch to one remote, and nothing is overwritten there.
#[derive(Debug, PartialEq)]
struct Push {
    remote: String,
    from: String,
    to: Option<String>,
}

impl Push {
    fn read(line: &str) -> IdeResult<Self> {
        let only = || {
            IdeError::invalid(
                "The factory carries out only `git push <remote> <branch>` or `git push <remote> <branch>:<name there>`, \
                 without force and with nothing else in the line. Ask for access to exactly that command.",
            )
        };
        let all = split(line, 0).map_err(|_| only())?;
        let [Simple { words, writes, reads }] = all.as_slice() else { return Err(only()) };
        if !writes.is_empty() || !reads.is_empty() || words.first().map(String::as_str) != Some("git") {
            return Err(only());
        }
        let plain = |word: &&str| !matches!(*word, "-u" | "--set-upstream");
        let words: Vec<&str> = words[1..].iter().map(String::as_str).filter(plain).collect();
        let ["push", remote, spec] = words[..] else { return Err(only()) };
        let (from, to) = spec.split_once(':').map_or((spec, None), |(from, to)| (from, Some(to)));
        let named =
            |word: &str| !word.is_empty() && !word.starts_with(['-', '+', '^']) && !word.contains(['$', '`', '*', ':']);
        if ![Some(remote), Some(from), to].into_iter().flatten().all(named) {
            return Err(only());
        }
        Ok(Self { remote: remote.to_owned(), from: from.to_owned(), to: to.map(str::to_owned) })
    }

    /// The local branch, the commit it is at now, and its name on the other side.
    fn resolve(&self, ground: &Ground) -> IdeResult<(String, String, String)> {
        let remotes = git::text(&ground.root, &["remote"])?;
        if !remotes.lines().any(|name| name == self.remote) {
            return Err(IdeError::invalid(format!("The project has no remote {}.", self.remote)));
        }
        let no_branch = || IdeError::invalid(format!("{} is not a branch here.", self.from));
        let asked = ["rev-parse", "--symbolic-full-name", &self.from];
        let full = git::text(&ground.worktree, &asked).map_err(|_| no_branch())?;
        let branch = full.strip_prefix("refs/heads/").ok_or_else(no_branch)?;
        let commit = git::commit_of(&ground.worktree, &full)?.ok_or_else(no_branch)?;
        let to = self.to.as_deref().unwrap_or(branch);
        let to = to.strip_prefix("refs/heads/").unwrap_or(to);
        if to.starts_with("refs/") {
            return Err(IdeError::invalid("The factory pushes branches only."));
        }
        Ok((branch.to_owned(), commit, to.to_owned()))
    }

    /// Outside the sandbox and with the person's sign-in, as the factory's own pushes.
    fn send(&self, root: &Path, branch: &str, commit: &str, to: &str, cancel: &CancellationToken) -> IdeResult<()> {
        let repo = ide_vcs::Repo::discover(root)?
            .ok_or_else(|| IdeError::unavailable("The project is not in a Git repository"))?;
        repo.set_execution_allowed(true);
        let options = ide_vcs::PushBranchOptions {
            revision: Some(commit),
            target: Some(to),
            remote: Some(&self.remote),
            ..Default::default()
        };
        repo.push_branch_to(branch, options, cancel, &|line| tracing::debug!("factory: push: {line}")).map(drop)
    }
}

/// Carries out a push the member has access for: the look and the push are about the same commit,
/// whatever the branch does meanwhile.
pub async fn push(
    running: &Running,
    session: &str,
    seat: &AgentTaskFactory,
    line: &str,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    let push = Push::read(line)?;
    let ground = running.ground(session)?;
    let (host, home, root) = (running.host()?, running.places.root.clone(), ground.root.clone());
    super::blocking(move || super::push_check::may_push(&host, &home, &root)).await?;
    let call = FactoryCall {
        tool: Some("Bash".into()),
        input: serde_json::json!({ "command": line }),
        cwd: ground.worktree.clone(),
        ..Default::default()
    };
    let (project, pull_request, not_secret) = running
        .factory
        .read(|state| permit(state, None, session, seat, &ground, &call).map(|_| facts(state, seat)))
        .await?
        .map_err(IdeError::invalid)?;
    let (push, branch, commit, to) = super::blocking({
        let ground = ground.clone();
        move || {
            let (branch, commit, to) = push.resolve(&ground)?;
            committer::may_leave(&ground.root, &project, pull_request, &commit, &not_secret)
                .map_err(|e| elsewhere(&e, &format!("refs/heads/{branch}")).unwrap_or(e))?;
            Ok((push, branch, commit, to))
        }
    })
    .await?;
    // Counts the access as used.
    running.permit(session, seat, &call).await?;
    let said = format!("Pushed {branch} at {} to {} as {to}.", &commit[..commit.len().min(10)], push.remote);
    let cancel = cancel.clone();
    super::blocking(move || push.send(&ground.root, &branch, &commit, &to, &cancel)).await?;
    Ok(said)
}

/// The program of a command by its plain name, and its arguments. `git-push` and `$(which git) push`
/// are Git's.
fn called(words: &[String]) -> Option<(String, Vec<&str>)> {
    let (first, rest) = words.split_first()?;
    let name = first.rsplit(['/', '\\']).next().unwrap_or(first).to_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    let mut args: Vec<&str> = rest.iter().map(String::as_str).collect();
    if let Some(verb) = name.strip_prefix("git-").and_then(|verb| SENDERS.iter().find(|s| **s == verb)) {
        args.insert(0, verb);
        return Some(("git".to_owned(), args));
    }
    if name.contains('$') && args.first() == Some(&"push") {
        return Some(("git".to_owned(), args));
    }
    Some((name.to_owned(), args))
}

/// Where a plain copy of a repository goes, when that is a temporary folder.
fn copy_in_temp(args: &[&str], cwd: &Path, home: impl Fn(&str) -> PathBuf) -> Option<PathBuf> {
    let mut plain = Vec::new();
    let mut rest = args.iter();
    while let Some(arg) = rest.next() {
        match *arg {
            "-q" | "--quiet" | "--single-branch" | "--no-tags" | "--no-checkout" | "-n" | "--no-hardlinks" => {}
            "--depth" | "--branch" | "-b" => {
                rest.next();
            }
            a if a.starts_with("--depth=") || a.starts_with("--branch=") => {}
            // Others name programs, hooks or settings.
            a if a.starts_with('-') => return None,
            a => plain.push(a),
        }
    }
    // `ext::` runs a program.
    let copied = plain.first().is_some_and(|from| !from.contains("::") && !from.contains('$'));
    let to = match plain.get(1) {
        Some(to) if to.contains(['$', '`', '*', '?', '{']) => return None,
        Some(to) => lexical(&cwd.join(home(to))),
        None => cwd.to_path_buf(),
    };
    let to = real(&to);
    (copied && plain.len() <= 2 && in_temp(&to)).then_some(to)
}

fn role_word(role: Role) -> &'static str {
    match role {
        Role::Lead => "Lead",
        Role::Builder => "Builder",
        Role::Committer => "Committer",
        Role::Tester => "Tester",
        Role::Designer => "Designer",
        Role::Architect => "Architect",
        Role::Reviewer => "Reviewer",
        Role::Specialist => "Specialist",
    }
}

const GODOT_WINDOW: &str = "This opens Godot in a window of its own over the person's work. Run and play your copy of \
the game with game_run, game_input and game_screenshot, and its play tests with game_test: they stay out of the way, and \
the person can watch them in the Game tab. A script or an import that needs no picture may run with --headless.";

/// Whether the command starts Godot with something to see. A script that starts it itself can't be told from here.
fn opens_godot(program: &str, args: &[&str]) -> bool {
    // `Godot_v4.8-stable_mono`, `$GODOT_BIN`
    let is_godot = |word: &str| {
        let name = word.trim_end_matches('/').rsplit('/').next().unwrap_or(word);
        let name = name.trim_start_matches(['$', '{']).to_lowercase();
        name.starts_with("godot") && ![".sh", ".py", ".js", ".ts", ".rb"].iter().any(|end| name.ends_with(end))
    };
    let silent = |a: &&str| matches!(*a, "--headless" | "--version" | "--help" | "-h");
    let starts = is_godot(program) || program == "open" && args.iter().any(|a| is_godot(a) || a.ends_with(".godot"));
    starts && !args.iter().any(silent)
}

fn squeeze(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn is_local(url: &str) -> bool {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    let host = rest.split('/').next().unwrap_or_default();
    // `http://localhost@elsewhere` goes elsewhere.
    let host = host.rsplit('@').next().unwrap_or_default();
    host == "[::1]"
        || host.starts_with("[::1]:")
        || matches!(host.split(':').next().unwrap_or_default(), "localhost" | "127.0.0.1" | "0.0.0.0")
}

/// `$GITHUB_TOKEN`, `${DB_PASSWORD}`.
fn names_secret(word: &str) -> bool {
    word.split('$').skip(1).any(|rest| {
        let name: String =
            rest.trim_start_matches('{').chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        let name = name.to_uppercase();
        SECRET_NAMES.iter().any(|s| name.contains(s))
    })
}

fn holds_secret(path: &Path, home: Option<&Path>) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let sample = [".example", ".sample", ".template", ".dist"].iter().any(|s| name.ends_with(s));
    let by_name = name == ".env"
        || name.starts_with(".env.")
        || matches!(
            name.as_str(),
            ".netrc" | ".npmrc" | ".pypirc" | "credentials" | "credentials.json" | ".git-credentials"
        )
        || name.starts_with("id_rsa")
        || name.starts_with("id_ed25519")
        || [".pem", ".p12", ".pfx", ".key", ".keystore", ".jks", ".mobileprovision"].iter().any(|s| name.ends_with(s));
    if by_name && !sample {
        return true;
    }
    if path.starts_with("/proc") && name == "environ" {
        return true;
    }
    home.and_then(|home| path.strip_prefix(home).ok()).is_some_and(|rel| {
        [
            ".ssh",
            ".aws",
            ".gnupg",
            ".kube",
            ".docker",
            ".azure",
            ".config/gh",
            ".config/gcloud",
            "Library/Keychains",
            ".claude",
            ".codex",
        ]
        .iter()
        .any(|dir| rel.starts_with(dir))
    })
}

fn in_temp(path: &Path) -> bool {
    [std::env::temp_dir(), PathBuf::from("/tmp"), PathBuf::from("/private/tmp"), PathBuf::from("/var/tmp")]
        .iter()
        .any(|dir| path.starts_with(real(dir)))
}

fn lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            part => out.push(part),
        }
    }
    out
}

/// The path with the symbolic links of what exists of it resolved, so a link can't lead out.
pub(super) fn real(path: &Path) -> PathBuf {
    let path = lexical(path);
    let mut missing = Vec::new();
    let mut at = path.as_path();
    loop {
        if let Ok(found) = dunce::canonicalize(at) {
            return missing.iter().rev().fold(found, |found, part| found.join(part));
        }
        match (at.parent(), at.file_name()) {
            (Some(parent), Some(name)) => {
                missing.push(name.to_owned());
                at = parent;
            }
            _ => return path,
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Reading a shell line

/// The shell line a call would run, however its agent writes it.
pub(super) fn line_of(call: &FactoryCall) -> Option<String> {
    match call.input.get("command").or_else(|| call.input.get("cmd"))? {
        Value::String(line) => Some(line.clone()),
        Value::Array(words) => {
            // `[shell, -lc, script]`, or the words themselves.
            let words: Vec<&str> = words.iter().filter_map(Value::as_str).collect();
            Some(match words.as_slice() {
                [_, flag, script] if flag.starts_with('-') && flag.ends_with('c') => (*script).to_owned(),
                words => words.join(" "),
            })
        }
        _ => None,
    }
}

/// The programs of a line, each with its arguments and without what only runs another one.
pub(super) fn programs(line: &str) -> Vec<Vec<String>> {
    let all = split(line, 0).unwrap_or_default();
    all.iter().map(|s| unwrap_runner(&s.words).to_vec()).filter(|words| !words.is_empty()).collect()
}

#[derive(Debug, Default, PartialEq)]
struct Simple {
    words: Vec<String>,
    writes: Vec<String>,
    reads: Vec<String>,
}

const MOST_NESTED: usize = 6;
/// Stands in a word for what another command prints there.
const PUT_IN: &str = "$(";

/// What the variables of a line hold, where it can be told: a folder of `mktemp`, a path written
/// out, the system's temporary folder. Whatever is set twice or some other way stays unknown.
#[derive(Default)]
struct Names {
    known: BTreeMap<String, Option<String>>,
    /// The command before made a folder or file in the temporary folder.
    made: bool,
}

impl Names {
    /// Learns from a command, and answers it with the names it uses filled in.
    fn follow(&mut self, simple: Simple) -> Simple {
        let made = std::mem::replace(&mut self.made, makes_scratch(&simple.words));
        let assigned: Vec<_> =
            simple.words.iter().map_while(|w| w.split_once('=').filter(|(n, _)| is_name(n))).collect();
        if !assigned.is_empty() && assigned.len() == simple.words.len() {
            for (name, value) in assigned {
                let value = match value {
                    PUT_IN if made => Some(std::env::temp_dir().join("scratch").to_string_lossy().into_owned()),
                    _ => Some(self.fill(value)).filter(|v| !v.contains(['$', '`'])),
                };
                let twice = self.known.contains_key(name);
                self.known.insert(name.to_owned(), value.filter(|_| !twice));
            }
            return simple;
        }
        // `for x in`, `read x`, `x+=…`, `unset x`
        for word in &simple.words {
            let name = word.split(['=', '+', '[']).next().unwrap_or_default();
            if is_name(name) && (self.known.contains_key(name) || matches!(simple.words[0].as_str(), "for" | "read")) {
                self.known.insert(name.to_owned(), None);
            }
        }
        let fill = |words: Vec<String>| words.iter().map(|w| self.fill(w)).collect();
        Simple { words: fill(simple.words), writes: fill(simple.writes), reads: fill(simple.reads) }
    }

    fn fill(&self, word: &str) -> String {
        let mut out = String::new();
        let mut rest = word;
        while let Some(at) = rest.find('$') {
            out.push_str(&rest[..at]);
            let after = &rest[at + 1..];
            let (name, end) = match after.strip_prefix('{') {
                Some(inner) => match inner.find('}') {
                    Some(end) => (&inner[..end], end + 2),
                    None => ("", 0),
                },
                None => {
                    let end = after.find(|c: char| !c.is_alphanumeric() && c != '_').unwrap_or(after.len());
                    (&after[..end], end)
                }
            };
            match self.value(name) {
                Some(value) => out.push_str(&value),
                None => out.push_str(&rest[at..at + 1 + end]),
            }
            rest = &after[end..];
        }
        out + rest
    }

    fn value(&self, name: &str) -> Option<String> {
        let (name, otherwise) = name.split_once(":-").map_or((name, None), |(n, o)| (n, Some(o)));
        match self.known.get(name) {
            Some(value) => value.clone(),
            None if name == "TMPDIR" && otherwise.is_none_or(|o| in_temp(&real(Path::new(o)))) => {
                Some(std::env::temp_dir().to_string_lossy().trim_end_matches('/').to_owned())
            }
            None => None,
        }
    }
}

fn is_name(text: &str) -> bool {
    text.starts_with(|c: char| c.is_alphabetic() || c == '_') && text.chars().all(|c| c.is_alphanumeric() || c == '_')
}

/// `mktemp`, `mktemp -d`, `mktemp -d /tmp/x.XXXX`, and not one that makes it where the command runs.
fn makes_scratch(words: &[String]) -> bool {
    words.split_first().is_some_and(|(program, args)| {
        program == "mktemp"
            && args.iter().all(|a| matches!(a.as_str(), "-d" | "-q" | "-dq") || in_temp(&real(&lexical(Path::new(a)))))
    })
}

/// The simple commands of a line, those in `$(…)`, backticks and `sh -c '…'` included. A `$` in
/// single quotes is dropped from its word: nothing expands it.
fn split(line: &str, depth: usize) -> Result<Vec<Simple>, String> {
    if depth > MOST_NESTED {
        return Err("The command is nested too deeply to be read".into());
    }
    let chars: Vec<char> = line.chars().collect();
    let mut out = Vec::new();
    let mut now = Simple::default();
    let mut word: Option<String> = None;
    // What the next word is for: 'a' an argument, 'w' a file written, 'r' a file read, 'h' a here-document's end.
    let mut next = 'a';
    let mut heredocs: Vec<String> = Vec::new();
    let mut i = 0;
    macro_rules! end_word {
        () => {
            if let Some(w) = word.take() {
                match std::mem::replace(&mut next, 'a') {
                    'w' => now.writes.push(w),
                    'r' => now.reads.push(w),
                    'h' => heredocs.push(w),
                    _ => now.words.push(w),
                }
            }
        };
    }
    macro_rules! end_command {
        () => {
            end_word!();
            if now != Simple::default() {
                let done = std::mem::take(&mut now);
                out.extend(script_of(&done).map(|s| split(&s, depth + 1)).transpose()?.unwrap_or_default());
                out.push(done);
            }
        };
    }
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\\' => {
                i += 1;
                if let Some(&escaped) = chars.get(i)
                    && escaped != '\n'
                {
                    word.get_or_insert_default().push(escaped);
                }
            }
            '\'' => {
                let end = find(&chars, i + 1, '\'').ok_or("A quote is not closed")?;
                word.get_or_insert_default().extend(chars[i + 1..end].iter().filter(|c| **c != '$'));
                i = end;
            }
            '"' => {
                let w = word.get_or_insert_default();
                i += 1;
                loop {
                    match chars.get(i) {
                        None => return Err("A quote is not closed".into()),
                        Some('"') => break,
                        Some('\\') if chars.get(i + 1).is_some_and(|c| matches!(c, '"' | '\\' | '$' | '`')) => {
                            i += 1;
                            w.push(chars[i]);
                        }
                        Some('$') if chars.get(i + 1) == Some(&'(') => {
                            let end = closing(&chars, i + 1)?;
                            out.extend(split(&chars[i + 2..end].iter().collect::<String>(), depth + 1)?);
                            w.push_str(PUT_IN);
                            i = end;
                        }
                        Some('`') => {
                            let end = find(&chars, i + 1, '`').ok_or("A quote is not closed")?;
                            out.extend(split(&chars[i + 1..end].iter().collect::<String>(), depth + 1)?);
                            w.push_str(PUT_IN);
                            i = end;
                        }
                        Some(c) => w.push(*c),
                    }
                    i += 1;
                }
            }
            '$' if chars.get(i + 1) == Some(&'(') => {
                let end = closing(&chars, i + 1)?;
                out.extend(split(&chars[i + 2..end].iter().collect::<String>(), depth + 1)?);
                word.get_or_insert_default().push_str(PUT_IN);
                i = end;
            }
            '`' => {
                let end = find(&chars, i + 1, '`').ok_or("A quote is not closed")?;
                out.extend(split(&chars[i + 1..end].iter().collect::<String>(), depth + 1)?);
                word.get_or_insert_default().push_str(PUT_IN);
                i = end;
            }
            '#' if word.is_none() => {
                while chars.get(i + 1).is_some_and(|c| *c != '\n') {
                    i += 1;
                }
            }
            '>' | '<' => {
                // `2>` names a descriptor, not an argument.
                if word.as_ref().is_some_and(|w| !w.is_empty() && w.chars().all(|c| c.is_ascii_digit())) {
                    word = None;
                }
                end_word!();
                let after = chars.get(i + 1).copied();
                match (c, after) {
                    (_, Some('(')) => {
                        let end = closing(&chars, i + 1)?;
                        out.extend(split(&chars[i + 2..end].iter().collect::<String>(), depth + 1)?);
                        now.words.push("$".into());
                        i = end;
                    }
                    ('<', Some('<')) if chars.get(i + 2) == Some(&'<') => i += 2,
                    ('<', Some('<')) => {
                        i += if chars.get(i + 2) == Some(&'-') { 2 } else { 1 };
                        next = 'h';
                    }
                    (_, Some('&')) => {
                        i += 1;
                        while chars.get(i + 1).is_some_and(|c| c.is_ascii_digit() || *c == '-') {
                            i += 1;
                        }
                    }
                    ('>', _) => {
                        i += usize::from(matches!(after, Some('>' | '|')));
                        next = 'w';
                    }
                    _ => next = 'r',
                }
            }
            '&' if chars.get(i + 1) == Some(&'>') => {
                end_word!();
                i += 1 + usize::from(chars.get(i + 2) == Some(&'>'));
                next = 'w';
            }
            '\n' => {
                end_command!();
                for end in std::mem::take(&mut heredocs) {
                    loop {
                        let stop = find(&chars, i + 1, '\n').unwrap_or(chars.len());
                        let text: String = chars[(i + 1).min(stop)..stop].iter().collect();
                        i = stop;
                        if text.trim() == end || i >= chars.len() {
                            break;
                        }
                    }
                }
            }
            ';' | '|' | '&' | '(' | ')' => {
                end_command!();
            }
            c if c.is_whitespace() => {
                end_word!();
            }
            c => word.get_or_insert_default().push(c),
        }
        i += 1;
    }
    end_command!();
    Ok(out)
}

fn find(chars: &[char], from: usize, what: char) -> Option<usize> {
    (from..chars.len()).find(|&i| chars[i] == what)
}

/// The `)` that closes the `(` at `open`.
fn closing(chars: &[char], open: usize) -> Result<usize, String> {
    let (mut depth, mut i) = (0, open);
    while i < chars.len() {
        match chars[i] {
            '\\' => i += 1,
            '\'' => i = find(chars, i + 1, '\'').ok_or("A quote is not closed")?,
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Ok(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    Err("A bracket is not closed".into())
}

/// The words after shell keywords, assignments and programs that only run another one.
fn unwrap_runner(words: &[String]) -> &[String] {
    let mut words = words;
    while let Some(first) = words.first() {
        let assigns = first
            .split_once('=')
            .is_some_and(|(name, _)| !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '_'));
        let keyword = matches!(
            first.as_str(),
            "if" | "then"
                | "else"
                | "elif"
                | "while"
                | "until"
                | "do"
                | "!"
                | "{"
                | "}"
                | "fi"
                | "done"
                | "time"
                | "exec"
        );
        let runner = matches!(
            first.as_str(),
            "nohup" | "nice" | "timeout" | "gtimeout" | "xargs" | "env" | "stdbuf" | "command"
        ) && words.len() > 1;
        if !(assigns || keyword || runner) {
            break;
        }
        words = &words[1..];
        if runner {
            // Its options, and the duration of `timeout 60 …`.
            while words.len() > 1
                && words.first().is_some_and(|w| w.starts_with('-') || w.starts_with(|c: char| c.is_ascii_digit()))
            {
                words = &words[1..];
            }
        }
    }
    words
}

/// The script of `sh -c '…'` or `eval …`.
fn script_of(simple: &Simple) -> Option<String> {
    let words = unwrap_runner(&simple.words);
    let program = words.first()?.rsplit('/').next()?;
    if program == "eval" {
        return Some(words[1..].join(" "));
    }
    if !matches!(program, "sh" | "bash" | "zsh" | "dash" | "ksh" | "fish") {
        return None;
    }
    let at = words.iter().position(|w| w.starts_with('-') && !w.starts_with("--") && w.ends_with('c'))?;
    words.get(at + 1).cloned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::factory::versions::tests::{commit, git_in, project};
    use ide_factory::state::TaskRecord;
    use ide_factory::{Grant, Member};
    use serde_json::json;

    fn member(name: &str, role: Role) -> Member {
        Member {
            name: name.into(),
            label: name.replace('-', " "),
            short: "M".into(),
            role,
            state: MemberState::Working,
            model: None,
            effort: None,
            usual_model: None,
            model_reason: None,
            task: Some(1),
            activity: None,
            since_ms: None,
            session: None,
            worktree: None,
            branch: None,
            queued: 0,
            responsibility: String::new(),
            tools: Vec::new(),
            added_by_lead: false,
            replaced_by: None,
            repository: None,
        }
    }

    struct Scene {
        _dir: tempfile::TempDir,
        state: State,
        ground: Ground,
        holder: Option<&'static str>,
    }

    fn scene() -> Scene {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        let (root, worktrees) = (base.join("shop"), base.join("shop.worktrees"));
        let worktree = worktrees.join("one");
        std::fs::create_dir_all(worktree.join("src")).unwrap();
        std::fs::create_dir_all(&root).unwrap();
        let mut state = State::new("p", "Shop", "web");
        let mut task = TaskRecord::new(1, "Pay", 0.0);
        task.may_touch = vec!["src/pay".into()];
        state.tasks.insert(1, task);
        state.members =
            vec![member("Builder-1", Role::Builder), member("Tester-1", Role::Tester), member("Lead", Role::Lead)];
        let (data, home) = (base.join("data"), Some(base.join("home")));
        let ground = Ground { worktree, root, worktrees, others: Vec::new(), data, home };
        Scene { _dir: dir, state, ground, holder: Some("s1") }
    }

    impl Scene {
        fn ask(&self, who: &str, tool: &str, input: Value) -> Result<(), String> {
            let seat = AgentTaskFactory {
                project: "p".into(),
                member: who.into(),
                role: String::new(),
                task: (who != "Lead").then_some(1),
                candidate: None,
                rules: None,
            };
            let call =
                FactoryCall { tool: Some(tool.into()), input, cwd: self.ground.worktree.clone(), ..Default::default() };
            permit(&self.state, self.holder, "s1", &seat, &self.ground, &call).map(drop)
        }
        fn run(&self, who: &str, line: &str) -> Result<(), String> {
            self.ask(who, "Bash", json!({ "command": line }))
        }
        fn grant(&mut self, action: &str, target: &str) {
            self.state.grants.push(Grant {
                id: format!("g{}", self.state.grants.len()),
                task: 1,
                by: "Builder-1".into(),
                action: action.into(),
                target: target.into(),
                why: String::new(),
                until: "until handoff".into(),
                state: GrantState::Active,
                asked_ms: 0.0,
                answered_ms: None,
                ended_ms: None,
                answered_by: Some("Lead".into()),
                note: None,
                used: None,
                revision: 1,
            });
        }
    }

    #[test]
    fn a_builder_writes_only_what_its_task_may_touch() {
        let mut s = scene();
        let edit = |path: &str| json!({ "file_path": path });
        assert_eq!(s.ask("Builder-1", "Edit", edit("src/pay/form.ts")), Ok(()));
        let refused = s.ask("Builder-1", "Edit", edit("src/cart.ts")).unwrap_err();
        assert!(refused.contains("board_access") && refused.contains("src/cart.ts"), "{refused}");
        assert!(s.ask("Builder-1", "Write", edit("../../shop/src/pay/form.ts")).is_err());
        assert!(s.ask("Builder-1", "Write", edit(".openidea/factory/plan.md")).is_err());
        assert!(s.ask("Builder-1", "Write", edit(".claude/settings.json")).is_err());
        assert!(s.ask("Tester-1", "Edit", edit("src/pay/form.ts")).is_err());
        assert!(s.ask("Lead", "Edit", edit("src/pay/form.ts")).is_err());

        s.grant("Read", "config");
        let secret = || json!({ "file_path": "config/.env" });
        assert!(s.ask("Builder-1", "Read", secret()).is_err(), "a folder the Lead gave does not open its secrets");
        s.state.grants[0].answered_by = Some("You".into());
        assert_eq!(s.ask("Builder-1", "Read", secret()), Ok(()));
        s.state.grants.clear();

        s.grant("Edit", "src/cart.ts");
        assert_eq!(s.ask("Builder-1", "Edit", edit("src/cart.ts")), Ok(()));
        assert!(s.ask("Builder-1", "Edit", edit("src/cart2.ts")).is_err());
        s.state.grants[0].state = GrantState::Ended;
        assert!(s.ask("Builder-1", "Edit", edit("src/cart.ts")).is_err());
    }

    #[test]
    fn a_task_in_one_repository_writes_nothing_in_another() {
        let mut s = scene();
        let base = s.ground.root.parent().unwrap().to_path_buf();
        s.ground.others = vec![base.join("orders"), base.join("orders.worktrees")];
        for dir in &s.ground.others {
            std::fs::create_dir_all(dir).unwrap();
        }
        for (path, line) in [
            ("../../orders/src/pay/a.ts", "node build.js {}/orders/src"),
            ("../../orders.worktrees/factory-1/a.ts", "node build.js {}/orders.worktrees/factory-1"),
        ] {
            let refused = s.ask("Builder-1", "Write", json!({ "file_path": path })).unwrap_err();
            assert_eq!(refused, "That is in orders. This task is in shop.");
            let line = line.replace("{}", &base.to_string_lossy());
            assert_eq!(s.run("Builder-1", &line).unwrap_err(), "That is in orders. This task is in shop.");
        }
        let private = s.ground.data.join("a.txt");
        assert!(s.ask("Builder-1", "Write", json!({ "file_path": private })).is_err());
        let beside = base.join("orders-app/src");
        assert_eq!(s.run("Builder-1", &format!("node build.js {}", beside.display())), Ok(()));
    }

    #[test]
    fn a_copy_of_another_repository_is_read_and_nothing_in_it_runs() {
        let mut s = scene();
        let base = s.ground.root.parent().unwrap().to_path_buf();
        s.ground.data = base.join("app/factory/k1");
        let copy = base.join("app/factory-reading/k1/payments/files");
        std::fs::create_dir_all(copy.join("src")).unwrap();
        std::fs::write(copy.join("build.sh"), "echo\n").unwrap();
        let at = copy.display();
        for who in ["Builder-1", "Tester-1", "Lead"] {
            for tool in ["Read", "Grep"] {
                assert_eq!(s.ask(who, tool, json!({ "file_path": copy.join("build.sh"), "path": copy })), Ok(()));
            }
            for line in [
                format!("cat {at}/build.sh"),
                format!("cd {at} && grep -rn refunds src && ls"),
                format!("git -C {at} log -3"),
            ] {
                assert_eq!(s.run(who, &line), Ok(()), "{line}");
            }
            for line in [
                format!("{at}/build.sh"),
                format!("bash {at}/build.sh"),
                "bash ../../app/factory-reading/k1/payments/files/build.sh".to_owned(),
                format!("cd {at} && ./build.sh"),
                format!("cd {at} && npm install"),
                format!("make -C {at}"),
                format!("dotnet build --project={at}/a.csproj"),
            ] {
                assert_eq!(s.run(who, &line), Err(NOTHING_RUNS.to_owned()), "{line}");
            }
            for line in [
                format!("echo x > {at}/a.txt"),
                format!("rm -rf {at}"),
                format!("touch {at}/new"),
                format!("git -C {at} checkout HEAD~1"),
                format!("git -C {at} pull"),
            ] {
                assert!(s.run(who, &line).is_err(), "{line}");
            }
            let write = s.ask(who, "Write", json!({ "file_path": copy.join("src/a.ts") }));
            assert_eq!(write, Err(ONLY_READ.to_owned()));
        }
        assert!(s.ask("Lead", "Read", json!({ "file_path": s.ground.data.join("factory.db") })).is_err());
        assert!(s.ask("Lead", "Read", json!({ "file_path": copy.join(".env") })).is_err(), "it may hold secrets");
        assert_eq!(s.run("Builder-1", &format!("cp {at}/build.sh src/pay/build.sh")), Ok(()));
    }

    #[test]
    fn what_leaves_goes_by_the_terms_of_the_tasks_repository() {
        let mut s = scene();
        s.state.tasks.get_mut(&1).unwrap().card.repository = Some("payments".into());
        let refused = s.run("Builder-1", "git push").unwrap_err();
        assert!(refused.contains("opens its pull request once the person agrees"), "{refused}");
    }

    #[cfg(unix)]
    #[test]
    fn a_link_does_not_lead_out_of_the_workspace() {
        let s = scene();
        std::fs::create_dir_all(s.ground.worktree.join("src/pay")).unwrap();
        std::os::unix::fs::symlink(&s.ground.root, s.ground.worktree.join("src/pay/out")).unwrap();
        assert!(s.ask("Builder-1", "Write", json!({ "file_path": "src/pay/out/a.ts" })).is_err());
    }

    #[test]
    fn a_push_is_the_factorys_also_when_work_goes_out_by_pull_request() {
        let mut s = scene();
        let merged = s.run("Builder-1", "git push").unwrap_err();
        assert!(merged.contains("the factory lands finished work itself"), "{merged}");
        s.state.delegation.landing = ide_factory::LandingMode::PullRequest { target: None };
        let refused = s.run("Builder-1", "git push origin feature/ORD-1-x").unwrap_err();
        assert!(refused.contains("opens its pull request once the person agrees"), "{refused}");
        assert!(s.run("Builder-1", "gh pr create").is_err());
    }

    #[test]
    fn commands_that_reach_outside_are_refused_however_they_are_wrapped() {
        let s = scene();
        for line in [
            "git push",
            "npm test && git push origin main",
            "bash -lc 'git push'",
            "echo $(git push)",
            "echo \"`git push`\"",
            "FOO=1 timeout 30 git push",
            "git -C . push --force",
            "git reset --hard HEAD~3",
            "git clean -fdx",
            "git branch -D main",
            "git -c alias.x=push x",
            "npm publish",
            "pnpm run deploy",
            "sudo ls",
            "gh pr merge 4",
            "curl -X POST https://example.com -d @src/a",
            "curl -d x http://localhost@example.com/",
            "cat .env",
            "cat < .env.local",
            "echo $GITHUB_TOKEN",
            "env",
            "ps eww 1",
            "cat ~/.ssh/config",
            "echo x > src/cart.ts",
            "echo x >> ../../shop/readme.md",
            "rm -rf src",
            "sed -i '' s/a/b/ src/cart.ts",
            "sed -i -e s/a/b/ -e s/c/d/ src/cart.ts",
            "cd .. && rm -rf two",
            "tee $OUT",
            "find . -name '*.ts' -delete",
            "node -e \"require('fs').writeFileSync('.openidea/factory/plan.md','')\"",
            "echo 'unclosed",
            "X=$GITHUB_TOKEN; echo $X",
            "set",
            "export -p",
            "git reflog expire --all",
            "git clone . ../other",
            "git clone 'ext::sh -c id' /tmp/x",
            "git clone -c core.fsmonitor=x . /tmp/x",
            "D=$(mktemp -d src/x.XXXX); rm -rf \"$D\"",
            "D=$(mktemp -d); D=src; rm -rf \"$D\"",
            "D=$(mktemp -d); for D in src; do rm -rf \"$D\"; done",
            "D=/tmp/x; read D; rm -rf $D/src",
            "D=/tmp/x; rm -rf $D/../../etc",
            "D=src; rm -rf \"$D\"",
            "rm -rf \"$(echo src)\"",
        ] {
            assert!(s.run("Builder-1", line).is_err(), "{line}");
        }
    }

    #[test]
    fn everyday_work_is_not_in_the_way() {
        let s = scene();
        for line in [
            "npm test -- --watch=false 2>&1 | tail -40",
            "cargo build --release",
            "git add -A && git commit -m \"Pay: take the card's last digits; keep $ signs\"",
            "git diff --stat HEAD~1",
            "git branch --show-current",
            "echo 'costs $TOKEN' > src/pay/note.txt",
            "grep -rn 'a > b' src",
            "curl -s http://localhost:3000/health",
            "curl -X POST http://127.0.0.1:3000/pay -d '{}'",
            "mkdir -p src/pay/new && touch src/pay/new/a.ts",
            "rm -rf node_modules dist",
            "cat .env.example",
            "cat .openidea/factory/plan.md",
            "set -euo pipefail; npm test",
            "git reflog -5 --date=iso",
            "git clone --depth 1 . /tmp/factory-look",
            "cd /tmp && git clone -q https://example.org/a.git",
            "cat <<'EOF' > src/pay/b.ts\nrm -rf /\nEOF\ngit status",
            "npm run build > /dev/null",
            "sed -i '' s/a/b/ src/pay/a.ts",
        ] {
            assert_eq!(s.run("Builder-1", line), Ok(()), "{line}");
        }
        for line in [
            "D=$(mktemp -d); cp -R src test \"$D/\" && echo x > \"$D/src/a.ts\" && (cd \"$D\" && npm test); rm -rf \"$D\"",
            "npm test > \"${TMPDIR:-/tmp}/out.txt\" 2>&1; grep -q ok \"${TMPDIR:-/tmp}/out.txt\"",
            "COPY=/tmp/copy; mkdir -p $COPY && touch ${COPY}/x",
        ] {
            assert_eq!(s.run("Tester-1", line), Ok(()), "{line}");
        }
        assert_eq!(s.run("Tester-1", "npm test"), Ok(()));
        assert!(s.run("Tester-1", "git commit -am fix").is_err());
    }

    #[test]
    fn godot_opens_no_window_of_its_own() {
        let s = scene();
        for line in [
            "/Applications/Godot_mono.app/Contents/MacOS/Godot --path .",
            "godot --path . --script res://playtests/run.gd",
            "GODOT=/opt/godot4; $GODOT --path .",
            "\"${GODOT_BIN}\" -e",
            "cd src && timeout 60 Godot_v4.8-stable_mono_linux.x86_64 res://main.tscn",
            "bash -c 'nohup godot4 . &'",
            "open -a Godot project.godot",
            "open -n /Applications/Godot.app --args --path .",
            "open project.godot",
        ] {
            for who in ["Builder-1", "Tester-1"] {
                let refused = s.run(who, line).unwrap_err();
                assert!(refused.contains("game_run") && refused.contains("--headless"), "{line}: {refused}");
            }
        }
        for line in [
            "godot --headless --path . --script res://playtests/run.gd",
            "/Applications/Godot_mono.app/Contents/MacOS/Godot --version",
            "GODOT=/opt/godot4; $GODOT --headless --import --path .",
            "grep -rn godot src",
            "which godot",
            "./tools/godot-check.sh",
        ] {
            assert_eq!(s.run("Tester-1", line), Ok(()), "{line}");
        }
    }

    #[test]
    fn a_builder_takes_back_its_own_changes_and_stays_on_its_branch() {
        let s = scene();
        std::fs::write(s.ground.worktree.join("src/pay.ts"), "").unwrap();
        for line in ["git checkout src/pay.ts", "git checkout -- src/pay.ts", "git restore src/pay.ts"] {
            assert_eq!(s.run("Builder-1", line), Ok(()), "{line}");
        }
        for line in ["git checkout main", "git checkout -b other", "git checkout", "git checkout main src/pay.ts"] {
            assert!(s.run("Builder-1", line).is_err(), "{line}");
        }
        assert!(s.run("Tester-1", "git checkout src/pay.ts").is_err());
    }

    #[test]
    fn a_grant_for_a_command_opens_that_command_only() {
        let mut s = scene();
        s.grant("Run", "git push origin preview");
        assert_eq!(s.run("Builder-1", "git push  origin preview"), Ok(()));
        assert!(s.run("Builder-1", "git push origin main").is_err());
        assert!(s.run("Builder-1", "git push origin preview --force").is_err());
        assert!(s.run("Tester-1", "git push origin preview").is_err());
    }

    /// A project with the member's worktree on `factory/1`, and what the guard says to a line there.
    struct Leaving {
        _project: crate::factory::versions::tests::Project,
        ground: Ground,
    }

    impl Leaving {
        fn new() -> Self {
            let mut project = project();
            let worktree = project.worktree(1);
            let ground = Ground {
                worktree,
                root: project.root.clone(),
                worktrees: project.worktrees.clone(),
                others: Vec::new(),
                data: project.dir.path().join("data"),
                home: None,
            };
            Self { _project: project, ground }
        }
        fn step(&self, text: &str) -> String {
            std::fs::write(self.ground.worktree.join("order.ts"), text).unwrap();
            commit(&self.ground.worktree, "Read the token")
        }
        /// A secret in one commit, taken out again in the next.
        fn secret_step(&self) -> String {
            let held = self.step(&format!("const token: string = \"{}\";\n", ["f2Lm9Pz4", "Rt8Wn3Vb"].concat()));
            self.step("export const token = () => process.env.TOKEN;\n");
            held
        }
        fn run(&self, line: &str, not_secret: &BTreeSet<String>) -> Result<(), String> {
            let sending = sendings(line, &self.ground.worktree, None);
            holds_nothing(&self.ground, &sending, "main", false, not_secret).map_err(|e| e.message)
        }
    }

    const SENDING: &[&str] = &[
        "git push",
        "git push origin",
        "git push -u origin HEAD",
        "git push --force-with-lease https://git.example.com/orders.git factory/1:preview",
        "git push origin +HEAD:refs/heads/preview",
        "git push -o ci.skip origin HEAD~1",
        "git push origin --all",
        "git push --mirr origin",
        "git push origin 'refs/heads/*:refs/heads/*'",
        "git push origin :",
        "git push origin $BRANCH",
        "git --no-pager -C . push",
        "git -c push.default=matching push",
        "git -c alias.x=push x",
        "git send-pack origin factory/1",
        "git subtree push --prefix=src origin preview",
        "git submodule foreach 'git push'",
        "/usr/libexec/git-core/git-push origin HEAD",
        "git.exe push",
        "$(which git) push",
        "npm test && git push",
        "bash -lc 'cd . && git push'",
        "FOO=1 timeout -s KILL 30 git push",
        "echo factory/1 | xargs git push origin",
        "gh pr create --fill",
        "gh pr new --title status",
        "gh repo create orders --source=. --push",
        "glab mr create --push",
        "hub pull-request",
        "az repos pr create --source-branch factory/1",
        "jj git push",
    ];

    #[test]
    fn nothing_that_sends_commits_runs_while_a_step_holds_a_secret() {
        let l = Leaving::new();
        let none = BTreeSet::new();
        l.step("export const token = 1;\n");
        for line in SENDING {
            assert_eq!(l.run(line, &none), Ok(()), "{line}");
        }
        l.secret_step();
        for line in SENDING {
            let refused = l.run(line, &none).unwrap_err();
            assert_eq!(
                refused,
                "An earlier commit on this branch holds a secret in order.ts, line 1. Nothing was pushed or merged. \
                 Hand over again, so that the commits are made without it.",
                "{line}"
            );
        }
        for line in [
            "git status",
            "git log origin/main..HEAD",
            "git commit -m 'git push'",
            "git stash push",
            "git fetch origin",
            "cd /tmp && git clone -q https://example.org/a.git",
            "mkdir -p new && cd new && git init",
            "git push origin --delete preview",
            "echo git push",
            "gh pr view 4",
            "gh issue create --title Soup",
            "npm test",
        ] {
            assert_eq!(l.run(line, &none), Ok(()), "{line}");
        }
        // The person said that this value is no secret.
        let text = format!("const token: string = \"{}\";\n", ["f2Lm9Pz4", "Rt8Wn3Vb"].concat());
        let print = ide_factory::secrets::scan("order.ts", &text).remove(0).print;
        assert_eq!(l.run("git push", &[print].into()), Ok(()));
    }

    #[test]
    fn a_push_of_another_branch_is_looked_at_too() {
        let l = Leaving::new();
        let (at, none) = (&l.ground.worktree, BTreeSet::new());
        let held = l.secret_step();
        git_in(at, &["branch", "try", &held]);
        git_in(at, &["reset", "-q", "--hard", "main"]);
        // Whatever the computer's own settings say.
        git_in(at, &["config", "push.default", "simple"]);
        git_in(at, &["config", "push.followTags", "false"]);
        assert_eq!(l.run("git push", &none), Ok(()));
        assert_eq!(l.run("git push origin HEAD:preview", &none), Ok(()));
        for line in [
            "git push origin try",
            "git push origin HEAD +try:preview",
            &format!("git push origin {held}:refs/heads/preview"),
            "git push --all",
            "gh pr create --head=try",
            "gh pr create --head ida:try",
        ] {
            assert!(l.run(line, &none).unwrap_err().contains("holds a secret in order.ts"), "{line}");
        }
        // Git is set up to send more, or has a name of its own for it.
        git_in(at, &["config", "alias.out", "push origin try"]);
        assert!(l.run("git out", &none).unwrap_err().contains("holds a secret"));
        git_in(at, &["config", "push.default", "matching"]);
        assert!(l.run("git push", &none).unwrap_err().contains("holds a secret"));
    }

    #[test]
    fn a_refused_push_names_the_branch_that_holds_the_secret() {
        let l = Leaving::new();
        let (at, none) = (&l.ground.worktree, BTreeSet::new());
        let held = l.secret_step();
        assert!(l.run("git push --all", &none).unwrap_err().starts_with("An earlier commit on this branch holds"));
        git_in(at, &["branch", "factory/2"]);
        git_in(at, &["reset", "-q", "--hard", "main"]);
        let says = |name: &str| {
            format!(
                "An earlier commit on {name} holds a secret in order.ts, line 1. Nothing was pushed. Send only your own \
                 branch, or wait until the work on {name} is handed over again without the secret."
            )
        };
        for line in
            ["git push --all", "git push --mirror", "git push origin factory/2", "gh pr create --head factory/2"]
        {
            assert_eq!(l.run(line, &none), Err(says("the branch factory/2")), "{line}");
        }
        assert_eq!(l.run(&format!("git push origin {held}:refs/heads/x"), &none), Err(says(&held)));
        git_in(at, &["branch", "-D", "factory/2"]);
        git_in(at, &["tag", "try-1", &held]);
        assert_eq!(l.run("git push --tags", &none), Err(says("the tag try-1")));
    }

    /// The project of `Leaving` with a remote that is a folder, and a script in the workspace.
    #[cfg(unix)]
    struct Remote {
        l: Leaving,
        origin: PathBuf,
    }

    #[cfg(unix)]
    impl Remote {
        fn new() -> Self {
            let l = Leaving::new();
            let root = l.ground.root.clone();
            let origin = bare(&root, "origin.git");
            git_in(&root, &["remote", "add", "origin", origin.to_str().unwrap()]);
            git_in(&root, &["push", "-q", "origin", "main"]);
            l.step("export const token = 1;\n");
            Self { l, origin }
        }
        /// Runs `text` as a script of the project, with pushing closed or not.
        fn script(&self, text: &str, closed: bool) -> (bool, String) {
            let at = &self.l.ground.worktree;
            std::fs::write(at.join("release.sh"), text).unwrap();
            let env = if closed { without_push(at, &[]) } else { Vec::new() };
            let mut sh = std::process::Command::new("sh");
            let out = sh.arg("release.sh").current_dir(at).envs(env).output().unwrap();
            (out.status.success(), String::from_utf8_lossy(&out.stderr).into_owned())
        }
    }

    #[cfg(unix)]
    fn bare(root: &Path, name: &str) -> PathBuf {
        let at = root.parent().unwrap().join(name);
        git_in(root, &["init", "-q", "--bare", "-b", "main", at.to_str().unwrap()]);
        at
    }

    #[cfg(unix)]
    fn branches(repository: &Path) -> String {
        git_in(repository, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])
    }

    #[cfg(unix)]
    #[test]
    fn a_script_cannot_push_and_can_fetch() {
        let r = Remote::new();
        let address = r.origin.to_str().unwrap();
        for line in [
            "git push origin HEAD".to_owned(),
            "git push --all origin".to_owned(),
            format!("git push '{address}' HEAD:refs/heads/preview"),
            format!("git push '{}' HEAD:refs/heads/preview", address.trim_end_matches(".git")),
        ] {
            let (went, said) = r.script(&line, true);
            assert!(!went && said.contains("openidea-factory-no-push"), "{line}: {said}");
        }
        assert_eq!(branches(&r.origin), "main");
        for line in [
            "git fetch origin",
            "git ls-remote --exit-code origin main",
            "git clone -q \"$(git remote get-url origin)\" tmp/copy",
        ] {
            let (went, said) = r.script(line, true);
            assert!(went, "{line}: {said}");
        }
        // A repository a test makes pushes to its own remote.
        let own = "git init -q --bare tmp/its.git && git push -q ./tmp/its.git HEAD:refs/heads/x";
        let (went, said) = r.script(own, true);
        assert!(went, "{said}");
        // The same script goes through without the settings, so it is they that stop it.
        assert!(r.script("git push -q origin HEAD", false).0);
        assert_eq!(branches(&r.origin), "factory/1\nmain");
    }

    #[cfg(unix)]
    #[test]
    fn a_remote_with_an_address_of_its_own_for_pushing_is_closed_too() {
        let r = Remote::new();
        let root = &r.l.ground.root;
        let other = bare(root, "inbox.git");
        git_in(root, &["remote", "set-url", "--push", "origin", other.to_str().unwrap()]);
        let (went, said) = r.script("git push origin HEAD", true);
        assert!(!went && said.contains("openidea-factory-no-push"), "{said}");
        assert_eq!(branches(&other), "");
        assert!(r.script("git fetch origin", true).0);

        // The same address twice: only its name tells a push from a fetch, and only a newer Git takes that.
        git_in(root, &["remote", "set-url", "--push", "origin", r.origin.to_str().unwrap()]);
        assert!(r.script("git fetch origin", true).0);
        if git::version(root).unwrap() >= (2, 46) {
            assert!(!r.script("git push origin HEAD", true).0);
            assert_eq!(branches(&r.origin), "main");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_rule_of_the_person_for_pushing_does_not_open_it() {
        let r = Remote::new();
        let root = &r.l.ground.root;
        let other = bare(root, "inbox.git");
        let rule = format!("url.{}.pushInsteadOf", other.display());
        git_in(root, &["config", &rule, r.origin.to_str().unwrap()]);
        assert!(!r.script("git push origin HEAD", true).0);
        assert_eq!(branches(&other), "");
        assert!(r.script("git push -q origin HEAD", false).0, "the rule itself works");
        assert_eq!(branches(&other), "factory/1");
    }

    #[test]
    fn the_settings_join_those_that_are_there_and_repeat_no_sign_in() {
        let l = Leaving::new();
        let (root, at) = (&l.ground.root, &l.ground.worktree);
        let given =
            [("GIT_CONFIG_COUNT", "1"), ("GIT_CONFIG_KEY_0", "maintenance.auto"), ("GIT_CONFIG_VALUE_0", "false")];
        let given = given.map(|(name, value)| (name.to_owned(), value.to_owned()));
        assert!(without_push(at, &given).is_empty(), "no remote, nothing to close");

        let word = ["f2Lm9Pz4", "Rt8Wn3Vb"].concat();
        git_in(root, &["remote", "add", "origin", &format!("https://ida:{word}@git.example.com/orders.git")]);
        git_in(root, &["remote", "add", "spare", "git@git.example.com:spare/orders.git"]);
        let env = without_push(at, &given);
        let has = |name: &str, value: &str| env.contains(&(name.to_owned(), value.to_owned()));
        assert!(has("GIT_CONFIG_COUNT", "3") && !env.iter().any(|(name, _)| name == "GIT_CONFIG_KEY_0"), "{env:?}");
        assert!(has("GIT_CONFIG_KEY_1", "url.openidea-factory-no-push://.pushInsteadOf"));
        assert!(has("GIT_CONFIG_VALUE_1", "git@git.example.com:spare/orders") && has("GIT_CONFIG_VALUE_2", "https://"));
        assert!(!env.iter().any(|(_, value)| value.contains(&word)));
    }

    #[test]
    fn the_factory_carries_out_a_plain_push_only() {
        let read = |line: &str| Push::read(line).ok().map(|p| (p.remote, p.from, p.to));
        let push = |from: &str, to: Option<&str>| Some(("origin".to_owned(), from.to_owned(), to.map(str::to_owned)));
        assert_eq!(read("git push origin preview"), push("preview", None));
        assert_eq!(read("git push -u  origin HEAD:preview"), push("HEAD", Some("preview")));
        for line in [
            "git push",
            "git push origin",
            "git push --force origin preview",
            "git push origin +preview",
            "git push origin :preview",
            "git push origin a b",
            "git push origin $BRANCH",
            "git -C .. push origin preview",
            "npm test && git push origin preview",
            "git push origin preview > out.txt",
        ] {
            assert_eq!(read(line), None, "{line}");
        }
        let sending = |line: &str| sendings(line, Path::new("/"), None).iter().any(Sending::pushes);
        assert!(sending("git push origin preview") && sending("npm test && git push"));
        assert!(!sending("gh pr create --fill") && !sending("git stash"));
    }

    #[cfg(unix)]
    #[test]
    fn a_checked_push_goes_out_from_the_factory() {
        let r = Remote::new();
        let ground = &r.l.ground;
        let push = Push::read("git push origin HEAD:preview").unwrap();
        let (branch, commit, to) = push.resolve(ground).unwrap();
        assert_eq!((branch.as_str(), to.as_str()), ("factory/1", "preview"));
        committer::may_leave(&ground.root, "main", false, &commit, &BTreeSet::new()).unwrap();
        // What is committed after the look stays here.
        r.l.secret_step();
        push.send(&ground.root, &branch, &commit, &to, &CancellationToken::new()).unwrap();
        assert_eq!(branches(&r.origin), "main\npreview");
        assert_eq!(git_in(&r.origin, &["rev-parse", "preview"]), commit);

        let (_, now, _) = push.resolve(ground).unwrap();
        let refused = committer::may_leave(&ground.root, "main", false, &now, &BTreeSet::new()).unwrap_err();
        assert!(refused.message.contains("holds a secret in order.ts"), "{}", refused.message);
        assert!(Push::read("git push elsewhere HEAD").unwrap().resolve(ground).is_err());
        assert!(Push::read(&format!("git push origin {commit}")).unwrap().resolve(ground).is_err());
    }

    #[test]
    fn a_push_that_cannot_be_looked_at_is_refused() {
        let l = Leaving::new();
        let other = l.ground.worktrees.join("copy");
        git_in(&l.ground.root, &["clone", "-q", ".", other.to_str().unwrap()]);
        for line in [
            "git push origin no-such-branch",
            "cd $WHERE && git push",
            "cd ../copy && git push",
            "git -C ../copy push",
            "git --git-dir=../copy/.git push",
            "GIT_DIR=../copy/.git git push",
            "git push origin 'main",
            "git commit -qam Soup && git push",
        ] {
            assert_eq!(l.run(line, &BTreeSet::new()), Err(UNSEEN.to_owned()), "{line}");
        }
    }

    #[test]
    fn a_program_that_sends_commits_needs_the_persons_word() {
        let mut s = scene();
        for line in
            ["/usr/libexec/git-core/git-push origin", "git.exe push", "$(which git) push", "hub push", "jj git push"]
        {
            assert!(s.run("Builder-1", line).is_err(), "{line}");
        }
        let line = "gh pr create --title status";
        assert!(s.run("Builder-1", line).is_err());
        s.grant("Run", line);
        assert_eq!(s.run("Builder-1", line), Ok(()));
        assert_eq!(s.run("Builder-1", "gh pr view 4"), Ok(()));
    }

    #[test]
    fn a_seat_that_ended_or_a_pause_stops_every_call() {
        let mut s = scene();
        assert_eq!(s.ask("Builder-1", "Read", json!({ "file_path": "src/pay/a.ts" })), Ok(()));
        assert!(s.ask("Builder-1", "mcp__OpenIDEA__replace_in_file", json!({})).is_err());
        assert_eq!(s.ask("Builder-1", "mcp__OpenIDEA__browser_click", json!({})), Ok(()));
        assert!(s.ask("Builder-1", "mcp__gmail__send_message", json!({})).is_err());
        s.state.paused = true;
        assert!(s.ask("Builder-1", "Read", json!({ "file_path": "src/pay/a.ts" })).is_err());
        // The Lead still reads, to answer the person.
        assert_eq!(s.ask("Lead", "Read", json!({ "file_path": "src/pay/a.ts" })), Ok(()));
        let refused = s.ask("Lead", "Write", json!({ "file_path": "docs/plan.md" })).unwrap_err();
        assert_eq!(refused, ide_factory::policy::PAUSED);
        s.state.paused = false;
        let task = s.state.member("Builder-1").unwrap().task;
        s.state.book.held.insert("Builder-1".into(), task.unwrap());
        let refused = s.ask("Builder-1", "Read", json!({ "file_path": "src/pay/a.ts" })).unwrap_err();
        assert!(refused.contains("taken over"), "{refused}");
        s.state.book.held.clear();
        s.holder = Some("s2");
        assert!(s.ask("Builder-1", "Read", json!({ "file_path": "src/pay/a.ts" })).is_err());
        s.holder = None;
        s.state.members.clear();
        assert!(s.ask("Builder-1", "mcp__OpenIDEAFactory__board_read", json!({})).is_err());
    }
}
