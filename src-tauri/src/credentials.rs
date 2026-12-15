//! Secrets kept in the operating system's credential store (Windows Credential Manager, the
//! macOS Keychain), never in the database or on disk in plain text. The frontend may only use the names in `ALLOWED`.

use keyring::Entry;

const SERVICE: &str = "com.taskflow.app";

/// The only credential names the frontend may read or write.
const ALLOWED: &[&str] = &["account-session"];

fn entry(name: &str) -> Result<Entry, String> {
    if !ALLOWED.contains(&name) {
        return Err(format!("unknown credential name: {name}"));
    }
    Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

/// The stored value, or `None` when there is none.
#[tauri::command]
pub fn credential_get(name: String) -> Result<Option<String>, String> {
    match entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn credential_set(name: String, value: String) -> Result<(), String> {
    if value.is_empty() || value.len() > 8 * 1024 {
        return Err("credential value must be 1..8192 bytes".into());
    }
    entry(&name)?
        .set_password(&value)
        .map_err(|e| e.to_string())
}

/// Removes the value; removing one that doesn't exist is not an error.
#[tauri::command]
pub fn credential_delete(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_names_outside_the_allow_list() {
        assert!(credential_get("anything-else".into()).is_err());
        assert!(credential_set("../x".into(), "v".into()).is_err());
        assert!(credential_delete("".into()).is_err());
    }

    #[test]
    fn rejects_empty_or_huge_values() {
        assert!(credential_set("account-session".into(), String::new()).is_err());
        assert!(credential_set("account-session".into(), "x".repeat(9000)).is_err());
    }
}
