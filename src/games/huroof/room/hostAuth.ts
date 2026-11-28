/**
 * Proving a command comes from the host phone WITHOUT sending the secret.
 *
 * The room channel is a public broadcast: every phone in the room hears
 * every message. The host link's token is what `huroof_host_cell` hands the
 * questions and answers over for, so it must never travel on that channel —
 * and it used to, inside every host command. Any player could read it off
 * the wire and fetch the whole board's answers.
 *
 * Now the host phone sends a signature instead: an HMAC of the command,
 * keyed with the token. The main screen holds the same token and checks it.
 * Somebody listening sees signatures, which unlock nothing at the database
 * and cannot be turned into a different command.
 *
 * `n` stops a replay. It only ever goes up on the host phone (it starts
 * from the clock), and the main screen refuses anything not above the last
 * one it accepted — so a recorded «award to green» cannot be played back.
 */

export interface HostCommandBody {
  kind: 'claimHost' | 'award' | 'clearBuzz' | 'startBell';
  /** The host phone's device id. */
  id: string;
  /** `award` only: 'A', 'B', or null for «لا أحد». */
  team?: 'A' | 'B' | null;
}

export interface HostProof {
  n: number;
  sig: string;
}

function text(code: string, body: HostCommandBody, n: number): string {
  const team = body.kind === 'award' ? (body.team ?? 'none') : '';
  return ['huroof-host-v1', code.toUpperCase(), body.kind, body.id, team, String(n)].join('|');
}

async function hmac(token: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(token),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const raw = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  let out = '';
  for (const b of raw) out += b.toString(16).padStart(2, '0');
  return out;
}

/** Same length always, so the comparison says nothing about where it differs. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

let lastN = 0;

/** The next counter for this phone: the clock, but never going backwards. */
export function nextCounter(now: number = Date.now()): number {
  lastN = Math.max(now, lastN + 1);
  return lastN;
}

export async function signHostCommand(
  token: string,
  code: string,
  body: HostCommandBody,
  n: number = nextCounter(),
): Promise<HostProof> {
  return { n, sig: await hmac(token, text(code, body, n)) };
}

/**
 * Whether `proof` is the host's signature over exactly this command.
 * Says nothing about replays — the caller compares `n` with the last one it
 * accepted.
 */
export async function verifyHostCommand(
  token: string | null | undefined,
  code: string | null | undefined,
  body: HostCommandBody,
  proof: Partial<HostProof>,
): Promise<boolean> {
  if (!token || !code) return false;
  if (typeof proof.sig !== 'string' || typeof proof.n !== 'number') return false;
  if (!Number.isSafeInteger(proof.n) || proof.n <= 0) return false;
  if (typeof body.id !== 'string' || body.id === '' || body.id.length > 80) return false;
  if (body.kind === 'award' && body.team !== 'A' && body.team !== 'B' && body.team !== null) {
    return false;
  }
  try {
    return sameText(await hmac(token, text(code, body, proof.n)), proof.sig);
  } catch {
    // No WebCrypto (a page not served over https): nothing can be checked,
    // so nothing is accepted.
    return false;
  }
}

/* ── The last counter the main screen accepted ───────────────
   Kept per room on the device, so reloading the main screen does not make
   it forget — a reload must not reopen the door to an old recording. */

const seenKey = (code: string) => `sj:huroof:hostn:${code.toUpperCase()}`;

export function lastAccepted(code: string): number {
  try {
    const v = Number(window.localStorage.getItem(seenKey(code)));
    return Number.isSafeInteger(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export function rememberAccepted(code: string, n: number): void {
  try {
    window.localStorage.setItem(seenKey(code), String(n));
  } catch {
    /* private mode: the memory lasts as long as the page does */
  }
}
