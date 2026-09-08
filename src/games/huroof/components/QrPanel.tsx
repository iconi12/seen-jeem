import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * A QR code rendered as inline SVG.
 *
 * SVG rather than a canvas so it stays sharp on a projector, and so the whole
 * panel can be screenshotted and diffed.
 */
export function Qr({ value, size = 190 }: { value: string; size?: number }) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void QRCode.toString(value, {
      type: 'svg',
      margin: 1,
      width: size,
      color: { dark: '#1b1c30', light: '#ffffff' },
    }).then((s) => {
      if (live) setSvg(s);
    });
    return () => {
      live = false;
    };
  }, [value, size]);

  if (!svg) return <div className="hf-qr__box" style={{ width: size, height: size }} />;
  return (
    <div
      className="hf-qr__box"
      style={{ width: size, height: size }}
      // qrcode generates the markup itself; the only input is our own URL.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/**
 * TEMPORARY — the plain link under each QR code, for testing.
 *
 * A QR code needs a second device with a camera pointed at a screen, which
 * makes trying the room out on one machine slower than it needs to be. The
 * link is the same URL the code encodes, so it can be clicked or copied.
 *
 * TO REMOVE: set this to `false`. That is the whole removal — the markup,
 * the styles and the test all key off it, so nothing is left behind and
 * nothing else has to be touched.
 *
 * It is deliberately not tied to `import.meta.env.DEV`: the point is to
 * test the built site the way it is actually deployed, and a link that
 * disappears in the build under test would defeat that.
 */
export const SHOW_QR_LINKS = true;

export function QrPanel({
  title,
  note,
  value,
  tone,
}: {
  title: string;
  note: string;
  value: string;
  tone: 'host' | 'player';
}) {
  return (
    <div className={`hf-qr hf-qr--${tone}`}>
      <h3 className="hf-qr__title">{title}</h3>
      <Qr value={value} />
      <p className="hf-qr__note">{note}</p>

      {SHOW_QR_LINKS && (
        <a
          className="hf-qr__link"
          href={value}
          // A new tab, always. The host link sits on the setup screen and
          // the player link sits on the board — following either in place
          // would navigate the main screen away and close the room that
          // was just opened.
          target="_blank"
          rel="noreferrer"
          // The URL is Latin text inside an Arabic page: without this the
          // path segments reorder on screen and the code cannot be read
          // off it or copied correctly.
          dir="ltr"
        >
          {value}
        </a>
      )}
    </div>
  );
}
