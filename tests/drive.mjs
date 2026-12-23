// Uses the real app the way a person would, with a pretend server.
//   xvfb-run dbus-run-session -- node tests/drive.mjs target/debug/pallow
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { next, seen, server } from './server.mjs';

const app = process.argv[2], PICTURES = process.env.PICTURES || 'tests/pictures', PYTHON = process.env.PYTHON || 'python3';
const wait = ms => new Promise(r => setTimeout(r, ms));
mkdirSync(PICTURES, { recursive: true });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const home = mkdtempSync(join(tmpdir(), 'pallow-')), data = join(home, 'com.dotmoon.pallow'), out = join(home, 'out');
mkdirSync(data);
writeFileSync(join(data, 'session'), 'r');
writeFileSync(join(data, 'settings.json'), JSON.stringify({ met: true, words: ['DotMoon'] }));

const x = (...a) => String(execFileSync('xdotool', a)).trim();
const picture = name => execFileSync('import', ['-window', 'root', `${PICTURES}/${name}.png`]);
const inside = (window, code) => new Promise((yes, no) => {
  const line = connect(9222, '127.0.0.1', () => line.end(`${window}\n${code}`));
  let said = '';
  line.on('data', d => said += d).on('error', no).on('end', () => { try { const a = JSON.parse(said); a?.error ? no(new Error(a.error)) : yes(a?.ok); } catch { no(new Error('no answer: ' + said)); } });
});
const until = async (what, ask, ms = 6000) => { const from = Date.now(); for (;;) { let got; try { got = await ask(); } catch {} if (got) return got; if (Date.now() - from > ms) throw new Error('never happened: ' + what); await wait(40); } };
const holds = () => readFileSync(out, 'utf8').split('\0');
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? '  ok  ' : ' BAD  ', name, ok ? '' : more); if (!ok) bad++; };
let ended = false;
const step = async (name, go) => { if (ended) return; try { await go(); } catch (e) { check(name, false, e.message); picture('bad-' + name.replace(/\W+/g, '-')); x('key', 'Escape'); await wait(800); } };
const film = process.env.FILM && spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-framerate', '30', '-video_size', '1280x800', '-i', process.env.DISPLAY, '-c:v', 'libx264', '-qp', '14', '-preset', 'ultrafast', process.env.FILM], { stdio: ['pipe', 'inherit', 'inherit'] });

const notes = spawn(PYTHON, [resolve('tests/form.py'), out, process.env.LOOK || 'dark'], { stdio: 'inherit' });
await until('the notes', () => x('search', '--name', '^Notes$'), 15000);
const run = spawn(app, ['--quiet'], { env: { ...process.env, XDG_DATA_HOME: home, PALLOW_URL: `http://127.0.0.1:${server.address().port}`, LANG: 'en_US.UTF-8' }, stdio: 'inherit' });
run.on('exit', code => { if (!ended) { ended = true; check('it stayed open', false, `it ended with ${code}`); } });
await until('the app', () => { if (ended) process.exit(1); return inside('pill', 'return document.fonts.status === "loaded" && 1'); }, 20000);
console.log('       the pill has', await inside('pill', 'return [innerWidth, innerHeight].join()'));
const window = x('search', '--name', '^Notes$').split('\n')[0];
x('windowactivate', '--sync', window); await wait(700);
// By its number: by its name, xdotool presses the left one too.
const RIGHT = '105';
const tap = () => x('key', RIGHT), pill = () => inside('pill', `return { o: +document.getElementById('pill').style.opacity || 0, text: document.getElementById('say').innerText.replace(/\\s+/g, ' ').trim(), light: document.body.classList.contains('light'), left: document.getElementById('pill').getBoundingClientRect().left }`);
const clear = async () => { x('key', 'ctrl+a'); x('key', 'BackSpace'); await until('empty', () => holds()[0] === ''); };

