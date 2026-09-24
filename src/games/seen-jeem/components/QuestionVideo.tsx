import { useEffect, useRef, useState } from 'react';

/**
 * A clip on the question or the answer screen.
 *
 * Built to the same rules as QuestionImage, because the failures are the
 * same and they happen in front of a room:
 *
 *   • A dead link renders NOTHING. These URLs point at a bucket, and one of
 *     them will eventually 404 or be pulled. A broken player with an error
 *     icon, mid-question, on a television, is worse than simply having no
 *     clip — the question text still carries the meaning.
 *   • The height is capped in viewport units, so a portrait clip cannot
 *     push the answer or the award buttons off the bottom and strand the
 *     host with no way to continue.
 *
 * ── Autoplay ───────────────────────────────────────────────
 *
 * A browser refuses to play sound until the page has been interacted with.
 * سين جيم opens a question by CLICKING the cell, on this same document, so
 * the activation is already there and `play()` normally just works.
 *
 * Normally. A reload on the question screen, a restored tab, a policy this
 * code does not know about — any of them and the promise rejects. So the
 * refusal is caught and turned into a tap-to-play control rather than a
 * clip that silently never starts and a host who does not know why.
 */
export function QuestionVideo({
  src,
  poster,
  kind,
  autoPlay = true,
}: {
  src?: string | null;
  poster?: string | null;
  kind: 'question' | 'answer';
  /** False where another clip is the one that should be playing. */
  autoPlay?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const ref = useRef<HTMLVideoElement | null>(null);

  // A new URL deserves a fresh attempt: without this, one dead clip would
  // suppress every later one for as long as the screen stays mounted.
  useEffect(() => {
    setFailed(false);
    setBlocked(false);
  }, [src]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !src || !autoPlay) return;
    // `play()` returns a promise that REJECTS when autoplay is refused.
    // Reading el.paused on the next line would read the state before the
    // decision has been made and always look fine.
    void el.play().catch(() => setBlocked(true));
  }, [src, autoPlay]);

  if (!src || failed) return null;

  return (
    <figure className={`sj-vid sj-vid--${kind}`}>
      <video
        ref={ref}
        src={src}
        // The still frame the compression script pulled from frame zero.
        // Without it the box is black for as long as the first bytes take,
        // which on a slow connection is the whole question.
        poster={poster ?? undefined}
        // `auto`, not `metadata`: the cell was opened a moment ago and the
        // clip is under a megabyte. Buying the whole file now is what makes
        // the reveal instant.
        preload="auto"
        playsInline
        controls
        // A question clip is watched once and then the host moves on;
        // looping would leave it running under the discussion.
        onError={() => setFailed(true)}
      />
      {blocked && (
        <button
          type="button"
          className="sj-vid__play"
          onClick={() => {
            setBlocked(false);
            void ref.current?.play().catch(() => setBlocked(true));
          }}
        >
          شغّل المقطع
        </button>
      )}
    </figure>
  );
}
