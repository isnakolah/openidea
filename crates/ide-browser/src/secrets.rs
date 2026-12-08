//! Passwords and verification codes are always the user's to type: Claude's `browser_type`
//! refuses those fields and asks the user instead.

/// `autocomplete` tokens that mark a secret: a password or a one-time code.
const SECRET_AUTOCOMPLETE: &[&str] = &["current-password", "new-password", "one-time-code"];

/// Whether a field with this `type` and `autocomplete` attribute takes a password or a
/// verification code. `autocomplete` is a token list (`section-login current-password`).
pub fn is_secret_field(input_type: Option<&str>, autocomplete: Option<&str>) -> bool {
    input_type.is_some_and(|t| t.trim().eq_ignore_ascii_case("password"))
        || autocomplete.is_some_and(|ac| {
            ac.split_ascii_whitespace().any(|token| SECRET_AUTOCOMPLETE.iter().any(|s| token.eq_ignore_ascii_case(s)))
        })
}

/// What `browser_type` answers for a secret field.
pub const SECRET_REFUSAL: &str = "This is a password or verification-code field. Passwords and codes are always the \
user's to type: don't fill it. Ask the user to type it in the browser (for example \"Waiting for you to finish \
signing in\"), then continue once they say they're done.";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_and_otp_fields_are_secret() {
        assert!(is_secret_field(Some("password"), None));
        assert!(is_secret_field(Some(" PASSWORD "), None));
        assert!(is_secret_field(Some("text"), Some("one-time-code")));
        assert!(is_secret_field(Some("text"), Some("section-login current-password")));
        assert!(is_secret_field(None, Some("New-Password")));
        assert!(!is_secret_field(Some("email"), Some("username")));
        assert!(!is_secret_field(Some("text"), Some("off")));
        assert!(!is_secret_field(None, None));
        assert!(!is_secret_field(Some("text"), Some("one-time-code-ish")));
    }
}
