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
}
