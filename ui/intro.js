// The introduction. First it shows what Pallow does, then you do it yourself. The two bars play the voice, the cursor and the key.
import { both, clamp, melt, mix, pause, pour, tween } from './motion.js';
import { match } from './say.js';
import { raw, say } from './words.js';

/** What the window lends it: the bars, and what they can do. */
export function make({ bars, box, cursor, gone, dancing }) {
  const at = document.getElementById('tale'), line = document.getElementById('line'), under = document.getElementById('under'), skip = document.getElementById('skip');
  let turn = 0, end = () => {};
  /** Stops the scene it is in when you skip. */
  const alive = my => { if (my !== turn) throw 'skipped'; };
  const wait = async (my, ms) => { await pause(ms); alive(my); };
  const spans = (text, to = line) => { to.replaceChildren(...text.split(' ').map((w, i, all) => { const s = document.createElement('span'); s.className = 'w'; s.textContent = w + (i < all.length - 1 ? ' ' : ''); return s; })); return [...to.children]; };
  const whisper = async text => { await tween(180, k => { under.style.opacity = 1 - k; }, { of: under }); under.textContent = text; tween(620, k => { under.style.opacity = k; under.style.transform = `translateY(${(1 - k) * 16}px)`; }, { of: under }); };

  /** Somebody rambles. Then only what they meant is left. */
  async function ramble(my) {
    line.className = 'ramble';
    const words = spans(raw('uhm so let’s meet on tuesday no wait friday at like eight fire emoji')), first = box(words[0]);
    for (const w of words) w.style.opacity = 0;
    const from = performance.now(), blink = () => [cursor(first.x + 2, first.y + first.h / 2, (performance.now() - from) % 760 < 460), gone({ x: first.x + 2, y: first.y + first.h / 2 })];
    bars.put(0, { ...blink()[0], h: 0 }); bars.put(1, { ...blink()[1] });
    bars.part = blink;
    await wait(my, 1300);
    bars.part = dancing;
    bars.energy = 1.3;
    whisper(say('You talk.'));
    await wait(my, 420);
    for (const [i, w] of words.entries()) {
      bars.voice = .55 + (i * 7 % 5) * .1; bars.energy = .8;
      pour([w]);
      await wait(my, 150 + (i * 5 % 4) * 52 + (i === 0 || i === 6 ? 230 : 0));
    }
    await wait(my, 700);
    // The clean line lies where it will end up, unseen. The words that stay walk there.
    const old = words.map(w => ({ el: w, text: w.textContent.trim(), ...box(w) })), ghost = document.createElement('p');
    ghost.id = 'ghost'; ghost.className = 'ramble'; at.append(ghost);
    const clean = spans(raw('Let’s meet on Friday at 8 🔥'), ghost), kept = match(old.map(o => o.text), clean.map(c => c.textContent.trim())), stays = new Set(kept);
    clean.forEach(c => { c.style.opacity = 0; });
    whisper(say('It types.'));
    bars.energy = .5;
    melt(words.filter((_, i) => !stays.has(i)), { gap: 26 });
    await wait(my, 330);
    clean.forEach((c, j) => {
      if (kept[j] < 0) return void pour([c], { wait: 420 });
      const o = old[kept[j]], to = box(c);
      o.el.style.opacity = 0; c.style.opacity = 1;
      tween(780, k => { c.style.transform = k === 1 ? '' : `translate(${(o.x - to.x) * (1 - k)}px,${(o.y - to.y) * (1 - k)}px)`; }, { wait: j * 24, ease: both });
    });
    await wait(my, 2500);
    // The bar comes over, wipes the line, and is a cursor again.
    const all = box(ghost);
    bars.part = () => [{ x: all.x + 4, y: all.y + all.h / 2, w: 8, h: all.h * .9, r: 99, stiff: 120, loose: .8 }, gone({ x: innerWidth - 100, y: innerHeight / 2 })];
    await wait(my, 260);
    await melt([...clean].reverse(), { gap: 16 });
    ghost.remove(); line.replaceChildren();
    alive(my);
  }

  /** A word, picked by the bar, that turns into the next one. */
  async function places(my) {
    line.className = 'places';
    under.style.opacity = 0;
    const all = raw('In your chat.|In your email.|In your code.|Anywhere.').split('|');
    let mode = 0, last = null;
    const spot = () => { const r = last ? box(last) : { x: 54, w: 0, y: innerHeight / 2 - 60, h: 120 }; return r; };
    // As a cursor it stands behind the word. To pick the word it covers it.
    bars.part = t => { const r = spot(), y = r.y + r.h / 2; return [mode ? { x: r.x + r.w / 2, y, w: r.w + 26, h: r.h * .96, r: 22, stiff: 330, loose: .8 } : { x: r.x + r.w + 14, y, w: 9, h: r.h * .8, r: 99, stiff: 380, loose: .72 }, gone({ x: r.x + r.w, y })]; };
    for (const [n, text] of all.entries()) {
      const words = spans(text);
      last = words.at(-1);
      const same = n && n < all.length - 1 && all[n - 1].split(' ').length === words.length;
      mode = 0;
      pour(same ? [last] : words, { gap: 60 });
      await wait(my, n === all.length - 1 ? 1500 : n ? 640 : 980);
      if (n === all.length - 1) break;
      // The last one replaces all of it.
      if (n === all.length - 2) last = line;
      mode = 1;
      await wait(my, 270);
      if (last === line) await melt(words, { gap: 4 }); else await melt([last]);
      alive(my);
    }
    mode = 0;
    await melt([...line.children]);
    line.replaceChildren();
    last = null;
  }

  async function play() {
    const my = ++turn;
    skip.textContent = say('Skip');
    under.style.opacity = 0;
    tween(700, k => { skip.style.opacity = k; }, { wait: 1500, of: skip });
    const skipped = new Promise(done => { end = done; });
    const leave = async () => { turn++; end(); };
    const key = e => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); leave(); } };
    skip.onclick = leave;
    addEventListener('keydown', key, true);
    await Promise.race([ramble(my).then(() => places(my)).catch(e => { if (e !== 'skipped') console.error(e); }), skipped]);
    turn++;
    removeEventListener('keydown', key, true);
    tween(200, k => { skip.style.opacity = 1 - k; under.style.opacity = Math.min(under.style.opacity, 1 - k); }, { of: skip });
    await melt([...at.querySelectorAll('.w')], { gap: 3 });
    at.querySelector('#ghost')?.remove(); line.replaceChildren();
  }
  return { play };
}
