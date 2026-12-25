//! Reads a repository by rules: a folder in, facts out. No network, no model, no Git, and nothing in the
//! folder is run.
//!
//! What a rule can't tell is not guessed. A name that is put together in the code has [`OPEN`] where
//! the unknown part is: an open end, for the Architect to look at. Its hints say what is known near it.
//!
//! Who has a connection, and who uses it:
//! - an endpoint: who answers it has it, who calls it uses it;
//! - an event (a type or a name that is published): who publishes it has it, who listens uses it;
//! - a queue or a topic: who takes from it, or declares it, has it, who puts into it uses it;
//! - a package, a pipeline template, a setting: who makes it has it.

mod about;
mod clients;
mod endpoints;
mod events;
mod packages;
mod pipelines;
mod plain;
mod settings;
mod source;
#[cfg(test)]
mod tests;
mod values;

use super::digest;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::secrets;
use ide_factory::setup::{is_secret_file, scrub};
use ide_factory::{CodePlace, ConnectionKind, KnownBy, Provided, Reading, Use};
use plain::Plain;
use source::{Lang, Source};
use std::collections::BTreeSet;
use std::io::Read as _;
use std::path::Path;
use values::Code;

/// Stands for the part of a name that only the running program knows: `GET /points/…`.
pub const OPEN: &str = "…";

/// A larger file was made by a program.
const MOST_BYTES: u64 = 1024 * 1024;
/// So was one with a longer line.
const MOST_LINE: usize = 5_000;
/// All files together.
const MOST_READ: usize = 32 * 1024 * 1024;
const MOST_FILES: usize = 20_000;
/// Things used, and things provided.
const MOST_FACTS: usize = 5_000;
const LONGEST_NAME: usize = 200;

/// Folders with the work of others, or of a build.
const SKIPPED: &[&str] = &[
    ".git",
    ".openidea",
    "node_modules",
    "bower_components",
    "vendor",
    "third_party",
    "dist",
    "obj",
    "target",
    "out",
    ".venv",
    "venv",
    "site-packages",
    "__pycache__",
    ".gradle",
    ".idea",
    ".vs",
    ".next",
    ".terraform",
    "Pods",
];

const TOO_LARGE: &str = "It is very large. Only a part of it was read.";

/// Whether a name has a part that is put together in the code.
pub fn is_open(name: &str) -> bool {
    name.contains(OPEN)
}

/// What the rules find in a folder that holds `commit`. [`Reading::repository`] is left empty: a folder
/// does not know its id. So are the owner and the places, which are not found by rules.
pub fn read(dir: &Path, commit: &str, cancel: &CancellationToken) -> IdeResult<Reading> {
    let Files { sources, plains, whole } = files(dir, cancel)?;
    let mut out = Gathered { commit, uses: Vec::new(), provides: Vec::new(), seen: BTreeSet::new(), whole };
    let going = || if cancel.is_cancelled() { Err(IdeError::cancelled()) } else { Ok(()) };

    let values = settings::files(&plains, &mut out);
    for plain in &plains {
        going()?;
        settings::given(plain, &mut out);
        events::declared(plain, &mut out);
        packages::read(plain, &mut out);
        pipelines::read(plain, &mut out);
    }
    packages::drop_own(&mut out);
    let built_with = about::built_with(&sources, &plains);
    let what = about::what(&plains);

    going()?;
    let code = Code::new(sources);
    let registered = clients::registered(&code, &values);
    let groups = endpoints::prefixes(&code);
    for (file, source) in code.sources.iter().enumerate() {
        going()?;
        settings::read_in_code(source, &code.reads[file], &mut out);
        endpoints::read(&code, file, &groups, &mut out);
        clients::read(&code, file, &registered, &values, &mut out);
        events::read(&code, file, &values, &mut out);
    }
    going()?;
    out.uses.sort_by(|a, b| {
        (a.kind as u8, &a.name, &a.at.path, a.at.line).cmp(&(b.kind as u8, &b.name, &b.at.path, b.at.line))
    });
    let place = |p: &Provided| p.at.as_ref().map(|a| (a.path.clone(), a.line));
    out.provides.sort_by(|a, b| (a.kind as u8, &a.name, place(a)).cmp(&(b.kind as u8, &b.name, place(b))));
    // The first place is enough to show where something is.
    out.provides.dedup_by(|b, a| a.kind == b.kind && a.name == b.name);
    Ok(Reading {
        repository: String::new(),
        commit: commit.to_owned(),
        what: what.map(|text| (text, KnownBy::Rules)),
        owner: None,
        built_with,
        provides: out.provides,
        uses: out.uses,
        places: Vec::new(),
        cost_usd: 0.0,
        trouble: (!out.whole).then(|| TOO_LARGE.to_owned()),
    })
}

