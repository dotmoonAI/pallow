// Uses Pallow on an emulator the way a person would: real touches, a real keyboard, a chat underneath.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { next, seen, server } from '../../tests/server.mjs';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 26, timeout: 60_000 });
const sh = line => String(adb('shell', line)).trim();
const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = 'com.dotmoon.pallow';
mkdirSync('pictures', { recursive: true });
await new Promise(r => server.listen(8123, '0.0.0.0', r));
let n = 0, bad = 0;
const picture = name => writeFileSync(`pictures/${String(++n).padStart(2, '0')}-${name}.png`, adb('exec-out', 'screencap', '-p'));
const check = (name, good, more = '') => { console.log(good ? '  ok  ' : ' BAD  ', name, good ? '' : more); if (!good) bad++; };
async function until(what, ask, ms = 20_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { if ((last = await ask())) return last; } catch (e) { last = e.message; } await wait(120); }
  throw new Error(`never happened: ${what} (${JSON.stringify(last)})`);
}
const step = async (name, go) => { try { await go(); } catch (e) { check(name, false, e.message); try { picture('bad-' + name.replace(/\W+/g, '-')); console.log('       pill:', JSON.stringify(await pill()), 'doors', seen.doors.length); } catch {} next.trouble = ''; } };
/** Looks inside one of the pages, which only the test build allows. */
async function inside(which, code) {
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${sh(`pidof ${APP}`)}`);
  const page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(p => p.url.includes(which + '.html'));
  if (!page) throw new Error('no such page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    await new Promise((r, no) => { setTimeout(no, 5000, new Error('the page doesn’t answer')); socket.onopen = r; socket.onerror = () => no(new Error('the page is gone')); });
    const { result } = await new Promise((r, no) => { setTimeout(no, 5000, new Error('no answer')); socket.onmessage = m => r(JSON.parse(m.data)); socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async()=>{${code}\n})()`, awaitPromise: true, returnByValue: true } })); });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  } finally { socket.close(); }
}
const density = Number(sh('wm density').match(/(\d+)\s*$/)[1]) / 160;
const tapOn = async what => { const [x, y] = await until(what, () => inside('settings', `const e = document.querySelector('${what}'), b = e.getBoundingClientRect(); return b.width ? [b.x + b.width / 2, b.y + b.height / 2] : null`)); sh(`input tap ${Math.round(x * density)} ${Math.round(y * density)}`); };
const front = () => sh('dumpsys activity activities | grep topResumedActivity');
const pill = () => inside('pill', `return { o: +document.getElementById('pill').style.opacity || 0, text: document.getElementById('say').innerText.replace(/\\s+/g, ' ').trim(), light: document.body.classList.contains('light') }`);
/** Where a finger can touch the pill: the smaller of its two windows. */
const hand = () => sh('dumpsys window windows').split(/Window #\d+ /).filter(w => /^Window\{\S+ \S+ Pallow\}/.test(w)).map(w => w.match(/\bframe=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/)?.slice(1).map(Number)).filter(Boolean).sort((a, b) => (a[2] - a[0]) - (b[2] - b[0]))[0];
/** Where to touch it, once it stands still: it moves up when the box gets another line. */
const middle = async () => { let was, since; const [a, b, c, d] = await until('something to touch', () => { const now = hand(); if (!now || String(now) !== String(was)) since = Date.now(); was = now; return now && Date.now() - since > 700 && now; }); return [Math.round(c - 30 * density), Math.round((b + d) / 2)]; };
const tap = async () => sh(`input tap ${(await middle()).join(' ')}`);
const keyboard = () => /mInputShown=true/.test(sh('dumpsys input_method | grep mInputShown'));
const notes = () => String(adb('exec-out', `run-as ${APP} cat files/notes`)).split('\0');
/** An emulator has no microphone, so the page gets one that hums. */
const hum = () => until('the pill’s page', () => inside('pill', `(window.kept = navigator.mediaDevices).getUserMedia = async () => { if (!window.humming) { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination(); g.gain.value = .1; o.connect(g).connect(d); o.start(); window.humming = d.stream; } return window.humming.clone(); }; return 1`));
const take = async (raw, clean, shot) => {
  Object.assign(next, { raw, clean });
  await tap(); await until('words', async () => (await pill()).text.includes(raw.split(' ').at(-1)));
  if (shot) picture(shot);
  await tap();
};
const [W, H] = sh('wm size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
const chat = async () => { sh(`input tap ${W * .4 | 0} ${keyboardTop() - 40 * density | 0}`); };
const keyboardTop = () => { const f = sh('dumpsys window InputMethod').match(/touchable region=SkRegion\(\((\d+),(\d+),/); return f && keyboard() ? Number(f[2]) : H - 24 * density; };

const camera = spawn('adb', ['shell', 'screenrecord --size 540x1200 --bit-rate 4000000 --time-limit 175 /sdcard/film.mp4'], { stdio: 'ignore' });
try {
  sh('settings put secure show_ime_with_hard_keyboard 1');
  sh('cmd uimode night yes');
  sh(`am start -n ${APP}/.MainActivity`);
  await until('the introduction', () => inside('settings', `return document.querySelectorAll('#line .w').length > 5`), 60_000);
  await wait(2600); picture('introduction');
  await tapOn('#skip');
  await until('the door', () => inside('settings', `return !document.getElementById('door').hidden && +document.getElementById('ways').style.opacity > .98`));
  await wait(500); picture('door');
  await tapOn('#google');
  await until('the browser opens', () => seen.authorize, 30_000);
  await wait(5000); picture('browser');
  if (!seen.token) { console.log('       (this emulator’s browser didn’t follow, so the test does it)'); adb('forward', 'tcp:53682', 'tcp:53682'); check('the page after signing in', (await (await fetch('http://127.0.0.1:8123' + seen.authorize)).text()).includes('pallow://back')); }
  await until('signed in', () => inside('settings', `return !document.getElementById('allow').hidden`));
  sh('am start -a android.intent.action.VIEW -d pallow://back');
  await wait(2200); picture('letting-it-in');
  await tapOn('[data-is=micro]');
  await until('Android asks', () => /permission/i.test(front())); await wait(900); picture('android-asks');
  const yes = await until('the button', () => { sh('uiautomator dump /sdcard/now.xml'); return sh('cat /sdcard/now.xml').match(/text="While using the app"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i); });
  sh(`input tap ${(+yes[1] + +yes[3]) / 2 | 0} ${(+yes[2] + +yes[4]) / 2 | 0}`);
  await until('it lights up', () => inside('settings', `return +document.querySelector('[data-is=micro] .w').style.getPropertyValue('--up') > .9`));
  await tapOn('[data-is=keyboard]');
  await until('the settings', () => /settings/i.test(front())); await wait(900); picture('the-switch');
  sh(`settings put secure enabled_accessibility_services ${APP}/${APP}.PallowService`); sh('settings put secure accessibility_enabled 1');
  await until('it comes back by itself', () => /MainActivity/.test(front()));
  await until('the lesson', () => inside('settings', `return !document.getElementById('lesson').hidden`));
  await until('the keyboard', keyboard); await until('the pill', async () => (await pill()).o > .9); await wait(900); picture('lesson');

  await step('the lesson', async () => {
    await hum(); await take('hello there', 'Hello there!', 'lesson-listening');
    await until('it writes', () => inside('settings', `return document.getElementById('first').value === 'Hello there!'`));
    await wait(900); picture('lesson-done');
    await until('the sentence', () => inside('settings', `return !document.getElementById('home').hidden`)); await wait(2600); picture('home');
  });
  sh(`am start -n ${APP}/.NotesActivity`); await wait(2500); await chat();
  await step('it comes with the keyboard', async () => {
    const from = Date.now(); await until('the keyboard', keyboard); await until('the pill', async () => (await pill()).o > .9); console.log('       there', Date.now() - from, 'ms after the keyboard'); await wait(900); picture('chat');
    check('white on dark', !(await pill()).light);
    const [, , , low] = hand(); check('it sits above the keyboard', low <= keyboardTop() && low > keyboardTop() - 140 * density, `${low} ${keyboardTop()}`);
  });
  await step('a tap starts it and a tap ends it', async () => {
    await hum(); await take('uhm lets meet on tuesday no friday', 'Let’s meet on Friday.', 'chat-listening');
    await until('text', () => notes()[0] === 'Let’s meet on Friday.'); await wait(900); picture('chat-written');
    check('the bars are back', (await pill()).o > .9 && (await pill()).text === '', JSON.stringify(await pill()));
    check('nothing was selected', !seen.doors.at(-1).selected);
  });
  await step('a second one gets a space, and emojis work', async () => {
    await take('see you there fire emoji', 'See you there, fire emoji.');
    await until('text', () => notes()[0].length > 25); await wait(300);
    check('it reads well', notes()[0] === 'Let’s meet on Friday. See you there 🔥', notes()[0]);
  });
  await step('holding works too', async () => {
    Object.assign(next, { raw: 'one two', clean: 'One, two.' });
    const [x, y] = await middle(); sh(`input swipe ${x} ${y} ${x} ${y} 3200`);
    await until('text', () => notes()[0].endsWith('One, two.'));
  });
  await step('the next one while the first is still being written', async () => {
    const was = notes()[0]; Object.assign(next, { raw: 'first the bread', clean: 'First the bread.' }); await tap(); await until('words', async () => /bread/.test((await pill()).text));
    const at = (await middle()).join(' '); Object.assign(next, { raw: 'then the milk', clean: 'Then the milk.' }); sh(`input tap ${at}; input tap ${at}`);
    await until('the second', async () => /milk/.test((await pill()).text)); await tap(); await until('both', () => notes()[0] === was + ' First the bread. Then the milk.');
  });
  await step('changing what is selected', async () => {
    sh('input keycombination 113 29'); await wait(500); await take('make it shorter', 'Friday, see you there.');
    await until('text', () => notes()[0] === 'Friday, see you there.'); check('it sent the selection', /meet on Friday/.test(seen.doors.at(-1).selected ?? ''), JSON.stringify(seen.doors.at(-1)));
  });
  await step('on a phone that can’t write like a keyboard', async () => {
    sh(`run-as ${APP} touch files/old`); await take('and bring cake', 'And bring cake.');
    await until('text', () => notes()[0] === 'Friday, see you there. And bring cake.'); sh(`run-as ${APP} rm files/old`);
  });
  await step('no more this week', async () => {
    next.trouble = 'used up'; await tap(); await until('it says so', async () => /your week/.test((await pill()).text)); await wait(500); picture('used-up'); next.trouble = '';
    await until('the bars are back', async () => (await pill()).text === '');
  });
  await step('flung away while it listens', async () => {
    const was = notes()[0]; next.trouble = ''; next.raw = 'never mind'; await tap(); await until('words', async () => /mind/.test((await pill()).text));
    const [x, y] = await middle(); sh(`input swipe ${x} ${y} ${x - 120 * density | 0} ${y} 180`);
    await until('it stops', async () => (await pill()).text === ''); await wait(700); check('nothing was written', notes()[0] === was); check('and it stays', (await pill()).o > .9);
  });
  await step('not in passwords', async () => {
    sh(`input tap ${W * .4 | 0} ${W * .48 | 0}`); await until('it leaves', async () => (await pill()).o === 0 && !hand()?.[0]); await wait(400); picture('password');
    await chat(); await until('it comes back', async () => (await pill()).o > .9);
  });
  await step('flung away', async () => {
    const [x, y] = await middle(); sh(`input swipe ${x} ${y} ${x - 120 * density | 0} ${y} 180`); await until('it is gone', async () => (await pill()).o === 0);
    sh('input keyevent 4'); await until('no keyboard', () => !keyboard()); await wait(900); for (let i = 0; i < 4 && !keyboard(); i++) { if (i) { sh(`input tap ${W * .4 | 0} ${W * .48 | 0}`); await wait(900); } await chat(); await wait(2000); } await until('it comes with the next keyboard', async () => (await pill()).o > .9);
  });
  await step('on a light phone', async () => {
    sh('cmd uimode night no'); await wait(2500); if (!keyboard()) await chat(); await until('black on light', async () => { const p = await pill(); return p.o > .9 && p.light; }); await wait(700); picture('light');
    await hum(); await take('looks good', 'Looks good.', 'light-listening'); await wait(1500);
  });
  await step('it leaves with the keyboard', async () => { sh('input keyevent 4'); await until('no keyboard', () => !keyboard()); await until('no pill', async () => (await pill()).o === 0); await wait(300); picture('no-keyboard'); });
  check('nothing crashed', !/FATAL EXCEPTION[\s\S]{0,300}pallow/.test(String(adb('logcat', '-d', '-b', 'crash'))));
} catch (e) { check('all of it', false, e.message); try { picture('failed'); console.log(front()); } catch {} }
try { sh('pkill -INT screenrecord || true'); await Promise.race([new Promise(r => camera.on('exit', r)), wait(6000)]); await wait(500); adb('pull', '/sdcard/film.mp4', 'pictures/film.mp4'); } catch {}
if (bad) { const log = String(adb('logcat', '-d')); writeFileSync('pictures/log.txt', log); console.log(log.split('\n').filter(l => /AndroidRuntime|FATAL|CONSOLE\((?!0)|ANR in/.test(l)).slice(-40).join('\n')); }
console.log(bad ? `${bad} went wrong` : 'All good.');
process.exit(bad ? 1 : 0);
