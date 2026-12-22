//! Compiling a game's C# before it runs: Godot loads the assembly `dotnet build` leaves in `.godot`.

use ide_core::output_encoding::decode_tool_output;
use ide_core::{IdeError, IdeResult};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// The game's C# project, beside `project.godot`; `None` for a game without C#.
pub fn csharp_project(game: &Path) -> Option<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(game)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("csproj")))
        .collect();
    found.sort();
    found.into_iter().next()
}

/// The errors of a build's output, each once, with paths relative to `game`.
fn errors(output: &str, game: &Path) -> Vec<String> {
    let root = format!("{}/", game.display());
    let mut out: Vec<String> = Vec::new();
    for line in output.lines().map(str::trim).filter(|l| l.contains(": error ") || l.starts_with("error ")) {
        let line = line.replace(&root, "");
        // MSBuild ends each line with the project it was building.
        let line = line.rsplit_once(" [").map_or(line.as_str(), |(head, _)| head).to_owned();
        if !out.contains(&line) {
            out.push(line);
        }
    }
    out
}

/// Builds the game's C#. Blocks; a failed build is an error that lists what to fix.
pub fn build(game: &Path, project: &Path) -> IdeResult<()> {
    // Behind a symlink Godot's generator writes wrong script paths, and the game finds no C# class.
    let (game, project) = (&ide_core::canonicalize(game)?, &ide_core::canonicalize(project)?);
    let mut command = Command::new("dotnet");
    command
        .args(["build", "-nologo", "-v:q", "-clp:NoSummary"])
        .arg(project)
        .current_dir(game)
        .env("PATH", ide_core::tool_path::search_path_in(game))
        .stdin(Stdio::null());
    let output = ide_core::process::prepare(&mut command).output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            IdeError::missing_tool("dotnet")
        } else {
            IdeError::internal(format!("dotnet build: {e}"))
        }
    })?;
    if output.status.success() {
        return Ok(());
    }
    let text = decode_tool_output(&output.stdout);
    let found = errors(&text, game);
    let shown = if found.is_empty() { text.trim().to_owned() } else { found.join("\n") };
    Err(IdeError::invalid(format!("The game's C# doesn't build:\n{shown}")))
}

/// Physics ticks a second the project asks for.
pub fn ticks_per_second(game: &Path) -> u32 {
    setting(game, "physics", "common/physics_ticks_per_second")
        .and_then(|v| v.parse().ok())
        .filter(|n| *n > 0)
        .unwrap_or(60)
}

/// A value of `project.godot`, as written.
pub fn setting(game: &Path, section: &str, key: &str) -> Option<String> {
    let text = std::fs::read_to_string(game.join("project.godot")).ok()?;
    let mut inside = false;
    for line in text.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            inside = name == section;
        } else if inside
            && let Some((name, value)) = line.split_once('=')
            && name.trim() == key
        {
            return Some(value.trim().trim_matches('"').to_owned());
        }
    }
    None
}

/// Files Godot turns into its own format before a game can load them.
const ASSETS: &[&str] = &[
    "png", "jpg", "jpeg", "svg", "webp", "bmp", "tga", "exr", "hdr", "wav", "ogg", "mp3", "glb", "gltf", "fbx", "obj",
    "dae", "blend", "ttf", "otf", "woff", "woff2", "csv", "po",
];

/// Whether assets or script names changed since Godot last imported the project.
pub fn needs_import(game: &Path) -> bool {
    fn newer(dir: &Path, than: std::time::SystemTime, depth: u8) -> bool {
        std::fs::read_dir(dir).into_iter().flatten().flatten().any(|entry| {
            let (path, name) = (entry.path(), entry.file_name().to_string_lossy().into_owned());
            if name.starts_with('.') || matches!(name.as_str(), "bin" | "obj") {
                return false;
            }
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                // Godot leaves a folder with this file alone.
                return depth < 12 && !path.join(".gdignore").exists() && newer(&path, than, depth + 1);
            }
            let asset = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e == "gd" || ASSETS.contains(&e.to_ascii_lowercase().as_str()));
            asset && entry.metadata().and_then(|m| m.modified()).is_ok_and(|t| t > than)
        })
    }
    match std::fs::metadata(game.join(".godot/global_script_class_cache.cfg")).and_then(|m| m.modified()) {
        Ok(at) => {
            std::fs::metadata(game.join(MARK)).and_then(|m| m.modified()).map_or(true, |m| newer(game, m.max(at), 0))
        }
        Err(_) => true,
    }
}

/// Written after an import, as Godot only touches the files that changed.
const MARK: &str = ".godot/openidea-imported";

/// Imports the project's assets with Godot, without a window. Blocks.
pub fn import(godot: &Path, game: &Path) -> IdeResult<()> {
    let output = run_godot(godot, game, &["--headless", "--import"])?;
    if !output.0 {
        return Err(IdeError::invalid(format!("Godot could not import the project's files:\n{}", output.1)));
    }
    let _ = std::fs::write(game.join(MARK), "");
    Ok(())
}

/// Whether it ended well, and its errors (its last lines when it named none).
fn run_godot(godot: &Path, game: &Path, args: &[&str]) -> IdeResult<(bool, String)> {
    let mut command = Command::new(godot);
    command
        .arg("--path")
        .arg(game)
        .args(args)
        .current_dir(game)
        .env("PATH", ide_core::tool_path::search_path_in(game))
        .stdin(Stdio::null());
    let output =
        ide_core::process::prepare(&mut command).output().map_err(|e| IdeError::internal(format!("run Godot: {e}")))?;
    let text = format!("{}\n{}", decode_tool_output(&output.stdout), decode_tool_output(&output.stderr));
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let mut errors: Vec<&str> = lines.iter().copied().filter(|l| l.contains("ERROR")).collect();
    if errors.is_empty() {
        errors = lines[lines.len().saturating_sub(12)..].to_vec();
    }
    errors.truncate(30);
    Ok((output.status.success(), errors.join("\n")))
}

