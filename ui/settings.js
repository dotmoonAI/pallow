// The one window. It is a sentence, and you change it by picking its words. The two bars play every other part:
// they are the l's in the name, they dance behind the text, they become the typing cursor, and one fills the window.
import { make } from './intro.js';
import { mark } from './mark.js';
import { Bars, clamp, each as each_, both, melt, mix, pause, pour, still, tween } from './motion.js';
import { inPortuguese, keyName, raw, say, speak } from './words.js';

const { invoke } = window.__TAURI__.core, { listen } = window.__TAURI__.event;
const phone = window.PHONE;
const $ = id => document.getElementById(id);
const bars = new Bars([...document.querySelectorAll('.bar')]);
let level = () => {}, settings, user, autostart, scene = '', turn = 0, week = {};
// What Google's live transcription understands.
const LANGUAGES = 'af-ZA sq-AL am-ET ar-EG hy-AM az-AZ eu-ES be-BY bn-BD bs-BA bg-BG my-MM ca-ES zh-CN zh-TW hr-HR cs-CZ da-DK nl-NL en-US en-GB en-AU en-IN et-EE fil-PH fi-FI fr-FR fr-CA gl-ES ka-GE de-DE el-GR gu-IN he-IL hi-IN hu-HU is-IS id-ID it-IT ja-JP kn-IN kk-KZ km-KH ko-KR lo-LA lv-LV lt-LT mk-MK ms-MY ml-IN mr-IN mn-MN ne-NP no-NO fa-IR pl-PL pt-BR pt-PT pa-IN ro-RO ru-RU sr-RS si-LK sk-SK sl-SI es-ES es-MX sw-KE sv-SE ta-IN te-IN th-TH tr-TR uk-UA ur-PK uz-UZ vi-VN zu-ZA'.split(' ');

const set = (name, value) => { if (name !== 'autostart') settings[name] = value; return invoke('set', { name, value }).catch(() => {}); };
const split = (text, to) => { for (const [i, word, all] of text.split(' ').map((w, i, a) => [i, w, a])) { const w = document.createElement('span'); w.className = 'w'; w.textContent = word + (i < all.length - 1 ? ' ' : ''); to.append(w); } };
const words = of => of.querySelectorAll('.w');
const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const wide = (text, like) => { const w = document.createElement('span'); w.textContent = text; w.style.cssText = `position:fixed;visibility:hidden;white-space:pre;font:${getComputedStyle(like).font};letter-spacing:${getComputedStyle(like).letterSpacing}`; document.body.append(w); const n = w.getBoundingClientRect().width; w.remove(); return n; };

// ---------- what the bars do in each scene ----------

const size = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--size'));
/** Behind the text, on the right, as tall as your voice. */
const dancing = t => week.left === 0 ? sleeping(t) : phone ? [0, 1].map(i => { const h = mix(i ? 104 : 168, innerHeight * .4, bars.dance(t, i)), x = innerWidth - 24 - 28 - (1 - i) * 78, floor = innerHeight - phone.low - (scene === 'home' ? 62 : 34); if (phone.covered) return gone({ x, y: innerHeight - phone.covered - 40 }); return { x, y: floor - h / 2, w: 56, h, r: 99, stiff: bars.voice > .05 ? 420 : 170, loose: .62 }; }) : [0, 1].map(i => ({ x: innerWidth - 54 - 47 - (1 - i) * 136, y: innerHeight / 2 + 4, w: 94, h: mix(i ? 170 : 236, innerHeight - 76, bars.dance(t, i)), r: 99, stiff: bars.voice > .05 ? 420 : 170, loose: .62 }));
/** Nothing left this week, so they lie down until Monday. */
const sleeping = t => phone ? [0, 1].map(i => ({ x: innerWidth - 24 - (i ? 52 : 84), y: innerHeight - phone.low - 74 - (1 - i) * 68 - Math.sin(t * 1.3 - i * .7) * 3, w: (i ? 104 : 168) + Math.sin(t * 1.3 - i * .7) * 5, h: 56, r: 99, stiff: 60, loose: .8 })) : [0, 1].map(i => ({ x: innerWidth - 54 - (i ? 85 : 118), y: innerHeight - 150 - (1 - i) * 112 - Math.sin(t * 1.3 - i * .7) * 4, w: (i ? 170 : 236) + Math.sin(t * 1.3 - i * .7) * 7, h: 94, r: 99, stiff: 60, loose: .8 }));
const cursor = (x, y, on = true) => ({ x, y, w: 7, h: size() * .86, r: 99, stiff: 420, loose: .74, o: on ? 1 : 0 });
const gone = near => ({ x: near.x, y: near.y, w: 0, h: 0, stiff: 380, loose: 1 });
/** The l's of the name on the first screen. */
function letters(t) {
  const h1 = $('big'), at = box(h1.querySelector('i')), em = parseFloat(getComputedStyle(h1).fontSize), floor = at.y + at.h;
  return [0, 1].map(i => { const h = em * (i ? .63 : .75) * mix(1, .3 + bars.dance(t, i) * 1.02, clamp(bars.energy * .8 + bars.voice)); return { x: at.x + em * (.16 + i * .225), y: floor - h / 2, w: em * .127, h, r: 99, stiff: 260, loose: .6 }; });
}

