// Pallow's page. The two bars of the name play every part, and you play the film by scrolling.
import { Bars, both, clamp, each, mix, pour, soft, still, tween } from './motion.js';
import { match } from './say.js';

const PT = {
  'Download': 'Baixar', 'Privacy': 'Privacidade', 'Terms': 'Termos',
  'You talk. It types.': 'Você fala. Ele digita.', 'You talk.': 'Você fala.', 'It types.': 'Ele digita.',
  'Pallow. You talk, it types.': 'Pallow. Você fala, ele digita.',
  'uhm so let’s meet on tuesday no wait friday at like eight fire emoji': 'ééé então vamos marcar na terça não pera sexta tipo às oito emoji de fogo',
  'Let’s meet on Friday at 8 🔥': 'Vamos marcar sexta às 8 🔥',
  'In your chat.|In your email.|In your code.|Anywhere.': 'No chat.|No e-mail.|No código.|Em tudo.',
  'fire emoji|crying laughing emoji|heart hands emoji': 'emoji de fogo|emoji chorando de rir|emoji de mãos de coração',
  'Say its name.': 'É só falar o nome.',
  'Hi Marcus, I just wanted to quickly check in and see whether there’s any chance you could maybe send me the file today.': 'Oi Marcos, eu só queria dar uma passadinha aqui pra ver se teria alguma chance de você talvez me mandar o arquivo hoje.',
  'Marcus, could you send me the file today?': 'Marcos, me manda o arquivo hoje?',
  'Play the film': 'Ver o vídeo',
  'Out very soon.': 'Sai muito em breve.',
  'Select anything.': 'Selecione qualquer coisa.', '“Make it shorter.”': '“Deixa mais curto.”',
  'times a week. Free.': 'vezes por semana. De graça.', 'Then it sleeps until Monday.': 'Aí ele dorme até segunda.',
  'It only listens after you tap. Your voice goes straight to Google to become words, and we never get it. On the free plan Google may learn from it, so keep secrets out.': 'Ele só ouve depois do seu toque. Sua voz vai direto para o Google virar palavras, e nunca chega até nós. No plano grátis, o Google pode aprender com ela, então não fale segredos.',
};
const asked = new URLSearchParams(location.search).get('lang') || navigator.languages?.[0] || navigator.language || 'en', pt = /^pt/i.test(asked);
const t = text => pt && PT[text] || text, $ = q => document.querySelector(q), all = (q, at = document) => [...at.querySelectorAll(q)];
document.documentElement.lang = pt ? 'pt-BR' : 'en';
document.title = t(document.title);
for (const el of all('[data-t]')) el.textContent = t(el.dataset.t);

const seg = (p, a, b) => clamp((p - a) / (b - a));
const split = (at, text) => { at.replaceChildren(...text.split(' ').map((w, i, a) => { const s = document.createElement('span'); s.textContent = w + (i < a.length - 1 ? ' ' : ''); return s; })); return [...at.children]; };
const box = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
const blur = (el, o, b = 0, move = '') => { el.style.opacity = o; el.style.filter = b > .1 && o > 0 ? `blur(${b}px)` : ''; el.style.transform = move; };
let W = innerWidth, H = innerHeight, small = W < 641;
const pad = () => parseFloat(getComputedStyle($('.hold')).paddingLeft);
let edge = pad();

const bars = new Bars(all('.bar'));
/** The voice: both bars dance in the corner. */
const dancing = (time, from = H * .1, to = H * .34) => [0, 1].map(i => { const w = clamp(W * .05, 26, 74), h = mix(from * (i ? .62 : 1), to, bars.dance(time, i)); return { x: W - edge - w / 2 - (1 - i) * w * 1.5, y: H * (small ? .97 : .93) - (small ? 76 : 0) - h / 2, w, h, r: 99, stiff: 260, loose: .7 }; });
const cursor = (x, y, h, on = true) => ({ x, y, w: clamp(h * .07, 5, 13), h: on ? h : 0, r: 99, stiff: 420, loose: .74 });
const gone = ({ x, y }) => ({ x, y, w: 0, h: 0, r: 99, stiff: 300, loose: 1 });
const blink = time => time % 1.06 < .62;

