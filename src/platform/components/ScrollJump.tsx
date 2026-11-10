import { useEffect, useState, type RefObject } from 'react';
import './ScrollJump.css';

/**
 * Two round buttons in the bottom corner: ↑ back to the top, ↓ down to
 * `target` (on the category picker: the start button, below a long list of
 * categories, the teams and the settings).
 *
 * Each shows only when it would move you: ↑ once you have scrolled down,
 * ↓ while the target is still below the screen. Smooth unless the visitor
 * asked their system for reduced motion.
 */
export function ScrollJump({ target }: { target: RefObject<HTMLElement> }) {
  const [canUp, setCanUp] = useState(false);
  const [canDown, setCanDown] = useState(false);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      setCanUp(window.scrollY > 400);
      const el = target.current;
      setCanDown(!!el && el.getBoundingClientRect().top > window.innerHeight - 40);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // The categories arrive after the page draws and push the target down.
    const grow = new ResizeObserver(schedule);
    grow.observe(document.body);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      grow.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [target]);

  if (!canUp && !canDown) return null;

  // Read on click, not while drawing: the page is also drawn at build time,
  // where there is no window to ask.
  const behavior = (): ScrollBehavior =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  return (
    <div className="sjump">
      {canUp && (
        <button
          type="button"
          className="sjump__btn"
          aria-label="لأعلى الصفحة"
          title="لأعلى الصفحة"
          onClick={() => window.scrollTo({ top: 0, behavior: behavior() })}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 15l6-6 6 6" />
          </svg>
        </button>
      )}
      {canDown && (
        <button
          type="button"
          className="sjump__btn"
          aria-label="انزل لزر البدء"
          title="انزل لزر البدء"
          onClick={() => target.current?.scrollIntoView({ block: 'center', behavior: behavior() })}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      )}
    </div>
  );
}
