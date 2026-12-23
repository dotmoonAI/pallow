#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// The test wants to know what happened inside.
macro_rules! note { ($($a:tt)*) => { if cfg!(feature = "driven") { eprintln!("       [{:?}] {}", $crate::started().elapsed(), format!($($a)*)) } } }

mod keys;
mod net;
mod os;
mod update;

use keys::{Act, Keys};
use net::Net;
use os::Spot;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::{Arc, Mutex, OnceLock}, time::{Duration, Instant}};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder}, tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tokio::sync::watch;

/// The pill lives in a window this big, which clicks go straight through.
const PILL: (f64, f64) = (680.0, 200.0);
const SETTINGS: (f64, f64) = (820.0, 620.0);

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
struct Settings {
    key: String,
    /// The microphone's name. Empty means the one the system uses.
    mic: String,
    /// Empty means any.
    language: String,
    words: Vec<String>,
    /// Has seen the introduction.
    met: bool,
}
impl Default for Settings {
    fn default() -> Self { Self { key: "ControlRight".into(), mic: String::new(), language: String::new(), words: vec![], met: false } }
}

struct App {
    net: Arc<Net>,
    settings: Mutex<Settings>,
    file: PathBuf,
    /// Pallow's own text box says itself where its cursor is.
    own: Mutex<Spot>,
    /// What this take is about, once it is known.
    spot: watch::Sender<Option<Spot>>,
    /// Whether this take writes into Pallow's own window.
    home: Mutex<bool>,
    learning: Mutex<Option<tokio::sync::oneshot::Sender<String>>>,
    last: Mutex<String>,
    /// Where the version is that was just brought.
    next: Mutex<Option<PathBuf>>,
}

fn started() -> Instant { static AT: OnceLock<Instant> = OnceLock::new(); *AT.get_or_init(Instant::now) }
type Reply<T> = Result<T, String>;
fn words(e: impl std::fmt::Display) -> String { e.to_string() }

// ---------- the key ----------

fn board() -> &'static Mutex<Keys> {
    static KEYS: OnceLock<Mutex<Keys>> = OnceLock::new();
    KEYS.get_or_init(Mutex::default)
}

/// Every key press on the computer comes by here, and none of them is kept. Says whether to swallow it, and whether to put something in between.
fn pressed(app: &AppHandle, code: &str, down: bool) -> (bool, bool) {
    let did = { let mut keys = board().lock().unwrap(); if down { keys.press(code, Instant::now()) } else { keys.release(code) } };
    if let Some(turn) = did.wait {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(keys::HOLD);
            let act = board().lock().unwrap().held(turn);
            if let Some(act) = act { perform(&app, act) }
        });
    }
    let (swallow, mask) = (did.swallow, did.mask);
    // Whoever asks about a key is waiting for the answer, so everything else happens after it.
    if did.learned.is_some() || did.act.is_some() || !down {
        let (app, code) = (app.clone(), code.to_string());
        let _ = later().send(Box::new(move || react(&app, &code, down, did)));
    }
    (swallow, mask)
}
fn later() -> &'static std::sync::mpsc::Sender<Box<dyn FnOnce() + Send>> {
    static LATER: OnceLock<std::sync::mpsc::Sender<Box<dyn FnOnce() + Send>>> = OnceLock::new();
    LATER.get_or_init(|| {
        let (tell, hear) = std::sync::mpsc::channel::<Box<dyn FnOnce() + Send>>();
        std::thread::spawn(move || for job in hear { job() });
        tell
    })
}
fn react(app: &AppHandle, code: &str, down: bool, did: keys::Did) {
    match did.learned {
        Some(Ok(code)) => { if let Some(tell) = app.state::<App>().learning.lock().unwrap().take() { let _ = tell.send(code); } }
        Some(Err(())) => { let _ = app.emit_to("settings", "wrong-key", ()); }
        None => {}
    }
    // The settings show the key going down.
    if did.act.is_some() || !down && code == board().lock().unwrap().key { let _ = app.emit_to("settings", "key", down); }
    if let Some(act) = did.act { perform(app, act) }
}

