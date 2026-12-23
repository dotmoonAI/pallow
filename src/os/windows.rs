//! Windows: a keyboard hook, UI Automation, the clipboard.

use super::Spot;
use std::{cell::RefCell, sync::{mpsc, OnceLock}, thread, time::{Duration, Instant}};
use tauri::WebviewWindow;
use windows::{
    core::{w, Interface, HSTRING},
    Win32::{
        Foundation::*,
        Globalization::GetUserDefaultUILanguage,
        Graphics::{Dwm::*, Gdi::*},
        System::{Com::*, DataExchange::*, LibraryLoader::GetModuleHandleW, Memory::*, Ole::*, Threading::*, Variant::VARIANT},
        UI::{Accessibility::*, Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
    },
};

/// Marks the keys Pallow presses itself.
const OURS: usize = 0x5061_6c6c;

// ---------- the key ----------

type Heard = Box<dyn Fn(&str, bool) -> (bool, bool)>;
thread_local! { static HEARD: RefCell<Option<Heard>> = const { RefCell::new(None) }; }

/// Listens to the keyboard for as long as Pallow runs.
pub fn watch_keys(heard: impl Fn(&str, bool) -> (bool, bool) + 'static) {
    HEARD.with(|h| *h.borrow_mut() = Some(Box::new(heard)));
    unsafe {
        // Windows forgets hooks that answer slowly, so this thread does nothing else, and comes first.
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
        let me = GetModuleHandleW(None).map(|m| HINSTANCE(m.0)).ok();
        let mut held = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), me, 0).ok();
        // Windows can drop a hook without a word, after sleep or on a slow day. So it takes a new one now and then.
        SetTimer(None, 0, 15_000, None);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            if message.message == WM_TIMER {
                if let Ok(new) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), me, 0) { if let Some(old) = held.replace(new) { let _ = UnhookWindowsHookEx(old); } }
            }
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

unsafe extern "system" fn hook(code: i32, what: WPARAM, info: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let info = &*(info.0 as *const KBDLLHOOKSTRUCT);
        if info.dwExtraInfo != OURS {
            let down = matches!(what.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
            let name = name(info.vkCode, info.scanCode, info.flags.0 & LLKHF_EXTENDED.0 != 0);
            let (swallow, mask) = HEARD.with(|h| h.borrow().as_ref().map_or((false, false), |heard| heard(&name, down)));
            // A key that means nothing, so that Alt or the Windows key wasn't pressed all alone.
            if mask { send(&[key(VIRTUAL_KEY(0xE8), 0, KEYBD_EVENT_FLAGS(0)), key(VIRTUAL_KEY(0xE8), 0, KEYEVENTF_KEYUP)]); }
            if swallow { return LRESULT(1) }
        }
    }
    CallNextHookEx(None, code, what, info)
}

/// The names browsers use for keys.
fn name(vk: u32, scan: u32, extended: bool) -> String {
    let side = |name: &str, right: bool| format!("{name}{}", if right { "Right" } else { "Left" });
    match VIRTUAL_KEY(vk as u16) {
        VK_LCONTROL => side("Control", false), VK_RCONTROL => side("Control", true), VK_CONTROL => side("Control", extended),
        VK_LMENU => side("Alt", false), VK_RMENU => side("Alt", true), VK_MENU => side("Alt", extended),
        VK_LSHIFT => side("Shift", false), VK_RSHIFT => side("Shift", true), VK_SHIFT => side("Shift", scan == 0x36),
        VK_LWIN => side("Meta", false), VK_RWIN => side("Meta", true),
        VK_CAPITAL => "CapsLock".into(), VK_SCROLL => "ScrollLock".into(), VK_PAUSE => "Pause".into(), VK_INSERT => "Insert".into(), VK_APPS => "ContextMenu".into(), VK_ESCAPE => "Escape".into(),
        v if (VK_F1.0..=VK_F24.0).contains(&v.0) => format!("F{}", v.0 - VK_F1.0 + 1),
        v => format!("Key{}", v.0),
    }
}
pub fn keep(_: &str) {}
pub fn hush(_: bool) {}

fn key(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, dwExtraInfo: OURS, ..Default::default() } } }
}
fn send(inputs: &[INPUT]) -> bool { unsafe { SendInput(inputs, size_of::<INPUT>() as i32) == inputs.len() as u32 } }

// ---------- where the text goes ----------

