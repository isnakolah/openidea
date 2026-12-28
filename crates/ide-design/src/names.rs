//! Ids, the names of drawings, and which side of the book a file is on.

use ide_core::IdeError;
use std::fmt;
use std::str::FromStr;

const LONGEST: usize = 64;

/// An id made from a title: lower case, accents dropped, everything else one `-`. `or` when no letter
/// of the title can be used.
pub fn slug(title: &str, or: &str) -> String {
    let mut out = String::new();
    for c in title.chars().flat_map(char::to_lowercase) {
        if is_accent(c) {
            continue;
        }
        let plain = plain(c);
        if plain.is_empty() {
            if !out.is_empty() && !out.ends_with('-') {
                out.push('-');
            }
        } else {
            out.push_str(plain.encode(&mut [0; 4]));
        }
    }
    out.truncate(LONGEST);
    let out = out.trim_end_matches('-');
    if out.is_empty() { or.to_owned() } else { out.to_owned() }
}

/// What stands for a letter in an id.
enum Plain {
    None,
    One(char),
    Two(&'static str),
}

impl Plain {
    fn is_empty(&self) -> bool {
        matches!(self, Self::None)
    }
    fn encode<'a>(&self, buffer: &'a mut [u8; 4]) -> &'a str {
        match self {
            Self::None => "",
            Self::One(c) => c.encode_utf8(buffer),
            Self::Two(text) => text,
        }
    }
}

/// An accent written as a character of its own, as macOS writes file names.
fn is_accent(c: char) -> bool {
    ('\u{300}'..='\u{36f}').contains(&c)
}

fn plain(c: char) -> Plain {
    Plain::One(match c {
        'a'..='z' | '0'..='9' => c,
        'à'..='å' | 'ā' | 'ă' | 'ą' => 'a',
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => 'c',
        'ď' | 'đ' | 'ð' => 'd',
        'è'..='ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e',
        'ĝ' | 'ğ' | 'ġ' | 'ģ' => 'g',
        'ĥ' | 'ħ' => 'h',
        'ì'..='ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => 'i',
        'ĵ' => 'j',
        'ķ' => 'k',
        'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => 'l',
        'ñ' | 'ń' | 'ņ' | 'ň' => 'n',
        'ò'..='ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => 'o',
        'ŕ' | 'ŗ' | 'ř' => 'r',
        'ś' | 'ŝ' | 'ş' | 'š' | 'ș' => 's',
        'ţ' | 'ť' | 'ŧ' | 'ț' => 't',
        'ù'..='ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u',
        'ŵ' => 'w',
        'ý' | 'ÿ' | 'ŷ' => 'y',
        'ź' | 'ż' | 'ž' => 'z',
        'ß' => return Plain::Two("ss"),
        'æ' => return Plain::Two("ae"),
        'œ' => return Plain::Two("oe"),
        'þ' => return Plain::Two("th"),
        _ => return Plain::None,
    })
}

/// `wanted`, or with `-2`, `-3` behind it when it is taken.
pub fn free(wanted: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(wanted) {
        return wanted.to_owned();
    }
    let mut number = 2u32;
    loop {
        let end = format!("-{number}");
        let start = &wanted[..wanted.len().min(LONGEST - end.len())];
        let id = format!("{}{end}", start.trim_end_matches('-'));
        if !taken(&id) {
            return id;
        }
        number += 1;
    }
}

pub fn is_id(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= LONGEST
        && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && !text.starts_with('-')
        && !text.ends_with('-')
}

/// A new comment's id. It is made by chance, so two branches never make the same one.
pub fn comment_id() -> String {
    format!("c-{}", &uuid::Uuid::new_v4().simple().to_string()[..8])
}

/// The name of a drawing, `page/frame/state`. Without a state it means the frame's first one.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Spot {
    pub page: String,
    pub frame: String,
    pub state: Option<String>,
}

impl Spot {
    /// `page/frame`, the id of the frame.
    pub fn frame_id(&self) -> String {
        format!("{}/{}", self.page, self.frame)
    }
}

