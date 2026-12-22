//! A played clip: small pictures of a run with what the player pressed and where something
//! happened. One JSON file, so it can be kept as proof and played in the Game tab on any system.

use base64::Engine as _;
use serde::Serialize;
use serde_json::{Value as Json, json};

pub const MIME: &str = "application/vnd.openidea.clip+json";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub ms: f64,
    /// Base64.
    pub jpg: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mark {
    pub ms: f64,
    pub label: String,
    /// `false` where a check failed.
    pub ok: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub duration_ms: f64,
    pub frames: Vec<Frame>,
    pub marks: Vec<Mark>,
    /// The input that made it, as a play test has it.
    pub input: Json,
    /// What the play test found (`play::Checked`), so a clip says by itself why it was made.
    pub checks: Json,
    #[serde(skip)]
    ticks_per_second: u32,
}

impl Clip {
    pub fn new(name: &str, ticks_per_second: u32) -> Self {
        Self {
            name: name.into(),
            width: 0,
            height: 0,
            duration_ms: 0.0,
            frames: Vec::new(),
            marks: Vec::new(),
            input: Json::Null,
            checks: json!([]),
            ticks_per_second: ticks_per_second.max(1),
        }
    }

    pub fn ms(&self, tick: u32) -> f64 {
        (f64::from(tick) * 1000.0 / f64::from(self.ticks_per_second)).round()
    }

    pub fn add(&mut self, tick: u32, width: u32, height: u32, jpg: Vec<u8>) {
        (self.width, self.height) = (width, height);
        self.frames.push(Frame { ms: self.ms(tick), jpg: base64::engine::general_purpose::STANDARD.encode(jpg) });
    }

    pub fn mark(&mut self, tick: u32, label: String, ok: Option<bool>) {
        let mark = Mark { ms: self.ms(tick), label, ok };
        if !self.marks.contains(&mark) {
            self.marks.push(mark);
        }
    }

    pub fn finish(&mut self, ticks: u32, input: Json) {
        self.duration_ms = self.ms(ticks);
        self.input = input;
        self.marks.sort_by(|a, b| a.ms.total_cmp(&b.ms));
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }
}