fn front() -> (HWND, u32, u32) {
    let front = unsafe { GetForegroundWindow() };
    let mut id = 0;
    let thread = unsafe { GetWindowThreadProcessId(front, Some(&mut id)) };
    (front, thread, id)
}

/// Asks where the cursor is. Opening these eyes takes Windows a while, so they open once, when Pallow starts, and stay open.
fn eyes() -> &'static mpsc::Sender<mpsc::Sender<Spot>> {
    static EYES: OnceLock<mpsc::Sender<mpsc::Sender<Spot>>> = OnceLock::new();
    EYES.get_or_init(|| {
        let (ask, asked) = mpsc::channel::<mpsc::Sender<Spot>>();
        thread::spawn(move || unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let eyes: Option<IUIAutomation> = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok();
            // An app that hangs must not keep the next one waiting.
            if let Some(patient) = eyes.as_ref().and_then(|e| e.cast::<IUIAutomation2>().ok()) { let _ = patient.SetConnectionTimeout(1500); let _ = patient.SetTransactionTimeout(1500); }
            let _ = eyes.as_ref().map(|e| e.GetFocusedElement());
            for tell in asked { let _ = tell.send(see(eyes.as_ref())); }
        });
        ask
    })
}
/// Everything about where the text would go. An app seen for the first time can take a second to say it.
pub fn look() -> Spot {
    let (tell, hear) = mpsc::channel();
    let _ = eyes().send(tell);
    hear.recv_timeout(Duration::from_secs(4)).unwrap_or_default()
}
/// Only the cursor, for apps that show it the way Windows always did. This never takes long.
pub fn glance() -> Option<[i32; 4]> {
    unsafe {
        let (front, thread, _) = front();
        let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        if front.is_invalid() || GetGUIThreadInfo(thread, &mut info).is_err() || info.hwndCaret.is_invalid() || info.rcCaret.bottom - info.rcCaret.top <= 3 { return None }
        let (mut a, mut b) = (POINT { x: info.rcCaret.left, y: info.rcCaret.top }, POINT { x: info.rcCaret.right, y: info.rcCaret.bottom });
        (ClientToScreen(info.hwndCaret, &mut a).as_bool() && ClientToScreen(info.hwndCaret, &mut b).as_bool()).then_some([a.x, a.y, b.x, b.y])
    }
}

/// Every app tells it in its own way, so it asks in all of them.
fn see(eyes: Option<&IUIAutomation>) -> Spot {
    unsafe {
        let mut spot = Spot { caret: glance(), ..Spot::default() };
        let (front, thread, _) = front();
        if front.is_invalid() { return spot }
        let mut info = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        let known = GetGUIThreadInfo(thread, &mut info).is_ok();
        // The plain text boxes Windows has always had answer at once.
        if known && plain(info.hwndFocus, &mut spot) && (spot.password || spot.caret.is_some()) { return spot }
        if let Some(item) = eyes.and_then(|e| e.GetFocusedElement().ok()) {
            spot.password = item.CurrentIsPassword().is_ok_and(|p| p.as_bool());
            if spot.password { return spot }
            let kind = item.CurrentControlType().unwrap_or_default();
            let value: Option<IUIAutomationValuePattern> = item.GetCurrentPatternAs(UIA_ValuePatternId).ok();
            let writable = value.map_or(kind == UIA_EditControlTypeId || item.CurrentClassName().is_ok_and(|n| n == "_WwG"), |v| v.CurrentIsReadOnly().is_ok_and(|r| !r.as_bool()));
            if let Ok(text) = item.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId) {
                let picked = text.GetSelection().ok().filter(|all| all.Length().unwrap_or(0) > 0).and_then(|all| all.GetElement(0).ok());
                if writable {
                    spot.selected = picked.as_ref().and_then(|r| r.GetText(20_000).ok()).map(|t| t.to_string()).filter(|t| !t.trim().is_empty());
                }
                if let Some(start) = picked.as_ref().and_then(|r| r.Clone().ok()) {
                    let _ = start.MoveEndpointByRange(TextPatternRangeEndpoint_End, &start, TextPatternRangeEndpoint_Start);
                    if start.MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1).is_ok_and(|n| n != 0) { spot.before = start.GetText(4).ok().and_then(|t| t.to_string().chars().last()) }
                }
                if spot.caret.is_none() {
                    let mut active = Default::default();
                    let range = text.cast::<IUIAutomationTextPattern2>().ok().and_then(|t| t.GetCaretRange(&mut active).ok()).or(picked);
                    spot.caret = range.and_then(|r| caret_of(&r));
                }
            }
            if spot.caret.is_none() { spot.caret = said_caret(if known && !info.hwndFocus.is_invalid() { info.hwndFocus } else { front }) }
            // At least it is somewhere in this box.
            if spot.caret.is_none() && (kind == UIA_EditControlTypeId || kind == UIA_ComboBoxControlTypeId) {
                if let Ok(r) = item.CurrentBoundingRectangle() {
                    let high = r.bottom - r.top;
                    if high > 8 && high < 120 && r.right - r.left > 30 { spot.caret = Some([r.left + 10, r.top + high / 5, r.left + 11, r.bottom - high / 5]) }
                }
            }
        }
        if spot.caret.is_none() { spot.caret = said_caret(if known && !info.hwndFocus.is_invalid() { info.hwndFocus } else { front }) }
        spot
    }
}

