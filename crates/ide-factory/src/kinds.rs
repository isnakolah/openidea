//! The kinds of software a factory can build.
//!
//! A kind is data: its words, where the result runs, how a check is proven and the stages. A project adds its own as
//! `.openidea/factory/kinds/<id>.toml`; nothing else in the factory asks which kind it is.

use crate::model::FactoryKind;
use crate::policy::AGREEMENT;
use serde::Deserialize;
use std::path::Path;

/// Editor tabs a result can run in.
const SURFACES: [&str; 4] = ["browser", "http", "terminal", "game"];
/// Ways the host can prove a check.
const PROVERS: [&str; 4] = ["visit", "flow", "tests", "play"];

/// The kinds a project can have, and what is wrong with the ones it adds itself.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Kinds {
    pub kinds: Vec<FactoryKind>,
    pub problems: Vec<String>,
}

struct BuiltIn {
    id: &'static str,
    title: &'static str,
    surface: (&'static str, &'static str),
    product: &'static str,
    tester: &'static str,
    stages: &'static [&'static str],
    prover: &'static str,
    pins: bool,
    runners: &'static [&'static str],
}

/// The first one is what a project is taken for when nothing says otherwise.
const BUILT_IN: &[BuiltIn] = &[
    BuiltIn {
        id: "web",
        title: "Web app",
        surface: ("browser", "Browser"),
        product: "In the app",
        tester: "Tester",
        stages: &["Idea", "Plan", "Prototype", "First journey", "Build", "Trial", "Polish", "Release", "Live"],
        prover: "visit",
        pins: true,
        runners: &["browser"],
    },
    BuiltIn {
        id: "service",
        title: "Service",
        surface: ("http", "HTTP"),
        product: "In the service",
        tester: "Tester",
        stages: &["Idea", "Plan", "Contract", "First endpoint", "Build", "Trial", "Hardening", "Release", "Live"],
        prover: "flow",
        pins: false,
        runners: &["http"],
    },
    BuiltIn {
        id: "library",
        title: "Library or command line tool",
        surface: ("terminal", "Terminal"),
        product: "In the package",
        tester: "Tester",
        stages: &["Idea", "Plan", "Interface", "First use", "Build", "Trial", "Documentation", "Release", "Live"],
        prover: "tests",
        pins: false,
        runners: &["tests"],
    },
    BuiltIn {
        id: "game",
        title: "Game",
        surface: ("game", "Game"),
        product: "In the game",
        tester: "Playtester",
        stages: &["Idea", "Plan", "Prototype", "First playable", "Production", "Playtest", "Polish", "Release", "Live"],
        prover: "play",
        pins: true,
        runners: &["godot"],
    },
];

fn owned(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| (*s).to_owned()).collect()
}

pub fn built_in() -> Vec<FactoryKind> {
    BUILT_IN
        .iter()
        .map(|k| FactoryKind {
            id: k.id.into(),
            title: k.title.into(),
            surface: k.surface.0.into(),
            surface_title: k.surface.1.into(),
            product_word: k.product.into(),
            tester_word: k.tester.into(),
            stages: owned(k.stages),
            prover: k.prover.into(),
            pins: k.pins,
            runners: owned(k.runners),
        })
        .collect()
}

impl FactoryKind {
    /// Whether its product has web pages, which the browser can draw.
    pub fn shows_pages(&self) -> bool {
        self.surface == "browser"
    }
}

/// A kind as a project writes it down.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    id: String,
    title: String,
    surface: String,
    surface_title: String,
    product_word: String,
    #[serde(default = "tester")]
    tester_word: String,
    stages: Vec<String>,
    prover: String,
    #[serde(default)]
    pins: bool,
    #[serde(default)]
    runners: Vec<String>,
}

fn tester() -> String {
    "Tester".into()
}

