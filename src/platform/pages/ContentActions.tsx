import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../components';
import { ar } from '../lib/arabic';
import {
  importQuestions,
  listQuestions,
  setCategoryBrief,
  setCategoryImage,
  updateQuestionMargins,
  updateQuestionPictures,
  type AdminCategory,
  type AdminQuestion,
  type ImportSummary,
} from '../lib/admin';
import { matchCategoryImages, type CategoryImagesResult } from '../lib/categoryImagesCsv';
import { matchCategoryBriefs, type CategoryBriefsResult } from '../lib/categoryBriefsCsv';
import { checkMedia, uploadQuestionMedia, type UploadProgress } from '../lib/questionMedia';
import { onlyNewQuestions, parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import {
  DbErrors,
  isMediaBlocked,
  MediaBlockedHint,
  MediaPicker,
  MediaReport,
  ParsePreview,
} from './ImportReports';
import { mediaUrl } from '../lib/images';

/* ── Delete, with a second press ─────────────────────────── */

/**
 * The box that appears under a section or category header after «احذف».
 * Says exactly what will go, because nothing here can be undone.
 */
export function DeleteConfirm({
  warning,
  onConfirm,
  onCancel,
}: {
  warning: string;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحذف.');
      setBusy(false);
    }
  }

  return (
    <div className="admin__confirm" role="alert">
      <p className="admin__confirmtext">{warning}</p>
      {error && <p className="auth__error">{error}</p>}
      <div className="admin__actions">
        <Button variant="danger" size="sm" disabled={busy} onClick={() => void confirm()}>
          {busy ? 'جارٍ الحذف…' : 'تأكيد الحذف'}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          تراجع
        </Button>
      </div>
    </div>
  );
}

/* ── Move a category to another section ──────────────────── */

/**
 * A popup listing every section. Tapping one moves the category there;
 * its questions, pictures and clips go with it untouched.
 */
