-- ============================================================
-- فطنة — أسئلة الفيديو (سين جيم فقط).
-- الصقه كامل في SQL Editor في Supabase. آمن تشغّله أكثر من مرة.
--
-- ⚠️ الترتيب: بعد samples-apply.sql و sale-apply.sql، لأنه يعيد
--    تعريف build_board.
--
-- ── الفكرة ──
--
-- نفس نمط الصور بالضبط: الداتابيس تحفظ **رابط** مو ملف. أربع أعمدة
-- جديدة (مقطع السؤال وواجهته، ومقطع الجواب وواجهته)، والملفات في دلو
-- تخزين.
--
-- ── ليش ما فيه عمود للصوت ──
--
-- المتصفح ما يشغّل صوت تلقائياً قبل ما المستخدم يتفاعل مع الصفحة.
-- وسين جيم تفتح السؤال بـ**ضغطة** على الخلية، في نفس الصفحة — يعني
-- الإذن موجود أصلاً لما يوصل الفيديو للشاشة. ولو انرفض لأي سبب، الشاشة
-- تعرض زر «شغّل المقطع» بدل ما يقعد ساكت.
--
-- ── الدلو عام القراءة، وليش ──
--
-- رابط المقطع مو سر: أول ما تعرضه الشاشة يكون بيد المتصفح. والروابط
-- الموقّعة ما تحمي شي وتكسر **الكاش**، والكاش هو كل قصة التكلفة —
-- سوبابيس تحسب الباندويث المخزّن بثلث سعر غير المخزّن.
--
-- اللي يحمي البنك هو **أسماء الملفات**: كل ملف ينحفظ باسم uuid عشوائي،
-- واسم الملف الأصلي يبقى في جدولك أنت. فالتخمين يصير ١٢٨ بت بدل عدّ.
--
-- ── التقريب العملي ──
--
-- مقطع ٥–١٥ ثانية مضغوط بالسكربت يطلع ~٧٠٠ كيلو. يعني ٢٠٠ سؤال فيديو
-- = ١٤٠ ميجا تخزين، و٢٥٠ جيجا باندويث (باقة Pro) تكفي ~٣٥٠ ألف مشاهدة
-- في الشهر.
--
-- شغّل scripts/compress-videos.sh على مجلد المقاطع قبل الرفع.
-- ============================================================

-- ── ١) الأعمدة والاستيراد واللوحة ──
-- أسئلة الفيديو — سين جيم فقط.
--
-- ── Why this looks exactly like the picture columns ─────────
--
-- Because the problem is the same one, already solved. A question's media
-- is a URL, never a file in a row: the database stays small, the CDN does
-- the serving, and moving the files to another host one day is a change of
-- string rather than a migration of bytes.
--
-- So `video_url` sits beside `image_url` with the same https CHECK, the
-- importer learns four more optional fields, and every screen that already
-- knows how to fail gracefully on a dead picture link gets to reuse that
-- behaviour. Inventing a second mechanism for video would mean two of
-- everything — two upload paths, two validation rules, two ways to be
-- broken.
--
-- ── Why there is no `has_audio` column ──────────────────────
--
-- A browser refuses to autoplay sound until the page has been interacted
-- with. It looked like video questions would need the same priming dance
-- the bell needed — except سين جيم opens a question by CLICKING the cell,
-- on the same document, which is exactly the gesture the rule asks for. The
-- activation is already there by the time the video exists on screen, so
-- the player can simply try to play and fall back to a tap if it is ever
-- refused. A stored flag would be a second source of truth for something
-- the browser already knows.
--
-- ── The poster ─────────────────────────────────────────────
--
-- A still frame shown while the video loads. Without one the screen is
-- black for as long as the first bytes take, in front of a room — the same
-- class of failure as a broken image, and more noticeable.
--
-- Idempotent — safe to run more than once.

begin;

alter table public.questions
  add column if not exists video_url text,
  add column if not exists video_poster_url text,
  add column if not exists answer_video_url text,
  add column if not exists answer_video_poster_url text;

