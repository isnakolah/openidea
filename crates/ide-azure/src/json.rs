//! Reading fields out of Azure's JSON by JSON pointer, forgiving about missing fields and about
//! numbers and booleans sent as strings.

use serde_json::Value;

/// The string at `ptr`, or empty.
pub(crate) fn text(v: &Value, ptr: &str) -> String {
    v.pointer(ptr).and_then(Value::as_str).unwrap_or_default().to_owned()
}

/// The string at `ptr` when it is not blank.
pub(crate) fn opt_text(v: &Value, ptr: &str) -> Option<String> {
    v.pointer(ptr).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned)
}

pub(crate) fn number(v: &Value, ptr: &str) -> Option<f64> {
    v.pointer(ptr).and_then(as_number)
}

pub(crate) fn as_number(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// A count: never negative, 0 when missing.
pub(crate) fn count(v: &Value, ptr: &str) -> u64 {
    number(v, ptr).map_or(0, |n| n.max(0.0) as u64)
}

pub(crate) fn count32(v: &Value, ptr: &str) -> u32 {
    count(v, ptr).min(u64::from(u32::MAX)) as u32
}

pub(crate) fn flag(v: &Value, ptr: &str) -> Option<bool> {
    v.pointer(ptr).and_then(as_flag)
}

pub(crate) fn as_flag(v: &Value) -> Option<bool> {
    match v {
        Value::Bool(b) => Some(*b),
        Value::String(s) if s.eq_ignore_ascii_case("true") => Some(true),
        Value::String(s) if s.eq_ignore_ascii_case("false") => Some(false),
        _ => None,
    }
}

/// The array at `ptr`, or none.
pub(crate) fn items<'a>(v: &'a Value, ptr: &str) -> &'a [Value] {
    match v.pointer(ptr).and_then(Value::as_array) {
        Some(found) => found,
        None => &[],
    }
}

/// A cell as text: strings as they are, other values as JSON, null as empty.
pub(crate) fn cell_text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// The last segment of an ARM id or URL path.
pub(crate) fn last_segment(id: &str) -> String {
    id.trim_end_matches('/').rsplit('/').next().unwrap_or_default().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_fields_forgivingly() {
        let v = json!({"a": {"s": " x ", "n": "12", "b": "True", "list": [1, 2]}, "blank": ""});
        assert_eq!(text(&v, "/a/s"), " x ");
        assert_eq!(opt_text(&v, "/a/s").as_deref(), Some("x"));
        assert_eq!(opt_text(&v, "/blank"), None);
        assert_eq!(count(&v, "/a/n"), 12);
        assert_eq!(count(&v, "/missing"), 0);
        assert_eq!(flag(&v, "/a/b"), Some(true));
        assert_eq!(items(&v, "/a/list").len(), 2);
        assert!(items(&v, "/a/s").is_empty());
        assert_eq!(cell_text(&json!(null)), "");
        assert_eq!(cell_text(&json!(1.5)), "1.5");
        assert_eq!(last_segment("/subscriptions/s/resourceGroups/rg/"), "rg");
    }
}
