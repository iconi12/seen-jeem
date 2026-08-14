import type { Category, CategorySection, Level, PointValue, Question } from '../types';
import { LEVEL_VALUES } from '../types';

/** Compact authoring shape: [level, question, answer]. */
type RawQuestion = readonly [Level, string, string];

interface RawCategory {
  id: string;
  name: string;
  letter: string;
  sectionId: string;
  questions: readonly RawQuestion[];
}

const RAW: readonly RawCategory[] = [
  {
    id: 'his',
    name: 'تاريخ',
    letter: 'ت',
    sectionId: 'general',
    questions: [
      [1, 'من هو أول خليفة في الإسلام؟', 'أبو بكر الصديق'],
      [1, 'في أي عام سقطت بغداد على يد المغول؟', 'عام ١٢٥٨م'],
      [2, 'في أي عام بدأت الحرب العالمية الأولى؟', 'عام ١٩١٤م'],
      [2, 'من هو القائد المسلم الذي فتح الأندلس؟', 'طارق بن زياد'],
      [3, 'في أي عام تأسّست جامعة الدول العربية؟', 'عام ١٩٤٥م'],
      [3, 'أي أسرة صينية بنت سور الصين العظيم أوّل مرة؟', 'أسرة تشين'],
    ],
  },
  {
    id: 'geo',
    name: 'جغرافيا',
    letter: 'ج',
    sectionId: 'general',
    questions: [
      [1, 'ما أطول نهر في العالم؟', 'نهر النيل'],
      [1, 'ما عاصمة المغرب؟', 'الرباط'],
      [2, 'كم عدد الدول العربية؟', '٢٢ دولة'],
      [2, 'ما أكبر صحراء حارّة في العالم؟', 'الصحراء الكبرى'],
      [3, 'ما أعمق محيط في العالم؟', 'المحيط الهادئ'],
      [3, 'ما أصغر دولة في العالم مساحةً؟', 'الفاتيكان'],
    ],
  },
  {
    id: 'sci',
    name: 'علوم',
    letter: 'ع',
    sectionId: 'general',
    questions: [
      [1, 'كم عدد عظام جسم الإنسان البالغ؟', '٢٠٦ عظمة'],
      [1, 'ما أقرب كوكب إلى الشمس؟', 'عطارد'],
      [2, 'ما الغاز الذي تحتاجه النباتات للبناء الضوئي؟', 'ثاني أكسيد الكربون'],
      [2, 'ما الرمز الكيميائي للذهب؟', 'Au'],
      [3, 'من وضع النظرية النسبية؟', 'ألبرت أينشتاين'],
      [3, 'ما سرعة الضوء في الفراغ تقريباً؟', '٣٠٠ ألف كيلومتر في الثانية'],
    ],
  },
  {
    id: 'art',
    name: 'فنون',
    letter: 'ف',
    sectionId: 'arts',
    questions: [
      [1, 'من رسم لوحة الموناليزا؟', 'ليوناردو دافنشي'],
      [1, 'من هي صاحبة لقب كوكب الشرق؟', 'أم كلثوم'],
      [2, 'من رسم لوحة ليلة النجوم؟', 'فنسنت فان غوخ'],
      [2, 'كم وتراً للعود العربي التقليدي؟', 'خمسة أوتار مزدوجة'],
      [3, 'من نحت تمثال داوود؟', 'مايكل أنجلو'],
      [3, 'من مؤلّف مسرحية هاملت؟', 'ويليام شكسبير'],
    ],
  },
  {
    id: 'lit',
    name: 'أدب',
    letter: 'أ',
    sectionId: 'arts',
    questions: [
      [1, 'من هو أول عربي يفوز بجائزة نوبل في الأدب؟', 'نجيب محفوظ'],
      [1, 'من لُقّب بأمير الشعراء؟', 'أحمد شوقي'],
      [2, 'من كتب رواية موسم الهجرة إلى الشمال؟', 'الطيب صالح'],
      [2, 'من صاحب المقدّمة الشهيرة في علم العمران؟', 'ابن خلدون'],
      [3, 'من كتب رسالة الغفران؟', 'أبو العلاء المعري'],
      [3, 'من هو شاعر النيل؟', 'حافظ إبراهيم'],
    ],
  },
  {
    id: 'spo',
    name: 'رياضة',
    letter: 'ر',
    sectionId: 'fun',
    questions: [
      [1, 'كم لاعباً لكل فريق داخل ملعب كرة القدم؟', '١١ لاعباً'],
      [1, 'كل كم سنة تُقام كأس العالم؟', 'كل أربع سنوات'],
      [2, 'ما أول دولة عربية تستضيف كأس العالم؟', 'قطر'],
      [2, 'كم شوطاً في مباراة كرة السلة؟', 'أربعة أشواط'],
      [3, 'من صاحب أكبر عدد من جوائز الكرة الذهبية؟', 'ليونيل ميسي'],
      [3, 'في أي مدينة أُقيمت أول دورة أولمبية حديثة؟', 'أثينا'],
    ],
  },
  {
    id: 'tec',
    name: 'تقنية',
    letter: 'ق',
    sectionId: 'fun',
    questions: [
      [1, 'في أي عام أُطلق أول آيفون؟', 'عام ٢٠٠٧'],
      [1, 'ماذا تعني الأحرف WWW؟', 'الشبكة العنكبوتية العالمية'],
      [2, 'من أسّس مايكروسوفت مع بول ألن؟', 'بيل غيتس'],
      [2, 'ما أشهر نظام تشغيل مفتوح المصدر؟', 'لينكس'],
      [3, 'ما أول لغة برمجة عالية المستوى؟', 'فورتران'],
      [3, 'ماذا تعني الأحرف CPU؟', 'وحدة المعالجة المركزية'],
    ],
  },
  {
    id: 'rid',
    name: 'ألغاز',
    letter: 'ل',
    sectionId: 'fun',
    questions: [
      [1, 'ما الشيء الذي يمشي ويقف وليست له أرجل؟', 'الساعة'],
      [1, 'ما الشيء الذي كلما زاد نقص؟', 'العمر'],
      [2, 'بيت لا نوافذ له ولا أبواب، ما هو؟', 'بيت الشِّعر'],
      [2, 'ما الشيء الذي يكبر كلما أخذت منه؟', 'الحفرة'],
      [3, 'أخوان لا يفترقان ولا يلتقيان، من هما؟', 'ضفّتا النهر'],
      [3, 'ما الشيء الذي يُرى في الماء ولا يبتلّ؟', 'الظل'],
    ],
  },
];

function toQuestions(categoryId: string, raw: readonly RawQuestion[]): Question[] {
  return raw.map(([level, text, answer], i) => ({
    id: `${categoryId}-q${i + 1}`,
    level,
    value: LEVEL_VALUES[level] as PointValue,
    text,
    answer,
  }));
}

export const CATEGORIES: readonly Category[] = RAW.map((c) => ({
  id: c.id,
  name: c.name,
  letter: c.letter,
  sectionId: c.sectionId,
  questions: toQuestions(c.id, c.questions),
}));

export const SECTIONS: readonly CategorySection[] = [
  { id: 'general', title: 'معلومات عامة', categoryIds: ['his', 'geo', 'sci'] },
  { id: 'arts', title: 'فنون وأدب', categoryIds: ['art', 'lit'] },
  { id: 'fun', title: 'رياضة وترفيه', categoryIds: ['spo', 'tec', 'rid'] },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id: string): Category | undefined {
  return BY_ID.get(id);
}

export const DEFAULT_SELECTION: readonly string[] = ['his', 'geo', 'sci', 'spo', 'art', 'rid'];