/// Where something was found: a file and an offset in it.
#[derive(Clone, Copy)]
enum Place<'a> {
    Code(&'a Source, usize),
    Plain(&'a Plain, usize),
}

struct Gathered<'a> {
    commit: &'a str,
    uses: Vec<Use>,
    provides: Vec<Provided>,
    /// The same thing on the same line counts once.
    seen: BTreeSet<(bool, u8, String, String, u32)>,
    whole: bool,
}

impl Gathered<'_> {
    fn uses(&mut self, kind: ConnectionKind, name: &str, place: Place<'_>, mut hints: Vec<String>) {
        let Some(at) = self.place(true, kind, name, place) else { return };
        hints.retain(|h| scrub(h) == *h && h.len() <= LONGEST_NAME);
        if self.uses.len() < MOST_FACTS {
            self.uses.push(Use { kind, name: name.to_owned(), at, hints });
        } else {
            self.whole = false;
        }
    }

    /// Only what is known as a whole: there is nowhere to say what is open.
    fn provides(&mut self, kind: ConnectionKind, name: &str, place: Place<'_>) {
        if is_open(name) {
            return;
        }
        let Some(at) = self.place(false, kind, name, place) else { return };
        if self.provides.len() < MOST_FACTS {
            self.provides.push(Provided { kind, name: name.to_owned(), at: Some(at) });
        } else {
            self.whole = false;
        }
    }

    /// `None` for a name that is none, that holds a secret, or that was found there already.
    fn place(&mut self, used: bool, kind: ConnectionKind, name: &str, place: Place<'_>) -> Option<CodePlace> {
        if name.trim().is_empty() || name.len() > LONGEST_NAME || name.contains(char::is_control) || scrub(name) != name
        {
            return None;
        }
        let (path, line, text) = match place {
            Place::Code(source, at) => {
                let line = source.line(at);
                (&source.path, line, source.line_text(line))
            }
            Place::Plain(plain, at) => {
                let line = plain.line(at);
                (&plain.path, line, plain.line_text(line))
            }
        };
        let new = self.seen.insert((used, kind as u8, name.to_owned(), path.clone(), line));
        new.then(|| CodePlace { path: path.clone(), line, commit: self.commit.to_owned(), digest: digest(text) })
    }
}

// ------------------------------------------------------------------------------------------------

struct Files {
    sources: Vec<Source>,
    plains: Vec<Plain>,
    /// Nothing was left out for its size.
    whole: bool,
}