/// The Godot for this game: the .NET version when it has C#.
pub fn godot(game: &Path) -> IdeResult<PathBuf> {
    let csharp = csharp_project(game).is_some();
    ide_sdk::godot::find_for(csharp).ok_or_else(|| {
        IdeError::unavailable(if csharp { ide_sdk::godot::DOTNET_NOT_FOUND } else { ide_sdk::godot::NOT_FOUND })
    })
}

/// The game of a project: `project.godot` in its root, else in one of the root's folders.
pub fn find_game(root: &Path) -> Option<PathBuf> {
    if ide_sdk::godot::is_project(root) {
        return Some(root.to_owned());
    }
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(root).ok()?.flatten().map(|e| e.path()).collect();
    dirs.sort();
    dirs.into_iter().find(|d| ide_sdk::godot::is_project(d))
}

/// Builds the C# and imports assets, as far as something changed. Blocks.
pub fn prepare(godot: &Path, game: &Path) -> IdeResult<()> {
    if let Some(project) = csharp_project(game) {
        build(game, &project)?;
    }
    if needs_import(game) {
        import(godot, game)?;
    }
    Ok(())
}

/// The names of the project's export presets.
pub fn presets(game: &Path) -> Vec<String> {
    let text = std::fs::read_to_string(game.join("export_presets.cfg")).unwrap_or_default();
    let mut out = Vec::new();
    let mut inside = false;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            inside = line.starts_with("[preset.") && !line.ends_with(".options]");
        } else if let (true, Some(name)) = (inside, line.strip_prefix("name=")) {
            out.push(name.trim_matches('"').to_owned());
        }
    }
    out
}

/// Exports a debug build with one of the project's presets. Blocks.
pub fn export_debug(godot: &Path, game: &Path, preset: &str, to: &Path) -> IdeResult<()> {
    let names = presets(game);
    if !names.iter().any(|n| n == preset) {
        return Err(IdeError::invalid(if names.is_empty() {
            "The project has no export presets (export_presets.cfg): add one in Godot under Project > Export.".into()
        } else {
            format!("There is no export preset \"{preset}\". The project has: {}", names.join(", "))
        }));
    }
    if let Some(dir) = to.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let (ok, errors) = run_godot(godot, game, &["--headless", "--export-debug", preset, &to.to_string_lossy()])?;
    // Godot can end well after an export that failed.
    if !ok || !to.exists() {
        return Err(IdeError::unavailable(format!("Godot could not export the game:\n{errors}")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_are_listed_once_relative_to_the_game() {
        let text = "/g/Player.cs(12,9): error CS0103: The name 'x' does not exist [/g/Game.csproj]\n\
                    /g/Player.cs(12,9): error CS0103: The name 'x' does not exist [/g/Game.csproj]\n\
                    /g/Main.cs(1,1): warning CS0168: unused [/g/Game.csproj]\n";
        assert_eq!(errors(text, Path::new("/g")), ["Player.cs(12,9): error CS0103: The name 'x' does not exist"]);
    }

    #[test]
    fn the_csharp_project_sits_beside_the_game() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(csharp_project(dir.path()), None);
        let project = dir.path().join("Game.csproj");
        std::fs::write(&project, "").unwrap();
        assert_eq!(csharp_project(dir.path()), Some(project));
    }

    #[test]
    fn a_game_is_found_in_the_root_or_one_folder_down() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(find_game(dir.path()), None);
        let game = dir.path().join("game");
        std::fs::create_dir(&game).unwrap();
        std::fs::write(game.join("project.godot"), "").unwrap();
        assert_eq!(find_game(dir.path()), Some(game));
        std::fs::write(dir.path().join("project.godot"), "").unwrap();
        assert_eq!(find_game(dir.path()), Some(dir.path().to_owned()));
    }

    #[test]
    fn the_project_file_tells_the_tick_rate_and_the_presets() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(ticks_per_second(dir.path()), 60);
        let text = "[physics]\n\ncommon/physics_ticks_per_second=120\n[other]\ncommon/physics_ticks_per_second=5\n";
        std::fs::write(dir.path().join("project.godot"), text).unwrap();
        assert_eq!(ticks_per_second(dir.path()), 120);
        let presets_file = "[preset.0]\nname=\"macOS\"\n[preset.0.options]\nname=\"no\"\n[preset.1]\nname=\"Web\"\n";
        std::fs::write(dir.path().join("export_presets.cfg"), presets_file).unwrap();
        assert_eq!(presets(dir.path()), ["macOS", "Web"]);
    }

    #[test]
    fn assets_are_imported_once_until_one_changes() {
        let dir = tempfile::tempdir().unwrap();
        assert!(needs_import(dir.path()));
        std::fs::create_dir(dir.path().join(".godot")).unwrap();
        std::fs::write(dir.path().join(".godot/global_script_class_cache.cfg"), "").unwrap();
        std::fs::write(dir.path().join(MARK), "").unwrap();
        assert!(!needs_import(dir.path()));
        let picture = std::fs::File::create(dir.path().join("coin.png")).unwrap();
        picture.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(5)).unwrap();
        assert!(needs_import(dir.path()));
    }
}