-- The same rule the pictures use: https only. The app is served over https,
-- so an http video is blocked as mixed content and plays nothing at all —
-- silently, with no error the room can see.
do $$
begin
  alter table public.questions
    add constraint questions_video_urls_https check (
      (video_url               is null or video_url               ~ '^https://[^[:space:]]+$') and
      (video_poster_url        is null or video_poster_url        ~ '^https://[^[:space:]]+$') and
      (answer_video_url        is null or answer_video_url        ~ '^https://[^[:space:]]+$') and
      (answer_video_poster_url is null or answer_video_poster_url ~ '^https://[^[:space:]]+$')
    );
exception when duplicate_object then null;
end $$;

comment on column public.questions.video_url is
  $$سين جيم only. A short clip shown with the question. A URL, never a file:
    حروف has no video and its rows leave this null.$$;

comment on column public.questions.video_poster_url is
  $$A still frame, shown while the clip loads so the screen is never black
    in front of a room.$$;

-- Finding the questions that carry video, for the admin screen's counts.
-- Partial because they will always be the minority.
create index if not exists questions_video_idx
  on public.questions (category_id)
  where is_active and video_url is not null;

-- ── The importer ────────────────────────────────────────────
--
-- Four more optional fields. A file without them imports exactly as before,
-- which is what keeps every existing category working.