/// Reads a plain text box. Says whether it was one.
unsafe fn plain(window: HWND, spot: &mut Spot) -> bool {
    let mut class = [0u16; 128];
    let n = GetClassNameW(window, &mut class).max(0) as usize;
    let class = String::from_utf16_lossy(&class[..n]).to_uppercase();
    if class != "EDIT" && !class.contains(".EDIT.") { return false }
    let style = GetWindowLongW(window, GWL_STYLE);
    if style & ES_PASSWORD != 0 { spot.password = true; return true }
    let ask = |what: u32, a: usize, b: isize| { let mut out = 0; (SendMessageTimeoutW(window, what, WPARAM(a), LPARAM(b), SMTO_ABORTIFHUNG, 300, Some(&mut out)).0 != 0).then_some(out) };
    let (mut from, mut to) = (0u32, 0u32);
    const EM_GETSEL: u32 = 0xB0;
    let Some(size) = ask(WM_GETTEXTLENGTH, 0, 0).filter(|s| *s < 2_000_000) else { return false };
    if ask(EM_GETSEL, &mut from as *mut _ as usize, &mut to as *mut _ as isize).is_none() { return false }
    let mut text = vec![0u16; size + 1];
    let Some(got) = ask(WM_GETTEXT, text.len(), text.as_mut_ptr() as isize) else { return false };
    let (from, to) = ((from as usize).min(got), (to as usize).min(got));
    if style & ES_READONLY == 0 { spot.selected = Some(String::from_utf16_lossy(&text[from.min(to)..to.max(from)]).replace("\r\n", "\n")).filter(|t| !t.trim().is_empty()) }
    spot.before = String::from_utf16_lossy(&text[from.saturating_sub(2)..from]).chars().last();
    true
}

unsafe fn caret_of(range: &IUIAutomationTextRange) -> Option<[i32; 4]> {
    let boxes = |range: &IUIAutomationTextRange| -> Option<[f64; 4]> {
        let all = range.GetBoundingRectangles().ok()?;
        let (from, to) = (SafeArrayGetLBound(all, 1).ok()?, SafeArrayGetUBound(all, 1).ok()?);
        let mut r = [0f64; 4];
        let found = to - from + 1 >= 4 && (0..4).all(|i| SafeArrayGetElement(all, &(to - 3 + i), &mut r[i as usize] as *mut f64 as *mut _).is_ok());
        let _ = SafeArrayDestroy(all);
        (found && r[3] > 3.0).then_some(r)
    };
    if let Some(r) = boxes(range) {
        // A selection has a width, and the cursor is at the end of it.
        let x = (r[0] + r[2]) as i32;
        return Some([x, r[1] as i32, x + 1, (r[1] + r[3]) as i32]);
    }
    // A cursor has no size, but the letter next to it does.
    let letter = range.Clone().ok()?;
    letter.ExpandToEnclosingUnit(TextUnit_Character).ok()?;
    let r = boxes(&letter)?;
    let after = letter.CompareEndpoints(TextPatternRangeEndpoint_Start, range, TextPatternRangeEndpoint_Start).is_ok_and(|c| c < 0);
    let x = (r[0] + if after { r[2] } else { 0.0 }) as i32;
    Some([x, r[1] as i32, x + 1, (r[1] + r[3]) as i32])
}

