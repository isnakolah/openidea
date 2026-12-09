//! The scripts the native web view runs: the observer in the page's world at document start,
//! and Claude's reads and actions as function bodies in an isolated world
//! (`callAsyncJavaScript`), each returning a JSON string.

/// The page-world user script: console, fetch/XHR (adding `traceparent`) and navigation.
pub const OBSERVER: &str = include_str!("js/observer.js");

/// Installs `__openidea` in the isolated world once per document.
pub const DOM: &str = include_str!("js/dom.js");

/// The name the observer posts its messages under (`window.webkit.messageHandlers.<name>`).
pub const MESSAGE_HANDLER: &str = "openideaBrowser";

/// The isolated world Claude's scripts run in.
pub const CONTENT_WORLD: &str = "openidea-browser";

fn literal(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

/// The page as elements (`PageRead` JSON).
pub fn read() -> String {
    format!("{DOM}\nreturn __openidea.read();")
}

/// The element `reference` (`Resolved` JSON), scrolled into the middle of the view first.
pub fn resolve(reference: &str, scroll: bool) -> String {
    format!("{DOM}\nreturn await __openidea.resolve({}, {scroll});", literal(reference))
}

/// Replaces the text of field `reference` with `text` (an option's label for a `<select>`).
pub fn type_text(reference: &str, text: &str) -> String {
    format!("{DOM}\nreturn __openidea.type({}, {});", literal(reference), literal(text))
}

/// Headers a replay doesn't send as captured: the browser sets them itself (cookies from its own
/// store, the length), and the observer gives the replay a fresh trace.
const NOT_REPLAYED: [&str; 5] = ["traceparent", "content-length", "host", "cookie", "connection"];

/// The page-world function body that sends a captured request again from the page (its origin,
/// cookies and the observer, so the replay shows as a new row), answering `{"status":…}`.
pub fn replay(method: &str, url: &str, headers: &[(String, String)], payload: Option<&str>) -> String {
    let headers: Vec<(String, String)> = headers
        .iter()
        .filter(|(name, _)| !NOT_REPLAYED.contains(&name.to_ascii_lowercase().as_str()))
        .cloned()
        .collect();
    let has_body = payload.is_some() && !matches!(method.to_ascii_uppercase().as_str(), "GET" | "HEAD");
    let init = serde_json::json!({
        "method": method.to_ascii_uppercase(),
        "headers": headers,
        "body": if has_body { payload } else { None },
        "credentials": "include",
    });
    format!(
        "const init = {init};\nif (init.body === null) delete init.body;\nconst response = await fetch({}, init);\nreturn JSON.stringify({{ status: response.status }});",
        literal(url)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arguments_are_string_literals() {
        let body = type_text("e3", "a\"); alert(1); (\"");
        assert!(body.ends_with(r#"return __openidea.type("e3", "a\"); alert(1); (\"");"#));
        assert!(resolve("e1", true).ends_with("__openidea.resolve(\"e1\", true);"));
        assert!(OBSERVER.contains("traceparent") && OBSERVER.contains(MESSAGE_HANDLER));
        assert!(DOM.contains("__openidea"));
    }

    #[test]
    fn replay_sends_the_page_headers_without_cookies_or_trace() {
        let headers = vec![
            ("Content-Type".to_owned(), "application/json".to_owned()),
            ("Cookie".to_owned(), "a=b".to_owned()),
            ("traceparent".to_owned(), "00-x".to_owned()),
        ];
        let body = replay("post", "http://localhost:5173/api/v1/scopes\"", &headers, Some("{\"a\":1}"));
        assert!(body.contains(r#""method":"POST""#));
        assert!(body.contains(r#"["Content-Type","application/json"]"#));
        assert!(!body.contains("Cookie") && !body.contains("traceparent"));
        assert!(body.contains(r#""body":"{\"a\":1}""#));
        assert!(body.contains(r#"fetch("http://localhost:5173/api/v1/scopes\"", init)"#));
        let get = replay("GET", "http://localhost/x", &[], Some("ignored"));
        assert!(get.contains(r#""body":null"#));
    }
}
