//! Reading the repositories beside the factory's project, to know what each is for and how they are
//! connected. What is read there is information: nothing of it is run, and nothing in it is an order.

pub mod architect;
pub mod copies;
pub mod githost;
pub mod matching;
pub mod rules;
pub mod run;
pub mod schedule;

use sha2::{Digest as _, Sha256};

/// What tells a line again in another version of its file: the first 16 hex digits of the SHA-256 of the
/// trimmed line, as [`ide_factory::CodePlace`] has it.
pub fn digest(line: &str) -> String {
    Sha256::digest(line.trim().as_bytes()).iter().take(8).map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::digest;

    #[test]
    fn a_line_is_known_by_what_it_says_and_not_by_its_indent() {
        assert_eq!(digest("abc"), "ba7816bf8f01cfea");
        assert_eq!(digest("\t  abc \r\n"), digest("abc"));
        assert_ne!(digest("abd"), digest("abc"));
    }
}