// ---- the name
const name = $('#name');
name.className = 'mark'; name.ariaLabel = 'Pallow';
name.innerHTML = '<span class="w">P</span><span class="w">a</span><i><b></b><b></b></i><span class="w">o</span><span class="w">w</span>';
const slots = all('b', name);
let ready = false, near = 0;
const top = { part: time => ready ? slots.map((s, i) => { const r = box(s), full = name.offsetHeight ? s.offsetHeight * (i ? .84 : 1) : 0, foot = r.y + r.h, h = full * (1 - .4 * clamp(near + bars.energy * .5) * (.5 + .5 * Math.sin(time * (8 + i * 3) + i * 2)) - .035 * (1 + Math.sin(time * 1.3 + i * 2))); return { x: r.x + r.w / 2, y: foot - h / 2, w: r.w, h, r: 99, stiff: 230, loose: .5 }; }) : [cursor(W / 2, H / 2, H * .16, blink(time)), gone({ x: W / 2, y: H / 2 })], draw() {} };
addEventListener('pointermove', e => { const r = box(slots[0]); near = Math.max(near, 1 - clamp(Math.hypot(e.clientX - r.x - r.w, e.clientY - r.y - r.h / 2) / (W * .28))); }, { passive: true });

// ---- one line that turns into a better one
function rewrite(section, from, to) {
  const at = $(section + ' .says'), a = document.createElement('p'), b = document.createElement('p');
  a.className = 'old'; b.ariaHidden = 'true';
  at.append(a, b);
  const old = split(a, from), clean = split(b, to), kept = match(old.map(o => o.textContent), clean.map(c => c.textContent)), stays = new Set(kept);
  let far = [];
  const measure = () => { far = clean.map((c, j) => kept[j] < 0 ? null : [old[kept[j]].offsetLeft - c.offsetLeft, old[kept[j]].offsetTop - c.offsetTop]); };
  /** What you didn't mean melts, and the rest closes in. */
  const turn = (p, show) => {
    old.forEach((o, i) => { const k = seg(p, i % 5 * .05, .3 + i % 5 * .05), s = show(i); if (stays.has(i)) blur(o, p > .3 ? 0 : s, (1 - s) * 12, `translateY(${(1 - s) * .3}em)`); else blur(o, s * (1 - k), (1 - s) * 12 + k * 16, `translateY(${(1 - s) * .3 - k * .12}em)`); });
    clean.forEach((c, j) => { const k = both(seg(p, .32 + j * .02, .8 + j * .02)); if (far[j]) blur(c, p > .3 ? 1 : 0, 0, k < 1 ? `translate(${far[j][0] * (1 - k)}px,${far[j][1] * (1 - k)}px)` : ''); else { const n = soft(seg(p, .72, 1)); blur(c, n, (1 - n) * 12, `scale(${mix(.7, 1, n)})`); } });
  };
  return { old, clean, measure, turn };
}
const under = (section, text, k) => { const el = $(section + ' .under'); if (el.textContent !== text) el.textContent = text; el.style.opacity = k; el.style.transform = `translateY(${(1 - k) * 18}px)`; };

const talk = rewrite('#ramble', t('uhm so let’s meet on tuesday no wait friday at like eight fire emoji'), t('Let’s meet on Friday at 8 🔥'));
const ramble = {
  measure: talk.measure,
  draw(p, speed) {
    const n = talk.old.length, said = seg(p, .02, .46) * (n + 1);
    talk.turn(seg(p, .54, .86), i => soft(clamp(said - i)));
    if (p < .5) { bars.voice = Math.max(bars.voice, clamp(speed * 9) * .8); bars.energy = Math.max(bars.energy, clamp(speed * 14)); }
    if (p < .52) under('#ramble', t('You talk.'), seg(p, .02, .07) * (1 - seg(p, .48, .52))); else under('#ramble', t('It types.'), seg(p, .55, .62));
  },
  part(time, p) {
    if (p < .8) return dancing(time);
    const r = box(talk.clean.at(-1)); return [cursor(r.x + r.w + r.h * .1, r.y + r.h / 2, r.h * .86, blink(time)), gone({ x: r.x + r.w, y: r.y + r.h / 2 })];
  },
};

