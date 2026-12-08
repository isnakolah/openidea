//! Each project's private browsing profile: a WebKit data store identified by a UUID derived
//! from the project, so cookies and storage survive restarts and never mix between projects.

/// FNV-1a over 128 bits: stable across runs and builds, unlike `std`'s hashers.
fn fnv1a_128(bytes: &[u8]) -> u128 {
    const OFFSET: u128 = 0x6c62272e07bb014262b821756295c58d;
    const PRIME: u128 = 0x0000000001000000000000000000013B;
    bytes.iter().fold(OFFSET, |hash, b| (hash ^ u128::from(*b)).wrapping_mul(PRIME))
}

/// The data store identifier of the project `project_key` (its root path): a version-8 UUID,
/// never the nil UUID WebKit rejects.
pub fn data_store_id(project_key: &str) -> [u8; 16] {
    let mut bytes = fnv1a_128(format!("openidea-browser:{project_key}").as_bytes()).to_be_bytes();
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    bytes
}

/// [`data_store_id`] as lower-case hex, for file names.
pub fn profile_hex(project_key: &str) -> String {
    data_store_id(project_key).iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_stable_distinct_uuids() {
        let a = data_store_id("/Users/me/dev/app");
        assert_eq!(a, data_store_id("/Users/me/dev/app"));
        assert_ne!(a, data_store_id("/Users/me/dev/other"));
        assert_ne!(a, [0; 16]);
        assert_eq!(a[6] >> 4, 8, "version 8");
        assert_eq!(a[8] >> 6, 0b10, "RFC 4122 variant");
        assert_eq!(profile_hex("/x").len(), 32);
    }
}
