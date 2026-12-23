// The pill. It comes out of the typing cursor, shows what it hears, and drops the clean words back in.
import { clamp, each, mix, pause, still, tween } from './motion.js';
import { Mic, Take } from './ear.js';
import { emojis } from './emoji.js';
import { Say } from './say.js';
import { say as t, speak } from './words.js';

const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const $ = id => document.getElementById(id), pill = $('pill'), clip = $('clip'), say = new Say($('say')), bars = [...document.querySelectorAll('.v')];
const HIGH = 38, MOST = 430, BARE = 44;

let asleep = false, mic, take, phase = 'off', turn = 0, at = { x: null, above: true }, blends = true, chosen = '', loudest = 0, sofar = 0, began = 0;
const now = { on: 0, w: BARE, x: 340, drop: 0, slide: 0, level: 0, heard: 0, shake: 0, lie: 0 }, speed = {};
const spring = (name, to, step, stiff = 260, loose = .72) => {
  if (still.matches) return now[name] = to;
  for (let n = Math.ceil(step / .006), d = step / n; n--;) { speed[name] = (speed[name] ?? 0) + (stiff * (to - now[name]) - 2 * loose * Math.sqrt(stiff) * (speed[name] ?? 0)) * d; now[name] += speed[name] * d; }
};

let stop = null;
function draw(ms, step) {
  const time = ms / 1000, shown = phase !== 'off' && phase !== 'arm', wide = clamp(say.width, 0, MOST);
  spring('on', shown && !now.drop ? 1 : 0, step, 330, .62);
  spring('w', wide > 1 ? 38 + wide + 15 : BARE, step, 300, .8);
  now.w = Math.max(BARE - 6, now.w);
  now.level = mix(now.level, now.heard, 1 - Math.exp(-step * 22));
  now.heard *= Math.exp(-step * 6);
  spring('lie', asleep ? 1 : 0, step, 120, .7);
  spring('slide', Math.max(0, say.width - MOST), step, 160, 1);
  clip.classList.toggle('long', now.slide > 2);
  $('say').style.transform = `translateX(${-now.slide}px)`;

  const left = at.x == null ? innerWidth / 2 - now.w / 2 : clamp(at.x - 17, 6, innerWidth - 6 - now.w);
  const away = at.above ? 1 : -1, top = (at.above ? innerHeight - HIGH - 6 : 6) + away * now.drop * 26 + away * (1 - now.on) * 12;
  const shake = Math.sin(now.shake * 24) * 7 * (1 - now.shake) * (now.shake > 0 ? 1 : 0), x = left + shake, size = mix(.4, 1, now.on);
  const seen = clamp(now.on * 2.2) * (1 - clamp(now.drop * 1.5));
  pill.style.width = now.w + 'px';
  pill.style.opacity = seen;
  pill.style.transform = `translate(${x}px,${top}px) scale(${size})`;
  pill.style.transformOrigin = `17px ${at.above ? '100%' : '0'}`;
  const origin = at.above ? HIGH : 0;
  bars.forEach((bar, i) => {
    const calm = .1 + .05 * Math.sin(time * 2.4 + i * 1.7), voice = now.level * (.5 + .32 * Math.sin(time * (17 + i * 5) + i * 2) + .18 * Math.sin(time * (29 - i * 6)));
    const sway = .4 + .3 * Math.sin(time * 9.5 - i * 1.6), flat = .02;
    now['b' + i] = mix(now['b' + i] ?? 0, phase === 'work' ? sway : phase === 'tell' ? flat : clamp(calm + voice * 1.15), 1 - Math.exp(-step * 26));
    // Out of words for this week, they lie down and sleep.
    const breath = Math.sin(time * 1.6 - i * .5) * .8, h = mix(5 + 19 * now['b' + i], 13 + breath, now.lie) * size;
    const bx = x + 17 + (mix(14 + i * 8, 18, now.lie) - 17 + (now.w < BARE + 4 ? 3 : 0)) * size, by = top + origin + (HIGH / 2 + mix(0, i * 7 - 3.5, now.lie) - origin) * size;
    bar.style.cssText = `width:${4 * size}px;height:${h}px;opacity:${seen};transform:translate(${bx}px,${by - h / 2}px) rotate(${now.lie * 90}deg)`;
  });
  if (!blends) invoke('shape', { at: seen > .05 ? [x, top, now.w * size, HIGH * size] : [0, 0, 0, 0] });
  if (!shown && now.on < .01) { stop?.(); stop = null; if (phase === 'off') { for (const el of [pill, ...bars]) el.style.opacity = 0; now.on = now.drop = 0; speed.on = 0; say.clear(); invoke('rest'); } }
}
const wake = () => { stop ??= each(draw); };

function listenIn() {
  if (mic) return;
  loudest = sofar = 0;
  const own = mic = new Mic();
  began = performance.now();
  own.early = [];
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

function begin({ mic: name, blends: can }) {
  turn++;
  blends = can;
  if (name !== chosen) { chosen = name; hang(); }
  take?.drop();
  say.clear();
  now.drop = now.shake = now.slide = 0; now.on = 0; now.w = BARE; now.level = now.heard = 0;
  phase = 'talk';
  asleep = false; now.lie = 0;
  at = { ...at, hidden: true };
  listenIn();
  take = new Take(id => invoke('door', { take: id }), { partial: text => { if (phase === 'talk') say.set(text); }, failed: why => { if (phase === 'talk') tell(problem(why)); } });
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
  hang();
  if (quiet) { own.drop(); return tell(t('Didn’t catch that')); }
  let text;
  try { text = await own.end(); } catch { return; }
  if (my !== turn || text == null) return;
  if (!text) return tell(t('Didn’t catch that'));
  text = await emojis(text);
  if (my !== turn) return;
  say.set(text, true);
  invoke('level', { value: 0 });
  await pause(say.list.length ? 260 : 0);
  if (my !== turn) return;
  invoke('insert', { text }).catch(() => {});
  leave(my);
}
/** The words fall into the text, and the pill goes with them. */
async function leave(my) {
  phase = 'fall';
  await tween(260, k => { now.drop = k; }, { ease: k => k * k * (3 - 2 * k), of: now });
  if (my !== turn) return;
  phase = 'off';
  take = null;
  invoke('over');
}
async function tell(text) {
  asleep = text === t('That’s your week. Back on Monday');
  const my = ++turn;
  phase = 'tell';
  hang(); take?.drop(); take = null;
  invoke('over');
  say.set(text);
  tween(520, k => { now.shake = k; }, { ease: k => k, of: say });
  await pause(1900);
  if (my === turn) { phase = 'off'; wake(); }
}

listen('arm', () => { if (phase === 'off') listenIn(); });
listen('disarm', () => { if (phase !== 'talk') hang(); });
listen('start', ({ payload }) => begin(payload));
// The pill waits for its place. Until then it is already listening.
listen('here', ({ payload }) => { at = payload; document.body.classList.toggle('light', !payload.dark); document.body.dataset.at = at.x ?? 'none'; wake(); });
listen('finish', () => { if (phase === 'talk') end(); });
listen('cancel', () => { if (phase === 'off') return; turn++; hang(); take?.drop(); take = null; phase = 'off'; wake(); invoke('over'); });
listen('speak', ({ payload }) => speak(payload));
document.fonts.load('500 16px Hanken');
