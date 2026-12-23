// A pretend server: the sign-in, the door, and a line that "hears" what the test tells it to.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

/** What the next take will hear: the words as they come, and the clean text. `trouble` can be 'busy' (breaks once), 'dead', 'used up', 'silent'. */
export const next = { raw: 'uhm so I think we should uh meet on tuesday no wednesday at three', clean: 'So I think we should meet on Wednesday at 3.', trouble: '', left: 4200 };
export const seen = { doors: [], bytes: [], starts: 0, ends: 0 };

/** What is in the text box of the page at /notes, and in its password box. */
export const pad = { open: false, text: ['', ''] };
const NOTES = `<!DOCTYPE html><meta charset=utf-8><title>Notes</title><style>body{margin:40px;font:21px sans-serif}textarea{display:block;width:90%;height:200px;font:inherit;border:0;outline:0}</style><textarea autofocus></textarea><input type=password><script>const [t,p]=[document.querySelector('textarea'),document.querySelector('input')];const tell=()=>fetch('/notes',{method:'POST',body:JSON.stringify([t.value,p.value])});oninput=tell;tell();addEventListener('keydown',e=>{if(e.key==='Tab'&&e.ctrlKey||e.key==='F2'){e.preventDefault();(document.activeElement===t?p:t).focus()}})</script>`;

const frame = data => {
  const body = Buffer.from(data), head = body.length < 126 ? Buffer.from([0x82, body.length]) : Buffer.from([0x82, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
};
function line(q, socket) {
  const key = createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
  const plan = { ...next }, words = plan.raw.split(' '), say = m => socket.writable && socket.write(frame(JSON.stringify(m)));
  let held = Buffer.alloc(0), clock, at = 0, bytes = 0;
  socket.on('error', () => {}).on('close', () => clearInterval(clock));
  socket.on('data', data => {
    held = Buffer.concat([held, data]);
    for (;;) {
      if (held.length < 2) return;
      let size = held[1] & 127, from = 2;
      if (size === 126) { if (held.length < 4) return; size = held.readUInt16BE(2); from = 4; } else if (size === 127) { if (held.length < 10) return; size = Number(held.readBigUInt64BE(2)); from = 10; }
      if (held.length < from + 4 + size) return;
      const mask = held.subarray(from, from + 4), body = Buffer.from(held.subarray(from + 4, from + 4 + size)).map((b, i) => b ^ mask[i & 3]), kind = held[0] & 15;
      held = held.subarray(from + 4 + size);
      if (kind === 8) return socket.end();
      const m = JSON.parse(body), real = m.realtimeInput;
      if (m.setup) setTimeout(() => say({ setupComplete: {} }), 200);
      if (real?.activityStart) {
        seen.starts++;
        if (next.trouble === 'busy') { next.trouble = ''; return setTimeout(() => socket.end(Buffer.from([0x88, 2, 3, 0xf3])), 500); }
        clock = setInterval(() => { if (bytes > 6000 && at < words.length) say({ serverContent: { interimInputTranscription: { text: words.slice(0, at += 2).join(' ') } } }); }, 240);
      }
      if (real?.audio) bytes += real.audio.data.length * .75;
      if (real?.activityEnd) {
        clearInterval(clock); seen.ends++; seen.bytes.push(bytes);
        if (plan.trouble !== 'silent') setTimeout(() => { say({ serverContent: { inputTranscription: { text: plan.clean } } }); say({ serverContent: { generationComplete: true } }); }, 260);
      }
    }
  });
}

export const server = createServer((q, r) => {
  const parts = [], json = (data, status = 200) => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(data)); };
  q.on('data', d => parts.push(d)).on('end', () => {
    const url = new URL(q.url, 'http://x');
    if (url.pathname === '/auth/v1/authorize') { seen.authorize = q.url; r.writeHead(302, { location: `${url.searchParams.get('redirect_to')}?code=abc` }); return r.end(); }
    if (url.pathname === '/auth/v1/token' && (seen.token = true)) return json({ access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'sam@example.com', user_metadata: { full_name: 'Sam Moon' } } });
    if (url.pathname === '/notes') { if (q.method === 'POST') { pad.open = true; pad.text = JSON.parse(Buffer.concat(parts)); return json({}); } r.writeHead(200, { 'content-type': 'text/html' }); return r.end(NOTES); }
    if (url.pathname !== '/functions/v1/pallow') return json({}, url.pathname.startsWith('/auth') ? 200 : 404);
    const wish = JSON.parse(Buffer.concat(parts));
    if (!wish.take) return json({ left: next.left, limit: 5000 });
    seen.doors.push(wish);
    if (next.trouble === 'used up') return json({ error: 'used up' }, 429);
    if (next.trouble === 'dead') return json({ error: 'That didn’t work. Try again' }, 502);
    json({ url: `ws://${q.headers.host}/line`, hello: { setup: { model: 'pretend' } }, left: next.left, limit: 5000 });
  });
});
server.on('upgrade', line);
