import { getSupabase, isSupabaseConfigured } from '@platform/lib/supabase';
import type { LineId } from './lines';

/**
 * The narrator saying a player's name.
 *
 * Three lines carry a name. Their recordings cannot be uploaded ahead of
 * time — the names are whatever tonight's group typed — so the host's
 * screen asks the `mafia-voice` function for the line with the name in it,
 * in the cloned voice, and plays what comes back.
 *
 * Nothing here can stop a game. No key, a spending ceiling reached, a slow
 * answer: all of them come back as `null`, and the screen carries on with
 * the line's own recording if it has one, or with the text alone.
 */

export const NAME_LINES = ['morningKilled', 'morningSaved', 'voteOut'] as const;
export type NameLine = (typeof NAME_LINES)[number];

export function isNameLine(id: LineId | string): id is NameLine {
  return (NAME_LINES as readonly string[]).includes(id);
}

/** How long the room waits for a voice before the game moves on without it. */
export const CLIP_WAIT_MS = 7000;

interface Answer {
  data: unknown;
  error: { context?: { status?: number }; status?: number } | null;
}
export type Ask = (line: NameLine, name: string) => Promise<Answer>;

/**
 * Built by a factory so a test can hand it a fake `ask` and a short wait.
 * The app uses the one instance below.
 */
export function createNameClips(ask: Ask, waitMs: number = CLIP_WAIT_MS) {
  /** line:name → the clip, asked for once however many times it is wanted. */
  const asked = new Map<string, Promise<string | null>>();
  /** Set when the server says the voice is not set up: stop asking. */
  let off = false;

  async function fetchClip(line: NameLine, name: string): Promise<string | null> {
    const answer = ask(line, name)
      .then(({ data, error }) => {
        if (error) {
          // 404: the function is not deployed. Asking again every round
          // would only make every round wait.
          if ((error.context?.status ?? error.status) === 404) off = true;
          return null;
        }
        const body = (data ?? null) as { url?: unknown; reason?: unknown } | null;
        if (body?.reason === 'voice_off') off = true;
        return typeof body?.url === 'string' && body.url ? body.url : null;
      })
      .catch(() => null);
    const giveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs));
    return Promise.race([answer, giveUp]);
  }

  return function nameClip(line: NameLine, name: string): Promise<string | null> {
    const clean = name.trim();
    if (off || !clean) return Promise.resolve(null);
    const key = `${line}:${clean}`;
    let clip = asked.get(key);
    if (!clip) {
      clip = fetchClip(line, clean);
      asked.set(key, clip);
      // A miss is not remembered: the next time the name comes up it is
      // asked for again, and by then the server may have it ready.
      void clip.then((url) => {
        if (url === null) asked.delete(key);
      });
    }
    return clip;
  };
}

type FnClient = {
  functions: { invoke: (name: string, opts: { body: unknown }) => PromiseLike<Answer> };
};

export const nameClip = createNameClips((line, name) => {
  if (!isSupabaseConfigured) return Promise.resolve({ data: null, error: null });
  const client = getSupabase() as unknown as FnClient;
  return Promise.resolve(client.functions.invoke('mafia-voice', { body: { line, name } }));
});