// ---------- the sentence ----------

function choice() {
  const known = settings.words, first = known.slice(0, known.length > 3 ? 2 : 3), rest = known.length - first.length;
  const names = rest ? [...first, say('{n} more', { n: rest })] : first;
  return {
    key: keyName(settings.key),
    language: settings.language ? languageName(settings.language) : say('any language'),
    mic: settings.mic ? (inPortuguese() ? 'no ' : '') + micName(settings.mic) : say('your usual mic'),
    words: !names.length ? say('the names you teach me') : names.length === 1 ? names[0] : say('{a} and {b}', { a: names.slice(0, -1).join(', '), b: names.at(-1) }),
    open: say(autostart ? 'with your computer' : 'when you ask'),
  };
}
const micName = name => { const short = name.replace(/ \([\da-f]{4}:[\da-f]{4}\)$/i, '').replace(/^.*?\((.+)\)$/, '$1'); return short.length > 26 ? short.slice(0, 25).trim() + '…' : short; };
const languageName = code => {
  const several = LANGUAGES.filter(l => l.startsWith(code.split('-')[0] + '-')).length > 1;
  const name = new Intl.DisplayNames(inPortuguese() ? 'pt-BR' : 'en', { type: 'language', languageDisplay: 'dialect' }).of(several ? code : code.split('-')[0]);
  return name;
};
const picks = { micro: () => invoke('allow', { what: 'mic' }), keyboard: () => invoke('allow', { what: 'keyboard' }), key: press, language: pickLanguage, mic: pickMic, words: teach, open: flip };
function write() {
  const out = $('sentence');
  compose(out, phone ? 'Tap the bars on your keyboard and talk. I hear {language}. I know {words}.' : 'Tap {key} and talk. I hear {language} on {mic}. I know {words}. I start {open}.', choice(), 'home');
  // As big as fits, with room left to try it.
  for (let s = phone ? 64 : 60; s >= 34; s -= 2) { document.documentElement.style.setProperty('--size', s + 'px'); if (phone ? out.scrollWidth <= out.clientWidth && ![...out.querySelectorAll('.dot')].some(d => d.offsetTop > d.previousElementSibling.offsetTop + 9) && out.offsetHeight < innerHeight - phone.top - phone.low - 210 - s * 2.4 : out.offsetHeight < innerHeight - 150 - s * 2.6) break; }
  trim(out);
}
/** The line under a word ends where the word does. */
function trim(out) { for (const w of words(out)) { const next = w.nextElementSibling; if (next && w.parentNode.className === 'pick' && next.offsetTop > w.offsetTop + 9) w.textContent = w.textContent.trimEnd(); } }
/** A sentence with words in it that you can pick. */
function compose(out, text, now, where) {
  out.replaceChildren();
  for (const [i, piece] of raw(text).split(/\{(\w+)\}/).entries()) {
    if (i % 2 === 0) { for (const [n, part] of piece.split(/( )/).entries()) if (part === ' ') out.append(' '); else if (part) { const w = document.createElement('span'); w.className = 'w'; w.textContent = part; if (!n && /^[.,]/.test(part)) { const pick = out.lastElementChild; const glue = document.createElement('span'); glue.style.whiteSpace = 'nowrap'; const end = pick.lastElementChild; w.style.color = 'var(--soft)'; pick.dataset.end = ''; end.after(w); w.classList.add('dot'); } else out.append(w); } continue; }
    const pick = document.createElement('span');
    Object.assign(pick, { className: 'pick', tabIndex: 0, onclick: () => scene === where && picks[piece](pick) });
    Object.assign(pick.dataset, { is: piece });
    pick.setAttribute('role', 'button');
    split(now[piece], pick);
    pick.onpointerenter = pick.onfocus = () => swell(pick, 1);
    pick.onpointerleave = pick.onblur = () => swell(pick, .05);
    pick.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } };
    out.append(pick);
  }
}
/** The line under a word grows until it holds the word. */
function swell(pick, to) {
  [...pick.querySelectorAll('.w:not(.dot)')].forEach((w, i) => {
    const from = +(w.style.getPropertyValue('--up') || .05);
    tween(to === 1 ? 300 : 260, k => w.style.setProperty('--up', mix(from, to, k)), { wait: i * 35, of: pick.swells ? (pick.swells[i] ??= {}) : (pick.swells = [{}], pick.swells[0]) });
  });
}
const pickOf = name => $('sentence').querySelector(`[data-is=${name}]`);
const bare = pick => [...pick.querySelectorAll('.w:not(.dot)')].map(w => w.textContent).join('');

// ---------- going from one scene to the next ----------

