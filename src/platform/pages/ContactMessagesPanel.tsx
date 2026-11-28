import { useCallback, useEffect, useState } from 'react';
import { Button, SegmentedControl } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { listContactMessages, setContactStatus, type ContactMessage, type ContactStatus } from '../lib/admin';
import { TOPIC_AR } from '../lib/contact';
import './ContactMessagesPanel.css';

/**
 * الرسائل — what people sent from the contact page (/contact).
 *
 * Newest first. «رد بالبريد» opens your email app addressed to the sender
 * with the subject filled in; once replied, «تم الرد» moves it to the
 * done list (and back, if it needs another look).
 */

const STATUS_OPTIONS = [
  { value: 'new', label: 'جديدة' },
  { value: 'done', label: 'تم الرد' },
] as const;

const DATE = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function ContactMessagesPanel({
  onNotice,
  onCountChange,
}: {
  onNotice: (msg: string) => void;
  /** Tells the tab bar how many are still new. */
  onCountChange?: (n: number) => void;
}) {
  const [status, setStatus] = useState<ContactStatus>('new');
  const [rows, setRows] = useState<ContactMessage[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    setRows(null);
    try {
      const list = await listContactMessages(status);
      setRows(list);
      if (status === 'new') onCountChange?.(list.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الرسائل.');
    }
  }, [status, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  async function move(m: ContactMessage, to: ContactStatus) {
    setBusy(m.id);
    try {
      await setContactStatus(m.id, to);
      const left = (rows ?? []).filter((x) => x.id !== m.id);
      setRows(left);
      if (status === 'new') onCountChange?.(left.length);
      onNotice(to === 'done' ? 'انتقلت لـ«تم الرد».' : 'رجعت للجديدة.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cmsg">
      <div className="cmsg__bar">
        <SegmentedControl
          value={status}
          options={STATUS_OPTIONS}
          onChange={(v) => setStatus(v)}
          ariaLabel="حالة الرسائل"
        />
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          تحديث
        </Button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : rows === null ? (
        <Spinner label="جارٍ التحميل…" />
      ) : rows.length === 0 ? (
        <p className="cmsg__empty">
          {status === 'new' ? 'ما فيه رسائل جديدة.' : 'ما فيه شي هنا.'}
        </p>
      ) : (
        <ul className="cmsg__list">
          {rows.map((m) => (
            <li key={m.id} className="cmsg__card">
              <div className="cmsg__head">
                <span className="cmsg__topic">{TOPIC_AR[m.topic] ?? m.topic}</span>
                <span className="cmsg__when">{DATE.format(new Date(m.created_at))}</span>
              </div>
              <p className="cmsg__from">
                <bdi className="cmsg__name">{m.name}</bdi>{' '}
                <bdi className="cmsg__email" dir="ltr">
                  {m.email}
                </bdi>
              </p>
              <p className="cmsg__text">{m.message}</p>
              <div className="cmsg__actions">
                <a
                  className="pbtn pbtn--primary pbtn--sm"
                  href={`mailto:${encodeURIComponent(m.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(
                    `رد من فطنة: ${TOPIC_AR[m.topic] ?? ''}`,
                  )}`}
                >
                  رد بالبريد
                </a>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy === m.id}
                  onClick={() => void move(m, status === 'new' ? 'done' : 'new')}
                >
                  {status === 'new' ? 'تم الرد' : 'رجّعها للجديدة'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
