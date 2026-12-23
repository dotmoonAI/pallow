<img src=".github/images/pallow.svg" width="100%" alt="Pallow. You say: uhm so let’s meet on tuesday no wait friday at like eight, fire emoji. It types: Let’s meet on Friday at 8 🔥">

<div align="center">

# You talk. It types.

[See it on the website](https://dotmoon.vercel.app/pallow) · Made by [DotMoon](https://dotmoon.vercel.app)

**Download for [Windows](https://github.com/dotmoonAI/pallow/releases/latest/download/Pallow.exe) or [Android](https://github.com/dotmoonAI/pallow/releases/latest/download/Pallow.apk).** Free.

</div>

<br>

<img src=".github/images/anywhere.svg" width="100%" alt="In your chat. In your email. In your code. Anywhere.">

Tap <kbd>Right Ctrl</kbd>, talk, and tap it again. On your phone, tap the two bars by your keyboard. Your words land where your cursor is, in whatever app you're in.

You can mumble, stop halfway and change your mind. Pallow writes what you meant.

| You say | It types |
| :-- | :-- |
| uhm so let's meet on tuesday no wait friday | Let's meet on Friday |
| nice work fire emoji fire emoji | Nice work 🔥🔥 |
| *select a sentence, then* make this friendlier | the same sentence, friendlier |

It hears any language you speak, and you can teach it the names it keeps getting wrong. <kbd>Esc</kbd> forgets what you just said.

<br>

<img src=".github/images/passwords.svg" width="100%" alt="While a password is typed, Pallow's two bars close like eyes.">

It looks away from passwords. It also only listens between your two taps, never before and never after.

Your voice goes straight from your device to Google, which turns it into words. It never passes through us. We use Google's free plan, so Google may keep what it hears and people there may read it. Don't tell it secrets. [Everything else about privacy](https://dotmoon.vercel.app/pallow/privacy) is one short page.

<br>

## The first time

**On Windows**, Pallow is too new for Windows to know it. If a blue window says "Windows protected your PC", click **More info**, then **Run anyway**.

**On Android**, it needs your microphone, and the permission Android calls Accessibility, which is how it types for you. If that switch is grey, tap it once, go back to Pallow, and it shows you the way.

Only do this with a Pallow from here or from [the website](https://dotmoon.vercel.app/pallow).

## Inside

The Windows app is Rust, the Android app is Kotlin, and the two bars are the whole interface: they are the l's in the name, your voice, the cursor and the loading bar.

```bash
cargo run
```

```bash
cd android && ./gradlew assembleDebug
```

Every change is tested by a script that opens the real app, taps the key, and reads what came out.
