import { useEffect, useRef, useState } from 'react';
import { Button, Card } from '../components';
import { ar } from '../lib/arabic';
import {
  createCategory,
  CATEGORY_NAME_MAX,
  importQuestions,
  listQuestions,
  updateQuestionMargins,
  updateQuestionPictures,
  type AdminCategory,
  type AdminSection,
} from '../lib/admin';
import { normaliseName } from '../lib/categoryImagesCsv';
import { checkMedia, uploadQuestionMedia, type UploadProgress } from '../lib/questionMedia';
import {
  onlyNewQuestions,
  parseQuestionCsv,
  type ExistingQuestion,
  type ParseResult,
  type MarginUpdate,
  type PictureUpdate,
} from '@games/seen-jeem/lib/questionCsv';
import { isMediaBlocked, MediaBlockedHint, MediaPicker, MediaReport } from './ImportReports';

/**
 * Brings the site in line with a folder of category files — one CSV per
 * category — without having to remember what was uploaded before.
 *
 * For every file it works out the right move by itself:
 *   • no category of that name  → create it in the chosen section;
 *   • the category exists       → add only the questions it does not have;
 *   • nothing new               → «محدّثة», skipped.
 * So the whole folder can be picked every time, and running it twice
 * changes nothing the second time.
 *
 * A working sheet with a `status` column contributes its approved rows
 * only, and its `section` column names the category.
 */

interface Item {
  key: string;
  fileName: string;
  name: string;
  parsed: ParseResult;
}

type Have =
  | { state: 'loading' }
  | { state: 'ready'; qs: ExistingQuestion[] }
  | { state: 'error'; message: string };

type Plan =
  | { kind: 'skip'; why: string }
  | { kind: 'wait' }
  | { kind: 'new'; send: ParseResult }
  | {
      kind: 'add';
      category: AdminCategory;
      /** New questions — may be none when only pictures change. */
      send: ParseResult;
      /** Questions already on the site getting new pictures. */
      pictures: PictureUpdate[];
      /** Questions already on the site getting a new margin. */
      margins: MarginUpdate[];
      existing: number;
    }
  | { kind: 'same'; category: AdminCategory; existing: number };

type Status = { state: 'working' | 'done' | 'failed'; message: string };

