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
