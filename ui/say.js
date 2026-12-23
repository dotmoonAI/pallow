// Words while they are being said. They come in one by one, and what you didn't mean melts away.
import { clamp, mix, tween } from './motion.js';

const plain = word => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || word;
/** Which old words are still there: for each new one the number of its old one, or -1. */
export function match(from, to) {
  const a = from.map(plain), b = to.map(plain), n = a.length, m = b.length;
  const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const kept = Array(m).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) if (a[i] === b[j]) kept[j++] = i++; else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++;
  return kept;
}

const ruler = document.createElement('canvas').getContext('2d');

export class Say {
  /** Only the last words can be seen, so only those are kept. */
  constructor(at, most = 70) { this.at = at; this.most = most; this.list = []; this.width = 0; }
  size(text) {
    const style = getComputedStyle(this.at);
    ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return ruler.measureText(text).width + text.length * (parseFloat(style.letterSpacing) || 0);
  }
  add(word, before, wait = 0) {
    const el = document.createElement('div'), own = document.createElement('span');
    el.className = 't'; el.append(own); el.style.width = 0;
    this.at.insertBefore(el, before?.el ?? null);
    const one = { word, el, own, wide: 0, now: 0, gone: false };
    this.name(one, word, wait);
    own.style.opacity = 0;
    tween(360, k => { own.style.opacity = clamp(k * 1.2); own.style.transform = k === 1 ? '' : `translateY(${(1 - k) * .5}em)`; own.style.filter = k > .97 ? '' : `blur(${(1 - k) * 5}px)`; }, { wait, of: own });
    return one;
  }
  name(one, word, wait = 0) {
    one.word = word;
    one.own.textContent = word;
    const from = one.now;
    one.wide = this.size(word + ' ');
    tween(320, k => { one.now = mix(from, one.wide, k); one.el.style.width = one.now + 'px'; }, { wait, of: one });
  }
  melt(one, wait) {
    const from = one.now;
    one.gone = true; one.wide = 0;
    tween(300, k => { one.own.style.opacity = 1 - k; one.own.style.filter = `blur(${k * 8}px)`; one.own.style.transform = `translateY(${-k * .15}em)`; }, { wait, ease: k => k, of: one.own });
    tween(360, k => { one.now = from * (1 - k); one.el.style.width = one.now + 'px'; if (k === 1) one.el.remove(); }, { wait: wait + 90, of: one });
  }
  /** Shows these words now. `slow` lets you watch what goes. */
  set(text, slow = false) {
    const words = text.split(/\s+/).filter(Boolean).slice(-this.most), old = this.list, kept = match(old.map(o => o.word), words);
    const stays = new Set(kept);
    old.forEach((one, i) => { if (!stays.has(i)) this.melt(one, slow ? i * 14 : 0); });
    let next = null, late = 0;
    const fresh = [];
    for (let j = words.length - 1; j >= 0; j--) {
      const was = kept[j] >= 0 ? old[kept[j]] : null;
      if (was) { if (was.word !== words[j]) this.name(was, words[j], slow ? 160 : 0); next = was; }
      else next = this.add(words[j], next, slow ? 160 : Math.min(3, late++) * 45);
      fresh.unshift(next);
    }
    this.list = fresh;
    this.width = fresh.reduce((sum, o) => sum + o.wide, 0) - (fresh.length ? this.size(' ') : 0);
  }
  clear() { this.at.replaceChildren(); this.list = []; this.width = 0; }
}