/// Every file the rules read, in the order of their paths. Links are not followed: one could lead out of
/// the folder.
fn files(dir: &Path, cancel: &CancellationToken) -> IdeResult<Files> {
    let walk = ignore::WalkBuilder::new(dir)
        .standard_filters(false)
        .follow_links(false)
        .sort_by_file_name(|a, b| a.cmp(b))
        .filter_entry(|e| {
            let folder = e.file_type().is_some_and(|t| t.is_dir());
            e.depth() == 0 || !folder || !SKIPPED.iter().any(|s| e.file_name() == *s)
        })
        .build();
    let mut out = Files { sources: Vec::new(), plains: Vec::new(), whole: true };
    let (mut count, mut bytes) = (0, 0);
    for entry in walk {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let entry = match entry {
            Ok(entry) => entry,
            // Without the folder itself there is nothing to tell.
            Err(e) if e.depth().unwrap_or(0) == 0 => {
                return Err(IdeError::unavailable(format!("The folder could not be read: {e}")));
            }
            Err(_) => {
                out.whole = false;
                continue;
            }
        };
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let Some(path) = relative(dir, entry.path()) else { continue };
        let lang = Lang::of(&path).filter(|_| !is_made(&path));
        if (lang.is_none() && !is_plain(&path)) || is_secret_file(&path) || secrets::by_name(&path) || is_test(&path) {
            continue;
        }
        let Some(text) = text_of(entry.path()) else { continue };
        count += 1;
        bytes += text.len();
        if count > MOST_FILES || bytes > MOST_READ {
            out.whole = false;
            break;
        }
        match lang {
            Some(lang) => out.sources.push(Source::new(path, lang, text)),
            None => out.plains.push(Plain::new(path, text)),
        }
    }
    Ok(out)
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    let parts = path.strip_prefix(root).ok()?.components().map(|c| c.as_os_str().to_str());
    Some(parts.collect::<Option<Vec<_>>>()?.join("/"))
}

/// The text of a file that a person wrote, by its size and its lines.
fn text_of(path: &Path) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    if file.metadata().ok()?.len() > MOST_BYTES {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MOST_BYTES + 1).read_to_end(&mut bytes).ok()?;
    let fits = bytes.len() as u64 <= MOST_BYTES
        && !bytes.contains(&0)
        && bytes.split(|b| *b == b'\n').all(|line| line.len() <= MOST_LINE);
    fits.then(|| String::from_utf8_lossy(&bytes).into_owned())
}

/// Files that are no code and that a rule reads.
fn is_plain(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    let end = name.rsplit_once('.').map_or("", |(_, e)| e);
    let lock = name.contains("lock") || name.contains("shrinkwrap");
    !lock
        && (matches!(
            end,
            "json" | "yml" | "yaml" | "csproj" | "props" | "properties" | "tf" | "bicep" | "gradle" | "kts"
        ) || matches!(name.as_str(), "pom.xml" | "go.mod" | "cargo.toml" | "pyproject.toml" | "readme.md")
            || name.ends_with(".versions.toml")
            || (name.starts_with("requirements") && end == "txt")
            || name.starts_with(".env"))
}

/// Code written by a program for a program.
fn is_made(path: &str) -> bool {
    [".min.js", ".bundle.js", ".d.ts", ".designer.cs", "_pb2.py", ".pb.go"]
        .iter()
        .any(|e| path.to_ascii_lowercase().ends_with(e))
}

/// Tests call addresses and send events that nobody has.
fn is_test(path: &str) -> bool {
    let mut parts = path.split('/').rev();
    let name = parts.next().unwrap_or(path);
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    let of_file = [".test", ".spec", "_test", "_spec", ".stories"].iter().any(|e| stem.ends_with(e))
        || (stem.starts_with("test_") && name.ends_with(".py"))
        || stem == "conftest"
        || ["Test", "Tests", "IT"].iter().any(|e| {
            stem.strip_suffix(e).is_some_and(|s| s.ends_with(|c: char| c.is_ascii_lowercase()))
                && [".cs", ".java", ".kt"].iter().any(|l| name.ends_with(l))
        });
    of_file
        || parts.any(|folder| {
            let last = folder.rsplit('.').next().unwrap_or(folder);
            matches!(
                last.to_ascii_lowercase().as_str(),
                "test"
                    | "tests"
                    | "__tests__"
                    | "__mocks__"
                    | "mocks"
                    | "fixtures"
                    | "testdata"
                    | "e2e"
                    | "spec"
                    | "integrationtests"
                    | "unittests"
                    | "examples"
                    | "samples"
            )
        })
}
