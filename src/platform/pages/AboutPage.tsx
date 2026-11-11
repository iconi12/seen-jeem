import { Link } from 'react-router-dom';
import { AccountNav } from '../components/AccountNav';
import { Footer, TopBar } from '../components/Shell';
import './AboutPage.css';

/**
 * /about — «من نحن».
 *
 * Who is behind the site and how it works, in plain words: what a visitor
 * (and a search engine) needs before trusting a site with a payment. Only
 * facts that are true today — keep it that way when editing: the licence
 * number is the one in LegalPage.tsx, the refund rule is the one in the terms,
 * «no ads» is the privacy policy's promise.
 */

const LICENCE = 'FL-949053383';
const EMAIL = 'contact@ftnah.com';

export function AboutPage() {
  return (
    <div className="about">
      <TopBar>
        <AccountNav />
      </TopBar>

      <main className="about__main">
        <h1 className="about__title">من نحن</h1>
        <p className="about__lead">
          فطنة مشروع سعودي يصنع ألعاب جماعية عربية تنلعب على شاشة وحدة: تلفزيون أو لابتوب يشوفه
          الكل، والجوالات في أيدي اللاعبين. الفكرة بسيطة: جمعة العائلة والشلة تستاهل لعبة تجمعهم
          حول شاشة وحدة، مو كل واحد على جواله.
        </p>

        <section className="about__section" aria-labelledby="about-games">
          <h2 className="about__h2" id="about-games">
            ألعابنا
          </h2>
          <ul className="about__games">
            <li>
              <Link to="/qa/setup">السوال و جوابة</Link>: تحدي أسئلة بين فريقين، ست فئات من
              اختياركم وثلاث وسائل مساعدة لكل فريق.
            </li>
            <li>
              <Link to="/huroof/setup">حروف</Link>: لوحة حروف على الشاشة، والجرس في جوال كل
              لاعب.
            </li>
            <li>
              <Link to="/mafia/setup">مافيا</Link>: كل واحد يعرف دوره من جواله، والشاشة هي
              الراوي.
            </li>
          </ul>
        </section>

        <section className="about__section" aria-labelledby="about-how">
          <h2 className="about__h2" id="about-how">
            كيف نشتغل
          </h2>
          <ul className="about__list">
            <li>تدفعون على اللي تلعبونه بس: باقات بدفعة وحدة، بدون اشتراك ولا تجديد تلقائي.</li>
            <li>بدون تحميل تطبيق: كل شي يشتغل من المتصفح.</li>
            <li>
              ما فيه إعلانات، وما نبيع بياناتكم لأحد. التفاصيل في{' '}
              <Link to="/privacy">سياسة الخصوصية</Link>.
            </li>
            <li>
              تقدرون تطلبون استرجاع المبلغ خلال 7 أيام من الشراء إذا ما انلعبت أي لعبة من الباقة.
              التفاصيل في <Link to="/terms#refunds">الشروط والأحكام</Link>.
            </li>
          </ul>
        </section>

        <section className="about__section" aria-labelledby="about-who">
          <h2 className="about__h2" id="about-who">
            مين ورا فطنة
          </h2>
          <p className="about__text">
            فطنة (<bdi dir="ltr">ftnah.com</bdi>) نشاط مرخّص في المملكة العربية السعودية بموجب وثيقة
            العمل الحر رقم <bdi dir="ltr" className="about__nowrap">{LICENCE}</bdi>.
          </p>
        </section>

        <section className="about__section about__contact" aria-labelledby="about-contact">
          <h2 className="about__h2" id="about-contact">
            تواصل معنا
          </h2>
          <p className="about__text">
            عندك سؤال، اقتراح، أو فكرة للعبة جديدة؟ راسلنا على{' '}
            <a href={`mailto:${EMAIL}`}>
              <bdi dir="ltr">{EMAIL}</bdi>
            </a>{' '}
            أو من <Link to="/contact">صفحة التواصل</Link>.
          </p>
        </section>
      </main>

      <Footer />
    </div>
  );
}
