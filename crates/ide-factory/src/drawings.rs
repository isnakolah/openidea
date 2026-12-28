//! Drawings of the design as files, named by the digest of their content.
//!
//! The project's files have each drawing as it is now. Here is what they don't have: what was drawn
//! before, and what was built beside a design. The record names them; what it no longer names goes when
//! the factory opens.

use ide_core::{IdeError, IdeResult};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

pub(crate) const FOLDER: &str = "drawings";

#[derive(Clone, Debug)]
pub struct Drawings {
    dir: PathBuf,
}

fn is_digest(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Drawings {
    /// `data` is the factory's private folder of the project.
    pub fn new(data: &Path) -> Self {
        Self { dir: data.join(FOLDER) }
    }

    fn file(&self, digest: &str) -> Option<PathBuf> {
        is_digest(digest).then(|| self.dir.join(&digest[..2]).join(digest))
    }

    /// Stores `text` and returns its digest. A damaged earlier copy is replaced.
    pub fn put(&self, text: &str) -> IdeResult<String> {
        let digest = ide_design::digest(text);
        let file = self.file(&digest).ok_or_else(|| IdeError::internal("digest"))?;
        if !std::fs::read(&file).is_ok_and(|old| old == text.as_bytes()) {
            let folder = file.parent().ok_or_else(|| IdeError::internal("drawings folder"))?;
            std::fs::create_dir_all(folder)?;
            ide_vfs::write_atomic_strict(&file, text.as_bytes())?;
        }
        Ok(digest)
    }

    /// `None` when it was not kept, or is no longer what its name says.
    pub fn get(&self, digest: &str) -> Option<String> {
        let text = std::fs::read_to_string(self.file(digest)?).ok()?;
        (ide_design::digest(&text) == digest).then_some(text)
    }

    /// Deletes every drawing `wanted` does not name. A file that is no drawing stays.
    pub(crate) fn keep_only(&self, wanted: &BTreeSet<String>) -> IdeResult<()> {
        let folders = match std::fs::read_dir(&self.dir) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            folders => folders?,
        };
        for folder in folders {
            let folder = folder?;
            if !folder.file_type()?.is_dir() {
                continue;
            }
            for file in std::fs::read_dir(folder.path())? {
                let file = file?;
                let name = file.file_name();
                let old = name.to_str().is_some_and(|name| is_digest(name) && !wanted.contains(name));
                if old && file.file_type()?.is_file() {
                    std::fs::remove_file(file.path())?;
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drawing_is_found_by_its_digest_and_a_damaged_one_is_not_shown() {
        let dir = tempfile::tempdir().unwrap();
        let drawings = Drawings::new(dir.path());
        let digest = drawings.put("<p>Orders</p>\n").unwrap();
        assert_eq!(digest, ide_design::digest("<p>Orders</p>\n"));
        assert_eq!(drawings.get(&digest).as_deref(), Some("<p>Orders</p>\n"));
        let file = dir.path().join(FOLDER).join(&digest[..2]).join(&digest);
        std::fs::write(&file, "other").unwrap();
        assert_eq!(drawings.get(&digest), None);
        drawings.put("<p>Orders</p>\n").unwrap();
        assert!(drawings.get(&digest).is_some());
        for name in ["../../etc/passwd", "", "ABCDEF0123456789ABCDEF0123456789"] {
            assert_eq!(drawings.get(name), None, "{name}");
        }
    }

    #[test]
    fn only_drawings_nobody_names_are_cleared() {
        let dir = tempfile::tempdir().unwrap();
        let drawings = Drawings::new(dir.path());
        drawings.keep_only(&BTreeSet::new()).unwrap();
        let (kept, gone) = (drawings.put("kept").unwrap(), drawings.put("gone").unwrap());
        let note = dir.path().join(FOLDER).join(&gone[..2]).join("note.txt");
        std::fs::write(&note, "mine").unwrap();
        drawings.keep_only(&BTreeSet::from([kept.clone()])).unwrap();
        assert_eq!((drawings.get(&kept).is_some(), drawings.get(&gone)), (true, None));
        assert!(note.exists());
    }
}
