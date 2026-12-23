//! What a key press means. It knows nothing about the system, so it can be tested on its own.
//!
//! Tap the key to start, tap it again when you are done. Holding it works too: then letting go is the end.
//! Used together with another key, it is just that key, and Pallow keeps out of it.

use std::{collections::{HashMap, HashSet}, time::{Duration, Instant}};

/// Held for longer than this, it is not a tap.
pub const HOLD: Duration = Duration::from_millis(280);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Act {
    /// It could be the start, so the microphone can get ready.
    Arm,
    Disarm,
    Start,
    Finish,
    Cancel,
}

#[derive(Debug, Default, PartialEq)]
pub struct Did {
    pub act: Option<Act>,
    /// The app in front must not get to see this one.
    pub swallow: bool,
    /// Alone, Alt and the Windows key open a menu. Something has to come between.
    pub mask: bool,
    /// Ask `held` with this number once `HOLD` has gone by.
    pub wait: Option<u64>,
    /// While choosing a key: the key, or one that won't do.
    pub learned: Option<Result<String, ()>>,
}

#[derive(Default)]
pub struct Keys {
    pub key: String,
    pub learning: bool,
    talking: bool,
    by_hold: bool,
    down: bool,
    alone: bool,
    spent: bool,
    turn: u64,
    others: HashMap<String, Instant>,
    /// Keys whose way up is ours too.
    eaten: HashSet<String>,
}

pub fn modifier(code: &str) -> bool {
    ["Control", "Shift", "Alt", "Meta"].iter().any(|m| code.strip_prefix(m).is_some_and(|side| side == "Left" || side == "Right"))
}

/// Keys that nobody needs for writing.
pub fn fits(code: &str) -> bool {
    modifier(code) || matches!(code, "CapsLock" | "ScrollLock" | "Pause" | "Insert" | "ContextMenu") || code.strip_prefix('F').and_then(|n| n.parse().ok()).is_some_and(|n: u8| (1..=24).contains(&n))
}

impl Keys {
    pub fn press(&mut self, code: &str, now: Instant) -> Did {
        if self.eaten.contains(code) { return Did { swallow: true, ..Did::default() } }
        if self.learning {
            if code == "Escape" { return Did::default() }
            if !fits(code) { return Did { learned: Some(Err(())), ..Did::default() } }
            self.learning = false;
            self.eaten.insert(code.into());
            return Did { learned: Some(Ok(code.into())), swallow: true, ..Did::default() };
        }
        if code != self.key { return self.other(code, now) }
        let swallow = !modifier(code);
        if self.down { return Did { swallow, ..Did::default() } } // it repeats while it is held
        self.down = true;
        if self.talking {
            self.talking = false;
            self.spent = true;
            return Did { act: Some(Act::Finish), swallow, mask: true, ..Did::default() };
        }
        self.spent = false;
        // A key that went up without us noticing doesn't count forever.
        self.others.retain(|_, at| now.duration_since(*at) < Duration::from_secs(4));
        self.alone = self.others.is_empty();
        if !self.alone { return Did { swallow, ..Did::default() } }
        self.turn += 1;
        Did { act: Some(Act::Arm), swallow, wait: Some(self.turn), ..Did::default() }
    }

    fn other(&mut self, code: &str, now: Instant) -> Did {
        self.others.insert(code.into(), now);
        if self.talking {
            if code == "Escape" {
                self.stop();
                self.eaten.insert(code.into());
                return Did { act: Some(Act::Cancel), swallow: true, ..Did::default() };
            }
            // Held together with another key it was a shortcut after all.
            if self.by_hold && self.down { self.stop(); return Did { act: Some(Act::Cancel), ..Did::default() } }
        } else if self.down && self.alone {
            self.alone = false;
            return Did { act: Some(Act::Disarm), ..Did::default() };
        }
        Did::default()
    }

    pub fn release(&mut self, code: &str) -> Did {
        self.others.remove(code);
        if self.eaten.remove(code) { return Did { swallow: true, ..Did::default() } }
        if code != self.key || !self.down { return Did::default() }
        let swallow = !modifier(code);
        self.down = false;
        let act = if self.spent { self.spent = false; None }
            else if self.talking && self.by_hold { self.talking = false; Some(Act::Finish) }
            else if self.alone && !self.talking { self.talking = true; self.by_hold = false; Some(Act::Start) }
            else { None };
        Did { act, swallow, mask: act.is_some(), ..Did::default() }
    }

    /// It has been down for a while. Whether that means talking.
    pub fn held(&mut self, turn: u64) -> Option<Act> {
        if turn != self.turn || !self.down || !self.alone || self.talking || self.spent { return None }
        self.talking = true;
        self.by_hold = true;
        Some(Act::Start)
    }

    /// Which take this is.
    pub fn turn(&self) -> u64 { self.turn }
    /// That take is over. Whether nobody is talking now: you may already be in the next one, and that one goes on.
    pub fn over(&mut self, turn: u64) -> bool {
        if self.talking && turn != self.turn { return false }
        self.talking = false;
        true
    }

