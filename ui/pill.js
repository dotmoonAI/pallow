// The pill. It comes out of the typing cursor, shows what it hears, and drops the clean words back in.
import { clamp, each, mix, pause, still, tween } from './motion.js';
import { Mic, Take } from './ear.js';
import { emojis } from './emoji.js';
import { Say } from './say.js';
import { say as t, speak } from './words.js';

const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const $ = id => document.getElementById(id), pill = $('pill'), clip = $('clip'), say = new Say($('say')), bars = [...document.querySelectorAll('.v')];
const phone = window.PHONE;
// On a phone it is made for a thumb, and it waits above the keyboard as the two bars of the logo.
const { HIGH, BARE, IN, END, THICK, GAP, TALL } = phone ? { HIGH: 46, BARE: 60, IN: 50, END: 20, THICK: 5, GAP: 10, TALL: 23 } : { HIGH: 38, BARE: 44, IN: 38, END: 15, THICK: 4, GAP: 8, TALL: 19 };
const MOST = phone ? innerWidth - 20 - IN - END : 430;
let docked = false, pull = [0, 0], touched = '';

let asleep = false, mic, take, phase = 'off', turn = 0, at = { x: null, above: true }, blends = true, chosen = '', loudest = 0, sofar = 0, began = 0;
const now = { on: 0, w: BARE, x: 340, drop: 0, slide: 0, level: 0, heard: 0, shake: 0, lie: 0, logo: 1, dx: 0, dy: 0 }, speed = {};
const spring = (name, to, step, stiff = 260, loose = .72) => {
  if (still.matches) return now[name] = to;
  for (let n = Math.ceil(step / .006), d = step / n; n--;) { speed[name] = (speed[name] ?? 0) + (stiff * (to - now[name]) - 2 * loose * Math.sqrt(stiff) * (speed[name] ?? 0)) * d; now[name] += speed[name] * d; }
};

