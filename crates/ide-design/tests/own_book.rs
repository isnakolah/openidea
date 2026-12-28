//! The design book of this repository: the app takes all of it.

use ide_design::{MOST_DRAWING, Shared, Spot, check, compose, drawing, read};
use std::path::Path;

#[test]
fn the_repositorys_own_book_is_whole() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Some(ide_design::Read { book, .. }) = read(&root).unwrap() else { return };
    assert!(book.trouble.is_empty(), "{:#?}", book.trouble);

    let bad: Vec<String> = check(&root, &[]).unwrap().iter().filter(|f| f.bad).map(ToString::to_string).collect();
    assert!(bad.is_empty(), "{}", bad.join("\n"));

    let shared = Shared::read(&root).unwrap();
    for page in &book.pages {
        for frame in book.frames.iter().filter(|f| f.page == page.id) {
            for state in &frame.states {
                let spot =
                    Spot { page: page.id.clone(), frame: frame.name().to_owned(), state: Some(state.id.clone()) };
                assert!(state.bytes as usize <= MOST_DRAWING, "{spot}");
                let html = drawing(&root, &spot).unwrap();
                let size = (state.width.unwrap_or(frame.width), state.height.unwrap_or(frame.height));
                let document = compose(&root, &shared, page, &html, size).unwrap_or_else(|e| panic!("{spot}: {e}"));
                // "Look book: lamp light" is a text; an address has no blank behind the colon.
                let mut named = document.match_indices("book:").map(|(at, found)| &document[at + found.len()..]);
                assert!(
                    named.all(|rest| rest.starts_with(char::is_whitespace)),
                    "{spot} still names a file of the book"
                );
            }
        }
    }
}
