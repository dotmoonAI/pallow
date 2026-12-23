// Uses the real app the way a person would, with a pretend server.
//   xvfb-run dbus-run-session -- node tests/drive.mjs target/debug/pallow
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { next, pad, seen, server } from './server.mjs';

const app = process.argv[2], PICTURES = process.env.PICTURES || 'tests/pictures', PYTHON = process.env.PYTHON || 'python3';
const wait = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(PICTURES, { recursive: true });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const home = mkdtempSync(join(tmpdir(), 'pallow-')), data = join(process.platform === 'win32' ? process.env.APPDATA : home, 'com.dotmoon.pallow'), out = join(home, 'out');
mkdirSync(data, { recursive: true });
// On Windows the saved sign-in is locked by Windows itself, so there the test signs in like anybody else.
if (process.platform !== 'win32') writeFileSync(join(data, 'session'), 'r');
writeFileSync(join(data, 'settings.json'), JSON.stringify({ met: true, words: ['DotMoon'] }));

const win = process.platform === 'win32', by = process.env.LOOK || 'dark';
const x = (...a) => String(execFileSync('xdotool', a)).trim();
// On Windows a small program of our own presses the keys. On Linux the numbers matter: by name, xdotool presses the left Ctrl too.
const hand = win && spawn(resolve('tests/hand.exe'), { stdio: ['pipe', 'pipe', 'inherit'] });
const KEYS = win ? { right: 0xA3, a: 0x41, ctrl: 0xA2, tab: 9, back: 8, escape: 27 } : { right: 105, a: 38, ctrl: 37, tab: 23, back: 22, escape: 'Escape' };
const answers = [];
if (win) { let held = ''; hand.stdout.on('data', d => { held += d; for (let at; (at = held.indexOf('\n')) >= 0; held = held.slice(at + 1)) answers.shift()?.(held.slice(0, at).trim()); }); }
const order = (...a) => new Promise(done => { answers.push(done); hand.stdin.write(a.join(' ') + '\n'); });
const down = k => win ? order('down', KEYS[k]) : x('keydown', String(KEYS[k])), up = k => win ? order('up', KEYS[k]) : x('keyup', String(KEYS[k]));
const press = async (...keys) => { for (const k of keys) await down(k); await wait(20); for (const k of keys.reverse()) await up(k); };
const picture = name => win ? order('picture', resolve(PICTURES, name + '.png')) : execFileSync('import', ['-window', 'root', `${PICTURES}/${name}.png`]);
const pages = {};
/** Runs this in one of Pallow's pages. Windows has a door for that built in, on Linux the test version brings its own. */
const inside = async (window, code) => {
  if (!win) return new Promise((yes, no) => {
    const line = connect(9222, '127.0.0.1', () => line.end(`${window}\n${code}`));
    let said = '';
    line.on('data', d => said += d).on('error', no).on('end', () => { try { const a = JSON.parse(said); a?.error ? no(new Error(a.error)) : yes(a?.ok); } catch { no(new Error('no answer: ' + said)); } });
  });
  if (pages[window]?.socket.readyState !== 1) {
    const tab = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(t => t.url.includes(window + '.html')), socket = new WebSocket(tab.webSocketDebuggerUrl), waiting = new Map();
    await new Promise((yes, no) => { socket.onopen = yes; socket.onerror = no; });
    socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
    pages[window] = { socket, waiting, n: 0 };
  }
  const page = pages[window], id = ++page.n;
  const { result } = await new Promise(yes => { page.waiting.set(id, yes); page.socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{${code}\n})()`, awaitPromise: true, returnByValue: true } })); });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
  return result.result.value;
};
const until = async (what, ask, ms = 6000) => { const from = Date.now(); for (;;) { let got; try { got = await ask(); } catch {} if (got) return got; if (Date.now() - from > ms) throw new Error('never happened: ' + what); await wait(40); } };
const holds = () => by === 'edge' ? pad.text : readFileSync(out, 'utf8').replace(/\r/g, '').split('\0');
let bad = 0, ended = false;
const check = (name, ok, more = '') => { console.log(ok ? '  ok  ' : ' BAD  ', name, ok ? '' : more); if (!ok) bad++; };
const step = async (name, go) => { if (ended) return; try { await go(); } catch (e) { check(name, false, `${e.message}. The pill said: ${heard.slice(-6).join(' | ')}. Doors: ${seen.doors.length}`); await picture(`${by}-bad-${name.replace(/\W+/g, '-')}`); await press('escape'); await wait(800); } };
const film = process.env.FILM && spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-framerate', '30', '-video_size', '1280x800', '-i', process.env.DISPLAY, '-c:v', 'libx264', '-qp', '14', '-preset', 'ultrafast', process.env.FILM], { stdio: ['pipe', 'inherit', 'inherit'] });

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', at = `http://127.0.0.1:${server.address().port}`;
const notes = by === 'edge' ? spawn(edge, [`--app=${at}/notes`, `--user-data-dir=${join(home, 'edge')}`, '--no-first-run', '--window-size=760,460', '--window-position=200,150'])
  : win ? spawn(resolve('tests/form.exe'), [out, by]) : spawn(PYTHON, [resolve('tests/form.py'), out, by], { stdio: 'inherit' });
await until('the notes', () => { holds(); return by !== 'edge' || pad.open; }, 25000);
// Its own copy, because it will put a new version in its place.
const exe = join(home, win ? 'Pallow.exe' : 'Pallow'), UPDATES = 53998; copyFileSync(app, exe);
const env = { ...process.env, PALLOW_URL: at, PALLOW_UPDATES: `http://127.0.0.1:${UPDATES}`, ...(!win && { XDG_DATA_HOME: home, LANG: 'en_US.UTF-8' }) };
const run = spawn(exe, win ? [] : ['--quiet'], { env, stdio: 'inherit' });
run.on('exit', code => { if (!ended) { ended = true; check('it stayed open', false, `it ended with ${code}`); } });
await until('the app', () => { if (ended) process.exit(1); return inside('pill', 'return document.fonts.status === "loaded" && 1'); }, 25000);
if (win) {
  const name = await until('signed in', () => inside('settings', `return (await window.__TAURI__.core.invoke('sign_in', { provider: 'google' })).name`), 30000);
  console.log('       signed in as', name); await wait(1500); await picture(by + '-0-signed-in');
  // It answers from a window that is gone a moment later.
  inside('settings', `setTimeout(() => window.__TAURI__.core.invoke('close_settings'), 50)`).catch(() => {});
  await wait(900);
}
if (win) console.log('       in front:', await order('front', 'Notes')); else x('windowactivate', '--sync', x('search', '--name', '^Notes$').split('\n')[0]);
await wait(700);
if (win) await order('copy', 'mine');
const heard = [];
const tap = () => press('right'), pill = async () => { const p = await inside('pill', `return { o: +document.getElementById('pill').style.opacity || 0, text: document.getElementById('say').innerText.replace(/\\s+/g, ' ').trim(), light: document.body.classList.contains('light'), at: document.body.dataset.at }`); if (p.text !== heard.at(-1)) heard.push(p.text); return p; };
const clear = async () => { await press('ctrl', 'a'); await press('back'); await until('empty', () => holds()[0] === ''); };

await step('a tap starts it and a tap ends it', async () => {
  const from = Date.now(); await tap();
  await until('the pill', async () => (await pill()).o > .9);
  console.log('       seen after', Date.now() - from, 'ms');
  await until('words', async () => /tuesday/.test((await pill()).text)); await picture(by + '-1-listening');
  const end = Date.now(); await tap();
  await until('text', () => holds()[0].includes(next.clean));
  console.log('       written', Date.now() - end, 'ms after the tap'); await wait(500);
  check('it wrote the clean words', holds()[0] === next.clean, holds()[0]);
  check('the pill left', (await pill()).o === 0);
  check('white on dark, black on light', (await pill()).light === (by !== 'dark'));
  check('it sits at the cursor', (await pill()).at !== 'none');
  check('it knows my words', seen.doors[0].words[0] === 'DotMoon');
});
await step('holding works too, and it puts a space', async () => {
  next.raw = 'and tell marcus'; next.clean = 'And tell Marcus.';
  await down('right'); await until('words', async () => /marcus/.test((await pill()).text)); await up('right');
  await until('text', () => holds()[0].endsWith('And tell Marcus.')); await wait(500);
  check('a space in between', holds()[0].endsWith('3. And tell Marcus.'), holds()[0]);
});
await step('the next one while the first is still being written', async () => {
  const was = holds()[0]; next.raw = 'first the bread'; next.clean = 'First the bread.'; await tap(); await until('words', async () => /bread/.test((await pill()).text));
  next.raw = 'then the milk'; next.clean = 'Then the milk.'; await tap(); await wait(60); await tap();
  await until('the second', async () => /milk/.test((await pill()).text)); await tap(); await until('text', () => holds()[0].endsWith('milk.')); await wait(500);
  check('both are there', holds()[0] === was + ' First the bread. Then the milk.', holds()[0]);
});
await step('a shortcut is just a shortcut', async () => {
  const doors = seen.doors.length;
  await down('right'); await press('a'); await up('right'); await wait(700);
  check('nothing started', seen.doors.length === doors && (await pill()).o === 0);
});
if (win) await step('the clipboard', async () => { const has = await order('paste'); check('it has what I copied', has === 'mine', has); });
await step('changing what is selected', async () => {
  next.raw = 'make it shorter'; next.clean = 'Wednesday at 3. Marcus too.';
  await tap(); await until('words', async () => /shorter/.test((await pill()).text)); await picture(by + '-2-changing'); await tap();
  await until('text', () => holds()[0] === next.clean); await wait(500);
  check('it sent the selection', /So I think/.test(seen.doors.at(-1).selected ?? ''), JSON.stringify(seen.doors.at(-1)));
});
await step('escape', async () => {
  next.raw = 'never mind this'; const from = Date.now(); await tap(); await until('the pill', async () => (await pill()).o > .9); console.log('       seen after', Date.now() - from, 'ms'); await until('words', async () => /never/.test((await pill()).text));
  await press('escape'); await until('gone', async () => (await pill()).o === 0); await wait(300);
  check('nothing was written', holds()[0] === 'Wednesday at 3. Marcus too.', holds()[0]);
});
await step('a line that breaks', async () => {
  await clear(); Object.assign(next, { raw: 'one two three four five six', clean: 'One, two, three, four, five, six.', trouble: 'busy' });
  const doors = seen.doors.length; await tap(); await until('words', async () => /six/.test((await pill()).text), 9000); await tap();
  await until('text', () => holds()[0] === next.clean); await wait(500);
  check('the same take twice', seen.doors.length === doors + 2 && seen.doors.at(-1).take === seen.doors.at(-2).take);
});
await step('a long one, in letters from everywhere', async () => {
  await clear(); next.raw = Array(9).fill('então amanhã às nove a gente vê').join(' '); next.clean = 'Então, amanhã às 9 a gente vê. 日本語 “ok” 🌙\nE pronto.';
  await tap(); await until('words', async () => (await pill()).text.split(' ').length > 55, 12000); await picture(by + '-3-long'); await tap();
  await until('text', () => holds()[0].includes('pronto.')); await wait(500); check('every letter', holds()[0] === next.clean, JSON.stringify(holds()[0]));
});
await step('emojis', async () => {
  await clear(); next.raw = 'nice work three fire emojis'; next.clean = 'Nice work, three fire emojis.';
  await tap(); await until('words', async () => /emojis/.test((await pill()).text)); await tap();
  await until('text', () => holds()[0].startsWith('Nice')); await wait(500); check('it became an emoji', holds()[0] === 'Nice work 🔥🔥🔥', holds()[0]);
});
await step('trouble says so', async () => {
  next.trouble = 'used up'; const doors = seen.doors.length; await tap(); await until('the door', () => seen.doors.length > doors); await until('the week', async () => /your week/.test((await pill()).text)); await wait(500); await picture(by + '-4-used-up');
  await until('gone', async () => (await pill()).o === 0); next.trouble = '';
});
await step('a microphone that opens and gives nothing', async () => {
  next.trouble = ''; next.raw = 'can you hear me'; next.clean = 'Can you hear me?';
  // The page holds on to it, or the browser cleans it up and the real microphone is back.
  const deaf = times => inside('pill', `const d = window.kept = navigator.mediaDevices, real = d.real ??= d.getUserMedia.bind(d); let left = ${times}; d.getUserMedia = how => left-- > 0 ? new Promise(() => {}) : real(how); return 1`);
  await deaf(1); await tap(); await until('words after a second try', async () => /hear/.test((await pill()).text)); await tap(); await until('text', () => holds()[0].endsWith('Can you hear me?')); await wait(500);
  await deaf(2); await tap(); await until('it says so', async () => /No microphone/.test((await pill()).text), 12_000); await until('it left', async () => (await pill()).o === 0);
  await deaf(0); check('and it goes on after', true);
});
await step('not in passwords', async () => {
  await press('ctrl', 'tab'); await wait(400); await tap(); await wait(1100); await until('the pill is gone', async () => (await pill()).o === 0);
  check('it kept out', (await pill()).o === 0 && holds()[1] === '', holds()[1]);
  await press('ctrl', 'tab'); await wait(300);
});
await step('the window', async () => {
  spawn(exe, [], { env, stdio: 'inherit' });
  await until('the window', () => inside('settings', 'return document.fonts.status === "loaded" && document.body.textContent.includes("Ctrl")'), 12000);
  await wait(2600); await picture(by + '-5-window');
});
// ---- a new version
const fresh = readFileSync(exe), file = win ? 'Pallow.exe' : 'Pallow';
let list = {}; const shop = createServer((ask, answer) => {
  if (ask.url.endsWith('versions.json')) return answer.end(JSON.stringify(list));
  answer.writeHead(200, { 'content-length': fresh.length }); let sent = 0; const more = () => { if (sent >= fresh.length) return answer.end(); answer.write(fresh.subarray(sent, sent += Math.ceil(fresh.length / 12))); setTimeout(more, 60); }; more();
}).listen(UPDATES);
const sell = (version, sha256 = createHash('sha256').update(fresh).digest('hex')) => { list = { [win ? 'windows' : 'linux']: { version, file, sha256 } }; };
const said = () => inside('settings', `return document.getElementById('version').textContent`), ask = () => inside('settings', `document.getElementById('version').click(); return 1`), news = () => inside('settings', `return document.getElementById('fresh').hidden ? '' : document.getElementById('news').textContent`);
await step('the newest version', async () => {
  sell('0.0.9'); await ask(); await until('it says so', async () => await said() === 'You have the newest'); await until('its number again', async () => await said() !== 'You have the newest');
  sell('9.9.0', '00'); await ask(); await until('a broken one is left alone', async () => (await news()).startsWith('That arrived broken'), 12000); check('nothing changed', readFileSync(exe).equals(fresh)); await until('back home', async () => await said() === 'Get 9.9.0' && !await news()); await wait(1500);
  sell('9.9.0'); ended = true; let closed = false; run.on('exit', () => { closed = true; }); await ask(); await wait(2300); await picture(by + '-6-coming');
  await until('the old one closes', () => closed, 15000); for (const page in pages) delete pages[page];
  await until('the new one says who it is', async () => (await news()).startsWith('This is '), 20000); await wait(700); await picture(by + '-7-fresh');
  await until('and is ready', async () => !await news(), 9000); await wait(1800); await picture(by + '-8-ready');
  await until('the old file is gone', () => !existsSync(exe.replace(/(\.exe)?$/, '.old')));
});
shop.close();
ended = true;
console.log(bad ? `${bad} went wrong` : 'All good.');
if (film) { film.stdin.write('q'); await new Promise(r => film.on('close', r)); }
run.kill(); try { execFileSync(...(win ? ['taskkill', ['/F', '/IM', 'Pallow.exe']] : ['pkill', ['-f', exe]]), { stdio: 'ignore' }); } catch {} notes.kill(); hand?.kill?.(); server.close();
await wait(400); try { rmSync(home, { recursive: true, force: true }); } catch {}
process.exit(bad ? 1 : 0);
