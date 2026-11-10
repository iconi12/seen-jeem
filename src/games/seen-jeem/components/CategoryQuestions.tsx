import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, SegmentedControl, TextField } from '@platform/components';
import { ErrorState, Spinner } from '@platform/components/Feedback';
import { ar } from '@platform/lib/arabic';
import {
  getCategoryInfo,
  listQuestions,
  pickCategoryPreview,
  setCategoryBrief,
  setCategoryImage,
  setQuestionImages,
  setQuestionMargin,
  type AdminQuestion,
  type CategoryInfo,
} from '@platform/lib/admin';
import { formatMargin } from './MarginBadge';
import './adminQuestions.css';
import { mediaUrl } from '@platform/lib/images';

/**
 * The questions inside one category, with a picture field on each.
 *
 * Three things shape this screen, all of them consequences of features
 * added after the first version:
 *
 *   • A category holds twenty-odd questions and you came here for one of
 *     them. Rows are closed by default, there is a search box, and the
 *     filter is always present — not only once something has a picture,
 *     which was backwards: a category with NO pictures is exactly the one
 *     you most need to narrow.
 *   • Several questions can now share a prompt and differ only by answer
 *     and picture. So the answer is printed on the closed row, beside the
 *     question — without it, four identical-looking rows are unusable.
 *   • The preview is the point of the picture fields, not decoration.
 *     These URLs point at somebody else's host, and a wrong one is
 *     invisible until the question comes up mid-game in front of a room.
 */

const HTTPS = /^https:\/\/\S+$/;

