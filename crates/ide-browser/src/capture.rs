//! What the capture of the design book does in a page: the steps towards a state of a screen, and the
//! cut. The code is that of `capture/` (`pnpm gen:capture` writes it to `js/`); the window names what
//! it wants with [`CaptureCall`] and never sends a script of its own.

use crate::scripts::DOM;
use serde::{Deserialize, Serialize};
use specta::Type;

const INPAGE: &str = include_str!("js/capture.js");
const START: &str = include_str!("js/capture-start.js");

/// The colours a page is asked for (`prefers-color-scheme`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum CaptureScheme {
    Light,
    Dark,
}

/// A thing on the page, as `browser_read` names it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CaptureTarget {
    pub role: String,
    pub name: String,
    /// From 1, when several are called that.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nth: Option<u32>,
}

/// [`CaptureStep`] as it is written, for TypeScript: specta takes the fields of a variant apart in another way
/// than serde does.
#[derive(Serialize, Type)]
#[serde(rename = "CaptureStep", tag = "do", rename_all = "camelCase")]
pub enum CaptureStepForm {
    Click { role: String, name: String, nth: Option<u32> },
    Fill { role: String, name: String, nth: Option<u32>, text: String },
    Press { key: String },
    Wait { role: String, name: String, nth: Option<u32> },
}

/// A step of the book's list of screens, in the form of its files.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum CaptureStep {
    Click(CaptureTarget),
    Fill {
        #[serde(flatten)]
        target: CaptureTarget,
        text: String,
    },
    Press {
        key: String,
    },
    Wait(CaptureTarget),
}

/// What the window asks of a page it captures. Each answers JSON.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CaptureCall {
    Step {
        #[specta(type = CaptureStepForm)]
        step: CaptureStep,
    },
    /// Waits until the page stands still: `{ loading, at }`, what still loads and the page's address.
    Settle,
    /// One drawing of the part, or of the whole page: `{ html, pictures, icons, width, height, unread }`.
    Cut {
        part: Option<CaptureTarget>,
        /// Of the window.
        width: f64,
        /// Of the drawing; without it a whole page is as high as its content.
        height: Option<f64>,
    },
    /// `{ sheets, tokens }`: the custom properties the sheets or the page ask for, as they are now.
    Sheets,
    Fonts,
    Links,
}

