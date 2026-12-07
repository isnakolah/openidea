//! Builds, tests and runs an agent starts in its own shell run in the IDE's Run tool window
//! (`agents.routeCommands`): the agent's `PATH` starts with a directory of shims that hand
//! those commands to `<app exe> --agent-exec` (see [`ide_mcp::agent_exec`]). Unix only.

use ide_mcp::agent_exec::{EXEC_ENV, PROJECT_ENV, REAL_PATH_ENV, SHIMS_DIR_NAME, SHIMS_ENV, without_shims};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// The shim directory of this app version: under the user's home, whose path has no spaces on
/// macOS (the app data directory's does, which some build scripts trip over on `PATH`).
pub(crate) fn shim_dir(home: Option<&Path>, cli_dir: &Path) -> PathBuf {
    let base = match home {
        Some(home) => home.join(".openidea"),
        None => cli_dir.parent().unwrap_or(cli_dir).to_path_buf(),
    };
    base.join(SHIMS_DIR_NAME).join(env!("CARGO_PKG_VERSION"))
}

/// Writes the shims into `dir` once per process; whether they are there.
pub(crate) fn ensure_shims(dir: &Path) -> bool {
    static INSTALLED: parking_lot::Mutex<Vec<PathBuf>> = parking_lot::Mutex::new(Vec::new());
    let mut installed = INSTALLED.lock();
    if installed.iter().any(|d| d == dir) {
        return true;
    }
    match ide_mcp::agent_exec::install_shims(dir) {
        Ok(()) => {
            installed.push(dir.to_path_buf());
            true
        }
        Err(e) => {
            tracing::warn!("agent command shims in {}: {e}", dir.display());
            false
        }
    }
}

/// `env` (an agent's launch environment, over the IDE's) with the shims first on `PATH` and what
/// they need: the forwarder (`exe`), the `PATH` without them, the project and the session nonce.
/// `inherited_path` is the `PATH` the agent gets when `env` sets none.
pub(crate) fn apply(
    env: &mut Vec<(String, String)>,
    exe: &Path,
    shims: &Path,
    inherited_path: &OsStr,
    project: &Path,
    nonce: &str,
) {
    let original = env.iter().rev().find(|(k, _)| k == "PATH").map(|(_, v)| v.clone());
    let real = without_shims(original.as_deref().map_or(inherited_path, OsStr::new));
    let mut path = vec![shims.to_path_buf()];
    path.extend(std::env::split_paths(&real));
    let Ok(path) = std::env::join_paths(path) else { return };
    let set = [
        ("PATH", path.to_string_lossy().into_owned()),
        (REAL_PATH_ENV, real.to_string_lossy().into_owned()),
        (EXEC_ENV, exe.to_string_lossy().into_owned()),
        (SHIMS_ENV, shims.to_string_lossy().into_owned()),
        (PROJECT_ENV, project.to_string_lossy().into_owned()),
        (ide_mcp::SESSION_NONCE_ENV, nonce.to_owned()),
    ];
    env.retain(|(k, _)| !set.iter().any(|(s, _)| s == k));
    env.extend(set.into_iter().map(|(k, v)| (k.to_owned(), v)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shims_go_first_and_the_real_path_leaves_them_out() {
        let shims = PathBuf::from(format!("/home/me/.openidea/{SHIMS_DIR_NAME}/1.0"));
        let stale = format!("/home/me/.openidea/{SHIMS_DIR_NAME}/0.9");
        let mut env = vec![("FOO".to_owned(), "1".to_owned())];
        let inherited = format!("{stale}:/usr/bin:/bin");
        apply(&mut env, Path::new("/app/openidea"), &shims, OsStr::new(&inherited), Path::new("/p"), "n0nce");
        let get = |k: &str| env.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
        assert_eq!(get("PATH"), Some(format!("{}:/usr/bin:/bin", shims.display()).as_str()));
        assert_eq!(get(REAL_PATH_ENV), Some("/usr/bin:/bin"));
        assert_eq!(get(EXEC_ENV), Some("/app/openidea"));
        assert_eq!(get(PROJECT_ENV), Some("/p"));
        assert_eq!(get(ide_mcp::SESSION_NONCE_ENV), Some("n0nce"));
        assert_eq!(get("FOO"), Some("1"));
    }

    #[test]
    fn a_path_the_agent_sets_is_the_one_kept() {
        let mut env = vec![("PATH".to_owned(), "/custom/bin".to_owned())];
        apply(
            &mut env,
            Path::new("/x"),
            Path::new("/s/openidea-agent-shims/1"),
            OsStr::new("/usr/bin"),
            Path::new("/p"),
            "n",
        );
        assert_eq!(env.iter().filter(|(k, _)| k == "PATH").count(), 1);
        let path = &env.iter().find(|(k, _)| k == "PATH").unwrap().1;
        assert_eq!(path, "/s/openidea-agent-shims/1:/custom/bin");
    }

    #[test]
    fn the_shim_directory_is_per_version() {
        let dir = shim_dir(Some(Path::new("/home/me")), Path::new("/data/agents/cli"));
        assert_eq!(dir, Path::new("/home/me/.openidea").join(SHIMS_DIR_NAME).join(env!("CARGO_PKG_VERSION")));
        let dir = shim_dir(None, Path::new("/data/agents/cli"));
        assert!(dir.starts_with("/data/agents"));
    }
}
