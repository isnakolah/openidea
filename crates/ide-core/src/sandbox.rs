//! Runs a program that can't leave its place, whatever it does: the system refuses what the rules
//! don't allow. Seatbelt on macOS, bubblewrap on Linux; elsewhere there is none.
//!
//! Reading and the network stay open unless a rule closes them; writing is closed unless a rule
//! opens it. A later rule wins over an earlier one.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "rule", content = "path")]
pub enum Rule {
    /// Written freely, with everything below it.
    Write(PathBuf),
    /// Every path that begins with this one (`~/.claude.json`, and what replaces it).
    WriteLike(PathBuf),
    /// Never written.
    Keep(PathBuf),
    /// New files join, and those that are there stay: a store of Git objects.
    Add(PathBuf),
    /// Its content is not read and its sockets are not reached.
    Hide(PathBuf),
    /// Files whose path begins with this one.
    HideLike(PathBuf),
    /// Read although an earlier rule hides it.
    Show(PathBuf),
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sandbox(pub Vec<Rule>);

/// They hand work to a service outside the sandbox.
#[cfg(target_os = "macos")]
const NEVER_RUN: &[&str] =
    &["/bin/launchctl", "/usr/bin/open", "/usr/bin/osascript", "/usr/bin/crontab", "/usr/bin/at", "/usr/bin/batch"];

impl Sandbox {
    /// The program and arguments that run `program` inside; `None` where the system has no sandbox.
    pub fn wrap<S: AsRef<str>>(&self, program: &str, args: &[S]) -> Option<(String, Vec<String>)> {
        let (tool, mut out) = self.prefix()?;
        out.push(program.to_owned());
        out.extend(args.iter().map(|a| a.as_ref().to_owned()));
        Some((tool, out))
    }

    #[cfg(target_os = "macos")]
    fn prefix(&self) -> Option<(String, Vec<String>)> {
        available().then(|| (SEATBELT.to_owned(), vec!["-p".to_owned(), self.profile()]))
    }

    #[cfg(target_os = "linux")]
    fn prefix(&self) -> Option<(String, Vec<String>)> {
        let mut args = self.mounts();
        args.push("--".into());
        bubblewrap().map(|tool| (tool.to_string_lossy().into_owned(), args))
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    fn prefix(&self) -> Option<(String, Vec<String>)> {
        None
    }

    #[cfg(target_os = "macos")]
    fn profile(&self) -> String {
        let mut out = String::from(
            "(version 1)\n(allow default)\n(deny file-write*)\n(allow file-write* (subpath \"/dev\"))\n\
             (deny appleevent-send)\n(deny lsopen)\n",
        );
        for program in NEVER_RUN {
            out.push_str(&format!("(deny process-exec (literal {}))\n", quoted(Path::new(program))));
        }
        for rule in &self.0 {
            let line = match rule {
                Rule::Write(p) => format!("(allow file-write* (subpath {}))", quoted(&settled(p))),
                Rule::WriteLike(p) => format!("(allow file-write* (regex {}))", beginning(&settled(p))),
                Rule::Keep(p) => format!("(deny file-write* (subpath {}))", quoted(&settled(p))),
                Rule::Add(p) => {
                    let at = settled(p);
                    // Git writes `tmp_…` and gives it its name when it is whole.
                    format!(
                        "(allow file-write* (subpath {path}))\n(deny file-write-unlink (subpath {path}))\n\
                         (allow file-write-unlink (regex #\"^{like}/(.*/)?tmp_[^/]*$\"))",
                        path = quoted(&at),
                        like = escaped(&at)
                    )
                }
                Rule::Hide(p) => {
                    let path = quoted(&settled(p));
                    format!(
                        "(deny file-read-data (subpath {path}))\n(deny network-outbound (remote unix-socket (subpath {path})))"
                    )
                }
                Rule::HideLike(p) => {
                    let path = beginning(&settled(p));
                    format!(
                        "(deny file-read-data (regex {path}))\n(deny network-outbound (remote unix-socket (regex {path})))"
                    )
                }
                Rule::Show(p) => format!("(allow file-read-data (subpath {}))", quoted(&settled(p))),
            };
            out.push_str(&line);
            out.push('\n');
        }
        out
    }

    /// Mounts of what is there; what is not can't be opened and stays read-only with its folder.
    #[cfg(target_os = "linux")]
    fn mounts(&self) -> Vec<String> {
        let mut args: Vec<String> =
            ["--ro-bind", "/", "/", "--dev-bind", "/dev", "/dev", "--proc", "/proc"].map(str::to_owned).to_vec();
        let mut add = |kind: &str, from: &Path, to: &Path| {
            args.extend([kind.to_owned(), from.to_string_lossy().into_owned(), to.to_string_lossy().into_owned()]);
        };
        for rule in &self.0 {
            match rule {
                Rule::Write(p) | Rule::Add(p) => {
                    let p = settled(p);
                    if p.exists() {
                        add("--bind", &p, &p);
                    }
                }
                Rule::WriteLike(p) => beginning_with(p).iter().for_each(|p| add("--bind", p, p)),
                Rule::Keep(p) | Rule::Show(p) => {
                    let p = settled(p);
                    if p.exists() {
                        add("--ro-bind", &p, &p);
                    }
                }
                Rule::Hide(p) => {
                    let p = settled(p);
                    if p.is_dir() {
                        add("--bind", nothing(), &p);
                    } else if p.exists() {
                        add("--ro-bind", Path::new("/dev/null"), &p);
                    }
                }
                Rule::HideLike(p) => {
                    beginning_with(p).iter().for_each(|p| add("--ro-bind", Path::new("/dev/null"), p));
                }
            }
        }
        args
    }
}

/// `path` as the kernel sees it, also when its last parts don't exist yet.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn settled(path: &Path) -> PathBuf {
    let mut missing: Vec<OsString> = Vec::new();
    let mut at = path;
    loop {
        if let Ok(real) = std::fs::canonicalize(at) {
            return missing.iter().rev().fold(real, |p, name| p.join(name));
        }
        let (Some(parent), Some(name)) = (at.parent(), at.file_name()) else { return path.to_path_buf() };
        missing.push(name.to_owned());
        at = parent;
    }
}

#[cfg(target_os = "macos")]
fn quoted(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\""))
}

