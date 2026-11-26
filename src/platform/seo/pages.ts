/**
 * The public pages: the ones search engines should list, each with its own
 * title and description.
 *
 * One list, read in two places:
 *   - scripts/prerender.mjs, at build time, writes each page as its own
 *     HTML file (dist/games.html, dist/qa/setup.html …) with these tags and
 *     the page already drawn, so a crawler that runs no JavaScript still
 *     gets the text.
 *   - RouteMeta, in the browser, keeps the tab title right when somebody
 *     moves between pages without a reload.
 *
 * public/sitemap.xml lists the same paths; keep the two in step.
 *
 * Copy rules: titles «فطنة — …»; the game is «السوال و جوابة», and the
 * search phrase people type («سؤال وجواب») sits beside it in the metadata;
 * never «·» next to a number.
 */

export const SITE_URL = 'https://ftnah.com';

export interface PublicPage {
  path: string;
  /** Where the built HTML goes, relative to dist/. */
  file: string;
  title: string;
  description: string;
}

export const HOME: PublicPage = {
  path: '/',
  file: 'index.html',
  // The name alone — the owner's choice. The other pages keep «فطنة — …».
  title: 'فطنة',
  // «ftnah.com» is in here on purpose. The home page said «فطنة» everywhere
  // and the address nowhere, so a search for the address itself brought up
  // the terms and privacy pages — the ones that happen to spell it out.
  description:
    'فطنة (ftnah.com): السوال و جوابة، حروف، ومافيا. ألعاب جماعية تلعبونها على شاشة وحدة والجوالات، بدون تحميل تطبيق. جمّعوا اللي حولكم، وادفعوا على اللي تلعبونه بس.',
};

export const PUBLIC_PAGES: readonly PublicPage[] = [
  HOME,
  {
    path: '/games',
    file: 'games.html',
    title: 'فطنة — كل الألعاب: السوال و جوابة، حروف، ومافيا',
    description:
      'اختاروا لعبتكم: تحدي أسئلة بين فريقين، لوحة حروف والجرس في جوالاتكم، أو مافيا والشاشة هي الراوي. جهّزوها الحين، وسجّلوا دخولكم لما تبدأون.',
  },
  {
    path: '/qa/setup',
    file: 'qa/setup.html',
    title: 'فطنة — السوال و جوابة: لعبة سؤال وجواب بين فريقين',
    description:
      'اختاروا ست فئات وتنافسوا على 36 سؤالاً بنقاط 100 و300 و500. لكل فريق ثلاث وسائل مساعدة، والأعلى نقاطاً يفوز. لعبة أسئلة ثقافية للعائلة والشلة.',
  },
  {
    path: '/huroof/setup',
    file: 'huroof/setup.html',
    title: 'فطنة — لعبة حروف أونلاين والجرس في جوالك',
    description:
      'لوحة فيها 25 حرفاً على الشاشة، وكل لاعب يضغط الجرس من جواله. فريق يوصل أعلى بأسفل والثاني يمين بيسار، ومقدّم الأسئلة يشوف الأجوبة في جواله.',
  },
  {
    path: '/mafia/setup',
    file: 'mafia/setup.html',
    title: 'فطنة — لعبة مافيا جماعية والأدوار في جوالاتكم',
    description:
      'كل لاعب يعرف دوره من جواله، والشاشة هي الراوي. مافيا وطبيب ومحقق ومواطنين، من 4 إلى 20 لاعب. افتحوا غرفة، امسحوا الكود، واكشفوا المافيا قبل لا تخلص المدينة.',
  },
  {
    path: '/about',
    file: 'about.html',
    title: 'فطنة — من نحن',
    description:
      'فطنة مشروع سعودي مرخّص لألعاب جماعية عربية على شاشة وحدة والجوالات: السوال و جوابة، حروف، ومافيا. بدون اشتراك ولا إعلانات، واسترجاع خلال 7 أيام.',
  },
  {
    path: '/contact',
    file: 'contact.html',
    title: 'فطنة — تواصل معنا',
    description:
      'عندك سؤال عن لعبة، مشكلة في الدفع، أو فكرة للعبة جديدة؟ راسلنا من هنا أو على contact@ftnah.com ونرد عليك على بريدك.',
  },
  {
    path: '/terms',
    file: 'terms.html',
    title: 'فطنة — الشروط والأحكام',
    description:
      'شروط استخدام فطنة: الحساب، الباقات والدفع، الاسترجاع خلال 7 أيام للباقات اللي ما انلعب منها شي، اللعب المجاني، والأنظمة المطبّقة في السعودية.',
  },
  {
    path: '/privacy',
    file: 'privacy.html',
    title: 'فطنة — سياسة الخصوصية',
    description:
      'وش البيانات اللي نجمعها في فطنة وليش، مع مين نشاركها، وكم نحتفظ فيها، وحقوقك وفق نظام حماية البيانات الشخصية في السعودية.',
  },
  {
    path: '/cookies',
    file: 'cookies.html',
    title: 'فطنة — ملفات الارتباط واختياراتك',
    description:
      'ملفات تعريف الارتباط الأساسية اللي يحتاجها موقع فطنة عشان يشتغل، وموافقتك على الاستخدامات الأخرى — تشوف اختيارك وتغيّره من هنا متى ما بغيت.',
  },
];

export function findPublicPage(pathname: string): PublicPage | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PUBLIC_PAGES.find((p) => p.path === path);
}