function show(name) {
  for (const s of ['tale', 'lesson', 'allow', 'door', 'home', 'list', 'press', 'known', 'fresh']) $(s).hidden = s !== name;
  scene = name;
  $('foot').hidden = name !== 'home';
}
/** What is at the top left: the name, or the way back. */
function title(text) {
  const at = $('name');
  if (text) { at.classList.remove('mark'); at.innerHTML = '<span></span>'; at.firstChild.textContent = '← ' + text; at.setAttribute('aria-label', say('Back')); }
  else level = mark(at);
  tween(400, k => { at.style.opacity = k; at.style.transform = `translateX(${(1 - k) * (text ? 14 : -14)}px)`; }, { of: at });
}
/** A copy of some words that flies to where they are needed next. */
async function fly(text, from, to) {
  const copy = document.createElement('div');
  copy.textContent = text;
  copy.style.cssText = 'position:fixed;left:0;top:0;white-space:pre;z-index:3';
  document.body.append(copy);
  await tween(460, k => { copy.style.transform = `translate(${mix(from.x, to.x, k)}px,${mix(from.y, to.y, k)}px)`; }, { ease: both });
  copy.remove();
}
async function leave(pick) {

  if (pick) swell(pick, .05);
  tween(200, k => { $('try').style.opacity = 1 - k; $('foot').style.opacity = 1 - k; }, { of: $('try') });
  const mine = new Set(pick ? pick.querySelectorAll('.w:not(.dot)') : []);
  await melt([...words($('sentence'))].filter(w => !mine.has(w)));
}
/** Back to the sentence. `from` is where the new words fly in from. */
async function home(changed, from) {
  const my = ++turn;
  title();
  show('home');
  write();
  bars.part = dancing;
  const pick = changed && pickOf(changed), mine = pick ? [...pick.querySelectorAll('.w:not(.dot)')] : [];
  pour([...words($('sentence'))].filter(w => !mine.includes(w)), { wait: from ? 120 : 60, gap: 16 });
  tween(600, k => { $('try').style.opacity = k; $('foot').style.opacity = k; }, { wait: 420, of: $('try') });
  if (pick) {
    mine.forEach(w => { w.style.opacity = 0; });
    const lines = new Set(mine.map(w => Math.round(box(w).y))).size;
    if (from && lines === 1) await fly(bare(pick), from, box(mine[0])); else await pour(mine, { gap: 40 });
    if (my !== turn) return;
    mine.forEach(w => { w.style.opacity = 1; });
    swell(pick, 1);
    await pause(420);
    if (!pick.matches(':hover')) swell(pick, .05);
  }
  if (my === turn && !phone) { $('try').focus({ preventScroll: true }); here(); }
}

// ---------- picking from a list ----------