fn perform(app: &AppHandle, act: Act) {
    note!("{act:?}");
    let (app, turn) = (app.clone(), board().lock().unwrap().turn());
    tauri::async_runtime::spawn(async move {
        let state = app.state::<App>();
        match act {
            Act::Arm => { let _ = app.emit_to("pill", "arm", ()); state.net.warm().await }
            Act::Disarm => { let _ = app.emit_to("pill", "disarm", ()); }
            Act::Start => begin(&app, turn).await,
            Act::Finish => { os::hush(false); let _ = app.emit_to("pill", "finish", ()); }
            Act::Cancel => { os::hush(false); let _ = app.emit_to("pill", "cancel", ()); }
        }
    });
}

async fn begin(app: &AppHandle, turn: u64) {
    let state = app.state::<App>();
    if !state.net.signed_in().await {
        board().lock().unwrap().stop();
        let _ = app.emit_to("pill", "disarm", ());
        let _ = open_settings(app);
        return;
    }
    state.spot.send_replace(None);
    os::hush(true);
    let settings = state.settings.lock().unwrap().clone();
    let _ = app.emit_to("pill", "start", json!({ "mic": settings.mic, "blends": os::blends(), "take": turn }));
    let _ = app.emit_to("settings", "talking", true);

    let home = app.get_webview_window("settings").is_some_and(|w| w.is_focused().unwrap_or(false));
    *state.home.lock().unwrap() = home;
    if home {
        let spot = state.own.lock().unwrap().clone();
        let _ = put_pill(app, &spot);
        state.spot.send_replace(Some(spot));
        return;
    }
    let (tell, mut hear) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || { let _ = tell.send(os::look()); });
    // Some apps are slow to say where their cursor is. The pill doesn't wait for those, but what is selected still counts.
    let early = tokio::time::timeout(Duration::from_millis(350), &mut hear).await.ok().and_then(|s| s.ok());
    let late = early.is_none();
    let glance = if late { os::glance() } else { None };
    let placed = glance.is_some();
    if late { let _ = put_pill(app, &Spot { caret: glance, ..Spot::default() }); }
    let spot = match early {
        Some(spot) => spot,
        None => tokio::time::timeout(Duration::from_millis(1500), hear).await.ok().and_then(|s| s.ok()).unwrap_or_default(),
    };
    note!("spot: late {late}, caret {}, selected {}, before {:?}, password {}", spot.caret.is_some(), spot.selected.is_some(), spot.before, spot.password);
    if spot.password {
        board().lock().unwrap().stop();
        os::hush(false);
        state.spot.send_replace(Some(Spot::default()));
        let _ = app.emit_to("pill", "cancel", ());
        return;
    }
    // An app that needed a moment the first time gets the pill at its cursor after all.
    if !late || !placed && spot.caret.is_some() { let _ = put_pill(app, &spot); }
    state.spot.send_replace(Some(spot));
}

