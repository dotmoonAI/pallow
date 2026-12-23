// The microphone, and the line to Google's live transcription. What you say goes there and nowhere else.
const RATE = 16000;

export class Mic {
  /** Opens the microphone you chose, or the usual one. `heard` gets each piece of sound and how loud it is. */
  async open(name, heard) {
    const how = { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true };
    let id;
    if (name) id = (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === 'audioinput' && d.label === name)?.deviceId;
    this.closed = false;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...how, ...(id && { deviceId: { exact: id } }) } });
    if (this.closed) return stream.getTracks().forEach(t => t.stop());
    this.stream = stream;
    const context = this.context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule('mic.js');
    if (this.closed) return;
    const ear = new AudioWorkletNode(context, 'mic', { numberOfOutputs: 0 });
    ear.port.onmessage = ({ data }) => {
      if (this.closed) return;
      const out = new Int16Array(data.length);
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const v = Math.max(-1, Math.min(1, data[i])); out[i] = v * 32767; sum += v * v; }
      heard(new Uint8Array(out.buffer), Math.sqrt(sum / data.length));
    };
    context.createMediaStreamSource(stream).connect(ear);
    await context.resume();
  }
  close() {
    this.closed = true;
    this.stream?.getTracks().forEach(t => t.stop());
    this.context?.close().catch(() => {});
    this.stream = this.context = null;
  }
}

const base64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const wait = ms => new Promise(done => setTimeout(done, ms));

/** One take, from the first word to the finished text. If the line breaks it calls again and says it all once more. */
export class Take {
  constructor(door, { partial, failed }) {
    this.id = crypto.randomUUID(); this.door = door; this.partial = partial; this.failed = failed;
    this.sound = []; this.sent = 0; this.ready = false; this.ended = false; this.over = false; this.guess = '';
    this.done = new Promise((yes, no) => { this.yes = yes; this.no = no; });
    this.done.catch(() => {});
    this.run();
  }
  hear(piece) { if (!this.ended) { this.sound.push(piece); this.flow(); } }
  flow() {
    if (!this.ready) return;
    // A tenth of a second at a time, except when catching up.
    while (this.sound.length - this.sent >= (this.ended ? 1 : 2)) {
      const some = this.sound.slice(this.sent, this.sent + 8), all = new Uint8Array(some.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of some) { all.set(p, at); at += p.length; }
      this.sent += some.length;
      this.send({ realtimeInput: { audio: { data: base64(all), mimeType: `audio/pcm;rate=${RATE}` } } });
    }
    if (this.ended && !this.told) { this.told = true; this.send({ realtimeInput: { activityEnd: {} } }); }
  }
  send(message) { if (this.line?.readyState === 1) this.line.send(JSON.stringify(message)); }
  async run() {
    let why = 'That didn’t work. Try again';
    for (let go = 0; go < 3 && !this.over; go++) {
      if (go) await wait(250 * go);
      try { return this.finish(await this.call()); }
      catch (e) {
        if (this.over) return;
        this.line?.close();
        if (typeof e === 'string') { why = e; if (!/work/.test(e)) break; }
      }
    }
    if (this.over) return;
    // Better the words as they were said than none at all.
    if (this.guess) return this.ended ? this.finish(this.guess) : (this.broken = why);
    this.over = true;
    this.no(why); this.failed?.(why);
  }
  async call() {
    const { url, hello } = await this.door(this.id);
    if (this.over) throw null;
    this.ready = this.told = false; this.sent = 0;
    const line = this.line = new WebSocket(url);
    line.binaryType = 'arraybuffer';
    return new Promise((yes, no) => {
      let clock = setTimeout(no, 7000);
      this.hurry = () => { clearTimeout(clock); clock = setTimeout(no, 8000); };
      line.onopen = () => line.send(JSON.stringify(hello));
      line.onerror = line.onclose = () => { clearTimeout(clock); this.ready = false; no(); };
      line.onmessage = ({ data }) => {
        const message = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data));
        if (message.setupComplete) {
          clearTimeout(clock);
          this.send({ realtimeInput: { activityStart: {} } });
          this.ready = true;
          this.flow();
          if (this.ended) this.hurry();
        }
        const said = message.serverContent;
        if (said?.interimInputTranscription) { this.guess = said.interimInputTranscription.text ?? ''; if (!this.ended) this.partial(this.guess); }
        if (said?.inputTranscription && this.ended) this.final = said.inputTranscription.text ?? '';
        // Sometimes it comes in pieces, each with everything so far. The last one counts.
        if (this.ended && (said?.generationComplete || said?.turnComplete)) { clearTimeout(clock); line.onclose = null; yes(this.final ?? this.guess); }
      };
    });
  }
  finish(text) { if (this.over) return; this.over = true; this.line?.close(); this.yes(text.trim()); }
  /** You are done talking. The finished text comes from what this gives back. */
  end() {
    this.ended = true;
    if (this.broken) this.finish(this.guess); else { this.flow(); this.hurry?.(); }
    return this.done;
  }
  drop() { this.over = true; this.line?.close(); this.yes(null); }
}