async function choose(pick, name, all, current, done) {
  const my = ++turn, from = box(words(pick)[0]), text = bare(pick), list = $('list');
  let born0 = true, shown = all, at = Math.max(0, all.findIndex(o => o.value === current)), typed = '', settled = false;
  const mine = [...pick.querySelectorAll('.w:not(.dot)')];
  await leave(pick);
  if (my !== turn) return;
  title(name);
  const buttons = () => [...list.children].filter(b => b.dataset.n);
  const fill = () => {
    const edge = innerHeight / 2 - size() * .58, gap = () => { const d = document.createElement('div'); d.style.height = edge + 'px'; return d; };
    list.replaceChildren(gap(), ...shown.map((o, n) => {
      const b = document.createElement('button');
      b.textContent = o.name; b.dataset.n = n + 1;
      if (!phone) b.onpointermove = () => { at = n; };
      b.onclick = () => take(n);
      return b;
    }), gap());
    if (!shown.length) { const d = document.createElement('div'); d.className = 'none'; d.textContent = say('Nothing like that'); list.children[0].after(d); }
  };
  const see = smooth => { const b = buttons()[at]; if (b) list.scrollTo({ top: b.offsetTop - innerHeight / 2 + b.offsetHeight / 2, behavior: smooth && !still.matches ? 'smooth' : 'instant' }); };
  show('list'); fill(); see();
  // Far from the middle they fade. The one you are on is lit, and the cursor sits next to it.
  let lit = shown.map(() => 0), born = null;
  // With a finger you turn the list, and the one in the middle is it.
  if (phone) list.onscroll = () => { let near = 1e9; buttons().forEach((b, n) => { const r = b.getBoundingClientRect(), far = Math.abs(r.top + r.height / 2 - innerHeight / 2); if (far < near) { near = far; at = n; } }); };
  const stop = each_(ms => {
    born ??= ms;
    const mid = innerHeight / 2;
    buttons().forEach((b, n) => {
      const r = b.getBoundingClientRect(), far = Math.abs(r.top + r.height / 2 - mid) / mid, up = clamp((ms - born - 40 - far * 260) / 420);
      lit[n] = mix(lit[n] ?? 0, n === at ? 1 : 0, .24);
      const k = 1 - (1 - up) ** 3;
      b.style.opacity = (settled || n !== at || !born0 ? 1 : 0) * k * mix(clamp(.5 - far * .36, .06), 1, lit[n]);
      b.style.transform = `translate(${lit[n] * 6}px,${(1 - k) * (r.top + r.height / 2 > mid ? 40 : -40)}px)`;
      b.style.filter = up < 1 ? `blur(${(1 - k) * 8}px)` : '';
    });
  });

  bars.part = t => {
    const b = buttons()[at], r = b && box(b), y = r ? r.y + r.h / 2 : innerHeight / 2, x = r ? r.x + r.w + 22 : 70;
    const one = cursor(x, y, Math.abs(bars.all[0].v.y ?? 0) > 30 || t * 1.9 % 2 < 1.25);
    return [one, gone(bars.all[0])];
  };
  const end = () => { stop(); list.onscroll = null; removeEventListener('keydown', key, true); $('name').onclick = null; };
  async function take(n) {
    if (my !== turn) return;
    const o = shown[n], b = buttons()[n];
    turn++;
    end();
    const r = box(b);
    b.style.opacity = 1;
    done(o.value);
    await melt(buttons().filter(x => x !== b && box(x).y > -80 && box(x).y < innerHeight + 80), { gap: 3 });
    home(pick.dataset.is, r);
  }
  const back = async () => { if (my !== turn) return; turn++; end(); await melt(buttons().filter(x => box(x).y > -80 && box(x).y < innerHeight + 80), { gap: 3 }); home(); };
  $('name').onclick = back;
  function key(e) {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }[e.key];
    if (move) { at = clamp(at + move, 0, shown.length - 1); see(true); }
    else if (e.key === 'Enter') { if (shown[at]) take(at); }
    else if (e.key === 'Escape') { if (typed) { typed = ''; sift(); } else back(); }
    else if (e.key === 'Backspace') { typed = typed.slice(0, -1); sift(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { typed += e.key; sift(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  function sift() {
    const q = plain(typed.trim());
    shown = q ? all.filter(o => plain(o.name).includes(q)).sort((a, b) => plain(b.name).startsWith(q) - plain(a.name).startsWith(q)) : all;
    at = q ? 0 : Math.max(0, all.findIndex(o => o.value === current)); lit = [];
    $('name').firstChild.textContent = '← ' + (typed || name);
    fill(); see();
  }
  addEventListener('keydown', key, true);
  // The word you picked goes to its place in the list.
  const seat = buttons()[at];
  if (new Set(mine.map(w => Math.round(box(w).y))).size <= 1 && seat) await fly(text, from, { x: box(seat).x, y: box(seat).y + size() * .045 });
  born0 = false; settled = true;
}

const cap = s => s[0].toUpperCase() + s.slice(1);
function pickLanguage(pick) {
  const all = LANGUAGES.map(code => ({ value: code, name: languageName(code) })).sort((a, b) => a.name.localeCompare(b.name));
  choose(pick, say('Language'), [{ value: '', name: say('any language') }, ...all], settings.language, v => set('language', v));
}
async function pickMic(pick) {
  const devices = async () => (await navigator.mediaDevices?.enumerateDevices() ?? []).filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId));
  let all = await devices();
  if (all.length && !all.some(d => d.label)) {
    // Their names are only told once a microphone was open.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    all = await devices();
    stream?.getTracks().forEach(t => t.stop());
  }
  const names = [...new Set(all.map(d => d.label).filter(Boolean))];
  if (settings.mic && !names.includes(settings.mic)) names.unshift(settings.mic);
  choose(pick, say('Microphone'), [{ value: '', name: say('your usual mic').replace(/^no /, '') }, ...names.map(n => ({ value: n, name: micName(n) }))], settings.mic, v => set('mic', v));
}

async function flip(pick) {
  autostart = !autostart;
  set('autostart', autostart);
  const mine = [...pick.querySelectorAll('.w:not(.dot)')], end = pick.querySelector('.dot');
  bars.energy = Math.max(bars.energy, .8);
  await melt(mine);
  mine.forEach(w => w.remove());
  const hold = document.createElement('span');
  split(choice().open, hold);
  const fresh = [...hold.children];
  end.before(...fresh);
  pick.swells = null;
  await pour(fresh, { gap: 45 });
  if (pick.matches(':hover')) swell(pick, 1);
}

// ---------- a new key ----------

async function press(pick) {
  const my = ++turn, ask = $('ask');
  // The nearer bar grows until it is the whole window.
  bars.part = () => [{ x: innerWidth / 2, y: innerHeight / 2, w: innerWidth * 1.7, h: innerHeight * 1.75, r: 9999, stiff: 95, loose: .95 }, gone({ x: innerWidth - 100, y: innerHeight / 2 })];
  await leave();
  if (my !== turn) return;
  title(say('Key'));
  show('press');
  const tell = text => { ask.replaceChildren(); split(text, ask); return pour(words(ask), { gap: 60 }); };
  tell(say('Press a key.'));
  const back = () => { invoke('forget_learning'); finish(null); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); back(); } };
  addEventListener('keydown', esc, true);
  $('name').onclick = back;
  wrong = async () => { if (my !== turn) return; ask.replaceChildren(); split(say('Not that one.'), ask); tween(420, k => { ask.style.transform = `translateX(${Math.sin(k * 22) * 16 * (1 - k)}px)`; }, { ease: k => k, of: ask }); await pause(1100); if (my === turn) tell(say('Press a key.')); };
  invoke('learn_key').then(finish, () => finish(null));
  async function finish(code) {
    if (my !== turn) return;
    turn++;
    wrong = () => {};
    removeEventListener('keydown', esc, true);
    $('name').onclick = null;
    if (!code) { await melt(words(ask)); return home(); }
    settings.key = code;
    // The window shrinks to the key itself, which goes down and comes back up.
    ask.replaceChildren(); split(keyName(code), ask);
    const w = Math.max(210, wide(keyName(code), ask) + 110);
    let down = 1;
    bars.part = () => [{ x: innerWidth / 2, y: innerHeight / 2 + down * 16 + 6, w: w - down * 14, h: 214 - down * 40, r: 46, stiff: 330, loose: .58 }, { x: innerWidth / 2, y: innerHeight / 2 + 120, w: 0, h: 0 }];
    await pause(170);
    down = 0;
    await pause(620);
    const from = { x: box(words(ask)[0]).x, y: box(ask).y };
    await tween(170, k => { ask.style.opacity = 1 - k; }, { of: ask });
    ask.style.opacity = '';
    home('key');
  }
}
let wrong = () => {};
listen('wrong-key', () => wrong());