#[cfg(target_os = "macos")]
fn escaped(path: &Path) -> String {
    let mut out = String::new();
    for c in path.to_string_lossy().chars() {
        if !(c.is_alphanumeric() || matches!(c, '/' | '-' | '_' | ' ')) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[cfg(target_os = "macos")]
fn beginning(path: &Path) -> String {
    format!("#\"^{}\"", escaped(path))
}

#[cfg(target_os = "linux")]
fn beginning_with(path: &Path) -> Vec<PathBuf> {
    let path = settled(path);
    let (Some(dir), Some(name)) = (path.parent(), path.file_name().map(|n| n.to_string_lossy().into_owned())) else {
        return Vec::new();
    };
    let there = std::fs::read_dir(dir).into_iter().flatten().flatten();
    there.filter(|e| e.file_name().to_string_lossy().starts_with(&name)).map(|e| e.path()).collect()
}

/// An empty folder to show in place of a hidden one.
#[cfg(target_os = "linux")]
fn nothing() -> &'static Path {
    static AT: OnceLock<PathBuf> = OnceLock::new();
    AT.get_or_init(|| crate::private_temp::dir("nothing").unwrap_or_else(|_| PathBuf::from("/var/empty")))
}

#[cfg(target_os = "macos")]
const SEATBELT: &str = "/usr/bin/sandbox-exec";

#[cfg(target_os = "linux")]
fn bubblewrap() -> Option<&'static Path> {
    static AT: OnceLock<Option<PathBuf>> = OnceLock::new();
    AT.get_or_init(|| crate::process::find_executable("bwrap", &crate::tool_path::search_path())).as_deref()
}