fn json(value: &impl Serialize) -> String {
    // U+2028 and U+2029 are line ends to a script of an older engine.
    serde_json::to_string(value)
        .unwrap_or_else(|_| "null".into())
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

/// The function body for Claude's isolated world that answers `call`. What the page throws comes back
/// as words: WebKit itself only says that an exception occurred.
pub fn body(call: &CaptureCall) -> String {
    let work = match call {
        CaptureCall::Step { step } => format!("await inpage.step({}, __openidea); return null;", json(step)),
        CaptureCall::Settle => "inpage.holdStill(); const loading = await inpage.settle({ unseen: true }); \
             return { loading, at: location.href };"
            .into(),
        CaptureCall::Cut { part, width, height } => format!(
            "const root = await inpage.partOf({}, __openidea); \
             const size = inpage.sizeOf(root, {width}, {}); \
             const drawing = inpage.cutOut(root, {{ size, keepIds: false, window: {width} }}); \
             return {{ ...drawing, ...size, icons: inpage.iconsOf(root), unread: inpage.unread(root) }};",
            json(part),
            json(height),
        ),
        CaptureCall::Sheets => "const sheets = await inpage.sheetsOf({ ofPage: true }); \
             const styles = [...document.querySelectorAll('[style]')].map((el) => el.getAttribute('style')); \
             const text = [...sheets.map((sheet) => sheet.css), ...styles].join('\\n'); \
             const asked = new Set([...text.matchAll(/var\\(\\s*(--[\\w-]+)/g)].map((found) => found[1])); \
             return { sheets, tokens: inpage.tokensOf([...asked]) };"
            .into(),
        CaptureCall::Fonts => "return inpage.fontsOf();".into(),
        CaptureCall::Links => "return inpage.linksOf();".into(),
    };
    format!(
        "{DOM}\nif (!window.inpage) {{\n{INPAGE}\n}}\nconst inpage = window.inpage;\n\
         try {{\n  const value = await (async () => {{ {work} }})();\n  return JSON.stringify({{ value }});\n\
         }} catch (error) {{\n  return JSON.stringify({{ error: String((error && error.message) || error) }});\n}}"
    )
}

/// What `body` answered: the value as JSON, or the page's own words for what went wrong.
pub fn answer(json: &str) -> Result<String, String> {
    let said: serde_json::Value = serde_json::from_str(json).map_err(|e| format!("the page's answer: {e}"))?;
    match said.get("error").and_then(|e| e.as_str()) {
        Some(error) => Err(error.to_owned()),
        None => Ok(said.get("value").unwrap_or(&serde_json::Value::Null).to_string()),
    }
}

/// Runs in the page's world before its own scripts: chance starts from `seed`, and the clock at
/// `clock` (milliseconds since 1970) and runs on. Without one it is the computer's.
pub fn start_script(seed: u32, clock: Option<f64>) -> String {
    let clock = clock.filter(|at| at.is_finite()).map(|at| format!("plantClock({at});\n")).unwrap_or_default();
    format!("(() => {{\n{START}\nplantSeed({seed});\n{clock}}})();")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(json: &str) -> CaptureCall {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn a_step_is_written_as_in_the_books_files() {
        let click = call(r#"{"type":"step","step":{"do":"click","role":"button","name":"Refund ORD-123"}}"#);
        let target = CaptureTarget { role: "button".into(), name: "Refund ORD-123".into(), nth: None };
        assert_eq!(click, CaptureCall::Step { step: CaptureStep::Click(target.clone()) });
        assert!(
            body(&click).contains(r#"inpage.step({"do":"click","role":"button","name":"Refund ORD-123"}, __openidea)"#)
        );
        let fill =
            call(r#"{"type":"step","step":{"do":"fill","role":"textbox","name":"Name","nth":2,"text":"Ida Holm"}}"#);
        assert!(body(&fill).contains(r#""nth":2,"text":"Ida Holm""#));
        assert!(matches!(
            call(r#"{"type":"step","step":{"do":"press","key":"Escape"}}"#),
            CaptureCall::Step { step: CaptureStep::Press { .. } }
        ));
        assert!(matches!(
            call(r#"{"type":"step","step":{"do":"wait","role":"dialog","name":"Refund"}}"#),
            CaptureCall::Step { step: CaptureStep::Wait(_) }
        ));
    }

    #[test]
    fn words_of_a_step_stay_words() {
        let step = CaptureStep::Press { key: "\"}); alert(1); ({\"\u{2028}".into() };
        let body = body(&CaptureCall::Step { step });
        assert!(body.contains(r#"{"do":"press","key":"\"}); alert(1); ({\"\u2028"}"#));
        assert!(!body.contains('\u{2028}'));
    }

    #[test]
    fn a_cut_says_what_it_draws() {
        let whole = call(r#"{"type":"cut","part":null,"width":1280,"height":null}"#);
        let text = body(&whole);
        assert!(text.contains("inpage.partOf(null, __openidea)"));
        assert!(text.contains("inpage.sizeOf(root, 1280, null)"));
        assert!(text.contains("window: 1280 }"));
        let part = call(r#"{"type":"cut","part":{"role":"dialog","name":"Refund"},"width":390,"height":600}"#);
        assert!(body(&part).contains(r#"inpage.partOf({"role":"dialog","name":"Refund"}, __openidea)"#));
        assert!(body(&part).contains("inpage.sizeOf(root, 390, 600.0)"));
    }

    #[test]
    fn only_the_known_calls_are_calls() {
        assert!(serde_json::from_str::<CaptureCall>(r#"{"type":"script","text":"alert(1)"}"#).is_err());
        for known in ["settle", "sheets", "fonts", "links"] {
            assert!(body(&call(&format!(r#"{{"type":"{known}"}}"#))).contains("window.inpage"));
        }
    }

    #[test]
    fn what_the_page_throws_is_an_error_in_its_words() {
        assert_eq!(answer(r#"{"value":{"at":"/"}}"#), Ok(r#"{"at":"/"}"#.into()));
        assert_eq!(answer(r#"{"value":null}"#), Ok("null".into()));
        assert_eq!(answer("{}"), Ok("null".into()));
        assert_eq!(answer(r#"{"error":"No button “Pay”."}"#), Err("No button “Pay”.".into()));
        assert!(answer("nothing").is_err());
    }

    #[test]
    fn the_clock_is_planted_unless_it_is_the_real_one() {
        let planted = start_script(7, Some(1_768_471_200_000.0));
        assert!(planted.contains("plantSeed(7);\nplantClock(1768471200000);"));
        assert!(!start_script(7, None).contains("\nplantClock("));
        assert!(!start_script(7, Some(f64::NAN)).contains("\nplantClock("));
    }
}
