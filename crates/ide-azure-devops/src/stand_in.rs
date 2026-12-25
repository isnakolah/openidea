//! A stand-in for Azure DevOps on this machine, so that tests and tries of the app never touch a
//! real organization. Debug builds only: a release build has no code that reads the variable, and
//! an address that is not this machine's is refused.

use reqwest::Url;

/// `http://127.0.0.1:<port>`: every call of a debug build goes there instead of `dev.azure.com`.
#[cfg(debug_assertions)]
const VARIABLE: &str = "OPENIDEA_ADO_BASE";

/// What the stand-in is signed in to with. The person's own sign-ins are never sent to it.
pub(crate) const PAT: &str = "stand-in";

/// The address of the stand-in, when there is one.
#[cfg(debug_assertions)]
pub(crate) fn address() -> Option<&'static Url> {
    static ADDRESS: std::sync::OnceLock<Option<Url>> = std::sync::OnceLock::new();
    let read = || {
        let text = std::env::var(VARIABLE).ok()?;
        let found = on_this_machine(&text);
        if found.is_none() {
            tracing::warn!("{VARIABLE} is ignored: it is not of the form http://127.0.0.1:<port>");
        }
        found
    };
    ADDRESS.get_or_init(read).as_ref()
}

#[cfg(not(debug_assertions))]
pub(crate) fn address() -> Option<&'static Url> {
    None
}

/// `text` as an address that can only be this machine: a loopback number, since a name (also
/// `localhost`) leads wherever the system says, and nothing beside the port.
#[cfg(any(debug_assertions, test))]
pub(crate) fn on_this_machine(text: &str) -> Option<Url> {
    let url = Url::parse(text.trim()).ok()?;
    let host: std::net::IpAddr = url.host_str()?.trim_matches(['[', ']']).parse().ok()?;
    let plain = url.scheme() == "http"
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none();
    (plain && host.is_loopback()).then_some(url)
}

/// `127.0.0.1:4000`, as a remote's address has it.
pub(crate) fn host_and_port(url: &Url) -> String {
    let host = url.host_str().unwrap_or_default();
    url.port().map_or_else(|| host.to_owned(), |port| format!("{host}:{port}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_number_of_this_machine_is_taken() {
        for text in ["http://127.0.0.1:4000", "http://127.0.0.1:4000/", " http://127.0.0.2:80 ", "http://[::1]:4000"] {
            assert!(on_this_machine(text).is_some(), "{text}");
        }
        for text in [
            "",
            "1",
            "127.0.0.1:4000",
            "https://dev.azure.com",
            "http://dev.azure.com",
            "http://localhost:4000",
            "http://localhost.example.com:4000",
            "http://127.0.0.1.example.com",
            "http://127.0.0.1@example.com",
            "http://127.0.0.1:4000@example.com",
            "http://me:secret@127.0.0.1:4000",
            "http://192.168.1.10:4000",
            "http://10.0.0.1:4000",
            "http://0.0.0.0:4000",
            "http://[::ffff:10.0.0.1]:4000",
            "https://127.0.0.1:4000",
            "file:///tmp/standin",
            "http://127.0.0.1:4000/elsewhere",
            "http://127.0.0.1:4000/?to=http://example.com",
        ] {
            assert!(on_this_machine(text).is_none(), "{text}");
        }
    }

    /// Runs with `cargo test --release`, with the variable set as well as without.
    #[cfg(not(debug_assertions))]
    #[test]
    fn a_release_build_has_no_stand_in() {
        assert!(address().is_none());
    }

    /// `debug_assertions` decides whether the variable is read, so no profile that is shipped or
    /// installed may turn them on.
    #[test]
    fn no_release_profile_turns_debug_assertions_on() {
        let manifest = include_str!("../../../Cargo.toml");
        let mut profile = "";
        for line in manifest.lines().map(str::trim) {
            if line.starts_with('[') {
                profile = line;
            }
            let on = line.replace(' ', "").starts_with("debug-assertions=true");
            assert!(!on || profile.starts_with("[profile.dev"), "{profile} turns debug assertions on");
        }
        assert!(manifest.contains("[profile.release]"));
    }
}
