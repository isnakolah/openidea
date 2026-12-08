//! What the page's observer script reports (`scripts::OBSERVER`), one JSON string per message.

use serde::Deserialize;

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PageMessage {
    Console {
        level: String,
        text: String,
    },
    Request {
        id: String,
        method: String,
        url: String,
        #[serde(default)]
        trace_id: Option<String>,
        #[serde(default)]
        via: Option<String>,
    },
    Response {
        id: String,
        #[serde(default)]
        status: Option<u16>,
        #[serde(default)]
        ms: Option<f64>,
        #[serde(default)]
        error: Option<String>,
    },
    /// The document's URL or title changed (load, `history.pushState`, a new `<title>`).
    Nav {
        url: String,
        #[serde(default)]
        title: String,
    },
}

/// `None` for anything the script didn't send (the page can post to the handler too).
pub fn parse(json: &str) -> Option<PageMessage> {
    let message: PageMessage = serde_json::from_str(json).ok()?;
    // Trace ids reach the drawer and the server-log match: keep only well-formed ones.
    Some(match message {
        PageMessage::Request { id, method, url, trace_id, via } => PageMessage::Request {
            id,
            method,
            url,
            trace_id: trace_id.filter(|t| t.len() == 32 && t.bytes().all(|b| b.is_ascii_hexdigit())),
            via,
        },
        other => other,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_observer_messages() {
        assert_eq!(
            parse(r#"{"kind":"console","level":"warn","text":"deprecated"}"#),
            Some(PageMessage::Console { level: "warn".into(), text: "deprecated".into() })
        );
        let request = parse(
            r#"{"kind":"request","id":"f1","method":"POST","url":"https://localhost/a","traceId":"4bf92f3577b34da6a3ce929d0e0e4736","via":"fetch"}"#,
        );
        assert!(matches!(request, Some(PageMessage::Request { trace_id: Some(_), .. })));
        let spoofed = parse(r#"{"kind":"request","id":"f1","method":"GET","url":"/","traceId":"<img>"}"#);
        assert!(matches!(spoofed, Some(PageMessage::Request { trace_id: None, .. })));
        assert!(matches!(
            parse(r#"{"kind":"response","id":"f1","status":null,"error":"x"}"#),
            Some(PageMessage::Response { status: None, .. })
        ));
        assert_eq!(parse("not json"), None);
        assert_eq!(parse(r#"{"kind":"other"}"#), None);
    }
}