let stop = null;
function draw(ms, step) {
  const time = ms / 1000, shown = docked || phase !== 'off' && phase !== 'arm', wide = clamp(say.width, 0, MOST);
  spring('on', shown && !now.drop ? 1 : 0, step, 330, .62);
  spring('w', wide > 1 ? IN + wide + END : BARE, step, 300, .8);
  now.w = Math.max(BARE - 6, now.w);
  now.level = mix(now.level, now.heard, 1 - Math.exp(-step * 22));
  now.heard *= Math.exp(-step * 6);
  spring('lie', asleep ? 1 : 0, step, 120, .7);
  spring('slide', Math.max(0, say.width - MOST), step, 160, 1);
  clip.classList.toggle('long', now.slide > 2);
  $('say').style.transform = `translateX(${-now.slide}px)`;

  if (phone) { spring('logo', phase === 'off' || phase === 'arm' ? 1 : 0, step, 200, .75); spring('dx', pull[0], step, 700, .8); spring('dy', pull[1], step, 700, .8); }
  const far = phone ? Math.hypot(now.dx, now.dy) : 0;
  const left = phone ? innerWidth - 10 - now.w + now.dx : at.x == null ? innerWidth / 2 - now.w / 2 : clamp(at.x - 17, 6, innerWidth - 6 - now.w);
  const away = at.above ? 1 : -1, top = (phone ? innerHeight - HIGH - 10 + now.dy : at.above ? innerHeight - HIGH - 6 : 6) + away * now.drop * 26 + away * (1 - now.on) * 12;
  const shake = Math.sin(now.shake * 24) * 7 * (1 - now.shake) * (now.shake > 0 ? 1 : 0), x = left + shake, size = mix(.4, 1, now.on);
  const seen = clamp(now.on * 2.2) * (1 - clamp(now.drop * 1.5)) * (1 - clamp((far - 20) / 90));
  pill.style.width = now.w + 'px';
  pill.style.opacity = seen;
  pill.style.transform = `translate(${x}px,${top}px) scale(${size})`;
  const pin = phone ? now.w - BARE / 2 : 17;
  pill.style.transformOrigin = `${pin}px ${at.above ? '100%' : '0'}`;
  const origin = at.above ? HIGH : 0;
  bars.forEach((bar, i) => {
    const calm = .1 + .05 * Math.sin(time * 2.4 + i * 1.7), voice = now.level * (.5 + .32 * Math.sin(time * (17 + i * 5) + i * 2) + .18 * Math.sin(time * (29 - i * 6)));
    const sway = .4 + .3 * Math.sin(time * 9.5 - i * 1.6), flat = .02;
    now['b' + i] = mix(now['b' + i] ?? 0, phase === 'work' ? sway : phase === 'tell' ? flat : clamp(calm + voice * 1.15), 1 - Math.exp(-step * 26));
    // Out of words for this week, they lie down and sleep.
    const breath = Math.sin(time * 1.6 - i * .5) * .8, dance = mix(5 + TALL * now['b' + i], 13 + breath, now.lie), rest = phone ? now.logo : 0, h = mix(dance, i ? 12 : 21, rest) * size;
    const bx = phone ? x + pin + (mix(mix(20, now.w / 2 - (THICK + GAP) / 2, clamp((BARE + 24 - now.w) / 24)) + i * GAP, 24, now.lie) - pin) * size : x + 17 + (mix(14 + i * 8, 18, now.lie) - 17 + (now.w < BARE + 4 ? 3 : 0)) * size, by = top + origin + (HIGH / 2 + mix(0, i * 7 - 3.5, now.lie) + rest * (i ? 4.5 : 0) - origin) * size;
    bar.style.cssText = `width:${THICK * size}px;height:${h}px;opacity:${seen};transform:translate(${bx}px,${by - h / 2}px) rotate(${now.lie * 90}deg)`;
  });
  if (phone) {
    // Where a finger can find it. It says so only when that changes.
    const w = Math.round((wide > 1 ? IN + wide + END : BARE) / 12) * 12, where = shown ? [innerWidth - 10 - w, innerHeight - HIGH - 10, w, HIGH] : [0, 0, 0, 0];
    if (touched !== String(where)) { touched = String(where); invoke('touch', { at: where }); }
    // Nothing moves, so nothing needs to be drawn.
    if (docked && phase === 'off' && still_(now)) { stop?.(); stop = null; }
  } else if (!blends) invoke('shape', { at: seen > .05 ? [x, top, now.w * size, HIGH * size] : [0, 0, 0, 0] });
  if (!shown && now.on < .01) { stop?.(); stop = null; if (phase === 'off') { for (const el of [pill, ...bars]) el.style.opacity = 0; now.on = now.drop = 0; speed.on = 0; say.clear(); invoke('rest'); } }
}
const still_ = n => Math.abs(1 - n.on) < .002 && Math.abs(n.w - BARE) < .1 && n.logo > .998 && n.drop === 0 && Math.abs(n.dx) + Math.abs(n.dy) < .1 && ['on', 'w', 'logo', 'dx', 'dy', 'lie'].every(k => Math.abs(speed[k] ?? 0) < .05);
const wake = () => { stop ??= each(draw); };

function listenIn(again) {
  if (mic) return;
  loudest = sofar = 0;
  const own = mic = new Mic();
  began = performance.now();
  own.early = [];
  // Sometimes a microphone opens and then gives nothing. It gets a second try, and then you hear about it.
  setTimeout(() => { if (own !== mic || sofar || phase !== 'talk') return; if (again) return tell(t('No microphone')); hang(); listenIn(true); }, 3000);
  own.open(chosen, (sound, loud) => {
    if (own !== mic) return;
    sofar++;
    loudest = Math.max(loudest, loud);
    now.heard = Math.max(now.heard, clamp((loud - .006) * 11));
    if (take) take.hear(sound); else own.early.push(sound);
    if (sofar % 2) invoke('level', { value: now.heard });
    // Forty seconds of nothing at all, or as long as a take can be.
    const secs = (performance.now() - began) / 1000;
    if (phase === 'talk' && (secs > 555 || secs > 40 && !say.list.length)) end();
    if (phase === 'talk' && !say.list.length && sofar > 45 && loudest < .0004) tell(t('Your mic is silent'));
  }).catch(e => { if (own === mic) { mic = null; if (phase === 'talk') tell(t(e?.name === 'NotAllowedError' ? 'The microphone is blocked' : 'No microphone')); else own.failed = e; } });
}
const hang = () => { mic?.close(); mic = null; };

