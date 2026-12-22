//! Godot's debugger messages: a length-prefixed `Variant` array of name, thread and arguments
//! (`core/io/marshalls.cpp`). Only the types the game view exchanges are read; a message with
//! others keeps its name and has no arguments.

const NIL: u32 = 0;
const BOOL: u32 = 1;
const INT: u32 = 2;
const FLOAT: u32 = 3;
const STRING: u32 = 4;
const VECTOR2I: u32 = 6;
const ARRAY: u32 = 28;
const BYTES: u32 = 29;
const INTS: u32 = 30;
const STRINGS: u32 = 34;
/// In the high half of a type header: the number is 64 bits wide.
const WIDE: u32 = 1 << 16;
/// The game's main thread, which handles every message the view sends.
const MAIN_THREAD: i64 = 1;
/// Arrays inside arrays deeper than this are not something the game sends.
const MAX_DEPTH: u8 = 8;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Nil,
    Bool(bool),
    Int(i64),
    Float(f64),
    Str(String),
    Vector2i(i32, i32),
    Array(Vec<Value>),
    Bytes(Vec<u8>),
    Ints(Vec<i32>),
    Strings(Vec<String>),
}

impl Value {
    pub fn as_int(&self) -> Option<i64> {
        if let Self::Int(v) = self { Some(*v) } else { None }
    }
    pub fn as_str(&self) -> Option<&str> {
        if let Self::Str(v) = self { Some(v) } else { None }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Message {
    pub name: String,
    pub args: Vec<Value>,
}

fn put_padded(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend((bytes.len() as u32).to_le_bytes());
    out.extend(bytes);
    out.resize(out.len().next_multiple_of(4), 0);
}

fn put(out: &mut Vec<u8>, value: &Value) {
    let header = |out: &mut Vec<u8>, kind: u32| out.extend(kind.to_le_bytes());
    match value {
        Value::Nil => header(out, NIL),
        Value::Bool(v) => {
            header(out, BOOL);
            out.extend(u32::from(*v).to_le_bytes());
        }
        Value::Int(v) => {
            header(out, INT | WIDE);
            out.extend(v.to_le_bytes());
        }
        Value::Float(v) => {
            header(out, FLOAT | WIDE);
            out.extend(v.to_le_bytes());
        }
        Value::Str(v) => {
            header(out, STRING);
            put_padded(out, v.as_bytes());
        }
        Value::Vector2i(x, y) => {
            header(out, VECTOR2I);
            out.extend(x.to_le_bytes());
            out.extend(y.to_le_bytes());
        }
        Value::Array(items) => {
            header(out, ARRAY);
            out.extend((items.len() as u32).to_le_bytes());
            items.iter().for_each(|item| put(out, item));
        }
        Value::Bytes(v) => {
            header(out, BYTES);
            put_padded(out, v);
        }
        Value::Ints(v) => {
            header(out, INTS);
            out.extend((v.len() as u32).to_le_bytes());
            v.iter().for_each(|n| out.extend(n.to_le_bytes()));
        }
        Value::Strings(v) => {
            header(out, STRINGS);
            out.extend((v.len() as u32).to_le_bytes());
            v.iter().for_each(|s| put_padded(out, s.as_bytes()));
        }
    }
}

/// `message` as it goes over the connection, its length first.
pub fn encode(name: &str, args: Vec<Value>) -> Vec<u8> {
    let mut body = Vec::new();
    put(&mut body, &Value::Array(vec![Value::Str(name.into()), Value::Int(MAIN_THREAD), Value::Array(args)]));
    let mut out = (body.len() as u32).to_le_bytes().to_vec();
    out.append(&mut body);
    out
}

struct Reader<'a>(&'a [u8]);

impl Reader<'_> {
    fn take(&mut self, n: usize) -> Option<&[u8]> {
        let (head, rest) = self.0.split_at_checked(n)?;
        self.0 = rest;
        Some(head)
    }
    fn bytes<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
    fn u32(&mut self) -> Option<u32> {
        self.bytes().map(u32::from_le_bytes)
    }
    /// A count of items at least `size` bytes each: never more than what is left can hold.
    fn count(&mut self, size: usize) -> Option<usize> {
        let n = (self.u32()? & 0x7fff_ffff) as usize;
        (n.checked_mul(size)? <= self.0.len()).then_some(n)
    }
    fn padded(&mut self) -> Option<Vec<u8>> {
        let n = self.count(1)?;
        let out = self.take(n)?.to_vec();
        self.take(n.next_multiple_of(4) - n)?;
        Some(out)
    }
    fn text(&mut self) -> Option<String> {
        let bytes = self.padded()?;
        Some(String::from_utf8_lossy(&bytes).trim_end_matches('\0').to_owned())
    }
    fn value(&mut self, depth: u8) -> Option<Value> {
        let header = self.u32()?;
        let wide = header & WIDE != 0;
        Some(match header & 0xff {
            NIL => Value::Nil,
            BOOL => Value::Bool(self.u32()? != 0),
            INT if wide => Value::Int(i64::from_le_bytes(self.bytes()?)),
            INT => Value::Int(i32::from_le_bytes(self.bytes()?).into()),
            FLOAT if wide => Value::Float(f64::from_le_bytes(self.bytes()?)),
            FLOAT => Value::Float(f32::from_le_bytes(self.bytes()?).into()),
            STRING => Value::Str(self.text()?),
            VECTOR2I => Value::Vector2i(i32::from_le_bytes(self.bytes()?), i32::from_le_bytes(self.bytes()?)),
            // Typed arrays carry their element type in the header: not something we read.
            ARRAY if header >> 16 == 0 && depth < MAX_DEPTH => {
                (0..self.count(4)?).map(|_| self.value(depth + 1)).collect::<Option<_>>().map(Value::Array)?
            }
            BYTES => Value::Bytes(self.padded()?),
            INTS => (0..self.count(4)?)
                .map(|_| self.bytes().map(i32::from_le_bytes))
                .collect::<Option<_>>()
                .map(Value::Ints)?,
            STRINGS => (0..self.count(4)?).map(|_| self.text()).collect::<Option<_>>().map(Value::Strings)?,
            _ => return None,
        })
    }
}

