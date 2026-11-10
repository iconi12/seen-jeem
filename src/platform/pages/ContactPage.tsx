import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../components';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import { useAuth } from '../auth/AuthProvider';
import { signInFirst, stashDraft, takeDraft } from '../auth/signInFirst';
import { ar } from '../lib/arabic';
import {
  CONTACT_TOPICS,
  ContactError,
  MESSAGE_MAX,
  sendContactMessage,
  type ContactTopic,
} from '../lib/contact';
import './ContactPage.css';

/**
 * «تواصل معنا». Anyone can open it and write; sending needs an account,
 * because the reply goes to the account's email — the database takes the
 * name and email from the account, the page does not ask for them.
 *
 * Signed out, «سجّل دخولك وأرسل» keeps the topic and message, sends the
 * visitor to sign in, and brings them back with both still filled in.
 */
interface Draft {
  topic: ContactTopic | null;
  message: string;
}

export function ContactPage() {
  const { user, session, loading } = useAuth();
  const navigate = useNavigate();
  const [draft] = useState(() => takeDraft<Draft>('contact'));
  const [topic, setTopic] = useState<ContactTopic | null>(draft?.topic ?? null);
  const [message, setMessage] = useState(draft?.message ?? '');
  // The hidden field: people never see it, bots fill it in.
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  // A message kept for the trip through sign-in is still in the browser
  // if they come back without signing in; keep it there until it is sent.
  useEffect(() => {
    if (!session && (topic || message)) stashDraft('contact', { topic, message });
  }, [session, topic, message]);

  const ready = topic !== null && message.trim() !== '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy || !topic) return;
    if (!session) {
      stashDraft('contact', { topic, message });
      signInFirst(navigate, '/contact');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await sendContactMessage({ topic, message, website });
      takeDraft('contact');
      setSent(true);
    } catch (err) {
      setError(
        err instanceof ContactError ? err.arabic : 'تعذّر إرسال الرسالة. حاول مرة ثانية.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="contact">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="contact__main">
        <header className="contact__head">
          <h1 className="contact__title">تواصل معنا</h1>
          <p className="contact__sub">
            سؤال، مشكلة في الدفع، أو فكرة للعبة جديدة — اكتب لنا وبنرد عليك على بريدك.
          </p>
          {/* For somebody without an account: the form below needs one, the
              address does not. */}
          <p className="contact__sub">
            أو راسلنا مباشرة على{' '}
            <a className="contact__mail" href="mailto:contact@ftnah.com">
              <bdi dir="ltr">contact@ftnah.com</bdi>
            </a>
          </p>
        </header>

        {sent ? (
          <div className="contact__card contact__done" role="status">
            <span className="contact__tick" aria-hidden="true">
              ✓
            </span>
            <h2 className="contact__h2">وصلتنا رسالتك</h2>
            <p className="contact__sub">
              شكراً لك. بنرد عليك على <bdi dir="ltr">{user?.email}</bdi> في أقرب وقت.
            </p>
            <div className="contact__actions">
              <Link className="pbtn pbtn--primary pbtn--md" to="/">
                الصفحة الرئيسية
              </Link>
              <button
                type="button"
                className="pbtn pbtn--ghost pbtn--md"
                onClick={() => {
                  setSent(false);
                  setMessage('');
                  setTopic(null);
                }}
              >
                رسالة ثانية
              </button>
            </div>
          </div>
        ) : (
          <form className="contact__card" onSubmit={(e) => void submit(e)} noValidate>
            <fieldset className="contact__topics">
              <legend className="contact__label">عن إيش رسالتك؟</legend>
              <div className="contact__chips">
                {CONTACT_TOPICS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    className={`contact__chip${topic === t.value ? ' is-on' : ''}`}
                    aria-pressed={topic === t.value}
                    onClick={() => setTopic(t.value)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="contact__label" htmlFor="contact-message">
              رسالتك
            </label>
            <textarea
              id="contact-message"
              className="contact__message"
              rows={7}
              maxLength={MESSAGE_MAX}
              placeholder={
                topic === 'payment'
                  ? 'اذكر تاريخ الشراء والباقة، وإيش اللي صار.'
                  : topic === 'game'
                    ? 'أي لعبة؟ وإيش سؤالك أو المشكلة؟'
                    : 'اكتب رسالتك هنا'
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            {/* Left to right, or the page's right-to-left flow draws it backwards. */}
            <bdi className="contact__count" dir="ltr">
              {ar(message.length)} / {ar(MESSAGE_MAX)}
            </bdi>

            {/* Who the reply goes to — from the account, not typed here. */}
            {!loading && (
              <p className="contact__replyto">
                {session ? (
                  <>
                    بنرد عليك على بريد حسابك: <bdi dir="ltr">{user?.email}</bdi>
                  </>
                ) : (
                  'تحتاج تسجّل دخولك عشان نعرف نرد عليك — رسالتك تبقى مكتوبة.'
                )}
              </p>
            )}

            {/* Hidden from people and screen readers; a bot that fills
                every field fills this one too. */}
            <div className="contact__trap" aria-hidden="true">
              <label>
                الموقع
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </label>
            </div>

            {error && (
              <p className="contact__error" role="alert">
                {error}
              </p>
            )}

            <Button type="submit" size="lg" block disabled={!ready || busy || loading}>
              {busy ? 'جارٍ الإرسال…' : session ? 'أرسل الرسالة' : 'سجّل دخولك وأرسل'}
            </Button>
          </form>
        )}
      </main>

      <Footer />
    </div>
  );
}
