// PASTE-READY — Supabase Dashboard → Edge Functions → Deploy a new function.
//
// Identical logic to supabase/functions/mafia-voice/index.ts, with the shared
// CORS module inlined so it is a single self-contained file.
//
// Verify JWT: **OFF**. The function checks the Authorization header itself;
// platform verification rejects the CORS preflight before this code runs.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

/* ── inlined from _shared/cors.ts ──────────────────────────
   The dashboard editor deploys ONE file, so a relative import of a
   shared module has nothing to resolve against. This is that module,
   pasted in. Keep it in step with supabase/functions/_shared/cors.ts. */
function corsFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  return {
    // No Origin header (a server-to-server call, curl) needs no permission
    // from a browser, so `*` is both harmless and useful for debugging.
    'Access-Control-Allow-Origin': origin ?? '*',
    // Without this, a cache that saw one origin's response would serve it
    // to the next — and the wrong allow-origin is a blocked request.
    Vary: 'Origin',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonFor(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsFor(req), 'Content-Type': 'application/json' },
  });
}

/**
 * The preflight. Answered before anything else in every function — a
 * preflight that falls through to a body-parsing branch fails, and a
 * failed preflight blocks the real request.
 */
function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsFor(req) });
}
/* ── end of inlined module ─────────────────────────────── */


/**
 * The narrator says a player's name — in the cloned voice, from ElevenLabs.
 *
 * Three of the narrator's lines carry a name («الليلة قُتل {name}»). The
 * fixed lines are recordings uploaded once; these cannot be, because the
 * names are whatever a group typed tonight. The host's screen asks this
 * function for the line with the name in it and plays what comes back.
 *
 * ── What keeps this from costing more than it should ──
 *
 * ElevenLabs charges per character, and مافيا is free to play. So:
 *   1. The browser sends a LINE ID and a NAME, never text. The sentence is
 *      built here from the admin's own wording, so nobody can make the
 *      voice read out a paragraph of their choosing.
 *   2. The name is cut to letters, digits and spaces, and to 24 characters.
 *   3. Every clip is kept (bucket + mafia_voice_clips). The same name in
 *      the same line is generated once, ever, for everyone.
 *   4. Two ceilings: characters generated this month (all accounts), and
 *      clips one account may generate in 24 hours.
 *
 * Nothing here is an error to the game. Whatever goes wrong — no key, over
 * a ceiling, ElevenLabs down — the answer is `{ url: null, reason }` and the
 * host's screen carries on with the text and no voice for that line.
 *
 * Secrets (Supabase → Edge Functions → Secrets):
 *   ELEVENLABS_API_KEY    required
 *   ELEVENLABS_VOICE_ID   required — the cloned voice's id
 *   ELEVENLABS_MODEL      optional, default eleven_multilingual_v2
 *   VOICE_STABILITY       optional 0–1; unset = the voice's own settings
 *   VOICE_SIMILARITY      optional 0–1
 *   VOICE_STYLE           optional 0–1
 *   VOICE_MONTHLY_CHARS   optional, default 20000
 *   VOICE_DAILY_PER_USER  optional, default 60
 *
 * NOT TESTED against ElevenLabs — written from their documented API. The
 * first clip generated with a real key is the real test.
 */

const TTS = 'https://api.elevenlabs.io/v1/text-to-speech';
const BUCKET = 'question-media';
const NAME_MAX = 24;
const TTS_TIMEOUT_MS = 12_000;

/** The built-in wording, used until the admin sets a line's text. Keep in
    step with src/games/mafia/lib/lines.ts. */
const BUILT_IN: Record<string, string> = {
  morningKilled: 'الليلة قُتل {name}',
  morningSaved: 'المافيا هاجمت {name}… بس الطبيب أنقذه!',
  voteOut: '{name} طلع من اللعبة',
};

