-- ============================================================
-- حذف سؤال «تجربة الفئة» القديم (اللي فيه فيديو) من فئة وحدة،
-- وتعيين النسخة الجديدة (اللي فيها صورة) مكانه.
--
-- قبل التشغيل: اكتب اسم الفئة بالضبط مكان «اسم الفئة هنا» في السطر تحت.
--
-- وش يسوي:
--   1) يحذف سؤال التجربة الحالي للفئة، بس إذا كان فيه فيديو.
--      إذا ما فيه فيديو يوقف وما يحذف شي.
--   2) يختار سؤال التجربة الجديد: نفس السؤال أو نفس الجواب إذا لقاه
--      (النسخة اللي فيها صورة)، وإلا يختار سؤال من الفئة تلقائياً.
--   3) يعرض لك سؤال التجربة بعد التغيير.
-- ============================================================

begin;

do $$
declare
  v_name   text := 'اسم الفئة هنا';
  v_cat    uuid;
  v_count  integer;
  v_old    uuid;
  v_text   text;
  v_answer text;
  v_vid    text;
  v_new    uuid;
begin
  select count(*) into v_count from public.categories c where btrim(c.name_ar) = btrim(v_name);
  if v_count = 0 then
    raise exception 'ما لقيت فئة بهذا الاسم: %', v_name;
  elsif v_count > 1 then
    raise exception 'فيه أكثر من فئة بهذا الاسم: %', v_name;
  end if;

  select c.id, c.preview_question_id into v_cat, v_old
    from public.categories c where btrim(c.name_ar) = btrim(v_name) for update;

  if v_old is null then
    raise exception 'الفئة ما لها سؤال تجربة.';
  end if;

  select q.text_ar, q.answer_ar, coalesce(q.video_url, q.answer_video_url)
    into v_text, v_answer, v_vid
    from public.questions q where q.id = v_old;

  if v_vid is null then
    raise exception 'سؤال التجربة الحالي ما فيه فيديو، فما حذفت شي: %', v_text;
  end if;

  delete from public.questions q where q.id = v_old;

  -- النسخة الجديدة: نفس السؤال أو نفس الجواب، بدون فيديو.
  select q.id into v_new
    from public.questions q
   where q.category_id = v_cat and q.is_active and q.game = 'seen-jeem'
     and q.video_url is null and q.answer_video_url is null
     and (btrim(q.text_ar) = btrim(v_text) or btrim(q.answer_ar) = btrim(v_answer))
   order by (btrim(q.answer_ar) = btrim(v_answer)) desc, q.created_at desc
   limit 1;

  if v_new is not null then
    update public.categories set preview_question_id = v_new where id = v_cat;
  else
    perform public.pick_category_preview(v_cat);
  end if;
end $$;

commit;

-- سؤال التجربة الحين:
select c.name_ar as "الفئة", q.text_ar as "سؤال التجربة", q.answer_ar as "الجواب",
       q.image_url as "الصورة", q.video_url as "الفيديو"
  from public.categories c
  left join public.questions q on q.id = c.preview_question_id
 where btrim(c.name_ar) = btrim('اسم الفئة هنا');
