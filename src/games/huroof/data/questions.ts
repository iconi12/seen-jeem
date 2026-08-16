/**
 * Development question bank.
 *
 * Temporary. The real bank lives in Postgres and arrives through the admin
 * CSV importer (spec §7); this file exists so the board can be built and
 * played before that pipeline is wired up.
 *
 * Deliberately *not* tagged with letters — each answer is filed by the same
 * `answerLetter` the importer uses, so this bank exercises the real rule
 * rather than a parallel one. `questions.test.ts` asserts all 25 letters end
 * up covered, because a single missing letter means no board can be built.
 */

export interface SeedQuestion {
  textAr: string;
  answerAr: string;
}

export const SEED_QUESTIONS: readonly SeedQuestion[] = [
  // ا
  { textAr: 'ما اسم القارة التي تقع فيها مصر؟', answerAr: 'أفريقيا' },
  { textAr: 'ما اسم أكبر قارات العالم؟', answerAr: 'آسيا' },
  { textAr: 'حيوان يُلقّب بملك الغابة', answerAr: 'أسد' },
  { textAr: 'دولة عربية عاصمتها أبوظبي', answerAr: 'الإمارات' },
  // ب
  { textAr: 'ما عاصمة لبنان؟', answerAr: 'بيروت' },
  { textAr: 'دولة خليجية عاصمتها المنامة', answerAr: 'البحرين' },
  { textAr: 'ما الذي يفصل بين مصر والسعودية؟', answerAr: 'البحر الأحمر' },
  { textAr: 'ما عاصمة العراق؟', answerAr: 'بغداد' },
  // ت
  { textAr: 'دولة عربية عاصمتها تونس', answerAr: 'تونس' },
  { textAr: 'ثمرة صغيرة داكنة تُزرع في بلاد الشام', answerAr: 'توت' },
  { textAr: 'ما اسم الدولة التي تقع عاصمتها أنقرة؟', answerAr: 'تركيا' },
  { textAr: 'فاكهة تُزرع كثيراً في نجد والأحساء', answerAr: 'تمر' },
  // ج
  { textAr: 'مدينة سعودية تطل على البحر الأحمر', answerAr: 'جدة' },
  { textAr: 'حيوان الصحراء الذي يُخزّن الدهن في سنامه', answerAr: 'جمل' },
  { textAr: 'دولة عربية عاصمتها الجزائر', answerAr: 'الجزائر' },
  // ح
  { textAr: 'مدينة سورية شهيرة بقلعتها', answerAr: 'حلب' },
  { textAr: 'حيوان يُركب ويُسابق به', answerAr: 'حصان' },
  { textAr: 'معدن يدخل في صناعة الفولاذ', answerAr: 'الحديد' },
  // خ
  { textAr: 'ما عاصمة السودان؟', answerAr: 'الخرطوم' },
  { textAr: 'خضار أخضر طويل يؤكل نيئاً', answerAr: 'خيار' },
  { textAr: 'صغير الضأن', answerAr: 'خروف' },
  // د
  { textAr: 'ما عاصمة سوريا؟', answerAr: 'دمشق' },
  { textAr: 'مدينة إماراتية فيها برج خليفة', answerAr: 'دبي' },
  { textAr: 'طائر داجن يُربّى للبيض واللحم', answerAr: 'دجاجة' },
  // ر
  { textAr: 'ما عاصمة السعودية؟', answerAr: 'الرياض' },
  { textAr: 'ما عاصمة إيطاليا؟', answerAr: 'روما' },
  { textAr: 'ما عاصمة المغرب؟', answerAr: 'الرباط' },
  // ز
  { textAr: 'أطول حيوان في العالم', answerAr: 'زرافة' },
  { textAr: 'ثمرة يُستخرج منها زيت يكثر في بلاد الشام', answerAr: 'زيتون' },
  { textAr: 'من أغلى التوابل في العالم', answerAr: 'الزعفران' },
  // س
  { textAr: 'دولة عربية عاصمتها دمشق', answerAr: 'سوريا' },
  { textAr: 'كائن يعيش في الماء ويتنفس بالخياشيم', answerAr: 'سمك' },
  { textAr: 'دولة عربية عاصمتها الخرطوم', answerAr: 'السودان' },
  // ش
  { textAr: 'النجم الذي تدور حوله الأرض', answerAr: 'الشمس' },
  { textAr: 'نبات له جذع وأغصان وأوراق', answerAr: 'شجرة' },
  { textAr: 'فصل السنة الذي يلي الخريف', answerAr: 'شتاء' },
  // ص
  { textAr: 'ما عاصمة اليمن؟', answerAr: 'صنعاء' },
  { textAr: 'دولة آسيوية عاصمتها بكين', answerAr: 'الصين' },
  { textAr: 'طائر جارح يُستخدم في القنص', answerAr: 'صقر' },
  // ض
  { textAr: 'ما الذي ينتقل بسرعة ٣٠٠ ألف كيلومتر في الثانية؟', answerAr: 'ضوء' },
  { textAr: 'حيوان برمائي ينقّ ويقفز', answerAr: 'ضفدع' },
  { textAr: 'ما عكس القوة؟', answerAr: 'ضعف' },
  // ط
  { textAr: 'ما عاصمة اليابان؟', answerAr: 'طوكيو' },
  { textAr: 'ما عاصمة ليبيا؟', answerAr: 'طرابلس' },
  { textAr: 'طائر يشتهر بذيله الملوّن', answerAr: 'طاووس' },
  // ع
  { textAr: 'ما عاصمة الأردن؟', answerAr: 'عمّان' },
  { textAr: 'دولة عربية عاصمتها بغداد', answerAr: 'العراق' },
  { textAr: 'فاكهة تُصنع منها الزبيب', answerAr: 'عنب' },
  // غ
  { textAr: 'حيوان صحراوي سريع يُضرب به المثل في الجمال', answerAr: 'غزال' },
  { textAr: 'ما الذي يتكوّن في السماء ويسبق المطر؟', answerAr: 'غيمة' },
  { textAr: 'دولة أفريقية عاصمتها أكرا', answerAr: 'غانا' },
  // ف
  { textAr: 'دولة أوروبية عاصمتها باريس', answerAr: 'فرنسا' },
  { textAr: 'أكبر حيوان بري', answerAr: 'فيل' },
  { textAr: 'دولة آسيوية عاصمتها مانيلا', answerAr: 'الفلبين' },
  // ق
  { textAr: 'ما عاصمة مصر؟', answerAr: 'القاهرة' },
  { textAr: 'دولة خليجية عاصمتها الدوحة', answerAr: 'قطر' },
  { textAr: 'حيوان يشبه الإنسان في كثير من صفاته', answerAr: 'قرد' },
  // ك
  { textAr: 'دولة خليجية عاصمتها مدينة تحمل اسمها', answerAr: 'الكويت' },
  { textAr: 'أكبر دولة في أمريكا الشمالية من حيث المساحة', answerAr: 'كندا' },
  { textAr: 'ما الذي يُقرأ وله صفحات وغلاف؟', answerAr: 'كتاب' },
  // ل
  { textAr: 'دولة عربية عاصمتها بيروت', answerAr: 'لبنان' },
  { textAr: 'ما عاصمة بريطانيا؟', answerAr: 'لندن' },
  { textAr: 'فاكهة حمضية صفراء', answerAr: 'ليمون' },
  // م
  { textAr: 'دولة عربية عاصمتها القاهرة', answerAr: 'مصر' },
  { textAr: 'دولة عربية عاصمتها الرباط', answerAr: 'المغرب' },
  { textAr: 'مدينة مغربية شهيرة بساحة جامع الفنا', answerAr: 'مراكش' },
  { textAr: 'فاكهة صفراء طويلة تُقشّر قبل الأكل', answerAr: 'موز' },
  // ن
  { textAr: 'أطول نهر في أفريقيا', answerAr: 'النيل' },
  { textAr: 'حيوان مفترس مخطّط من فصيلة السنوريات', answerAr: 'نمر' },
  { textAr: 'دولة إسكندنافية عاصمتها أوسلو', answerAr: 'النرويج' },
  // ه
  { textAr: 'دولة آسيوية عاصمتها نيودلهي', answerAr: 'الهند' },
  { textAr: 'دولة أوروبية عاصمتها أمستردام', answerAr: 'هولندا' },
  { textAr: 'ما اسم البناء الشهير في الجيزة؟', answerAr: 'هرم' },
  // و
  { textAr: 'ما عاصمة الولايات المتحدة؟', answerAr: 'واشنطن' },
  { textAr: 'ما الذي يُهدى في المناسبات وله رائحة عطرة؟', answerAr: 'وردة' },
  { textAr: 'المنخفض بين جبلين', answerAr: 'وادي' },
  // ي
  { textAr: 'دولة آسيوية عاصمتها طوكيو', answerAr: 'اليابان' },
  { textAr: 'دولة عربية عاصمتها صنعاء', answerAr: 'اليمن' },
  { textAr: 'عضو في الجسم فيه خمسة أصابع', answerAr: 'يد' },
];