/// The old way, which browsers still speak.
unsafe fn said_caret(window: HWND) -> Option<[i32; 4]> {
    let mut found = std::ptr::null_mut();
    AccessibleObjectFromWindow(window, OBJID_CARET.0 as u32, &IAccessible::IID, &mut found).ok()?;
    let caret = IAccessible::from_raw(found);
    let (mut x, mut y, mut w, mut h) = (0, 0, 0, 0);
    caret.accLocation(&mut x, &mut y, &mut w, &mut h, &VARIANT::from(0)).ok()?;
    (h > 3 && (x, y) != (0, 0)).then_some([x, y, x + w.max(1), y + h])
}

/// Whether this part of the screen is dark.
pub fn dark(r: [i32; 4]) -> Option<bool> {
    unsafe {
        let screen = GetDC(None);
        let small = CreateCompatibleDC(Some(screen));
        let picture = CreateCompatibleBitmap(screen, 8, 4);
        let old = SelectObject(small, picture.into());
        SetStretchBltMode(small, HALFTONE);
        let worked = StretchBlt(small, 0, 0, 8, 4, Some(screen), r[0], r[1], (r[2] - r[0]).max(1), (r[3] - r[1]).max(1), SRCCOPY).as_bool();
        let light: u32 = (0..32).map(|i| { let c = GetPixel(small, i % 8, i / 8).0; (c & 255) * 3 + (c >> 8 & 255) * 6 + (c >> 16 & 255) }).sum();
        SelectObject(small, old);
        let _ = DeleteObject(picture.into());
        let _ = DeleteDC(small);
        ReleaseDC(None, screen);
        worked.then_some(light / 320 < 128)
    }
}

// ---------- writing ----------

/// Puts the text in through the clipboard, and gives the clipboard back what it had. Where that can't work it types.
/// Pastes the text where the cursor is. Says no when the app in front never took it. Then it stays on the clipboard.
pub fn insert(text: &str) -> bool {
    wait_for_free_hands();
    let (front, _, id) = front();
    let class = { let mut b = [0u16; 64]; let n = unsafe { GetClassNameW(front, &mut b) }; String::from_utf16_lossy(&b[..n.max(0) as usize]) };
    // The git console pastes with another key.
    let mintty = class == "mintty";
    let text = text.replace("\r\n", "\n").replace('\n', "\r\n");
    let before = keep_clipboard();
    // Whoever pastes has to ask this window for the text, so it knows when that has happened.
    let Some(window) = lend(&text) else { write(&text); return true };
    let (hold, press) = if mintty { (VK_SHIFT, VK_INSERT) } else { (VK_CONTROL, VIRTUAL_KEY(b'V' as u16)) };
    let ext = if mintty { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) };
    let paste = || send(&[key(hold, 0, KEYBD_EVENT_FLAGS(0)), key(press, 0, ext), key(press, 0, ext | KEYEVENTF_KEYUP), key(hold, 0, KEYEVENTF_KEYUP)]);
    let started = Instant::now();
    let mut sent = paste();
    let mut taken = pump(900);
    if !taken && self::front().0 == front && unsafe { SendMessageTimeoutW(front, WM_NULL, WPARAM(0), LPARAM(0), SMTO_ABORTIFHUNG, 200, None) }.0 != 0 {
        // The app isn't busy, so the keys got lost on the way.
        sent = paste();
        taken = pump(900);
    }
    note!("paste into {class} ({id}): sent {sent}, taken {taken} after {:?}", started.elapsed());
    if taken {
        // Some apps ask more than once. If someone copied something in the meantime, that is what should be there.
        pump_for(180);
        if unsafe { GetClipboardOwner() }.is_ok_and(|w| w == window) { restore(before) }
    } else { put(&text, false); }
    unsafe { let _ = DestroyWindow(window); }
    taken
}

