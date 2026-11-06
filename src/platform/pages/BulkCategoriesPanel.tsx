import { useRef, useState } from 'react';
import { Button, Card } from '../components';
import { ar } from '../lib/arabic';
import {
  createCategory,
  importQuestions,
  type AdminCategory,
  type AdminSection,
} from '../lib/admin';
import { normaliseName } from '../lib/categoryImagesCsv';
import { checkMedia, uploadQuestionMedia, type UploadProgress } from '../lib/questionMedia';
import { parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import { isMediaBlocked, MediaBlockedHint, MediaPicker, MediaReport } from './ImportReports';

/**
 * Several categories at once: one CSV per category, all into one section.
 * Each file becomes a category named after the file («سيارات.csv» →
 * «سيارات»), the name editable before the press. The files are imported
 * one after another exactly as «فئة جديدة» would, and one that fails does
 * not stop the rest.
 */

interface Item {
  key: string;
  fileName: string;
  name: string;
  parsed: ParseResult;
}

type Status = { state: 'working' | 'done' | 'failed'; message: string };

export function BulkCategoriesPanel({
  sections,
  existing,
  onDone,
  onNotice,
}: {
  sections: AdminSection[];
  /** Every category there is, to catch a name that is already taken. */
  existing: AdminCategory[];
  onDone: (msg: string) => void | Promise<void>;
  /** For a run that ends with failures: the panel stays open to show them. */
  onNotice: (msg: string) => void | Promise<void>;
}) {
  const [sectionId, setSectionId] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [media, setMedia] = useState<File[]>([]);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRef = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    setStatus({});
    const list = Array.from(files ?? []);
    const read = await Promise.all(
      list.map(async (f, i) => ({
        key: `${i}-${f.name}`,
        fileName: f.name,
        name: f.name.replace(/\.[^.]+$/, '').trim().slice(0, 30),
        parsed: parseQuestionCsv(await f.text()),
      })),
    );
    setItems(read.sort((a, b) => a.name.localeCompare(b.name, 'ar')));
  }

  const taken = new Set(existing.map((c) => normaliseName(c.name_ar)));

  // Every clip any of the files asks for, checked against one folder.
  const allMedia = [...new Set(items.flatMap((it) => it.parsed.mediaFiles))];
  const mediaCheck = allMedia.length > 0 ? checkMedia({ mediaFiles: allMedia }, media) : null;
  const mediaBlocked = isMediaBlocked(mediaCheck);

  /** Why a file will be skipped, or '' when it is ready to go. */
  function problem(it: Item, index: number): string {
    const key = normaliseName(it.name);
    if (!key) return 'اسم الفئة فارغ';
    if (taken.has(key)) return 'الاسم موجود من قبل — استخدم «حدّث الأسئلة» لها';
    if (items.findIndex((o) => normaliseName(o.name) === key) < index) {
      return 'نفس اسم ملف ثاني فوق';
    }
    if (it.parsed.rows.length === 0) return 'ما فيه أسئلة صالحة';
    if (it.parsed.mediaFiles.length > 0) {
      const missing = checkMedia(it.parsed, media).missing.length;
      if (missing > 0) return `ينقصه ${ar(missing)} مقطع من المجلد`;
    }
    return '';
  }

  const ready = items.filter((it, i) => problem(it, i) === '' && status[it.key]?.state !== 'done');
  const chosenSection = sections.find((s) => s.id === sectionId) ?? null;

  function rename(key: string, name: string) {
    setItems((list) => list.map((it) => (it.key === key ? { ...it, name } : it)));
  }

  async function run() {
    if (ready.length === 0 || busy || mediaBlocked) return;
    setBusy(true);
    let ok = 0;
    let failed = 0;
    let questions = 0;

    for (const it of ready) {
      setStatus((s) => ({ ...s, [it.key]: { state: 'working', message: 'جارٍ الإضافة…' } }));
      let created = false;
      try {
        const category = await createCategory(it.name.trim(), sectionId || null);
        created = true;
        let rows = it.parsed.rows;
        if (it.parsed.mediaFiles.length > 0) {
          rows = await uploadQuestionMedia(rows, media, category.slug, setUploading);
          setUploading(null);
        }
        const result = await importQuestions(category.id, rows);
        questions += result.inserted;
        const refused = result.errors.length;
        setStatus((s) => ({
          ...s,
          [it.key]: {
            state: 'done',
            message:
              `${ar(result.inserted)} سؤال` +
              (refused > 0 ? ` — ${ar(refused)} صف انرفض` : '') +
              (result.sampled && result.sampled > 0 ? '، مع عيّنة مجانية' : ''),
          },
        }));
        ok += 1;
      } catch (e) {
        setUploading(null);
        const msg = e instanceof Error ? e.message : 'تعذّرت الإضافة.';
        setStatus((s) => ({
          ...s,
          [it.key]: {
            state: 'failed',
            message: created
              ? `${msg} — الفئة انضافت فاضية، ارفع أسئلتها من «حدّث الأسئلة».`
              : msg,
          },
        }));
        failed += 1;
      }
    }

    setBusy(false);
    const where = chosenSection ? ` في قسم «${chosenSection.title_ar}»` : ' بدون قسم';
    const msg = `أُضيفت ${ar(ok)} فئة${where} مع ${ar(questions)} سؤال.`;
    if (failed > 0) {
      await onNotice(`${msg} و${ar(failed)} ما انضافت — شوف التفاصيل.`);
    } else {
      await onDone(msg);
    }
  }

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">عدة فئات مرة وحدة</h3>
      <div className="admin__form">
        <div className="admin__grid">
          <div className="admin__cell">
            <label className="plabel" htmlFor="admin-bulk-section">
              القسم (لكل الفئات)
            </label>
            <select
              id="admin-bulk-section"
              className="pfield"
              value={sectionId}
              disabled={busy}
              onChange={(e) => setSectionId(e.target.value)}
            >
              <option value="">بدون قسم</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title_ar}
                  {s.is_published ? '' : ' (غير منشور)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="admin__upload">
          <label className="plabel" htmlFor="admin-bulk-csv">
            ملفات الأسئلة (CSV) — ملف لكل فئة
          </label>
          <div className="admin__filerow">
            <input
              id="admin-bulk-csv"
              ref={fileRef}
              type="file"
              multiple
              accept=".csv,text/csv"
              className="admin__fileinput"
              disabled={busy}
              onChange={(e) => void onFiles(e.target.files)}
            />
            <label className="admin__filebtn" htmlFor="admin-bulk-csv">
              اختر الملفات
            </label>
            <span className={`admin__filename${items.length ? '' : ' is-empty'}`}>
              {items.length ? `${ar(items.length)} ملف` : 'لم تُختر ملفات بعد'}
            </span>
          </div>
          <div className="admin__hint">
            <p>
              كل ملف يصير فئة باسمه — ملف «سيارات» يصير فئة «سيارات» — وتقدر
              تعدّل الاسم تحت. نفس أعمدة «فئة جديدة»: <code>question</code>،{' '}
              <code>answer</code>، <code>points</code>.
            </p>
          </div>
        </div>

        {allMedia.length > 0 && (
          <MediaPicker
            id="admin-bulk-media"
            needed={allMedia.length}
            chosen={media.length}
            inputRef={mediaRef}
            onChange={setMedia}
          />
        )}
        {mediaCheck && <MediaReport check={mediaCheck} needed={allMedia.length} />}

        {items.length > 0 && (
          <div className="admin__tablewrap">
            <table className="admin__table admin__bulktable">
              <thead>
                <tr>
                  <th scope="col">اسم الفئة</th>
                  <th scope="col">100</th>
                  <th scope="col">300</th>
                  <th scope="col">500</th>
                  <th scope="col">ألعاب</th>
                  <th scope="col">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => {
                  const why = problem(it, i);
                  const st = status[it.key];
                  const skipped = st?.state !== 'done' && why !== '';
                  return (
                    <tr key={it.key} className={skipped ? 'is-skipped' : ''}>
                      <td>
                        <input
                          className="pfield admin__bulkname"
                          value={it.name}
                          maxLength={30}
                          disabled={busy || st?.state === 'done'}
                          aria-label={`اسم الفئة من ${it.fileName}`}
                          onChange={(e) => rename(it.key, e.target.value)}
                        />
                        <span className="admin__bulkfile">{it.fileName}</span>
                      </td>
                      <td>{ar(it.parsed.counts[100])}</td>
                      <td>{ar(it.parsed.counts[300])}</td>
                      <td>{ar(it.parsed.counts[500])}</td>
                      <td>
                        <span className={`admin__games${it.parsed.games === 0 ? ' is-zero' : ''}`}>
                          {ar(it.parsed.games)}
                        </span>
                      </td>
                      <td>
                        {st ? (
                          <span className={`admin__bulkstate is-${st.state}`}>
                            {st.state === 'done' ? '✓ ' : st.state === 'failed' ? '✗ ' : ''}
                            {st.message}
                          </span>
                        ) : why ? (
                          <span className="admin__bulkstate is-failed">بيتخطّاه: {why}</span>
                        ) : (
                          <span className="admin__bulkstate">
                            جاهز
                            {it.parsed.issues.length > 0 &&
                              ` — ${ar(it.parsed.issues.length)} سطر فيه مشكلة بيتخطّاه`}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {chosenSection && !chosenSection.is_published && items.length > 0 && (
          <p className="admin__hidden" role="status">
            قسم «{chosenSection.title_ar}» غير منشور، فالفئات راح تنحفظ بس اللاعبين
            ما يشوفونها لين تنشره.
          </p>
        )}

        {items.length > 0 && (
          <Button disabled={ready.length === 0 || busy || mediaBlocked} onClick={() => void run()}>
            {uploading
              ? `جارٍ رفع المقاطع ${ar(uploading.done)}/${ar(uploading.total)}…`
              : busy
                ? 'جارٍ الإضافة…'
                : ready.length > 0
                  ? `أضف ${ar(ready.length)} فئة`
                  : 'ما فيه فئات جاهزة'}
          </Button>
        )}
        <MediaBlockedHint check={mediaCheck} />
      </div>
    </Card>
  );
}
