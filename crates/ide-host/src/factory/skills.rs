//! Resolves the project's skills once for every worktree.
//!
//! Every version in use is kept as a folder named by its digest in the factory's private data,
//! so what a session works with can't change under it and going back always works. The library
//! itself is [`ide_factory::skills`].

use ide_agent::AgentSkillMode;
use ide_core::{IdeError, IdeResult};
use ide_factory::setup::is_secret_file;
use ide_factory::skills::{self, FoundSkill, SkillPin};
use ide_factory::{Factory, FactoryPaths, Role, Skill};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

const KEPT: &str = "skills";
const FILE: &str = "SKILL.md";
const PROJECT: &[&str] =
    &[".agents/skills", ".openidea/skills", ".claude/skills", ".github/skills", ".codex/skills", ".cursor/skills"];
const PERSONAL: &[&str] = &[".agents/skills", ".claude/skills", ".copilot/skills", ".codex/skills", ".cursor/skills"];
const MOST_FILES: usize = 500;
const MOST_BYTES: usize = 10 << 20;
const MOST_DIFF: usize = 200_000;

/// The files of a skill, by path with `/`.
type Bundle = BTreeMap<String, Vec<u8>>;

struct Located {
    found: FoundSkill,
    bundle: Bundle,
}

/// What a session of a member starts with.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SessionSkills {
    pub pins: Vec<SkillPin>,
    /// For `NewAgentTask::skill_overrides`: which of the agent's own copies stay on.
    pub overrides: BTreeMap<String, AgentSkillMode>,
    /// Goes into the first message: skills whose approved version is not the one in the worktree.
    pub briefing: Option<String>,
}

fn io(path: &Path) -> impl FnOnce(std::io::Error) -> IdeError + '_ {
    move |e| IdeError::new(ide_core::error::ErrorKind::Io, format!("{}: {e}", path.display()))
}

/// Every skill folder of the project and the person, most important first.
fn scan(root: &Path, home: Option<&Path>) -> Vec<Located> {
    let mut out = Vec::new();
    let project = PROJECT.iter().map(|dir| (root.join(dir), (*dir).to_owned(), false));
    let personal =
        home.into_iter().flat_map(|h| PERSONAL.iter().map(move |dir| (h.join(dir), format!("~/{dir}"), true)));
    for (dir, shown, personal) in project.chain(personal) {
        let mut folders: Vec<PathBuf> = std::fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.join(FILE).is_file())
            .collect();
        folders.sort();
        for folder in folders {
            let name = folder.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let (bundle, mut problems) = read(&folder);
            let text = bundle.get(FILE).map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default();
            let (title, description) = match ide_agent::skills::validate_plugin_skill(&folder, &name, &text) {
                Ok(skill) => (skill.name, skill.description),
                Err(why) => {
                    problems.push(why);
                    (name.clone(), String::new())
                }
            };
            out.push(Located {
                found: FoundSkill {
                    name: title,
                    description,
                    personal,
                    folder: format!("{shown}/{name}"),
                    digest: digest(&bundle),
                    problems,
                },
                bundle,
            });
        }
    }
    out
}

/// The files of a skill and why it can't be used as it is.
fn read(folder: &Path) -> (Bundle, Vec<String>) {
    let mut bundle = Bundle::new();
    let mut problems = Vec::new();
    let mut bytes = 0;
    let walk = ignore::WalkBuilder::new(folder).standard_filters(false).max_depth(Some(8)).build();
    for entry in walk.flatten() {
        let Ok(rest) = entry.path().strip_prefix(folder) else { continue };
        let path = rest.to_string_lossy().replace('\\', "/");
        if path.is_empty() || entry.file_type().is_some_and(|t| t.is_dir()) || path.ends_with(".DS_Store") {
            continue;
        }
        if entry.path_is_symlink() {
            problems.push(format!("{path} is a link, so its content could change unseen"));
            continue;
        }
        if is_secret_file(&path) {
            problems.push(format!("{path} may hold secrets"));
            continue;
        }
        let size = entry.metadata().map_or(0, |m| m.len() as usize);
        if bundle.len() == MOST_FILES || bytes + size > MOST_BYTES {
            problems.push("It is too large to keep".into());
            break;
        }
        match std::fs::read(entry.path()) {
            Ok(content) => {
                bytes += content.len();
                bundle.insert(path, content);
            }
            Err(e) => problems.push(format!("{path} can't be read: {e}")),
        }
    }
    (bundle, problems)
}