/// Puts the pill's window over the typing cursor, or at the bottom of the screen the mouse is on, and tells the page where it is.
fn put_pill(app: &AppHandle, spot: &Spot) -> Result<(), Box<dyn std::error::Error>> {
    let window = app.get_webview_window("pill").ok_or("no pill")?;
    let all = window.available_monitors()?;
    let first = window.primary_monitor()?.or(all.first().cloned()).ok_or("no screen")?;
    let on = |x: i32, y: i32| all.iter().find(|m| { let (p, s) = (m.position(), m.size()); x >= p.x && y >= p.y && x < p.x + s.width as i32 && y < p.y + s.height as i32 }).cloned();
    let caret = spot.caret.filter(|c| on(c[0], (c[1] + c[3]) / 2).is_some());
    let at = caret.map(|c| (c[0], (c[1] + c[3]) / 2)).or_else(|| app.cursor_position().ok().map(|p| (p.x as i32, p.y as i32)));
    let screen = at.and_then(|(x, y)| on(x, y)).unwrap_or(first);
    let (scale, area) = (screen.scale_factor(), *screen.work_area());
    let (w, h) = ((PILL.0 * scale) as i32, (PILL.1 * scale) as i32);
    let (left, top, right, bottom) = (area.position.x, area.position.y, area.position.x + area.size.width as i32, area.position.y + area.size.height as i32);
    let gap = (8.0 * scale) as i32;
    let (x, y, tell) = match caret {
        Some(c) => {
            let x = (c[0] - (120.0 * scale) as i32).clamp(left, (right - w).max(left));
            // Above the line you are on. Below it when there is no room.
            let above = c[1] - h - gap >= top - h / 2;
            let y = if above { c[1] - h - gap + (4.0 * scale) as i32 } else { c[3] + gap - (4.0 * scale) as i32 };
            (x, y, json!({ "x": (c[0] - x) as f64 / scale, "above": above, "drop": ((if above { c[1] - y - h } else { y - c[3] }) as f64 / scale) }))
        }
        None => (left + (right - left - w) / 2, bottom - h - (26.0 * scale) as i32, json!({ "x": null, "above": true })),
    };
    let probe = caret.map_or([x + w / 2 - 90, y + h - 50, x + w / 2 + 90, y + h], |c| [c[0] - 40, c[1] - (44.0 * scale) as i32, c[0] + 160, c[3]]);
    let mut tell = tell;
    tell["dark"] = os::dark(probe).unwrap_or(true).into();
    tell["selected"] = spot.selected.is_some().into();
    os::place(&window, x, y, w, h)?;
    window.show()?;
    app.emit_to("pill", "here", tell)?;
    Ok(())
}

/// The page asks for the door as soon as it hears you, and waits here until it is known what is selected.
#[tauri::command]
async fn door(state: State<'_, App>, take: String) -> Reply<Value> {
    let mut spot = state.spot.subscribe();
    let selected = tokio::time::timeout(Duration::from_millis(2500), spot.wait_for(Option::is_some)).await.ok().and_then(|s| s.ok()?.clone()).and_then(|s| s.selected);
    let settings = state.settings.lock().unwrap().clone();
    state.net.ask(&json!({ "take": take, "language": settings.language, "words": settings.words, "selected": selected })).await
}

/// Writes it where the typing cursor is.
#[tauri::command]
async fn insert(app: AppHandle, state: State<'_, App>, text: String) -> Reply<()> {
    let spot = state.spot.borrow().clone().unwrap_or_default();
    let text = if spot.selected.is_none() && sticks(spot.before, &text) { format!(" {text}") } else { text };
    *state.last.lock().unwrap() = text.clone();
    // What you say next comes after this.
    state.spot.send_modify(|spot| if let Some(spot) = spot { spot.before = text.chars().last(); spot.selected = None; });
    if *state.home.lock().unwrap() { return app.emit_to("settings", "type", text).map_err(words) }
    tauri::async_runtime::spawn_blocking(move || os::insert(&text)).await.map_err(words)?.then_some(()).ok_or_else(|| "Copied. Paste it where you want".into())
}

/// Whether this text would run into the letter in front of it. Languages without spaces don't need one.
fn sticks(before: Option<char>, text: &str) -> bool {
    let spaced = |c: char| !matches!(c as u32, 0x0e00..=0x0eff | 0x1000..=0x109f | 0x1780..=0x17ff | 0x3000..=0x9fff | 0xff00..=0xffef);
    let emoji = |c: char| matches!(c as u32, 0x2600..=0x27bf | 0xfe0f | 0x1f000..=0x1ffff);
    before.is_some_and(|c| (c.is_alphanumeric() || emoji(c) || ".,!?;:)]}…%".contains(c)) && spaced(c)) && text.chars().next().is_some_and(|c| c.is_alphanumeric() && spaced(c))
}

/// The page is done with this take, however it went.
#[tauri::command]
fn over(app: AppHandle, take: u64) {
    note!("over {take}");
    if !board().lock().unwrap().over(take) { return }
    os::hush(false);
    let _ = app.emit_to("settings", "talking", false);
}
/// The pill has left the screen.
#[tauri::command]
fn rest(app: AppHandle) { if let Some(window) = app.get_webview_window("pill") { os::park(&window) } }

