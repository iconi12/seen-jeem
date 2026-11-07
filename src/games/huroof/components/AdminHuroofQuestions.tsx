import { useEffect, useMemo, useState } from 'react';
import { Button, Card } from '@platform/components';
import { Spinner } from '@platform/components/Feedback';
import { ar } from '@platform/lib/arabic';
import {
  deleteHuroofLetter,
  deleteHuroofQuestions,
  listHuroofQuestions,
  type HuroofQuestion,
} from '@platform/lib/admin';
import { DeleteConfirm } from '@platform/pages/ContentActions';

/**
 * One letter's حروف questions, opened by clicking its cell in the grid.
 * Each row deletes on a second press («متأكد؟»); the whole letter goes
 * through the same confirmation box the categories use.
 */
export function AdminHuroofQuestions({
  letter,
  onChanged,
  onClose,
}: {
  letter: string;
  /** After a delete: a notice, and the grid's counts refreshed. */
  onChanged: (msg: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [questions, setQuestions] = useState<HuroofQuestion[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [wholeLetter, setWholeLetter] = useState(false);

  useEffect(() => {
    let live = true;
    setQuestions(null);
    setError('');
    setAsking(null);
    setWholeLetter(false);
    listHuroofQuestions(letter)
      .then((qs) => live && setQuestions(qs))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : 'تعذّر التحميل.'));
    return () => {
      live = false;
    };
  }, [letter]);

  const shown = useMemo(() => {
    const q = search.trim();
    if (!questions || !q) return questions ?? [];
    return questions.filter((x) => x.text_ar.includes(q) || x.answer_ar.includes(q));
  }, [questions, search]);

  async function removeOne(q: HuroofQuestion) {
    setBusyId(q.id);
    setError('');
    try {
      await deleteHuroofQuestions([q.id]);
      setQuestions((list) => (list ?? []).filter((x) => x.id !== q.id));
      setAsking(null);
      await onChanged(`انحذف سؤال «${q.answer_ar}» من حرف «${letter}».`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحذف.');
    } finally {
      setBusyId(null);
    }
  }

  async function removeLetter() {
    const n = await deleteHuroofLetter(letter);
    setQuestions([]);
    setWholeLetter(false);
    await onChanged(`انحذفت كل أسئلة حرف «${letter}» (${ar(n)} سؤال).`);
  }

  return (
    <Card className="hfa-letter">
      <div className="hfa-letter__head">
        <h3 className="admin__paneltitle">
          أسئلة حرف «{letter}»{questions && ` — ${ar(questions.length)} سؤال`}
        </h3>
        <div className="admin__actions">
          {questions && questions.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="admin__delbtn"
              aria-expanded={wholeLetter}
              onClick={() => setWholeLetter(!wholeLetter)}
            >
              احذف كل أسئلة الحرف
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onClose}>
            إغلاق
          </Button>
        </div>
      </div>

      {wholeLetter && questions && (
        <DeleteConfirm
          warning={`بتنحذف كل أسئلة حرف «${letter}» (${ar(
            questions.length,
          )} سؤال). ما تقدر ترجعها بعدين.`}
          onConfirm={removeLetter}
          onCancel={() => setWholeLetter(false)}
        />
      )}

      {error && (
        <p className="auth__error" role="alert">
          {error}
        </p>
      )}

      {!questions && !error && <Spinner label="جارٍ التحميل…" />}

      {questions && questions.length === 0 && (
        <p className="admin__empty">ما فيه أسئلة على هذا الحرف.</p>
      )}

      {questions && questions.length > 6 && (
        <input
          className="pfield hfa-letter__search"
          type="search"
          value={search}
          placeholder="ابحث في السؤال أو الجواب"
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      {shown.length > 0 && (
        <ul className="hfa-qlist">
          {shown.map((q) => (
            <li key={q.id} className={q.is_active ? '' : 'is-off'}>
              <div className="hfa-qlist__text">
                <p className="hfa-qlist__q">{q.text_ar}</p>
                <p className="hfa-qlist__a">
                  {q.answer_ar}
                  {q.is_sample && <span className="hfa-qlist__tag">عيّنة مجانية</span>}
                  {!q.is_active && <span className="hfa-qlist__tag">موقوف</span>}
                </p>
              </div>
              {asking === q.id ? (
                <div className="hfa-qlist__confirm">
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busyId === q.id}
                    onClick={() => void removeOne(q)}
                  >
                    {busyId === q.id ? 'جارٍ الحذف…' : 'متأكد؟ احذف'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setAsking(null)}>
                    لا
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="admin__delbtn"
                  onClick={() => setAsking(q.id)}
                >
                  احذف
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