fn digest(bundle: &Bundle) -> String {
    let mut hash = blake3::Hasher::new();
    for (path, content) in bundle {
        for part in [path.as_bytes(), content] {
            hash.update(&(part.len() as u64).to_le_bytes());
            hash.update(part);
        }
    }
    hash.finalize().to_hex()[..32].to_owned()
}

fn kept_at(data: &Path, digest: &str) -> IdeResult<PathBuf> {
    if digest.is_empty() || !digest.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(IdeError::invalid("not a skill's digest"));
    }
    Ok(data.join(KEPT).join(digest))
}

/// Keeps a version; a finished copy is never written again.
fn keep(data: &Path, digest: &str, bundle: &Bundle) -> IdeResult<()> {
    let at = kept_at(data, digest)?;
    if at.is_dir() {
        return Ok(());
    }
    let next = data.join(KEPT).join(format!(".{}", uuid::Uuid::new_v4().simple()));
    for (path, content) in bundle {
        let file = next.join(path);
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir).map_err(io(dir))?;
        }
        std::fs::write(&file, content).map_err(io(&file))?;
    }
    match std::fs::rename(&next, &at) {
        Ok(()) => Ok(()),
        // Someone else finished the same copy first.
        Err(_) if at.is_dir() => {
            let _ = std::fs::remove_dir_all(&next);
            Ok(())
        }
        Err(e) => Err(io(&at)(e)),
    }
}

/// A kept version, checked against its digest.
fn kept(data: &Path, wanted: &str) -> IdeResult<Bundle> {
    let at = kept_at(data, wanted)?;
    let (bundle, _) = read(&at);
    if bundle.is_empty() || digest(&bundle) != wanted {
        return Err(IdeError::unavailable("The kept copy of this skill version is missing or was changed"));
    }
    Ok(bundle)
}

fn diff(old: &Bundle, new: &Bundle) -> String {
    let mut out = String::new();
    let mut paths: Vec<&String> = old.keys().chain(new.keys()).collect();
    paths.sort();
    paths.dedup();
    for path in paths {
        let (a, b) = (old.get(path), new.get(path));
        if a == b {
            continue;
        }
        let text = |side: Option<&Vec<u8>>| match side {
            None => Some(String::new()),
            Some(bytes) => std::str::from_utf8(bytes).ok().map(str::to_owned),
        };
        let from = if a.is_some() { format!("a/{path}") } else { "/dev/null".into() };
        let to = if b.is_some() { format!("b/{path}") } else { "/dev/null".into() };
        match (text(a), text(b)) {
            (Some(a), Some(b)) => {
                let _ = writeln!(out, "--- {from}\n+++ {to}");
                lines(&a, &b, &mut out);
            }
            _ => {
                let _ = writeln!(out, "Binary files {from} and {to} differ");
            }
        }
        if out.len() > MOST_DIFF {
            let mut end = MOST_DIFF;
            while !out.is_char_boundary(end) {
                end -= 1;
            }
            out.truncate(end);
            out.push_str("\n(the rest is too long to show)\n");
            break;
        }
    }
    out
}

/// The hunks of a unified diff.
fn lines(a: &str, b: &str, out: &mut String) {
    let (a, b): (Vec<&str>, Vec<&str>) = (a.lines().collect(), b.lines().collect());
    let ops = similar::capture_diff_slices(similar::Algorithm::Myers, &a, &b);
    for group in similar::group_diff_ops(ops, 3) {
        let (Some(first), Some(last)) = (group.first(), group.last()) else { continue };
        let side = |from: usize, to: usize| {
            // A side without lines names the line before it.
            if from == to { format!("{from},0") } else { format!("{},{}", from + 1, to - from) }
        };
        let old = side(first.old_range().start, last.old_range().end);
        let new = side(first.new_range().start, last.new_range().end);
        let _ = writeln!(out, "@@ -{old} +{new} @@");
        for op in &group {
            if op.tag() == similar::DiffTag::Equal {
                a[op.old_range()].iter().for_each(|l| out.extend([" ", l, "\n"]));
                continue;
            }
            a[op.old_range()].iter().for_each(|l| out.extend(["-", l, "\n"]));
            b[op.new_range()].iter().for_each(|l| out.extend(["+", l, "\n"]));
        }
    }
}

