//! Which values bound to a statement are secrets: those of a column named like one never leave here.

use regex_lite::Regex;
use std::sync::LazyLock;

pub(super) const HIDDEN: &str = "•••";

static SECRET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new("(?i)pass|pwd|secret|token|hash|salt|api_?key|credential|signature").unwrap());
/// Text in quotes, a placeholder, a name, or one of the signs a list is made of.
static PARTS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"(?x)
        '(?:[^']|'')*'
        | (?P<mark>[@:]\w+|\$\w+|%\(\w+\)s|%s|\?)
        | (?P<cast>::\s*\w+)
        | "(?P<quoted>[^"]+)" | `(?P<ticked>[^`]+)` | \[(?P<boxed>[^\]]+)\]
        | (?P<name>[A-Za-z_]\w*)
        | (?P<sign>[(),;])
        "#,
    )
    .unwrap()
});
const KEYWORDS: &[&str] = &[
    "and",
    "any",
    "as",
    "between",
    "by",
    "case",
    "cast",
    "else",
    "escape",
    "exists",
    "fetch",
    "first",
    "from",
    "ilike",
    "in",
    "is",
    "like",
    "limit",
    "lower",
    "next",
    "not",
    "null",
    "offset",
    "on",
    "only",
    "or",
    "returning",
    "rows",
    "select",
    "set",
    "similar",
    "then",
    "to",
    "top",
    "upper",
    "when",
    "where",
];

/// Replaces the values whose column says they are secret. When a statement has such a column and a
/// value's own can't be told, the value is hidden too.
pub(super) fn hide(sql: &str, values: &mut [(String, Option<String>)]) {
    let columns = columns_of(sql);
    let any = SECRET.is_match(sql);
    for (at, (name, value)) in values.iter_mut().enumerate() {
        let bare = name.trim_start_matches(['@', ':', '$', '?']);
        let found = columns
            .iter()
            .filter(|(mark, _)| {
                mark.trim_start_matches(['@', ':', '$']) == bare
                    || name.starts_with('?') && *mark == format!("?{}", at + 1)
            })
            .map(|(_, column)| column.as_deref())
            .collect::<Vec<_>>();
        let unknown = any && (found.is_empty() || found.contains(&None));
        if value.is_some() && (unknown || SECRET.is_match(bare) || found.iter().flatten().any(|c| SECRET.is_match(c))) {
            *value = Some(HIDDEN.to_owned());
        }
    }
}

/// Every placeholder with the column it is for: the name before it, or its place in an INSERT's list.
fn columns_of(sql: &str) -> Vec<(String, Option<String>)> {
    let mut out: Vec<(String, Option<String>)> = Vec::new();
    let (mut last, mut listed) = (None::<String>, Vec::<String>::new());
    let (mut depth, mut position, mut positional) = (0_usize, 0_usize, 0_usize);
    // 1: an INSERT's name was read, 2: inside its column list, 3: in its VALUES.
    let mut insert = 0;
    for part in PARTS.captures_iter(sql) {
        let name = ["quoted", "ticked", "boxed", "name"].iter().find_map(|g| part.name(g)).map(|m| m.as_str());
        if let Some(mark) = part.name("mark").map(|m| m.as_str()) {
            let mark = if mark == "?" || mark == "%s" {
                positional += 1;
                format!("?{positional}")
            } else {
                mark.trim_start_matches("%(").trim_end_matches(")s").to_owned()
            };
            let column = if insert == 3 { listed.get(position).cloned() } else { last.clone() };
            out.push((mark, column));
        } else if let Some(name) = name {
            let keyword = part.name("name").map(|m| m.as_str().to_ascii_lowercase()).unwrap_or_default();
            match keyword.as_str() {
                "insert" => (insert, listed) = (1, Vec::new()),
                "values" if insert > 0 => (insert, depth) = (3, 0),
                "returning" | "on" | "update" | "select" | "delete" | "merge" => insert = 0,
                _ if insert == 2 => listed.push(name.to_owned()),
                _ => {}
            }
            if !KEYWORDS.contains(&keyword.as_str()) {
                last = Some(name.to_owned());
            }
        } else if let Some(sign) = part.name("sign") {
            match sign.as_str() {
                "(" if insert == 1 => insert = 2,
                "(" => {
                    depth += 1;
                    if insert == 3 && depth == 1 {
                        position = 0;
                    }
                }
                ")" if insert == 2 => insert = 1,
                ")" => depth = depth.saturating_sub(1),
                "," if insert == 3 && depth == 1 => position += 1,
                ";" => (insert, last) = (0, None),
                _ => {}
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(sql: &str, names: &[&str]) -> Vec<String> {
        let mut values: Vec<_> = names.iter().map(|n| ((*n).to_owned(), Some((*n).to_owned()))).collect();
        hide(sql, &mut values);
        values.into_iter().map(|(_, v)| v.unwrap()).collect()
    }

    #[test]
    fn hides_a_secret_column_wherever_its_value_is() {
        let set = r#"UPDATE "User" SET "PasswordHash" = @p0, "Name" = @p1 WHERE "Id" = @p2;"#;
        assert_eq!(shown(set, &["@p0", "@p1", "@p2"]), [HIDDEN, "@p1", "@p2"]);
        let insert =
            r#"INSERT INTO "User" ("Email", "ApiKey", "Age") VALUES ($1, lower($2), $3), ($4, $5, $6) RETURNING "Id""#;
        assert_eq!(shown(insert, &["$1", "$2", "$3", "$4", "$5", "$6"]), ["$1", HIDDEN, "$3", "$4", HIDDEN, "$6"]);
        let find = "SELECT `id` FROM users WHERE email = ? AND reset_token IN (?, ?) LIMIT ?";
        assert_eq!(shown(find, &["?1", "?2", "?3", "?4"])[..3], ["?1", HIDDEN, HIDDEN]);
    }

    #[test]
    fn leaves_ordinary_values_alone() {
        let sql =
            r#"SELECT t."Id" FROM "Todo" AS t WHERE t."Id" = @id AND t."Title" LIKE @title ESCAPE '\' LIMIT @limit"#;
        assert_eq!(shown(sql, &["@id", "@title", "@limit"]), ["@id", "@title", "@limit"]);
        assert_eq!(shown("SELECT 1 WHERE name = %(name)s", &[":name"]), [":name"]);
    }

    #[test]
    fn hides_what_it_cannot_place_next_to_a_secret() {
        let merge = "MERGE [User] USING (VALUES (@p0, @p1)) AS i ([Name], [PasswordHash]) ON 1=0";
        assert_eq!(shown(merge, &["@p9"]), [HIDDEN]);
        assert_eq!(shown("SELECT a FROM t WHERE b = @x", &["@passwordHash", "@y"]), [HIDDEN, "@y"]);
    }
}
