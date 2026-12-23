// The name. Its two l's are bars that move with a voice.
/** Puts the name in `at`. Give `level` to the function it returns, from 0 to 1, and the bars follow it. */
export function mark(at) {
  at.classList.add('mark');
  at.setAttribute('aria-label', 'Pallow');
  at.innerHTML = '<span aria-hidden="true">Pa<i><b></b><b></b></i>ow</span>';
  const bars = [...at.querySelectorAll('b')], rest = [1, .84], now = [1, .84];
  let voice = 0, heard = 0, running = false;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function draw(ms) {
    const t = ms / 1000;
    voice += (heard - voice) * .3;
    heard *= .92;
    let moving = voice > .004;
    bars.forEach((bar, i) => {
      const lively = .34 + .66 * (.5 + .5 * Math.sin(t * (13 + i * 4) + i * 2));
      const to = voice > .01 ? rest[i] + (Math.max(.3, lively) - rest[i]) * Math.min(1, voice * 2.4) : rest[i];
      now[i] += (to - now[i]) * .28;
      if (Math.abs(rest[i] - now[i]) > .002) moving = true;
      bar.style.transform = `scaleY(${now[i].toFixed(3)})`;
    });
    if (moving) requestAnimationFrame(draw); else running = false;
  }
  return level => {
    if (still.matches) return;
    heard = Math.max(heard, level);
    if (!running && heard > .01) { running = true; requestAnimationFrame(draw); }
  };
}
