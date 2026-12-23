// Everything Pallow says, in English and Portuguese.
const PT = {
  // the window is this one sentence, and the words in it are the settings
  'Tap {key} and talk. I hear {language} on {mic}. I know {words}. I start {open}.': 'Aperte {key} e fale. Eu ouço {language} {mic}. Conheço {words}. Começo {open}.',
  'Tap the bars on your keyboard and talk. I hear {language}. I know {words}.': 'Toque nas barras do teclado e fale. Eu ouço {language}. Conheço {words}.',
  'Get {v}': 'Pegar a {v}', 'Looking…': 'Procurando…', 'You have the newest': 'Você já tem a mais nova', 'Open the download': 'Abra o que baixou', 'Bringing you {v}.': 'Trazendo a {v}.', 'This is {v}.': 'Esta é a {v}.',
  'That arrived broken, so I left it. Try again.': 'Chegou com defeito, então deixei pra lá. Tente de novo.', 'I can’t change my own file here. Move me to another folder.': 'Não consigo trocar meu arquivo aqui. Me mude para outra pasta.',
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
  // on a phone
  'See the two bars? Tap them, and say something.': 'Está vendo as duas barras? Toque nelas e fale alguma coisa.',
  'To write what you say, I need {micro} and {keyboard}.': 'Para escrever o que você fala, preciso {micro} e {keyboard}.',
  'your microphone': 'do seu microfone', 'your keyboard': 'do seu teclado',
  'I only listen after you tap. On your screen I only look at the box you write in, and never at passwords.': 'Só ouço depois do seu toque. Na sua tela, só olho a caixa em que você escreve, e nunca as senhas.',
  'Is the switch grey?': 'O botão está cinza?', 'Open app info': 'Abrir informações do app',
  'Phones do that to apps from outside a store. Tap the grey switch once. Then come back, tap here, tap the three dots at the top and choose “Allow restricted settings”.': 'O celular faz isso com apps de fora da loja. Toque uma vez no botão cinza. Depois volte, toque aqui, toque nos três pontinhos lá em cima e escolha “Permitir configurações restritas”.',
  'Copied. Paste it where you want': 'Copiado. Cole onde quiser',
  'This phone has no browser.': 'Este celular não tem navegador.',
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
