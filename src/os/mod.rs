//! Everything that is different on each system. Each file here offers the same names, and the rest of
//! Pallow doesn't know which one it got.

/// Where the text would go.
#[derive(Clone, Debug, Default)]
pub struct Spot {
    /// The typing cursor on the screen: left, top, right, bottom.
    pub caret: Option<[i32; 4]>,
    /// What is selected, if it can be written over.
    pub selected: Option<String>,
    /// The letter in front of it, so that a new sentence doesn't stick to the last one.
    pub before: Option<char>,
    /// Passwords are none of Pallow's business.
    pub password: bool,
}

#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(target_os = "linux", path = "linux.rs")]
mod here;
pub use here::*;

#[cfg(unix)]
pub mod vault;