/** Letters, their marks, digits and single spaces — nothing else is spoken. */
export function cleanName(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

function numberEnv(name: string): number | null {
  const raw = Deno.env.get(name);
  if (raw == null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight(req);
  if (req.method !== 'POST') return jsonFor(req, { error: 'method_not_allowed' }, 405);

  const apiKey = Deno.env.get('ELEVENLABS_API_KEY');
  const voice = Deno.env.get('ELEVENLABS_VOICE_ID');
  if (!apiKey || !voice) return jsonFor(req, { url: null, reason: 'voice_off' });

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return jsonFor(req, { error: 'not_authenticated' }, 401);

  // Who is asking. Only a signed-in account may spend characters, and the
  // daily ceiling is counted against it.
  const asUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: who } = await asUser.auth.getUser();
  const userId = who?.user?.id;
  if (!userId) return jsonFor(req, { error: 'not_authenticated' }, 401);

  let line = '';
  let name = '';
  try {
    const body = await req.json();
    line = String(body?.line ?? '');
    name = cleanName(body?.name);
  } catch {
    return jsonFor(req, { error: 'bad_request' }, 400);
  }
  if (!(line in BUILT_IN)) return jsonFor(req, { error: 'bad_line' }, 400);
  if (!name) return jsonFor(req, { url: null, reason: 'no_name' });

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // The admin's wording for this line, if they set one.
  const { data: asset } = await admin
    .from('mafia_assets')
    .select('text_ar')
    .eq('key', `line:${line}`)
    .maybeSingle();
  const template = (asset?.text_ar as string | null)?.trim() || BUILT_IN[line];
  // A line reworded to carry no name has nothing for this function to add:
  // its uploaded recording is the whole line.
  if (!template.includes('{name}')) return jsonFor(req, { url: null, reason: 'no_name_in_line' });

  const spoken = template.replace('{name}', name);
  const chars = [...spoken].length;

  const model = Deno.env.get('ELEVENLABS_MODEL')?.trim() || 'eleven_multilingual_v2';
  const settings: Record<string, number> = {};
  const stability = numberEnv('VOICE_STABILITY');
  const similarity = numberEnv('VOICE_SIMILARITY');
  const style = numberEnv('VOICE_STYLE');
  if (stability != null) settings.stability = stability;
  if (similarity != null) settings.similarity_boost = similarity;
  if (style != null) settings.style = style;

  // The same words in the same voice with the same settings are the same
  // clip. Change any of them and it is a new one.
  const key = await sha256(JSON.stringify([voice, model, settings, spoken]));

  const { data: have } = await admin
    .from('mafia_voice_clips')
    .select('url')
    .eq('key', key)
    .maybeSingle();
  if (have?.url) return jsonFor(req, { url: have.url, cached: true });

  // ── The ceilings ──
  const monthlyCap = numberEnv('VOICE_MONTHLY_CHARS') ?? 20_000;
  const dailyCap = numberEnv('VOICE_DAILY_PER_USER') ?? 60;
  // Checked AND reserved in one step (mafia_voice_reserve), under a lock.
  // Checking first and writing the row only after ElevenLabs answered let a
  // burst of requests all read «room left» before any of them was counted,
  // and every one of them was billed.
  let reservation: string | null = null;
  const release = async () => {
    if (!reservation) return;
    const { error } = await admin.rpc('mafia_voice_release', { p_id: reservation });
    if (error) console.error('releasing the voice reservation failed', error);
  };
  const { data: reserved, error: reserveErr } = await admin.rpc('mafia_voice_reserve', {
    p_user: userId,
    p_chars: chars,
    p_month_cap: monthlyCap,
    p_daily_cap: dailyCap,
  });
  if (reserveErr) {
    // security-fixes-apply.sql not run yet: the older check, so the voice
    // keeps working until it is.
    const { data: usage, error: usageErr } = await admin.rpc('mafia_voice_usage', {
      p_user: userId,
    });
    if (usageErr) {
      // The table is not there yet (mafia-voice-apply.sql not run). Without
      // it nothing can be counted, so nothing is generated.
      console.error('mafia_voice_usage failed', usageErr);
      return jsonFor(req, { url: null, reason: 'voice_off' });
    }
    const row = (Array.isArray(usage) ? usage[0] : usage) as
      | { month_chars?: number; user_today?: number }
      | null;
    if (Number(row?.month_chars ?? 0) + chars > monthlyCap) {
      console.warn('monthly voice ceiling reached', { used: row?.month_chars, monthlyCap });
      return jsonFor(req, { url: null, reason: 'monthly_cap' });
    }
    if (Number(row?.user_today ?? 0) >= dailyCap) {
      return jsonFor(req, { url: null, reason: 'daily_cap' });
    }
  } else {
    const r = (Array.isArray(reserved) ? reserved[0] : reserved) as
      | { id?: string | null; reason?: string | null }
      | null;
    if (!r?.id) {
      if (r?.reason === 'monthly_cap') console.warn('monthly voice ceiling reached', { monthlyCap });
      return jsonFor(req, { url: null, reason: r?.reason ?? 'voice_off' });
    }
    reservation = r.id;
  }

  // ── ElevenLabs ──
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TTS_TIMEOUT_MS);
  let audio: Uint8Array;
  try {
    const res = await fetch(`${TTS}/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: spoken,
        model_id: model,
        ...(Object.keys(settings).length ? { voice_settings: settings } : {}),
      }),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      console.error('elevenlabs refused', { status: res.status, detail });
      await release();
      return jsonFor(req, { url: null, reason: 'tts_failed' });
    }
    audio = new Uint8Array(await res.arrayBuffer());
  } catch (err) {
    console.error('elevenlabs unreachable', String(err));
    await release();
    return jsonFor(req, { url: null, reason: 'tts_failed' });
  } finally {
    clearTimeout(timer);
  }
  // An MP3 of a spoken sentence is tens of kilobytes. A few bytes is an
  // error page that came back with a 200.
  if (audio.byteLength < 1000) return jsonFor(req, { url: null, reason: 'tts_failed' });

  const path = `mafia/voice/${key}.mp3`;
  const bucket = admin.storage.from(BUCKET);
  const { error: upErr } = await bucket.upload(path, audio, {
    contentType: 'audio/mpeg',
    cacheControl: '31536000',
    upsert: true,
  });
  if (upErr) {
    console.error('saving the clip failed', upErr);
    return jsonFor(req, { url: null, reason: 'store_failed' });
  }
  const url = bucket.getPublicUrl(path).data.publicUrl;

  // Counted even if two screens asked for the same name at once: the
  // second insert is ignored, and ElevenLabs charged for both anyway —
  // rare, and the browser already asks once per name.
  const { error: rowErr } = await admin.from('mafia_voice_clips').upsert(
    { key, line, name, spoken, url, chars, user_id: userId },
    { onConflict: 'key', ignoreDuplicates: true },
  );
  if (rowErr) console.error('recording the clip failed', rowErr);
  // The clip row is the count from here on; the reservation has done its job.
  await release();

  return jsonFor(req, { url });
});
