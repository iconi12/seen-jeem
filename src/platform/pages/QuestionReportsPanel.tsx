import { useCallback, useEffect, useState } from 'react';
import { Button, SegmentedControl } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { ar } from '../lib/arabic';
import {
  closeQuestionReports,
  listQuestionReports,
  setQuestionActive,
  type QuestionReport,
  type ReportKind,
  type ReportStatus,
} from '../lib/admin';
import './QuestionReportsPanel.css';

/**
 * البلاغات — questions players flagged from the game screen.
 *
 * One card per question, the most reported first. Fix the question where
 * it lives (the سين جيم tab, or a re-upload), then mark it «تم الإصلاح».
 * A question too broken to leave in play can be stopped from here.
 */

const KIND_AR: Record<ReportKind, string> = {
  wrong: 'سؤال/جواب غلط',
  category: 'مو من الفئة',
  media: 'صورة/فيديو ما يشتغل',
  other: 'شي ثاني',
};

const STATUS_OPTIONS = [
  { value: 'open', label: 'مفتوحة' },
  { value: 'fixed', label: 'تم إصلاحها' },
  { value: 'dismissed', label: 'متجاهلة' },
] as const;

const POINTS: Record<number, number> = { 1: 100, 2: 300, 3: 500 };

const DATE = new Intl.DateTimeFormat('ar-SA-u-nu-latn-ca-gregory', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
const when = (iso: string) => DATE.format(new Date(iso));

export function QuestionReportsPanel({
  onNotice,
  onCountChange,
}: {
  onNotice: (msg: string) => void;
  /** Tells the tab bar how many questions are still open. */
  onCountChange?: (n: number) => void;
}) {
  const [status, setStatus] = useState<ReportStatus>('open');
  const [rows, setRows] = useState<QuestionReport[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    setRows(null);
    try {
      const list = await listQuestionReports(status);
      setRows(list);
      if (status === 'open') onCountChange?.(list.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل البلاغات.');
    }
  }, [status, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  async function close(r: QuestionReport, to: 'fixed' | 'dismissed') {
    setBusy(r.question_id);
    try {
      await closeQuestionReports(r.question_id, to);
      const left = (rows ?? []).filter((x) => x.question_id !== r.question_id);
      setRows(left);
      onCountChange?.(left.length);
      onNotice(to === 'fixed' ? 'انقفلت البلاغات — تم الإصلاح.' : 'انقفلت البلاغات — تجاهلناها.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'تعذّر إقفال البلاغات.');
    } finally {
      setBusy(null);
    }
  }

  async function toggleActive(r: QuestionReport) {
    setBusy(r.question_id);
    try {
      await setQuestionActive(r.question_id, !r.is_active);
      setRows((all) =>
        (all ?? []).map((x) =>
          x.question_id === r.question_id ? { ...x, is_active: !r.is_active } : x,
        ),
      );
      onNotice(r.is_active ? 'السؤال موقوف — ما يطلع في الألعاب.' : 'السؤال رجع للعب.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'تعذّر تغيير حالة السؤال.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="qrep">
      <div className="qrep__bar">
        <SegmentedControl
          value={status}
          options={STATUS_OPTIONS}
          onChange={(v) => setStatus(v)}
          ariaLabel="حالة البلاغات"
        />
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          تحديث
        </Button>
      </div>

      {status === 'open' && (
        <p className="admin__hint">
          صلّح السؤال من تبويب سين جيم (أو بملف التحديث)، وبعدين اضغط «تم الإصلاح». إذا
          السؤال ما ينفع يبقى لين تصلّحه، أوقفه من هنا.
        </p>
      )}

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : rows === null ? (
        <Spinner label="جارٍ التحميل…" />
      ) : rows.length === 0 ? (
        <p className="qrep__empty">
          {status === 'open' ? 'ما فيه بلاغات مفتوحة. 🎉' : 'ما فيه شي هنا.'}
        </p>
      ) : (
        <ul className="qrep__list">
          {rows.map((r) => (
            <ReportCard
              key={r.question_id}
              r={r}
              open={status === 'open'}
              busy={busy === r.question_id}
              onClose={(to) => void close(r, to)}
              onToggleActive={() => void toggleActive(r)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReportCard({
  r,
  open,
  busy,
  onClose,
  onToggleActive,
}: {
  r: QuestionReport;
  open: boolean;
  busy: boolean;
  onClose: (to: 'fixed' | 'dismissed') => void;
  onToggleActive: () => void;
}) {
  const counts: [ReportKind, number][] = (
    [
      ['wrong', r.n_wrong],
      ['category', r.n_category],
      ['media', r.n_media],
      ['other', r.n_other],
    ] as [ReportKind, number][]
  ).filter(([, n]) => n > 0);

  const media = [
    { label: 'صورة السؤال', url: r.image_url },
    { label: 'فيديو السؤال', url: r.video_url },
    { label: 'صورة الجواب', url: r.answer_image_url },
    { label: 'فيديو الجواب', url: r.answer_video_url },
  ].filter((m) => m.url);

  const pts = r.game === 'huroof' ? undefined : POINTS[r.level];
  const where =
    r.game === 'huroof'
      ? ['حروف']
      : [r.section_title ?? 'بدون قسم', r.category_name ?? '—'];

  return (
    <li className={`qrep__card${r.is_active ? '' : ' is-off'}`}>
      <div className="qrep__head">
        <span className="qrep__where">
          {where.map((w, i) => (
            <bdi key={i}>
              {i > 0 && <span className="qrep__sep"> › </span>}
              {w}
            </bdi>
          ))}
          {pts !== undefined && <span className="qrep__pts">{ar(pts)}</span>}
        </span>
        {!r.is_active && <span className="qrep__off">موقوف</span>}
      </div>

      <p className="qrep__q">{r.text_ar}</p>
      <p className="qrep__a">
        <span className="qrep__alabel">الجواب:</span> {r.answer_ar}
      </p>

      <div className="qrep__chips">
        {counts.map(([k, n]) => (
          <span key={k} className={`qrep__chip qrep__chip--${k}`}>
            {KIND_AR[k]}
            {n > 1 && <span className="qrep__n">×{ar(n)}</span>}
          </span>
        ))}
      </div>

      {media.length > 0 && (
        <p className="qrep__media">
          {media.map((m) => (
            <a
              key={m.label}
              // Web addresses only: a stored «javascript:» link must not
              // become something an admin can click.
              href={m.url && /^https?:\/\//i.test(m.url) ? m.url : undefined}
              target="_blank"
              rel="noreferrer"
            >
              {m.label}
            </a>
          ))}
        </p>
      )}

      {r.notes.length > 0 && (
        <ul className="qrep__notes">
          {r.notes.map((n, i) => (
            <li key={i}>
              <span className="qrep__notekind">{KIND_AR[n.kind]}</span>
              <span className="qrep__note">{n.note}</span>
              <span className="qrep__when">{when(n.at)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="qrep__foot">
        <span className="qrep__when">
          {r.first_at === r.last_at
            ? when(r.last_at)
            : `${when(r.first_at)} — ${when(r.last_at)}`}
        </span>
        <div className="qrep__actions">
          {open && (
            <>
              <Button size="sm" disabled={busy} onClick={() => onClose('fixed')}>
                تم الإصلاح
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onClose('dismissed')}>
                تجاهل
              </Button>
            </>
          )}
          <Button
            variant={r.is_active ? 'danger' : 'secondary'}
            size="sm"
            disabled={busy}
            onClick={onToggleActive}
          >
            {r.is_active ? 'أوقف السؤال' : 'رجّعه للعب'}
          </Button>
        </div>
      </div>
    </li>
  );
}
