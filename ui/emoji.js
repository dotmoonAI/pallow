// "Nice work, fire emoji" becomes "Nice work 🔥". You say its name and then "emoji", or in Portuguese "emoji de fogo".

export const plain = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’'“”":!]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const many = word => COUNT[plain(word ?? '')] ?? (/^([2-9]|10)$/.test(word ?? '') ? +word : 0);
// "He sent a fire emoji" is about an emoji. Saying one has nothing in front of its name.
export const SMALL = new Set('a an the this that these those my your his her our their no any some every each which what another same um uma o os as esse essa este esta aquele aquela meu minha seu sua nenhum algum cada qual outro outra mesmo mesma i me it we he she they you is was are be do does can will not yes sim nao eu ele ela'.split(' '));
// Words that say something about emojis in general.
const VAGUE = new Set('new favorite favourite best right left more most free good bad funny cute big small next last first only other just use using send add and or is of with for novo nova melhor mais unico usar mandar e ou com para de do da'.split(' '));

let names, after;
async function load() {
  if (names) return;
  after = new Set();
  names = new Map((await import('./emoji-names.js')).default.split('\n').flatMap(line => { const [emoji, ...all] = line.split('|'); return all.map(name => { if (name[0] === '*') after.add(name = name.slice(1)); return [name, emoji]; }); }));
}

/** Turns the emojis you said into emojis. */
export async function emojis(text) {
  if (!/emoji/i.test(text)) return text;
  await load();
  // Words with the spaces behind them, so that what stays, stays exactly the same.
  const words = [...text.matchAll(/(\S+)(\s*)/g)].map(m => ({ word: m[1], gap: m[2] })), isEmoji = w => /^[“"(]?emojis?[”").,!?;:…]*$/i.test(w);
  const ends = w => /[.,!?;:…]["”)]*$/.test(w);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const here = words[i];
    if (!isEmoji(here.word)) { out.push(here); continue; }
    // The AI may have written the emoji already.
    if (out.length && /^\p{Extended_Pictographic}/u.test(out.at(-1).word) && !ends(out.at(-1).word) && !out.at(-1).made) { out.at(-1).gap = here.gap; out.at(-1).made = true; continue; }
    const plural = /emojis/i.test(here.word);
    let found = null, about = false;
    // In front of it: "crying laughing emoji". The longest name that is one wins.
    for (let n = Math.min(6, out.length); n > 0 && !found; n--) {
      const part = out.slice(-n);
      if (part.some((p, k) => p.made || k < n - 1 && ends(p.word)) || ends(part.at(-1).word)) continue;
      const name = plain(part.map(p => p.word).join(' ')), emoji = names.get(name);
      if (!emoji || VAGUE.has(name)) continue;
      const before = out.at(-n - 1)?.word, count = many(before), loose = before && ends(before);
      if (!loose && before && SMALL.has(plain(before))) { about = true; break; }
      if (plural && !count) break;
      found = { emoji, count: count || 1, from: out.length - n - (count ? 1 : 0), to: i };
    }
    // Behind it: "emoji de coração partido".
    const last = out.at(-1), count = last && !ends(last.word) ? many(last.word) : 0;
    if (!found && !about && !ends(here.word) && !(last && !ends(last.word) && SMALL.has(plain(last.word))) && (!plural || count)) {
      const skip = /^(de|do|da|dos|das|com)$/i.test(words[i + 1]?.word ?? '') ? 1 : 0;
      for (let n = 6; n > 0 && !found; n--) {
        const part = words.slice(i + 1 + skip, i + 1 + skip + n);
        if (part.length < n || part.some((p, k) => isEmoji(p.word) || k < n - 1 && ends(p.word))) continue;
        const name = plain(part.map(p => p.word).join(' ')), emoji = names.get(name);
        if (emoji && !VAGUE.has(name) && (skip || after.has(name))) found = { emoji, count: count || 1, from: out.length - (count ? 1 : 0), to: i + skip + n };
      }
    }
    if (!found) { out.push(here); continue; }
    out.length = found.from;
    const before = out.at(-1), tail = words[found.to];
    // "Nice work, 🔥." reads better without the comma and the dot. Several in a row stick together.
    if (before?.made) before.gap = ''; else if (before) before.word = before.word.replace(/,$/, '');
    out.push({ word: found.emoji.repeat(found.count) + (/[?]/.test(tail.word) ? '?' : ''), gap: tail.gap, made: true });
    i = found.to;
  }
  return out.map(o => o.word + o.gap).join('').trimEnd();
}
