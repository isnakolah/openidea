use super::*;

/// A made-up value and the text it stands in. `{}` is the value. Every value is in two pieces
/// here, so that nothing takes this file for one that holds secrets.
const PLANTED: &[(&str, &str, &str)] = &[
    // Tokens by their form.
    ("use {} here", "AKIA", "Q7ZX2M9LKP4TR8WN"),
    ("use {} here", "ASIA", "B3WN8K5TQ2XM7RLD"),
    ("use {} here", "AIza", "SyB4x9Lm2Qp7Rt5Wn8Kc3Vb6Hd1Jf0Gs2"),
    ("use {} here", "ya29.", "a0Xk3Lq9Pz7Rm2Tn5Vb8Wc"),
    ("clone with {}", "ghp_", "4Kd9Xz2Lq7Rm5Tn8Vb3W"),
    ("clone with {}", "gho_", "7Rm5Tn8Vb3W4Kd9Xz2Lq"),
    ("clone with {}", "ghu_", "2Lq7Rm5Tn8Vb3W4Kd9Xz"),
    ("clone with {}", "ghs_", "5Tn8Vb3W4Kd9Xz2Lq7Rm"),
    ("clone with {}", "ghr_", "8Vb3W4Kd9Xz2Lq7Rm5Tn"),
    ("clone with {}", "github_pat_", "11AQ7X2M9LKP4TR8WN_x3"),
    ("clone with {}", "glpat-", "x7Kq2Lm9Pz4Rt8Wn3Vbc"),
    ("chat: {}", "xoxb-", "204816327681-x7Kq2Lm9Pz4R"),
    ("chat: {}", "xoxp-", "918273645546-t8Wn3Vbc6Yh1"),
    ("chat: {}", "xapp-", "1-A02B4C6D8E0-u5Jk7Mn2Qr9S"),
    ("pay({})", "sk-", "ant-x01-p4Rt8Wn3Vbc6Yh1Jd5"),
    ("pay({})", "sk_live_", "c6Yh1Jd5x7Kq2Lm9Pz4R"),
    ("pay({})", "rk_live_", "d5x7Kq2Lm9Pz4Rc6Yh1J"),
    ("publish {}", "npm_", "k2Lm9Pz4Rt8Wn3Vbc6Yh"),
    ("hook {}", "whsec_", "m9Pz4Rt8Wn3Vbc6Yh1Jd/5x+7Kq="),
    ("jwt {}", "eyJhbGciOi", "JIUzI1NiJ9.eyJzdWIiOiI0MiJ9x1.q4Rt8Wn3Vbc6Yh1Jd5x7"),
    ("mail {}", "SG.", "x7Kq2Lm9Pz4Rt8Wn3Vbc.5Td8Yh2Jk6Nf9Gb4Sc7Xa"),
    ("model {}", "hf_", "r8Wn3Vbc6Yh1Jd5x7Kq2Lm9Pz4Rt"),
    ("shop {}", "shpat_", "8f3a9c1b7d2e4f5061728394a5b6c7d8"),
    ("age {}", "AGE-SECRET-KEY-", "1Q7ZX2M9LKP4TR8WNB3W8K5TQ2XM"),
    // Addresses.
    ("postgres://orders:{}@db.local:5432/orders", "kitchen", "-99"),
    ("redis://:{}@cache.local", "Vb8", "Wc2Xy"),
    ("url = \"amqp://orders:{}@queue.local/%2f\"", "h3n", "Pq7Ls"),
    ("https://{}@git.local/orders.git", "p5Rt8Wn3", "Vbc6Yh1Jd5x7"),
    ("https://hooks.slack.com/services/T0AAAA/B0BBBB/{}", "w3Vbc6Yh1J", "d5x7Kq2Lm9Pz4R"),
    // Beside a name.
    ("DB_PASSWORD={}", "correcthorse", "batterystaple"),
    ("export ORDERS_SECRET={}", "nobodyknowsthis", "atall"),
    ("AZURE_STORAGE_KEY={}", "y1Jd5x7Kq2Lm", "9Pz4Rt8Wn3Vbc6Q=="),
    ("password: \"{}\"", "Tr0ub4dor-", "and-3-more"),
    ("api.PaymentsKey = \"{}\";", "q81fz740", "2bdk4c9e"),
    ("client_secret: {}", "8fK2xQ7z", "L9mP4rT6"),
    ("  \"accessToken\": \"{}\",", "z6Yh1Jd5", "x7Kq2Lm9"),
    ("<Password>{}</Password>", "winter-in-", "march-2031"),
    ("Server=db.local;User Id=sa;Password={};Encrypt=true", "sh0", "rt!p"),
    ("AccountName=orders;AccountKey={};", "n3Vbc6Yh1Jd5", "x7Kq2Lm9Pz4Rt8A=="),
    ("orders login --token {}", "b6Yh1Jd5x7", "Kq2Lm9Pz"),
    ("Authorization: Bearer {}", "j5x7Kq2L", "m9Pz4Rt8"),
    ("Authorization: Basic {}", "b3JkZXJzOnF1", "aWV0a2l0Y2hlbg=="),
    ("request.SetHeader(\"X-Api-Key\", \"{}\");", "g7Kq2Lm9", "Pz4Rt8Wn"),
    ("container.WithPassword(\"{}\")", "summer-at-", "the-lake-7"),
    ("const token: string = \"{}\";", "f2Lm9Pz4", "Rt8Wn3Vb"),
    ("<add key=\"DbPassword\" value=\"{}\" />", "correcthorse9", "battery"),
    ("- name: API_TOKEN\n  value: {}", "v9Pz4Rt8", "Wn3Vbc6Y"),
    ("body = \"{\\\"password\\\":\\\"{}\\\"}\"", "lentils-and-", "rice-42"),
    ("the payments key is {} for now", "a4Rt8Wn3Vbc6", "Yh1Jd5x7Kq2L"),
    ("export GITHUB_TOKEN='{}'", "e8Wn3Vbc", "6Yh1Jd5x"),
    ("machine api.local login ida password {}", "olive-", "oil-5"),
];

