-- ============================================================
-- Seed content. Idempotent: safe to run repeatedly.
-- Generated from src/games/seen-jeem/data/categories.ts
-- ============================================================

insert into public.category_sections (id, title_ar, sort_order) values
  ('general', 'معلومات عامة', 1),
  ('arts', 'فنون وأدب', 2),
  ('fun', 'رياضة وترفيه', 3)
on conflict (id) do update set title_ar = excluded.title_ar, sort_order = excluded.sort_order;

insert into public.categories (slug, name_ar, letter_ar, section_id, sort_order) values
  ('his', 'تاريخ', 'ت', 'general', 1),
  ('geo', 'جغرافيا', 'ج', 'general', 2),
  ('sci', 'علوم', 'ع', 'general', 3),
  ('art', 'فنون', 'ف', 'arts', 4),
  ('lit', 'أدب', 'أ', 'arts', 5),
  ('spo', 'رياضة', 'ر', 'fun', 6),
  ('tec', 'تقنية', 'ق', 'fun', 7),
  ('rid', 'ألغاز', 'ل', 'fun', 8)
on conflict (slug) do update
  set name_ar    = excluded.name_ar,
      letter_ar  = excluded.letter_ar,
      section_id = excluded.section_id,
      sort_order = excluded.sort_order;