export function BulkCategoriesPanel({
  sections,
  existing,
  onDone,
  onNotice,
}: {
  sections: AdminSection[];
  /** Every category on the site, sectioned or not. */
  existing: AdminCategory[];
  onDone: (msg: string) => void | Promise<void>;
  /** For a run that ends with failures: the panel stays open to show them. */
  onNotice: (msg: string) => void | Promise<void>;
}) {
  const [sectionId, setSectionId] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [media, setMedia] = useState<File[]>([]);
  const [haves, setHaves] = useState<Record<string, Have>>({});
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const mediaRef = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    setStatus({});
    const list = Array.from(files ?? []);
    const read = await Promise.all(
      list.map(async (f, i) => {
        const parsed = parseQuestionCsv(await f.text());
        return {
          key: `${i}-${f.name}`,
          fileName: f.name,
          // The sheet's own section column wins over the file name.
          name: (parsed.sectionName ?? f.name.replace(/\.[^.]+$/, '')).trim().slice(0, CATEGORY_NAME_MAX),
          parsed,
        };
      }),
    );
    setItems(read.sort((a, b) => a.name.localeCompare(b.name, 'ar')));
  }

  const byName = new Map<string, AdminCategory[]>();
  for (const c of existing) {
    const k = normaliseName(c.name_ar);
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const sectionOf = (id: string) =>
    sections.find((s) => s.categories.some((c) => c.id === id))?.title_ar ?? null;

  // The questions each matching category already holds, fetched once.
  const matchedIds = items
    .map((it) => byName.get(normaliseName(it.name)))
    .filter((m): m is AdminCategory[] => m?.length === 1)
    .map((m) => m[0]!.id);
  const toFetch = [...new Set(matchedIds)].filter((id) => !haves[id]);
  const fetchKey = toFetch.join(',');

  useEffect(() => {
    if (!fetchKey) return;
    const ids = fetchKey.split(',');
    setHaves((h) => ({ ...h, ...Object.fromEntries(ids.map((id) => [id, { state: 'loading' }])) }));
    for (const id of ids) {
      listQuestions(id)
        .then((qs) => setHaves((h) => ({ ...h, [id]: { state: 'ready', qs } })))
        .catch((e: unknown) =>
          setHaves((h) => ({
            ...h,
            [id]: {
              state: 'error',
              message: e instanceof Error ? e.message : 'تعذّر تحميل أسئلة الفئة',
            },
          })),
        );
    }
  }, [fetchKey]);

  /** What to do with a file, before checking its clips are in the selection. */
  function basePlan(it: Item, index: number): Plan {
    const key = normaliseName(it.name);
    if (!key) return { kind: 'skip', why: 'اسم الفئة فارغ' };
    if (items.findIndex((o) => normaliseName(o.name) === key) < index) {
      return { kind: 'skip', why: 'نفس اسم ملف ثاني فوق' };
    }
    if (it.parsed.rows.length === 0) {
      return {
        kind: 'skip',
        why:
          (it.parsed.notApproved ?? 0) > 0
            ? 'ما فيه أسئلة معتمدة (approved) بعد'
            : (it.parsed.issues[0]?.message ?? 'ما فيه أسئلة صالحة'),
      };
    }

    const matches = byName.get(key) ?? [];
    if (matches.length > 1) {
      return { kind: 'skip', why: `فيه ${ar(matches.length)} فئات بهذا الاسم على الموقع` };
    }

    const category = matches[0];
    if (!category) return { kind: 'new', send: it.parsed };
    const have = haves[category.id];
    if (!have || have.state === 'loading') return { kind: 'wait' };
    if (have.state === 'error') return { kind: 'skip', why: have.message };
    const fresh = onlyNewQuestions(it.parsed, have.qs);
    return fresh.parsed.rows.length === 0 &&
      fresh.pictures.length === 0 &&
      fresh.margins.length === 0
      ? { kind: 'same', category, existing: fresh.existing }
      : {
          kind: 'add',
          category,
          send: fresh.parsed,
          pictures: fresh.pictures,
          margins: fresh.margins,
          existing: fresh.existing,
        };
  }

  const pending = (it: Item) => status[it.key]?.state !== 'done';
  const base = items.map((it, i) => basePlan(it, i));

  // Every clip the rows about to be sent ask for — only those: a clip of a
  // question already on the site is uploaded already.
  const allMedia = [
    ...new Set(
      base.flatMap((p, i) =>
        (p.kind === 'new' || p.kind === 'add') && pending(items[i]!) ? p.send.mediaFiles : [],
      ),
    ),
  ];

  // A file whose clips are not all in the selection waits for them.
  const plans: Plan[] = base.map((p) => {
    if ((p.kind === 'new' || p.kind === 'add') && p.send.mediaFiles.length > 0) {
      const missing = checkMedia(p.send, media).missing.length;
      if (missing > 0) return { kind: 'skip', why: `ينقصه ${ar(missing)} مقطع من المجلد` };
    }
    return p;
  });
  const ready = items
    .map((it, i) => ({ it, plan: plans[i]! }))
    .filter(({ it, plan }) => (plan.kind === 'new' || plan.kind === 'add') && pending(it));
  const comparing = plans.some((p) => p.kind === 'wait');

  const mediaCheck = allMedia.length > 0 ? checkMedia({ mediaFiles: allMedia }, media) : null;
  const mediaBlocked = isMediaBlocked(mediaCheck);

  const tally = {
    new: plans.filter((p) => p.kind === 'new').length,
    add: plans.filter((p) => p.kind === 'add').length,
    same: plans.filter((p) => p.kind === 'same').length,
    skip: plans.filter((p) => p.kind === 'skip').length,
    questions: ready.reduce(
      (n, { plan }) => n + (plan.kind === 'new' || plan.kind === 'add' ? plan.send.rows.length : 0),
      0,
    ),
    pictures: ready.reduce((n, { plan }) => n + (plan.kind === 'add' ? plan.pictures.length : 0), 0),
    margins: ready.reduce((n, { plan }) => n + (plan.kind === 'add' ? plan.margins.length : 0), 0),
  };
  const chosenSection = sections.find((s) => s.id === sectionId) ?? null;

  function rename(key: string, name: string) {
    setItems((list) => list.map((it) => (it.key === key ? { ...it, name } : it)));
  }

  async function run() {
    if (ready.length === 0 || busy || comparing || mediaBlocked) return;
    setBusy(true);
    let created = 0;
    let updated = 0;
    let failed = 0;
    let questions = 0;
    let pictured = 0;
    let margined = 0;

    for (const { it, plan } of ready) {
      if (plan.kind !== 'new' && plan.kind !== 'add') continue;
      setStatus((s) => ({ ...s, [it.key]: { state: 'working', message: 'جارٍ الرفع…' } }));
      let made = false;
      try {
        const category =
          plan.kind === 'new'
            ? await createCategory(it.name.trim(), sectionId || null)
            : plan.category;
        made = plan.kind === 'new';

        const said: string[] = [];
        let refused = 0;

        if (plan.send.rows.length > 0) {
          let rows = plan.send.rows;
          if (plan.send.mediaFiles.length > 0) {
            rows = await uploadQuestionMedia(rows, media, category.slug, setUploading);
            setUploading(null);
          }
          const result = await importQuestions(category.id, rows);
          questions += result.inserted;
          refused += result.errors.length;
          said.push(
            plan.kind === 'new'
              ? `انضافت مع ${ar(result.inserted)} سؤال`
              : `انضاف لها ${ar(result.inserted)} سؤال`,
          );
        }

        if (plan.kind === 'add' && plan.pictures.length > 0) {
          const pics = await updateQuestionPictures(plan.pictures, (done, total) =>
            setStatus((s) => ({
              ...s,
              [it.key]: { state: 'working', message: `جارٍ تحديث الصور ${ar(done)}/${ar(total)}…` },
            })),
          );
          pictured += pics.done;
          refused += pics.failed.length;
          said.push(`تحدّثت صور ${ar(pics.done)} سؤال`);
          if (pics.failed.length > 0) console.warn('picture updates failed', pics.failed);
        }

        if (plan.kind === 'add' && plan.margins.length > 0) {
          const ms = await updateQuestionMargins(plan.margins);
          margined += ms.done;
          refused += ms.failed.length;
          said.push(`تحدّث هامش ${ar(ms.done)} سؤال`);
          if (ms.failed.length > 0) console.warn('margin updates failed', ms.failed);
        }

        if (plan.kind === 'new') created += 1;
        else updated += 1;
        setStatus((s) => ({
          ...s,
          [it.key]: {
            state: 'done',
            message: said.join('، ') + (refused > 0 ? ` — ${ar(refused)} ما انحفظ` : ''),
          },
        }));
        // Its question list changed; read it again next time it is compared.
        if (plan.kind === 'add') {
          setHaves((h) => {
            const next = { ...h };
            delete next[plan.category.id];
            return next;
          });
        }
      } catch (e) {
        setUploading(null);
        const msg = e instanceof Error ? e.message : 'تعذّر الرفع.';
        setStatus((s) => ({
          ...s,
          [it.key]: {
            state: 'failed',
            message: made
              ? `${msg} — الفئة انضافت فاضية، ارفع أسئلتها من «حدّث الأسئلة».`
              : msg,
          },
        }));
        failed += 1;
      }
    }

    setBusy(false);
    const parts = [
      created > 0 ? `${ar(created)} فئة جديدة` : '',
      updated > 0 ? `${ar(updated)} فئة تحدّثت` : '',
    ].filter(Boolean);
    const msg =
      `${parts.join('، ') || 'ما تغيّر شي'} — ` +
      [
        questions > 0 || (pictured === 0 && margined === 0) ? `${ar(questions)} سؤال جديد` : '',
        pictured > 0 ? `صور ${ar(pictured)} سؤال تحدّثت` : '',
        margined > 0 ? `هامش ${ar(margined)} سؤال تحدّث` : '',
      ]
        .filter(Boolean)
        .join('، و') +
      '.';
    if (failed > 0) {
      await onNotice(`${msg} و${ar(failed)} ما نجحت — شوف التفاصيل.`);
    } else {
      await onDone(msg);
    }
  }

  return (
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">عدة فئات — إضافة وتحديث</h3>
      <p className="admin__hint">
        اختر ملفات الفئات كلها كل مرة، حتى اللي رفعتها قبل. نقارن كل ملف بالموقع:
        الفئة الجديدة تنضاف، والموجودة تنضاف لها الأسئلة الجديدة بس وتتحدّث صور
        أسئلتها إذا الملف فيه صور جديدة، واللي ما تغيّرت نتخطّاها. الخانة
        الفاضية في الملف ما تمسح صورة موجودة. وإذا الملف فيه عمود <code>status</code> نرفع الأسئلة
        المعتمدة (<code>approved</code>) فقط.
      </p>
      <div className="admin__form">
        <div className="admin__grid">
          <div className="admin__cell">
            <label className="plabel" htmlFor="admin-bulk-section">
              القسم للفئات الجديدة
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
              اسم الفئة من عمود <code>section</code> إذا موجود، وإلا من اسم الملف —
              ملف «سيارات» يصير فئة «سيارات». تقدر تعدّل الاسم تحت.
            </p>
          </div>
        </div>

        {allMedia.length > 0 && (
          <MediaPicker
            id="admin-bulk-media"
            needed={allMedia.length}
            files={media}
            inputRef={mediaRef}
            onChange={setMedia}
          />
        )}
        {mediaCheck && <MediaReport check={mediaCheck} needed={allMedia.length} />}

        {items.length > 0 && (
          <p className="admin__updatesplit" role="status">
            {comparing ? (
              'جارٍ مقارنة الملفات بالموقع…'
            ) : (
              <>
                <b>{ar(tally.new)} جديدة</b>، <b>{ar(tally.add)} فيها تحديث</b>،{' '}
                {ar(tally.same)} محدّثة
                {tally.skip > 0 && `، ${ar(tally.skip)} بنتخطّاها`} —{' '}
                {[
                  tally.questions > 0 || (tally.pictures === 0 && tally.margins === 0)
                    ? `${ar(tally.questions)} سؤال جديد`
                    : '',
                  tally.pictures > 0 ? `بنحدّث صور ${ar(tally.pictures)} سؤال` : '',
                  tally.margins > 0 ? `بنحدّث هامش ${ar(tally.margins)} سؤال` : '',
                ]
                  .filter(Boolean)
                  .join('، و')}
                .
              </>
            )}
          </p>
        )}

        {items.length > 0 && (
          <div className="admin__tablewrap">
            <table className="admin__table admin__bulktable">
              <thead>
                <tr>
                  <th scope="col">الفئة</th>
                  <th scope="col">على الموقع</th>
                  <th scope="col">في الملف</th>
                  <th scope="col">التغيير</th>
                  <th scope="col">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => {
                  const plan = plans[i]!;
                  const st = status[it.key];
                  const onSite =
                    plan.kind === 'add' || plan.kind === 'same'
                      ? plan.category.total
                      : plan.kind === 'new'
                        ? 0
                        : null;
                  const fresh = plan.kind === 'new' || plan.kind === 'add' ? plan.send.rows.length : 0;
                  const pics = plan.kind === 'add' ? plan.pictures.length : 0;
                  const margins = plan.kind === 'add' ? plan.margins.length : 0;
                  return (
                    <tr
                      key={it.key}
                      className={
                        !st && (plan.kind === 'skip' || plan.kind === 'same') ? 'is-skipped' : ''
                      }
                    >
                      <td>
                        <input
                          className="pfield admin__bulkname"
                          value={it.name}
                          maxLength={CATEGORY_NAME_MAX}
                          disabled={busy || st?.state === 'done'}
                          aria-label={`اسم الفئة من ${it.fileName}`}
                          onChange={(e) => rename(it.key, e.target.value)}
                        />
                        <span className="admin__bulkfile">{it.fileName}</span>
                      </td>
                      <td>{onSite === null ? '—' : ar(onSite)}</td>
                      <td>
                        {ar(it.parsed.rows.length)}
                        {(it.parsed.notApproved ?? 0) > 0 && (
                          <span className="admin__bulkfile">
                            +{ar(it.parsed.notApproved ?? 0)} غير معتمد
                          </span>
                        )}
                      </td>
                      <td>
                        {fresh === 0 && pics === 0 && margins === 0 && '—'}
                        {fresh > 0 && <b>+{ar(fresh)} سؤال</b>}
                        {pics > 0 && <span className="admin__bulkpics">{ar(pics)} صورة</span>}
                        {margins > 0 && (
                          <span className="admin__bulkpics">{ar(margins)} هامش</span>
                        )}
                      </td>
                      <td>
                        {st ? (
                          <span className={`admin__bulkstate is-${st.state}`}>
                            {st.state === 'done' ? '✓ ' : st.state === 'failed' ? '✗ ' : ''}
                            {st.message}
                          </span>
                        ) : plan.kind === 'skip' ? (
                          <span className="admin__bulkstate is-failed">بنتخطّاها: {plan.why}</span>
                        ) : plan.kind === 'wait' ? (
                          <span className="admin__bulkstate">جارٍ المقارنة…</span>
                        ) : plan.kind === 'same' ? (
                          <span className="admin__bulkstate is-done">✓ محدّثة</span>
                        ) : plan.kind === 'add' ? (
                          <span className="admin__bulkstate is-add">
                            {plan.send.rows.length > 0 &&
                            (plan.pictures.length > 0 || plan.margins.length > 0)
                              ? 'بنضيف أسئلة ونحدّث'
                              : plan.send.rows.length > 0
                                ? 'بنضيف لها'
                                : plan.pictures.length > 0 && plan.margins.length > 0
                                  ? 'بنحدّث الصور والهامش'
                                  : plan.pictures.length > 0
                                    ? 'بنحدّث الصور'
                                    : 'بنحدّث الهامش'}{' '}
                            — في «{sectionOf(plan.category.id) ?? 'بدون قسم'}»
                          </span>
                        ) : (
                          <span className="admin__bulkstate is-new">
                            جديدة — في «{chosenSection?.title_ar ?? 'بدون قسم'}»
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

        {chosenSection && !chosenSection.is_published && tally.new > 0 && (
          <p className="admin__hidden" role="status">
            قسم «{chosenSection.title_ar}» غير منشور، فالفئات الجديدة راح تنحفظ بس
            اللاعبين ما يشوفونها لين تنشره.
          </p>
        )}

        {items.length > 0 && (
          <Button
            disabled={ready.length === 0 || busy || comparing || mediaBlocked}
            onClick={() => void run()}
          >
            {uploading
              ? `جارٍ رفع المقاطع ${ar(uploading.done)}/${ar(uploading.total)}…`
              : busy
                ? 'جارٍ الرفع…'
                : comparing
                  ? 'جارٍ المقارنة…'
                  : ready.length > 0
                    ? `ارفع ${ar(ready.length)} فئة (` +
                      [
                        tally.questions > 0 ? `${ar(tally.questions)} سؤال` : '',
                        tally.pictures > 0 ? `${ar(tally.pictures)} صورة` : '',
                        tally.margins > 0 ? `${ar(tally.margins)} هامش` : '',
                      ]
                        .filter(Boolean)
                        .join(' + ') +
                      ')'
                    : 'كل شي محدّث'}
          </Button>
        )}
        <MediaBlockedHint check={mediaCheck} />
      </div>
    </Card>
  );
}