create or replace function public.admin_import_questions(p_rows jsonb)
returns table(row_index integer, category_slug text, outcome text, detail text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r           jsonb;
  i           integer := 0;
  v_cat       uuid;
  v_level     smallint;
  v_points    integer;
  v_text      text;
  v_answer    text;
  v_existing  uuid;
  v_old_level smallint;
  v_img       text;
  v_ans_img   text;
  v_old_img   text;
  v_old_aimg  text;
  v_vid       text;
  v_vposter   text;
  v_ans_vid   text;
  v_ans_vpost text;
  v_old_vid   text;
  v_old_vpost text;
  v_old_avid  text;
  v_old_avpst text;
begin
  if not public.is_admin() then
    raise exception 'admin_required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows_must_be_an_array' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    row_index     := i;
    category_slug := r ->> 'category_slug';
    outcome       := 'error';
    detail        := null;
    v_cat         := null;
    v_level       := null;

    v_text   := btrim(coalesce(r ->> 'text_ar', ''));
    v_answer := btrim(coalesce(r ->> 'answer_ar', ''));

    -- Optional. Blank means "no media", never an empty string, which would
    -- satisfy a NOT NULL check and then render as a broken element.
    v_img       := nullif(btrim(coalesce(r ->> 'image_url', '')), '');
    v_ans_img   := nullif(btrim(coalesce(r ->> 'answer_image_url', '')), '');
    v_vid       := nullif(btrim(coalesce(r ->> 'video_url', '')), '');
    v_vposter   := nullif(btrim(coalesce(r ->> 'video_poster_url', '')), '');
    v_ans_vid   := nullif(btrim(coalesce(r ->> 'answer_video_url', '')), '');
    v_ans_vpost := nullif(btrim(coalesce(r ->> 'answer_video_poster_url', '')), '');

    -- Category by id, else by slug.
    begin
      if nullif(r ->> 'category_id', '') is not null then
        select c.id, c.slug into v_cat, category_slug
          from public.categories c where c.id = (r ->> 'category_id')::uuid;
      elsif category_slug is not null then
        select c.id into v_cat from public.categories c where c.slug = category_slug;
      end if;
    exception when others then
      v_cat := null;
    end;

    if v_cat is null then
      detail := 'unknown category';
      return next;
      continue;
    end if;

    -- Difficulty by points, else by level.
    begin
      v_points := nullif(r ->> 'points', '')::integer;
    exception when others then
      v_points := null;
    end;

    if v_points is not null then
      v_level := public.points_level(v_points);
      if v_level is null then
        detail := 'points must be 100, 300 or 500';
        return next;
        continue;
      end if;
    else
      begin
        v_level := nullif(r ->> 'level', '')::smallint;
      exception when others then
        v_level := null;
      end;
      if v_level is null or v_level not between 1 and 3 then
        detail := 'level must be 1, 2 or 3';
        return next;
        continue;
      end if;
    end if;

    if v_text = '' or v_answer = '' then
      detail := 'question and answer are both required';
      return next;
      continue;
    end if;

    -- Reported per row rather than left to the CHECK, so one bad URL names
    -- itself instead of aborting the batch with a constraint name.
    if (v_img is not null and v_img !~ '^https://[^[:space:]]+$')
       or (v_ans_img is not null and v_ans_img !~ '^https://[^[:space:]]+$') then
      detail := 'image URLs must start with https:// and contain no spaces';
      return next;
      continue;
    end if;

    -- Said separately from the picture check so the message names the thing
    -- that is actually wrong. «رابط الصورة غلط» about a video sends the
    -- author hunting through the wrong column.
    if (v_vid is not null and v_vid !~ '^https://[^[:space:]]+$')
       or (v_vposter is not null and v_vposter !~ '^https://[^[:space:]]+$')
       or (v_ans_vid is not null and v_ans_vid !~ '^https://[^[:space:]]+$')
       or (v_ans_vpost is not null and v_ans_vpost !~ '^https://[^[:space:]]+$') then
      detail := 'video URLs must start with https:// and contain no spaces';
      return next;
      continue;
    end if;

    -- A poster with no clip behind it is a still picture pretending to be a
    -- video: the screen would show a play control that plays nothing.
    if (v_vposter is not null and v_vid is null)
       or (v_ans_vpost is not null and v_ans_vid is null) then
      detail := 'a poster image needs a video beside it';
      return next;
      continue;
    end if;

    -- Text AND answer. A category can hold several questions that read the
    -- same -- "ما هو اسم هذي الشخصية؟" over four different pictures -- and
    -- matching on the text alone made rows 2, 3 and 4 overwrite row 1
    -- instead of joining it.
    select q.id, q.level, q.image_url, q.answer_image_url,
           q.video_url, q.video_poster_url,
           q.answer_video_url, q.answer_video_poster_url
      into v_existing, v_old_level, v_old_img, v_old_aimg,
           v_old_vid, v_old_vpost, v_old_avid, v_old_avpst
      from public.questions q
     where q.category_id = v_cat
       and md5(btrim(q.text_ar))   = md5(v_text)
       and md5(btrim(q.answer_ar)) = md5(v_answer);

    if v_existing is null then
      insert into public.questions (category_id, level, text_ar, answer_ar,
                                   image_url, answer_image_url,
                                   video_url, video_poster_url,
                                   answer_video_url, answer_video_poster_url)
      values (v_cat, v_level, v_text, v_answer, v_img, v_ans_img,
              v_vid, v_vposter, v_ans_vid, v_ans_vpost);
      outcome := 'inserted';
    elsif v_old_level is distinct from v_level
       -- A row whose only change is a picture is still a change. Leaving
       -- media out of this comparison would report "unchanged" and then
       -- not write it.
       or v_old_img is distinct from v_img
       or v_old_aimg is distinct from v_ans_img
       or v_old_vid is distinct from v_vid
       or v_old_vpost is distinct from v_vposter
       or v_old_avid is distinct from v_ans_vid
       or v_old_avpst is distinct from v_ans_vpost then
      update public.questions
         set level                   = v_level,
             image_url               = v_img,
             answer_image_url        = v_ans_img,
             video_url               = v_vid,
             video_poster_url        = v_vposter,
             answer_video_url        = v_ans_vid,
             answer_video_poster_url = v_ans_vpost,
             is_active               = true
       where id = v_existing;
      outcome := 'updated';
    else
      outcome := 'unchanged';
    end if;

    return next;
  end loop;
end;
$function$;

-- ── The board hands the clips to the screen ─────────────────
--
-- build_board and board_from_ids return the cells; without the new columns
-- there the question page has a video_url in the database and no way to
-- read it.

drop function if exists public.build_board(uuid[], boolean);

create function public.build_board(
  p_category_ids uuid[],
  p_free         boolean default false
)
returns table (
  question_id             uuid,
  category_id             uuid,
  category_slug           text,
  category_name_ar        text,
  category_image_url      text,
  level                   smallint,
  points                  smallint,
  text_ar                 text,
  answer_ar               text,
  image_url               text,
  answer_image_url        text,
  video_url               text,
  video_poster_url        text,
  answer_video_url        text,
  answer_video_poster_url text,
  column_index            smallint,
  row_index               smallint,
  is_repeat               boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user    uuid := (select auth.uid());
  v_problem text;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if not p_free and not public.can_play(v_user) then
    raise exception 'entitlement_required' using errcode = '42501';
  end if;

  if p_category_ids is null or cardinality(p_category_ids) <> 6 then
    raise exception 'six_categories_required' using errcode = '22023';
  end if;

  if (select count(distinct x) from unnest(p_category_ids) x) <> 6 then
    raise exception 'duplicate_categories' using errcode = '22023';
  end if;

  select string_agg(x::text, ', ')
    into v_problem
  from unnest(p_category_ids) x
  where not exists (
    select 1 from public.categories c where c.id = x and c.is_active
  );
  if v_problem is not null then
    raise exception 'unknown_or_inactive_category: %', v_problem using errcode = '22023';
  end if;

  select string_agg(format('%s L%s', c.slug, lv.level), ', ' order by c.slug, lv.level)
    into v_problem
  from unnest(p_category_ids) x
  join public.categories c on c.id = x
  cross join (values (1::smallint), (2::smallint), (3::smallint)) as lv(level)
  where (
    select count(*)
    from public.questions q
    where q.category_id = c.id
      and q.level = lv.level
      and q.is_active
      and q.is_sample = p_free
  ) < 2;
  if v_problem is not null then
    if p_free then
      raise exception 'category_has_no_sample: %', v_problem using errcode = '22023';
    end if;
    raise exception 'category_needs_two_questions_per_level: %', v_problem using errcode = '22023';
  end if;

  return query
  with cats as (
    select
      c.id,
      c.slug,
      c.name_ar,
      c.image_url,
      (u.ord - 1)::smallint as column_index
    from unnest(p_category_ids) with ordinality as u(cid, ord)
    join public.categories c on c.id = u.cid
  ),
  ranked as (
    select
      q.id            as question_id,
      q.category_id,
      c.slug          as category_slug,
      c.name_ar       as category_name_ar,
      c.image_url     as category_image_url,
      q.level,
      q.text_ar,
      q.answer_ar,
      q.image_url,
      q.answer_image_url,
      q.video_url,
      q.video_poster_url,
      q.answer_video_url,
      q.answer_video_poster_url,
      c.column_index,
      sq.seen_at,
      row_number() over (
        partition by q.category_id, q.level
        order by
          case when p_free then md5(q.id::text) end,
          sq.seen_at nulls first,
          random()
      )::smallint as pick
    from cats c
    join public.questions q
      on q.category_id = c.id and q.is_active and q.is_sample = p_free
    left join public.seen_questions sq
      on sq.question_id = q.id and sq.user_id = v_user
  )
  select
    r.question_id,
    r.category_id,
    r.category_slug,
    r.category_name_ar,
    r.category_image_url,
    r.level,
    public.level_points(r.level),
    r.text_ar,
    r.answer_ar,
    r.image_url,
    r.answer_image_url,
    r.video_url,
    r.video_poster_url,
    r.answer_video_url,
    r.answer_video_poster_url,
    r.column_index,
    ((r.level - 1) * 2 + (r.pick - 1))::smallint as row_index,
    (r.seen_at is not null)                      as is_repeat
  from ranked r
  where r.pick <= 2
  order by r.column_index, r.level, r.pick;
end;
$$;

-- A replay deals the identical board again, through its own function. Left
-- out, a rematch of a video question would silently lose its clip — the one
-- place the omission would look like the video feature being broken rather
-- than absent.

drop function if exists public.board_from_ids(uuid[]);

create function public.board_from_ids(p_ids uuid[])
returns table (
  question_id             uuid,
  category_id             uuid,
  category_slug           text,
  category_name_ar        text,
  category_image_url      text,
  level                   smallint,
  points                  smallint,
  text_ar                 text,
  answer_ar               text,
  image_url               text,
  answer_image_url        text,
  video_url               text,
  video_poster_url        text,
  answer_video_url        text,
  answer_video_poster_url text,
  column_index            smallint,
  row_index               smallint,
  is_repeat               boolean
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    q.id,
    q.category_id,
    c.slug,
    c.name_ar,
    c.image_url,
    q.level,
    public.level_points(q.level),
    q.text_ar,
    q.answer_ar,
    q.image_url,
    q.answer_image_url,
    q.video_url,
    q.video_poster_url,
    q.answer_video_url,
    q.answer_video_poster_url,
    ((u.ord - 1) / 6)::smallint as column_index,
    ((u.ord - 1) % 6)::smallint as row_index,
    true                        as is_repeat
  from unnest(p_ids) with ordinality as u(qid, ord)
  join public.questions  q on q.id = u.qid
  join public.categories c on c.id = q.category_id
  order by u.ord;
$function$;

revoke all on function public.build_board(uuid[], boolean) from public, anon;
revoke all on function public.board_from_ids(uuid[])       from public, anon;
grant execute on function public.build_board(uuid[], boolean) to authenticated;
grant execute on function public.board_from_ids(uuid[])       to authenticated;

commit;

-- ── ٢) دلو التخزين وصلاحياته ──
-- The bucket the clips live in.
--
-- ── Public read, and why that is the right call ─────────────
--
-- A video URL is not a secret. The moment the board shows the clip, the
-- browser has been handed the address — signed URLs would move the secret
-- around rather than keep it, and they would break the thing that actually
-- matters: CACHING. Supabase bills cached egress at a third of uncached,
-- and the same question clip is watched by every room that is dealt it, so
-- the cache hit rate is the whole cost story. A signed URL is unique per
-- request and caches nothing.
--
-- ── What protects the bank instead ──────────────────────────
--
-- The FILE NAMES. `q-101.mp4` in a public bucket means anyone who finds one
-- can walk the whole library by counting. So the upload path names every
-- object after a random uuid and keeps the author's filename only in the
-- spreadsheet. Enumeration stops being arithmetic and starts being a
-- 128-bit guess.
--
-- Writes are admin-only regardless — the anon key can read and nothing
-- else.
--
-- Idempotent — safe to run more than once.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'question-media',
  'question-media',
  true,
  -- 25 MB. A properly compressed 5-15 second clip lands near 700 KB, so
  -- this is not a budget — it is a tripwire. Anything approaching it is a
  -- file nobody ran through the compression script, and catching that here
  -- beats discovering it on a hotel wifi in the middle of a game.
  26214400,
  array['video/mp4', 'video/webm', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── Who may do what ─────────────────────────────────────────

-- Anyone, signed in or not. The landing page and the free demo both show
-- media before an account exists.
drop policy if exists question_media_read on storage.objects;
create policy question_media_read on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'question-media');

-- Only an admin writes. is_admin() is the same gate the importer uses, so
-- there is one answer to "who may add questions" rather than two.
drop policy if exists question_media_insert on storage.objects;
create policy question_media_insert on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'question-media' and public.is_admin());

drop policy if exists question_media_update on storage.objects;
create policy question_media_update on storage.objects
  for update
  to authenticated
  using (bucket_id = 'question-media' and public.is_admin())
  with check (bucket_id = 'question-media' and public.is_admin());

drop policy if exists question_media_delete on storage.objects;
create policy question_media_delete on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'question-media' and public.is_admin());

commit;
