//! Windows deployment is available in Mac builds that include the dogfood runner.
use crate::{RunConfig, dotnet::Project};
use std::path::{Path, PathBuf};

pub(super) fn runner() -> Option<PathBuf> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let binary = std::env::current_exe().ok()?;
    let script = binary.parent()?.parent()?.join("Resources/windows/publish.sh");
    script.is_file().then_some(script)
}

fn desktop_framework(tfm: &str) -> bool {
    let Some(version) = tfm.strip_prefix("net") else { return false };
    let (version, platform) = version.split_once('-').unwrap_or((version, ""));
    let Some((major, minor)) = version.split_once('.') else { return false };
    major.parse::<u32>().is_ok_and(|n| n >= 6)
        && minor.parse::<u32>().is_ok()
        && (platform.is_empty() || platform.starts_with("windows"))
}

pub(super) fn append(out: &mut Vec<RunConfig>, script: &Path, path: &str, project: &Project) {
    if !project.executable || project.test || project.web || project.aspire_host {
        return;
    }
    let file = Path::new(path);
    let Some(filename) = file.file_name().and_then(|s| s.to_str()) else { return };
    let name = file.file_stem().unwrap_or_default().to_string_lossy();
    for framework in project.frameworks.iter().filter(|tfm| desktop_framework(tfm)) {
        let suffix = if project.frameworks.len() > 1 { format!(" ({framework})") } else { String::new() };
        for (verb, label) in [("publish", "Publish Windows x64"), ("run", "Deploy and Run Windows x64")] {
            let mut config = super::config(
                format!("windows-dotnet:{path}:{framework}:{verb}"),
                format!("{name}: {label}{suffix}"),
                "shell",
                "/bin/bash",
                &[&script.to_string_lossy(), verb, filename, framework],
            );
            config.cwd = file.parent().filter(|p| !p.as_os_str().is_empty()).map(Into::into);
            out.push(config);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_targets_only_for_desktop_executables() {
        let script = Path::new("/Applications/IDE Test.app/Contents/Resources/windows/publish.sh");
        let mut project = Project {
            executable: true,
            frameworks: ["net10.0", "net8.0-windows10.0.19041.0", "net8.0-ios", "net48", "net9.0-macos"]
                .map(String::from)
                .to_vec(),
            ..Default::default()
        };
        let mut out = vec![];
        let path = "Apps/App One/Some App.csproj";
        append(&mut out, script, path, &project);
        assert_eq!(out.len(), 4);
        assert_eq!(out[0].args[1], "publish");
        assert_eq!(out[1].args, [script.to_str().unwrap(), "run", "Some App.csproj", "net10.0"]);
        assert_eq!(out[1].cwd.as_deref(), Some(Path::new("Apps/App One")));
        assert_eq!(out[2].args[3], "net8.0-windows10.0.19041.0");
        assert_ne!(out[0].id, out[2].id);
        out.clear();
        project.test = true;
        append(&mut out, script, path, &project);
        project.test = false;
        project.web = true;
        append(&mut out, script, path, &project);
        project.web = false;
        project.executable = false;
        append(&mut out, script, path, &project);
        assert!(out.is_empty());
    }
}