// ---- the word the bar turns into another
const lines = t('In your chat.|In your email.|In your code.|Anywhere.').split('|').map(text => { const p = document.createElement('p'); $('.spots').append(p); return split(p, text); });
const step = p => { const x = clamp(p, 0, .9999) * lines.length, n = Math.floor(x); return [n, x - n]; };
const places = {
  draw(p) {
    const [n, q] = step(p), last = n === lines.length - 1;
    lines.forEach((words, i) => words.forEach((w, j) => {
      const same = j < words.length - 1 && i < lines.length - 1, home = same ? i === 0 : i;
      // The words in front stay where they are. Only the last one changes, under the bar.
      if (same) return blur(w, home && n < lines.length - 1 ? 1 - (n === lines.length - 2 ? seg(q, .82, .9) : 0) : 0, n === lines.length - 2 ? seg(q, .8, .9) * 14 : 0);
      const enter = i === n ? (i ? seg(q, 0, .1) : 1) : 0, leave = i === n && !last ? seg(q, .84, 1) : 0, k = enter * (1 - leave);
      blur(w, k, (1 - k) * 16);
    }));
  },
  part(time, p) {
    const [n, q] = step(p), words = lines[n], last = n === lines.length - 1, w = box(words.at(-1)), whole = n === lines.length - 2 ? box(words[0].parentNode) : null, line = lines[n];
    const first = whole ? box(line[0]) : w, y = w.y + w.h / 2, covers = last ? q < .16 && 0 : q > .46;
    const left = first.y === w.y ? first.x : w.x, width = w.x + w.w - left;
    return [covers ? { x: left + width / 2, y, w: width + w.h * .22, h: w.h * .98, r: w.h * .2, stiff: 300, loose: .84 } : cursor(w.x + w.w + w.h * .11, y, w.h * .84, q < .1 || blink(time)), gone({ x: w.x + w.w, y })];
  },
};

// ---- the bars clap, and the name becomes the emoji
const EMOJI = ['🔥', '😂', '🫶'], names = t('fire emoji|crying laughing emoji|heart hands emoji').split('|').map((text, i) => { const p = document.createElement('p'), e = document.createElement('i'); p.textContent = text; e.textContent = EMOJI[i]; $('.clap').append(p, e); return [p, e]; });
const clap = {
  draw(p) {
    const x = clamp(p, 0, .9999) * 3, n = Math.floor(x), q = x - n;
    names.forEach(([word, e], i) => {
      const squeeze = both(seg(q, .3, .46)), out = seg(q, .48, .66);
      blur(word, i === n && q < .46 ? (i ? seg(q, .04, .14) : 1) : 0, i === n && i ? (1 - seg(q, 0, .14)) * 12 : 0, `scaleX(${1 - squeeze * .96})`);
      const pop = 1 + 2.7 * (out - 1) ** 3 + 1.7 * (out - 1) ** 2, away = i < 2 ? seg(q, .92, 1) : 0;
      blur(e, i === n && q >= .46 ? 1 - away : 0, away * 20, `scale(${Math.max(0, pop) * (1 - away * .2)}) rotate(${(1 - out) * -14}deg)`);
    });
  },
  part(time, p) {
    const x = clamp(p, 0, .9999) * 3, n = Math.floor(x), q = x - n, [word, e] = names[n], squeeze = both(seg(q, .3, .46)), open = q < .46 ? 1 - squeeze : soft(seg(q, .47, .64)), wide = q < .46 ? word.offsetWidth : Math.min(e.offsetWidth * 1.1, W - 2 * edge - 50);
    const middle = box($('.clap')).y + H / 2, w = clamp(W * .03, 16, 48), h = q < .46 ? mix(word.offsetHeight * (small ? 1.25 : 1.35), H * .5, squeeze) : mix(H * .5, H * .36, open);
    return [-1, 1].map(s => ({ x: clamp(W / 2 + s * (wide / 2 * open + w * (.5 + open * .9)), w / 2 + 6, W - w / 2 - 6), y: middle, w, h: h * (1 + .04 * Math.sin(time * 2 + s)), r: 99, stiff: 520, loose: .72 }));
  },
};

