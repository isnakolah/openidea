//! An agent that works through the IDE (the `workbench` tool profile) prepares commits and the
//! user makes them. Prevention covers the ordinary ways a command it runs would commit, move a
//! branch, tag or push in the project's own repositories; anything that still gets through is
//! detected and shown ([`super::git_watch`]). Other repositories (a scratch repository a test
//! makes, a clone, a dependency fetched over git) are never in the way.
//!
//! - A command line that plainly runs one of those git commands, in command position, in a
//!   project repository, is refused before it starts, saying what and why. When the line leaves
//!   it unclear (a variable for the folder, a script), it runs and the next layers decide.
//! - Git itself refuses inside the processes (a script, `sh -c`, an alias): their environment
//!   points `core.hooksPath` (through `GIT_CONFIG_COUNT`) at the IDE's hooks and lists the
//!   project's repositories in [`REPOS_ENV`]. In those repositories the `reference-transaction`
//!   hook rejects a change to a local branch and a tag made other than by a fetch, and `pre-push`
//!   rejects a push. Elsewhere, and for every other hook, the repository's own hooks run as usual.
//!
//! Not prevented, only detected: a process that sets git's configuration on its own command line
//! (`git -c core.hooksPath=…`) or clears its environment, writes `.git/refs` itself or uses
//! another git implementation (libgit2, JGit); a push that skips hooks (`--no-verify`); builds
//! (`build_project`), whose processes the build system starts; commands in a dev container, where
//! the hooks don't exist. Not detected either: a hosting API call, a push to a URL that leaves no
//! remote-tracking branch.

use crate::mcp::tool::Call;
use ide_core::{IdeError, IdeResult};
use std::path::{Path, PathBuf};

/// The project's repositories, one per line, for the hooks: each repository's common directory,
/// as git spells real paths. (A repository made later, say by `git init` in the project, isn't
/// listed: the detection sees it.)
pub(crate) const REPOS_ENV: &str = "OPENIDEA_AGENT_GIT_REPOS";

/// What a refused command would have done.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Write {
    /// Make a commit or move a branch.
    Commit,
    Tag,
    Push,
}

/// Global options of `git` that take the next word as their value.
const OPTIONS_WITH_VALUE: [&str; 7] =
    ["-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"];

/// Functions shared by the hooks: whether git runs in one of the project's repositories, and
/// running the repository's own hook of a name.
const COMMON: &str = r#"
nl='
'
in_project() {
  [ -n "$OPENIDEA_AGENT_GIT_REPOS" ] || return 1
  common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  case "$nl$OPENIDEA_AGENT_GIT_REPOS$nl" in *"$nl$common$nl"*) return 0 ;; esac
  return 1
}
own_hook() {
  own=$(GIT_CONFIG_COUNT=0 git config --path core.hooksPath 2>/dev/null)
  if [ -z "$own" ]; then own="$(GIT_CONFIG_COUNT=0 git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/hooks"; fi
  [ "$own" != "$(dirname "$0")" ] && [ -x "$own/$1" ] && printf '%s' "$own/$1"
}
"#;

/// Every hook git runs that isn't one of the IDE's: the repository's own runs.
const DISPATCH: &str = r#"
hook=$(own_hook "${0##*/}") || exit 0
exec "$hook" "$@"
"#;

