// Makes ui/emoji-names.js: what people call each emoji, in English and Portuguese.
//   node tools/emoji.mjs path/to/emojibase-data     (npm: emojibase-data, MIT)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { plain, SMALL } from '../ui/emoji.js';

const from = process.argv[2], read = name => JSON.parse(readFileSync(join(from, name), 'utf8'));
const en = read('en/data.json'), pt = new Map(read('pt/data.json').map(e => [e.hexcode, e])), codes = read('en/shortcodes/github.json');
// What people mean when they say just this. These win over everything else.
const MEANT = {
  '🌙': 'moon, lua', '☀️': 'sun, sol', '⭐': 'star, estrela', '❤️': 'heart, love, coração, amor', '💔': 'broken heart, heartbreak, coração partido', '🔥': 'fire, lit, fogo, foguinho',
  '😂': 'laughing, crying laughing, laughing crying, tears of joy, lol, laugh, rindo, risada, chorando de rir, rindo chorando', '🤣': 'rofl, rolling on the floor laughing, rolando de rir', '😭': 'crying, sobbing, cry, chorando, choro',
  '😊': 'smile, smiling, sorriso, sorrindo', '😀': 'happy, grinning, feliz', '🙂': 'smiley, slight smile', '😍': 'heart eyes, olhos de coração, apaixonado', '🥰': 'in love, hearts', '😘': 'kiss, blowing a kiss, beijo, beijinho', '😉': 'wink, winking, piscadinha, piscando',
  '😎': 'cool, sunglasses, óculos escuros, descolado', '🤔': 'thinking, hmm, pensando, pensativo', '🙄': 'eye roll, rolling eyes, revirando os olhos', '😢': 'sad, tear, triste', '😡': 'angry, mad, raiva, bravo, brava', '😱': 'scared, screaming, assustado, medo', '😴': 'sleeping, sleepy, dormindo, sono',
  '🤯': 'mind blown, exploding head, cabeça explodindo', '😅': 'nervous laugh, sweat, sweat smile, suando', '🥺': 'pleading, begging, puppy eyes, implorando', '😳': 'blushing, flushed, vergonha', '🤷': 'shrug, shrugging, dando de ombros', '🤦': 'facepalm, mão na cara', '🤡': 'clown, palhaço', '💀': 'skull, dead, caveira, morto', '👻': 'ghost, fantasma', '👽': 'alien, et', '🤖': 'robot, robô', '💩': 'poop, cocô',
  '👍': 'thumbs up, like, joinha, positivo, polegar para cima, legal', '👎': 'thumbs down, dislike, polegar para baixo', '👏': 'clap, clapping, applause, palmas, aplauso', '🙏': 'pray, praying, please, prayer hands, thank you, thanks, reza, rezando, por favor, obrigado, obrigada', '👋': 'wave, waving, hi, bye, tchau, oi, aceno', '👌': 'ok, okay, ok hand', '✌️': 'peace, peace sign, paz', '🤝': 'handshake, deal, aperto de mão', '💪': 'muscle, flex, strong, bíceps, força, músculo', '🫶': 'heart hands, mãos de coração', '🤞': 'fingers crossed, dedos cruzados', '👀': 'eyes, olhos, olhinhos', '👉': 'pointing right', '👈': 'pointing left', '🧠': 'brain, cérebro',
  '🎉': 'party, tada, celebration, congratulations, festa, parabéns', '🎂': 'cake, birthday, birthday cake, bolo, aniversário', '🎁': 'gift, present, presente', '🎄': 'christmas tree, christmas, tree of christmas, árvore de natal, natal', '🎅': 'santa, papai noel', '💯': '100, hundred, a hundred, one hundred, cem', '✨': 'sparkles, sparkle, brilho, brilhos', '✅': 'check, check mark, tick, green check, certo, feito', '❌': 'x, cross, wrong, red x, errado, xis', '⚠️': 'warning, aviso, atenção, cuidado', '❓': 'question mark, question, interrogação, pergunta', '❗': 'exclamation mark, exclamation, exclamação', '🚀': 'rocket, foguete', '💡': 'idea, light bulb, ideia, lâmpada', '💰': 'money, money bag, dinheiro', '⏰': 'alarm clock, alarm, clock, despertador, relógio', '📅': 'calendar, calendário', '📌': 'pin, alfinete', '📎': 'paperclip, clipe', '📞': 'phone, telefone', '📱': 'mobile, cell phone, smartphone, celular', '💻': 'laptop, computer, computador, notebook', '🎤': 'microphone, mic, microfone', '🎵': 'music, note, música', '🎮': 'game, controller, video game, jogo, videogame', '⚽': 'soccer, football, soccer ball, futebol, bola', '🏆': 'trophy, troféu', '🏠': 'house, home, casa', '🚗': 'car, carro', '✈️': 'plane, airplane, avião', '🌈': 'rainbow, arco-íris', '🌧️': 'rain, chuva', '⛄': 'snowman, boneco de neve', '❄️': 'snowflake, snow, neve', '⚡': 'lightning, zap, raio', '🌹': 'rose, rosa', '🌸': 'flower, cherry blossom, flor', '🌍': 'world, earth, globe, mundo, terra', '🌊': 'ocean, sea, onda, mar',
  '🐶': 'dog, puppy, cachorro, cachorrinho', '🐱': 'cat, kitty, gato, gatinho', '🐐': 'goat, bode, cabra', '🐍': 'snake, cobra', '🐒': 'monkey, macaco', '🙈': 'see no evil, monkey covering eyes', '🦋': 'butterfly, borboleta', '🍕': 'pizza', '🍔': 'burger, hamburger, hambúrguer', '☕': 'coffee, café', '🍺': 'beer, cerveja', '🍷': 'wine, vinho', '🍎': 'apple, maçã', '🇧🇷': 'brazil, brazilian flag, brasil', '🇺🇸': 'american flag, usa flag, estados unidos', '🏳️‍🌈': 'pride flag, rainbow flag, bandeira lgbt',
  '💜': 'purple heart, coração roxo', '💙': 'blue heart, coração azul', '💚': 'green heart, coração verde', '🖤': 'black heart, coração preto', '🤍': 'white heart, coração branco', '🫠': 'melting, melting face, derretendo', '🤓': 'nerd', '😈': 'devil, diabo, diabinho', '😇': 'angel, anjo', '🤮': 'vomit, puking, throwing up, vomitando', '🤢': 'sick, nauseated, enjoado', '😷': 'mask, máscara', '🥳': 'partying, party face', '🫡': 'salute, saluting, continência', '😬': 'grimace, grimacing, awkward', '😏': 'smirk, smirking', '🤗': 'hug, hugging, abraço', '🤫': 'shush, shh, quiet, silêncio', '🥲': 'smiling with tear', '🔨': 'hammer, martelo',
  '🏴‍☠️': 'pirate, pirate flag, pirata', '🤑': 'money face, money eyes', '🏖️': 'beach, praia', '🎩': 'hat, top hat, chapéu, cartola', '➡️': 'arrow, seta', '💎': 'diamond, gem, diamante', '🚫': 'no, forbidden, not allowed, proibido', '📺': 'tv, television, televisão', '😲': 'shocked, astonished, chocado', '😮': 'surprised, wow, open mouth, surpreso, surpresa', '🥱': 'bored, yawn, yawning, bocejo, entediado', '📧': 'mail, email, e-mail', '🏙️': 'city, cidade', '🐉': 'dragon, dragão', '📖': 'book, open book, livro', '⬛': 'black square, quadrado preto', '⬜': 'white square, quadrado branco', '🍃': 'leaf, leaves, folha, folhas', '🏅': 'medal, medalha', '👟': 'shoe, sneaker, tênis', '🌳': 'tree, árvore', '👑': 'crown, king, queen, coroa, rei, rainha', '🤠': 'cowboy, caubói', '⬅️': 'left arrow, seta para a esquerda', '😋': 'yummy, delicious, delícia', '🙃': 'upside down, de cabeça para baixo', '🦖': 'dinosaur, dinossauro', '🪩': 'disco ball, disco', '🔔': 'bell, sino', '🛠️': 'tools, ferramentas',
};
const EMPTY = new Set('face hand person man woman people symbol sign animal food body button mark object word rosto mão pessoa homem mulher símbolo animal comida corpo botão'.split(' ').map(plain));
const names = new Map(), take = (name, emoji) => { const key = plain(name); if (key && !names.has(key) && !EMPTY.has(key) && !SMALL.has(key)) names.set(key, emoji); };
// Portuguese ones may come after the word "emoji" too.
const english = new Set(en.flatMap(e => [e.label, ...e.tags ?? []]).flatMap(t => [plain(t), ...plain(t).split(' ')])), portuguese = new Set();
for (const [emoji, said] of Object.entries(MEANT)) for (const name of said.split(', ')) { take(name, emoji); if (!plain(name).split(' ').every(w => english.has(w))) portuguese.add(plain(name)); }
const all = en.filter(e => e.group !== undefined && e.group !== 2).sort((a, b) => a.order - b.order).map(e => ({ emoji: e.emoji, label: e.label, code: [codes[e.hexcode] ?? []].flat(), tags: e.tags ?? [], pt: pt.get(e.hexcode) }));
for (const e of all) {
  for (const label of [e.label, e.pt?.label].filter(Boolean)) {
    take(label, e.emoji);
    if (label === e.pt?.label && label !== e.label) portuguese.add(plain(label));
    const flag = /^(flag|bandeira): (.+)/.exec(label);
    if (flag) for (const way of flag[1] === 'flag' ? [`${flag[2]} flag`, `flag of ${flag[2]}`] : ['', 'da ', 'do ', 'de ', 'dos '].map(d => `bandeira ${d}${flag[2]}`)) take(way, e.emoji);
    take(label.replace(/ (face|sign|symbol|button)$/, ''), e.emoji);
    take(label.replace(/^(rosto|símbolo|botão)( de| com)? /, ''), e.emoji);
  }
}
for (const e of all) for (const code of e.code) if (/^[a-z_]{3,}$/.test(code)) take(code, e.emoji);
// Last, what it is about. The first emoji about something is usually the plain one.
for (const e of all) for (const tag of [...e.tags, ...(e.pt?.tags ?? [])]) if (tag.length > 2) take(tag, e.emoji);
const by = new Map();
for (const [name, emoji] of names) by.set(emoji, [...(by.get(emoji) ?? []), (portuguese.has(name) ? '*' : '') + name]);
writeFileSync(new URL('../ui/emoji-names.js', import.meta.url), `// Made by tools/emoji.mjs from emojibase-data (MIT, Miles Johnson). Each line: the emoji, and what people call it. The ones with a * may come after "emoji".\nexport default \`${[...by].map(([e, n]) => [e, ...n].join('|')).join('\n')}\`;\n`);
console.log(by.size, 'emojis,', names.size, 'names');