fn read(text: &str) -> Result<FactoryKind, String> {
    let w: Written = toml::from_str(text).map_err(|e| e.message().to_owned())?;
    let plain =
        |id: &str| !id.is_empty() && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !plain(&w.id) {
        return Err("its id has to be lowercase letters, digits and dashes".into());
    }
    if BUILT_IN.iter().any(|k| k.id == w.id) {
        return Err(format!("“{}” is a kind of its own already", w.id));
    }
    if !SURFACES.contains(&w.surface.as_str()) {
        return Err(format!("its surface has to be one of {}", SURFACES.join(", ")));
    }
    if !PROVERS.contains(&w.prover.as_str()) {
        return Err(format!("its prover has to be one of {}", PROVERS.join(", ")));
    }
    if w.stages.is_empty() || w.title.trim().is_empty() {
        return Err("it needs a title and stages".into());
    }
    Ok(FactoryKind {
        id: w.id,
        title: w.title,
        surface: w.surface,
        surface_title: w.surface_title,
        product_word: w.product_word,
        tester_word: w.tester_word,
        stages: w.stages,
        prover: w.prover,
        pins: w.pins,
        runners: w.runners,
    })
}

/// A kind file as it was read, or what is wrong with it.
type Reading = Result<FactoryKind, String>;

fn written(root: &Path) -> Vec<(String, Reading)> {
    let folder = root.join(AGREEMENT).join("kinds");
    let mut files: Vec<_> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "toml"))
        .collect();
    files.sort();
    files
        .into_iter()
        .map(|p| {
            let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let kind = std::fs::read_to_string(&p).map_err(|e| e.to_string()).and_then(|t| read(&t));
            (name, kind)
        })
        .collect()
}

/// The built-in kinds, then the project's own. A file that can't be used is named, not skipped
/// silently. Reads files.
pub fn load(root: &Path) -> Kinds {
    let mut out = Kinds { kinds: built_in(), problems: Vec::new() };
    for (file, kind) in written(root) {
        match kind {
            Ok(kind) if out.kinds.iter().any(|k| k.id == kind.id) => {
                out.problems.push(format!("kinds/{file} is not used: another file describes “{}”.", kind.id));
            }
            Ok(kind) => out.kinds.push(kind),
            Err(why) => out.problems.push(format!("kinds/{file} is not used: {why}.")),
        }
    }
    out
}

/// [`load`] without its problems.
pub fn all(root: &Path) -> Vec<FactoryKind> {
    load(root).kinds
}

/// The kind of a project. When the project's own description of it is gone, only what does not
/// depend on it is claimed.
pub(crate) fn find(kinds: &[FactoryKind], id: &str) -> FactoryKind {
    kinds.iter().find(|k| k.id == id).cloned().unwrap_or_else(|| FactoryKind {
        id: id.into(),
        title: id.into(),
        surface: "terminal".into(),
        surface_title: "Terminal".into(),
        product_word: "In the product".into(),
        tester_word: tester(),
        stages: Vec::new(),
        prover: "tests".into(),
        pins: false,
        runners: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_built_in_kinds_are_complete() {
        let kinds = built_in();
        assert_eq!(kinds.iter().map(|k| k.id.as_str()).collect::<Vec<_>>(), ["web", "service", "library", "game"]);
        for k in &kinds {
            assert!(SURFACES.contains(&k.surface.as_str()) && PROVERS.contains(&k.prover.as_str()), "{}", k.id);
            assert_eq!(k.stages.len(), 9, "{}", k.id);
        }
    }

    #[test]
    fn a_project_adds_its_own_kind() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join(AGREEMENT).join("kinds");
        std::fs::create_dir_all(&folder).unwrap();
        let good = "id = \"robot\"\ntitle = \"Robot\"\nsurface = \"terminal\"\nsurface_title = \"Terminal\"\n\
                    product_word = \"On the robot\"\nstages = [\"Idea\", \"Walks\"]\nprover = \"tests\"\n";
        std::fs::write(folder.join("robot.toml"), good).unwrap();
        std::fs::write(folder.join("again.toml"), good).unwrap();
        std::fs::write(folder.join("web.toml"), good.replace("robot", "web")).unwrap();
        std::fs::write(folder.join("broken.toml"), "id = ").unwrap();
        let loaded = load(dir.path());
        assert_eq!(loaded.kinds.len(), 5);
        assert_eq!(loaded.problems.len(), 3, "{:?}", loaded.problems);
        assert_eq!(find(&loaded.kinds, "gone").stages, Vec::<String>::new());
    }
}
