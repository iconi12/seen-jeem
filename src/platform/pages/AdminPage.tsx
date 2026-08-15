import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Button, Card, TextField, Toggle } from '../components';
import { ErrorState, Spinner } from '../components/Feedback';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';
import {
  createCategory,
  createSection,
  importQuestions,
  listContent,
  setSectionPublished,
  type AdminSection,
  type ImportSummary,
} from '../lib/admin';
import { parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import './AdminPage.css';

type Panel = 'none' | 'class' | 'category';

export function AdminPage() {
  const { profile, loading } = useAuth();

  const [sections, setSections] = useState<AdminSection[] | null>(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Panel>('none');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setSections(await listContent());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل المحتوى.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Spinner label="جارٍ التحقّق…" />;
  // The RPCs enforce this too; this only avoids showing a page that would
  // fail on every call.
  if (!profile?.is_admin) return <Navigate to="/" replace />;

  async function togglePublished(section: AdminSection) {
    await setSectionPublished(section.id, !section.is_published);
    await load();
  }

  return (
    <div className="admin">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="admin__main">
        <header className="admin__head">
          <div>
            <h1 className="admin__title">لوحة التحكّم</h1>
            <p className="admin__sub">أضف الأقسام والفئات، وارفع الأسئلة من ملف CSV.</p>
          </div>
          <div className="admin__actions">
            <Button variant="secondary" onClick={() => setPanel(panel === 'class' ? 'none' : 'class')}>
              قسم جديد
            </Button>
            <Button onClick={() => setPanel(panel === 'category' ? 'none' : 'category')}>
              فئة جديدة
            </Button>
          </div>
        </header>

        {notice && (
          <p className="admin__notice" role="status">
            {notice}
          </p>
        )}

        {panel === 'class' && (
          <NewClassPanel
            onDone={async (msg) => {
              setPanel('none');
              setNotice(msg);
              await load();
            }}
          />
        )}

        {panel === 'category' && (
          <NewCategoryPanel
            sections={sections ?? []}
            onDone={async (msg) => {
              setPanel('none');
              setNotice(msg);
              await load();
            }}
          />
        )}

        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {!error && !sections && <Spinner label="جارٍ تحميل المحتوى…" />}

        {sections?.length === 0 && (
          <Card>
            <p className="admin__empty">لا توجد أقسام بعد. ابدأ بإضافة قسم جديد.</p>
          </Card>
        )}

        {sections?.map((section) => (
          <Card key={section.id}>
            <div className="admin__sectionhead">
              <div>
                <h2 className="admin__sectiontitle">{section.title_ar}</h2>
                <p className="admin__sectionmeta">
                  {ar(section.categories.length)} فئة
                </p>
              </div>
              <Toggle
                ariaLabel={`نشر ${section.title_ar}`}
                on={section.is_published}
                onLabel="منشور"
                offLabel="غير منشور"
                onChange={() => void togglePublished(section)}
              />
            </div>

            {section.categories.length === 0 ? (
              <p className="admin__empty">لا توجد فئات في هذا القسم.</p>
            ) : (
              <table className="admin__table">
                <thead>
                  <tr>
                    <th scope="col">الفئة</th>
                    <th scope="col">١٠٠</th>
                    <th scope="col">٣٠٠</th>
                    <th scope="col">٥٠٠</th>
                    <th scope="col">المجموع</th>
                    <th scope="col">ألعاب</th>
                  </tr>
                </thead>
                <tbody>
                  {section.categories.map((cat) => (
                    <tr key={cat.id}>
                      <td>
                        <span className="admin__catname">{cat.name_ar}</span>
                      </td>
                      <td>{ar(cat.level_1)}</td>
                      <td>{ar(cat.level_2)}</td>
                      <td>{ar(cat.level_3)}</td>
                      <td>{ar(cat.total)}</td>
                      <td>
                        <span className={`admin__games${cat.games === 0 ? ' is-zero' : ''}`}>
                          {ar(cat.games)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        ))}

        <p className="admin__foot">
          «ألعاب» = عدد المباريات التي تكفيها الفئة قبل تكرار الأسئلة. كل مباراة تأخذ
          سؤالين من كل قيمة، فالقيمة الأقل هي التي تحدّد العدد.
        </p>
      </main>

      <Footer />
    </div>
  );
}

/* ── New class ───────────────────────────── */

function NewClassPanel({ onDone }: { onDone: (msg: string) => void | Promise<void> }) {
  const [title, setTitle] = useState('');
  const [published, setPublished] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await createSection(title.trim(), published);
      await onDone(`أُضيف القسم «${created.title_ar}».`);
      setTitle('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إضافة القسم.');
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="admin__paneltitle">قسم جديد</h2>
      <div className="admin__form">
        <TextField
          label="اسم القسم"
          value={title}
          maxLength={40}
          placeholder="مثال: معلومات عامة"
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="admin__row">
          <span className="admin__rowlabel">منشور للاعبين</span>
          <Toggle
            ariaLabel="منشور"
            on={published}
            onLabel="نعم"
            offLabel="لا"
            onChange={setPublished}
          />
        </div>
        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={!title.trim() || busy} onClick={() => void submit()}>
          {busy ? 'جارٍ الحفظ…' : 'أضف القسم'}
        </Button>
      </div>
    </Card>
  );
}

/* ── New category + CSV ──────────────────── */

function NewCategoryPanel({
  sections,
  onDone,
}: {
  sections: AdminSection[];
  onDone: (msg: string) => void | Promise<void>;
}) {
  const [name, setName] = useState('');
  const [letter, setLetter] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    setSummary(null);
    setError('');
    if (!file) {
      setParsed(null);
      setFileName('');
      return;
    }
    setFileName(file.name);
    setParsed(parseQuestionCsv(await file.text()));
  }

  const blocked = parsed !== null && parsed.rows.length === 0;

  async function submit() {
    if (!name.trim() || busy || blocked) return;
    setBusy(true);
    setError('');
    try {
      const category = await createCategory(name.trim(), sectionId || null, letter);

      if (parsed && parsed.rows.length > 0) {
        const result = await importQuestions(category.id, parsed.rows);
        setSummary(result);
        await onDone(
          `أُضيفت الفئة «${category.name_ar}» مع ${ar(result.inserted)} سؤالاً.`,
        );
      } else {
        await onDone(`أُضيفت الفئة «${category.name_ar}». ارفع ملف الأسئلة لاحقاً.`);
      }

      setName('');
      setLetter('');
      setParsed(null);
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إضافة الفئة.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="admin__paneltitle">فئة جديدة</h2>
      <div className="admin__form">
        <div className="admin__grid">
          <TextField
            label="اسم الفئة"
            value={name}
            maxLength={30}
            placeholder="مثال: تاريخ"
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="الحرف (اختياري)"
            value={letter}
            maxLength={2}
            placeholder="ت"
            onChange={(e) => setLetter(e.target.value)}
          />
          <div>
            <label className="plabel" htmlFor="admin-section">
              القسم
            </label>
            <select
              id="admin-section"
              className="pfield"
              value={sectionId}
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
          <label className="plabel" htmlFor="admin-csv">
            ملف الأسئلة (CSV)
          </label>
          <input
            id="admin-csv"
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="admin__file"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <p className="admin__hint">
            الأعمدة المطلوبة: <code>question</code>، <code>answer</code>، <code>points</code>.
            النقاط ١٠٠ أو ٣٠٠ أو ٥٠٠.
          </p>
        </div>

        {parsed && (
          <div className="admin__preview">
            <p className="admin__previewhead">
              {fileName} — {ar(parsed.rows.length)} سؤالاً صالحاً
            </p>
            <div className="admin__counts">
              <span>١٠٠: {ar(parsed.counts[100])}</span>
              <span>٣٠٠: {ar(parsed.counts[300])}</span>
              <span>٥٠٠: {ar(parsed.counts[500])}</span>
              <span className="admin__gamespill">تكفي {ar(parsed.games)} مباراة</span>
            </div>

            {parsed.issues.length > 0 && (
              <div className="admin__issues" role="alert">
                <p className="admin__issueshead">
                  {ar(parsed.issues.length)} مشكلة — هذه الصفوف لن تُستورد:
                </p>
                <ul>
                  {parsed.issues.slice(0, 12).map((issue, i) => (
                    <li key={i}>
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
              {summary.errors.slice(0, 8).map((e, i) => (
                <li key={i}>
                  سطر {ar(e.row_index)}: {e.detail}
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}

        <Button disabled={!name.trim() || busy || blocked} onClick={() => void submit()}>
          {busy ? 'جارٍ الحفظ…' : parsed?.rows.length ? 'أضف الفئة واستورد الأسئلة' : 'أضف الفئة'}
        </Button>
        {blocked && (
          <p className="admin__hint">
            الملف لا يحتوي على صفوف صالحة. صحّح المشاكل أعلاه أو أزل الملف.
          </p>
        )}
      </div>
    </Card>
  );
}
