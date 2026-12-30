//! `cargo bench -p ide-design`: the places of a book of 1,500 states, worked out at each change of the book.

use criterion::{Criterion, black_box, criterion_group, criterion_main};
use ide_design::place::place;
use ide_design::{DesignBook, DesignFrame, DesignFrameState, DesignGroup, DesignPage, DesignShelf};

const PAGES: usize = 300;
const STATES: usize = 5;

/// Half of the pages are built, and each of the others proposes one of their screens.
fn book() -> DesignBook {
    let mut book = DesignBook::default();
    for g in 0..15 {
        book.groups.push(DesignGroup { id: format!("group-{g}"), ..DesignGroup::default() });
    }
    for p in 0..PAGES {
        let (id, built) = (format!("page-{p}"), p % 2 == 0);
        let states = (0..STATES).map(|s| DesignFrameState { id: format!("state-{s}"), ..DesignFrameState::default() });
        book.frames.push(DesignFrame {
            id: format!("{id}/screen"),
            page: id.clone(),
            width: if p % 5 == 0 { 420.0 } else { 1400.0 },
            height: 828.0,
            becomes: (!built).then(|| format!("page-{}/screen", p - 1)),
            states: states.collect(),
            ..DesignFrame::default()
        });
        book.pages.push(DesignPage {
            id,
            shelf: if built { DesignShelf::Built } else { DesignShelf::Next },
            group: Some(format!("group-{}", p * 15 / PAGES)),
            ..DesignPage::default()
        });
    }
    book
}

fn bench(c: &mut Criterion) {
    let book = book();
    c.bench_function("design/place_1500", |b| b.iter(|| place(black_box(&book))));
}

criterion_group!(benches, bench);
criterion_main!(benches);
