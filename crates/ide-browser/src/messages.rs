//! What the page's observer script reports (`scripts::OBSERVER`), one JSON string per message.

use serde::{Deserialize, Deserializer};

/// `[[name, value], …]`; anything else (a page posting its own messages) reads as no headers.
fn headers<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<(String, String)>, D::Error> {
    let value = serde_json::Value::deserialize(d)?;
    let Some(list) = value.as_array() else { return Ok(Vec::new()) };
    Ok(list
        .iter()
        .filter_map(|pair| {
            let pair = pair.as_array()?;
            Some((pair.first()?.as_str()?.to_owned(), pair.get(1)?.as_str()?.to_owned()))
        })
        .collect())
}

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
        #[serde(default, deserialize_with = "headers")]
        headers: Vec<(String, String)>,
        /// The request body when it was text.
        #[serde(default)]
        body: Option<String>,
    },
    Response {
        id: String,
        #[serde(default)]
        status: Option<u16>,
        #[serde(default)]
        ms: Option<f64>,
        #[serde(default)]
        error: Option<String>,
        /// The page gave the request up itself.
        #[serde(default)]
        aborted: bool,
        #[serde(default, deserialize_with = "headers")]
        headers: Vec<(String, String)>,
        #[serde(default)]
        content_type: Option<String>,
        #[serde(default)]
        size: Option<u64>,
    },
    /// A finished request's response text (text types only), once the page's copy was read.
    Body {
        id: String,
        text: String,
        #[serde(default)]
        size: Option<u64>,
    },
    /// An EventSource or a WebSocket opened or closed.
    Stream {
        id: String,
        open: bool,
    },
    /// The document finished loading: what the page knows of its own load, and its text when it
    /// is a JSON document (the viewer shows it instead of the raw text).
    Document {
        url: String,
        #[serde(default)]
        content_type: Option<String>,
        #[serde(default)]
        status: Option<u16>,
        #[serde(default)]
        ms: Option<f64>,
        #[serde(default)]
        size: Option<u64>,
        #[serde(default)]
        text: Option<String>,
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
        PageMessage::Request { id, method, url, trace_id, via, headers, body } => PageMessage::Request {
            id,
            method,
            url,
            trace_id: trace_id.filter(|t| t.len() == 32 && t.bytes().all(|b| b.is_ascii_hexdigit())),
            via,
            headers,
            body,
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
        let request = parse(
            r#"{"kind":"request","id":"x1","method":"POST","url":"/a","headers":[["Content-Type","application/json"],["bad"],3],"body":"{}"}"#,
        );
        assert!(matches!(
            request,
            Some(PageMessage::Request { ref headers, body: Some(ref b), .. }) if headers.len() == 1 && b == "{}"
        ));
        assert!(matches!(
            parse(r#"{"kind":"request","id":"x1","method":"GET","url":"/a","headers":"nope"}"#),
            Some(PageMessage::Request { ref headers, .. }) if headers.is_empty()
        ));
        assert!(matches!(
            parse(
                r#"{"kind":"response","id":"f1","status":200,"ms":3.5,"headers":[["content-type","text/plain"]],"contentType":"text/plain","size":5}"#
            ),
            Some(PageMessage::Response { content_type: Some(_), size: Some(5), .. })
        ));
        assert_eq!(
            parse(r#"{"kind":"body","id":"f1","text":"hello"}"#),
            Some(PageMessage::Body { id: "f1".into(), text: "hello".into(), size: None })
        );
        assert!(matches!(
            parse(
                r#"{"kind":"document","url":"https://localhost/x.json","contentType":"application/json","text":"{}"}"#
            ),
            Some(PageMessage::Document { text: Some(_), .. })
        ));
        assert_eq!(
            parse(r#"{"kind":"stream","id":"s1","open":true}"#),
            Some(PageMessage::Stream { id: "s1".into(), open: true })
        );
        assert_eq!(parse("not json"), None);
        assert_eq!(parse(r#"{"kind":"other"}"#), None);
    }
}