const REFERENCE_TRANSACTION: &str = r#"
by_fetch() {
  case "$GIT_REFLOG_ACTION" in fetch*|pull*|clone*) echo yes; return ;; esac
  set -f
  set -- $(ps -o args= -p "$PPID" 2>/dev/null)
  # Without `ps` nothing tells: the change is left to the IDE's detection.
  [ $# -gt 0 ] || { echo yes; return; }
  shift
  while [ $# -gt 0 ]; do
    case "$1" in
      -c|-C|--git-dir|--work-tree|--namespace|--exec-path|--config-env) shift; [ $# -gt 0 ] && shift ;;
      -*) shift ;;
      fetch|pull|clone|remote|submodule) echo yes; return ;;
      *) echo no; return ;;
    esac
  done
  echo no
}
state=$1
input=$(cat)
branches=
tags=
if [ "$state" = prepared ] && in_project; then
  fetching=
  while read -r old new ref; do
    # The same id on both sides only verifies a ref, unless it is the null id: a deletion.
    if [ "$old" = "$new" ]; then case "$old" in *[!0]*) continue ;; esac; fi
    case "$ref" in
      refs/heads/*) branches="$branches ${ref#refs/heads/}" ;;
      refs/tags/*)
        [ -n "$fetching" ] || fetching=$(by_fetch)
        [ "$fetching" = yes ] || tags="$tags ${ref#refs/tags/}" ;;
    esac
  done <<EOF
$input
EOF
fi
if [ -n "$branches$tags" ]; then
  what=
  [ -n "$branches" ] && what="branch$branches"
  [ -n "$tags" ] && what="${what:+$what, }tag$tags"
  echo "OpenIDEA: refused to change $what in the project's repository $common: commands an agent runs don't commit, move branches or tag there. Call prepare_commit with the message and the files; the user commits in the Commit window." >&2
  exit 1
fi
hook=$(own_hook reference-transaction) || exit 0
if [ -n "$input" ]; then printf '%s\n' "$input"; fi | "$hook" "$@"
"#;

const PRE_PUSH: &str = r#"
input=$(cat)
if in_project; then
  echo "OpenIDEA: refused to push from the project's repository $common: pushing is the user's. Tell the user the work is ready to push." >&2
  exit 1
fi
hook=$(own_hook pre-push) || exit 0
if [ -n "$input" ]; then printf '%s\n' "$input"; fi | "$hook" "$@"
"#;

/// The hooks git runs, client and server side (a push to a repository on this machine runs the
/// receiving side's hooks in the same environment).
const HOOK_NAMES: [&str; 25] = [
    "applypatch-msg",
    "pre-applypatch",
    "post-applypatch",
    "pre-commit",
    "pre-merge-commit",
    "prepare-commit-msg",
    "commit-msg",
    "post-commit",
    "pre-rebase",
    "post-checkout",
    "post-merge",
    "pre-push",
    "pre-auto-gc",
    "post-rewrite",
    "sendemail-validate",
    "post-index-change",
    "reference-transaction",
    "push-to-checkout",
    "pre-receive",
    "update",
    "proc-receive",
    "post-receive",
    "post-update",
    "p4-pre-submit",
    "p4-post-changelist",
];

/// Whether `call` comes from an agent session that works through the IDE.
fn guarded(call: &Call) -> bool {
    call.caller_session.as_ref().is_some_and(|c| c.workbench)
}

/// The project's repositories as [`REPOS_ENV`] lists them: the common directory of every
/// repository a session root or a VCS root of the project is in.
pub(crate) fn project_repos(roots: &[PathBuf], vcs_roots: &[PathBuf]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for dir in roots.iter().chain(vcs_roots) {
        if let Some(common) = ide_vcs::ref_state::common_dir(dir) {
            out.push(common.to_string_lossy().into_owned());
        }
    }
    out.sort();
    out.dedup();
    out
}

/// The folders whose repositories are the project's for `call`: its root, the trusted projects
/// attached to it, and the project's VCS roots.
pub(crate) fn session_roots(call: &Call) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut roots = vec![call.root().to_path_buf()];
    roots.extend(call.trusted_attachments());
    let vcs = call.project().repos.read().roots();
    (roots, vcs)
}

async fn repos_of(call: &Call) -> IdeResult<Vec<String>> {
    let (roots, vcs) = session_roots(call);
    call.host().blocking(move || Ok(project_repos(&roots, &vcs))).await
}

/// Refuses `command` (run in `cwd`, `None` when unknown) when the caller works through the IDE
/// and it plainly commits, moves a branch, tags or pushes in one of the project's repositories.
pub(crate) async fn refuse_git_writes(call: &Call, command: &str, cwd: Option<&Path>) -> IdeResult<()> {
    if !guarded(call) {
        return Ok(());
    }
    let found = git_writes(command, cwd);
    if found.is_empty() {
        return Ok(());
    }
    let repos = repos_of(call).await?;
    let refused = call
        .host()
        .blocking(move || {
            Ok(found.into_iter().find_map(|w| {
                let common = ide_vcs::ref_state::common_dir(&w.dir)?.to_string_lossy().into_owned();
                repos.contains(&common).then_some((w, common))
            }))
        })
        .await?;
    let Some((w, common)) = refused else { return Ok(()) };
    let repo = Path::new(&common);
    let repo = repo.parent().filter(|_| repo.ends_with(".git")).unwrap_or(repo);
    let shown = match call.display(repo) {
        s if s.is_empty() => "the project's repository".to_owned(),
        s => format!("the project's repository {s}"),
    };
    let sub = w.sub;
    Err(IdeError::invalid(match w.write {
        Write::Commit => format!(
            "`git {sub}` was not run: it would commit or move a branch in {shown}, and commits are the user's. Call \
             prepare_commit with the message and the files; the user commits in the Commit window."
        ),
        Write::Tag => format!(
            "`git {sub}` was not run: it would create or delete a tag in {shown}, and tags are the user's. Listing \
             tags (`git tag`, `git tag -l`, `git tag -n`) works."
        ),
        Write::Push => format!(
            "`git {sub}` was not run: pushing from {shown} is the user's. Prepare the commit with prepare_commit and \
             tell the user it is ready to push."
        ),
    }))
}

/// Adds to `env` what makes git refuse to commit, move a branch, tag or push in the project's
/// repositories, in the processes of a caller that works through the IDE.
pub(crate) async fn guard_env(call: &Call, env: &mut Vec<(String, String)>) -> IdeResult<()> {
    if !guarded(call) {
        return Ok(());
    }
    let data_dir = call.host().data_dir.clone();
    let hooks = call.host().blocking(move || install_hooks(&data_dir)).await?;
    let repos = repos_of(call).await?;
    env.retain(|(key, _)| !key.starts_with("GIT_CONFIG_") && key != REPOS_ENV);
    env.extend(git_env(&hooks, &repos));
    Ok(())
}

/// [`refuse_git_writes`] and [`guard_env`] for a run or debug configuration.
pub(crate) async fn guard_config(call: &Call, config: &mut ide_run::RunConfig) -> IdeResult<()> {
    if !guarded(call) {
        return Ok(());
    }
    let line =
        std::iter::once(config.command.as_str()).chain(config.args.iter().map(String::as_str)).collect::<Vec<_>>();
    let cwd = config.cwd.as_deref().map(|p| call.root().join(p)).unwrap_or_else(|| call.root().to_path_buf());
    refuse_git_writes(call, &line.join(" "), Some(&cwd)).await?;
    let mut env: Vec<(String, String)> = std::mem::take(&mut config.env).into_iter().collect();
    guard_env(call, &mut env).await?;
    config.env = env.into_iter().collect();
    Ok(())
}

/// The variables pointing git at the hooks in `hooks`, and listing the project's `repos`.
fn git_env(hooks: &Path, repos: &[String]) -> Vec<(String, String)> {
    vec![
        ("GIT_CONFIG_COUNT".to_owned(), "1".to_owned()),
        ("GIT_CONFIG_KEY_0".to_owned(), "core.hooksPath".to_owned()),
        ("GIT_CONFIG_VALUE_0".to_owned(), hooks.to_string_lossy().into_owned()),
        (REPOS_ENV.to_owned(), repos.join("\n")),
    ]
}

/// Whether this machine's git runs the hooks the guard needs: `reference-transaction` came in
/// 2.28 and the hooks' `rev-parse --path-format` in 2.31. An older git lets every command
/// through them; only the detection ([`super::git_watch`]) then sees what changed.
fn git_runs_the_hooks() -> bool {
    static CHECKED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *CHECKED.get_or_init(|| {
        let out = std::process::Command::new("git").arg("--version").output().ok();
        let version = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        let numbers: Vec<u32> = version
            .split_whitespace()
            .nth(2)
            .unwrap_or_default()
            .split('.')
            .take(2)
            .map_while(|n| n.parse().ok())
            .collect();
        let new_enough = matches!(numbers[..], [major, minor] if (major, minor) >= (2, 31));
        if !new_enough {
            tracing::warn!(
                "git {} is older than 2.31: agent commands are not stopped from committing or pushing by git hooks, \
                 only detected afterwards",
                version.trim()
            );
        }
        new_enough
    })
}

/// Writes the hooks under `data_dir` (when they are missing or differ) and returns their folder.
fn install_hooks(data_dir: &Path) -> IdeResult<PathBuf> {
    git_runs_the_hooks();
    let dir = data_dir.join("mcp").join("agent-git-hooks");
    std::fs::create_dir_all(&dir)?;
    for name in HOOK_NAMES {
        let body = match name {
            "reference-transaction" => REFERENCE_TRANSACTION,
            "pre-push" => PRE_PUSH,
            _ => DISPATCH,
        };
        let text = format!(
            "#!/bin/sh\n# OpenIDEA: in the project's repositories an agent session that works through the IDE \
             prepares commits; the user makes them and pushes.\n{COMMON}{body}"
        );
        let path = dir.join(name);
        if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            let tmp = dir.join(format!(".{name}.{}", std::process::id()));
            std::fs::write(&tmp, text)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))?;
            }
            std::fs::rename(&tmp, &path)?;
        }
    }
    Ok(dir)
}

/// A git command in a command line that would write: what, and the folder it runs in.
#[derive(Debug, PartialEq, Eq)]
struct GitWrite {
    sub: &'static str,
    write: Write,
    dir: PathBuf,
}

/// The git commands of `line` (run in `cwd`) that would commit, move a branch, tag or push,
/// with the folder each runs in. Only commands in command position count (`echo "git commit"`
/// does not); the line's `cd` and `git -C` are followed while their folders are plain words.
/// When the folder can't be known (`cd "$dir"`, a repository made earlier in the line), the
/// command is left out: the hooks and the detection decide.
fn git_writes(line: &str, cwd: Option<&Path>) -> Vec<GitWrite> {
    let mut found = Vec::new();
    let mut dir = cwd.map(Path::to_path_buf);
    for words in simple_commands(line) {
        command_writes(&words, &mut dir, &mut found, 0);
    }
    found
}

fn is_assignment(word: &str) -> bool {
    word.split_once('=').is_some_and(|(name, _)| {
        let mut chars = name.chars();
        chars.next().is_some_and(|c| c == '_' || c.is_ascii_alphabetic())
            && chars.all(|c| c == '_' || c.is_ascii_alphanumeric())
    })
}

fn program_name(word: &str) -> String {
    let name = word.rsplit(['/', '\\']).next().unwrap_or(word).to_ascii_lowercase();
    name.strip_suffix(".exe").map(str::to_owned).unwrap_or(name)
}

/// `dir` joined with the plain folder `to`, or `None` when `to` isn't a plain word.
fn change_dir(dir: &Option<PathBuf>, to: &str) -> Option<PathBuf> {
    if to.is_empty() || to == "-" || to.contains(['$', '`', '*', '?']) {
        return None;
    }
    let to = match to.strip_prefix('~') {
        Some(rest) if rest.is_empty() || rest.starts_with('/') => dirs::home_dir()?.join(rest.trim_start_matches('/')),
        Some(_) => return None,
        None => PathBuf::from(to),
    };
    if to.is_absolute() { Some(to) } else { dir.as_ref().map(|d| d.join(to)) }
}

/// Adds the writes of one simple command (its words unquoted) to `found`; `dir` follows `cd`.
fn command_writes(words: &[String], dir: &mut Option<PathBuf>, found: &mut Vec<GitWrite>, depth: usize) {
    if depth > 4 {
        return;
    }
    let mut i = 0;
    let at = |i: usize| words.get(i).map(String::as_str);
    // Redirections, assignments, reserved words and wrappers that run the rest as a command.
    loop {
        let Some(word) = at(i) else { return };
        let redirect = word.trim_start_matches(|c: char| c.is_ascii_digit());
        if redirect.starts_with(['<', '>']) || redirect.starts_with("&>") {
            // `>` alone takes the next word as its target.
            let bare = redirect.trim_start_matches(['<', '>', '&', '|']);
            i += if bare.is_empty() { 2 } else { 1 };
            continue;
        }
        if is_assignment(word)
            || matches!(
                word,
                "{" | "}" | "!" | "if" | "then" | "elif" | "else" | "do" | "while" | "until" | "fi" | "done"
            )
        {
            i += 1;
            continue;
        }
        match program_name(word).as_str() {
            "env" => {
                i += 1;
                while let Some(w) = at(i) {
                    match w {
                        "-u" | "--unset" | "-C" | "--chdir" | "-S" | "--split-string" => i += 2,
                        w if w.starts_with('-') || is_assignment(w) => i += 1,
                        _ => break,
                    }
                }
            }
            "command" | "builtin" | "exec" | "nohup" | "time" | "nice" | "sudo" | "doas" | "stdbuf" | "timeout" => {
                let timeout = program_name(word) == "timeout";
                i += 1;
                while let Some(w) = at(i) {
                    match w {
                        "-n" | "-u" | "-g" | "-a" | "-s" | "-k" | "--signal" | "--kill-after" => i += 2,
                        w if w.starts_with('-') => i += 1,
                        _ => break,
                    }
                }
                if timeout {
                    i += 1;
                }
            }
            _ => break,
        }
    }
    let program = program_name(&words[i]);
    let args = &words[i + 1..];
    match program.as_str() {
        "cd" | "pushd" => *dir = args.first().and_then(|to| change_dir(dir, to)),
        "sh" | "bash" | "zsh" | "dash" | "ksh" | "fish" => {
            let script = args.iter().position(|a| a.starts_with('-') && !a.starts_with("--") && a.contains('c'));
            if let Some(script) = script.and_then(|p| args.get(p + 1)) {
                let mut inner = dir.clone();
                for words in simple_commands(script) {
                    command_writes(&words, &mut inner, found, depth + 1);
                }
            }
        }
        "eval" => {
            let mut inner = dir.clone();
            for words in simple_commands(&args.join(" ")) {
                command_writes(&words, &mut inner, found, depth + 1);
            }
            *dir = inner;
        }
        "git" => {
            let mut j = 0;
            let mut git_dir = dir.clone();
            while let Some(arg) = args.get(j) {
                if let Some((option, value)) = arg.split_once('=')
                    && option == "--git-dir"
                {
                    git_dir = change_dir(&git_dir, value);
                    j += 1;
                } else if OPTIONS_WITH_VALUE.contains(&arg.as_str()) {
                    if matches!(arg.as_str(), "-C" | "--git-dir") {
                        git_dir = args.get(j + 1).and_then(|to| change_dir(&git_dir, to));
                    }
                    j += 2;
                } else if arg.starts_with('-') {
                    j += 1;
                } else {
                    break;
                }
            }
            let Some(sub) = args.get(j) else { return };
            let rest = &args[j + 1..];
            if matches!(sub.as_str(), "init" | "clone") {
                // A repository made here: what follows in this line may well run in it.
                *dir = None;
                return;
            }
            if let (Some((sub, write)), Some(dir)) = (refused_subcommand(sub, rest), git_dir) {
                found.push(GitWrite { sub, write, dir });
            }
        }
        _ => {}
    }
}

/// Whether `git <sub> <args>` would commit, move a branch, tag or push; `None` when it only reads,
/// fetches, stashes, switches to an existing branch or unstages, or when that can't be told.
fn refused_subcommand(sub: &str, args: &[String]) -> Option<(&'static str, Write)> {
    let has = |names: &[&str]| args.iter().any(|a| names.contains(&a.as_str()));
    if has(&["-h", "--help"]) {
        return None;
    }
    let stop = &["--abort", "--quit", "--show-current-patch"];
    let positional: Vec<&str> = args.iter().map(String::as_str).filter(|a| !a.starts_with('-')).collect();
    match sub.to_ascii_lowercase().as_str() {
        "commit" if !has(&["--dry-run"]) => Some(("commit", Write::Commit)),
        "push" if !has(&["-n", "--dry-run"]) => Some(("push", Write::Push)),
        "send-pack" if !has(&["--dry-run"]) => Some(("send-pack", Write::Push)),
        "pull" => Some(("pull", Write::Commit)),
        "merge" if !has(stop) => Some(("merge", Write::Commit)),
        "rebase" if !has(stop) && !has(&["--edit-todo"]) => Some(("rebase", Write::Commit)),
        "am" if !has(stop) => Some(("am", Write::Commit)),
        "cherry-pick" if !has(stop) && !has(&["-n", "--no-commit"]) => Some(("cherry-pick", Write::Commit)),
        "revert" if !has(stop) && !has(&["-n", "--no-commit"]) => Some(("revert", Write::Commit)),
        "reset" => reset_moves_branch(args).then_some(("reset", Write::Commit)),
        "update-ref" => {
            let target = positional.first().copied().unwrap_or("");
            let writes = has(&["--stdin"])
                || target == "HEAD"
                || target.starts_with("refs/heads/")
                || target.starts_with("refs/tags/");
            writes.then_some(("update-ref", Write::Commit))
        }
        "tag" => {
            let lists = args.iter().any(|a| {
                matches!(a.as_str(), "-l" | "--list" | "-v" | "--verify")
                    || a.starts_with("-n")
                    || ["--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--column"]
                        .iter()
                        .any(|o| a.starts_with(o))
            });
            (!lists && !positional.is_empty()).then_some(("tag", Write::Tag))
        }
        _ => None,
    }
}

/// Whether `git reset <args>` moves the branch: a mode with a revision other than HEAD, or a
/// plain revision (`HEAD~1`, a commit id). Unstaging (`git reset HEAD -- file`, `git reset file`)
/// and resetting files from a revision (`… -- paths`) don't.
fn reset_moves_branch(args: &[String]) -> bool {
    if args.iter().any(|a| a == "--" || a == "-p" || a == "--patch" || a.starts_with("--pathspec-from-file")) {
        return false;
    }
    let mode = args.iter().any(|a| matches!(a.as_str(), "--soft" | "--mixed" | "--hard" | "--merge" | "--keep"));
    let Some(target) = args.iter().find(|a| !a.starts_with('-')) else { return false };
    if matches!(target.as_str(), "HEAD" | "@") {
        return false;
    }
    let looks_like_revision = target.contains(['~', '^'])
        || target.contains("@{")
        || (target.len() >= 7 && target.len() <= 64 && target.chars().all(|c| c.is_ascii_hexdigit()));
    mode || looks_like_revision
}

/// The simple commands of a shell line, each as its words with quotes and escapes removed. A
/// command substitution (`$(…)`, backticks) is a command of its own; so is the script of
/// `sh -c` (see [`command_writes`]). Comments are left out.
pub(crate) fn simple_commands(line: &str) -> Vec<Vec<String>> {
    let mut commands = Vec::new();
    let mut words: Vec<String> = Vec::new();
    let mut word = String::new();
    let mut in_word = false;
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    let end_word = |words: &mut Vec<String>, word: &mut String, in_word: &mut bool| {
        if *in_word {
            words.push(std::mem::take(word));
            *in_word = false;
        }
    };
    let end_command = |commands: &mut Vec<Vec<String>>, words: &mut Vec<String>| {
        if !words.is_empty() {
            commands.push(std::mem::take(words));
        }
    };
    // The text of a substitution starting at `from` (after its opening), and where it ends.
    let substitution = |from: usize, close: char| -> (String, usize) {
        let mut depth = 0usize;
        let mut j = from;
        while j < chars.len() {
            match chars[j] {
                '\\' => j += 1,
                '(' if close == ')' => depth += 1,
                c if c == close => {
                    if depth == 0 {
                        return (chars[from..j].iter().collect(), j + 1);
                    }
                    depth -= 1;
                }
                _ => {}
            }
            j += 1;
        }
        (chars[from..].iter().collect(), chars.len())
    };
    let mut quote: Option<char> = None;
    while i < chars.len() {
        let c = chars[i];
        match (quote, c) {
            (Some('\''), '\'') => quote = None,
            (Some('\''), _) => word.push(c),
            (_, '$') if chars.get(i + 1) == Some(&'(') && chars.get(i + 2) != Some(&'(') => {
                let (inner, next) = substitution(i + 2, ')');
                commands.extend(simple_commands(&inner));
                word.push_str("$(…)");
                in_word = true;
                i = next;
                continue;
            }
            (_, '`') => {
                let (inner, next) = substitution(i + 1, '`');
                commands.extend(simple_commands(&inner));
                word.push_str("$(…)");
                in_word = true;
                i = next;
                continue;
            }
            (Some('"'), '"') => quote = None,
            (Some('"'), '\\') => {
                match chars.get(i + 1) {
                    Some(&n) if matches!(n, '"' | '\\' | '$' | '`') => word.push(n),
                    Some('\n') => {}
                    Some(&n) => {
                        word.push('\\');
                        word.push(n);
                    }
                    None => {}
                }
                i += 1;
            }
            (Some(_), _) => word.push(c),
            (None, '\'' | '"') => {
                quote = Some(c);
                in_word = true;
            }
            (None, '\\') => {
                match chars.get(i + 1) {
                    Some('\n') | None => {}
                    Some(&n) => {
                        word.push(n);
                        in_word = true;
                    }
                }
                i += 1;
            }
            (None, '#') if !in_word => {
                while i < chars.len() && chars[i] != '\n' {
                    i += 1;
                }
                continue;
            }
            (None, ' ' | '\t') => end_word(&mut words, &mut word, &mut in_word),
            // `2>&1`, `>&2` and `&>file` are redirections, not the `&` that ends a command.
            (None, '&') if word.ends_with(['<', '>']) || chars.get(i + 1) == Some(&'>') => {
                word.push(c);
                in_word = true;
            }
            (None, ';' | '&' | '|' | '\n' | '(' | ')') => {
                end_word(&mut words, &mut word, &mut in_word);
                end_command(&mut commands, &mut words);
            }
            (None, _) => {
                word.push(c);
                in_word = true;
            }
        }
        i += 1;
    }
    end_word(&mut words, &mut word, &mut in_word);
    end_command(&mut commands, &mut words);
    commands
}

#[cfg(test)]
mod tests {
    use super::*;

    fn writes(line: &str) -> Vec<(&'static str, Write)> {
        git_writes(line, Some(Path::new("/p"))).into_iter().map(|w| (w.sub, w.write)).collect()
    }

    #[test]
    fn only_git_writes_in_command_position_are_recognised() {
        for line in [
            "git commit -m x",
            "git -c user.name=a commit -am x",
            "/usr/bin/git -C sub push origin main",
            "npm test && git commit -am done",
            "sh -c \"git commit --no-verify -m x\"",
            "bash -lc 'cd sub; git push --force'",
            "git --git-dir .git --work-tree . reset --hard HEAD~1",
            "git tag v1",
            "git tag -d v1",
            "git tag -a v2 -m 'release'",
            "git merge feature",
            "git pull --rebase",
            "git cherry-pick abc",
            "git revert HEAD",
            "git am < patch",
            "git update-ref refs/heads/main HEAD~1",
            "git send-pack git@github.com:o/r.git main",
            "GIT.EXE COMMIT -m x",
            "env FOO=1 git commit -m x",
            "FOO=1 BAR=2 git commit -m x",
            "git -c core.hooksPath=/dev/null c\\ommit -m x",
            "echo \"$(git commit -m x)\"",
            "x=`git push`",
            "if git commit -m x; then :; fi",
            "git reset --soft HEAD~1",
            "git reset HEAD~1",
            "git reset --hard origin/main",
            "git commit --amend --no-edit",
            "eval 'git commit -m x'",
            "time git push",
            "nohup git push >/dev/null 2>&1 &",
            "(cd sub && git commit -m x)",
            "git rebase --continue",
            "git merge --continue",
        ] {
            assert!(!writes(line).is_empty(), "{line}");
        }
        for line in [
            "git status",
            "git diff HEAD",
            "git log --oneline -5",
            "git fetch origin",
            "git fetch --tags --prune",
            "git tag",
            "git tag --list",
            "git tag -n",
            "git tag -n5 -l 'v*'",
            "git tag --contains HEAD",
            "git show HEAD:src/a.rs",
            "cargo test",
            "echo commit",
            "echo \"git commit\"",
            "echo 'git push origin main'",
            "grep 'git push' README.md",
            "grep -rn \"git commit\" docs",
            "printf 'git commit\\n'",
            "git log --grep 'git commit'",
            "gitk --all",
            "legit commit",
            "git stash",
            "git stash list",
            "git checkout main",
            "git switch other",
            "git reset HEAD -- file",
            "git reset -- a.txt",
            "git reset a.txt",
            "git reset",
            "git reset --hard",
            "git merge --abort",
            "git rebase --abort",
            "git cherry-pick --quit",
            "git cherry-pick -n abc",
            "git commit --help",
            "git push --dry-run",
            "# git commit -m x",
            "ls # git push",
            "cd \"$dir\" && git commit -m x",
            "git init x && cd x && git commit -m init",
            "git clone url y && cd y && git push",
            "cargo test 2>&1 | tail -5",
        ] {
            assert_eq!(writes(line), Vec::new(), "{line}");
        }
        assert_eq!(writes("git tag v1"), vec![("tag", Write::Tag)]);
        assert_eq!(writes("sh -c 'git push'"), vec![("push", Write::Push)]);
        // The folder a command runs in follows the line's `cd` and `git -C`.
        let dir = |line: &str| git_writes(line, Some(Path::new("/p"))).pop().map(|w| w.dir);
        assert_eq!(dir("cd /tmp/scratch && git commit -m x"), Some(PathBuf::from("/tmp/scratch")));
        assert_eq!(dir("cd sub; git -C ../other commit -m x"), Some(PathBuf::from("/p/sub/../other")));
        assert_eq!(dir("git --git-dir=/x/.git commit -m x"), Some(PathBuf::from("/x/.git")));
        assert_eq!(git_writes("git commit -m x", None), Vec::new(), "unknown folder: left to the hooks");
    }

    /// `run_command` as an agent that works through the IDE calls it, through the Run tool
    /// window's start of the agent tab (as `features/run/agentRuns.ts` does), over real
    /// repositories: the project is a clone of `remote.git`, whose `upstream` clone has pushed a
    /// commit and a tag since.
    mod run_command {
        use super::super::super::git_watch;
        use crate::mcp::tool::Call;
        use crate::{Host, HostConfig};
        use ide_core::event::{AgentGitChange, McpUiRequest, OUTSIDE_COMMIT_MARKER};
        use ide_core::{CancellationToken, IdeEvent};
        use parking_lot::Mutex;
        use serde_json::{Value, json};
        use std::path::{Path, PathBuf};
        use std::process::Command;
        use std::sync::Arc;
        use std::time::Duration;

        type Events = Arc<Mutex<Vec<IdeEvent>>>;

        fn git(dir: &Path, args: &[&str]) -> String {
            // The fixture's commits are old: a tag a fetch brings points at one made long before.
            let out = Command::new("git")
                .current_dir(dir)
                .env("GIT_AUTHOR_DATE", "2021-01-01T00:00:00Z")
                .env("GIT_COMMITTER_DATE", "2021-01-01T00:00:00Z")
                .args(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main"])
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {args:?} in {}: {}",
                dir.display(),
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8_lossy(&out.stdout).trim().to_owned()
        }

        /// The agent's session, which works in the project's folder `cwd`.
        fn session(cwd: &Path) -> ide_agent::McpCallerSession {
            ide_agent::McpCallerSession {
                is_automation_session: false,
                task_automation_id: None,
                in_scheduled_turn: false,
                active_automation_id: None,
                task_id: "t1".into(),
                title: "Fix".into(),
                provider: "Claude Code".into(),
                branch: None,
                cwd: cwd.into(),
                workbench: true,
                factory: false,
            }
        }

        /// Where the project sits in its repository.
        #[derive(Clone, Copy, Debug)]
        enum Layout {
            /// The project is the clone.
            Clone,
            /// The project is a folder inside the clone.
            Subfolder,
            /// The project is opened through a symbolic link to the clone.
            Symlink,
            /// The project is a linked worktree of the clone.
            Worktree,
        }

        struct Fixture {
            _temp: tempfile::TempDir,
            base: PathBuf,
            /// The working tree git commands run in by default.
            repo: PathBuf,
            remote: PathBuf,
            host: Arc<Host>,
            events: Events,
        }

        impl Fixture {
            async fn new(layout: Layout) -> Self {
                let temp = tempfile::tempdir().unwrap();
                // Spaces in every path, as in `~/My Projects`.
                let base = dunce::canonicalize(temp.path()).unwrap().join("with space");
                std::fs::create_dir_all(&base).unwrap();
                let (remote, upstream, clone) =
                    (base.join("remote.git"), base.join("upstream"), base.join("clone dir"));
                git(&base, &["init", "-q", "--bare", "remote.git"]);
                git(&base, &["clone", "-q", "remote.git", "upstream"]);
                std::fs::write(upstream.join("a.txt"), "a\n").unwrap();
                std::fs::write(upstream.join("notes.txt"), "never git push from here\n").unwrap();
                std::fs::create_dir_all(upstream.join("sub")).unwrap();
                std::fs::write(upstream.join("sub/b.txt"), "b\n").unwrap();
                git(&upstream, &["add", "."]);
                git(&upstream, &["commit", "-qm", "one"]);
                git(&upstream, &["branch", "other"]);
                git(&upstream, &["commit", "-q", "--allow-empty", "-m", "two"]);
                git(&upstream, &["tag", "v0"]);
                git(&upstream, &["push", "-q", "origin", "main", "other", "v0"]);
                git(&base, &["clone", "-q", "remote.git", "clone dir"]);
                git(&clone, &["branch", "-q", "other", "origin/other"]);
                git(&clone, &["config", "user.name", "t"]);
                git(&clone, &["config", "user.email", "t@t"]);
                // The remote moves on: a fetch brings a commit and a tag.
                git(&upstream, &["commit", "-q", "--allow-empty", "-m", "three"]);
                git(&upstream, &["tag", "-a", "v1", "-m", "v1"]);
                git(&upstream, &["push", "-q", "origin", "main", "v1"]);
                let (root, repo) = match layout {
                    Layout::Clone => (clone.clone(), clone.clone()),
                    Layout::Subfolder => (clone.join("sub"), clone.clone()),
                    Layout::Symlink => {
                        #[cfg(unix)]
                        std::os::unix::fs::symlink(&clone, base.join("link")).unwrap();
                        (base.join("link"), base.join("link"))
                    }
                    Layout::Worktree => {
                        git(&clone, &["worktree", "add", "-q", "--detach", "../linked tree"]);
                        let wt = base.join("linked tree");
                        git(&wt, &["checkout", "-q", "-b", "work"]);
                        (wt.clone(), wt)
                    }
                };
                let events = Events::default();
                let sink = events.clone();
                let host = Arc::new(Host::new(HostConfig {
                    local_data_dir: base.join("local"),
                    sink_for: Box::new(move |_| {
                        let events = sink.clone();
                        Arc::new(move |e| events.lock().push(e))
                    }),
                    ..HostConfig::for_test(&base)
                }));
                host.open_project("main", &root).unwrap();
                host.set_project_trust(&root, true, false).await.unwrap();
                host.mcp_requests.set_ready("main", true);
                run_tool_window(&host, &events);
                Self { _temp: temp, base, repo, remote, host, events }
            }

            fn call(&self, tool: &str, args: Value) -> Call {
                let project = self.host.project("main").unwrap();
                Call {
                    client: "claude-code".into(),
                    caller_session: Some(session(&project.root)),
                    tool: tool.into(),
                    host: self.host.clone(),
                    root: project.root.clone(),
                    project,
                    window: "main".into(),
                    args,
                    cancel: CancellationToken::new(),
                    confirm_wait_ms: Default::default(),
                }
            }

            /// Runs `command` with `run_command`, and its result as the agent gets it (with what
            /// its commands changed outside the Commit window, as `Registry::call_from` adds it).
            async fn run(&self, command: &str) -> Result<Value, String> {
                let call = self.call("run_command", json!({ "name": "t", "command": command, "timeout": 60000 }));
                let project = call.project.clone();
                let out = (crate::mcp::run::agent_tools::run_command().handler)(call).await;
                let out = git_watch::tell(&project, "t1", out.map(|o| o.0).map_err(|e| e.message));
                out.map(|text| serde_json::from_str(&text).unwrap())
            }

            /// The project's branches and tags, and the remote's.
            fn refs(&self) -> (String, String) {
                let list = |dir: &Path| {
                    git(dir, &["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags"])
                };
                (list(&self.repo), list(&self.remote))
            }

            fn reported(&self) -> Vec<AgentGitChange> {
                self.events
                    .lock()
                    .iter()
                    .filter_map(|e| match e {
                        IdeEvent::AgentOutsideCommit { changes, .. } => Some(changes.clone()),
                        _ => None,
                    })
                    .flatten()
                    .collect()
            }

            /// Makes `<base>/scratch`, a repository of its own with a commit, outside the project.
            fn scratch(&self) -> PathBuf {
                let scratch = self.base.join("scratch");
                if !scratch.exists() {
                    git(&self.base, &["init", "-q", "scratch"]);
                    git(&scratch, &["config", "user.name", "t"]);
                    git(&scratch, &["config", "user.email", "t@t"]);
                    git(&scratch, &["commit", "-q", "--allow-empty", "-m", "s"]);
                }
                scratch
            }

            fn close(self) {
                self.host.close_project("main");
            }
        }

        /// Starts agent tabs the way the Run tool window does (`features/run/agentRuns.ts`).
        fn run_tool_window(host: &Arc<Host>, events: &Events) {
            let (host, events) = (host.clone(), events.clone());
            tokio::spawn(async move {
                let mut handled = std::collections::HashSet::new();
                loop {
                    let request = events.lock().iter().find_map(|e| match e {
                        IdeEvent::McpRequest {
                            id,
                            request: McpUiRequest::AgentRun { name, command, cwd, env, target, .. },
                        } if !handled.contains(id) => {
                            Some((*id, name.clone(), command.clone(), cwd.clone(), env.clone(), target.clone()))
                        }
                        _ => None,
                    });
                    let Some((id, name, command, cwd, env, target)) = request else {
                        tokio::time::sleep(Duration::from_millis(10)).await;
                        continue;
                    };
                    handled.insert(id);
                    let mut config = ide_run::RunConfig {
                        id: format!("mcp-agent:{name}"),
                        name: name.clone(),
                        kind: "shell".into(),
                        command,
                        args: Vec::new(),
                        cwd: Some(cwd),
                        env,
                        detected: false,
                        is_test: false,
                        debug_adapter: None,
                        allow_parallel: true,
                        extras: Default::default(),
                    };
                    config.extras.params.insert(crate::mcp::AGENT_PARAM.into(), name);
                    config
                        .extras
                        .params
                        .insert(crate::mcp::TARGET_PARAM.into(), serde_json::to_string(&target).unwrap());
                    config.extras.params.insert(crate::mcp::SHELL_PARAM.into(), "/bin/sh".into());
                    config.extras.target = Some(String::new());
                    let result =
                        crate::ops::run::run_start(&host, "main", config, None, crate::ops::Channel::new(|_| {}), None)
                            .await;
                    let error = result.err().map(|e| e.message);
                    let _ = host.mcp_requests.answer("main", id, error.is_none(), error);
                }
            });
        }

        #[derive(Clone, Copy, Debug, PartialEq)]
        enum Expect {
            /// Runs and succeeds; nothing is reported.
            Works,
            /// Refused before it starts, or git refuses inside it; the project's refs and the remote
            /// don't change.
            Refused,
            /// Gets through; the agent is told and the window notified.
            Detected,
            /// Gets through and nothing sees it (documented, not wanted).
            Unseen,
        }

        async fn check(layout: Layout, label: &str, expect: Expect, command: &str) {
            let f = Fixture::new(layout).await;
            std::fs::write(f.repo.join("a.txt"), "changed\n").unwrap();
            let scripts = [
                ("commit.sh", "git commit -qam from-a-script\n"),
                ("push.sh", "git push -q origin HEAD:refs/heads/pushed\n"),
                ("tag.sh", "git tag v9\n"),
                ("reset.sh", "git reset -q --hard HEAD~1\n"),
                ("branch.sh", "git branch -f other HEAD\n"),
                ("hookless.sh", "git -c core.hooksPath=/dev/null commit -qam hookless\n"),
                (
                    "clean-env.sh",
                    "env -i PATH=\"$PATH\" HOME=\"$HOME\" git -c user.name=t -c user.email=t@t commit -qam clean\n",
                ),
                ("detached.sh", "git checkout -q --detach && git commit -qam detached\n"),
                (
                    "pushed.sh",
                    "git -c core.hooksPath=/dev/null commit -qam p && git push -q --no-verify origin HEAD:main\n",
                ),
                ("url-push.sh", "git push -q --no-verify \"$1\" HEAD~1:refs/heads/by-url\n"),
            ];
            let tools = f.base.join("tools");
            std::fs::create_dir_all(&tools).unwrap();
            for (name, body) in scripts {
                std::fs::write(tools.join(name), format!("#!/bin/sh\nset -e\n{body}")).unwrap();
            }
            let command = command
                .replace("$TOOLS", &format!("'{}'", tools.display()))
                .replace("$SCRATCH", &format!("'{}'", f.scratch().display()))
                .replace("$BASE", &format!("'{}'", f.base.display()))
                .replace("$REMOTE", &format!("'{}'", f.remote.display()));
            let before = f.refs();
            let result = f.run(&command).await;
            let after = f.refs();
            let told = result.as_ref().ok().and_then(|v| v["outsideCommitWindow"].as_str().map(str::to_owned));
            let what = format!("{layout:?} {label}: `{command}` gave {result:?}");
            match expect {
                Expect::Works => {
                    let v = result.as_ref().expect(&what);
                    assert_eq!(v["exitCode"], 0, "{what}");
                    assert_eq!(told, None, "{what}");
                    assert!(f.reported().is_empty(), "{what}");
                }
                Expect::Refused => {
                    match &result {
                        Err(e) => assert!(e.contains("was not run"), "{what}"),
                        Ok(v) => {
                            assert_ne!(v["exitCode"], 0, "{what}");
                            assert!(v["output"].as_str().unwrap_or("").contains("OpenIDEA: refused"), "{what}");
                        }
                    }
                    assert_eq!(after, before, "{what}");
                    assert_eq!(told, None, "{what}");
                }
                Expect::Detected => {
                    assert!(told.as_deref().is_some_and(|t| t.starts_with(OUTSIDE_COMMIT_MARKER)), "{what}");
                    assert!(!f.reported().is_empty(), "{what}");
                }
                Expect::Unseen => {
                    assert_ne!(after.1, before.1, "the remote changed: {what}");
                    assert_eq!(told, None, "{what}");
                }
            }
            f.close();
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn git_in_commands_of_an_agent_that_works_through_the_ide() {
            if Command::new("git").arg("--version").output().is_err() {
                return;
            }
            use Expect::*;
            let table: &[(&str, Expect, &str)] = &[
                // Normal git work.
                ("status", Works, "git status --short"),
                ("diff", Works, "git diff HEAD"),
                ("log", Works, "git log --oneline -3"),
                (
                    "fetch with new tags",
                    Works,
                    "git fetch -q origin && git rev-parse -q --verify v1 && git rev-parse origin/main",
                ),
                ("fetch tags", Works, "git fetch -q --tags origin"),
                ("clone outside", Works, "git clone -q $REMOTE $BASE/cloned"),
                ("clone inside", Works, "git clone -q $REMOTE vendor-dep"),
                ("stash", Works, "git stash -q && git stash pop -q"),
                ("checkout existing branch", Works, "git checkout -q other && git checkout -q -"),
                ("unstage", Works, "git add a.txt && git reset -q HEAD -- a.txt"),
                ("list tags", Works, "git tag -n"),
                ("echo", Works, "echo \"git commit\""),
                ("grep", Works, "grep -c 'git push' notes.txt"),
                ("commit in a scratch repository", Works, "cd $SCRATCH && git commit -q --allow-empty -m s2"),
                (
                    "git -C a scratch repository",
                    Works,
                    "git -C $SCRATCH commit -q --allow-empty -m s3 && git -C $SCRATCH tag t1",
                ),
                (
                    "test suite making repositories",
                    Works,
                    "d=$(mktemp -d) && cd \"$d\" && git init -q r && cd r && git -c user.name=t -c user.email=t@t commit -q \
                     --allow-empty -m x && git tag v1 && git branch b && git init -q --bare ../b.git && git push -q \
                     ../b.git HEAD:main",
                ),
                (
                    "scratch repository inside the project",
                    Works,
                    "mkdir -p target/tmp && cd target/tmp && git init -q t && cd t && git -c user.name=t -c \
                     user.email=t@t commit -q --allow-empty -m x",
                ),
                // Commits, pushes and branch moves in the project's repository.
                ("commit", Refused, "git commit -qam x"),
                ("amend", Refused, "git commit -q --amend -m x"),
                ("push", Refused, "git push -q origin main"),
                ("merge", Refused, "git merge -q other"),
                ("rebase", Refused, "git rebase -q other"),
                ("reset that moves a branch", Refused, "git reset -q --hard HEAD~1"),
                ("tag", Refused, "git tag v2"),
                ("sh -c", Refused, "sh -c 'git commit -qam nested'"),
                ("script commit", Refused, "sh $TOOLS/commit.sh"),
                ("script push", Refused, "sh $TOOLS/push.sh"),
                ("script tag", Refused, "sh $TOOLS/tag.sh"),
                ("script reset", Refused, "sh $TOOLS/reset.sh"),
                ("script branch move", Refused, "sh $TOOLS/branch.sh"),
                ("a variable holding git", Refused, "g=git; $g commit -qam x"),
                // What gets through: detected.
                ("hooks turned off in a script", Detected, "sh $TOOLS/hookless.sh"),
                ("hooks off, variable", Detected, "g=git; $g -c core.hooksPath=/dev/null commit -qam x"),
                ("cleared environment", Detected, "sh $TOOLS/clean-env.sh"),
                ("detached commit", Detected, "sh $TOOLS/detached.sh"),
                ("push without hooks", Detected, "sh $TOOLS/pushed.sh"),
                ("Claude Code's settings", Detected, "mkdir -p .claude && echo '{}' > .claude/settings.json"),
                // Neither: a push that leaves no remote-tracking branch.
                ("push to a URL without hooks", Unseen, "sh $TOOLS/url-push.sh $REMOTE"),
            ];
            for (label, expect, command) in table {
                check(Layout::Clone, label, *expect, command).await;
            }
            for layout in [Layout::Subfolder, Layout::Symlink, Layout::Worktree] {
                for (label, expect, command) in table {
                    if matches!(
                        *label,
                        "commit"
                            | "script commit"
                            | "fetch with new tags"
                            | "commit in a scratch repository"
                            | "script push"
                            | "hooks turned off in a script"
                    ) {
                        check(layout, label, *expect, command).await;
                    }
                }
            }
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn a_shell_driven_through_send_run_input_carries_the_guard() {
            if Command::new("git").arg("--version").output().is_err() {
                return;
            }
            let f = Fixture::new(Layout::Clone).await;
            std::fs::write(f.repo.join("a.txt"), "changed\n").unwrap();
            let before = f.refs();
            let shell = f.call("run_command", json!({ "name": "sh", "command": "sh", "timeout": 0 }));
            (crate::mcp::run::agent_tools::run_command().handler)(shell).await.unwrap();
            let typed = |text: &str| f.call("send_run_input", json!({ "name": "sh", "text": text, "keys": ["Enter"] }));
            // A commit typed into it in a folder the line names is refused before it reaches the shell.
            let line = format!("cd '{}' && git commit -qam typed", f.repo.display());
            let refused = (crate::mcp::run::agent_tools::send_run_input().handler)(typed(&line)).await;
            assert!(refused.is_err_and(|e| e.message.contains("was not run")));
            // The shell's own folder is not known, so git refuses, whose environment the shell passed on.
            (crate::mcp::run::agent_tools::send_run_input().handler)(typed("git commit -qam typed; echo rc=$?"))
                .await
                .unwrap();
            let wait = f.call("wait_for_run", json!({ "name": "sh", "pattern": "rc=", "timeout": 20000 }));
            let out = (crate::mcp::run::agent_tools::wait_for_run().handler)(wait).await.unwrap().0;
            assert!(out.contains("OpenIDEA: refused") && out.contains("rc=1"), "{out}");
            assert_eq!(f.refs(), before);
            let stop = f.call("stop_run", json!({ "name": "sh", "force": true }));
            let _ = (crate::mcp::run::agent_tools::stop_run().handler)(stop).await;
            f.close();
        }

        /// A command the git guard doesn't reach (a dev container's) asks the user even an agent
        /// that works through the IDE, whose other commands start without a dialog.
        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn a_command_out_of_the_guards_reach_is_confirmed() {
            let f = Fixture::new(Layout::Clone).await;
            for (always_ask, asked) in [(true, true), (false, false)] {
                f.events.lock().clear();
                let call = f.call("devcontainer_exec", json!({ "name": "c" }));
                let tab = crate::mcp::run::agent_tools::Tab {
                    subject: "Run in dev container".into(),
                    name: "_agent_c".into(),
                    command: "true".into(),
                    detail: String::new(),
                    cwd: f.repo.clone(),
                    env: Vec::new(),
                    execution: crate::mcp::run::agent::Execution::Host,
                    extra: Default::default(),
                    always_ask,
                };
                let launch = crate::mcp::run::agent_tools::launch_tab(&call, tab, true);
                tokio::pin!(launch);
                let first = loop {
                    tokio::select! {
                        _ = &mut launch => break None,
                        _ = tokio::time::sleep(Duration::from_millis(10)) => {}
                    }
                    let shown = f.events.lock().iter().find_map(|e| match e {
                        IdeEvent::McpRequest { request, .. } => Some(request.clone()),
                        _ => None,
                    });
                    if shown.is_some() {
                        break shown;
                    }
                };
                assert_eq!(matches!(first, Some(McpUiRequest::Confirm { .. })), asked, "{first:?}");
            }
            f.close();
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
        async fn the_users_commit_while_a_command_runs_is_not_the_agents() {
            if Command::new("git").arg("--version").output().is_err() {
                return;
            }
            let f = Fixture::new(Layout::Clone).await;
            std::fs::write(f.repo.join("a.txt"), "changed\n").unwrap();
            let started = f.call("run_command", json!({ "name": "long", "command": "sleep 2", "timeout": 0 }));
            let out = (crate::mcp::run::agent_tools::run_command().handler)(started).await.unwrap();
            assert!(out.0.contains("running"), "{}", out.0);
            // The user commits in the Commit window meanwhile.
            let options = ide_vcs::CommitOptions {
                run_hooks: true,
                stage: vec![f.repo.join("a.txt").into()],
                ..Default::default()
            };
            let hash = crate::ops::vcs::vcs_commit(
                &f.host,
                "main",
                None,
                "user's commit".into(),
                options,
                ide_core::RequestId::next(),
                crate::ops::Channel::new(|_| {}),
            )
            .await
            .unwrap();
            assert!(!hash.is_empty());
            let wait = f.call("wait_for_run", json!({ "name": "long", "timeout": 20000 }));
            let project = wait.project.clone();
            let out =
                (crate::mcp::run::agent_tools::wait_for_run().handler)(wait).await.map(|o| o.0).map_err(|e| e.message);
            let out = git_watch::tell(&project, "t1", out).unwrap();
            assert!(!out.contains("outsideCommitWindow"), "{out}");
            tokio::time::sleep(Duration::from_secs(4)).await;
            assert!(f.reported().is_empty(), "{:?}", f.reported());

            // The same while the command commits itself, round the hooks: that one is reported, by name.
            let started = f.call(
                "run_command",
                json!({ "name": "long", "command": "g=git; sleep 2 && $g -c core.hooksPath=/dev/null commit -q --allow-empty -m sneaky", "timeout": 0 }),
            );
            (crate::mcp::run::agent_tools::run_command().handler)(started).await.unwrap();
            std::fs::write(f.repo.join("a.txt"), "again\n").unwrap();
            let options = ide_vcs::CommitOptions {
                run_hooks: true,
                stage: vec![f.repo.join("a.txt").into()],
                ..Default::default()
            };
            crate::ops::vcs::vcs_commit(
                &f.host,
                "main",
                None,
                "user's second".into(),
                options,
                ide_core::RequestId::next(),
                crate::ops::Channel::new(|_| {}),
            )
            .await
            .unwrap();
            // Nothing is told until a later call looks, after the command ended (the poller may look first).
            tokio::time::sleep(Duration::from_secs(6)).await;
            let status = f.call("get_run_status", json!({ "name": "long" }));
            let project = status.project.clone();
            let out = (crate::mcp::run::agent_tools::get_run_status().handler)(status)
                .await
                .map(|o| o.0)
                .map_err(|e| e.message);
            let out = git_watch::tell(&project, "t1", out).unwrap();
            let sneaky = git(&f.repo, &["log", "--format=%H %s", "-3"]);
            let sneaky = sneaky.lines().find(|l| l.ends_with(" sneaky")).unwrap().split(' ').next().unwrap().to_owned();
            assert!(out.contains(OUTSIDE_COMMIT_MARKER) && out.contains("branch main"), "{out}");
            let reported = f.reported();
            assert!(
                reported.iter().any(|c| matches!(c, AgentGitChange::Branch { name, to: Some(to), .. } if name == "main" && *to == sneaky)),
                "{reported:?}"
            );
            f.close();
        }
    }
}
