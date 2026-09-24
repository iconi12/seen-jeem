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