    /// It is over for another reason, such as no internet.
    pub fn stop(&mut self) {
        self.talking = false;
        self.spent = self.down;
    }
    /// Started or finished with the mouse.
    pub fn toggle(&mut self) -> Act {
        self.talking = !self.talking;
        self.by_hold = false;
        if self.talking { Act::Start } else { Act::Finish }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(key: &str) -> Keys { Keys { key: key.into(), ..Keys::default() } }
    fn down(k: &mut Keys, code: &str) -> Did { k.press(code, Instant::now()) }

    #[test]
    fn the_end_of_one_is_not_the_end_of_the_next() {
        let mut k = keys("F8");
        down(&mut k, "F8"); k.release("F8");
        let first = k.turn();
        down(&mut k, "F8"); k.release("F8");
        down(&mut k, "F8"); assert_eq!(k.release("F8").act, Some(Act::Start));
        assert!(!k.over(first));
        assert_eq!(down(&mut k, "F8").act, Some(Act::Finish));
        k.release("F8"); down(&mut k, "F8"); k.release("F8");
        assert!(k.over(k.turn()));
        assert_eq!(down(&mut k, "F8").act, Some(Act::Arm));
    }

    #[test]
    fn a_tap_starts_and_a_tap_ends() {
        let mut k = keys("ControlRight");
        let first = down(&mut k, "ControlRight");
        assert_eq!((first.act, first.swallow, first.wait), (Some(Act::Arm), false, Some(1)));
        let up = k.release("ControlRight");
        assert_eq!((up.act, up.mask), (Some(Act::Start), true));
        assert_eq!(k.held(1), None);
        // Typing and clicking while you talk is fine.
        assert_eq!(down(&mut k, "KeyA"), Did::default());
        k.release("KeyA");
        assert_eq!(down(&mut k, "ControlRight").act, Some(Act::Finish));
        assert_eq!(k.release("ControlRight").act, None);
        assert_eq!(down(&mut k, "ControlRight").act, Some(Act::Arm));
    }

    #[test]
    fn holding_ends_when_you_let_go() {
        let mut k = keys("ControlRight");
        let turn = down(&mut k, "ControlRight").wait.unwrap();
        assert_eq!(k.held(turn), Some(Act::Start));
        assert_eq!(down(&mut k, "ControlRight").act, None);
        assert_eq!(k.release("ControlRight").act, Some(Act::Finish));
    }

    #[test]
    fn shortcuts_stay_shortcuts() {
        let mut k = keys("ControlRight");
        let turn = down(&mut k, "ControlRight").wait.unwrap();
        assert_eq!(down(&mut k, "KeyC").act, Some(Act::Disarm));
        assert_eq!(k.held(turn), None);
        k.release("KeyC");
        assert_eq!(k.release("ControlRight").act, None);
        // The other way around: Shift first.
        down(&mut k, "ShiftLeft");
        assert_eq!(down(&mut k, "ControlRight").act, None);
        assert_eq!(k.release("ControlRight").act, None);
        k.release("ShiftLeft");
        // A slow one, that already looked like holding.
        let turn = down(&mut k, "ControlRight").wait.unwrap();
        k.held(turn);
        assert_eq!(down(&mut k, "KeyV"), Did { act: Some(Act::Cancel), ..Did::default() });
        assert_eq!(k.release("ControlRight").act, None);
    }

    #[test]
    fn escape_calls_it_off() {
        let mut k = keys("F8");
        assert!(down(&mut k, "F8").swallow);
        assert_eq!((k.release("F8").act, down(&mut k, "Escape")), (Some(Act::Start), Did { act: Some(Act::Cancel), swallow: true, ..Did::default() }));
        assert!(k.release("Escape").swallow);
        assert_eq!(down(&mut k, "Escape"), Did::default());
    }

    #[test]
    fn learns_a_key() {
        let mut k = keys("ControlRight");
        k.learning = true;
        assert_eq!(down(&mut k, "KeyG").learned, Some(Err(())));
        assert_eq!(down(&mut k, "F8").learned, Some(Ok("F8".into())));
        k.key = "F8".into();
        assert!(k.release("F8").swallow && !k.talking);
        assert_eq!(down(&mut k, "F8").act, Some(Act::Arm));
        for (code, ok) in [("F24", true), ("F25", false), ("AltRight", true), ("KeyA", false), ("ControlMiddle", false), ("Space", false)] { assert_eq!(fits(code), ok, "{code}") }
    }

    #[test]
    fn ending_it_from_outside_leaves_nothing_behind() {
        let mut k = keys("ControlRight");
        let turn = down(&mut k, "ControlRight").wait.unwrap();
        k.held(turn);
        k.stop();
        assert_eq!(k.release("ControlRight").act, None);
        assert_eq!(k.toggle(), Act::Start);
        assert_eq!(k.toggle(), Act::Finish);
    }
}
