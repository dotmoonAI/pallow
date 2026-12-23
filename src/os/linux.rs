//! Linux: raw key events and XTEST on X11, and the accessibility bus. Wayland keeps apps from hearing keys
//! and typing into each other, so there Pallow can't work.

use super::Spot;
use futures_util::StreamExt;
use std::{
    collections::HashMap,
    process::{Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;
use x11rb::{
    connection::Connection as _,
    protocol::{
        shape::{ConnectionExt as _, SK, SO},
        xinput::{ConnectionExt as _, Device, EventMask, KeyEventFlags, XIEventMask},
        xproto::*,
        xtest::ConnectionExt as _,
        Event,
    },
    rust_connection::RustConnection,
    wrapper::ConnectionExt as _,
    CURRENT_TIME, NONE,
};
use zbus::zvariant::{OwnedObjectPath, OwnedValue};

struct X { conn: RustConnection, root: Window, screen: usize }

fn x() -> Option<&'static X> {
    static X: OnceLock<Option<X>> = OnceLock::new();
    X.get_or_init(|| {
        let (conn, screen) = x11rb::connect(None).ok()?;
        let root = conn.setup().roots[screen].root;
        Some(X { conn, root, screen })
    }).as_ref()
}

/// Something that blends see-through windows with what is behind them.
pub fn blends() -> bool {
    let find = |x: &X| {
        let name = format!("_NET_WM_CM_S{}", x.screen);
        let atom = x.conn.intern_atom(false, name.as_bytes()).ok()?.reply().ok()?.atom;
        Some(x.conn.get_selection_owner(atom).ok()?.reply().ok()?.owner != NONE)
    };
    x().and_then(find).unwrap_or(false)
}

fn sync(x: &X) { let _ = x.conn.sync(); }
fn fake(x: &X, kind: u8, detail: u8) { let _ = x.conn.xtest_fake_input(kind, detail, CURRENT_TIME, NONE, 0, 0, 0); }

// ---------- the key ----------

/// Its own typing is not for its own ears.
static TYPING: AtomicBool = AtomicBool::new(false);

/// The keys' numbers, which are the same on every keyboard, and the names browsers use for them.
const CODES: [(u8, &str); 27] = [
    (9, "Escape"), (37, "ControlLeft"), (105, "ControlRight"), (50, "ShiftLeft"), (62, "ShiftRight"), (64, "AltLeft"), (108, "AltRight"), (133, "MetaLeft"), (134, "MetaRight"),
    (66, "CapsLock"), (78, "ScrollLock"), (127, "Pause"), (118, "Insert"), (135, "ContextMenu"),
    (67, "F1"), (68, "F2"), (69, "F3"), (70, "F4"), (71, "F5"), (72, "F6"), (73, "F7"), (74, "F8"), (75, "F9"), (76, "F10"), (95, "F11"), (96, "F12"), (191, "F13"),
];

fn grab(code: u8, on: bool) {
    let Some(x) = x() else { return };
    if on { let _ = x.conn.grab_key(false, x.root, ModMask::ANY, code, GrabMode::ASYNC, GrabMode::ASYNC); } else { let _ = x.conn.ungrab_key(code, x.root, ModMask::ANY); }
    sync(x);
}
/// Takes a key away from the other apps, if they would do something with it.
pub fn keep(name: &str) {
    static KEPT: Mutex<Option<u8>> = Mutex::new(None);
    let mut kept = KEPT.lock().unwrap();
    if let Some(old) = kept.take() { grab(old, false) }
    if !crate::keys::modifier(name) {
        if let Some((code, _)) = CODES.iter().find(|c| c.1 == name) { grab(*code, true); *kept = Some(*code) }
    }
}
/// While you talk, Escape is Pallow's.
pub fn hush(on: bool) { grab(9, on) }

/// Listens to the keyboard for as long as Pallow runs. The keys go to the app in front too, except for the ones it keeps.
pub fn watch_keys(heard: impl Fn(&str, bool) -> (bool, bool)) {
    let listen = || -> Option<()> {
        // A line of its own: this one only ever waits.
        let (conn, screen) = x11rb::connect(None).ok()?;
        let root = conn.setup().roots[screen].root;
        conn.xinput_xi_query_version(2, 2).ok()?.reply().ok()?;
        conn.xinput_xi_select_events(root, &[EventMask { deviceid: Device::ALL_MASTER.into(), mask: vec![XIEventMask::RAW_KEY_PRESS | XIEventMask::RAW_KEY_RELEASE] }]).ok()?;
        conn.flush().ok()?;
        while let Ok(event) = conn.wait_for_event() {
            let (code, down, again) = match event {
                Event::XinputRawKeyPress(e) => (e.detail, true, e.flags.contains(KeyEventFlags::KEY_REPEAT)),
                Event::XinputRawKeyRelease(e) => (e.detail, false, false),
                _ => continue,
            };
            if again || TYPING.load(Ordering::Relaxed) { continue }
            let name = CODES.iter().find(|c| c.0 as u32 == code).map_or_else(|| format!("Key{code}"), |c| c.1.into());
            heard(&name, down);
        }
        None
    };
    listen();
}

// ---------- where the text goes ----------

const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const COMPONENT: &str = "org.a11y.atspi.Component";
const TEXT: &str = "org.a11y.atspi.Text";
/// A frozen app must not freeze Pallow.
const PATIENCE: Duration = Duration::from_millis(300);

type Ref = (String, OwnedObjectPath);
/// The bus the apps describe themselves on, and what had the keyboard last.
static BUS: OnceLock<(tokio::runtime::Handle, zbus::Connection)> = OnceLock::new();
static FOCUS: Mutex<Option<Ref>> = Mutex::new(None);

async fn call<T>(bus: &zbus::Connection, at: &Ref, face: &str, method: &str, body: &(impl serde::Serialize + zbus::zvariant::DynamicType)) -> Option<T>
where T: for<'d> zbus::zvariant::DynamicDeserialize<'d> {
    let asked = bus.call_method(Some(at.0.as_str()), at.1.as_str(), Some(face), method, body);
    let answer = tokio::time::timeout(PATIENCE, asked).await.ok()?.ok()?;
    answer.body().deserialize::<T>().ok()
}

async fn get(bus: &zbus::Connection, at: &Ref, face: &str, name: &str) -> Option<OwnedValue> {
    call(bus, at, "org.freedesktop.DBus.Properties", "Get", &(face, name)).await
}

/// Follows what has the keyboard, for as long as Pallow runs.
fn follow_focus() {
    let Ok(run) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return };
    let handle = run.handle().clone();
    let follow = async {
        let session = zbus::Connection::session().await.ok()?;
        let desk = ("org.a11y.Bus".to_string(), OwnedObjectPath::try_from("/org/a11y/bus").ok()?);
        let address: String = call(&session, &desk, "org.a11y.Bus", "GetAddress", &()).await?;
        let on = zbus::zvariant::Value::from(true);
        let _: Option<()> = call(&session, &desk, "org.freedesktop.DBus.Properties", "Set", &("org.a11y.Status", "IsEnabled", on)).await;
        let bus = zbus::connection::Builder::address(address.as_str()).ok()?.build().await.ok()?;
        let registry = ("org.a11y.atspi.Registry".to_string(), OwnedObjectPath::try_from("/org/a11y/atspi/registry").ok()?);
        let _: Option<()> = call(&bus, &registry, "org.a11y.atspi.Registry", "RegisterEvent", &("object:state-changed:focused",)).await;
        let rule = zbus::MatchRule::builder().msg_type(zbus::message::Type::Signal).interface("org.a11y.atspi.Event.Object").ok()?.member("StateChanged").ok()?.arg(0, "focused").ok()?.build();
        let mut told = zbus::MessageStream::for_match_rule(rule, &bus, Some(64)).await.ok()?;
        let _ = BUS.set((handle, bus));
        while let Some(Ok(message)) = told.next().await {
            let body = message.body();
            let Ok(told) = body.deserialize::<zbus::zvariant::Structure>() else { continue };
            let gained = told.fields().get(1).and_then(|v| i32::try_from(v).ok()) == Some(1);
            let header = message.header();
            if let (true, Some(from), Some(path)) = (gained, header.sender(), header.path()) { *FOCUS.lock().unwrap() = Some((from.to_string(), path.to_owned().into())) }
        }
        Some(())
    };
    run.block_on(follow);
}

