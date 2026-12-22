//! Input for the game, in Godot's `InputEvent` bytes (`core/input/input_event_codec.cpp`).

use serde::Deserialize;
use serde_json::json;
use specta::Type;

const SHIFT: u8 = 1;
const CTRL: u8 = 1 << 1;
const ALT: u8 = 1 << 2;
const META: u8 = 1 << 3;
const ECHO: u8 = 1 << 4;
const PRESSED: u8 = 1 << 5;
const DOUBLE_CLICK: u8 = 1 << 6;

#[derive(Clone, Copy, Debug, Default, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct Modifiers {
    pub shift: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub meta: bool,
}

impl Modifiers {
    fn bits(self) -> u8 {
        [(self.shift, SHIFT), (self.ctrl, CTRL), (self.alt, ALT), (self.meta, META)]
            .iter()
            .filter(|(on, _)| *on)
            .fold(0, |bits, (_, bit)| bits | bit)
    }
}

/// One input event; positions are in points of the game view, from its top left.
#[derive(Clone, Debug, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum GameInput {
    /// `code` is the physical key as the web names it (`KeyW`, `ArrowLeft`, `Space`).
    Key {
        code: String,
        text: String,
        pressed: bool,
        repeat: bool,
        modifiers: Modifiers,
    },
    /// `button`: 1 left, 2 right, 3 middle, 4–7 the wheel up, down, left and right. `buttons`: the ones held.
    MouseButton {
        x: f32,
        y: f32,
        button: u8,
        buttons: u8,
        pressed: bool,
        double: bool,
        modifiers: Modifiers,
    },
    MouseMove {
        x: f32,
        y: f32,
        dx: f32,
        dy: f32,
        buttons: u8,
        modifiers: Modifiers,
    },
}

const SPECIAL: u32 = 1 << 22;
const F1: u32 = SPECIAL | 0x1c;
/// Web `KeyboardEvent.code`s with Godot's keys; letters, digits and function keys follow a rule.
/// Where both sides of the keyboard give one key, the left comes first.
const KEYS: &[(&str, u32)] = &[
    ("Space", 0x20),
    ("Quote", 0x27),
    ("Comma", 0x2c),
    ("Minus", 0x2d),
    ("Period", 0x2e),
    ("Slash", 0x2f),
    ("Semicolon", 0x3b),
    ("Equal", 0x3d),
    ("BracketLeft", 0x5b),
    ("Backslash", 0x5c),
    ("BracketRight", 0x5d),
    ("Backquote", 0x60),
    ("Escape", SPECIAL | 0x01),
    ("Tab", SPECIAL | 0x02),
    ("Backspace", SPECIAL | 0x04),
    ("Enter", SPECIAL | 0x05),
    ("NumpadEnter", SPECIAL | 0x06),
    ("Delete", SPECIAL | 0x08),
    ("Home", SPECIAL | 0x0d),
    ("End", SPECIAL | 0x0e),
    ("ArrowLeft", SPECIAL | 0x0f),
    ("ArrowUp", SPECIAL | 0x10),
    ("ArrowRight", SPECIAL | 0x11),
    ("ArrowDown", SPECIAL | 0x12),
    ("PageUp", SPECIAL | 0x13),
    ("PageDown", SPECIAL | 0x14),
    ("ShiftLeft", SPECIAL | 0x15),
    ("ShiftRight", SPECIAL | 0x15),
    ("ControlLeft", SPECIAL | 0x16),
    ("ControlRight", SPECIAL | 0x16),
    ("MetaLeft", SPECIAL | 0x17),
    ("MetaRight", SPECIAL | 0x17),
    ("AltLeft", SPECIAL | 0x18),
    ("AltRight", SPECIAL | 0x18),
];

/// Godot's key for a web `KeyboardEvent.code`.
pub fn key_code(code: &str) -> Option<u32> {
    if let Some(letter) = code.strip_prefix("Key").or_else(|| code.strip_prefix("Digit")) {
        return match letter.as_bytes() {
            [c] if c.is_ascii_alphanumeric() => Some(u32::from(*c)),
            _ => None,
        };
    }
    if let Some(n) = code.strip_prefix('F').and_then(|n| n.parse::<u32>().ok()) {
        return (1..=24).contains(&n).then(|| F1 + n - 1);
    }
    KEYS.iter().find(|(name, _)| *name == code).map(|(_, key)| *key)
}

/// The web name of one of Godot's keys.
pub fn key_name(key: u32) -> Option<String> {
    match (key, char::from_u32(key)) {
        (_, Some(c)) if c.is_ascii_uppercase() => Some(format!("Key{c}")),
        (_, Some(c)) if c.is_ascii_digit() => Some(format!("Digit{c}")),
        (F1.., _) if key < F1 + 24 => Some(format!("F{}", key - F1 + 1)),
        _ => KEYS.iter().find(|(_, k)| *k == key).map(|(name, _)| (*name).to_owned()),
    }
}

