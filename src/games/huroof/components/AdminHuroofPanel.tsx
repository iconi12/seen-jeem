import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Stat, StatRow } from '@platform/components';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import { ar } from '@platform/lib/arabic';
import {
  deleteAllHuroof,
  huroofOverview,
  importHuroofQuestions,
  type HuroofImportSummary,
  type HuroofLetterRow,
} from '@platform/lib/admin';
import { DeleteConfirm } from '@platform/pages/ContentActions';
import { AdminHuroofQuestions } from './AdminHuroofQuestions';
import { parseHuroofCsv, type HuroofParseResult } from '../lib/questionCsv';
import { HEX_COUNT, PLAYABLE_LETTERS } from '../lib/letters';
import './adminHuroof.css';

/**
 * حروف's tab.
 *
 * The grid is the whole point of this screen. The alphabet is 28 and the board
 * is 25, so up to three letters may sit a game out — but the 26th empty letter
 * stops every board. The number that matters is therefore how many letters are
 * covered against the 25 a board needs, not whether any single one is empty.
 *
 * It is a heatmap, which means the colour job is magnitude: one hue, more is
 * darker, four steps. Empty is not "step zero" of that ramp — it is a status,
 * and it is marked with a symbol and a word as well as a colour so it does not
 * depend on being able to see red.
 */

/** Which ramp step a count falls in. Ordered, so the reader sees the order. */
function bucket(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count === 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 10) return 3;
  return 4;
}

const BUCKET_LABEL = ['لا يوجد', '1–2', '3–5', '6–10', '11+'];