// Bits of an accessible thing's state.
const ACTIVE: u32 = 1;
const EDITABLE: u32 = 7;
const FOCUSED: u32 = 12;
async fn state(bus: &zbus::Connection, at: &Ref) -> u32 { call::<Vec<u32>>(bus, at, ACCESSIBLE, "GetState", &()).await.and_then(|s| s.first().copied()).unwrap_or(0) }
fn is(state: u32, bit: u32) -> bool { state >> bit & 1 == 1 }

/// Looks for it in the window in front: it may have had the keyboard since before Pallow was listening.
async fn search(bus: &zbus::Connection) -> Option<Ref> {
    let within = |at: Ref| async move { call::<Vec<Ref>>(bus, &at, ACCESSIBLE, "GetChildren", &()).await.unwrap_or_default() };
    let desk = ("org.a11y.atspi.Registry".to_string(), OwnedObjectPath::try_from("/org/a11y/atspi/accessible/root").ok()?);
    let apps = futures_util::future::join_all(within(desk).await.into_iter().map(within)).await;
    let mut front = vec![];
    for window in apps.into_iter().flatten() { if is(state(bus, &window).await, ACTIVE) { front.push(window) } }
    // All of a level at once. A web page can go very deep, so not forever.
    let mut seen = 0;
    while !front.is_empty() && seen < 1500 {
        seen += front.len();
        let states = futures_util::future::join_all(front.iter().map(|at| state(bus, at))).await;
        if let Some(i) = states.iter().position(|s| is(*s, FOCUSED) && is(*s, EDITABLE)) { return Some(front.swap_remove(i)) }
        front = futures_util::future::join_all(front.into_iter().map(within)).await.into_iter().flatten().collect();
    }
    None
}