function ImageField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [broken, setBroken] = useState(false);
  const trimmed = value.trim();
  const malformed = trimmed !== '' && !HTTPS.test(trimmed);

  useEffect(() => {
    setBroken(false);
  }, [trimmed]);

  return (
    <div className="sjq__field">
      <TextField
        label={label}
        value={value}
        dir="ltr"
        placeholder="https://…"
        onChange={(e) => onChange(e.target.value)}
      />
      {malformed && (
        <p className="sjq__bad">الرابط يجب أن يبدأ بـ https:// وبدون مسافات.</p>
      )}
      {!malformed && trimmed !== '' && (
        <div className="sjq__preview">
          {broken ? (
            <p className="sjq__bad">
              تعذّر تحميل الصورة من هذا الرابط — تأكّد أنه يفتح مباشرة على صورة.
            </p>
          ) : (
            <img
              src={mediaUrl(trimmed)}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBroken(true)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** The small square on a closed row, so a picture can be recognised. */
function Thumb({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);
  if (broken) {
    // A dead link is worth MORE attention here than a working one, so it
    // says so rather than disappearing the way the player-facing one does.
    return (
      <span className="sjq__thumb sjq__thumb--dead" title="الرابط لا يفتح على صورة">
        ✕
      </span>
    );
  }
  return (
    <img
      className="sjq__thumb"
      src={mediaUrl(src)}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}

function QuestionRow({
  question,
  onSaved,
}: {
  question: AdminQuestion;
  onSaved: (msg: string) => void;
}) {
  const [q, setQ] = useState(question.image_url ?? '');
  const [a, setA] = useState(question.answer_image_url ?? '');
  const savedMargin = question.answer_margin ?? null;
  const [m, setM] = useState(savedMargin === null ? '' : String(savedMargin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  // Empty = exact. Otherwise a positive number, Arabic digits accepted.
  const marginText = m.trim();
  const margin =
    marginText === ''
      ? null
      : Number(
          marginText
            .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
            .replace(/[±+\s,]/g, '')
            .replace('٫', '.'),
        );
  const badMargin = margin !== null && (!Number.isFinite(margin) || margin <= 0);

  const picturesDirty =
    q.trim() !== (question.image_url ?? '') ||
    a.trim() !== (question.answer_image_url ?? '');
  const marginDirty = !badMargin && margin !== savedMargin;
  const dirty = picturesDirty || marginDirty;
  const malformed =
    (q.trim() !== '' && !HTTPS.test(q.trim())) ||
    (a.trim() !== '' && !HTTPS.test(a.trim())) ||
    badMargin;

  async function save() {
    if (busy || !dirty || malformed) return;
    setBusy(true);
    setError('');
    try {
      if (picturesDirty) await setQuestionImages(question.id, q.trim(), a.trim());
      if (marginDirty) await setQuestionMargin(question.id, margin);
      onSaved(`حُفظت تعديلات «${question.answer_ar}».`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  const hasQ = (question.image_url ?? '') !== '';
  const hasA = (question.answer_image_url ?? '') !== '';

  return (
    <li className={`sjq__row${open ? ' is-open' : ''}`}>
      <div className="sjq__head">
        <span className="sjq__points">{ar(question.points)}</span>
        {hasQ ? (
          <Thumb src={question.image_url as string} />
        ) : (
          <span className="sjq__thumb sjq__thumb--none" aria-hidden="true" />
        )}
        <div className="sjq__idty">
          <p className="sjq__text">{question.text_ar}</p>
          {/* The answer is what tells two questions apart now that a prompt
              may be shared by several of them. It is not a detail here. */}
          <p className="sjq__answer">{question.answer_ar}</p>
        </div>
        {savedMargin !== null && (
          <span className="sjq__margin" title="الهامش المقبول" dir="ltr">
            ± {formatMargin(savedMargin)}
          </span>
        )}
        {hasA && (
          <span className="sjq__badge" title="على الإجابة صورة">
            ▣
          </span>
        )}
        <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
          {open ? 'إغلاق' : hasQ || hasA || savedMargin !== null ? 'عدّل' : 'أضف صورة'}
        </Button>
      </div>

      {open && (
        <>
          <div className="sjq__fields">
            <ImageField label="رابط صورة السؤال" value={q} onChange={setQ} />
            <ImageField label="رابط صورة الإجابة" value={a} onChange={setA} />
            <div className="sjq__field sjq__field--margin">
              <TextField
                label="الهامش المقبول (±)"
                value={m}
                dir="ltr"
                inputMode="decimal"
                placeholder="فاضي = الجواب بالضبط"
                onChange={(e) => setM(e.target.value)}
              />
              {badMargin ? (
                <p className="sjq__bad">الهامش لازم يكون رقم أكبر من صفر، مثل 2 أو 0.05.</p>
              ) : (
                <p className="sjq__hint">
                  للأجوبة الرقمية بس، مثل سنة أو عدد. يظهر للاعبين تحت اسم الفئة.
                </p>
              )}
            </div>
          </div>

          {error && (
            <p className="sjq__bad" role="alert">
              {error}
            </p>
          )}

          <Button
            size="sm"
            disabled={!dirty || malformed || busy}
            onClick={() => void save()}
          >
            {busy ? 'جارٍ الحفظ…' : dirty ? 'احفظ' : 'لا تغييرات'}
          </Button>
        </>
      )}
    </li>
  );
}

/**
 * The category's own cover — the picture on the picker card and above its
 * name on the board. It sits above the question list because it is the one
 * field here that changes something a player sees before the game starts.
 */
function CategoryImageRow({
  categoryId,
  categoryName,
  initial,
  onSaved,
}: {
  categoryId: string;
  categoryName: string;
  initial: string | null;
  onSaved: (msg: string) => void;
}) {
  const [value, setValue] = useState(initial ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmed = value.trim();
  const dirty = trimmed !== (initial ?? '');
  const malformed = trimmed !== '' && !HTTPS.test(trimmed);

  async function save() {
    if (busy || !dirty || malformed) return;
    setBusy(true);
    setError('');
    try {
      await setCategoryImage(categoryId, trimmed);
      onSaved(`حُفظت صورة فئة «${categoryName}».`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sjq__cover">
      <div className="sjq__coverid">
        <h5 className="sjq__covertitle">صورة الفئة</h5>
        <p className="sjq__coverwhy">
          تظهر للاعبين على بطاقة اختيار الفئات، وفوق اسم الفئة داخل اللوحة.
        </p>
      </div>
      <ImageField label="رابط صورة الفئة" value={value} onChange={setValue} />
      <div className="sjq__coveract">
        {error && (
          <p className="sjq__bad" role="alert">
            {error}
          </p>
        )}
        <Button size="sm" disabled={!dirty || malformed || busy} onClick={() => void save()}>
          {busy ? 'جارٍ الحفظ…' : dirty ? 'احفظ' : 'لا تغييرات'}
        </Button>
      </div>
    </div>
  );
}

/**
 * The «i» on the category card: its brief, and the one question
 * «تجربة الفئة» shows. The sample is chosen on upload; this lets it be
 * swapped for another from the same level.
 */
function CategoryBriefRow({
  categoryId,
  categoryName,
  onSaved,
}: {
  categoryId: string;
  categoryName: string;
  onSaved: (msg: string) => void;
}) {
  const [info, setInfo] = useState<CategoryInfo | null>(null);
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState<'' | 'brief' | 'pick'>('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    getCategoryInfo(categoryId)
      .then((i) => {
        if (!live) return;
        setInfo(i);
        setBrief(i.description_ar ?? '');
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'تعذّر التحميل.'));
    return () => {
      live = false;
    };
  }, [categoryId]);

  const tidy = brief.replace(/\s+/g, ' ').trim();
  const dirty = info !== null && tidy !== (info.description_ar ?? '');
  const tooLong = tidy.length > 300;

  async function saveBrief() {
    if (!dirty || tooLong || busy) return;
    setBusy('brief');
    setError('');
    try {
      await setCategoryBrief(categoryId, tidy);
      setInfo((i) => (i ? { ...i, description_ar: tidy || null } : i));
      onSaved(`حُفظت نبذة فئة «${categoryName}».`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    } finally {
      setBusy('');
    }
  }

  async function pickAnother() {
    if (busy) return;
    setBusy('pick');
    setError('');
    try {
      await pickCategoryPreview(categoryId, true);
      setInfo(await getCategoryInfo(categoryId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر اختيار سؤال.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="sjq__cover sjq__brief">
      <div className="sjq__coverid">
        <h5 className="sjq__covertitle">نبذة الفئة</h5>
        <p className="sjq__coverwhy">
          تظهر للاعبين لما يضغطون «i» على بطاقة الفئة، مع «تجربة الفئة».
        </p>
      </div>
      <div className="sjq__field">
        <label className="plabel" htmlFor={`brief-${categoryId}`}>
          النبذة
        </label>
        <textarea
          id={`brief-${categoryId}`}
          className="pfield sjq__brieftext"
          rows={2}
          value={brief}
          placeholder="مثال: يحتوي على أسئلة تتعلق بتاريخ الدول والحروب"
          onChange={(e) => setBrief(e.target.value)}
        />
        {tooLong && <p className="sjq__bad">النبذة أطول من 300 حرف.</p>}

        <div className="sjq__sample">
          <span className="sjq__samplelabel">تجربة الفئة:</span>
          {info === null ? (
            <span>…</span>
          ) : info.preview ? (
            <span>
              {info.preview.text_ar} — <b>{info.preview.answer_ar}</b> ({ar(info.preview.points)})
            </span>
          ) : (
            <span>ما فيه سؤال بعد — ينختار تلقائياً أول ما تنرفع أسئلة.</span>
          )}
        </div>
      </div>
      <div className="sjq__coveract">
        {error && (
          <p className="sjq__bad" role="alert">
            {error}
          </p>
        )}
        <Button
          size="sm"
          disabled={!dirty || tooLong || busy !== ''}
          onClick={() => void saveBrief()}
        >
          {busy === 'brief' ? 'جارٍ الحفظ…' : dirty ? 'احفظ النبذة' : 'لا تغييرات'}
        </Button>
        {info?.preview && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy !== ''}
            onClick={() => void pickAnother()}
          >
            {busy === 'pick' ? 'جارٍ الاختيار…' : 'اختر سؤال ثاني'}
          </Button>
        )}
      </div>
    </div>
  );
}

type Filter = 'all' | 'without' | 'with';

const FILTERS = [
  { value: 'all' as const, label: 'الكل' },
  { value: 'without' as const, label: 'بلا صورة' },
  { value: 'with' as const, label: 'عليها صورة' },
];

export function CategoryQuestions({
  categoryId,
  categoryName,
  categoryImage,
  onNotice,
}: {
  categoryId: string;
  categoryName: string;
  categoryImage: string | null;
  onNotice: (msg: string) => void;
}) {
  const [questions, setQuestions] = useState<AdminQuestion[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setQuestions(await listQuestions(categoryId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الأسئلة.');
    }
  }, [categoryId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Opening a different category must reset the view; otherwise a search
  // typed in one category silently hides most of the next one.
  useEffect(() => {
    setQuery('');
    setFilter('all');
  }, [categoryId]);

  const shown = useMemo(() => {
    if (!questions) return [];
    const needle = query.trim();
    return questions.filter((x) => {
      const has = Boolean(x.image_url);
      if (filter === 'with' && !has) return false;
      if (filter === 'without' && has) return false;
      if (needle === '') return true;
      // Searches the answer too: with a shared prompt, the answer is the
      // only thing that identifies the row you are looking for.
      return x.text_ar.includes(needle) || x.answer_ar.includes(needle);
    });
  }, [questions, filter, query]);

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!questions) return <Spinner label="جارٍ تحميل الأسئلة…" />;

  const withPictures = questions.filter((x) => x.image_url).length;

  return (
    <div className="sjq">
      <CategoryImageRow
        categoryId={categoryId}
        categoryName={categoryName}
        initial={categoryImage}
        onSaved={onNotice}
      />

      <CategoryBriefRow categoryId={categoryId} categoryName={categoryName} onSaved={onNotice} />

      {questions.length === 0 ? (
        <p className="admin__empty">لا توجد أسئلة في هذه الفئة بعد.</p>
      ) : (
        <>
          <div className="sjq__bar">
            <div className="sjq__search">
              <TextField
                label="ابحث في الأسئلة والإجابات"
                value={query}
                placeholder="اكتب كلمة من السؤال أو الإجابة"
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {/* Always shown. The old version only offered the filter once
                something had a picture, which hid it from the category that
                needed it most — the one where nothing did. */}
            <div className="sjq__filter">
              <span className="plabel">اعرض</span>
              <SegmentedControl
                ariaLabel="تصفية الأسئلة"
                value={filter}
                options={FILTERS}
                onChange={setFilter}
              />
            </div>
          </div>

          <p className="sjq__summary">
            {ar(questions.length)} سؤالاً، منها {ar(withPictures)} عليه صورة.
            {shown.length !== questions.length && ` معروض الآن ${ar(shown.length)}.`}
          </p>

          {shown.length === 0 ? (
            <p className="admin__empty">
              {query.trim() !== ''
                ? 'لا يوجد سؤال يطابق البحث.'
                : filter === 'without'
                  ? 'كل الأسئلة عليها صور.'
                  : 'لا يوجد سؤال عليه صورة بعد.'}
            </p>
          ) : (
            <ul className="sjq__list">
              {shown.map((question) => (
                <QuestionRow
                  key={question.id}
                  question={question}
                  onSaved={async (msg) => {
                    onNotice(msg);
                    await load();
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