/// Each value, and its text.
pub(crate) fn planted() -> Vec<(String, String)> {
    PLANTED
        .iter()
        .map(|(text, a, b)| {
            let value = format!("{a}{b}");
            (value.clone(), text.replacen("{}", &value, 1))
        })
        .collect()
}

/// A new file as a diff shows it.
pub(crate) fn added(path: &str, text: &str) -> String {
    let lines: Vec<String> = text.split('\n').map(|l| format!("+{l}")).collect();
    format!(
        "diff --git a/{path} b/{path}\nnew file mode 100644\n--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{} @@\n{}\n",
        lines.len(),
        lines.join("\n")
    )
}

fn key_block(body: &str) -> String {
    format!("-----BEGIN {0}-----\n{body}\n-----END {0}-----", "PRIVATE KEY")
}

fn key_lines() -> [String; 3] {
    [
        format!("{}{}", "MIIEvQIBADANBgkqhkiG9w0B", "AQEFAASCBKcwggSjAgEAAoIBAQC7"),
        format!("{}{}", "x7Kq2Lm9Pz4Rt8Wn3Vbc6Yh1", "Jd5x7Kq2Lm9Pz4Rt8Wn3Vbc6Yh1J"),
        format!("{}{}", "Td8Yh2", "Jk6Q=="),
    ]
}

#[test]
fn every_planted_value_is_found_and_masked() {
    assert!(PLANTED.len() >= 40);
    for (value, text) in planted() {
        let found = scan("src/Orders/Shop.cs", &text);
        assert!(found.iter().any(|f| f.print == print(&value)), "not found: {text}\n{found:?}");
        for f in &found {
            assert!(f.masked.ends_with(DOTS) && f.masked.chars().count() <= 12, "{}", f.masked);
        }
        assert!(!format!("{found:?}").contains(&value));
        let again = format!("{text}\nnothing\nlater {value} stands alone");
        let clean = mask(&again);
        assert!(!clean.contains(&value), "{clean}");
        assert_eq!(clean.lines().count(), again.lines().count());
        assert_eq!(mask(&clean), clean, "masking twice changes nothing");
        let diff = added("src/Orders/Shop.cs", &again);
        let clean = mask_diff(&diff);
        assert!(!clean.contains(&value), "{clean}");
        assert_eq!(clean.lines().count(), diff.lines().count());
    }
}

