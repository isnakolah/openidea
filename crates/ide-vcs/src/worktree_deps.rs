//! Dependency folders (`node_modules`) a new worktree gets a copy-on-write clone of, so it runs
//! without installing its packages again. A clone shares the main checkout's blocks until either
//! side changes a file: it takes no extra disk space and, with `clonefile(2)`, a fraction of a
//! second for tens of thousands of files.

use crate::Repo;
use crate::cli::run;
use crate::ignore::is_link;
use ide_core::IdeResult;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// Global Settings › Version Control › Copy dependencies into new worktrees.
static ENABLED: AtomicBool = AtomicBool::new(true);

/// Whether new worktrees get clones of the main checkout's dependency folders.
pub fn set_copy_worktree_dependencies(enabled: bool) {
    ENABLED.store(enabled, Ordering::Relaxed);
}

pub fn copy_worktree_dependencies_enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// What [`Repo::clone_dependencies`] did: the folders cloned (absolute, in the worktree) and
/// the one warning to show, if any.
#[derive(Debug, Default)]
pub struct DependencyCopy {
    pub cloned: Vec<PathBuf>,
    pub warning: Option<String>,
}

pub(crate) const UNSUPPORTED: &str =
    "dependencies were not copied: this file system can't clone files; run your restore or install";

impl Repo {
    /// The dependency folders of this checkout a worktree can take: every ignored `node_modules`
    /// git lists as a whole (so never one inside another), outside nested repositories.
    /// Relative, with `/` separators.
    pub(crate) fn dependency_folders(&self) -> IdeResult<Vec<String>> {
        let root = self.root();
        let _scope = self.execution_scope();
        let out = run(root, &["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"], None)?;
        let mut folders: Vec<String> = out
            .stdout
            .split(|&byte| byte == 0)
            .filter_map(|path| std::str::from_utf8(path).ok()?.strip_suffix('/'))
            .filter(|rel| is_dependency_folder(rel) && !in_nested_repo(root, rel))
            .map(str::to_owned)
            .collect();
        folders.sort();
        Ok(folders)
    }

    /// Clones this checkout's dependency folders into `worktree` where it has none yet.
    pub fn clone_dependencies(&self, worktree: &Path) -> IdeResult<DependencyCopy> {
        let mut copy = DependencyCopy::default();
        let mut failures = Vec::new();
        for rel in self.dependency_folders()? {
            match clone_into(self.root(), worktree, Path::new(&rel)) {
                Ok(Some(path)) => copy.cloned.push(path),
                Ok(None) => {}
                Err(error) if error.kind() == ErrorKind::Unsupported => {
                    copy.warning = Some(UNSUPPORTED.to_owned());
                    return Ok(copy);
                }
                Err(error) => failures.push(format!("{rel}: {error}")),
            }
        }
        if !failures.is_empty() {
            copy.warning = Some(format!("some dependencies were not copied:\n{}", failures.join("\n")));
        }
        Ok(copy)
    }
}

fn is_dependency_folder(rel: &str) -> bool {
    let mut parts = rel.split('/');
    parts.next_back() == Some("node_modules")
        && parts.all(|part| part != "node_modules" && !part.eq_ignore_ascii_case(".git"))
}

/// Whether a folder between `root` and `rel` (itself included) is a repository of its own.
fn in_nested_repo(root: &Path, rel: &str) -> bool {
    let mut dir = root.to_path_buf();
    rel.split('/').any(|part| {
        dir.push(part);
        fs::symlink_metadata(dir.join(".git")).is_ok()
    })
}

/// Clones the folder `relative` of `source` to the same place in `target`, unless something is
/// there already or the folder holding it doesn't exist in `target` (it isn't in that revision).
/// The clone, or `None` when nothing was cloned; `ErrorKind::Unsupported` when the file system
/// can't clone.
pub(crate) fn clone_into(source: &Path, target: &Path, relative: &Path) -> io::Result<Option<PathBuf>> {
    let from = source.join(relative);
    match fs::symlink_metadata(&from) {
        Ok(meta) if meta.is_dir() && !is_link(&meta) => {}
        _ => return Ok(None),
    }
    let to = target.join(relative);
    let Some(parent) = to.parent() else { return Ok(None) };
    match fs::symlink_metadata(parent) {
        Ok(meta) if meta.is_dir() && !is_link(&meta) => {}
        _ => return Ok(None),
    }
    if fs::symlink_metadata(&to).is_ok() {
        return Ok(None);
    }
    match clone_tree(&from, &to) {
        Ok(()) => Ok(Some(to)),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => Ok(None),
        Err(error) => {
            // Only what this clone made: `to` did not exist before.
            let _ = fs::remove_dir_all(&to);
            Err(error)
        }
    }
}

/// Clones the folder `from` to the new path `to`, symlinks as they are.
#[cfg(target_os = "macos")]
fn clone_tree(from: &Path, to: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    const CLONE_NOFOLLOW: u32 = 0x0001;
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both are valid NUL-terminated paths for the duration of the call.
    if unsafe { libc::clonefile(from.as_ptr(), to.as_ptr(), CLONE_NOFOLLOW) } == 0 {
        return Ok(());
    }
    let error = io::Error::last_os_error();
    match error.raw_os_error() {
        Some(libc::ENOTSUP | libc::EXDEV) => Err(io::Error::new(ErrorKind::Unsupported, error)),
        _ => Err(error),
    }
}