// ---- select something and say what should change
const edit = rewrite('#change', t('Hi Marcus, I just wanted to quickly check in and see whether there’s any chance you could maybe send me the file today.'), t('Marcus, could you send me the file today?'));
const change = {
  measure: edit.measure,
  draw(p) {
    const n = edit.old.length, till = seg(p, .14, .4) * n, held = p < .66;
    edit.turn(seg(p, .64, .92), () => 1);
    edit.old.forEach((o, i) => { const k = held && i < Math.floor(till); o.style.background = k ? '#fff' : ''; o.style.color = k ? '#000' : ''; });
    if (p < .46) under('#change', t('Select anything.'), seg(p, .02, .08) * (1 - seg(p, .42, .46))); else under('#change', t('“Make it shorter.”'), seg(p, .48, .54));
    if (p > .47 && p < .64) { bars.voice = .75; bars.energy = 1; }
  },
  part(time, p) {
    const n = edit.old.length;
    if (p < .44) { const till = Math.floor(seg(p, .14, .4) * n), i = Math.max(0, till - 1), r = box(edit.old[i]); return [cursor(till ? r.x + r.w : r.x - r.h * .06, r.y + r.h / 2, r.h * .98, p > .14 || blink(time)), gone({ x: r.x, y: r.y })]; }
    if (p < .84) return dancing(time, H * .07, H * .24);
    const r = box(edit.clean.at(-1)); return [cursor(r.x + r.w + r.h * .12, r.y + r.h / 2, r.h * .9, blink(time)), gone({ x: r.x + r.w, y: r.y })];
  },
};

// ---- a very big week
const count = $('#count'), many = new Intl.NumberFormat(pt ? 'pt-BR' : 'en');
const week = {
  draw(p) {
    count.textContent = many.format(Math.round(5000 * soft(seg(p, .02, .5))));
    const down = seg(p, .74, .84); count.style.opacity = 1 - down * .75;
    if (p < .72) under('#week', t('times a week. Free.'), seg(p, .06, .14) * (1 - seg(p, .68, .72))); else under('#week', t('Then it sleeps until Monday.'), seg(p, .76, .84));
  },
  part(time, p) {
    const w = clamp(W * .05, 26, 74), up = soft(seg(p, .02, .5));
    // Out of words for this week, they lie down and sleep.
    if (p > .74) return [0, 1].map(i => ({ x: W - edge - w * 1.7, y: H * .93 - (small ? 86 : 0) - w / 2 - (1 - i) * w * 1.4 - Math.sin(time * 1.5 - i * .5) * 5, w: w * 3.4, h: w, r: 99, stiff: 130, loose: .62 }));
    return [0, 1].map(i => { const h = mix(H * .05, H * (small ? .34 : .4) * (i ? .72 : 1), up) * (1 + .05 * Math.sin(time * 2 + i * 2)); return { x: W - edge - w / 2 - (1 - i) * w * 1.5, y: H * .93 - (small ? 86 : 0) - h / 2, w, h, r: 99, stiff: 200, loose: .6 }; });
  },
};

// ---- the film
const film = $('video'), play = $('#play'), shape = $('#play svg'); let shut = false, hover = false;
play.ariaLabel = t('Play the film'); if (pt) film.src = '/pallow/filme.mp4';
play.onpointerenter = () => { hover = true; }; play.onpointerleave = () => { hover = false; };
play.onclick = () => {
  if (shut) return; shut = true; play.classList.add('shut'); film.controls = true; film.style.opacity = 1;
  const open = () => { play.hidden = false; shut = false; play.classList.remove('shut'); film.controls = false; film.style.opacity = 0; };
  film.play().then(() => { setTimeout(() => { play.hidden = true; }, 260); }, open);
  film.onended = () => { open(); film.load(); };
};
new IntersectionObserver(([e]) => { if (!e.isIntersecting) film.pause(); }).observe(film);
const show = {
  draw() {},
  part(time) {
    const r = box($('.screen')), x = r.x + r.w / 2, y = r.y + r.h / 2, w = clamp(r.w * .03, 9, 40), size = r.w * (small ? .3 : .19);
    if (play.hidden) return [gone({ x, y }), gone({ x, y })];
    const wide = shut ? w * .7 : size * (hover ? .98 : .86);
    return [-1, 1].map((s, i) => ({ x: x + s * wide, y, w, h: r.h * (shut ? .46 : .4) * (1 + .1 * Math.sin(time * 2.2 + i * 2)), r: 99, stiff: 420, loose: .66 }));
  },
};