/// There is no quicker way here.
pub fn glance() -> Option<[i32; 4]> { None }

/// Finds the typing cursor in the thing that has the keyboard.
pub fn look() -> Spot {
    let Some((run, bus)) = BUS.get() else { return Spot::default() };
    run.block_on(async {
        let mut spot = Spot::default();
        let known = FOCUS.lock().unwrap().clone();
        let mut now = 0;
        if let Some(at) = &known { now = state(bus, at).await }
        let at = if is(now, FOCUSED) { known } else { search(bus).await };
        let Some(at) = at else { return spot };
        *FOCUS.lock().unwrap() = Some(at.clone());
        if !is(now, FOCUSED) { now = state(bus, &at).await }
        spot.password = call::<u32>(bus, &at, ACCESSIBLE, "GetRole", &()).await == Some(40);
        if spot.password || !is(now, EDITABLE) { return spot }
        let offset = get(bus, &at, TEXT, "CaretOffset").await.and_then(|v| i32::try_from(v).ok()).unwrap_or(0);
        if offset > 0 { spot.before = call::<String>(bus, &at, TEXT, "GetText", &(offset - 1, offset)).await.and_then(|t| t.chars().last()) }
        // At the end there is no letter, so it asks for the one before.
        for (letter, after) in [(offset, false), (offset - 1, true)] {
            let Some((x, y, w, h)) = call::<(i32, i32, i32, i32)>(bus, &at, TEXT, "GetCharacterExtents", &(letter, 0u32)).await else { continue };
            if letter >= 0 && h > 3 && (x, y) != (0, 0) { let x = if after { x + w } else { x }; spot.caret = Some([x, y, x + 1, y + h]); break }
        }
        if spot.caret.is_none() {
            if let Some(((x, y, w, h),)) = call::<((i32, i32, i32, i32),)>(bus, &at, COMPONENT, "GetExtents", &(0u32,)).await {
                if h > 8 && h < 120 && w > 30 { spot.caret = Some([x + 10, y + h / 5, x + 11, y + h - h / 5]) }
            }
        }
        if call::<i32>(bus, &at, TEXT, "GetNSelections", &()).await.unwrap_or(0) > 0 {
            if let Some((from, to)) = call::<(i32, i32)>(bus, &at, TEXT, "GetSelection", &(0i32,)).await {
                if to > from { spot.selected = call::<String>(bus, &at, TEXT, "GetText", &(from, to.min(from + 20_000))).await.filter(|t| !t.trim().is_empty()) }
            }
        }
        spot
    })
}

