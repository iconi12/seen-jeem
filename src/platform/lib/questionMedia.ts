import { getSupabase } from './supabase';
import type { ParsedQuestion } from '@games/seen-jeem/lib/questionCsv';

/**
 * Turning «q-101.mp4» in a spreadsheet into a URL in the database.
 *
 * ── Why a filename and not a URL ────────────────────────────
 *
 * Because the alternative is a three-step dance: upload the clips
 * somewhere, copy each resulting address, paste it into the right row. Nine
 * times out of ten that is where a mistake gets made, and the tenth time it
 * is simply not worth the effort and the question ships without its video.
 *
 * The author keeps the clips in the folder beside the spreadsheet — which
 * is where they already are — and hands the panel both. Everything below is
 * about making that work without surprises.
 *
 * ── The poster comes for free ───────────────────────────────
 *
 * No second column. A clip named `q-101.mp4` takes `q-101.jpg` as its
 * poster if such a file is in the folder, which is exactly what the
 * compression script emits. One rule, no bookkeeping, and an author who
 * does not care about posters never has to know they exist.
 */

export const MEDIA_BUCKET = 'question-media';

/** Named for the tripwire it is, not for a target: see the bucket's comment. */
export const MAX_CLIP_BYTES = 25 * 1024 * 1024;

/**
 * The size at which a clip stops being a question and starts being a
 * download. A compressed 5-15 second clip is under a megabyte; anything
 * past this has not been through the script, and saying so at upload time
 * is the only moment anybody can still fix it.
 */
export const LARGE_CLIP_BYTES = 3 * 1024 * 1024;

const POSTER_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'] as const;

function baseName(name: string): string {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  return slash === -1 ? name : name.slice(slash + 1);
}

function stem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? name : name.slice(0, dot);
}

function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * Index a folder by filename.
 *
 * A folder picker hands back paths like `videos/q-101.mp4`, and the
 * spreadsheet says `q-101.mp4`. Matching on the bare name is what lets the
 * author organise their own folder however they like. Lower-cased because
 * the sheet is typed by a person and the filesystem may or may not care.
 */
export function indexFiles(files: readonly File[]): Map<string, File> {
  const map = new Map<string, File>();
  for (const f of files) {
    const key = baseName(f.name).toLowerCase();
    // First wins — but `findDuplicates` below refuses the upload before it
    // can matter. Silently preferring either copy would put the WRONG clip
    // on a question, with nothing anywhere to say so.
    if (!map.has(key)) map.set(key, f);
  }
  return map;
}

/**
 * Two chosen files sharing one name.
 *
 * This is the failure a team creates and one person never does. Several
 * writers each produce clips, each starts counting at one, and two of them
 * arrive as `1.mp4`. The sheet asks for `1.mp4`, gets whichever landed
 * first, and ships a question whose clip belongs to a different question —
 * with no error, no warning, and nothing in the database that looks wrong.
 *
 * So it is reported and it BLOCKS. A missing file is obvious the first
 * time the question is played; a wrong one might never be noticed.
 */
export function findDuplicates(files: readonly File[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const f of files) {
    const key = baseName(f.name).toLowerCase();
    if (seen.has(key)) dup.add(baseName(f.name));
    else seen.add(key);
  }
  return [...dup];
}

export interface MediaCheck {
  /** Referenced by the sheet and present in the folder. */
  found: string[];
  /** Referenced and NOT present — the thing worth saying before the press. */
  missing: string[];
  /** Present and referenced, but far bigger than a compressed clip. */
  oversized: { name: string; bytes: number }[];
  /** Over the bucket's hard limit: these would be refused by the server. */
  rejected: { name: string; bytes: number }[];
  /**
   * Chosen files sharing a name — an upload that would pick one of them
   * arbitrarily. Blocks, because the result is a wrong clip rather than a
   * missing one.
   */
  duplicates: string[];
  /** Clips that will carry a poster, because a matching image was found. */
  withPoster: number;
  /** Total bytes about to be uploaded. */
  bytes: number;
}