/// Where there is nothing to blend windows, the window is cut to the shape of the pill.
#[tauri::command]
fn shape(window: WebviewWindow, at: [f64; 4]) { os::cut(&window, at) }

#[tauri::command]
fn level(app: AppHandle, value: f64) { let _ = app.emit_to("settings", "level", value); }

// ---------- the settings ----------

#[tauri::command]
async fn start(state: State<'_, App>) -> Reply<Value> {
    let base = json!({ "settings": *state.settings.lock().unwrap(), "portuguese": os::portuguese(), "autostart": os::autostart::on(), "version": env!("CARGO_PKG_VERSION"), "blocked": os::blocked(), "updated": fresh().lock().unwrap().take().is_some() });
    let mut all = base;
    match state.net.restore().await {
        Ok(user) => all["user"] = json!(user),
        Err(error) => { all["user"] = Value::Null; all["error"] = error.into() }
    }
    Ok(all)
}

#[tauri::command]
async fn left(state: State<'_, App>) -> Reply<Value> { state.net.ask(&json!({})).await }

#[tauri::command]
async fn sign_in(app: AppHandle, state: State<'_, App>, provider: String) -> Reply<net::User> {
    let user = state.net.sign_in(&provider).await?;
    if let Some(window) = app.get_webview_window("settings") { let _ = window.set_focus(); }
    Ok(user)
}

#[tauri::command]
async fn sign_out(state: State<'_, App>) -> Reply<()> { state.net.sign_out().await; Ok(()) }

#[tauri::command]
fn set(state: State<'_, App>, name: String, value: Value) -> Reply<()> {
    if name == "autostart" { return os::autostart::set(value == true) }
    let mut settings = state.settings.lock().unwrap();
    let mut all = serde_json::to_value(&*settings).map_err(words)?;
    *all.get_mut(&name).ok_or("unknown setting")? = value;
    *settings = serde_json::from_value(all).map_err(|_| "That setting can’t be that.")?;
    std::fs::write(&state.file, serde_json::to_vec(&*settings).unwrap_or_default()).map_err(words)
}

/// Waits for the next key that fits, and makes it the one.
#[tauri::command]
async fn learn_key(state: State<'_, App>) -> Reply<String> {
    let (tell, hear) = tokio::sync::oneshot::channel();
    *state.learning.lock().unwrap() = Some(tell);
    board().lock().unwrap().learning = true;
    let code = hear.await.map_err(|_| "never mind")?;
    board().lock().unwrap().key = code.clone();
    os::keep(&code);
    set(state, "key".into(), code.clone().into())?;
    Ok(code)
}
#[tauri::command]
fn forget_learning(state: State<'_, App>) {
    board().lock().unwrap().learning = false;
    state.learning.lock().unwrap().take();
}

/// Pallow's own text box tells where its cursor is.
#[tauri::command]
fn here(window: WebviewWindow, state: State<'_, App>, caret: Option<[f64; 4]>, selected: Option<String>, before: Option<char>) {
    let (Ok(at), Ok(scale)) = (window.inner_position(), window.scale_factor()) else { return };
    let on = |v: f64, from: i32| (v * scale) as i32 + from;
    *state.own.lock().unwrap() = Spot { caret: caret.map(|c| [on(c[0], at.x), on(c[1], at.y), on(c[2], at.x), on(c[3], at.y)]), selected, before, password: false };
}

#[tauri::command]
fn shown(window: WebviewWindow) -> Reply<()> { window.show().and_then(|_| window.set_focus()).map_err(words) }

#[tauri::command]
fn close_settings(app: AppHandle, state: State<'_, App>) {
    forget_learning(state);
    if let Some(window) = app.get_webview_window("settings") { let _ = window.destroy(); }
}

/// Starts or ends a take without the key.
/// The version that is newer than this one, if there is one.
#[tauri::command]
async fn newest() -> Reply<Option<String>> { Ok(update::newer().await?.map(|n| n.version)) }

/// Brings the newest version and puts it where this one is. It runs from the next start on.
#[tauri::command]
async fn renew(app: AppHandle, state: State<'_, App>) -> Reply<bool> {
    let new = update::newer().await?.ok_or("You have the newest")?;
    let file = update::bring(&new, |far| { let _ = app.emit_to("settings", "far", far); }).await?;
    let exe = std::env::current_exe().map_err(words)?;
    update::swap(&exe, &file)?;
    // From now on this one goes by another name, so remember the right one.
    *state.next.lock().unwrap() = Some(exe);
    Ok(true)
}

/// Makes room for the version that was just put in place.
#[tauri::command]
fn reopen(app: AppHandle, state: State<'_, App>) -> Reply<()> {
    let Some(exe) = state.next.lock().unwrap().clone() else { return Ok(()) };
    let spot = app.get_webview_window("settings").and_then(|w| w.outer_position().ok()).map_or((0, 0), |at| (at.x, at.y));
    std::process::Command::new(exe).arg(update::flag(spot)).env("PALLOW_AFTER", std::process::id().to_string()).spawn().map_err(words)?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn talk(app: AppHandle) { let act = board().lock().unwrap().toggle(); perform(&app, act) }

/// Right after an update: where the old window stood. Only the first window wants to know.
fn fresh() -> &'static Mutex<Option<(i32, i32)>> { static AT: OnceLock<Mutex<Option<(i32, i32)>>> = OnceLock::new(); AT.get_or_init(|| Mutex::new(update::spot(std::env::args()))) }

fn open_settings(app: &AppHandle) -> Reply<()> {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.unminimize();
        return window.set_focus().map_err(words);
    }
    let app = app.clone();
    // Windows waits for the page while it makes a window, so this must not happen where the page is served from.
    std::thread::spawn(move || {
        let spot = *fresh().lock().unwrap();
        let made = WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
            .title("Pallow").inner_size(SETTINGS.0, SETTINGS.1).center().visible(false)
            .decorations(false).shadow(true).resizable(false).maximizable(false)
            .background_color(if spot.is_some() { tauri::window::Color(255, 255, 255, 255) } else { tauri::window::Color(0, 0, 0, 255) })
            .additional_browser_args(&browser_args())
            .on_navigation(ours)
            .build();
        // Nought, nought is what a system says that doesn't know.
        if let (Ok(window), Some((x, y))) = (&made, spot.filter(|s| *s != (0, 0))) { let _ = window.set_position(tauri::PhysicalPosition::new(x, y)); }
        if let Ok(window) = made { os::ready(&window); os::round(&window) }
    });
    Ok(())
}

fn ours(url: &tauri::Url) -> bool { url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri" }

fn browser_args() -> String {
    // The pages are only ever our own files, so the microphone needs no browser prompt.
    let mut args = String::from("--autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-background-networking --disable-background-timer-throttling --disable-renderer-backgrounding --renderer-process-limit=1");
    if cfg!(feature = "driven") { args += " --remote-debugging-port=9222 --remote-allow-origins=* --use-fake-device-for-media-stream" }
    args
}

fn tray(app: &tauri::App) -> tauri::Result<()> {
    let pt = os::portuguese();
    let item = |id: &str, en: &str, other: &str| MenuItemBuilder::with_id(id, if pt { other } else { en }).build(app);
    let menu = MenuBuilder::new(app)
        .items(&[&item("open", "Open Pallow", "Abrir o Pallow")?, &item("copy", "Copy the last thing I typed", "Copiar o último texto")?])
        .separator().item(&item("quit", "Quit", "Fechar")?).build()?;
    TrayIconBuilder::with_id("pallow")
        .icon(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip("Pallow").menu(&menu).show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => { let _ = open_settings(app); }
            "copy" => { let text = app.state::<App>().last.lock().unwrap().clone(); if !text.is_empty() { os::copy(&text) } }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| if let TrayIconEvent::Click { button: MouseButton::Left, .. } = event { let _ = open_settings(tray.app_handle()); })
        .build(app)?;
    Ok(())
}

/// Lets the tests on Linux look inside the pages. Windows has this built in. Never in the app we ship.
#[cfg(all(feature = "driven", unix))]
fn driven(app: AppHandle) {
    use std::{io::{Read, Write}, net::TcpListener, sync::mpsc, thread};
    let door = TcpListener::bind("127.0.0.1:9222").expect("the test needs port 9222");
    for mut line in door.incoming().flatten() {
        // The window's name, and the inside of an async function. Back comes what it returned.
        let mut asked = String::new();
        let _ = line.read_to_string(&mut asked);
        let (name, code) = asked.split_once('\n').unwrap_or_default();
        let mut answer = String::from("null");
        if let Some(window) = app.get_webview_window(name) {
            let _ = window.eval(format!("window.said=null;(async()=>{{{code}\n}})().then(v=>{{window.said={{ok:v??null}}}},e=>{{window.said={{error:String(e)}}}})"));
            for _ in 0..400 {
                let (send, hear) = mpsc::channel();
                let _ = window.eval_with_callback("window.said", move |said| { let _ = send.send(said); });
                answer = hear.recv_timeout(Duration::from_secs(3)).unwrap_or_default();
                if answer.starts_with('{') { break }
                thread::sleep(Duration::from_millis(20));
            }
        }
        let _ = line.write_all(answer.as_bytes());
    }
}

fn main() {
    update::clean_up();
    os::prepare();
    let quiet = std::env::args().any(|a| a == "--quiet");
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| { let _ = open_settings(app); }))
        .invoke_handler(tauri::generate_handler![start, left, sign_in, sign_out, set, learn_key, forget_learning, here, shown, close_settings, talk, door, insert, over, rest, shape, level, newest, renew, reopen])
        .setup(move |app| {
            let folder = app.path().app_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            let file = folder.join("settings.json");
            let settings: Settings = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            board().lock().unwrap().key = settings.key.clone();
            os::keep(&settings.key);
            app.manage(App { net: Arc::new(Net::new(folder)), settings: Mutex::new(settings), file, own: Mutex::default(), spot: watch::Sender::new(None), home: Mutex::default(), learning: Mutex::default(), last: Mutex::default(), next: Mutex::default() });

            let pill = WebviewWindowBuilder::new(app, "pill", WebviewUrl::App("pill.html".into()))
                .title("Pallow pill").inner_size(PILL.0, PILL.1).visible(false)
                .transparent(true).decorations(false).shadow(false).resizable(false).maximizable(false)
                .always_on_top(true).skip_taskbar(true).focused(false).focusable(false)
                .additional_browser_args(&browser_args())
                .on_navigation(ours)
                .build()?;
            os::ready(&pill);
            // Only a window that is there can let clicks through.
            pill.show()?;
            let _ = pill.set_ignore_cursor_events(true);
            os::park(&pill);

            #[cfg(all(feature = "driven", unix))]
            { let handle = app.handle().clone(); std::thread::spawn(move || driven(handle)); }
            let handle = app.handle().clone();
            std::thread::spawn(move || os::watch_keys(move |code, down| pressed(&handle, code, down)));
            // Without a place for its icon, opening Pallow again still opens this window.
            if let Err(error) = tray(app) { eprintln!("no tray: {error}") }
            if !quiet { open_settings(app.handle())? }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Pallow could not start")
        // It stays when its window closes.
        .run(|_, event| if let tauri::RunEvent::ExitRequested { api, code: None, .. } = event { api.prevent_exit() });
}

#[cfg(test)]
mod tests {
    use super::sticks;

    #[test]
    fn sentences_dont_stick_together() {
        for (before, text, space) in [(Some('.'), "Then", true), (Some('a'), "b", true), (Some(' '), "Then", false), (None, "Then", false), (Some('('), "Then", false), (Some('a'), ", and", false), (Some('。'), "次", false), (Some('🔥'), "One", true), (Some('\u{fe0f}'), "One", true), (Some('🔥'), "次", false)] {
            assert_eq!(sticks(before, text), space, "{before:?} {text}");
        }
    }
}