#[test]
fn look_alikes_are_left_alone() {
    let lines = [
        "\"integrity\": \"sha512-9xQ7b2Kd8LmZ4Tn6Rv3Wp1Yc5Hf0Jg==\",",
        "checksum = \"3f2a9c1b7d8e4f5061728394a5b6c7d8e9f0a1b23f2a9c1b7d8e4f5061728394\"",
        "resolved \"https://registry.yarnpkg.com/js-tokens/-/js-tokens-4.0.0.tgz#19203fb59991df98e3a287050d4647cdeaf32499\"",
        "github.com/orders/token v1.2.0 h1:x7Kq2Lm9Pz4Rt8Wn3Vbc6Yh1Jd5x7Kq=",
        "id = \"8f14e45f-ceea-467d-9575-1b2c3d4e5f60\"",
        "key: \"8f14e45f-ceea-467d-9575-1b2c3d4e5f60\"",
        "password: string",
        "password: string | undefined,",
        "token: CancellationToken = default,",
        "const token = await tokens.refresh(session);",
        "password = user.hashedPassword;",
        "apiKey: process.env.ORDERS_API_KEY,",
        "API_TOKEN=${ORDERS_TOKEN}",
        "password: \"<your password>\"",
        "SECRET_KEY=changeme-please",
        "\"password\": \"Enter your password\"",
        "cacheKey = \"orders-by-state-v2-2024\"",
        "primaryKey: \"order_2024_items_0007\"",
        "PublicKeyToken=b77a5c561934e089",
        "<div class=\"sk-cube-grid sk-loading-indicator\">",
        "npm_config_registry_url=https://registry.npmjs.org",
        "expect(page.getByLabel(\"Password\")).toBeVisible();",
        "public void Refuses_a_token_that_has_expired()",
        "tokenUrl: \"https://login.example.org/oauth2/token\"",
        "postgres://postgres:postgres@localhost:5432/orders",
        "postgres://orders:${DB_PASSWORD}@db/orders",
        "git checkout 3f2a9c1b7d8e4f5061728394a5b6c7d8e9f0a1b2",
        "fix(auth): token refresh, see 3f2a9c1b7d8e4f5061728394a5b6c7d8e9f0a1b2",
        "--color-token: var(--orders-accent-2024);",
        "monkey = \"banana-2024-split-0001\"",
        "X_SECRET_NAME = \"orders-db-credentials\"",
        "\"key\": \"v1/orders/2024-05-01/CRT-733\"",
        "password: getPassword(request)",
        "if (token != null && token.length > 12)",
        "https://example.org:8080/users/@ida",
        "if line.contains(\"-----BEGIN PRIVATE KEY-----\") {",
    ];
    assert!(lines.len() >= 30);
    for line in lines {
        let found = scan("src/Orders/Shop.cs", line);
        assert!(found.is_empty(), "{line}\n{found:?}");
        assert_eq!(mask(line), line);
    }
}

#[test]
fn names_of_secret_files() {
    for path in
        [".env", ".env.test", "web/.env.local", "deploy/server.pem", "a.KEY", "cert.pfx", "home/id_rsa", "secrets.json"]
    {
        assert!(by_name(path), "{path}");
    }
    for path in [".env.example", "src/secrets.rs", "web/credentials.ts", "docs/keys.md", "src/token.ts"] {
        assert!(!by_name(path), "{path}");
    }
    let found = scan(".env.test", "SHOP_CLOCK=22:00");
    assert_eq!(found.len(), 1);
    assert_eq!((found[0].kind, found[0].line, found[0].masked.as_str()), (SecretKind::FileName, 0, ""));
    // What was said about one content does not hold for the next.
    let prints = BTreeSet::from([found[0].print.clone()]);
    assert!(allowed(&found[0], &prints));
    assert!(!allowed(&scan(".env.test", "SHOP_CLOCK=23:00")[0], &prints));
}

