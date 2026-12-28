//! A book of format 1 becomes one of format 2, and nothing of it is lost: its earlier drawings go to the
//! factory's. A drawing the new format can't hold comes over as it is, with its page saying what to do.

use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use ide_design::{MOST_DRAWING, Read};
use ide_factory::Drawings;
use std::path::Path;

fn io(path: &Path) -> impl FnOnce(std::io::Error) -> IdeError + '_ {
    move |e| IdeError::new(ErrorKind::Io, format!("{}: {e}", path.display()))
}

/// What the page says of a drawing that is not in the book.
pub(super) fn too_large(bytes: usize) -> String {
    format!(
        "The drawing is {} KB. At most {} KB are shown. Cut it or draw it again. \
         It is kept among the earlier drawings.",
        bytes.div_ceil(1024),
        MOST_DRAWING >> 10
    )
}

/// Why a drawing can't be a file of the book.
pub(super) fn unfit(path: &str, text: &str) -> Option<String> {
    match ide_design::written(path, text.as_bytes()) {
        Ok(written) if written.len() > MOST_DRAWING => Some(too_large(written.len())),
        Ok(_) => None,
        Err(_) if text.len() > MOST_DRAWING => Some(too_large(text.len())),
        Err(e) => Some(format!("{} Draw it again. It is kept among the earlier drawings.", sentence(&e.message))),
    }
}

fn sentence(text: &str) -> String {
    if text.ends_with(['.', '!', '?']) { text.to_owned() } else { format!("{text}.") }
}

/// Every text in a folder of the old book, in the store.
fn save(folder: &Path, drawings: &Drawings) -> IdeResult<()> {
    let entries = match std::fs::read_dir(folder) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        entries => entries.map_err(io(folder))?,
    };
    for entry in entries {
        let path = entry.map_err(io(folder))?.path();
        if std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_file())
            && let Ok(text) = std::fs::read_to_string(&path)
        {
            drawings.put(&text)?;
        }
    }
    Ok(())
}

/// The book in the new form; `None` when it has none of format 1.
pub(super) fn bring(root: &Path, drawings: &Drawings) -> IdeResult<Option<Read>> {
    let folder = root.join(super::FOLDER);
    for old in ["frames", "versions"] {
        save(&folder.join(old), drawings)?;
    }
    ide_design::old::bring(root)
}
