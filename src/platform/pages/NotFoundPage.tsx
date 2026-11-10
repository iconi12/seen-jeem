import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import './NotFoundPage.css';

/**
 * «الصفحة مو موجودة» — an address the site does not have.
 *
 * It used to send the visitor to the home page instead. Search engines read
 * that as «every made-up address is a copy of the home page»; the Worker
 * (src/worker/index.ts) now answers these with a real 404, and this is what
 * the visitor sees: where they are, and the two ways on.
 */
export function NotFoundPage() {
  useEffect(() => {
    document.title = 'فطنة — الصفحة مو موجودة';
  }, []);

  return (
    <div className="notfound">
      <TopBar>
        <AccountNav />
      </TopBar>
      <main className="notfound__main">
        <p className="notfound__code" aria-hidden="true">
          404
        </p>
        <h1 className="notfound__title">الصفحة مو موجودة</h1>
        <p className="notfound__sub">يمكن الرابط فيه خطأ، أو الصفحة انشالت.</p>
        <div className="notfound__actions">
          <Link className="pbtn pbtn--primary pbtn--lg" to="/games">
            الألعاب
          </Link>
          <Link className="pbtn pbtn--ghost pbtn--lg" to="/">
            الصفحة الرئيسية
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