// ---- take it home
// Without a release the buttons would lead nowhere.
const OUT = true;
const at = 'https://github.com/dotmoonAI/pallow/releases/latest/download/', agent = navigator.userAgent, yours = /android/i.test(agent) ? 'Android' : /windows/i.test(agent) ? 'Windows' : '';
const files = [['Windows', 'Pallow.exe'], ['Android', 'Pallow.apk']].sort((a, b) => (b[0] === yours) - (a[0] === yours)).map(([system, file]) => { const a = document.createElement('a'); if (OUT) a.href = at + file; a.textContent = system; a.translate = false; $('#files').append(a); return a; });
let over = null;
for (const a of files) { a.onpointerenter = a.onfocus = () => { over = a; }; a.onpointerleave = a.onblur = () => { over = null; }; }
if (!OUT) { const soon = document.createElement('p'); soon.className = 'soon'; soon.textContent = t('Out very soon.'); $('#note').before(soon); }
$('#note').textContent = t('It only listens after you tap. Your voice goes straight to Google to become words, and we never get it. On the free plan Google may learn from it, so keep secrets out.');
const get = { draw() {}, part(time) { const r = box(over ?? files[0]), y = r.y + r.h / 2; return [over ? { x: r.x + r.w / 2 - r.h * .02, y, w: r.w + r.h * .14, h: r.h * .94, r: r.h * .22, stiff: 340, loose: .8 } : cursor(r.x + r.w, y, r.h * .78, blink(time)), gone({ x: r.x + r.w, y })]; } };

// ---- scrolling plays it
const scenes = [['#top', top], ['#ramble', ramble], ['#places', places], ['#emoji', clap], ['#change', change], ['#week', week], ['#film', show], ['#get', get]].map(([q, scene]) => ({ ...scene, el: $(q), p: 0, from: 0, long: 1, last: -1 }));
function measure() {
  W = innerWidth; H = innerHeight; small = W < 641; edge = pad();
  for (const s of scenes) { s.measure?.(); s.from = s.el.offsetTop; s.long = Math.max(1, s.el.offsetHeight - H); s.last = -1; }
}
let y = scrollY;
function frame(ms, step) {
  const was = y; y = still.matches ? scrollY : mix(y, scrollY, 1 - Math.exp(-step * 13));
  near *= Math.exp(-step * 2.4);
  const speed = Math.abs(y - was) / H;
  for (const s of scenes) {
    s.p = still.matches ? .97 : clamp((y - s.from) / s.long);
    if (s.p !== s.last && y > s.from - H * 1.2 && y < s.from + s.long + H * 1.2) { s.last = s.p; s.draw(s.p, speed); }
  }
  bars.energy = Math.max(bars.energy, clamp(speed * 4));
  const now = scenes.findLast(s => scrollY >= s.from - H * .5) ?? scenes[0];
  bars.part = time => now.part(time, now.p);
}
addEventListener('resize', measure);
await document.fonts.load('600 100px Hanken');
measure();
document.fonts.ready.then(measure);
bars.put(0, { x: W / 2, y: H / 2, w: 8, h: 0 }); bars.put(1, { x: W / 2, y: H / 2, w: 0, h: 0 });
const letters = all('.w', name);
for (const l of letters) l.style.opacity = 0;
each(frame);
// It opens as a cursor, and the name is typed around it.
setTimeout(() => { ready = true; bars.energy = 1.4; pour([letters[1], letters[2], letters[0], letters[3]], { gap: 70, wait: 90 }); tween(900, k => { $('#lead').style.opacity = k; $('#lead').style.transform = `translateY(${(1 - k) * 26}px)`; }, { wait: 620 }); }, still.matches || scrollY > H / 2 ? 0 : 900);
document.documentElement.dataset.ready = '';