-- Questions are keyed on (category, normalised text) by the unique
-- index in the init migration, so re-running only updates answers.
insert into public.questions (category_id, level, text_ar, answer_ar)
select c.id, v.level, v.text_ar, v.answer_ar
from (values
  ('his', 1::smallint, 'من هو أول خليفة في الإسلام؟', 'أبو بكر الصديق'),
  ('his', 1::smallint, 'في أي عام سقطت بغداد على يد المغول؟', 'عام ١٢٥٨م'),
  ('his', 2::smallint, 'في أي عام بدأت الحرب العالمية الأولى؟', 'عام ١٩١٤م'),
  ('his', 2::smallint, 'من هو القائد المسلم الذي فتح الأندلس؟', 'طارق بن زياد'),
  ('his', 3::smallint, 'في أي عام تأسّست جامعة الدول العربية؟', 'عام ١٩٤٥م'),
  ('his', 3::smallint, 'أي أسرة صينية بنت سور الصين العظيم أوّل مرة؟', 'أسرة تشين'),
  ('geo', 1::smallint, 'ما أطول نهر في العالم؟', 'نهر النيل'),
  ('geo', 1::smallint, 'ما عاصمة المغرب؟', 'الرباط'),
  ('geo', 2::smallint, 'كم عدد الدول العربية؟', '٢٢ دولة'),
  ('geo', 2::smallint, 'ما أكبر صحراء حارّة في العالم؟', 'الصحراء الكبرى'),
  ('geo', 3::smallint, 'ما أعمق محيط في العالم؟', 'المحيط الهادئ'),
  ('geo', 3::smallint, 'ما أصغر دولة في العالم مساحةً؟', 'الفاتيكان'),
  ('sci', 1::smallint, 'كم عدد عظام جسم الإنسان البالغ؟', '٢٠٦ عظمة'),
  ('sci', 1::smallint, 'ما أقرب كوكب إلى الشمس؟', 'عطارد'),
  ('sci', 2::smallint, 'ما الغاز الذي تحتاجه النباتات للبناء الضوئي؟', 'ثاني أكسيد الكربون'),
  ('sci', 2::smallint, 'ما الرمز الكيميائي للذهب؟', 'Au'),
  ('sci', 3::smallint, 'من وضع النظرية النسبية؟', 'ألبرت أينشتاين'),
  ('sci', 3::smallint, 'ما سرعة الضوء في الفراغ تقريباً؟', '٣٠٠ ألف كيلومتر في الثانية'),
  ('art', 1::smallint, 'من رسم لوحة الموناليزا؟', 'ليوناردو دافنشي'),
  ('art', 1::smallint, 'من هي صاحبة لقب كوكب الشرق؟', 'أم كلثوم'),
  ('art', 2::smallint, 'من رسم لوحة ليلة النجوم؟', 'فنسنت فان غوخ'),
  ('art', 2::smallint, 'كم وتراً للعود العربي التقليدي؟', 'خمسة أوتار مزدوجة'),
  ('art', 3::smallint, 'من نحت تمثال داوود؟', 'مايكل أنجلو'),
  ('art', 3::smallint, 'من مؤلّف مسرحية هاملت؟', 'ويليام شكسبير'),
  ('lit', 1::smallint, 'من هو أول عربي يفوز بجائزة نوبل في الأدب؟', 'نجيب محفوظ'),
  ('lit', 1::smallint, 'من لُقّب بأمير الشعراء؟', 'أحمد شوقي'),
  ('lit', 2::smallint, 'من كتب رواية موسم الهجرة إلى الشمال؟', 'الطيب صالح'),
  ('lit', 2::smallint, 'من صاحب المقدّمة الشهيرة في علم العمران؟', 'ابن خلدون'),
  ('lit', 3::smallint, 'من كتب رسالة الغفران؟', 'أبو العلاء المعري'),
  ('lit', 3::smallint, 'من هو شاعر النيل؟', 'حافظ إبراهيم'),
  ('spo', 1::smallint, 'كم لاعباً لكل فريق داخل ملعب كرة القدم؟', '١١ لاعباً'),
  ('spo', 1::smallint, 'كل كم سنة تُقام كأس العالم؟', 'كل أربع سنوات'),
  ('spo', 2::smallint, 'ما أول دولة عربية تستضيف كأس العالم؟', 'قطر'),
  ('spo', 2::smallint, 'كم شوطاً في مباراة كرة السلة؟', 'أربعة أشواط'),
  ('spo', 3::smallint, 'من صاحب أكبر عدد من جوائز الكرة الذهبية؟', 'ليونيل ميسي'),
  ('spo', 3::smallint, 'في أي مدينة أُقيمت أول دورة أولمبية حديثة؟', 'أثينا'),
  ('tec', 1::smallint, 'في أي عام أُطلق أول آيفون؟', 'عام ٢٠٠٧'),
  ('tec', 1::smallint, 'ماذا تعني الأحرف WWW؟', 'الشبكة العنكبوتية العالمية'),
  ('tec', 2::smallint, 'من أسّس مايكروسوفت مع بول ألن؟', 'بيل غيتس'),
  ('tec', 2::smallint, 'ما أشهر نظام تشغيل مفتوح المصدر؟', 'لينكس'),
  ('tec', 3::smallint, 'ما أول لغة برمجة عالية المستوى؟', 'فورتران'),
  ('tec', 3::smallint, 'ماذا تعني الأحرف CPU؟', 'وحدة المعالجة المركزية'),
  ('rid', 1::smallint, 'ما الشيء الذي يمشي ويقف وليست له أرجل؟', 'الساعة'),
  ('rid', 1::smallint, 'ما الشيء الذي كلما زاد نقص؟', 'العمر'),
  ('rid', 2::smallint, 'بيت لا نوافذ له ولا أبواب، ما هو؟', 'بيت الشِّعر'),
  ('rid', 2::smallint, 'ما الشيء الذي يكبر كلما أخذت منه؟', 'الحفرة'),
  ('rid', 3::smallint, 'أخوان لا يفترقان ولا يلتقيان، من هما؟', 'ضفّتا النهر'),
  ('rid', 3::smallint, 'ما الشيء الذي يُرى في الماء ولا يبتلّ؟', 'الظل')
) as v(slug, level, text_ar, answer_ar)
join public.categories c on c.slug = v.slug
-- The answer is part of the key now (see the question-identity migration),
-- so a row that conflicts is the same question with the same answer.
on conflict (category_id, md5(btrim(text_ar)), md5(btrim(answer_ar))) do update
  set level     = excluded.level,
      is_active = true;
