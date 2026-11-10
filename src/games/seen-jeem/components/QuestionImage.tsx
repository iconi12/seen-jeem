import { useEffect, useState, type ReactNode } from 'react';
import { mediaUrl, originalImage } from '@platform/lib/images';

/**
 * A picture on the question or the answer screen.
 *
 * Two things matter more than they look:
 *
 *   • A dead link renders nothing at all. These URLs point at somebody
 *     else's host, so one of them will eventually 404 — and a broken-image
 *     icon on a television, mid-question, in front of a room, is a worse
 *     failure than simply having no picture. `onError` hides it.
 *   • The height is capped in viewport units. A tall portrait image that
 *     pushed the answer or the award buttons off the bottom of the screen
 *     would strand the host with no way to continue.
 */
export function QuestionImage({
  src,
  kind,
}: {
  src?: string | null;
  kind: 'question' | 'answer';
}) {
  const [failed, setFailed] = useState(false);

  // A new URL deserves a fresh attempt: without this, one broken picture
  // would suppress every later one for as long as the screen stays mounted.
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) return null;

  return (
    <figure className={`sj-img sj-img--${kind}`}>
      <img
        src={mediaUrl(src)}
        // There is no alt-text column yet, so this announces that a picture
        // exists rather than inventing a description of it. The question
        // text beside it carries the meaning.
        alt={kind === 'question' ? 'صورة السؤال' : 'صورة الإجابة'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </figure>
  );
}

/**
 * A category's own picture — on the picker card and on the board's header.
 *
 * Same self-removal rule as above, and for the same reason: on the board it
 * sits next to the category name, and a broken-image icon there would be on
 * screen for the whole match rather than for one question.
 */
export function CategoryImage({
  src,
  className = '',
  fallback,
  alt = '',
}: {
  src?: string | null;
  className?: string;
  /**
   * Empty by default: beside a visible name the picture is decoration and
   * announcing it twice is noise. Where the picture REPLACES the name — the
   * board's header — the caller passes the name, so a screen reader still
   * gets it.
   */
  alt?: string;
  /**
   * What to render instead when there is no picture, or the link is dead.
   *
   * Omitted, the component still disappears — which is right on the board,
   * where the picture sits beside a name that already identifies the
   * category. On the picker the card IS the picture, so vanishing would
   * collapse the card and shift every other one; there the caller passes a
   * placeholder that keeps the same box.
   */
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  // A resized picture (lib/images.ts) that fails gets one more try at the
  // original link before the fallback.
  const [original, setOriginal] = useState(false);

  useEffect(() => {
    setFailed(false);
    setOriginal(false);
  }, [src]);

  if (!src || failed) return <>{fallback ?? null}</>;
  const shown = original ? originalImage(src) : mediaUrl(src);

  return (
    <img
      className={`sj-catimg ${className}`.trim()}
      src={shown}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!original && shown !== originalImage(src)) setOriginal(true);
        else setFailed(true);
      }}
    />
  );
}
