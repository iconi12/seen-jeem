/**
 * CORS, from the request rather than from a setting.
 *
 * This used to be `Deno.env.get('SITE_ORIGIN') ?? '*'` — one fixed origin,
 * decided at deploy time. Every browser on any OTHER origin then had its
 * request blocked before it arrived: the developer on localhost, a Vercel
 * preview URL, the apex domain when SITE_ORIGIN named the www one. And a
 * blocked request never reaches the function, so nothing is logged
 * anywhere and the only symptom is a failure with no reason attached —
 * which is exactly the dead end this cost us.
 *
 * Reflecting the caller's origin removes that whole class. It is not a
 * weakening: these endpoints carry no cookies and no ambient authority.
 * `moyasar-create` and `moyasar-verify` require a bearer token and then
 * act AS that user, so row level security decides what they may touch —
 * a stranger's browser gains nothing by being allowed to ask.
 */

export function corsFor(req: Request): Record<string, string> {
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

export function jsonFor(req: Request, body: unknown, status = 200): Response {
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
export function preflight(req: Request): Response {
  return new Response(null, { status: 204, headers: corsFor(req) });
}