fn resolve(
    data: &Path,
    located: &[Located],
    library: &mut Vec<Skill>,
    reviewed: bool,
    now_ms: f64,
) -> IdeResult<Vec<String>> {
    for l in located.iter().filter(|l| l.found.problems.is_empty()) {
        keep(data, &l.found.digest, &l.bundle)?;
    }
    let found: Vec<FoundSkill> = located.iter().map(|l| l.found.clone()).collect();
    Ok(skills::refresh(library, &found, reviewed, now_ms, |old, new| match (kept(data, old), kept(data, new)) {
        (Ok(old), Ok(new)) => diff(&old, &new),
        // Never "no difference" when it can't be known.
        _ => "The version in use can't be read, so the difference can't be shown.".into(),
    }))
}

/// The skills for the one review before a factory starts. Blocking.
pub fn for_review(paths: &FactoryPaths, home: Option<&Path>, now_ms: f64) -> IdeResult<Vec<Skill>> {
    let mut library = Vec::new();
    resolve(&paths.data, &scan(&paths.root, home), &mut library, true, now_ms)?;
    Ok(library)
}

/// Looks for new and changed skills. Nothing in use changes by it. What changed, in words.
pub async fn refresh(factory: &Factory, paths: &FactoryPaths, home: Option<PathBuf>) -> IdeResult<Vec<String>> {
    let (root, data) = (paths.root.clone(), paths.data.clone());
    let located = crate::ops::blocking(move || Ok(scan(&root, home.as_deref()))).await?;
    let before = factory.read(|s| s.skills.clone()).await?;
    let mut trial = before.clone();
    let now = super::discovery::now_ms();
    let kept = data.clone();
    let (trial_said, located) = {
        let (said, located, next) = crate::ops::blocking(move || {
            let said = resolve(&kept, &located, &mut trial, false, now)?;
            Ok((said, located, trial))
        })
        .await?;
        if next == before {
            return Ok(Vec::new());
        }
        (said, located)
    };
    factory
        .record(move |c| {
            // Someone chose in between: worked out again on what is there now.
            if c.state.skills == before {
                let mut next = before;
                resolve(&data, &located, &mut next, false, now)?;
                c.state.skills = next;
                return Ok(trial_said);
            }
            resolve(&data, &located, &mut c.state.skills, false, now)
        })
        .await
}

/// What a session of `role` in `worktree` gets. Blocking.
///
/// An agent finds the skills of its folder by itself; the ones that are not this role's, or not
/// in the approved version, are turned off for it and the approved copy is named instead.
pub fn for_session(
    paths: &FactoryPaths,
    worktree: &Path,
    home: Option<&Path>,
    library: &[Skill],
    role: Role,
) -> IdeResult<SessionSkills> {
    let pins = skills::pins(library, role);
    let mut out = SessionSkills { overrides: BTreeMap::new(), briefing: None, pins };
    let mut native: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for l in scan(worktree, home) {
        native.entry(l.found.name).or_default().push(l.found.digest);
    }
    let mut lines = Vec::new();
    for pin in &out.pins {
        let same = native.get(&pin.name).is_some_and(|all| all.iter().all(|d| *d == pin.digest));
        let mode = match (same, pin.by_name_only) {
            (false, _) => AgentSkillMode::Off,
            (true, true) => AgentSkillMode::SlashOnly,
            (true, false) => AgentSkillMode::Auto,
        };
        out.overrides.insert(pin.name.clone(), mode);
        if !same {
            kept(&paths.data, &pin.digest)
                .map_err(|e| IdeError::unavailable(format!("{}: {}", pin.name, e.message)))?;
            let about = library.iter().find(|s| s.id == pin.skill).map(|s| s.description.as_str()).unwrap_or_default();
            let file = kept_at(&paths.data, &pin.digest)?.join(FILE);
            lines.push(if pin.by_name_only {
                format!("- {}: only when a message names /{}. Then read {} first.", pin.name, pin.name, file.display())
            } else {
                format!("- {}: {about} Read {} before you do this.", pin.name, file.display())
            });
        }
    }
    for name in native.into_keys() {
        out.overrides.entry(name).or_insert(AgentSkillMode::Off);
    }
    if !lines.is_empty() {
        out.briefing = Some(format!("Skills to follow, in the approved version:\n{}", lines.join("\n")));
    }
    Ok(out)
}

