import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, TextField } from '../components';
import { useAuth } from '../auth/AuthProvider';
import { ar } from '../lib/arabic';

/**
 * «حذف الحساب» at the bottom of «حسابي».
 *
 * Two steps on purpose: the button only opens the warning, and the
 * deletion itself needs the word typed. It cannot be undone, and games
 * left in the balance go with it — so the warning says how many.
 *
 * The database does the deleting (delete_my_account): everything of the
 * account goes except paid orders, which are kept unlinked as accounting
 * records. An admin account is refused.
 */

const WORD = 'حذف';

export function AccountDelete() {
  const { entitlement, profile, deleteAccount } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The site must keep somebody able to manage it.
  if (profile?.is_admin) return null;

  const games = entitlement?.games_remaining ?? 0;
  const sure = typed.trim() === WORD;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sure || busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteAccount();
      navigate('/', { replace: true });
    } catch {
      setError('ما قدرنا نحذف الحساب. حاول مرة ثانية، أو تواصل معنا.');
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <section className="acct-delete">
        <div className="acct-delete__text">
          <span className="acct-delete__label">حذف الحساب</span>
          <span className="acct-delete__note">يحذف حسابك وبياناتك نهائياً، وما يمكن التراجع عنه.</span>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
          حذف الحساب
        </Button>
      </section>
    );
  }

  return (
    <section className="acct-delete acct-delete--open">
      <form className="acct-delete__form" onSubmit={(e) => void onSubmit(e)}>
        <h2 className="acct-delete__title">متأكد إنك تبي تحذف حسابك؟</h2>
        <ul className="acct-delete__list">
          <li>ينحذف حسابك واسمك ورقم جوالك وسجل مبارياتك نهائياً، وما يمكن استرجاعها.</li>
          {games > 0 && (
            <li>
              <b>
                عندك {ar(games)} {games === 1 ? 'لعبة' : 'ألعاب'} في رصيدك تروح مع الحساب، وما
                تُسترجع قيمتها.
              </b>
            </li>
          )}
          <li>سجل مشترياتك المدفوعة نحتفظ فيه بدون ربطه بك، لأن الأنظمة المحاسبية تلزمنا.</li>
        </ul>
        <div>
          <TextField
            label={`اكتب «${WORD}» للتأكيد`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            maxLength={10}
          />
        </div>
        {error && (
          <p className="auth__error" role="alert">
            {error}
          </p>
        )}
        <div className="acct-delete__actions">
          <button type="submit" className="pbtn pbtn--sm acct-delete__go" disabled={!sure || busy}>
            {busy ? '…' : 'احذف حسابي نهائياً'}
          </button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setTyped('');
              setError('');
            }}
          >
            إلغاء
          </Button>
        </div>
      </form>
    </section>
  );
}
