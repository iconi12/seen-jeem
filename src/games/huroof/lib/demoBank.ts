/**
 * A synthetic bank, used only when the room is running on the local
 * transport — no Supabase project configured, or `?transport=local`.
 *
 * It exists so the three-screen flow can be demonstrated and tested on one
 * machine with no network. It is generated rather than written: real
 * questions used to ship inside this bundle, which meant a determined player
 * could read the answers straight out of the JavaScript no matter what the
 * host token said. They now live in Postgres and only `huroof_host_cell`
 * hands them out — see `lib/api.ts`. The real starter bank moved to
 * `supabase/seed/huroof.csv` and is loaded through the admin importer.
 */

import { PLAYABLE_LETTERS } from './letters';

export interface SeedQuestion {
  textAr: string;
  answerAr: string;
}

/** Enough for five candidates a hexagon without repeating within a game. */
export const DEMO_PER_LETTER = 5;

export const DEMO_QUESTIONS: readonly SeedQuestion[] = PLAYABLE_LETTERS.flatMap((letter) =>
  Array.from({ length: DEMO_PER_LETTER }, (_, i) => ({
    textAr: `سؤال تجريبي على حرف ${letter} — رقم ${i + 1}`,
    // The answer really does start with the letter, so the demo bank goes
    // through the same `answerLetter` rule as everything else instead of
    // being filed by a shortcut that production does not have.
    answerAr: `${letter}كلمة${i + 1}`,
  })),
);