export function AdminHuroofPanel({ onNotice }: { onNotice?: (msg: string) => void }) {
  const [grid, setGrid] = useState<HuroofLetterRow[] | null>(null);
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState<HuroofParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<HuroofImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // The letter whose questions are listed under the grid.
  const [openLetter, setOpenLetter] = useState<string | null>(null);
  const [wipeAll, setWipeAll] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setGrid(await huroofOverview());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل تغطية الحروف.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const rows = grid ?? [];
    const counts = rows.map((r) => r.active);
    const empty = rows.filter((r) => r.active === 0);
    return {
      questions: counts.reduce((n, c) => n + c, 0),
      covered: rows.length - empty.length,
      letters: rows.length,
      empty: empty.map((r) => r.letter),
      // Among the letters that can actually be dealt, the thinnest decides how
      // soon questions come round again. An empty letter is not "weakest" — it
      // is simply not dealt, so it must not be what this reports.
      weakest: rows
        .filter((r) => r.active > 0)
        .reduce<HuroofLetterRow | null>(
          (a, b) => (a === null || b.active < a.active ? b : a),
          null,
        ),
    };
  }, [grid]);

  const ready = grid !== null && totals.covered >= HEX_COUNT;

  /**
   * The grid's letters come from the database, not from this file, so an
   * un-applied migration shows up here as a shorter alphabet. Without this
   * check that reads as "حروف only has 25 letters" — a fact about the game
   * rather than a fact about a database that is behind, which is the single
   * most confusing way this can fail.
   */
  const dbLetters = grid?.length ?? 0;
  const stale = grid !== null && dbLetters < PLAYABLE_LETTERS.length;

  async function onFile(file: File | undefined) {
    setSummary(null);
    if (!file) {
      setParsed(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    setParsed(parseHuroofCsv(await file.text()));
  }

  async function submit() {
    if (!parsed || parsed.rows.length === 0 || busy) return;
    setBusy(true);
    try {
      const result = await importHuroofQuestions(parsed.rows);
      setSummary(result);
      setParsed(null);
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
      onNotice?.(`أُضيف ${ar(result.inserted)} سؤالاً، وعُدّل ${ar(result.updated)}.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر رفع الأسئلة.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!error && !grid && <Spinner label="جارٍ تحميل التغطية…" />}

      {stale && (
        <Card className="hfa-stale">
          <h3 className="hfa-stale__title">قاعدة البيانات متأخّرة عن التطبيق</h3>
          <p className="hfa-stale__body">
            الأبجدية في قاعدة البيانات {ar(dbLetters)} حرفاً، والتطبيق يتوقّع{' '}
            {ar(PLAYABLE_LETTERS.length)}. إلى أن تُطبَّق آخر ماجريشن، الشبكة تحتها ناقصة،
            وأي إجابة تبدأ بحرف غير موجود عندها — مثل «ثعلب» — سيرفضها الاستيراد.
          </p>
          <p className="hfa-stale__body">
            طبّق <code>supabase/migrations/20260816000600_huroof.sql</code> و
            <code>20260816000700_huroof_rpc.sql</code> ثم أعِد تحميل الصفحة.
          </p>
        </Card>
      )}

      {grid && (
        <StatRow>
          <Stat label="الأسئلة" value={ar(totals.questions)} />
          <Stat
            label="الحروف المغطّاة"
            value={`${ar(totals.covered)}/${ar(totals.letters)}`}
            tone={ready ? 'good' : 'bad'}
            hint={
              ready
                ? `اللوحة تسحب ${ar(HEX_COUNT)} منها`
                : `ناقص ${ar(HEX_COUNT - totals.covered)} حرفاً للوصول إلى ${ar(HEX_COUNT)}`
            }
          />
          <Stat
            label="أضعف حرف"
            value={totals.weakest ? totals.weakest.letter : '—'}
            hint={
              totals.weakest
                ? `${ar(totals.weakest.active)} سؤالاً — وهو الذي يحدّد عدد المباريات`
                : undefined
            }
          />
        </StatRow>
      )}

      {grid && (
        <Card>
          <div className="hfa-cover">
            <ul className="hfa-grid">
            {grid.map((row) => {
              const b = bucket(row.active);
              return (
                <li key={row.letter}>
                  {/* A button: clicking a letter lists its questions below. */}
                  <button
                    type="button"
                    className={`hfa-cell hfa-cell--${b}${
                      openLetter === row.letter ? ' is-selected' : ''
                    }`}
                    title={`${row.letter}: ${row.active} سؤالاً — اضغط لعرض الأسئلة`}
                    aria-pressed={openLetter === row.letter}
                    onClick={() => setOpenLetter(openLetter === row.letter ? null : row.letter)}
                  >
                    <span className="hfa-cell__letter">{row.letter}</span>
                    <span className="hfa-cell__count">
                      {/* No dot separator near a number anywhere: the middle dot
                          · is the same glyph as the Arabic-Indic zero ٠. */}
                      <bdi>{ar(row.active)}</bdi>
                    </span>
                    {b === 0 && (
                      <span className="hfa-cell__flag">
                        <span aria-hidden="true">!</span>
                        <span className="hfa-sr">لا توجد أسئلة</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            </ul>

            <div className="hfa-aside">
              <h2 className="admin__barTitle">تغطية الحروف</h2>
              <p className="hfa-note">
                {ready
                  ? `الأبجدية ${ar(totals.letters)} حرفاً واللوحة ${ar(HEX_COUNT)}، فكل مباراة تسحب ${ar(HEX_COUNT)} حروف عشوائياً من المغطّاة. الحرف الفارغ يجلس المباراة، ولا يُحذف.`
                  : `اللوحة تحتاج ${ar(HEX_COUNT)} حرفاً عليها أسئلة، والمغطّى الآن ${ar(totals.covered)} فقط.`}
              </p>
              {/* A legend, because the colour carries magnitude. Every cell
                  prints its count too, so nothing here is colour-only. */}
              <ul className="hfa-legend">
                {BUCKET_LABEL.map((label, i) => (
                  <li key={label}>
                    <span className={`hfa-key hfa-key--${i}`} aria-hidden="true" />
                    {label} {i === 0 ? '' : 'سؤالاً'}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="hfa-hint">اضغط على أي حرف عشان تشوف أسئلته وتحذف منها.</p>
        </Card>
      )}

      {openLetter && (
        <AdminHuroofQuestions
          letter={openLetter}
          onClose={() => setOpenLetter(null)}
          onChanged={async (msg) => {
            onNotice?.(msg);
            await load();
          }}
        />
      )}

      <Card className="admin__panel">
        <h3 className="admin__paneltitle">رفع أسئلة حروف</h3>
        <div className="admin__form">
          <div className="admin__upload">
            <label className="plabel" htmlFor="hf-csv">
              ملف الأسئلة (CSV)
            </label>
            <div className="admin__filerow">
              <input
                id="hf-csv"
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="admin__fileinput"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
              <label className="admin__filebtn" htmlFor="hf-csv">
                اختر ملفاً
              </label>
              <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
                {fileName || 'لم يُختر ملف بعد'}
              </span>
            </div>
            <p className="admin__hint">
              عمودان فقط: <code>question</code> و<code>answer</code>. لا يوجد عمود للحرف —
              الحرف تستنتجه قاعدة البيانات من الإجابة، فلا يمكن أن يُكتب خطأ.
            </p>
          </div>

          {parsed && (
            <div className="admin__preview">
              <p className="admin__previewhead">
                {fileName} — {ar(parsed.rows.length)} سؤالاً صالحاً
              </p>
              <div className="admin__counts">
                {parsed.enough ? (
                  <span className="admin__gamespill">
                    يغطي {ar(parsed.covered)} حرفاً — يكفي للوحة وحده
                  </span>
                ) : (
                  <span>
                    يغطي {ar(parsed.covered)} حرفاً من {ar(HEX_COUNT)} المطلوبة
                    {parsed.missing.length > 0 &&
                      ` — بلا أسئلة: ${parsed.missing.join('، ')}`}
                  </span>
                )}
              </div>

              {parsed.issues.length > 0 && (
                <div className="admin__issues" role="alert">
                  <p className="admin__issueshead">
                    {ar(parsed.issues.length)} مشكلة — هذه الصفوف لن تُستورد:
                  </p>
                  <ul>
                    {/* Capped, and it says so: a 900-row file with a broken
                        column would otherwise render nine hundred lines. */}
                    {parsed.issues.slice(0, 12).map((issue) => (
                      <li key={`${issue.line}-${issue.message}`}>
                        {issue.line > 0 ? `سطر ${ar(issue.line)}: ` : ''}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                  {parsed.issues.length > 12 && (
                    <p className="admin__issuesmore">
                      و{ar(parsed.issues.length - 12)} أخرى…
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {summary && summary.errors.length > 0 && (
            <div className="admin__issues" role="alert">
              <p className="admin__issueshead">
                رفضت قاعدة البيانات {ar(summary.errors.length)} صفاً:
              </p>
              <ul>
                {summary.errors.slice(0, 8).map((e) => (
                  <li key={e.row_index}>
                    سطر {ar(e.row_index)}: {e.detail}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Button
            disabled={busy || !parsed || parsed.rows.length === 0}
            onClick={() => void submit()}
          >
            {busy ? 'جارٍ الرفع…' : 'ارفع الأسئلة'}
          </Button>
        </div>
      </Card>

      {/* Emptying the whole bank — e.g. before uploading a fresh file. Last
          on the page and behind a second press, on purpose. */}
      {grid && totals.questions > 0 && (
        <Card className="admin__panel hfa-wipe">
          <div className="hfa-wipe__row">
            <div>
              <h3 className="admin__paneltitle">حذف كل أسئلة حروف</h3>
              <p className="admin__hint">
                يحذف كل أسئلة حروف ({ar(totals.questions)} سؤال) من كل الحروف. مفيد قبل
                ما ترفع ملف جديد كامل.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="admin__delbtn"
              aria-expanded={wipeAll}
              onClick={() => setWipeAll(!wipeAll)}
            >
              احذف كل أسئلة حروف
            </Button>
          </div>
          {wipeAll && (
            <DeleteConfirm
              warning={`بتنحذف كل أسئلة حروف (${ar(
                totals.questions,
              )} سؤال). ما تقدر ترجعها بعدين، واللعبة ما تشتغل لين ترفع أسئلة جديدة.`}
              onConfirm={async () => {
                const n = await deleteAllHuroof();
                setWipeAll(false);
                setOpenLetter(null);
                onNotice?.(`انحذفت كل أسئلة حروف (${ar(n)} سؤال).`);
                await load();
              }}
              onCancel={() => setWipeAll(false)}
            />
          )}
        </Card>
      )}
    </>
  );
}
