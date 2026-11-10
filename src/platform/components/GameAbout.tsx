import type { ReactNode } from 'react';
import './GameAbout.css';

/**
 * «عن اللعبة» — a short, plain explanation under a game's setup screen.
 *
 * The setup screens are tools: pick categories, scan a code, press start.
 * Somebody arriving from a search has never seen the game and needs to know
 * what it is before any of that means anything — and a search engine needs
 * the same words to know what the page is about. So this sits BELOW the
 * setup, quiet, and the screen above it is unchanged.
 */
export function GameAbout({
  need,
  steps,
}: {
  need: readonly ReactNode[];
  steps: readonly ReactNode[];
}) {
  return (
    <section className="gabout" aria-labelledby="gabout-title">
      <h2 className="gabout__title" id="gabout-title">
        عن اللعبة
      </h2>
      <div className="gabout__cols">
        <div>
          <h3 className="gabout__h3">وش تحتاجون؟</h3>
          <ul className="gabout__list gabout__card">
            {need.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="gabout__h3">كيف تنلعب؟</h3>
          <ol className="gabout__steps">
            {steps.map((item, i) => (
              <li className="gabout__step" key={i}>
                {item}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