/**
 * What WOULD happen, reported before anything is uploaded.
 *
 * Everything here is answerable without touching the network, and all of it
 * is unfixable afterwards: a missing clip becomes a video question with no
 * video, and a 40 MB file becomes a question nobody on a weak connection
 * can play.
 */
export function checkMedia(
  parsed: { mediaFiles: string[] },
  files: readonly File[],
): MediaCheck {
  const index = indexFiles(files);
  const check: MediaCheck = {
    found: [],
    missing: [],
    oversized: [],
    rejected: [],
    // Reported over the WHOLE selection, not just the referenced names: a
    // duplicate poster picks the wrong still just as silently.
    duplicates: findDuplicates(files),
    withPoster: 0,
    bytes: 0,
  };

  for (const wanted of parsed.mediaFiles) {
    const file = index.get(wanted.toLowerCase());
    if (!file) {
      check.missing.push(wanted);
      continue;
    }
    check.found.push(wanted);
    check.bytes += file.size;
    if (file.size > MAX_CLIP_BYTES) check.rejected.push({ name: wanted, bytes: file.size });
    else if (file.size > LARGE_CLIP_BYTES)
      check.oversized.push({ name: wanted, bytes: file.size });

    if (findPoster(index, wanted)) check.withPoster++;
  }

  return check;
}

function findPoster(index: Map<string, File>, clip: string): File | null {
  const base = stem(baseName(clip)).toLowerCase();
  for (const ext of POSTER_EXTENSIONS) {
    const hit = index.get(`${base}.${ext}`);
    if (hit) return hit;
  }
  return null;
}

/**
 * A storage path that cannot be walked.
 *
 * The bucket is public so the CDN can cache it, which means the only thing
 * standing between a curious visitor and the whole question bank is the
 * unguessability of the names. `q-101.mp4` is an invitation to count;
 * a uuid is not. The author's own filename stays in their spreadsheet,
 * where it is useful, and never reaches the server.
 */
function storagePath(slug: string, original: string): string {
  const ext = extension(original) || 'bin';
  return `${slug}/${crypto.randomUUID()}.${ext}`;
}

export interface UploadProgress {
  done: number;
  total: number;
  current: string;
}

/**
 * Uploads every clip the sheet refers to and rewrites the rows to point at
 * them.
 *
 * Returns NEW rows rather than mutating: a half-finished upload must not
 * leave the caller holding rows that are partly filenames and partly URLs,
 * because those are exactly the rows that import as broken questions.
 */
export async function uploadQuestionMedia(
  rows: readonly ParsedQuestion[],
  files: readonly File[],
  categorySlug: string,
  onProgress?: (p: UploadProgress) => void,
): Promise<ParsedQuestion[]> {
  const index = indexFiles(files);
  const wanted = [
    ...new Set(
      rows.flatMap((r) => [r.video_file, r.answer_video_file].filter(Boolean) as string[]),
    ),
  ];
  if (wanted.length === 0) return rows.map((r) => stripFileKeys(r));

  const client = getSupabase() as unknown as {
    storage: {
      from: (bucket: string) => {
        upload: (
          path: string,
          file: File,
          opts?: { cacheControl?: string; upsert?: boolean; contentType?: string },
        ) => PromiseLike<{ error: { message: string } | null }>;
        getPublicUrl: (path: string) => { data: { publicUrl: string } };
      };
    };
  };
  const bucket = client.storage.from(MEDIA_BUCKET);

  /** filename (lower-cased) → { url, posterUrl } */
  const resolved = new Map<string, { url: string; poster?: string }>();

  let done = 0;
  for (const name of wanted) {
    const file = index.get(name.toLowerCase());
    if (!file) {
      // checkMedia() has already reported this to the author; refusing here
      // rather than uploading a partial set means one press is either
      // entirely applied or entirely not.
      throw new Error(`الملف «${name}» مو موجود في المجلد اللي اخترته.`);
    }

    onProgress?.({ done, total: wanted.length, current: name });

    const path = storagePath(categorySlug, file.name);
    const { error } = await bucket.upload(path, file, {
      // A year, and immutable in effect: the path contains a uuid, so a
      // replaced clip is a NEW path and can never be served stale. This is
      // what makes the cached egress rate apply.
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type || undefined,
    });
    if (error) throw new Error(`تعذّر رفع «${name}»: ${error.message}`);

    const entry: { url: string; poster?: string } = {
      url: bucket.getPublicUrl(path).data.publicUrl,
    };

    const poster = findPoster(index, name);
    if (poster) {
      const pPath = storagePath(categorySlug, poster.name);
      const { error: pErr } = await bucket.upload(pPath, poster, {
        cacheControl: '31536000',
        upsert: false,
        contentType: poster.type || undefined,
      });
      // A missing poster is a slightly slower first frame, not a broken
      // question — it must never cost the clip that did upload.
      if (!pErr) entry.poster = bucket.getPublicUrl(pPath).data.publicUrl;
    }

    resolved.set(name.toLowerCase(), entry);
    done++;
    onProgress?.({ done, total: wanted.length, current: name });
  }

  return rows.map((r) => {
    const out = stripFileKeys(r);
    if (r.video_file) {
      const hit = resolved.get(r.video_file.toLowerCase());
      if (hit) {
        out.video_url = hit.url;
        if (hit.poster) out.video_poster_url = hit.poster;
      }
    }
    if (r.answer_video_file) {
      const hit = resolved.get(r.answer_video_file.toLowerCase());
      if (hit) {
        out.answer_video_url = hit.url;
        if (hit.poster) out.answer_video_poster_url = hit.poster;
      }
    }
    return out;
  });
}

