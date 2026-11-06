import { useEffect, useRef, useState } from 'react';
import { Button, Pill } from '@platform/components';
import { ar } from '@platform/lib/arabic';
import { getCategoryPreview, type PreviewQuestion } from '../data/api';
import { MarginBadge } from './MarginBadge';
import { QuestionImage } from './QuestionImage';
import { QuestionVideo } from './QuestionVideo';

/**
 * «تجربة الفئة» — one real question from a category, with its answer,
 * so a player can judge the category before spending a game on it. The
 * question is chosen when the category is uploaded (from the level with
 * the most questions) and is the only one reachable this way.
 */
export function TryCategory({
  categoryId,
  categoryName,
  onClose,
}: {
  categoryId: string;
  categoryName: string;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState<PreviewQuestion | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [showAnswer, setShowAnswer] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    getCategoryPreview(categoryId)
      .then((q) => live && setQuestion(q))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [categoryId]);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    // The page behind stays where it was.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="sj-try" role="dialog" aria-modal="true" aria-label={`تجربة فئة ${categoryName}`}>
      <div className="sj-try__box" tabIndex={-1} ref={ref}>
        <button type="button" className="sj-try__close" aria-label="إغلاق" onClick={onClose}>
          ✕
        </button>

        <div className="sj-try__head">
          <Pill>
            <bdi>{categoryName}</bdi>
            {question && (
              <>
                <span className="ppill__sep" aria-hidden="true" />
                <bdi>{ar(question.value)}</bdi>
              </>
            )}
          </Pill>
          <span className="sj-try__tag">تجربة الفئة</span>
        </div>

        <div className="sj-try__body">
          {error ? (
            <p className="sj-try__note">تعذّر تحميل السؤال. جرّب مرة ثانية.</p>
          ) : question === undefined ? (
            <p className="sj-try__note">جارٍ التحميل…</p>
          ) : question === null ? (
            <p className="sj-try__note">ما فيه سؤال تجربة لهذه الفئة بعد.</p>
          ) : showAnswer ? (
            <>
              <p className="sj-try__label">الإجابة</p>
              <h2 className="sj-try__answer">{question.answer}</h2>
              <QuestionImage src={question.answerImageUrl} kind="answer" />
              <QuestionVideo
                src={question.answerVideoUrl}
                poster={question.answerVideoPosterUrl}
                kind="answer"
              />
            </>
          ) : (
            <>
              <MarginBadge margin={question.answerMargin} />
              <h2 className="sj-try__question">{question.text}</h2>
              <QuestionImage src={question.imageUrl} kind="question" />
              <QuestionVideo
                src={question.videoUrl}
                poster={question.videoPosterUrl}
                kind="question"
              />
            </>
          )}
        </div>

        {question && (
          <div className="sj-try__actions">
            {showAnswer ? (
              <Button variant="secondary" onClick={() => setShowAnswer(false)}>
                ارجع للسؤال
              </Button>
            ) : (
              <Button onClick={() => setShowAnswer(true)}>الإجابة</Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
