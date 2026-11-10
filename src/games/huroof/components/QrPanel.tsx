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

/** The code only — no address under it (the owner's choice: scan, don't type). */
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
    </div>
  );
}
