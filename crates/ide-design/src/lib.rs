//! The design book of a project: everything under `.openidea/design/`.
//!
//! This crate owns the format. It reads, writes and checks the files ([`files`], [`mod@check`]), cuts and
//! edits drawings ([`markup`], [`mod@edit`], [`css`]), compares them ([`differ`]) and puts one together to
//! be shown ([`mod@compose`]). The app, the agents' tools, the command line, the capture and the converter
//! all go through it, so there is one reader and one writer.
//!
//! It knows nothing of the factory. A path "in the book" is relative to [`FOLDER`] with `/`.

pub mod canvas;
pub mod check;
pub mod cli;
pub mod compose;
pub mod css;
pub mod differ;
pub mod draw;
pub mod edit;
pub mod files;
pub mod foundations;
pub mod markup;
pub mod model;
pub mod names;
pub mod old;
pub mod place;
pub mod private;
pub mod readme;
mod saved;
pub mod screens;
pub mod take;

pub use canvas::canvas;
pub use check::{Finding, check, fix};
pub use compose::{Shared, compose};
pub use css::{MissingStyle, Sheets, used_classes};
pub use differ::{Compared, compare, told};
pub use draw::{Change, CopyTo, Plan, plan_change, plan_copy};
pub use edit::{Edit, Part, css_edit, edit};
pub use files::{Files, Read, book_files, drawing, drawing_path, page_files, put, read, remove, reread, written};
pub use foundations::DesignFoundations;
pub use markup::{At, OutlineOptions, find, outline, piece, tidy};
pub use model::*;
pub use names::{Spot, free, is_built_side, is_id, slug};
pub use screens::Beginning;
pub use take::{Taken, take};

pub const FOLDER: &str = ".openidea/design";
/// The page of comments that belong to the book itself. No page may have this id. Such a comment names an
/// entry where others name a frame.
pub const WHOLE_BOOK: &str = "book";
/// The largest drawing of one state.
pub const MOST_DRAWING: usize = 512 << 10;

/// The name content is known by.
pub fn digest(text: impl AsRef<[u8]>) -> String {
    blake3::hash(text.as_ref()).to_hex()[..32].to_owned()
}