#[test]
fn lines_are_counted_from_zero_and_sorted() {
    let (first, second) = (format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W"), format!("glpat-{}", "x7Kq2Lm9Pz4Rt8Wn3Vbc"));
    assert_eq!(scan("a.cs", &first)[0].line, 0, "the first line is line 0");
    let text = format!("one\r\ntwo {first}\r\nthree\r\n{second} and {first}\r\n");
    assert_eq!(scan("a.cs", &text).iter().map(|f| f.line).collect::<Vec<_>>(), [1, 3, 3]);
}

#[test]
fn the_length_of_a_value_is_not_shown() {
    let short = masked(&format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8"));
    let long = masked(&format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W4Kd9Xz2Lq7Rm5Tn8"));
    assert_eq!(short, format!("ghp_{DOTS}"));
    assert_eq!(short, long);
    // Four characters would be half of it.
    assert_eq!(masked("sh0rt!p"), DOTS);
}

#[test]
fn private_keys_are_masked_line_by_line() {
    let [a, b, c] = key_lines();
    let text = format!("before\n{}\nafter", key_block(&format!("{a}\n{b}\n{c}")));
    let found = scan("deploy/notes.txt", &text);
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!((found[0].kind, found[0].line), (SecretKind::PrivateKey, 1));
    assert_eq!(found[0].masked, format!("MIIE{DOTS}"));
    assert_eq!(mask(&text), format!("before\n{}\nafter", key_block(&format!("MIIE{DOTS}\n{DOTS}\n{DOTS}"))));

    // Without its end, without its beginning, and in one string.
    let cut_off = format!("-----BEGIN {}-----\n{a}\n{b}", "RSA PRIVATE KEY");
    let headless = format!("{b}\n{c}\n-----END {}-----", "RSA PRIVATE KEY");
    let one_line = format!("{{\"private_key\":\"{}\"}}", key_block(&format!("{a}\n{b}\n{c}")).replace('\n', "\\n"));
    for text in [cut_off, headless, one_line] {
        let clean = mask(&text);
        assert!(!clean.contains(&a) && !clean.contains(&b) && !clean.contains(&c), "{clean}");
        assert!(scan("a.txt", &text).iter().any(|f| f.kind == SecretKind::PrivateKey), "{text}");
    }
}

#[test]
fn a_diff_keeps_its_shape() {
    let value = format!("{}{}", "q81fz740", "2bdk4c9e");
    let shown = format!("q81f{DOTS}");
    let diff = |v: &str| {
        format!(
            "diff --git a/Shop.cs b/Shop.cs\nindex 1f2e3d4..5a6b7c8 100644\n--- a/Shop.cs\n+++ b/Shop.cs\n\
             @@ -8,4 +8,4 @@ class Shop // key {v}\n clock.Now = 22;\n--- PaymentsKey = \"{v}\"\n\
             -old\n+api.PaymentsKey = \"{v}\";\n+new\n \n\\ No newline at end of file\n\
             diff --git a/notes.txt b/notes.txt\n--- a/notes.txt\n+++ b/notes.txt\n@@ -1 +1 @@\n-{v}\n+gone\n"
        )
    };
    assert_eq!(mask_diff(&diff(&value)), diff(&shown));
    let plain = diff("nothing");
    assert_eq!(mask_diff(&plain), plain);
    assert_eq!(per_file(&plain).concat(), plain.replacen("file\ndiff", "filediff", 1));
    assert_eq!(per_file(&plain).len(), 2);
}

/// A change of one line, with the three lines around it and one from above in the header.
fn hunk_at(n: usize, old: &[String], new: &[String]) -> String {
    let around = |lines: &[String]| lines.iter().map(|l| format!(" {l}\n")).collect::<String>();
    format!(
        "diff --git a/deploy/orders.txt b/deploy/orders.txt\n--- a/deploy/orders.txt\n+++ b/deploy/orders.txt\n\
         @@ -{0},7 +{0},7 @@ {1}\n{2}-{3}\n+{4}\n{5}",
        n,
        old[n - 4],
        around(&old[n - 3..n]),
        old[n],
        new[n],
        around(&old[n + 1..n + 4])
    )
}

#[test]
fn a_private_key_changed_in_its_middle_is_masked() {
    let last = format!("{}{}", "Td8Yh2", "Jk6Q==");
    let old: Vec<String> = (0..39).map(|n| print(&format!("line {n}"))).chain([last]).collect();
    let file = |lines: &[String]| format!("name: orders\n{}\nport: 8080\n", key_block(&lines.join("\n")));
    // Line 20, and the last one that has the short end of the key below it but not its last marker.
    for n in [19, 36] {
        let mut new = old.clone();
        new[n] = print("another line");
        let diff = hunk_at(n, &old, &new);
        let dots = vec![DOTS.to_owned(); old.len()];
        assert_eq!(mask_diff_knowing(&diff, &[&file(&old), &file(&new)]), hunk_at(n, &dots, &dots), "{n}");
    }
}

#[test]
fn the_start_of_a_long_key_line_in_a_hunk_header_is_masked() {
    let key = print("one").repeat(4);
    let file = format!("{}\nport: 8080\n", key_block(&key));
    let diff = |shown: &str| format!("--- a/a.txt\n+++ b/a.txt\n@@ -4 +4 @@ {shown}\n-port: 8080\n+port: 8081\n");
    assert_eq!(mask_diff_knowing(&diff(&key[..80]), &[&file]), diff(DOTS));
}

#[test]
fn a_value_whose_name_is_above_the_hunk_is_masked() {
    let value = format!("{}{}", "v9Pz4Rt8", "Wn3Vbc6Y");
    let shown = format!("v9Pz{DOTS}");
    for (name, line) in [("- name: API_TOKEN", "  value: {}"), ("\"password\": {", "  \"value\": \"{}\",")] {
        let file = |port: &str| format!("{name}\n{}\n  a: 1\n  b: 2\n  port: {port}\n", line.replace("{}", &value));
        let diff = |v: &str| {
            let line = line.replace("{}", v);
            format!("--- a/a.txt\n+++ b/a.txt\n@@ -2,4 +2,4 @@\n {line}\n   a: 1\n   b: 2\n-  port: 80\n+  port: 81\n")
        };
        assert_eq!(mask_diff_knowing(&diff(&value), &[&file("80"), &file("81")]), diff(&shown), "{name}");
    }
}

#[test]
fn whole_files_without_a_secret_change_nothing_in_a_diff() {
    let diff = added("src/Orders/Shop.cs", "clock.Now = 22;\nreturn closed;");
    assert_eq!(mask_diff_knowing(&diff, &["clock.Now = 22;\nreturn closed;", ""]), diff);
    assert_eq!(mask_diff_knowing(&diff, &[]), mask_diff(&diff));
}

#[test]
fn what_is_over_the_limit_is_not_allowed_by_what_is_listed() {
    let line = |n: usize| format!("DB_PASSWORD_{n}=orders{n:04}kitchen{n:04}");
    let text = |count: usize| (0..count).map(line).collect::<Vec<_>>().join("\n");
    let (some, more) = (scan("a.txt", &text(60)), scan("a.txt", &text(61)));
    assert_eq!((some.len(), more.len()), (MOST, MOST));
    let prints: BTreeSet<String> = some.iter().map(|f| f.print.clone()).collect();
    assert!(some.iter().all(|f| allowed(f, &prints)));
    assert!(!more.iter().all(|f| allowed(f, &prints)));
}

#[test]
fn long_lines_take_no_longer_than_they_are() {
    for piece in ["token=", "sk-", "://", "-----BEGIN ", "key ", "\"password\":\"", "a1B2"] {
        let text = piece.repeat(200_000 / piece.len());
        let started = std::time::Instant::now();
        mask(&text);
        assert!(started.elapsed().as_secs() < 20, "{piece}");
    }
}

// ---------------------------------------------------------------------------------------------
// What a person watches

/// What only [`mask_output`] hides. In two pieces, as above.
const SHOWN: &[(&str, &str, &str)] = &[
    ("DB_PASSWORD={}", "hunt", "er2"),
    ("PGPASSWORD={}", "kitchen", "door"),
    ("db_password={}", "p4ss)w", "ord&x"),
    ("  \"password\": \"{}\",", "hunt", "er2"),
    ("password: {}", "l4ke)", "side"),
    ("declare -x ORDERS_TOKEN=\"{}\"", "t7", "kq2"),
    ("fetching https://ida:{}@git.local/orders.git", "post", "gres"),
    ("fetching https://ida:{}@git.local/orders.git", "lak/e", "side"),
    ("> Authorization: {}", "qwertz", "uiop"),
    ("Authorization: token {}", "qwert", "zuiop"),
    ("curl -H \"Authorization: Bearer {}\" https://orders.local", "qwertz", "uiopasdf"),
    ("curl -H 'X-Api-Key: {}' https://orders.local", "qwertz", "uiop"),
    ("  \"Authorization\": \"{}\",", "qwertz", "uiop"),
    ("body: {\\\"Authorization\\\":\\\"Basic {}\\\"}", "qwertz", "uiop"),
    ("headers[\"Authorization\"] = \"{}\"", "qwertz", "uiop"),
    ("< Set-Cookie: sid={}; Path=/; HttpOnly", "Kx7", "tuesday"),
    ("Cookie: theme=dark; sid={}", "Kx7", "tuesday"),
    ("it sent Bearer {} to the service", "qwertzuiopas", "dfghjklyx"),
    ("curl -u ida:{} https://orders.local", "lake", "side"),
    ("curl --user 'ida:{}' https://orders.local", "lake ", "side"),
];

const CODE: &str = "\u{1b}[0m";

fn clean(text: &str) -> String {
    mask_output(text, &Hidden::default()).text
}

/// Each value in its two pieces, and the text around it.
fn all_planted() -> impl Iterator<Item = (String, &'static str, &'static str, &'static str)> {
    PLANTED.iter().chain(SHOWN).map(|(text, a, b)| (format!("{a}{b}"), *text, *a, *b))
}

#[test]
fn nothing_planted_is_shown() {
    for (value, text, a, b) in all_planted() {
        let whole = text.replacen("{}", &value, 1);
        let text = format!("before\n{whole}\nafter");
        let masked = mask_output(&text, &Hidden::default());
        assert!(!masked.text.contains(&value), "{}", masked.text);
        assert_eq!(masked.text.split('\n').count(), text.split('\n').count());
        let line = text.split('\n').position(|l| l.contains(&value)).unwrap();
        assert_eq!(masked.lines, [line as u32], "{text}");
        assert_eq!(mask_output(&masked.text, &Hidden::default()).text, masked.text, "twice is as once");
        assert_eq!(mask(&masked.text), masked.text);

        // A colour in the middle of it.
        let coloured = text.replace(&value, &format!("{a}{CODE}{b}"));
        assert_eq!(clean(&coloured), masked.text);
        assert_eq!(hide(&coloured, &Hidden::default()).as_deref(), Some(masked.text.as_str()));

        let diff = added("src/Orders/Shop.cs", &text);
        let shown = mask_diff_hiding(&diff, &[], &Hidden::default());
        assert!(!shown.text.contains(&value), "{}", shown.text);
        assert_eq!(shown.text.split('\n').count(), diff.split('\n').count());
        // Five lines of the diff stand above its first one.
        assert_eq!(shown.lines, [line as u32 + 5], "{}", shown.text);
        let coloured = diff.replace(&value, &format!("{a}{CODE}{b}"));
        assert_eq!(mask_diff_hiding(&coloured, &[], &Hidden::default()), shown);
    }
}

#[test]
fn no_piece_of_a_value_is_shown_while_the_text_grows() {
    for (value, text, ..) in all_planted() {
        let text = format!("before\n{}\nafter\n", text.replacen("{}", &value, 1));
        // Four characters are shown of a long one.
        let piece = &value[..5];
        for cut in 0..=text.len() {
            let settled = settled(&text[..cut]);
            assert!(text.starts_with(settled));
            let shown = clean(settled);
            assert!(!shown.contains(piece), "cut at {cut}: {shown}");
        }
        assert_eq!(settled(&text), text, "a text that ends with its line is whole");
    }
}

#[test]
fn growing_text_is_shown_word_by_word() {
    assert_eq!(settled(""), "");
    assert_eq!(settled("Rounds"), "");
    assert_eq!(settled("Rounds the bi"), "Rounds the ");
    assert_eq!(settled("one\ntwo three"), "one\ntwo ");
    assert_eq!(settled("one\nport: 80"), "one\n");
    assert_eq!(settled("one\nthe port: 80 and"), "one\nthe ");
    assert_eq!(settled("-u ida: the"), "");
    assert_eq!(settled("Größe über all"), "Größe über ");
}

#[test]
fn a_private_key_is_hidden_while_it_is_written() {
    let [a, b, c] = key_lines();
    let whole = format!("before\n{}\nafter\n", key_block(&format!("{a}\n{b}\n{c}")));
    // `tail key.pem`: nothing says that it is one until its last line.
    let headless = format!("before\n{b}\n{c}\n-----END {}-----\nafter\n", "PRIVATE KEY");
    for text in [whole, headless] {
        for cut in 0..=text.len() {
            let shown = clean(settled(&text[..cut]));
            for line in [&a, &b, &c] {
                assert!(!shown.contains(&line[..8]), "cut at {cut}: {shown}");
            }
        }
        assert!(clean(&text).ends_with("after\n"));
    }
}

#[test]
fn values_of_secret_files_are_hidden_without_their_name() {
    let dir = tempfile::tempdir().unwrap();
    let write = |path: &str, text: &str| {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    };
    write(
        ".env.test",
        "# for the tests\nSHOP_PHRASE=\"the lake in march\" # said aloud\nexport SHOP_PIN=84213377\n\
         SHOP_HOST=localhost:5432\nSHOP_URL=http://orders.local:3000/api\nSHOP_MODE=short\n\
         SHOP_WORD=${OTHER_WORD}\nNODE_ENV=production\n",
    );
    write("web/secrets.json", "{\"clients\": [{\"note\": \"blue-kettle-song\"}]}");
    write("deploy/master.key", "seven-green-bottles\n");
    write(".env.example", "SHOP_PHRASE=write-your-own\n");
    write("node_modules/orders/.env", "SHOP_PHRASE=of-somebody-else\n");
    let hidden = Hidden::of_folder(dir.path());
    let shown = |text: &str| mask_output(text, &hidden).text;
    assert_eq!(
        shown("It said the lake in march, then 84213377.\nblue-kettle-song and seven-green-bottles"),
        format!("It said the {DOTS}, then {DOTS}.\nblue{DOTS} and seve{DOTS}")
    );
    assert_eq!(shown("GET /say?q=the%20lake%20in%20march"), format!("GET /say?q=the%{DOTS}"));
    for text in [
        "production on localhost:5432, http://orders.local:3000/api, short",
        "write-your-own and of-somebody-else",
        "${OTHER_WORD}",
    ] {
        assert_eq!(shown(text), text);
    }
    let once = shown("say the lake in march");
    assert_eq!(shown(&once), once);
    assert_eq!(hide("nothing here", &hidden), None);

    // In a diff, and together with another folder's.
    let diff = added("notes.md", "say the lake in march\nand go");
    let both = Hidden::default().and(&hidden).and(&hidden);
    let masked = mask_diff_hiding(&diff, &[], &both);
    assert!(!masked.text.contains("lake") && masked.text.contains("+and go"), "{}", masked.text);
    assert_eq!(masked.lines, [5]);
    assert_eq!(mask(&diff), diff, "a commit is not held up by it");
}

#[test]
fn only_so_many_secret_files_are_read() {
    let dir = tempfile::tempdir().unwrap();
    for n in 0..25 {
        std::fs::write(dir.path().join(format!(".env.{n:02}")), format!("PHRASE=kettle-song-{n:02}\n")).unwrap();
    }
    std::fs::write(dir.path().join(".env"), [0, 159, 146, 150]).unwrap();
    let hidden = Hidden::of_folder(dir.path());
    // One of the twenty holds no text.
    assert!(hide("kettle-song-18", &hidden).is_some());
    assert_eq!(hide("kettle-song-19", &hidden), None);
    assert_eq!(hide("kettle-song-18", &Hidden::of_folder(&dir.path().join("gone"))), None);
}

#[cfg(unix)]
#[test]
fn a_link_to_the_secret_file_of_another_folder_is_followed() {
    let (main, worktree) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    std::fs::write(main.path().join("env"), "SHOP_PHRASE=blue-kettle-song\n").unwrap();
    std::os::unix::fs::symlink(main.path().join("env"), worktree.path().join(".env")).unwrap();
    assert!(hide("blue-kettle-song", &Hidden::of_folder(worktree.path())).is_some());
}

#[test]
fn a_diff_of_a_secret_file_has_no_lines() {
    let diff = format!(
        "{}{}",
        added("web/.env.test", "SHOP_CLOCK=22:00\n\nSHOP_WORD=lake"),
        added("src/Shop.cs", "clock.Now = 22;")
    );
    let shown = mask_diff_hiding(&diff, &[], &Hidden::default());
    for gone in ["SHOP", "22:00", "lake"] {
        assert!(!shown.text.contains(gone), "{}", shown.text);
    }
    assert!(shown.text.contains("+++ b/web/.env.test") && shown.text.contains("+clock.Now = 22;"), "{}", shown.text);
    assert_eq!(shown.text.split('\n').count(), diff.split('\n').count());
    assert_eq!(shown.lines, [5, 7]);
}

#[test]
fn terminal_codes_go_and_lines_stay() {
    let text = [
        "\u{1b}[1;32mok\u{1b}[0m 12\r",
        "\u{1b}]8;;https://orders.local\u{1b}\\link\u{1b}]8;;\u{7}\tend\u{8}",
        "\u{1b}(Bplain \u{9b}31mred",
        "\u{1b}]never closed",
        "last\u{1b}",
    ];
    assert_eq!(clean(&text.join("\n")), "ok 12\r\nlink\tend\nplain red\n\nlast");
    // What only stood in a code is not given out either.
    assert_eq!(hide("\u{1b}]0;title\u{7}ok", &Hidden::default()).as_deref(), Some("ok"));
}

#[test]
fn ordinary_output_stays_readable() {
    let picture = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk".repeat(8);
    let output = format!(
        "   Compiling orders v0.4.1 (/work/orders)\nwarning: unused variable: `token`\n  --> src/shop.rs:41:9\n\
         test result: ok. 41 passed; 0 failed; finished in 2.31s\n\
         commit 3f2a9c1b7d8e4f5061728394a5b6c7d8e9f0a1b2\nAuthor: Ida <ida@example.org>\n\
         Date:   Tue Dec 1 10:21:03 2026 +0100\n\n\
         fix(auth): token refresh, one password field\n\
         order 8f14e45f-ceea-467d-9575-1b2c3d4e5f60 closed at 22:00\n\
         checksum = \"3f2a9c1b7d8e4f5061728394a5b6c7d8e9f0a1b23f2a9c1b7d8e4f5061728394\"\n\
         \"integrity\": \"sha512-9xQ7b2Kd8LmZ4Tn6Rv3Wp1Yc5Hf0Jg==\",\n\
         data:image/png;base64,{picture}\n\
         GET http://localhost:3000/orders?page=2 200 12ms\n\
         HTTP basic authentication is not used, bearer authentication is\n\
         docker run -u 1000:1000 http-proxy\nhttps://registry.npmjs.org/@types/node\n"
    );
    assert_eq!(clean(&output), mask(&output));
    assert_eq!(clean(&output), output);
}

#[test]
fn code_with_the_words_of_a_login_stays_readable() {
    for line in [
        "password: string",
        "password: string | undefined,",
        "token: CancellationToken = default,",
        "const token = await tokens.refresh(session);",
        "password = user.hashedPassword;",
        "apiKey: process.env.ORDERS_API_KEY,",
        "API_TOKEN=${ORDERS_TOKEN}",
        "password: \"<your password>\"",
        "\"password\": \"Enter your password\"",
        "password: getPassword(request)",
        "if (token != null && token.length > 12)",
        "--color-token: var(--orders-accent-2024);",
        "Access-Control-Allow-Headers: Authorization, X-Api-Key",
        "authorization: string;",
        "const authorization = request.headers.authorization;",
        "Cookie: ${cookies}",
        "https://example.org:8080/users/@ida",
        "git clone ssh://git@git.local/orders.git",
    ] {
        assert_eq!(clean(line), line);
    }
}

#[test]
fn long_lines_of_output_take_no_longer_than_they_are() {
    let pieces =
        ["token=", "://", "://a:b@", "authorization: ", "cookie: a=b;", "bearer ", "curl -u a:b ", "\u{1b}[", "a1B2"];
    for piece in pieces {
        let text = piece.repeat(200_000 / piece.len());
        let started = std::time::Instant::now();
        clean(&text);
        settled(&text);
        assert!(started.elapsed().as_secs() < 20, "{piece}");
    }
}

/// `cargo test --release -p ide-factory -- --ignored the_end_of_an_output`
#[test]
#[ignore = "a time that only holds in a release build"]
fn the_end_of_an_output_is_masked_in_time() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(".env"), "SHOP_PHRASE=blue-kettle-song\n").unwrap();
    let hidden = Hidden::of_folder(dir.path());
    let line = "2026-12-01 10:21:03 INFO orders: order 8f14e45f closed, password: hunter2x, took 12 ms\n";
    let text = line.repeat(64 * 1024 / line.len());
    let started = std::time::Instant::now();
    for _ in 0..10 {
        mask_output(&text, &hidden);
    }
    let took = started.elapsed() / 10;
    println!("64 KiB in {took:?}");
    assert!(took.as_millis() < 20, "{took:?}");
}
