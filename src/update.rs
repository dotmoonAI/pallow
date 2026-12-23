//! The update button. New versions come from Pallow's own releases on GitHub, over HTTPS, and have to be exactly the file that was announced.

use crate::net::OFFLINE;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{path::{Path, PathBuf}, time::Duration};

const FROM: &str = "https://github.com/dotmoonAI/pallow/releases/latest/download";
/// Far more than Pallow will ever be. Whatever is bigger isn't Pallow.
const MOST: usize = 200 << 20;

/// Only test builds can look somewhere else.
fn from() -> String { if cfg!(feature = "driven") { std::env::var("PALLOW_UPDATES").unwrap_or(FROM.into()) } else { FROM.into() } }
const KIND: &str = if cfg!(windows) { "windows" } else { "linux" };

fn numbers(version: &str) -> Vec<u32> { version.split('.').map(|n| n.parse().unwrap_or(0)).collect() }

#[derive(Clone, Debug, PartialEq)]
pub struct Newer { pub version: String, pub file: String, pub sha256: String }

/// What is newer than `now` for this computer, if anything is.
fn pick(list: &Value, now: &str) -> Option<Newer> {
    let one = &list[KIND];
    let text = |key: &str| one[key].as_str().map(String::from);
    let found = Newer { version: text("version")?, file: text("file")?, sha256: text("sha256")? };
    // The name goes into an address and nowhere else.
    let plain = found.file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) && found.version.chars().all(|c| c.is_ascii_digit() || c == '.');
    (plain && numbers(&found.version) > numbers(now)).then_some(found)
}

fn http() -> Result<reqwest::Client, String> {
    let made = reqwest::Client::builder().https_only(!cfg!(feature = "driven")).connect_timeout(Duration::from_secs(8)).read_timeout(Duration::from_secs(30)).build();
    made.map_err(|_| OFFLINE.into())
}
async fn get(file: &str) -> Result<reqwest::Response, String> { http()?.get(format!("{}/{file}", from())).send().await.and_then(|r| r.error_for_status()).map_err(|_| OFFLINE.into()) }

pub async fn newer() -> Result<Option<Newer>, String> {
    let list: Value = get("versions.json").await?.json().await.map_err(|_| OFFLINE)?;
    Ok(pick(&list, env!("CARGO_PKG_VERSION")))
}

/// Brings it, telling how far it is from 0 to 1, and makes sure it is the one that was announced.
pub async fn bring(new: &Newer, tell: impl Fn(f64)) -> Result<Vec<u8>, String> {
    let mut answer = get(&new.file).await?;
    let (all, mut file) = (answer.content_length().unwrap_or(0).max(1) as f64, vec![]);
    while let Some(part) = answer.chunk().await.map_err(|_| OFFLINE)? {
        file.extend_from_slice(&part);
        if file.len() > MOST { return Err(BROKEN.into()) }
        tell((file.len() as f64 / all).min(1.0));
    }
    let is: String = Sha256::digest(&file).iter().map(|b| format!("{b:02x}")).collect();
    if is == new.sha256 { Ok(file) } else { Err(BROKEN.into()) }
}
const BROKEN: &str = "That arrived broken, so I left it. Try again.";

fn aside(exe: &Path) -> PathBuf { exe.with_extension("old") }

/// Puts the new app where the old one is. A running app can't be overwritten, but it can be renamed.
pub fn swap(exe: &Path, new: &[u8]) -> Result<(), String> {
    const NO: &str = "I can’t change my own file here. Move me to another folder.";
    let (fresh, old) = (exe.with_extension("new"), aside(exe));
    let _ = std::fs::remove_file(&old);
    std::fs::write(&fresh, new).map_err(|_| NO)?;
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; let _ = std::fs::set_permissions(&fresh, std::fs::Permissions::from_mode(0o755)); }
    if std::fs::rename(exe, &old).is_err() { let _ = std::fs::remove_file(&fresh); return Err(NO.into()) }
    if std::fs::rename(&fresh, exe).is_err() { let _ = std::fs::rename(&old, exe); let _ = std::fs::remove_file(&fresh); return Err(NO.into()) }
    Ok(())
}

/// The new one opens exactly where the old one stood.
const FLAG: &str = "--updated=";
pub fn flag((x, y): (i32, i32)) -> String { format!("{FLAG}{x},{y}") }
pub fn spot(args: impl IntoIterator<Item = String>) -> Option<(i32, i32)> {
    let (x, y) = args.into_iter().find_map(|a| a.strip_prefix(FLAG)?.split_once(',').map(|(x, y)| (x.parse(), y.parse())))?;
    Some((x.ok()?, y.ok()?))
}

/// Right after an update, waits until the old one is gone: only then can its file be deleted, and only then is there room for this one.
pub fn clean_up() {
    let Ok(exe) = std::env::current_exe() else { return };
    let updated = spot(std::env::args()).is_some();
    #[cfg(unix)]
    if let (true, Ok(old)) = (updated, std::env::var("PALLOW_AFTER")) {
        for _ in 0..100 { if std::fs::read_to_string(format!("/proc/{old}/stat")).map_or(true, |s| s.contains(") Z ")) { break } std::thread::sleep(Duration::from_millis(50)) }
    }
    for _ in 0..if updated { 300 } else { 1 } {
        if !aside(&exe).exists() || std::fs::remove_file(aside(&exe)).is_ok() { return }
        if updated { std::thread::sleep(Duration::from_millis(50)) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_goes_forward() {
        let list = |version: &str, file: &str| json!({ KIND: { "version": version, "file": file, "sha256": "aa" } });
        for (version, yes) in [("0.5.2", true), ("0.10.0", true), ("1.0.0", true), ("0.5.1", false), ("0.4.9", false), ("", false), ("soon", false), ("9.<b>", false)] {
            assert_eq!(pick(&list(version, "Pallow.exe"), "0.5.1").is_some(), yes, "{version}");
        }
        assert!(pick(&list("9.0.0", "../../else/where.exe"), "0.5.1").is_none());
        assert!(pick(&json!({}), "0.5.1").is_none() && pick(&json!(null), "0.5.1").is_none());
    }
    #[test]
    fn takes_the_old_ones_place() {
        let folder = std::env::temp_dir().join(format!("pallow-swap-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let exe = folder.join("Pallow.exe");
        std::fs::write(&exe, "one").unwrap();
        for new in ["two", "three"] {
            swap(&exe, new.as_bytes()).unwrap();
            assert_eq!(std::fs::read_to_string(&exe).unwrap(), new);
            assert!(!exe.with_extension("new").exists() && aside(&exe).exists());
        }
        assert!(swap(&folder.join("nowhere/Pallow.exe"), b"x").is_err());
        std::fs::remove_dir_all(&folder).unwrap();
    }
    #[test]
    fn opens_where_it_stood() {
        for at in [(-1200, 40), (0, 0)] { assert_eq!(spot(["Pallow.exe".into(), flag(at)]), Some(at)) }
        for no in ["--updated=1", "--updated=a,b", "--quiet"] { assert_eq!(spot([no.to_string()]), None, "{no}") }
    }
}