thread_local! { static LENT: RefCell<(Vec<u8>, bool)> = const { RefCell::new((vec![], false)) }; }
/// Promises the text to the clipboard. Windows asks for it when somebody pastes.
fn lend(text: &str) -> Option<HWND> {
    unsafe extern "system" fn asked(window: HWND, what: u32, a: WPARAM, b: LPARAM) -> LRESULT {
        match what {
            WM_RENDERFORMAT => { LENT.with(|l| { let mut l = l.borrow_mut(); if a.0 as u32 == TEXT { l.1 = give(TEXT, &l.0) } }); LRESULT(0) }
            // It goes away only after the text was taken, or replaced by a copy.
            WM_RENDERALLFORMATS => LRESULT(0),
            _ => DefWindowProcW(window, what, a, b),
        }
    }
    static CLASS: OnceLock<()> = OnceLock::new();
    unsafe {
        let me = GetModuleHandleW(None).map(|m| HINSTANCE(m.0)).ok();
        CLASS.get_or_init(|| { RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(asked), hInstance: me.unwrap_or_default(), lpszClassName: w!("PallowLends"), ..Default::default() }); });
        let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("PallowLends"), None, WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, me, None).ok()?;
        LENT.with(|l| *l.borrow_mut() = (text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect(), false));
        if !(0..12).any(|i| { if i > 0 { thread::sleep(Duration::from_millis(12)) } OpenClipboard(Some(window)).is_ok() }) { let _ = DestroyWindow(window); return None }
        let _ = EmptyClipboard();
        // First the wish that nobody keeps it, then the text.
        for name in [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("CanIncludeInClipboardHistory"), w!("CanUploadToCloudClipboard")] { give(RegisterClipboardFormatW(name), &[0; 4]); }
        // Promising gives nothing back, so only the clipboard itself can say whether it worked.
        let _ = SetClipboardData(TEXT, None);
        let worked = IsClipboardFormatAvailable(TEXT).is_ok();
        let _ = CloseClipboard();
        if worked { Some(window) } else { let _ = DestroyWindow(window); None }
    }
}
/// Answers whoever asks, until the text is taken.
fn pump(ms: u64) -> bool {
    let started = Instant::now();
    while started.elapsed() < Duration::from_millis(ms) { if LENT.with(|l| l.borrow().1) { return true } pump_for(10) }
    LENT.with(|l| l.borrow().1)
}
fn pump_for(ms: u32) {
    let started = Instant::now();
    while started.elapsed() < Duration::from_millis(ms as u64) {
        unsafe {
            MsgWaitForMultipleObjectsEx(None, 8, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
            let mut message = MSG::default();
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&message); }
        }
    }
}

/// Shortcuts still held down would turn the text into something else.
fn wait_for_free_hands() {
    let started = Instant::now();
    let held = || [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN].iter().any(|k| unsafe { GetAsyncKeyState(k.0 as i32) } < 0);
    while held() && started.elapsed() < Duration::from_millis(1200) { thread::sleep(Duration::from_millis(15)) }
}

fn write(text: &str) {
    let inputs: Vec<INPUT> = text.replace('\r', "").encode_utf16().flat_map(|unit| if unit == 10 {
        // In a chat, Enter would send it.
        vec![key(VK_SHIFT, 0, KEYBD_EVENT_FLAGS(0)), key(VK_RETURN, 0, KEYBD_EVENT_FLAGS(0)), key(VK_RETURN, 0, KEYEVENTF_KEYUP), key(VK_SHIFT, 0, KEYEVENTF_KEYUP)]
    } else { vec![key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE), key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)] }).collect();
    for part in inputs.chunks(200) { send(part); }
}

const TEXT: u32 = 13;
fn open() -> bool {
    (0..12).any(|i| { if i > 0 { thread::sleep(Duration::from_millis(12)) } unsafe { OpenClipboard(None) }.is_ok() })
}
unsafe fn give(format: u32, bytes: &[u8]) -> bool {
    let Ok(memory) = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1)) else { return false };
    let to = GlobalLock(memory) as *mut u8;
    if to.is_null() { return false }
    std::ptr::copy_nonoverlapping(bytes.as_ptr(), to, bytes.len());
    let _ = GlobalUnlock(memory);
    SetClipboardData(format, Some(HANDLE(memory.0))).is_ok()
}
/// `passing`: it is only there for a moment, so the clipboard history shouldn't keep it.
fn put(text: &str, passing: bool) -> bool {
    if !open() { return false }
    unsafe {
        let _ = EmptyClipboard();
        let bytes: Vec<u8> = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
        let worked = give(TEXT, &bytes);
        if passing {
            for name in [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("CanIncludeInClipboardHistory"), w!("CanUploadToCloudClipboard")] { give(RegisterClipboardFormatW(name), &[0; 4]); }
        }
        let _ = CloseClipboard();
        worked
    }
}
pub fn copy(text: &str) { put(&text.replace('\n', "\r\n"), false); }