impl fmt::Display for Spot {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}/{}", self.page, self.frame)?;
        self.state.as_ref().map_or(Ok(()), |state| write!(f, "/{state}"))
    }
}

impl FromStr for Spot {
    type Err = IdeError;
    fn from_str(text: &str) -> Result<Self, IdeError> {
        let parts: Vec<&str> = text.trim().split('/').collect();
        let (page, frame, state) = match parts[..] {
            [page, frame] => (page, frame, None),
            [page, frame, state] => (page, frame, Some(state)),
            _ => return Err(not_a_spot(text)),
        };
        if ![page, frame].into_iter().chain(state).all(is_id) {
            return Err(not_a_spot(text));
        }
        Ok(Self { page: page.into(), frame: frame.into(), state: state.map(Into::into) })
    }
}

fn not_a_spot(text: &str) -> IdeError {
    IdeError::invalid(format!("\"{text}\" names no drawing. Write page/frame or page/frame/state"))
}

/// Whether the file belongs to the built side: what the capture writes, and the list of screens it goes by.
/// `path` is the one in the book.
pub fn is_built_side(path_in_book: &str) -> bool {
    path_in_book == "icons.html"
        || ["built/", "styles/", "fonts/", "pictures/", "screens/"]
            .iter()
            .any(|folder| path_in_book.starts_with(folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_become_ids() {
        for (title, id) in [
            ("Add a Task from a Ticket", "add-a-task-from-a-ticket"),
            ("  Çafé — Ærø & Straße!  ", "cafe-aero-strasse"),
            ("Cafe\u{301} menu", "cafe-menu"),
            ("ORD-123: Refund", "ord-123-refund"),
            ("设计", "page"),
            ("—", "page"),
        ] {
            assert_eq!(slug(title, "page"), id, "{title}");
        }
        let long = slug(&"word ".repeat(40), "page");
        assert!(is_id(&long) && long.len() <= 64, "{long}");
        assert!(is_id(&slug(&"æ".repeat(40), "page")));
    }

    #[test]
    fn a_taken_id_gets_a_number() {
        assert_eq!(free("bar", |_| false), "bar");
        assert_eq!(free("bar", |id| id == "bar"), "bar-2");
        assert_eq!(free("bar", |id| ["bar", "bar-2"].contains(&id)), "bar-3");
        let full = "a".repeat(64);
        assert!(is_id(&comment_id()) && comment_id() != comment_id());
        let next = free(&full, |id| id == full);
        assert!(is_id(&next) && next.ends_with("-2"), "{next}");
    }

    #[test]
    fn only_plain_ids_are_ids() {
        for good in ["a", "0", "work-board", &"a".repeat(64)] {
            assert!(is_id(good), "{good}");
        }
        for bad in ["", "-a", "a-", "Board", "a_b", "a/b", "..", "é", &"a".repeat(65)] {
            assert!(!is_id(bad), "{bad}");
        }
    }

    #[test]
    fn a_spot_is_read_and_written() {
        let spot: Spot = "work-board/bar/usual".parse().unwrap();
        assert_eq!((spot.to_string(), spot.frame_id()), ("work-board/bar/usual".into(), "work-board/bar".into()));
        assert_eq!("work-board/bar".parse::<Spot>().unwrap().state, None);
        for bad in ["work-board", "a/b/c/d", "../b", "a//c", "A/b", ""] {
            assert!(bad.parse::<Spot>().is_err(), "{bad}");
        }
    }

    #[test]
    fn the_capture_has_its_own_side() {
        for built in [
            "built/a/page.json",
            "styles/base.css",
            "fonts/a.woff2",
            "icons.html",
            "pictures/a.png",
            "screens/open.json",
            "screens/orders/list.json",
        ] {
            assert!(is_built_side(built), "{built}");
        }
        for ours in [
            "next/a/page.json",
            "book.json",
            "entries/colours.json",
            "entries/screens.json",
            "left/a.json",
            "next/built/page.json",
            "README.md",
        ] {
            assert!(!is_built_side(ours), "{ours}");
        }
    }
}