/// The bridge's event for `input`, whose positions are parts of the picture (0 to 1); `None` for a
/// key Godot doesn't know.
pub(crate) fn event(input: &GameInput) -> Option<serde_json::Value> {
    let with = |mut event: serde_json::Value, m: &Modifiers| {
        for (name, on) in [("shift", m.shift), ("ctrl", m.ctrl), ("alt", m.alt), ("meta", m.meta)] {
            event[name] = on.into();
        }
        event
    };
    Some(match input {
        GameInput::Key { code, text, pressed, modifiers, .. } => with(
            json!({ "type": "key", "key": key_code(code)?, "pressed": pressed,
                "unicode": text.chars().next().map_or(0, u32::from) }),
            modifiers,
        ),
        GameInput::MouseButton { x, y, button, pressed, modifiers, .. } => {
            with(json!({ "type": "button", "button": button, "pressed": pressed, "x": x, "y": y }), modifiers)
        }
        GameInput::MouseMove { x, y, dx, dy, modifiers, .. } => {
            with(json!({ "type": "move", "x": x, "y": y, "dx": dx, "dy": dy }), modifiers)
        }
    })
}

impl GameInput {
    /// The event's bytes; `None` for a key Godot has no code for.
    pub fn encode(&self) -> Option<Vec<u8>> {
        let flag = |on: bool, bit: u8| if on { bit } else { 0 };
        Some(match self {
            Self::Key { code, text, pressed, repeat, modifiers } => {
                let key = key_code(code)?;
                let mut chars = text.chars();
                let unicode = match (chars.next(), chars.next()) {
                    (Some(c), None) if *pressed && !c.is_control() => u32::from(c),
                    _ => 0,
                };
                let mut out = vec![0, modifiers.bits() | flag(*repeat, ECHO) | flag(*pressed, PRESSED)];
                [key, key, key, unicode].iter().for_each(|v| out.extend(v.to_le_bytes()));
                out.push(match code.as_str() {
                    c if c.ends_with("Left") && !c.starts_with("Arrow") && !c.starts_with("Bracket") => 1,
                    c if c.ends_with("Right") && !c.starts_with("Arrow") && !c.starts_with("Bracket") => 2,
                    _ => 0,
                });
                out
            }
            Self::MouseButton { x, y, button, buttons, pressed, double, modifiers } => {
                let bools = modifiers.bits() | flag(*pressed, PRESSED) | flag(*double, DOUBLE_CLICK);
                let mut out = vec![1, bools, *button];
                [x, y].iter().for_each(|v| out.extend(v.to_le_bytes()));
                out.push(*buttons);
                out
            }
            Self::MouseMove { x, y, dx, dy, buttons, modifiers } => {
                let mut out = vec![2, modifiers.bits()];
                let pressure = if buttons & 1 != 0 { 1.0 } else { 0.0 };
                [*x, *y, pressure, 0.0, 0.0, *dx, *dy].iter().for_each(|v| out.extend(v.to_le_bytes()));
                out.push(*buttons);
                out
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_map_to_godots_codes() {
        assert_eq!(key_code("KeyW"), Some(87));
        assert_eq!(key_code("Digit3"), Some(51));
        assert_eq!(key_code("Space"), Some(32));
        assert_eq!(key_code("KeyÄ"), None);
        assert_eq!(key_code("F25"), None);
        assert_eq!(key_code("Nope"), None);
        for code in ["KeyW", "Digit3", "Space", "ArrowLeft", "ShiftLeft", "F1", "F24"] {
            assert_eq!(key_name(key_code(code).unwrap()).as_deref(), Some(code));
        }
    }

    #[test]
    fn events_have_the_sizes_godot_reads() {
        let modifiers = Modifiers { shift: true, ..Default::default() };
        let key = GameInput::Key { code: "KeyD".into(), text: "D".into(), pressed: true, repeat: false, modifiers };
        let bytes = key.encode().unwrap();
        assert_eq!((bytes.len(), bytes[0], bytes[1], bytes[2], bytes[14]), (19, 0, SHIFT | PRESSED, b'D', b'D'));
        let button =
            GameInput::MouseButton { x: 1.0, y: 2.0, button: 1, buttons: 1, pressed: true, double: false, modifiers };
        assert_eq!(button.encode().unwrap().len(), 12);
        let motion = GameInput::MouseMove { x: 1.0, y: 2.0, dx: 0.0, dy: 0.0, buttons: 0, modifiers };
        assert_eq!(motion.encode().unwrap().len(), 31);
    }
}