// ---------- words it should know ----------

async function teach(pick) {
  const my = ++turn, page = $('known'), input = document.createElement('input');
  await leave();
  if (my !== turn) return;
  title(say('Words'));
  show('known');
  Object.assign(input, { maxLength: 60, placeholder: say('Add a word'), autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', input.placeholder);
  let over = null;
  const row = word => {
    const b = document.createElement('button');
    b.textContent = word;
    b.setAttribute('aria-label', say('Remove {word}', { word }));
    b.onpointerenter = b.onfocus = () => { over = b; };
    b.onpointerleave = b.onblur = () => { if (over === b) over = null; };
    b.onclick = async () => {
      if (b.going) return;
      b.going = true;
      set('words', settings.words.filter(w => w !== word));
      const h = b.offsetHeight;
      await melt([b]);
      if (over === b) over = null;
      await tween(260, k => { b.style.height = h * (1 - k) + 'px'; b.style.padding = 0; });
      b.remove();
      input.focus();
    };
    return b;
  };
  page.replaceChildren(...settings.words.map(row), input);
  pour(page.children, { gap: 34 });
  input.focus();
  page.scrollTop = 1e6;
  // One bar is the cursor. The other crosses out the word you are about to lose.
  let typed = 0;
  bars.part = t => {
    const at = box(input), y = at.y + at.h / 2;
    const caret = cursor(at.x + (input.value ? wide(input.value.slice(0, input.selectionEnd), input) + 5 : -8), y, performance.now() - typed < 500 || t * 1.9 % 2 < 1.25);
    if (!over) return [caret, { ...gone(caret), h: 0 }];
    const r = box(over);
    return [caret, { x: r.x + r.w / 2, y: r.y + r.h * .56, w: r.w + 22, h: 8, r: 99, stiff: 300, loose: .72 }];
  };
  const add = () => {
    const more = [...new Set(input.value.split(/[,\n]/).map(w => w.trim()).filter(w => w && !settings.words.includes(w)))];
    input.value = '';
    if (!more.length) return;
    set('words', [...settings.words, ...more].slice(0, 500));
    for (const word of more) { const b = row(word); input.before(b); tween(420, k => { b.style.transform = k === 1 ? '' : `translateX(${(1 - k) * 18}px)`; }); }
    page.scrollTop = 1e6;
  };
  input.oninput = () => { typed = performance.now(); if (/[,\n]/.test(input.value)) add(); };
  const key = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && e.target === input) { if (input.value.trim()) add(); else back(); }
    else if (e.key === 'Escape') back();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  addEventListener('keydown', key, true);
  async function back() {
    if (my !== turn) return;
    add();
    turn++;
    removeEventListener('keydown', key, true);
    $('name').onclick = null;
    await melt(page.children);
    home('words');
  }
  $('name').onclick = back;
}

// ---------- in and out ----------

/** The name, as big as the window. The bars wake up as a cursor, and the rest of it comes out from behind them. */
async function door(quick) {
  const my = ++turn, h1 = $('big'), [pa, ow] = h1.querySelectorAll('span');
  show('door');
  $('name').style.opacity = 0;
  for (const id of ['lead', 'ways', 'trouble']) $(id).style.opacity = 0;
  pa.style.opacity = ow.style.opacity = 0;
  const em = parseFloat(getComputedStyle(h1).fontSize), at = letters(0);
  const start = performance.now();
  if (!quick) {
    const y = at[0].y, x = (at[0].x + at[1].x) / 2;
    bars.put(0, { x, y, w: 0, h: 0 }); bars.put(1, { x, y, w: 0, h: 0 });
    bars.part = () => [{ ...cursor(x, y, (performance.now() - start) % 700 < 440), h: 104, w: 9 }, gone({ x, y })];
    await pause(980);
    if (my !== turn) return;
  }
  bars.part = letters;
  bars.energy = 1.1;
  tween(760, k => { pa.style.opacity = clamp(k * 2); pa.style.transform = `translateX(${(1 - k) * .5}em)`; pa.style.clipPath = `inset(-10% ${(1 - k) * 60}% -10% -10%)`; }, { wait: 60 });
  tween(760, k => { ow.style.opacity = clamp(k * 2); ow.style.transform = `translateX(${(k - 1) * .5}em)`; ow.style.clipPath = `inset(-10% -10% -10% ${(1 - k) * 60}%)`; }, { wait: 110 });
  return em;
}
async function greet() {
  await door();
  for (const [i, id] of ['lead', 'ways', 'trouble'].entries()) tween(700, k => { $(id).style.opacity = k; $(id).style.transform = `translateY(${(1 - k) * 22}px)`; }, { wait: 380 + i * 110 });
}
/** You do it yourself, with your own key. */
let taught = () => {}, heard = () => {};
async function lesson() {
  const my = ++turn, cap = $('cap'), how = $('how'), first = $('first');
  $('name').style.opacity = 0;
  show('lesson');
  cap.replaceChildren(); if (!phone) split(keyName(settings.key), cap);
  first.value = ''; $('later').textContent = say('Later');
  const tell = async text => { await tween(160, k => { how.style.opacity = 1 - k; }, { of: how }); how.textContent = text; tween(600, k => { how.style.opacity = k; how.style.transform = `translateY(${(1 - k) * 14}px)`; }, { of: how }); };
  let down = 0, pulse = 0;
  const w = Math.max(230, wide(keyName(settings.key), cap) + 120);
  // The key moves a little now and then, as if to say: this one.
  const asKey = t => { pulse = down || Math.max(0, Math.sin(t * 2.6)) ** 14 * .5; return [{ x: innerWidth / 2, y: 218 + pulse * 13, w: w - pulse * 12, h: 208 - pulse * 34, r: 46, stiff: 360, loose: .58 }, gone({ x: innerWidth / 2, y: 320 })]; };
  const rest = () => { if (phone) { bars.part = () => [0, 1].map(() => gone({ x: innerWidth - 60, y: innerHeight * .55 })); return tell(say('See the two bars? Tap them, and say something.')); } bars.part = asKey; pour(words(cap), { wait: 160, gap: 60 }); tell(say('Tap it, and say something.')); };
  rest();
  tween(600, k => { $('later').style.opacity = k; }, { wait: 1200, of: $('later') });
  first.focus();
  if (phone) invoke('keyboard');
  await new Promise(done => {
    pressing = on => { down = on ? 1 : 0; };
    heard = on => {
      if (my !== turn) return;
      if (on) { down = 0; melt(words(cap)); if (!phone) bars.part = dancing; bars.energy = 1.2; tell(say('I’m listening. Tap again when you’re done.')); }
      else setTimeout(() => { if (my === turn && !first.value) rest(); }, 700);
    };
    taught = async () => { bars.energy = 1.2; await tell(say('It works like this everywhere.')); await pause(2600); done(); };
    $('later').onclick = done;
    if (phone) first.oninput = () => { if (first.value.trim().length > 2 && !first.value.startsWith(' ')) { clearTimeout(first.wait); first.wait = setTimeout(() => { if (my === turn) taught(); }, 700); } };
  });
  taught = heard = pressing = () => {}; first.oninput = null; first.blur();
  if (my !== turn) return;
  const all = [how, first, $('later')], was = all.map(e => +(getComputedStyle(e).opacity));
  await Promise.all([melt(words(cap)), tween(260, k => all.forEach((e, i) => { e.style.opacity = was[i] * (1 - k); }))]);
  first.style.opacity = '';
}
let pressing = () => {};
const tale = make({ bars, box, cursor, gone, dancing });
/** From the start: what it does, who you are, and now you. */
async function begin() {
  turn++;
  $('name').style.opacity = 0;
  show('tale');
  await tale.play();
  if (!user) return greet();
  await teachAndGo();
}
async function teachAndGo() { if (phone && !(phone.allowed?.mic && phone.allowed?.keyboard)) await letIn(); if (!now.blocked) await lesson(); set('met', true); home(); }
/** A phone asks before an app may hear you or write for you. The sentence says what for, and each word lights up once you said yes. */
async function letIn() {
  const my = ++turn, need = $('need'), why = $('why'), stuck = $('stuck');
  title();
  show('allow');
  compose(need, 'To write what you say, I need {micro} and {keyboard}.', { micro: say('your microphone'), keyboard: say('your keyboard') }, 'allow');
  trim(need);
  bars.part = dancing; bars.energy = .8;
  const pick = name => need.querySelector(`[data-is=${name}]`);
  // Only a yes from Android fills a word.
  for (const p of need.querySelectorAll('.pick')) p.onpointerenter = p.onpointerleave = p.onfocus = p.onblur = null;
  why.textContent = say('I only listen after you tap. On your screen I only look at the box you write in, and never at passwords.');
  let grey = false;
  stuck.textContent = say('Is the switch grey?');
  stuck.onclick = () => {
    if (grey) return invoke('allow', { what: 'info' });
    grey = true;
    why.textContent = say('Phones do that to apps from outside a store. Tap the grey switch once. Then come back, tap here, tap the three dots at the top and choose “Allow restricted settings”.');
    stuck.textContent = say('Open app info');
  };
  tween(600, k => { why.style.opacity = stuck.style.opacity = k; }, { wait: 700, of: why });
  await pour(words(need), { gap: 34 });
  await new Promise(done => {
    let had = {};
    let_ = all => {
      if (my !== turn) return;
      for (const [is, name] of [['mic', 'micro'], ['keyboard', 'keyboard']]) if (!!all[is] !== !!had[is]) { swell(pick(name), all[is] ? 1 : .05); bars.energy = 1.4; }
      had = all;
      if (all.mic && all.keyboard) setTimeout(done, 900);
    };
    let_(phone.allowed ?? {});
  });
  let_ = () => {};
  if (my !== turn) return new Promise(() => {});
  tween(200, k => { why.style.opacity = stuck.style.opacity = 1 - k; }, { of: why });
  await melt(words(need));
}
let let_ = () => {};
/** Only worth a word when it is nearly over. */
async function count() {
  week = await invoke('left').catch(() => null) ?? {};
  $('week').textContent = week.left === 0 ? say('Asleep until Monday') : week.left <= week.limit / 10 ? say('{n} more until Monday', { n: week.left }) : now.blocked ? say(now.blocked) : '';
}
async function enter() {
  const [pa, ow] = $('big').querySelectorAll('span');
  for (const id of ['lead', 'ways', 'trouble']) { const e = $(id), was = +(e.style.opacity || 1); tween(180, k => { e.style.opacity = was * (1 - k); }); }
  bars.part = dancing;
  await Promise.all([[pa, -1], [ow, 1]].map(([e, way]) => tween(300, k => { e.style.opacity = 1 - k; e.style.transform = `translateX(${way * k * .22}em)`; e.style.filter = `blur(${k * 16}px)`; }, { ease: k => k * k })));
  pa.style.filter = ow.style.filter = '';
  $('who').textContent = user.name || user.email;
  count();
  if (settings.met && !(phone && !(phone.allowed?.mic && phone.allowed?.keyboard))) home(); else if (settings.met) { await letIn(); home(); } else teachAndGo();
}
async function signIn(provider) {
  $('trouble').textContent = say('Finish in your browser.');
  bars.energy = 1;
  try { user = await invoke('sign_in', { provider }); $('trouble').textContent = ''; enter(); }
  catch (why) { if (why !== 'replaced') $('trouble').textContent = why === 'offline' ? say('You’re offline') : say(String(why)); }
}
$('google').onclick = () => signIn('google');
$('github').onclick = () => signIn('github');
$('out').onclick = async () => { invoke('sign_out'); user = null; turn++; await leave(); greet(); };
$('again').onclick = async () => { turn++; await leave(); begin(); };
$('close').onclick = () => invoke('close_settings');
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('try').value && scene !== 'tale') invoke('close_settings'); });
addEventListener('contextmenu', e => { if (!e.target.closest('textarea, input')) e.preventDefault(); });
listen('level', ({ payload }) => { level(payload); bars.voice = Math.max(bars.voice, payload); });
listen('talking', ({ payload }) => { heard(payload); if (!payload) count(); });
// What you said, written into Pallow's own window.
listen('type', ({ payload }) => {
  const field = scene === 'lesson' ? $('first') : $('try');
  field.focus();
  document.execCommand('insertText', false, payload);
  field.scrollTop = 1e6;
  if (scene === 'lesson') taught();
});
listen('key', ({ payload }) => { pressing(payload); if (scene === 'home') { swell(pickOf('key'), payload ? 1 : .05); if (payload) bars.energy = Math.max(bars.energy, .5); } });
// The bars notice the mouse.
let mouse = null;
addEventListener('pointermove', e => { if (mouse) bars.energy = Math.min(1, bars.energy + Math.hypot(e.x - mouse.x, e.y - mouse.y) * (e.x > innerWidth * .55 ? .0022 : .0004)); mouse = { x: e.x, y: e.y }; });