/// Everything on the clipboard that is made of bytes. Pictures come as bytes too, next to a kind that doesn't.
fn keep_clipboard() -> Vec<(u32, Vec<u8>)> {
    let mut kept = vec![];
    if !open() { return kept }
    unsafe {
        let (mut format, mut total) = (0, 0);
        loop {
            format = EnumClipboardFormats(format);
            if format == 0 { break }
            // These are handles to other things: pictures, palettes, metafiles, and what an app keeps for itself.
            if matches!(format, 2 | 3 | 9 | 14 | 0x80 | 0x82 | 0x83 | 0x8E) || (0x200..0x400).contains(&format) { continue }
            let Ok(data) = GetClipboardData(format) else { continue };
            let memory = HGLOBAL(data.0);
            let (size, from) = (GlobalSize(memory), GlobalLock(memory) as *const u8);
            if from.is_null() { continue }
            if total + size < 64_000_000 { total += size; kept.push((format, std::slice::from_raw_parts(from, size).to_vec())) }
            let _ = GlobalUnlock(memory);
        }
        let _ = CloseClipboard();
    }
    kept
}
fn restore(kept: Vec<(u32, Vec<u8>)>) {
    if !open() { return }
    unsafe {
        let _ = EmptyClipboard();
        for (format, bytes) in kept { give(format, &bytes); }
        let _ = CloseClipboard();
    }
}

pub fn shell_open(what: &str) -> Result<(), String> {
    let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(what), None, None, SW_SHOWNORMAL) };
    if result.0 as isize > 32 { Ok(()) } else { Err(format!("The computer couldn’t open {what}")) }
}

// ---------- Pallow's own windows ----------

pub fn prepare() { eyes(); }
pub fn ready(_: &WebviewWindow) {}
pub fn blends() -> bool { true }
pub fn cut(_: &WebviewWindow, _: [f64; 4]) {}
pub fn blocked() -> Option<&'static str> { None }

/// Moves and resizes in one go, so it never shows up halfway.
pub fn place(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) -> Result<(), Box<dyn std::error::Error>> {
    // On top again too: other windows that stay on top may have come since.
    unsafe { SetWindowPos(HWND(window.hwnd()?.0), Some(HWND_TOPMOST), x, y, w, h, SWP_NOACTIVATE)? };
    Ok(())
}
/// Out of sight, but not hidden: a hidden page may not listen.
pub fn park(window: &WebviewWindow) {
    if let Ok(window) = window.hwnd() { let _ = unsafe { SetWindowPos(HWND(window.0), None, -32000, -32000, 0, 0, SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER) }; }
}
pub fn round(window: &WebviewWindow) {
    if let Ok(window) = window.hwnd() {
        let corner = DWMWCP_ROUND;
        let _ = unsafe { DwmSetWindowAttribute(HWND(window.0), DWMWA_WINDOW_CORNER_PREFERENCE, &corner as *const _ as *const _, size_of_val(&corner) as u32) };
    }
}

pub fn portuguese() -> bool { (unsafe { GetUserDefaultUILanguage() }) & 0x3ff == 0x16 }

pub mod autostart {
    use windows::{core::{w, HSTRING}, Win32::{Foundation::ERROR_SUCCESS, System::Registry::*}};

    const PATH: windows::core::PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const NAME: windows::core::PCWSTR = w!("Pallow");

    pub fn on() -> bool {
        unsafe { RegGetValueW(HKEY_CURRENT_USER, PATH, NAME, RRF_RT_REG_SZ, None, None, None) == ERROR_SUCCESS }
    }

    pub fn set(on: bool) -> Result<(), String> {
        let result = unsafe {
            if on {
                let path = std::env::current_exe().map_err(|e| e.to_string())?;
                let value = HSTRING::from(format!("\"{}\" --quiet", path.display()));
                RegSetKeyValueW(HKEY_CURRENT_USER, PATH, NAME, REG_SZ.0, Some(value.as_ptr() as *const _), (value.len() as u32 + 1) * 2)
            } else {
                RegDeleteKeyValueW(HKEY_CURRENT_USER, PATH, NAME)
            }
        };
        if result == ERROR_SUCCESS { Ok(()) } else { Err("The computer didn’t allow that.".into()) }
    }
}

/// Encrypts with the user's Windows account.
pub mod vault {
    use windows::Win32::{Foundation::*, Security::Cryptography::*};

    fn run(data: &[u8], seal: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        unsafe {
            if seal {
                CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            } else {
                CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            }
            let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            LocalFree(Some(HLOCAL(output.pbData as *mut _)));
            Some(out)
        }
    }
    pub fn seal(data: &[u8]) -> Option<Vec<u8>> { run(data, true) }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> { run(data, false) }
}
