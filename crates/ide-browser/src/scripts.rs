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
}