/** The server has no use for a local filename and no column to put it in. */
function stripFileKeys(r: ParsedQuestion): ParsedQuestion & {
  video_poster_url?: string;
  answer_video_poster_url?: string;
} {
  const { video_file: _v, answer_video_file: _a, ...rest } = r;
  return { ...rest };
}

/**
 * Which of these URLs are files in OUR bucket, as bucket paths.
 *
 * A question's picture may be any https link — a file elsewhere is not
 * ours to delete — so only URLs under this project's public bucket prefix
 * are kept. Query strings are dropped and the path decoded, because the
 * Storage API takes the object name, not its URL.
 */
export function mediaPaths(urls: readonly string[], publicPrefix: string): string[] {
  const out = new Set<string>();
  for (const url of urls) {
    if (!url.startsWith(publicPrefix)) continue;
    const rest = url.slice(publicPrefix.length).split(/[?#]/)[0] ?? '';
    if (!rest) continue;
    try {
      out.add(decodeURIComponent(rest));
    } catch {
      out.add(rest);
    }
  }
  return [...out];
}

/**
 * Removes the bucket files behind deleted questions. Best-effort: the rows
 * are already gone by the time this runs, so a failure here only leaves an
 * unreferenced file behind, and is logged rather than thrown.
 */
export async function removeQuestionMedia(urls: readonly string[]): Promise<void> {
  if (urls.length === 0) return;
  const client = getSupabase() as unknown as {
    storage: {
      from: (bucket: string) => {
        remove: (paths: string[]) => PromiseLike<{ error: { message: string } | null }>;
        getPublicUrl: (path: string) => { data: { publicUrl: string } };
      };
    };
  };
  const bucket = client.storage.from(MEDIA_BUCKET);
  // The URL of an object named "x", minus the "x": exactly the prefix every
  // file uploaded by uploadQuestionMedia starts with.
  const probe = bucket.getPublicUrl('x').data.publicUrl;
  const paths = mediaPaths(urls, probe.slice(0, -1));

  // Storage takes at most 1000 names per call.
  for (let i = 0; i < paths.length; i += 1000) {
    try {
      const { error } = await bucket.remove(paths.slice(i, i + 1000));
      if (error) console.warn('removing question media failed', error.message);
    } catch (err: unknown) {
      console.warn('removing question media failed', err);
    }
  }
}

/** «١٫٤ ميجا» — sizes a person can argue with. */
export function humanBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} كيلو`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميجا`;
}