/// Whether this part of the screen is dark.
pub fn dark(r: [i32; 4]) -> Option<bool> {
    let x = x()?;
    let size = x.conn.get_geometry(x.root).ok()?.reply().ok()?;
    let (left, top) = (r[0].clamp(0, size.width as i32 - 2), r[1].clamp(0, size.height as i32 - 2));
    let (w, h) = ((r[2].min(size.width as i32) - left).max(1), (r[3].min(size.height as i32) - top).max(1));
    let picture = x.conn.get_image(ImageFormat::Z_PIXMAP, x.root, left as i16, top as i16, w as u16, h as u16, !0).ok()?.reply().ok()?;
    let light: u64 = picture.data.chunks_exact(4).map(|p| (p[0] as u64 + p[1] as u64 * 6 + p[2] as u64 * 3) / 10).sum();
    Some(light / (picture.data.len() as u64 / 4).max(1) < 128)
}

// ---------- writing ----------

pub fn insert(text: &str) -> bool {
    let Some(x) = x() else { copy(text); return false };
    // Shortcuts still held down would turn the text into something else.
    let started = Instant::now();
    let held = || x.conn.query_pointer(x.root).ok().and_then(|c| c.reply().ok()).is_some_and(|p| u16::from(p.mask) & 0b0100_1101 != 0);
    while held() && started.elapsed() < Duration::from_millis(1200) { thread::sleep(Duration::from_millis(15)) }
    TYPING.store(true, Ordering::Relaxed);
    write(x, text);
    thread::sleep(Duration::from_millis(40));
    TYPING.store(false, Ordering::Relaxed);
    true
}
pub fn copy(text: &str) {
    let text = text.to_string();
    gtk::glib::MainContext::default().invoke(move || gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).set_text(&text));
}

/// The keys as they are laid out now: for each key, its symbols.
struct Layout { first: u8, wide: usize, symbols: Vec<u32> }

impl Layout {
    fn read(x: &X) -> Option<Self> {
        let (first, last) = (x.conn.setup().min_keycode, x.conn.setup().max_keycode);
        let map = x.conn.get_keyboard_mapping(first, last - first + 1).ok()?.reply().ok()?;
        Some(Self { first, wide: map.keysyms_per_keycode as usize, symbols: map.keysyms })
    }

    /// The key that makes a symbol, and whether it needs Shift. `group` is the layout in use.
    fn find(&self, symbol: u32, group: usize) -> Option<(u8, bool)> {
        (0..2usize).find_map(|level| {
            let column = group * 2 + level;
            if column >= self.wide { return None }
            self.symbols.chunks(self.wide).position(|k| k[column] == symbol).map(|i| (self.first + i as u8, level == 1))
        })
    }

    /// Keys nobody uses, to lend to letters this keyboard doesn't have.
    fn spare(&self) -> Vec<u8> {
        self.symbols.chunks(self.wide).enumerate().filter(|(_, k)| k.iter().all(|s| *s == 0)).map(|(i, _)| self.first + i as u8).collect()
    }
}

fn symbol(c: char) -> u32 {
    match c {
        '\n' => 10,
        '\t' => 0xff09,
        ' '..='~' | '\u{a0}'..='\u{ff}' => c as u32,
        _ => 0x0100_0000 | c as u32,
    }
}

fn group(x: &X) -> usize {
    x.conn.query_pointer(x.root).ok().and_then(|c| c.reply().ok()).map_or(0, |p| (u16::from(p.mask) >> 13 & 3) as usize)
}

