import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@platform/components';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import {
  loadMafiaAssets,
  saveMafiaAsset,
  uploadMafiaFile,
  type CardKey,
  type MafiaAssets,
} from '../lib/assets';
import { LINES, LINE_LABELS, type LineId } from '../lib/lines';
import { ROLE_AR } from '../types';
import './adminMafia.css';

/**
 * مافيا in the admin panel: the role cards and the narrator's lines.
 *
 * Nothing here is required. A card with no picture shows the plain card,
 * and a line with no text or recording uses the built-in one — so the game
 * keeps working while things are uploaded one at a time.
 */

const CARDS: { key: CardKey; label: string }[] = [
  { key: 'mafia', label: ROLE_AR.mafia },
  { key: 'doctor', label: ROLE_AR.doctor },
  { key: 'detective', label: ROLE_AR.detective },
  { key: 'citizen', label: ROLE_AR.citizen },
  { key: 'back', label: 'ظهر البطاقة' },
];

const LINE_IDS = Object.keys(LINES) as LineId[];

export function AdminMafiaPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [assets, setAssets] = useState<MafiaAssets | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setAssets(await loadMafiaAssets());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر التحميل.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!assets) return <Spinner label="جارٍ التحميل…" />;

  return (
    <div className="amf">
      <section className="amf__section">
        <h2 className="amf__h">بطاقات الأدوار</h2>
        <p className="admin__hint">
          صورة لكل دور تطلع للاعب على جواله لما يشوف دوره، و«ظهر البطاقة» يطلع قبل ما
          يقلبها. أفضل مقاس: طولية ٢ × ٣ (مثل ٨٠٠ × ١٢٠٠).
        </p>
        <div className="amf__cards">
          {CARDS.map((c) => (
            <CardSlot
              key={c.key}
              label={c.label}
              url={assets.cards[c.key] ?? null}
              onChange={async (url) => {
                await saveMafiaAsset(`role:${c.key}`, null, url);
                setAssets((a) => a && { ...a, cards: { ...a.cards, [c.key]: url ?? undefined } });
                onNotice(url ? `انحفظت بطاقة «${c.label}».` : `رجعت بطاقة «${c.label}» للشكل العادي.`);
              }}
            />
          ))}
        </div>
      </section>

      <section className="amf__section">
        <h2 className="amf__h">جمل الراوي</h2>
        <p className="admin__hint">
          النص يطلع على الشاشة الرئيسية، والصوت يشتغل معه. الشاشة تنتظر الصوت يخلص قبل ما
          تكمّل. اكتب <code>{'{name}'}</code> مكان اسم اللاعب. اللي تخلّيه فاضي يستخدم
          الجملة الأصلية.
        </p>
        <ul className="amf__lines">
          {LINE_IDS.map((id) => (
            <LineRow
              key={id}
              id={id}
              saved={assets.lines[id] ?? null}
              onSave={async (text, audio) => {
                await saveMafiaAsset(`line:${id}`, text, audio);
                setAssets(
                  (a) =>
                    a && {
                      ...a,
                      lines: {
                        ...a.lines,
                        [id]: text || audio ? { text: text || null, audio } : undefined,
                      },
                    },
                );
                onNotice(`انحفظت جملة «${LINE_LABELS[id] ?? id}».`);
              }}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function CardSlot({
  label,
  url,
  onChange,
}: {
  label: string;
  url: string | null;
  onChange: (url: string | null) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="amf__card">
      <div className={`amf__art${url ? '' : ' is-empty'}`}>
        {url ? <img src={url} alt={label} /> : <span>بدون صورة</span>}
      </div>
      <span className="amf__cardname">{label}</span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void run(async () => onChange(await uploadMafiaFile(file, 'cards')));
        }}
      />
      <div className="amf__cardbtns">
        <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'جارٍ الرفع…' : url ? 'غيّر' : 'ارفع صورة'}
        </Button>
        {url && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => onChange(null))}>
            شيل
          </Button>
        )}
      </div>
      {error && <p className="amf__bad">{error}</p>}
    </div>
  );
}

function LineRow({
  id,
  saved,
  onSave,
}: {
  id: LineId;
  saved: { text: string | null; audio: string | null } | null;
  onSave: (text: string, audio: string | null) => Promise<void>;
}) {
  const [text, setText] = useState(saved?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const audio = saved?.audio ?? null;
  const dirty = text.trim() !== (saved?.text ?? '');

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="amf__line">
      <div className="amf__linehead">
        <span className="amf__linelabel">{LINE_LABELS[id] ?? id}</span>
        {(saved?.text || audio) && <span className="achip achip--ok">مخصّصة</span>}
      </div>
      <textarea
        className="amf__text"
        rows={2}
        maxLength={300}
        placeholder={LINES[id].text}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="amf__lineactions">
        {dirty && (
          <Button size="sm" disabled={busy} onClick={() => void run(() => onSave(text.trim(), audio))}>
            احفظ النص
          </Button>
        )}
        {audio ? (
          <>
            <audio className="amf__audio" src={audio} controls preload="none" />
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => onSave(saved?.text ?? '', null))}
            >
              شيل الصوت
            </Button>
          </>
        ) : null}
        <input
          ref={input}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              void run(async () =>
                onSave(saved?.text ?? text.trim(), await uploadMafiaFile(file, 'lines')),
              );
            }
          }}
        />
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'جارٍ الرفع…' : audio ? 'غيّر الصوت' : 'ارفع صوت'}
        </Button>
      </div>
      {error && <p className="amf__bad">{error}</p>}
    </li>
  );
}
