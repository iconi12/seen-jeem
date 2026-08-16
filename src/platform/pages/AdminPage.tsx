import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Stat, StatRow, TextField, Toggle } from '../components';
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
import { LIVE_GAMES } from '../games/registry';
import { parseQuestionCsv, type ParseResult } from '@games/seen-jeem/lib/questionCsv';
import { AdminHuroofPanel } from '@games/huroof/components/AdminHuroofPanel';
import './AdminPage.css';

type Panel = 'none' | 'class' | 'category';

/**
 * The admin screen, one tab per game.
 *
 * The two games have genuinely different content shapes — سين جيم nests
 * questions under categories under sections, حروف has a single bank indexed
 * by a derived letter — so they get their own tabs rather than being forced
 * into one list. The tab lives in the URL, which means a reload keeps you
 * where you were and a link can point at either one.
 */
export function AdminPage() {
  const { profile, loading } = useAuth();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useState('');

  const tab = params.get('tab') === 'huroof' ? 'huroof' : 'seen-jeem';

  function selectTab(id: string) {
    setNotice('');
    setParams(id === 'seen-jeem' ? {} : { tab: id }, { replace: true });
  }

  if (loading) return <Spinner label="جارٍ التحقّق…" />;
  // The RPCs enforce this too; this only avoids showing a page that would
  // fail on every call.
  if (!profile?.is_admin) return <Navigate to="/" replace />;

  return (
    <div className="admin">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="admin__main">
        <header className="admin__head">
          <h1 className="admin__title">لوحة التحكّم</h1>
          <p className="admin__sub">
            بنك الأسئلة لكل لعبة — أضِف، ارفع من CSV، وشوف ما ينقص قبل ما يوقف اللاعبين.
          </p>
        </header>

        {/* Straight from the registry, so a third game is one entry there. */}
        <div className="admin__tabs" role="tablist" aria-label="الألعاب">
          {LIVE_GAMES.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              id={`admintab-${g.id}`}
              aria-selected={tab === g.id}
              aria-controls={`adminpanel-${g.id}`}
              className={`admin__tab${tab === g.id ? ' is-on' : ''}`}
              onClick={() => selectTab(g.id)}
            >
              <span className="admin__tabmark" aria-hidden="true">
                {g.markAr}
              </span>
              {g.nameAr}
            </button>
          ))}
        </div>

        {notice && (
          <p className="admin__notice" role="status">
            {notice}
          </p>
        )}

        <div
          role="tabpanel"
          id={`adminpanel-${tab}`}
          aria-labelledby={`admintab-${tab}`}
          className="admin__panelwrap"
        >
          {tab === 'huroof' ? (
            <AdminHuroofPanel onNotice={setNotice} />
          ) : (
            <SeenJeemAdmin onNotice={setNotice} />
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

/* ── سين جيم ─────────────────────────────── */

function SeenJeemAdmin({ onNotice }: { onNotice: (msg: string) => void }) {
  const [sections, setSections] = useState<AdminSection[] | null>(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Panel>('none');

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

  async function togglePublished(section: AdminSection) {
    await setSectionPublished(section.id, !section.is_published);
    await load();
  }

  // The binding number is the weakest category, not the total: a game needs
  // six categories that can each fill all three levels, so one thin category
  // is what actually stops a match from being dealt.
  const totals = useMemo(() => {
    const cats = (sections ?? []).flatMap((s) => s.categories);
    return {
      sections: (sections ?? []).length,
      categories: cats.length,
      questions: cats.reduce((n, c) => n + c.total, 0),
      thin: cats.filter((c) => c.games === 0).length,
    };
  }, [sections]);

  return (
    <>
      {sections && (
        <StatRow>
          <Stat label="الأقسام" value={ar(totals.sections)} />
          <Stat label="الفئات" value={ar(totals.categories)} />
          <Stat label="الأسئلة" value={ar(totals.questions)} />
          <Stat
            label="فئات ناقصة"
            value={ar(totals.thin)}
            tone={totals.thin > 0 ? 'bad' : 'good'}
            hint={
              totals.thin > 0
                ? 'لا تكفي لمباراة كاملة بعد'
                : 'كل فئة تكفي مباراة على الأقل'
            }
          />
        </StatRow>
      )}

      <div className="admin__bar">
        <h2 className="admin__barTitle">الأقسام والفئات</h2>
        <div className="admin__actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPanel(panel === 'class' ? 'none' : 'class')}
          >
            {panel === 'class' ? 'إلغاء' : 'قسم جديد'}
          </Button>
          <Button
            size="sm"
            onClick={() => setPanel(panel === 'category' ? 'none' : 'category')}
          >
            {panel === 'category' ? 'إلغاء' : 'فئة جديدة'}
          </Button>
        </div>
      </div>

      {panel === 'class' && (
        <NewClassPanel
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
            await load();
          }}
        />
      )}

      {panel === 'category' && (
        <NewCategoryPanel
          sections={sections ?? []}
          onDone={async (msg) => {
            setPanel('none');
            onNotice(msg);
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
            <div className="admin__sectionid">
              <h3 className="admin__sectiontitle">{section.title_ar}</h3>
              <span className="admin__chip">{ar(section.categories.length)} فئة</span>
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
            <div className="admin__tablewrap">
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
                        <span
                          className={`admin__games${cat.games === 0 ? ' is-zero' : ''}`}
                        >
                          {ar(cat.games)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ))}

      <p className="admin__foot">
        «ألعاب» = عدد المباريات التي تكفيها الفئة قبل تكرار الأسئلة. كل مباراة تأخذ سؤالين
        من كل قيمة، فالقيمة الأقل هي التي تحدّد العدد.
      </p>
    </>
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
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">قسم جديد</h3>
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
    <Card className="admin__panel">
      <h3 className="admin__paneltitle">فئة جديدة</h3>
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
          <div className="admin__filerow">
            <input
              id="admin-csv"
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="admin__fileinput"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <label className="admin__filebtn" htmlFor="admin-csv">
              اختر ملفاً
            </label>
            <span className={`admin__filename${fileName ? '' : ' is-empty'}`}>
              {fileName || 'لم يُختر ملف بعد'}
            </span>
          </div>
          <p className="admin__hint">
            الأعمدة المطلوبة: <code>question</code>، <code>answer</code>،{' '}
            <code>points</code>. النقاط ١٠٠ أو ٣٠٠ أو ٥٠٠.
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
          {busy
            ? 'جارٍ الحفظ…'
            : parsed?.rows.length
              ? 'أضف الفئة واستورد الأسئلة'
              : 'أضف الفئة'}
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
