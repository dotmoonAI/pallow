// Everything Pallow says, in English and Portuguese.
const PT = {
  // the window is this one sentence, and the words in it are the settings
  'Tap {key} and talk. I hear {language} on {mic}. I know {words}. I start {open}.': 'Aperte {key} e fale. Eu ouço {language} {mic}. Conheço {words}. Começo {open}.',
  'any language': 'qualquer idioma',
  'your usual mic': 'no microfone de sempre',
  'the names you teach me': 'os nomes que você me ensinar',
  '{a} and {b}': '{a} e {b}',
  '{n} more': 'mais {n}',
  'with your computer': 'com o computador',
  'when you ask': 'quando você pedir',
  'Now say something.': 'Agora fala alguma coisa.',
  'Language': 'Idioma', 'Microphone': 'Microfone', 'Words': 'Palavras', 'Key': 'Tecla',
  'Press a key.': 'Aperte uma tecla.',
  'Not that one.': 'Essa não.',
  'Add a word': 'Mais uma palavra',
  'Nothing like that': 'Nada assim',
  'Remove {word}': 'Tirar {word}',
  'You talk. It types.': 'Você fala. Ele digita.',
  'Continue with Google': 'Continuar com o Google',
  'Continue with GitHub': 'Continuar com o GitHub',
  'Finish in your browser.': 'Termine no navegador.',
  'Sign out': 'Sair', 'Close': 'Fechar', 'Back': 'Voltar',
  'Right Ctrl': 'Ctrl direito', 'Left Ctrl': 'Ctrl esquerdo', 'Right Shift': 'Shift direito', 'Left Shift': 'Shift esquerdo',
  'Right Alt': 'Alt direito', 'Left Alt': 'Alt esquerdo', 'Right Super': 'Super direito', 'Left Super': 'Super esquerdo',
  // the introduction
  'uhm so let’s meet on tuesday no wait friday at like eight fire emoji': 'ééé então vamos marcar na terça não pera sexta tipo às oito emoji de fogo',
  'Let’s meet on Friday at 8 🔥': 'Vamos marcar sexta às 8 🔥',
  'You talk.': 'Você fala.', 'It types.': 'Ele digita.', 'Skip': 'Pular', 'Later': 'Depois', 'Play the intro': 'Ver a abertura',
  'In your chat.|In your email.|In your code.|Anywhere.': 'Na conversa.|No e-mail.|No código.|Em tudo.',
  'Tap it, and say something.': 'Aperte e fale alguma coisa.',
  'I’m listening. Tap again when you’re done.': 'Estou ouvindo. Aperte de novo quando acabar.',
  'It works like this everywhere.': 'Funciona assim em todo lugar.',
  'Asleep until Monday': 'Dormindo até segunda', '{n} more until Monday': 'Mais {n} até segunda',
  // the pill
  'Didn’t catch that': 'Não entendi',
  'Your mic is silent': 'Seu microfone está mudo',
  'No microphone': 'Sem microfone',
  'You’re offline': 'Sem internet',
  'That didn’t work. Try again': 'Não deu certo. Tente de novo',
  // from the server and the computer
  'That’s your week. Back on Monday': 'Sua semana acabou. Volto na segunda',
  'The microphone is blocked': 'O microfone está bloqueado',
  'Sign in again': 'Entre de novo',
  'Too many people are talking. Give it a minute.': 'Muita gente falando. Espere um minuto.',
  'Sign-in failed.': 'Não deu para entrar.',
  'Sign-in took too long. Try again.': 'Demorou demais. Tente de novo.',
  'Wayland doesn’t let apps type for you. Pick Xorg when you sign in to your computer.': 'O Wayland não deixa apps digitarem por você. Escolha o Xorg ao entrar no computador.',
  'The computer didn’t allow that.': 'O computador não deixou.',
};
let portuguese = /^pt/i.test(navigator.language);
export const speak = yes => { portuguese = yes; document.documentElement.lang = yes ? 'pt-BR' : 'en'; };
export const raw = text => (portuguese && PT[text]) || text;
export const say = (text, given = {}) => raw(text).replace(/\{(\w+)\}/g, (_, k) => given[k] ?? '');
export const inPortuguese = () => portuguese;

/** What a key is called on the keyboard. */
export function keyName(code) {
  const side = /^(Control|Shift|Alt|Meta)(Left|Right)$/.exec(code);
  if (side) return say(`${side[2]} ${{ Control: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Meta: 'Super' }[side[1]]}`);
  return { CapsLock: 'Caps Lock', ScrollLock: 'Scroll Lock', ContextMenu: 'Menu' }[code] ?? code;
}
