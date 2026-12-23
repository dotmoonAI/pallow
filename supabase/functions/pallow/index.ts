// The Pallow server. It opens the door to Google's live transcription, so the app never holds a key.
// Your voice doesn't pass through here: the app talks to Google itself, with a pass that works once.
//
// Secret to set in Supabase > Edge Functions > Secrets:
//   LIVE_KEY   from aistudio.google.com
// Optional: PALLOW_WEEKLY_LIMIT
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (name: string, fallback = '') => Deno.env.get(name) || fallback;
const MODEL = 'models/gemini-transcribe-live-1';
const GOOGLE = 'generativelanguage.googleapis.com';
// How often each person can talk to it in a week. Far more than anyone needs: it only stops a runaway.
const LIMIT = Number(env('PALLOW_WEEKLY_LIMIT', '5000'));

const secret = (() => {
  try { return Object.values(JSON.parse(env('SUPABASE_SECRET_KEYS', '{}')))[0] as string; } catch { return ''; }
})() || env('SUPABASE_SERVICE_ROLE_KEY');
const db = createClient(env('SUPABASE_URL'), secret, { auth: { persistSession: false, autoRefreshToken: false } });

class Problem extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function person(request: Request): Promise<string> {
  const token = request.headers.get('authorization')?.replace(/^Bearer /i, '');
  const { data } = token ? await db.auth.getClaims(token) : { data: null };
  if (!data?.claims?.sub || data.claims.role !== 'authenticated') throw new Problem(401, 'Sign in again.');
  return data.claims.sub;
}

/** Counts one take and says how many are left. The same take can be tried again for free. */
async function spend(user: string, take: string) {
  const { data, error } = await db.rpc('pallow_spend', { person: user, take, ceiling: LIMIT });
  if (error) throw new Error(error.message);
  if (data === null) throw new Problem(429, 'used up');
  return Math.max(0, LIMIT - data);
}
async function left(user: string) {
  const monday = new Date();
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const { data, error } = await db.from('pallow_usage').select('used').eq('user_id', user).eq('week', monday.toISOString().slice(0, 10)).maybeSingle();
  if (error) throw new Error(error.message);
  return Math.max(0, LIMIT - (data?.used ?? 0));
}

type Wish = { take?: unknown; language?: unknown; words?: unknown; selected?: unknown };

/** A pass for one go at the microphone. How it listens is locked in here. */
async function door({ language, words, selected }: Wish) {
  const key = env('LIVE_KEY').trim() || env('GEMINI_API_KEY').trim();
  if (!key) { console.error('LIVE_KEY is missing'); throw new Problem(503, 'Pallow’s server is missing its key.'); }
  const known = (Array.isArray(words) ? words : []).slice(0, 500).map(w => String(w).slice(0, 60)).filter(Boolean);
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const response = await fetch(`https://${GOOGLE}/v1beta/auth_tokens`, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      uses: 1, newSessionExpireTime: at(2), expireTime: at(12),
      bidiGenerateContentSetup: {
        model: MODEL,
        generationConfig: { responseModalities: ['TEXT'] },
        // The app says when you start and when you are done. A pause to think is not the end.
        realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
        inputAudioTranscription: {
          mode: 'SMART',
          ...(typeof language === 'string' && /^[a-z]{2,3}-[A-Z]{2}$/.test(language) && { languageCodes: [language] }),
          ...(known.length && { customVocabulary: known }),
          ...(typeof selected === 'string' && selected.trim() && { sourceText: selected.slice(0, 20_000) }),
        },
      },
    }),
  }).catch(() => null);
  if (!response?.ok) {
    console.error('google', response?.status ?? 'did not answer', (await response?.text())?.slice(0, 500));
    throw new Problem(502, response?.status === 429 ? 'Too many people are talking. Give it a minute.' : 'That didn’t work. Try again');
  }
  const { name } = await response.json();
  return {
    url: `wss://${GOOGLE}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${name}`,
    hello: { setup: { model: MODEL } },
  };
}

Deno.serve(async request => {
  try {
    if (request.method !== 'POST') throw new Problem(405, 'POST only.');
    const user = await person(request);
    const text = await request.text();
    if (text.length > 200_000) throw new Problem(413, 'That’s too much at once.');
    let wish: Wish;
    try { wish = JSON.parse(text || '{}') ?? {}; } catch { throw new Problem(400, 'I couldn’t read that.'); }
    // Without a take, the app only wants to know how many are left.
    if (typeof wish.take !== 'string') return Response.json({ left: await left(user), limit: LIMIT });
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(wish.take)) throw new Problem(400, 'I couldn’t read that.');
    const more = await spend(user, wish.take);
    try { return Response.json({ ...await door(wish), left: more, limit: LIMIT }); }
    catch (e) { await db.rpc('pallow_refund', { person: user, take: wish.take }); throw e; }
  } catch (e) {
    if (e instanceof Problem) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: 'That didn’t work. Try again' }, { status: 500 });
  }
});