/** Which take this is. Its end must not end the one after it. */
let number = 0;
function begin({ mic: name, blends: can, take: which }) {
  number = which;
  // One that is still being written lands by itself while you say the next one.
  if (phase !== 'work') take?.drop();
  turn++;
  blends = can;
  if (name !== chosen) { chosen = name; hang(); }
  say.clear();
  now.drop = now.shake = now.slide = 0; if (!docked) { now.on = 0; now.w = BARE; } now.level = now.heard = 0;
  phase = 'talk';
  asleep = false; now.lie = 0;
  at = { ...at, hidden: true };
  listenIn();
  const mine = take = new Take(id => invoke('door', { take: id }), { partial: text => { if (mine === take && phase === 'talk') say.set(text); }, failed: why => { if (mine === take && (phase === 'talk' || phase === 'work')) tell(problem(why)); } });
  for (const sound of mic?.early ?? []) take.hear(sound);
  if (mic) mic.early = [];
}
const problem = why => why === 'offline' ? t('You’re offline') : why === 'used up' ? t('That’s your week. Back on Monday') : why === 'signed out' ? t('Sign in again') : t(why);

async function end() {
  if (phase !== 'talk') return;
  const my = turn, own = take;
  phase = 'work';
  const quiet = loudest < .004 && !say.list.length;
  // The last word may still be on its way through the microphone.
  await new Promise(done => setTimeout(done, 90));
  const next = () => my !== turn, land = () => own.gone || invoke('insert', { text }).catch(() => {});
  if (!next()) hang();
  if (quiet) { own.drop(); return next() || tell(t('Didn’t catch that')); }
  let text;
  try { text = await own.end(); } catch { return; }
  if (text == null) return;
  if (!text) return next() || tell(t('Didn’t catch that'));
  text = await emojis(text);
  if (next()) return land();
  say.set(text, true);
  invoke('level', { value: 0 });
  await pause(say.list.length ? 260 : 0);
  if (next()) return land();
  try { if (phone) await invoke('insert', { text }); else invoke('insert', { text }).catch(why => { if (my === turn) tell(t(why)); }); } catch (why) { return my === turn && tell(t(why)); }
  leave(my);
}
/** The words fall into the text, and the pill goes with them. */
async function leave(my) {
  phase = 'fall';
  await tween(260, k => { now.drop = k; }, { ease: k => k * k * (3 - 2 * k), of: now });
  if (my !== turn) return;
  phase = 'off';
  take = null;
  if (docked) { say.clear(); now.w = BARE; now.logo = 1; now.on = now.drop = 0; speed.on = 0; wake(); }
  invoke('over', { take: number });
}
async function tell(text) {
  asleep = text === t('That’s your week. Back on Monday');
  const my = ++turn;
  phase = 'tell';
  hang(); take?.drop(); take = null;
  invoke('over', { take: number });
  say.set(text);
  tween(520, k => { now.shake = k; }, { ease: k => k, of: say });
  await pause(1900);
  if (my === turn) { phase = 'off'; asleep = false; if (docked) say.set(''); wake(); }
}

listen('arm', () => { if (phase === 'off') listenIn(); });
listen('disarm', () => { if (phase !== 'talk') hang(); });
listen('start', ({ payload }) => begin(payload));
// The pill waits for its place. Until then it is already listening.
listen('here', ({ payload }) => { at = payload; document.body.classList.toggle('light', !payload.dark); document.body.dataset.at = at.x ?? 'none'; wake(); });
listen('finish', () => { if (phase === 'talk') end(); });
listen('cancel', () => { if (phase === 'off') return; turn++; hang(); if (take) take.gone = true; take?.drop(); take = null; phase = 'off'; if (docked) say.set(''); wake(); invoke('over', { take: number }); });
listen('speak', ({ payload }) => speak(payload));
if (phone) {
  document.body.style.setProperty('--high', HIGH + 'px'); document.body.style.setProperty('--in', IN + 'px');
  // The keyboard opened, or went away. While you talk it stays, whatever the keyboard does.
  const keyboard = ({ up, dark }) => { docked = up; pull = [0, 0]; if (phase === 'off') document.body.classList.toggle('light', !dark); if (up && now.on < .01) { say.clear(); now.w = BARE; now.logo = 1; } wake(); };
  listen('keyboard', ({ payload }) => keyboard(payload));
  listen('pull', ({ payload }) => { pull = payload; wake(); });
  keyboard(phone);
}
document.fonts.load('500 16px Hanken');
