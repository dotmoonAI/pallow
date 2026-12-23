// Everything that moves in the window: small animations, and the two bars that play every part.
export const still = matchMedia('(prefers-reduced-motion: reduce)');
export const mix = (a, b, k) => a + (b - a) * k;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const soft = k => 1 - (1 - k) ** 4;
export const both = k => k < .5 ? 8 * k ** 4 : 1 - (-2 * k + 2) ** 4 / 2;

const jobs = new Set();
let last = 0;
function frame(ms) {
  const step = Math.min(.05, (ms - last) / 1000 || .016);
  last = ms;
  for (const job of [...jobs]) job(ms, step);
  if (jobs.size) requestAnimationFrame(frame); else last = 0;
}
export function each(job) {
  if (!jobs.size) requestAnimationFrame(frame);
  jobs.add(job);
  return () => jobs.delete(job);
}
/** Calls `draw` with 0 to 1 for as long as it takes. A new one with the same `of` takes over from the old one. */
const owners = new WeakMap();
export function tween(ms, draw, { wait = 0, ease = soft, of } = {}) {
  owners.get(of)?.();
  if (still.matches) { draw(1); return Promise.resolve(); }
  return new Promise(done => {
    let from = null;
    if (!wait) draw(0);
    const stop = each(now => {
      from ??= now + wait;
      if (now < from) return;
      const k = clamp((now - from) / ms);
      draw(ease(k));
      if (k === 1) { stop(); done(); }
    });
    if (of) owners.set(of, () => { stop(); done(); });
  });
}
export const pause = ms => still.matches ? Promise.resolve() : new Promise(done => { let from; const stop = each(now => { from ??= now; if (now - from >= ms) { stop(); done(); } }); });

/** Words come in like something being said: up, and into focus. */
export const pour = (words, { wait = 0, gap = 22 } = {}) => Promise.all([...words].map((w, i) => {
  w.style.opacity = still.matches ? 1 : 0;
  return tween(620, k => { w.style.opacity = clamp(k * 1.3); w.style.transform = k === 1 ? '' : `translateY(${(1 - k) * .42}em)`; w.style.filter = k > .98 ? '' : `blur(${(1 - k) * 10}px)`; }, { wait: wait + i * gap, of: w });
}));
/** And they go the way "uhm" goes when Pallow cleans up. */
export const melt = (words, { gap = 7 } = {}) => Promise.all([...words].map((w, i) => {
  const was = +(w.style.opacity || 1);
  return tween(240, k => { w.style.opacity = was * (1 - k); w.style.filter = `blur(${k * 12}px)`; w.style.transform = `translateY(${-k * .1}em)`; }, { wait: (i * 5 % 9) * gap, ease: k => k, of: w });
}));

/** The two bars. `part` says where they should be, and they spring there. */
export class Bars {
  constructor(els) {
    this.all = els.map(el => ({ el, x: innerWidth / 2, y: innerHeight / 2, w: 0, h: 0, r: 99, o: 1, v: {} }));
    this.part = () => [{}, {}];
    this.energy = 0; this.voice = 0;
    each((ms, step) => this.move(ms / 1000, step));
  }
  put(i, to) { Object.assign(this.all[i], to, { v: {} }); }
  move(t, step) {
    this.energy *= Math.exp(-step * 2.2);
    this.voice *= Math.exp(-step * 5);
    this.part(t).forEach((to, i) => {
      const bar = this.all[i]; bar.r = Math.min(bar.r, Math.max(bar.w, 0) / 2, Math.max(bar.h, 0) / 2);
      const stiff = to.stiff ?? 210, loose = to.loose ?? .68;
      for (const p of ['x', 'y', 'w', 'h', 'r']) {
        if (to[p] == null) continue;
        if (still.matches) { bar[p] = to[p]; continue; }
        let v = bar.v[p] ?? 0;
        const n = Math.ceil(step / .006), d = step / n;
        for (let k = 0; k < n; k++) { v += (stiff * (to[p] - bar[p]) - 2 * loose * Math.sqrt(stiff) * v) * d; bar[p] += v * d; }
        bar.v[p] = v;
      }
      const w = Math.max(0, bar.w), h = Math.max(0, bar.h), s = bar.el.style;
      s.width = w + 'px'; s.height = h + 'px';
      s.transform = `translate(${bar.x - w / 2}px,${bar.y - h / 2}px)`;
      s.borderRadius = Math.min(bar.r, w / 2, h / 2) + 'px';
      s.opacity = to.o ?? 1;
    });
  }
  /** How tall a dancing bar is right now, from 0 to 1. */
  dance(t, i) {
    const life = clamp(this.energy * .6 + this.voice * 1.5), calm = .5 + .5 * Math.sin(t * 1.15 + i * 2.1);
    const wild = .5 + .3 * Math.sin(t * (9.2 + i * 2.3) + i) + .2 * Math.sin(t * (15.1 - i * 3) + 2 * i);
    return mix(calm * .3, .25 + wild * .75, life);
  }
}