fn strike(x: &X, key: u8, shift: Option<u8>) {
    if let Some(s) = shift { fake(x, KEY_PRESS_EVENT, s) }
    fake(x, KEY_PRESS_EVENT, key);
    fake(x, KEY_RELEASE_EVENT, key);
    if let Some(s) = shift { fake(x, KEY_RELEASE_EVENT, s) }
}

fn write(x: &X, text: &str) {
    let Some(layout) = Layout::read(x) else { return };
    let (group, shift) = (group(x), layout.find(0xffe1, 0).map(|k| k.0));
    let (spare, wide) = (layout.spare(), layout.wide as u8);
    let mut lent: HashMap<u32, u8> = HashMap::new();
    let letters: Vec<u32> = text.replace('\r', "").chars().map(symbol).collect();
    for (i, s) in letters.iter().enumerate() {
        // In a chat, Enter alone would send it.
        if *s == 10 { if let Some((enter, _)) = layout.find(0xff0d, 0) { strike(x, enter, shift) } continue }
        if let Some((key, up)) = layout.find(*s, group) {
            strike(x, key, shift.filter(|_| up));
        } else if !spare.is_empty() {
            if !lent.contains_key(s) {
                // Lend keys to as many of the coming letters as fit, all at once.
                let _ = x.conn.sync();
                thread::sleep(Duration::from_millis(if lent.is_empty() { 0 } else { 60 }));
                lent.clear();
                for later in &letters[i..] {
                    if lent.len() < spare.len().min(24) && *later != 10 && layout.find(*later, group).is_none() && !lent.contains_key(later) {
                        let key = spare[lent.len()];
                        let _ = x.conn.change_keyboard_mapping(1, key, wide, &vec![*later; wide as usize]);
                        lent.insert(*later, key);
                    }
                }
                sync(x);
                thread::sleep(Duration::from_millis(60)); // apps need a moment to learn the new keys
            }
            strike(x, lent[s], None);
        }
        if i % 40 == 39 { sync(x); thread::sleep(Duration::from_millis(4)) }
    }
    sync(x);
    if !lent.is_empty() {
        thread::sleep(Duration::from_millis(120));
        for key in spare.iter().take(24) {
            let _ = x.conn.change_keyboard_mapping(1, *key, wide, &vec![0; wide as usize]);
        }
        sync(x);
    }
}

/// Starts something outside of Pallow, without the settings that are only for Pallow.
fn start(program: &str, args: &[String]) -> bool {
    let mut run = Command::new(program);
    run.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    std::os::unix::process::CommandExt::process_group(&mut run, 0);
    run.env_remove("GDK_BACKEND").env_remove("WEBKIT_DISABLE_DMABUF_RENDERER");
    if let Some(folder) = std::env::var("APPDIR").ok().filter(|f| !f.is_empty()) {
        // The one-file edition brings its own libraries. Other apps must keep theirs.
        for (name, value) in std::env::vars().filter(|(_, v)| v.contains(&folder)) {
            let rest: Vec<&str> = value.split(':').filter(|p| !p.is_empty() && !p.contains(&folder)).collect();
            if rest.is_empty() { run.env_remove(name) } else { run.env(name, rest.join(":")) };
        }
    }
    let Ok(mut child) = run.spawn() else { return false };
    thread::spawn(move || { let _ = child.wait(); });
    true
}

pub fn shell_open(what: &str) -> Result<(), String> {
    if start("xdg-open", &[what.into()]) || start("gio", &["open".into(), what.into()]) { Ok(()) } else { Err(format!("The computer couldn’t open {what}")) }
}

/// Every folder that lists apps, the user's own first.

// ---------- Pallow's own windows ----------

