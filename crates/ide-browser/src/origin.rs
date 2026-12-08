//! Origins of the URLs the browser opens: scheme, host and port, without a URL library.

use serde::{Deserialize, Serialize};
use specta::Type;

/// The scheme, host and port of a web URL. The host is lower case; an IPv6 host keeps its
/// brackets (`[::1]`).
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
pub struct Origin {
    pub scheme: String,
    pub host: String,
    /// The port the URL names, or `None` for the scheme's default.
    pub port: Option<u16>,
}

impl Origin {
    /// The origin of an `http:` or `https:` URL; `None` for anything else.
    pub fn parse(url: &str) -> Option<Origin> {
        let url = url.trim();
        let (scheme, rest) = url.split_once("://")?;
        let scheme = scheme.to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return None;
        }
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        // Credentials in the URL (`user:pass@host`) never count as part of the host.
        let authority = authority.rsplit_once('@').map_or(authority, |(_, host)| host);
        let (host, port) = if let Some(after) = authority.strip_prefix('[') {
            let (inside, tail) = after.split_once(']')?;
            let port = match tail.strip_prefix(':') {
                Some(p) => Some(p.parse::<u16>().ok()?),
                None if tail.is_empty() => None,
                None => return None,
            };
            (format!("[{}]", inside.to_ascii_lowercase()), port)
        } else {
            match authority.rsplit_once(':') {
                Some((host, port)) => (host.to_ascii_lowercase(), Some(port.parse::<u16>().ok()?)),
                None => (authority.to_ascii_lowercase(), None),
            }
        };
        if host.is_empty() {
            return None;
        }
        let default = if scheme == "https" { 443 } else { 80 };
        Some(Origin { scheme, host, port: port.filter(|p| *p != default) })
    }

    /// The port connections go to: the one named, or the scheme's default.
    pub fn effective_port(&self) -> u16 {
        self.port.unwrap_or(if self.scheme == "https" { 443 } else { 80 })
    }

    /// `localhost`, a `*.localhost` name, `127.0.0.0/8` or `[::1]`: this machine.
    pub fn is_loopback(&self) -> bool {
        let host = self.host.as_str();
        host == "localhost"
            || host.ends_with(".localhost")
            || host == "[::1]"
            || host.strip_prefix("127.").is_some_and(|rest| {
                let parts: Vec<&str> = rest.split('.').collect();
                parts.len() == 3 && parts.iter().all(|p| p.parse::<u8>().is_ok())
            })
    }

    /// `host` or `host:port`, as the address field and the approvals name a site.
    pub fn host_port(&self) -> String {
        match self.port {
            Some(port) => format!("{}:{port}", self.host),
            None => self.host.clone(),
        }
    }
}

impl std::fmt::Display for Origin {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}://{}", self.scheme, self.host_port())
    }
}

/// What a user or agent typed as an address, as a URL to load: `localhost:5173/x` and other
/// loopback hosts get `http://`, a bare domain gets `https://`, `about:blank` stays. `None` for
/// an empty address or another scheme (`file:`, `javascript:`, `data:`).
pub fn normalize_url(input: &str) -> Option<String> {
    let input = input.trim();
    if input.is_empty() || input.chars().any(char::is_whitespace) {
        return None;
    }
    if input.eq_ignore_ascii_case("about:blank") {
        return Some("about:blank".into());
    }
    if let Some((scheme, _)) = input.split_once("://") {
        return Origin::parse(input).map(|_| format!("{}{}", scheme.to_ascii_lowercase(), &input[scheme.len()..]));
    }
    // `localhost:3000` reads as scheme `localhost`; anything else with a colon before any
    // slash and no dot is a scheme we don't load.
    let host_part = input.split(['/', '?', '#']).next().unwrap_or_default();
    if host_part.contains(':') && !host_part.contains('.') && !host_part.starts_with("localhost") {
        let Some((_, port)) = host_part.rsplit_once(':') else { return None };
        if port.parse::<u16>().is_err() {
            return None;
        }
    }
    let probe = Origin::parse(&format!("http://{input}"))?;
    let scheme = if probe.is_loopback() { "http" } else { "https" };
    Some(format!("{scheme}://{input}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hosts_ports_and_defaults() {
        let o = Origin::parse("https://LocalHost:57293/swagger/index.html?x=1").unwrap();
        assert_eq!((o.scheme.as_str(), o.host.as_str(), o.port), ("https", "localhost", Some(57293)));
        assert_eq!(o.to_string(), "https://localhost:57293");
        assert_eq!(Origin::parse("https://docs.stripe.com:443/a").unwrap().port, None);
        assert_eq!(Origin::parse("http://[::1]:8080/").unwrap().host_port(), "[::1]:8080");
        assert_eq!(Origin::parse("http://user:pw@example.com/").unwrap().host, "example.com");
        assert!(Origin::parse("file:///etc/passwd").is_none());
        assert!(Origin::parse("javascript:alert(1)").is_none());
        assert!(Origin::parse("http://host:notaport/").is_none());
        assert!(Origin::parse("https:///nohost").is_none());
    }

    #[test]
    fn loopback_hosts() {
        for url in ["http://localhost:1", "http://api.localhost", "http://127.0.0.1:5000", "http://[::1]/"] {
            assert!(Origin::parse(url).unwrap().is_loopback(), "{url}");
        }
        for url in ["http://localhost.example.com", "http://127.0.0.1.nip.io", "http://10.0.0.1"] {
            assert!(!Origin::parse(url).unwrap().is_loopback(), "{url}");
        }
    }

    #[test]
    fn normalizes_typed_addresses() {
        assert_eq!(normalize_url("localhost:5173/app").as_deref(), Some("http://localhost:5173/app"));
        assert_eq!(normalize_url("127.0.0.1:8080").as_deref(), Some("http://127.0.0.1:8080"));
        assert_eq!(normalize_url("docs.stripe.com/webhooks").as_deref(), Some("https://docs.stripe.com/webhooks"));
        assert_eq!(normalize_url("HTTPS://x.dev").as_deref(), Some("https://x.dev"));
        assert_eq!(normalize_url("about:blank").as_deref(), Some("about:blank"));
        assert_eq!(normalize_url("javascript:alert(1)"), None);
        assert_eq!(normalize_url("file:///tmp/a.html"), None);
        assert_eq!(normalize_url("two words"), None);
        assert_eq!(normalize_url(""), None);
    }
}