/// The folder of a kept version, which sessions read but never change.
pub fn folder(paths: &FactoryPaths) -> PathBuf {
    paths.data.join(KEPT)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Place {
        dir: tempfile::TempDir,
    }

    impl Place {
        fn new() -> Self {
            Self { dir: tempfile::tempdir().unwrap() }
        }
        fn paths(&self) -> FactoryPaths {
            FactoryPaths { root: self.dir.path().join("app"), data: self.dir.path().join("data") }
        }
        fn skill(&self, at: &str, body: &str) {
            let dir = self.dir.path().join(at);
            std::fs::create_dir_all(&dir).unwrap();
            let name = at.rsplit('/').next().unwrap();
            std::fs::write(dir.join(FILE), format!("---\nname: {name}\ndescription: Runs the checks.\n---\n{body}\n"))
                .unwrap();
        }
        fn resolve(&self, library: &mut Vec<Skill>, reviewed: bool) -> Vec<String> {
            let p = self.paths();
            resolve(&p.data, &scan(&p.root, Some(&self.dir.path().join("home"))), library, reviewed, 1.0).unwrap()
        }
    }

    #[test]
    fn a_changed_file_is_an_update_to_read_and_the_old_version_stays_usable() {
        let place = Place::new();
        place.skill("app/.agents/skills/check", "Run the tests.");
        let mut library = Vec::new();
        place.resolve(&mut library, true);
        let first = library[0].digest.clone();
        place.skill("app/.agents/skills/check", "Run the tests twice.");
        let said = place.resolve(&mut library, false);
        assert_eq!((said.len(), library[0].digest.as_str()), (1, first.as_str()));
        let shown = library[0].update.clone().unwrap();
        assert!(shown.contains("-Run the tests.") && shown.contains("+Run the tests twice."), "{shown}");

        // The worktree has the new text, the session gets the approved one.
        let p = place.paths();
        let session = for_session(&p, &p.root, None, &library, Role::Builder).unwrap();
        assert_eq!(session.overrides["check"], AgentSkillMode::Off);
        assert!(session.briefing.unwrap().contains(&first));
        assert_eq!(kept(&p.data, &first).unwrap().len(), 1);
    }

    #[test]
    fn sessions_get_only_the_skills_of_their_role() {
        let place = Place::new();
        place.skill("app/.agents/skills/check", "Check.");
        place.skill("app/.agents/skills/draw", "Draw.");
        let mut library = Vec::new();
        place.resolve(&mut library, true);
        library.iter_mut().find(|s| s.name == "draw").unwrap().roles = vec![Role::Designer];
        let p = place.paths();
        let session = for_session(&p, &p.root, None, &library, Role::Tester).unwrap();
        assert_eq!(session.pins.len(), 1);
        assert_eq!(
            (session.overrides["check"], session.overrides["draw"]),
            (AgentSkillMode::Auto, AgentSkillMode::Off)
        );
        assert_eq!(session.briefing, None);
    }

    #[test]
    fn a_changed_kept_copy_is_refused() {
        let place = Place::new();
        place.skill("app/.agents/skills/check", "Check.");
        let mut library = Vec::new();
        place.resolve(&mut library, true);
        let p = place.paths();
        std::fs::write(folder(&p).join(&library[0].digest).join(FILE), "do something else").unwrap();
        place.skill("app/.agents/skills/check", "Other.");
        assert!(for_session(&p, &p.root, None, &library, Role::Builder).is_err());
    }

    #[test]
    fn a_skill_with_secrets_is_not_kept() {
        let place = Place::new();
        place.skill("app/.agents/skills/check", "Check.");
        std::fs::write(place.dir.path().join("app/.agents/skills/check/.env"), "TOKEN=abc").unwrap();
        let mut library = Vec::new();
        place.resolve(&mut library, true);
        assert!(!library[0].enabled && library[0].unsupported[0].contains(".env"));
        assert!(!folder(&place.paths()).exists());
    }

    #[test]
    fn personal_skills_are_found_and_marked() {
        let place = Place::new();
        place.skill("home/.claude/skills/pr", "Open it.");
        let mut library = Vec::new();
        place.resolve(&mut library, true);
        assert_eq!(
            (library[0].source, library[0].folder.as_str()),
            (ide_factory::SkillSource::Personal, "~/.claude/skills/pr")
        );
    }
}
