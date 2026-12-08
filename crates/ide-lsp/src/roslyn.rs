//! Roslyn applies a changed `.editorconfig` at once, but reads a new one (as a severity quick fix
//! creates) only when a project reloads. Its source generators run in "balanced" mode: they rerun
//! only when the client asks (`workspace/_roslyn_refreshSourceGenerators`, as VS Code's C# extension
//! does after a save or a build), so without asking the editor keeps an old copy of the generated
//! files and its problems.

use std::path::{Path, PathBuf};

pub(crate) const NAME: &str = "roslyn-language-server";

/// The projects to report as changed for the `.editorconfig` files among `created`.
pub(crate) fn projects_under_new_editorconfigs(created: &[PathBuf]) -> Vec<PathBuf> {
    created
        .iter()
        .filter(|p| p.file_name().is_some_and(|n| n == ".editorconfig"))
        .filter_map(|p| p.parent())
        .flat_map(|dir| ignore::WalkBuilder::new(dir).build().flatten())
        .map(ignore::DirEntry::into_path)
        .filter(|p| p.extension().is_some_and(|x| x == "csproj" || x == "vbproj"))
        .collect()
}

/// The method that reruns Roslyn's source generators.
pub(crate) const REFRESH_SOURCE_GENERATORS: &str = "workspace/_roslyn_refreshSourceGenerators";

/// Whether the files that changed on disk call for rerunning the source generators, and if so
/// whether to force it: a rebuilt assembly (a generator's own, or one it reads) leaves the
/// generators' inputs looking unchanged. `None` when nothing a generator reads changed.
pub(crate) fn source_generator_refresh<'a>(changed: impl IntoIterator<Item = &'a PathBuf>) -> Option<bool> {
    let mut refresh = None;
    for p in changed {
        let Some(ext) = p.extension().and_then(|e| e.to_str()) else { continue };
        match ext.to_ascii_lowercase().as_str() {
            "dll" => return Some(true),
            "cs" | "razor" | "cshtml" | "csproj" | "props" | "targets" | "editorconfig" | "json" | "xml"
                if !in_build_output(p) =>
            {
                refresh = Some(false)
            }
            _ => {}
        }
    }
    refresh
}

/// `obj/` holds the build's own generated sources: a build rewrites them every time.
fn in_build_output(p: &Path) -> bool {
    p.components().any(|c| c.as_os_str() == "obj")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_editorconfig_reloads_the_projects_below_it() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        std::fs::create_dir_all(root.join("a")).unwrap();
        std::fs::write(root.join("a/A.csproj"), "").unwrap();
        std::fs::write(root.join("a/A.cs"), "").unwrap();
        assert_eq!(projects_under_new_editorconfigs(&[root.join(".editorconfig")]), [root.join("a/A.csproj")]);
        assert!(projects_under_new_editorconfigs(&[root.join("a/A.cs")]).is_empty());
    }

    #[test]
    fn source_changes_rerun_the_generators_and_a_rebuilt_assembly_forces_it() {
        let p = |s: &str| PathBuf::from(s);
        assert_eq!(source_generator_refresh(&[p("/s/Api/Todo.cs")]), Some(false));
        assert_eq!(source_generator_refresh(&[p("/s/Api/Api.csproj")]), Some(false));
        assert_eq!(source_generator_refresh(&[p("/s/Api/Todo.cs"), p("/s/Gen/bin/Debug/Gen.dll")]), Some(true));
        assert_eq!(source_generator_refresh(&[p("/s/Api/obj/Debug/Api.AssemblyInfo.cs")]), None);
        assert_eq!(source_generator_refresh(&[p("/s/README.md")]), None);
    }
}