await step('a tap starts it and a tap ends it', async () => {
  const from = Date.now(); tap();
  await until('the pill', async () => (await pill()).o > .9);
  console.log('       seen after', Date.now() - from, 'ms');
  await until('words', async () => /tuesday/.test((await pill()).text)); picture('1-listening');
  const end = Date.now(); tap();
  await until('text', () => holds()[0].includes(next.clean));
  console.log('       written', Date.now() - end, 'ms after the tap'); await wait(500);
  check('it wrote the clean words', holds()[0] === next.clean, holds()[0]);
  check('the pill left', (await pill()).o === 0);
  check('white on a dark app', process.env.LOOK === 'light' ? (await pill()).light : !(await pill()).light);
  check('it knows my words', seen.doors[0].words[0] === 'DotMoon');
});
await step('holding works too, and it puts a space', async () => {
  next.raw = 'and tell marcus'; next.clean = 'And tell Marcus.';
  x('keydown', RIGHT); await until('words', async () => /marcus/.test((await pill()).text)); x('keyup', RIGHT);
  await until('text', () => holds()[0].endsWith('And tell Marcus.')); await wait(500);
  check('a space in between', holds()[0].endsWith('3. And tell Marcus.'), holds()[0]);
});
await step('a shortcut is just a shortcut', async () => {
  const doors = seen.doors.length;
  x('keydown', RIGHT); x('key', 'a'); x('keyup', RIGHT); await wait(700);
  check('nothing started', seen.doors.length === doors && (await pill()).o === 0);
});
await step('changing what is selected', async () => {
  next.raw = 'make it shorter'; next.clean = 'Wednesday at 3. Marcus too.';
  tap(); await until('words', async () => /shorter/.test((await pill()).text)); picture('2-changing'); tap();
  await until('text', () => holds()[0] === next.clean); await wait(500);
  check('it sent the selection', /So I think/.test(seen.doors.at(-1).selected ?? ''), JSON.stringify(seen.doors.at(-1)));
});
await step('escape', async () => {
  next.raw = 'never mind this'; const from = Date.now(); tap(); await until('the pill', async () => (await pill()).o > .9); console.log('       seen after', Date.now() - from, 'ms'); await until('words', async () => /never/.test((await pill()).text));
  x('key', 'Escape'); await until('gone', async () => (await pill()).o === 0); await wait(300);
  check('nothing was written', holds()[0] === 'Wednesday at 3. Marcus too.', holds()[0]);
});
await step('a line that breaks', async () => {
  await clear(); Object.assign(next, { raw: 'one two three four five six', clean: 'One, two, three, four, five, six.', trouble: 'busy' });
  const doors = seen.doors.length; tap(); await until('words', async () => /six/.test((await pill()).text), 9000); tap();
  await until('text', () => holds()[0] === next.clean); await wait(500);
  check('the same take twice', seen.doors.length === doors + 2 && seen.doors.at(-1).take === seen.doors.at(-2).take);
});
await step('a long one, in letters from everywhere', async () => {
  await clear(); next.raw = Array(9).fill('então amanhã às nove a gente vê').join(' '); next.clean = 'Então, amanhã às 9 a gente vê. 日本語 “ok” 🌙\nE pronto.';
  tap(); await until('words', async () => (await pill()).text.split(' ').length > 55, 12000); picture('3-long'); tap();
  await until('text', () => holds()[0].includes('pronto.')); await wait(500); check('every letter', holds()[0] === next.clean, JSON.stringify(holds()[0]));
});
await step('trouble says so', async () => {
  next.trouble = 'used up'; tap(); await until('the week', async () => /your week/.test((await pill()).text)); await wait(500); picture('4-used-up');
  await until('gone', async () => (await pill()).o === 0); next.trouble = '';
});
await step('not in passwords', async () => {
  x('key', 'ctrl+Tab'); await wait(400); tap(); await wait(1100);
  check('it kept out', (await pill()).o === 0 && holds()[1] === '', holds()[1]);
  x('key', 'ctrl+Tab'); await wait(300);
});
await step('the window', async () => {
  spawn(app, [], { env: { ...process.env, XDG_DATA_HOME: home }, stdio: 'inherit' });
  await until('the window', () => x('search', '--name', '^Pallow$'), 9000);
  await wait(2600); picture('5-window');
});
ended = true;
console.log(bad ? `${bad} went wrong` : 'All good.');
if (film) { film.stdin.write('q'); await new Promise(r => film.on('close', r)); }
run.kill(); notes.kill(); server.close();
process.exit(bad ? 1 : 0);
