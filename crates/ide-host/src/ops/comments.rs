//! The comment threads the user starts on documents and code, kept per project in the IDE's
//! local data (never in the project's files): one JSON document whose shape the window owns.
use crate::Host;
use ide_command::command;
use ide_core::{IdeError, IdeResult};
use std::path::{Path, PathBuf};

use super::blocking;

/// The largest document the window may store; threads are short text, so this is generous.
const MAX_BYTES: usize = 8 * 1024 * 1024;

fn file_of(local_data_dir: &Path, root: &Path) -> PathBuf {
    local_data_dir.join("comments").join(crate::project::project_key(root)).join("threads.json")
}

/// The project's comment threads as the window last saved them; none before the first save.
#[command(trust = always)]
pub async fn comments_load(host: &Host, window: &str) -> IdeResult<Option<String>> {
    let path = file_of(&host.local_data_dir, &host.project(window)?.root);
    blocking(move || match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    })
    .await
}

/// Replaces the project's comment threads with `data` (a JSON document).
#[command(trust = always)]
pub async fn comments_save(host: &Host, window: &str, data: String) -> IdeResult<()> {
    if data.len() > MAX_BYTES {
        return Err(IdeError::invalid("The comments are too large to save"));
    }
    serde_json::from_str::<serde_json::Value>(&data).map_err(|e| IdeError::invalid(format!("Not JSON: {e}")))?;
    let path = file_of(&host.local_data_dir, &host.project(window)?.root);
    blocking(move || {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        ide_vfs::write_atomic_strict(&path, data.as_bytes()).map(|_| ())
    })
    .await
}

ide_command::domain!(comments: comments_load, comments_save);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_project_keeps_its_own_file_outside_the_project() {
        let data = Path::new("/data");
        let a = file_of(data, Path::new("/work/a"));
        assert!(a.starts_with("/data/comments") && a.ends_with("threads.json"));
        assert_ne!(a, file_of(data, Path::new("/work/b")));
        assert_eq!(a, file_of(data, Path::new("/work/a")));
    }
}