/// Clones the folder `from` to the new path `to` file by file with `FICLONE` (Btrfs, XFS),
/// symlinks as they are.
#[cfg(target_os = "linux")]
fn clone_tree(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    fs::create_dir(to)?;
    fs::set_permissions(to, fs::symlink_metadata(from)?.permissions())?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (source, target) = (entry.path(), to.join(entry.file_name()));
        let meta = fs::symlink_metadata(&source)?;
        if is_link(&meta) {
            std::os::unix::fs::symlink(fs::read_link(&source)?, &target)?;
        } else if meta.is_dir() {
            clone_tree(&source, &target)?;
        } else if meta.is_file() {
            let input = fs::File::open(&source)?;
            let output =
                fs::OpenOptions::new().write(true).create_new(true).mode(meta.permissions().mode()).open(&target)?;
            // SAFETY: both descriptors are open for the duration of the call.
            if unsafe { libc::ioctl(output.as_raw_fd(), libc::FICLONE, input.as_raw_fd()) } != 0 {
                let error = io::Error::last_os_error();
                return Err(match error.raw_os_error() {
                    Some(libc::EOPNOTSUPP | libc::EXDEV | libc::EINVAL | libc::ENOTTY | libc::ENOSYS) => {
                        io::Error::new(ErrorKind::Unsupported, error)
                    }
                    _ => error,
                });
            }
        }
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
fn clone_tree(_from: &Path, _to: &Path) -> io::Result<()> {
    Err(io::Error::new(ErrorKind::Unsupported, "cloning files is not supported on this platform"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn git(dir: &Path, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=a", "-c", "user.email=a@b", "-c", "commit.gpgsign=false"])
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    }

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    /// A main checkout with a web app and a linked worktree of it.
    fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(tmp.path()).unwrap();
        let main = base.join("main");
        fs::create_dir(&main).unwrap();
        git(&main, &["init", "-q", "-b", "main"]);
        write(&main, ".gitignore", "node_modules/\n.venv/\nobj/\nbin/\nvendor/\n");
        write(&main, "web/package.json", "{}");
        write(&main, "api/Api.csproj", "<Project/>");
        git(&main, &["add", "."]);
        git(&main, &["commit", "-qm", "init"]);
        write(&main, "node_modules/left-pad/index.js", "module.exports = 1");
        write(&main, "web/node_modules/react/index.js", "react");
        write(&main, "web/node_modules/react/node_modules/scheduler/index.js", "scheduler");
        write(&main, ".venv/bin/python", "#!/abs/path");
        write(&main, "api/obj/project.assets.json", "{}");
        write(&main, "api/bin/Debug/Api.dll", "dll");
        let wt = base.join("wt");
        git(&main, &["worktree", "add", "-q", wt.to_str().unwrap(), "-b", "wt"]);
        (tmp, main, wt)
    }

    #[test]
    fn node_modules_folders_are_found_once_and_nothing_else() {
        let (_tmp, main, _wt) = fixture();
        let repo = Repo::discover(&main).unwrap().unwrap();
        assert_eq!(repo.dependency_folders().unwrap(), ["node_modules", "web/node_modules"]);
    }

    #[test]
    fn a_nested_repository_keeps_its_dependencies() {
        let (_tmp, main, _wt) = fixture();
        write(&main, "tools/x/package.json", "{}");
        git(&main.join("tools/x"), &["init", "-q"]);
        write(&main, "tools/x/node_modules/a/index.js", "a");
        let repo = Repo::discover(&main).unwrap().unwrap();
        assert!(!repo.dependency_folders().unwrap().iter().any(|rel| rel.starts_with("tools/")));
    }

    #[test]
    fn dependencies_are_cloned_where_the_worktree_has_none() {
        let (_tmp, main, wt) = fixture();
        write(&wt, "node_modules/mine.js", "kept");
        let copy = Repo::discover(&main).unwrap().unwrap().clone_dependencies(&wt).unwrap();
        if copy.warning.as_deref() == Some(UNSUPPORTED) {
            // A file system without clones (tmpfs, ext4): nothing is copied byte by byte.
            assert!(!wt.join("web/node_modules").exists());
            return;
        }
        assert_eq!(copy.warning, None);
        assert_eq!(copy.cloned, [wt.join("web/node_modules")]);
        assert_eq!(
            fs::read_to_string(wt.join("web/node_modules/react/node_modules/scheduler/index.js")).unwrap(),
            "scheduler"
        );
        assert_eq!(fs::read_to_string(wt.join("node_modules/mine.js")).unwrap(), "kept");
        assert!(!wt.join("node_modules/left-pad").exists());
        assert!(!wt.join(".venv").exists() && !wt.join("api/obj").exists() && !wt.join("api/bin").exists());
        // A copy, not a link: changing it leaves the main checkout alone.
        fs::write(wt.join("web/node_modules/react/index.js"), "patched").unwrap();
        assert_eq!(fs::read_to_string(main.join("web/node_modules/react/index.js")).unwrap(), "react");
    }

    #[test]
    fn a_folder_missing_from_the_worktree_revision_is_skipped() {
        let (_tmp, main, wt) = fixture();
        fs::remove_dir_all(wt.join("web")).unwrap();
        let copy = Repo::discover(&main).unwrap().unwrap().clone_dependencies(&wt).unwrap();
        assert!(copy.cloned.iter().all(|path| !path.starts_with(wt.join("web"))));
        assert!(!wt.join("web").exists());
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_cloned_as_links() {
        let (_tmp, main, wt) = fixture();
        std::os::unix::fs::symlink("react", main.join("web/node_modules/alias")).unwrap();
        let copy = Repo::discover(&main).unwrap().unwrap().clone_dependencies(&wt).unwrap();
        if copy.warning.is_some() {
            return;
        }
        assert_eq!(fs::read_link(wt.join("web/node_modules/alias")).unwrap(), Path::new("react"));
    }
}