export function MoveCategoryDialog({
  categoryName,
  currentSectionId,
  sections,
  onMove,
  onClose,
}: {
  categoryName: string;
  /** null when the category has no section. */
  currentSectionId: string | null;
  sections: { id: string; title_ar: string; is_published: boolean }[];
  onMove: (sectionId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy === null) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  async function pick(sectionId: string | null) {
    setBusy(sectionId ?? '');
    setError('');
    try {
      await onMove(sectionId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر نقل الفئة.');
      setBusy(null);
    }
  }

  const options = [
    ...sections.map((s) => ({
      id: s.id as string | null,
      label: s.title_ar,
      note: s.is_published ? '' : 'غير منشور',
    })),
    { id: null, label: 'بدون قسم', note: 'تظهر للاعبين تحت «أخرى»' },
  ];

  return (
    <div className="pmodal__backdrop" onClick={() => busy === null && onClose()}>
      <div
        className="pmodal admin__movedialog"
        role="dialog"
        aria-modal="true"
        aria-label={`انقل فئة ${categoryName}`}
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="pmodal__title">انقل فئة «{categoryName}»</h2>
        <p className="pmodal__body">
          اختر القسم اللي تبيها فيه. الأسئلة والصور تنتقل معها كما هي.
        </p>

        <ul className="admin__movelist">
          {options.map((o) => {
            const current = o.id === currentSectionId;
            return (
              <li key={o.id ?? '__none'}>
                <button
                  type="button"
                  className={`admin__moveopt${current ? ' is-current' : ''}`}
                  disabled={current || busy !== null}
                  onClick={() => void pick(o.id)}
                >
                  <span className="admin__movename">{o.label}</span>
                  <span className="admin__movenote">
                    {current
                      ? 'القسم الحالي'
                      : busy === (o.id ?? '')
                        ? 'جارٍ النقل…'
                        : o.note}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}

        <div className="pmodal__actions">
          <Button variant="ghost" size="sm" disabled={busy !== null} onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Re-upload a category's file, keep only the new rows ─── */

/**
 * The same file the category was made from, with more rows added. Every
 * row the category already holds (same question, same answer) is dropped
 * before anything is sent, so existing questions stay exactly as they are
 * and only the new ones are imported.
 */
export function UpdateQuestionsPanel({
  category,
  onDone,
}: {
  category: AdminCategory;
  onDone: (msg: string) => void | Promise<void>;
}) {
  const [have, setHave] = useState<AdminQuestion[] | null>(null);
  const [picProgress, setPicProgress] = useState<{ done: number; total: number } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [media, setMedia] = useState<File[]>([]);
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRef = useRef<HTMLInputElement>(null);

  // What the category holds right now, inactive questions included: the
  // database's duplicate rule counts them too.
  useEffect(() => {
    let live = true;
    listQuestions(category.id)
      .then((qs) => live && setHave(qs))
      .catch((e: unknown) =>
        live && setLoadError(e instanceof Error ? e.message : 'تعذّر تحميل أسئلة الفئة.'),
      );
    return () => {
      live = false;
    };
  }, [category.id]);

  async function onFile(file: File | undefined) {
    setSummary(null);
    setError('');
    setMedia([]);
    if (mediaRef.current) mediaRef.current.value = '';
    if (!file) {
      setParsed(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    setParsed(parseQuestionCsv(await file.text()));
  }

  const fresh = parsed && have ? onlyNewQuestions(parsed, have) : null;
  const rows = fresh?.parsed.rows ?? [];
  // Only the clips the NEW rows need: an existing question's clip is
  // already uploaded, and asking for it again would only add noise.
  const mediaCheck =
    fresh && fresh.parsed.mediaFiles.length > 0 ? checkMedia(fresh.parsed, media) : null;
  const mediaBlocked = isMediaBlocked(mediaCheck);
  // Questions already here whose pictures the file adds or changes.
  const pictures = fresh?.pictures ?? [];
  // And those whose margin («± 2») the file sets or changes.
  const margins = fresh?.margins ?? [];
  const changes = pictures.length + margins.length;
  const canImport = (rows.length > 0 || changes > 0) && !busy && !mediaBlocked;

  // The category as it will be once the new rows are in. A game takes two
  // questions at each value, so the thinnest level decides.
  const after = fresh
    ? {
        total: category.total + rows.length,
        games: Math.floor(
          Math.min(
            category.level_1 + fresh.parsed.counts[100],
            category.level_2 + fresh.parsed.counts[300],
            category.level_3 + fresh.parsed.counts[500],
          ) / 2,
        ),
      }
    : null;

  async function submit() {
    if (!fresh || !canImport) return;
    setBusy(true);
    setError('');
    try {
      const said: string[] = [];
      const problems: string[] = [];

      if (fresh.parsed.rows.length > 0) {
        let toSend = fresh.parsed.rows;
        if (fresh.parsed.mediaFiles.length > 0) {
          toSend = await uploadQuestionMedia(toSend, media, category.slug, setUploading);
          setUploading(null);
        }
        const result = await importQuestions(category.id, toSend);
        setSummary(result);
        said.push(`أُضيف ${ar(result.inserted)} سؤال جديد`);
        if (result.sampled && result.sampled > 0) {
          said.push(`وصار فيها عيّنة مجانية من ${ar(result.sampled)} أسئلة`);
        }
        if (result.errors.length > 0) {
          problems.push(`${ar(result.errors.length)} صف انرفض — شوف التفاصيل تحت`);
        }
      }

      if (pictures.length > 0) {
        const pics = await updateQuestionPictures(pictures, (done, total) =>
          setPicProgress({ done, total }),
        );
        setPicProgress(null);
        said.push(`تحدّثت صور ${ar(pics.done)} سؤال`);
        if (pics.failed.length > 0) {
          problems.push(
            `${ar(pics.failed.length)} صورة ما انحفظت (أولها «${pics.failed[0]!.text_ar}»: ${
              pics.failed[0]!.message
            })`,
          );
        }
      }

      if (margins.length > 0) {
        const ms = await updateQuestionMargins(margins);
        said.push(`تحدّث هامش ${ar(ms.done)} سؤال`);
        if (ms.failed.length > 0) {
          problems.push(`${ar(ms.failed.length)} هامش ما انحفظ (${ms.failed[0]!.message})`);
        }
      }

      const msg = `فئة «${category.name_ar}»: ${said.join('، ')}.`;
      if (problems.length > 0) {
        // Stay open: what failed needs fixing. Re-read the category so a
        // second press counts what just went in as already there.
        setHave(await listQuestions(category.id));
        setError(`${msg} لكن ${problems.join('، و')}.`);
        setBusy(false);
        return;
      }
      await onDone(msg);
    } catch (e) {
      setUploading(null);
      setPicProgress(null);
      setError(e instanceof Error ? e.message : 'تعذّر تحديث الأسئلة.');
      setBusy(false);
    }
  }

  return (
    <div className="admin__update">
      <h5 className="admin__updatetitle">تحديث أسئلة الفئة</h5>
      <p className="admin__hint">
        ارفع نفس ملف الفئة بعد ما تضيف له الأسئلة الجديدة أو الصور. الأسئلة
        اللي موجودة من قبل (نفس السؤال ونفس الإجابة) ما تتكرّر: ننزّل الجديدة
        بس، وإذا الملف فيه صور جديدة لسؤال موجود نحدّث صوره. الخانة الفاضية ما
        تمسح صورة موجودة.
      </p>

      {loadError && <p className="auth__error">{loadError}</p>}

      <div className="admin__upload">
        <label className="plabel" htmlFor="admin-update-csv">
          ملف الأسئلة (CSV)
        </label>
        <div className="admin__filerow">
          <input
            id="admin-update-csv"
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="admin__fileinput"
            disabled={busy}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <label className="admin__filebtn" htmlFor="admin-update-csv">
            اختر ملفاً
          </label>
          <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
            {fileName || 'لم يُختر ملف بعد'}
          </span>
        </div>
      </div>

      {parsed && !have && !loadError && (
        <p className="admin__hint">جارٍ مقارنة الملف بأسئلة الفئة…</p>
      )}

      {fresh && (
        <>
          <p className="admin__updatesplit" role="status">
            في الملف {ar(parsed?.rows.length ?? 0)} سؤال صالح:{' '}
            <b>{ar(rows.length)} جديد</b>
            {fresh.existing > 0 && `، و${ar(fresh.existing)} موجود من قبل`}
            {changes > 0 ? (
              <>
                {' '}
                —{' '}
                <b>
                  منها{' '}
                  {[
                    pictures.length > 0 ? `${ar(pictures.length)} بتتحدّث صورها` : '',
                    margins.length > 0 ? `${ar(margins.length)} بيتحدّث هامشها` : '',
                  ]
                    .filter(Boolean)
                    .join(' و')}
                </b>
                .
              </>
            ) : (
              fresh.existing > 0 && ' (بنتخطّاه).'
            )}
          </p>

          {fresh.parsed.mediaFiles.length > 0 && (
            <MediaPicker
              id="admin-update-media"
              needed={fresh.parsed.mediaFiles.length}
              files={media}
              inputRef={mediaRef}
              onChange={setMedia}
            />
          )}
          {mediaCheck && (
            <MediaReport check={mediaCheck} needed={fresh.parsed.mediaFiles.length} />
          )}

          {(rows.length > 0 || fresh.parsed.issues.length > 0) && (
            <ParsePreview
              parsed={fresh.parsed}
              heading={`الأسئلة الجديدة — ${ar(rows.length)} سؤال`}
              showGames={false}
            />
          )}

          {after && rows.length > 0 && (
            <p className="admin__updatesplit">
              بعد الإضافة: الفئة فيها {ar(after.total)} سؤال وتكفي{' '}
              <b>{ar(after.games)} مباراة</b>.
            </p>
          )}
        </>
      )}

      <DbErrors summary={summary} />

      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {fresh && (
        <Button size="sm" disabled={!canImport} onClick={() => void submit()}>
          {uploading
            ? `جارٍ رفع المقاطع ${ar(uploading.done)}/${ar(uploading.total)}…`
            : picProgress
              ? `جارٍ تحديث الصور ${ar(picProgress.done)}/${ar(picProgress.total)}…`
              : busy
                ? 'جارٍ الحفظ…'
                : rows.length > 0 && changes > 0
                  ? `أضف ${ar(rows.length)} سؤال وحدّث ${ar(changes)}`
                  : rows.length > 0
                    ? `أضف ${ar(rows.length)} سؤال جديد`
                    : pictures.length > 0 && margins.length === 0
                      ? `حدّث صور ${ar(pictures.length)} سؤال`
                      : margins.length > 0 && pictures.length === 0
                        ? `حدّث هامش ${ar(margins.length)} سؤال`
                        : changes > 0
                          ? `حدّث ${ar(changes)} تغيير`
                          : 'ما فيه شي جديد'}
        </Button>
      )}
      {fresh && rows.length === 0 && changes === 0 && (parsed?.rows.length ?? 0) > 0 && (
        <p className="admin__hint">
          كل الأسئلة اللي في الملف موجودة في الفئة من قبل، وبنفس الصور.
        </p>
      )}
      <MediaBlockedHint check={mediaCheck} />
    </div>
  );
}

/* ── Category pictures from a sheet ──────────────────────── */

/**
 * A CSV of category name + picture link. Each name is matched to the
 * category of that name and, after a preview, its picture is set to the
 * link. Nothing is written until the button is pressed.
 */
export function CategoryImagesPanel({
  categories,
  onDone,
}: {
  categories: AdminCategory[];
  onDone: (msg: string) => void | Promise<void>;
}) {
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<CategoryImagesResult | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');

  async function onFile(file: File | undefined) {
    setError('');
    if (!file) {
      setResult(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    setResult(matchCategoryImages(await file.text(), categories));
  }

  const toApply = (result?.matches ?? []).filter((m) => !m.unchanged);
  const same = (result?.matches.length ?? 0) - toApply.length;
  const jobs = toApply.flatMap((m) => m.categories.map((c) => ({ id: c.id, url: m.url })));

  async function apply() {
    if (jobs.length === 0 || progress) return;
    setError('');
    setProgress({ done: 0, total: jobs.length });
    let done = 0;
    try {
      for (const job of jobs) {
        await setCategoryImage(job.id, job.url);
        done += 1;
        setProgress({ done, total: jobs.length });
      }
      await onDone(`تحدّثت صورة ${ar(done)} فئة.`);
    } catch (e) {
      // Some may already be saved; say how many, so a retry makes sense.
      setError(
        `${e instanceof Error ? e.message : 'تعذّر حفظ الصور.'} — انحفظت ${ar(done)} من ${ar(
          jobs.length,
        )} قبل الخطأ.`,
      );
      setProgress(null);
    }
  }

  const problems = [...(result?.unmatched ?? []), ...(result?.problems ?? [])].sort(
    (a, b) => a.line - b.line,
  );

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">صور الفئات من ملف</h3>
      <p className="admin__hint">
        ملف CSV فيه عمودين: <code>section</code> (اسم الفئة) و<code>url</code> (رابط
        الصورة، يبدأ بـ https). كل اسم يطابق فئة، تصير صورتها هذا الرابط.
      </p>

      <div className="admin__upload">
        <div className="admin__filerow">
          <input
            id="admin-images-csv"
            type="file"
            accept=".csv,text/csv"
            className="admin__fileinput"
            disabled={progress !== null}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <label className="admin__filebtn" htmlFor="admin-images-csv">
            اختر ملفاً
          </label>
          <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
            {fileName || 'لم يُختر ملف بعد'}
          </span>
        </div>
      </div>

      {result && (
        <>
          <p className="admin__updatesplit" role="status">
            <b>{ar(toApply.length)} فئة بتتغيّر صورتها</b>
            {same > 0 && `، و${ar(same)} صورتها نفس الرابط من قبل`}
            {problems.length > 0 && `، و${ar(problems.length)} سطر ما ينفع`}.
          </p>

          {toApply.length > 0 && (
            <ul className="admin__imglist">
              {toApply.map((m) => (
                <li key={m.line}>
                  <img src={mediaUrl(m.url)} alt="" referrerPolicy="no-referrer" loading="lazy" />
                  <span className="admin__imgname">
                    {m.categories[0]?.name_ar}
                    {m.categories.length > 1 && ` (${ar(m.categories.length)} فئات بنفس الاسم)`}
                  </span>
                  {m.categories.some((c) => c.image_url) && (
                    <span className="admin__imgnote">تستبدل الصورة الحالية</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          {problems.length > 0 && (
            <div className="admin__issues" role="alert">
              <p className="admin__issueshead">هذه الأسطر ما راح تُستخدم:</p>
              <ul>
                {problems.slice(0, 20).map((p, i) => (
                  <li key={i}>
                    {p.line > 0 ? `سطر ${ar(p.line)}: ` : ''}
                    {p.name ? `«${p.name}» — ` : ''}
                    {p.message}
                  </li>
                ))}
              </ul>
              {problems.length > 20 && (
                <p className="admin__issuesmore">و{ar(problems.length - 20)} غيرها…</p>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <Button disabled={jobs.length === 0 || progress !== null} onClick={() => void apply()}>
          {progress
            ? `جارٍ الحفظ ${ar(progress.done)}/${ar(progress.total)}…`
            : jobs.length > 0
              ? `طبّق الصور على ${ar(jobs.length)} فئة`
              : 'ما فيه صور جديدة'}
        </Button>
      )}
    </Card>
  );
}

/* ── Category briefs from info.csv ───────────────────────── */

/**
 * info.csv — section, brief. The text behind the «i» on each category card.
 * Matched by name like the picture sheet; nothing is written until the
 * button is pressed.
 */
export function CategoryBriefsPanel({
  categories,
  onDone,
}: {
  categories: AdminCategory[];
  onDone: (msg: string) => void | Promise<void>;
}) {
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<CategoryBriefsResult | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');

  async function onFile(file: File | undefined) {
    setError('');
    if (!file) {
      setResult(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    setResult(matchCategoryBriefs(await file.text(), categories));
  }

  const jobs = (result?.matches ?? []).flatMap((m) =>
    m.categories.map((c) => ({ id: c.id, name: c.name_ar, brief: m.brief })),
  );

  async function apply() {
    if (jobs.length === 0 || progress) return;
    setError('');
    setProgress({ done: 0, total: jobs.length });
    let done = 0;
    try {
      for (const job of jobs) {
        await setCategoryBrief(job.id, job.brief);
        done += 1;
        setProgress({ done, total: jobs.length });
      }
      await onDone(`انحفظت نبذة ${ar(done)} فئة.`);
    } catch (e) {
      setError(
        `${e instanceof Error ? e.message : 'تعذّر حفظ النبذة.'} — انحفظت ${ar(done)} من ${ar(
          jobs.length,
        )} قبل الخطأ.`,
      );
      setProgress(null);
    }
  }

  const problems = [...(result?.unmatched ?? []), ...(result?.problems ?? [])].sort(
    (a, b) => a.line - b.line,
  );

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">نبذة الفئات من ملف</h3>
      <p className="admin__hint">
        ملف <code>info.csv</code> فيه عمودين: <code>section</code> (اسم الفئة) و
        <code>brief</code> (النبذة). تظهر للاعبين لما يضغطون «i» على بطاقة الفئة،
        مع زر «تجربة الفئة».
      </p>

      <div className="admin__upload">
        <div className="admin__filerow">
          <input
            id="admin-briefs-csv"
            type="file"
            accept=".csv,text/csv"
            className="admin__fileinput"
            disabled={progress !== null}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <label className="admin__filebtn" htmlFor="admin-briefs-csv">
            اختر ملفاً
          </label>
          <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
            {fileName || 'لم يُختر ملف بعد'}
          </span>
        </div>
      </div>

      {result && (
        <>
          <p className="admin__updatesplit" role="status">
            <b>{ar(jobs.length)} فئة بتنحفظ نبذتها</b>
            {problems.length > 0 && `، و${ar(problems.length)} سطر ما ينفع`}.
          </p>

          {result.matches.length > 0 && (
            <ul className="admin__brieflist">
              {result.matches.map((m) => (
                <li key={m.line}>
                  <b>{m.categories[0]?.name_ar}</b>
                  {m.categories.length > 1 && ` (${ar(m.categories.length)} فئات بنفس الاسم)`}
                  <span>{m.brief}</span>
                </li>
              ))}
            </ul>
          )}

          {problems.length > 0 && (
            <div className="admin__issues" role="alert">
              <p className="admin__issueshead">هذه الأسطر ما راح تُستخدم:</p>
              <ul>
                {problems.slice(0, 20).map((p, i) => (
                  <li key={i}>
                    {p.line > 0 ? `سطر ${ar(p.line)}: ` : ''}
                    {p.name ? `«${p.name}» — ` : ''}
                    {p.message}
                  </li>
                ))}
              </ul>
              {problems.length > 20 && (
                <p className="admin__issuesmore">و{ar(problems.length - 20)} غيرها…</p>
              )}
            </div>
          )}
        </>
      )}

      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <Button disabled={jobs.length === 0 || progress !== null} onClick={() => void apply()}>
          {progress
            ? `جارٍ الحفظ ${ar(progress.done)}/${ar(progress.total)}…`
            : jobs.length > 0
              ? `احفظ نبذة ${ar(jobs.length)} فئة`
              : 'ما فيه نبذة تنحفظ'}
        </Button>
      )}
    </Card>
  );
}