/// Before anything else starts.
pub fn prepare() {
    // Only an X11 window may choose its place on the screen. On Wayland, X11 windows still work.
    if std::env::var_os("DISPLAY").is_some() { std::env::set_var("GDK_BACKEND", "x11") }
    // WebKit's faster path draws an empty window with NVIDIA's own driver, and where nothing blends windows.
    if std::path::Path::new("/proc/driver/nvidia/version").exists() || !blends() { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") }
    thread::spawn(follow_focus);
}

pub fn place(window: &WebviewWindow, x: i32, y: i32, _: i32, _: i32) -> Result<(), Box<dyn std::error::Error>> {
    if blends() { outline(window, None) }
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    Ok(())
}
/// Out of sight, but not hidden: a hidden page may not listen. A window with no outline can't be seen.
pub fn park(window: &WebviewWindow) { outline(window, Some(vec![])) }
/// Without something that blends windows, the see-through parts would be black.
pub fn cut(window: &WebviewWindow, at: [f64; 4]) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let [x, y, w, h] = at.map(|v| v * scale);
    let round = h / 2.0;
    outline(window, Some((0..h.ceil().max(0.0) as i32).map(|row| {
        let off = (row as f64 + 0.5 - round).abs();
        let inset = round - (round * round - off * off).max(0.0).sqrt();
        Rectangle { x: (x + inset).round() as i16, y: (y as i32 + row) as i16, width: (w - 2.0 * inset).round().max(0.0) as u16, height: 1 }
    }).collect()))
}
fn outline(window: &WebviewWindow, rows: Option<Vec<Rectangle>>) {
    let (Some(x), Some(own)) = (x(), number(window)) else { return };
    let _ = match rows {
        None => x.conn.shape_mask(SO::SET, SK::BOUNDING, own, 0, 0, NONE),
        Some(rows) => x.conn.shape_rectangles(SO::SET, SK::BOUNDING, ClipOrdering::UNSORTED, own, 0, 0, &rows),
    };
    let _ = x.conn.flush();
}
pub fn round(_: &WebviewWindow) {}
/// The number X knows Pallow's window by.
fn number(window: &WebviewWindow) -> Option<Window> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    match window.window_handle().ok()?.as_raw() { RawWindowHandle::Xlib(w) => Some(w.window as Window), _ => None }
}

pub fn ready(window: &WebviewWindow) {
    let _ = window.with_webview(|view| {
        use webkit2gtk::{PermissionRequestExt, SettingsExt, WebViewExt};
        let view = view.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
            settings.set_media_playback_requires_user_gesture(false);
            if cfg!(feature = "driven") { settings.set_enable_mock_capture_devices(true) }
        }
        // The page is only ever our own files, so the microphone needs no browser prompt.
        view.connect_permission_request(|_, ask| { ask.allow(); true });
    });
}

/// Why Pallow can't work here, if it can't.
pub fn blocked() -> Option<&'static str> {
    let wayland = std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland") || std::env::var_os("WAYLAND_DISPLAY").is_some();
    wayland.then_some("Wayland doesn’t let apps type for you. Pick Xorg when you sign in to your computer.")
}

fn language() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().filter_map(|n| std::env::var(n).ok()).find(|v| !v.is_empty()).unwrap_or_default().split('.').next().unwrap_or("").to_string()
}

pub fn portuguese() -> bool { language().to_lowercase().starts_with("pt") }

pub mod autostart {
    use std::path::PathBuf;

    fn file() -> Option<PathBuf> {
        let set = std::env::var("XDG_CONFIG_HOME").ok().filter(|v| !v.is_empty()).map(PathBuf::from);
        Some(set.or_else(|| Some(PathBuf::from(std::env::var("HOME").ok()?).join(".config")))?.join("autostart/pallow.desktop"))
    }

    pub fn on() -> bool { file().is_some_and(|f| f.exists()) }

    pub fn set(on: bool) -> Result<(), String> {
        let file = file().ok_or("The computer didn’t allow that.")?;
        let done = if on {
            // the one-file edition runs from a temporary folder, and says where it really is
            let me = std::env::var("APPIMAGE").map(PathBuf::from).or_else(|_| std::env::current_exe()).map_err(|e| e.to_string())?;
            std::fs::create_dir_all(file.parent().expect("it has a folder"))
                .and_then(|_| std::fs::write(&file, format!("[Desktop Entry]\nType=Application\nName=Pallow\nExec=\"{}\" --quiet\nTerminal=false\n", me.display())))
        } else if file.exists() { std::fs::remove_file(&file) } else { Ok(()) };
        done.map_err(|_| "The computer didn’t allow that.".into())
    }
}