/** Tells where its own typing cursor is, because nobody knows better. */
const twin = document.createElement('div');
twin.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;pointer-events:none';
document.body.append(twin);
function here() {
  const field = document.activeElement;
  if (field?.tagName !== 'TEXTAREA') return invoke('here', { caret: null, selected: null, before: null });
  const style = getComputedStyle(field), at = field.getBoundingClientRect(), dot = document.createElement('span');
  for (const p of ['font', 'letterSpacing', 'padding', 'width', 'boxSizing']) twin.style[p] = style[p];
  twin.textContent = field.value.slice(0, field.selectionEnd);
  dot.textContent = '\u200b';
  twin.append(dot);
  const spot = dot.getBoundingClientRect(), y = Math.min(at.top + spot.top - field.scrollTop, at.bottom - 30);
  invoke('here', { caret: [at.left + spot.left, y, at.left + spot.left + 2, y + spot.height], selected: field.value.slice(field.selectionStart, field.selectionEnd) || null, before: [...field.value.slice(0, field.selectionStart)].at(-1) ?? null });
}
$('try').addEventListener('input', () => $('try').classList.toggle('colorful', /\p{Extended_Pictographic}/u.test($('try').value)));
for (const what of ['selectionchange', 'focusin', 'focusout', 'input']) document.addEventListener(what, () => requestAnimationFrame(here));