/// Whether programs can be held here: the tool is there and the system lets it work, which it does
/// not inside another sandbox or where user namespaces are switched off.
pub fn available() -> bool {
    static WORKS: OnceLock<bool> = OnceLock::new();
    *WORKS.get_or_init(|| {
        #[cfg(target_os = "macos")]
        let mut probe = {
            let mut cmd = Command::new(SEATBELT);
            cmd.args(["-p", "(version 1)(allow default)", "/usr/bin/true"]);
            cmd
        };
        #[cfg(target_os = "linux")]
        let mut probe = {
            let Some(tool) = bubblewrap() else { return false };
            let mut cmd = Command::new(tool);
            cmd.args(["--ro-bind", "/", "/", "--dev-bind", "/dev", "/dev", "--proc", "/proc", "--", "true"]);
            cmd
        };
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        let mut probe = Command::new("false");
        probe
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|status| status.success())
    })
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;

    fn sh(rules: &Sandbox, dir: &Path, line: &str) -> bool {
        let (program, args) = rules.wrap("sh", &["-c", line]).unwrap();
        let out = Command::new(program).args(args).current_dir(dir).output().unwrap();
        out.status.success()
    }

    #[test]
    fn a_program_stays_where_the_rules_put_it() {
        if !available() {
            return;
        }
        let temp = tempfile::tempdir().unwrap();
        let at = |p: &str| temp.path().join(p);
        for dir in ["all/mine/.git", "all/other", "secret/seen", "objects/ab", "odd (1) \"x\""] {
            std::fs::create_dir_all(at(dir)).unwrap();
        }
        for file in [
            "all/other/file",
            "secret/key",
            "secret/seen/own",
            "objects/ab/kept",
            "all/mine/.git/config",
            "cfg-1",
            "cfg-2",
        ] {
            std::fs::write(at(file), "before").unwrap();
        }
        let rules = Sandbox(vec![
            Rule::Keep(at("all")),
            Rule::Write(at("all/mine")),
            Rule::Keep(at("all/mine/.git")),
            Rule::Add(at("objects")),
            Rule::Hide(at("secret")),
            Rule::Show(at("secret/seen")),
            Rule::Write(at("odd (1) \"x\"")),
            Rule::HideLike(at("cfg-")),
            Rule::Show(at("cfg-2")),
        ]);
        let mine = at("all/mine");
        let works = |line: &str| assert!(sh(&rules, &mine, line), "should work: {line}");
        let fails = |line: &str| assert!(!sh(&rules, &mine, line), "should be refused: {line}");
        works("echo a > made && cat made && echo > /dev/null");
        works("echo a > '../../odd (1) \"x\"/file'");
        fails("echo a > ../other/new");
        fails("echo a > ../other/file");
        fails("rm ../other/file");
        fails("mv made ../other/moved");
        fails("ln -s ../other link && echo a > link/through");
        fails("echo a > .git/config");
        fails("echo a > ../../beside");
        fails("cat ../../secret/key");
        works("cat ../../secret/seen/own");
        fails("cat ../../cfg-1");
        works("cat ../../cfg-2");
        works("cat ../other/file");
        works("echo a > ../../objects/ab/tmp_obj_1 && mv ../../objects/ab/tmp_obj_1 ../../objects/ab/new");
        if cfg!(target_os = "macos") {
            fails("rm -f ../../objects/ab/kept");
            fails("launchctl list");
        }
        // Whoever listens in a hidden place is out of reach, too.
        if cfg!(target_os = "macos") {
            let listens = |p: &str| std::os::unix::net::UnixListener::bind(at(p)).unwrap();
            let _sockets = [listens("secret/s"), listens("cfg-s"), listens("open-s")];
            works("nc -w1 -U ../../open-s");
            fails("nc -w1 -U ../../secret/s");
            fails("nc -w1 -U ../../cfg-s");
        }
        for file in ["all/other/file", "secret/key", "objects/ab/kept", "all/mine/.git/config"] {
            assert_eq!(std::fs::read_to_string(at(file)).unwrap(), "before", "{file}");
        }
        // The same file under another name is still the same file.
        let _ = sh(&rules, &mine, "ln ../other/file twin && echo after > twin");
        assert_eq!(std::fs::read_to_string(at("all/other/file")).unwrap(), "before");
    }

    #[test]
    fn rules_travel_as_text() {
        let rules = Sandbox(vec![Rule::Write("/a".into()), Rule::Hide("/b".into())]);
        let text = serde_json::to_string(&rules).unwrap();
        assert_eq!(serde_json::from_str::<Sandbox>(&text).unwrap(), rules);
    }
}