/// One message's body (without its length); `None` when it isn't a message.
pub fn decode(body: &[u8]) -> Option<Message> {
    let mut r = Reader(body);
    if r.u32()? & 0xff != ARRAY || r.count(4)? != 3 {
        return None;
    }
    let Value::Str(name) = r.value(1)? else { return None };
    r.value(1)?;
    let args = if let Some(Value::Array(args)) = r.value(1) { args } else { Vec::new() };
    Some(Message { name, args })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_reads_back_as_written() {
        let args = vec![
            Value::Int(-7),
            Value::Bool(true),
            Value::Float(1.5),
            Value::Str("né".into()),
            Value::Vector2i(1280, 720),
            Value::Bytes(vec![1, 2, 3]),
            Value::Ints(vec![0, 1]),
            Value::Strings(vec!["a".into(), "bcde".into()]),
            Value::Nil,
        ];
        let bytes = encode("embed:window_size", args.clone());
        assert_eq!(u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize, bytes.len() - 4);
        assert_eq!(decode(&bytes[4..]), Some(Message { name: "embed:window_size".into(), args }));
    }

    #[test]
    fn a_context_id_as_godot_sends_it() {
        // Recorded shape: 32-bit ints for the thread and the id.
        let mut body = Vec::new();
        for word in [ARRAY, 3, STRING, 4] {
            body.extend(word.to_le_bytes());
        }
        body.extend(b"name");
        for word in [INT, 1, ARRAY, 1, INT, 1_864_079_613] {
            body.extend(word.to_le_bytes());
        }
        assert_eq!(decode(&body), Some(Message { name: "name".into(), args: vec![Value::Int(1_864_079_613)] }));
    }

    #[test]
    fn an_unknown_argument_keeps_the_name_and_damage_is_refused() {
        let mut bytes = encode("performance:profile", vec![Value::Nil]);
        let last = bytes.len() - 4;
        bytes[last] = 27;
        assert_eq!(decode(&bytes[4..]), Some(Message { name: "performance:profile".into(), args: vec![] }));
        let mut huge = Vec::new();
        for word in [ARRAY, 3, STRING, u32::MAX] {
            huge.extend(word.to_le_bytes());
        }
        assert_eq!(decode(&huge), None);
        for cut in 0..bytes.len() - 4 {
            let _ = decode(&bytes[4..4 + cut]);
        }
    }
}