if (phone) {
  listen('allowed', ({ payload }) => { phone.allowed = payload; let_(payload); });
  // How much of the window the keyboard covers.
  listen('covered', ({ payload }) => { phone.covered = payload > 90 && payload; document.documentElement.style.setProperty('--kb', payload + 'px'); document.documentElement.classList.toggle('writing', payload > 90 && scene === 'home'); if (scene === 'known') requestAnimationFrame(() => { $('known').scrollTop = 1e6; }); });
  listen('back', () => { if (['list', 'press', 'known'].includes(scene)) $('name').onclick?.(); else if (scene === 'tale') $('skip').click(); else invoke('close_settings'); });
}
// ---------- the newest version ----------

let newest = null, looked = 0;
const version = text => { $('version').classList.toggle('new', !!newest); $('version').textContent = text ? say(text) : newest ? say('Get {v}', { v: newest }) : now.version; };
/** Looks for a newer one, at most once an hour unless you ask. */
async function seek(asked) {
  if (!asked && Date.now() - looked < 3600e3) return;
  looked = Date.now();
  try { newest = await invoke('newest'); } catch (why) { looked = 0; if (asked) throw why; }
  if (!$('version').disabled) version();
}
addEventListener('focus', () => seek());
const news = text => { const at = $('news'); at.replaceChildren(); split(text, at); return pour(words(at), { gap: 60 }); };
/** One bar fills the window, and the other is gone. */
const filled = () => [{ x: innerWidth / 2, y: innerHeight / 2, w: innerWidth, h: innerHeight, r: 0, stiff: 150, loose: 1 }, gone({ x: innerWidth - 88, y: innerHeight / 2 })];
const whole = () => bars.put(0, filled()[0]);
$('version').onclick = async () => {
  if ($('version').disabled) return;
  $('version').disabled = true;
  try {
    if (!newest) { version('Looking…'); await Promise.all([seek(true), pause(500)]); if (!newest) { version('You have the newest'); await pause(2200); return; } }
    if (phone) { await invoke('renew'); version('Open the download'); await pause(6000); return; }
    await renew();
  } catch (why) { version(why === 'offline' ? 'You’re offline' : String(why)); await pause(2600); } finally { $('version').disabled = false; version(); }
};
/** The bars rise as it comes in. When it is here one of them fills the window, and the new Pallow comes out of it. */
async function renew() {
  let far = 0, shown = 0, trouble; const from = performance.now();
  turn++; await leave(); title(); show('fresh'); news(say('Bringing you {v}.', { v: newest }));
  const stop = listen('far', ({ payload }) => { far = payload; });
  bars.part = t => { shown += (Math.min(far, (performance.now() - from) / 2600) - shown) * .09; return [0, 1].map(i => { const h = 68 + (innerHeight - 188) * clamp(shown * 1.2 - i * .2) + bars.dance(t, i) * 46 * (1 - shown); return { x: innerWidth - 88 - (1 - i) * 94, y: innerHeight - 60 - h / 2, w: 68, h, r: 99, stiff: 150, loose: .6 }; }); };
  bars.energy = 1;
  try { await invoke('renew'); far = 1; } catch (why) { trouble = why; }
  (await stop)();
  if (trouble) { await melt(words($('news'))); bars.part = dancing; await news(trouble === 'offline' ? say('You’re offline') : say(trouble)); await pause(2200); await melt(words($('news'))); return home(); }
  while (shown < .985) await pause(60);
  await melt(words($('news')));
  bars.part = filled;
  await pause(520);
  await invoke('reopen');
}
/** The window is still full of the old one's bar. */
async function arrive() {
  title(); show('fresh');
  addEventListener('resize', whole); whole();
  await pause(200); removeEventListener('resize', whole); whole(); await news(say('This is {v}.', { v: now.version })); await pause(900);
  await melt(words($('news')));
}

const now = await invoke('start');
({ settings, user, autostart } = now);
if (phone) phone.allowed = now.allowed;
speak(now.portuguese);
for (const [id, text] of Object.entries({ lead: 'You talk. It types.', google: 'Continue with Google', github: 'Continue with GitHub', out: 'Sign out', again: 'Play the intro' })) $(id).textContent = say(text);
$('try').placeholder = say('Now say something.');
$('try').setAttribute('aria-label', $('try').placeholder);
$('close').setAttribute('aria-label', say('Close'));
version();
if (now.error) $('trouble').textContent = now.error === 'offline' ? say('You’re offline') : say(now.error);
await document.fonts.load('600 56px Hanken');
if (now.updated && user && settings.met) { bars.part = filled; whole(); }
invoke('shown');
if (!settings.met) { $('who').textContent = user?.name || user?.email || ''; begin(); }
else if (!user) greet();
else { count(); $('who').textContent = user.name || user.email; if (phone && !(phone.allowed.mic && phone.allowed.keyboard)) await letIn(); if (now.updated) await arrive(); home(); }
setTimeout(seek, 4000);
