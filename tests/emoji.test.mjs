import assert from 'node:assert/strict';
import test from 'node:test';
import { emojis } from '../ui/emoji.js';

const said = {
  'Nice work, fire emoji.': 'Nice work 🔥',
  'Nice work. Fire emoji. See you tomorrow.': 'Nice work. 🔥 See you tomorrow.',
  'Good morning sun emoji how are you?': 'Good morning ☀️ how are you?',
  'That is so funny crying laughing emoji': 'That is so funny 😂',
  'Three fire emojis': '🔥🔥🔥', 'Yes! 3 red heart emojis.': 'Yes! ❤️❤️❤️',
  'Fire emoji, fire emoji, rocket emoji.': '🔥🔥🚀',
  'Thumbs-up emoji': '👍', 'Moon emoji': '🌙', 'Happy birthday, birthday cake emoji!': 'Happy birthday 🎂',
  'Go Brazil flag emoji': 'Go 🇧🇷', 'Go Brazil, Brazilian flag emoji.': 'Go Brazil 🇧🇷',
  'Are you coming, eyes emoji?': 'Are you coming 👀?',
  '100 emoji': '💯',
  // Talking about emojis.
  'He sent me a fire emoji.': 'He sent me a fire emoji.', 'I love emojis.': 'I love emojis.', 'The new emoji is great.': 'The new emoji is great.',
  'What does this emoji mean?': 'What does this emoji mean?', 'Do emojis work?': 'Do emojis work?', 'My favorite emoji is the moon.': 'My favorite emoji is the moon.', 'Send that skull emoji again.': 'Send that skull emoji again.',
  'Which emoji works best?': 'Which emoji works best?', 'Add emoji support.': 'Add emoji support.', 'An emoji with a face.': 'An emoji with a face.', 'Emoji is a Japanese word.': 'Emoji is a Japanese word.', 'The emoji of the year': 'The emoji of the year',
  // Portuguese.
  'Boa noite, emoji de lua.': 'Boa noite 🌙', 'Te amo, emoji de coração.': 'Te amo ❤️', 'Kkkk emoji chorando de rir': 'Kkkk 😂', 'Três emojis de fogo.': '🔥🔥🔥', 'Que triste, emoji de coração partido. Até amanhã.': 'Que triste 💔 Até amanhã.',
  'Emoji de foguinho': '🔥', 'Bora, emoji da bandeira do Brasil!': 'Bora 🇧🇷', 'Ele mandou um emoji de fogo.': 'Ele mandou um emoji de fogo.', 'Boa noite, lua emoji': 'Boa noite 🌙', 'Esse emoji é bonito.': 'Esse emoji é bonito.', 'O emoji de coração sumiu.': 'O emoji de coração sumiu.', 'Emoji coração': '❤️', 'Emojis funcionam?': 'Emojis funcionam?',
  // The AI was quicker.
  'Nice 🔥 emoji': 'Nice 🔥', 'Nice 🔥': 'Nice 🔥',
  'No such\n\nthing here': 'No such\n\nthing here', 'First line.\n\nRocket emoji': 'First line.\n\n🚀',
};
for (const [from, to] of Object.entries(said)) test(from, async () => assert.equal(await emojis(from), to));
