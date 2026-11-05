import { describe, expect, it } from 'vitest';
import { parseQuestionCsv } from '@games/seen-jeem/lib/questionCsv';
import {
  checkMedia,
  findDuplicates,
  indexFiles,
  humanBytes,
  LARGE_CLIP_BYTES,
  MAX_CLIP_BYTES,
  mediaPaths,
} from './questionMedia';

/** A File without a DOM: only `name` and `size` are ever read. */
function file(name: string, bytes = 1024): File {
  return { name, size: bytes, type: 'video/mp4' } as unknown as File;
}

const HEAD = 'question,answer,points,video,answer_video';

describe('the video column', () => {
  it('takes a bare filename, which is the whole point', () => {
    // Typing a URL per row is the step that does not get done. The author
    // writes what the file is called and the panel does the rest.
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,q-101.mp4,`);
    expect(r.rows[0]!.video_file).toBe('q-101.mp4');
    expect(r.rows[0]!.video_url).toBeUndefined();
    expect(r.issues).toHaveLength(0);
  });

  it('still takes a full URL, for a clip already hosted somewhere', () => {
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,https://cdn.test/a.mp4,`);
    expect(r.rows[0]!.video_url).toBe('https://cdn.test/a.mp4');
    expect(r.rows[0]!.video_file).toBeUndefined();
  });

  it('refuses http, because the browser will block it silently', () => {
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,http://cdn.test/a.mp4,`);
    expect(r.rows).toHaveLength(0);
    expect(r.issues[0]!.message).toMatch(/https/);
  });

  it('names a value that is neither, rather than dropping it', () => {
    // Silently ignoring it would import a video question with no video and
    // look like the feature being broken.
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,q-101,`);
    expect(r.rows).toHaveLength(0);
    expect(r.issues[0]!.message).toMatch(/q-101/);
  });

  it('refuses a path, because a folder layout means nothing to the picker', () => {
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,videos/q-101.mp4,`);
    expect(r.rows).toHaveLength(0);
  });

  it('reads the answer clip separately from the question clip', () => {
    const r = parseQuestionCsv(`${HEAD}\nس,ج,100,q-1.mp4,q-1-ans.mp4`);
    expect(r.rows[0]!.video_file).toBe('q-1.mp4');
    expect(r.rows[0]!.answer_video_file).toBe('q-1-ans.mp4');
  });

  it('leaves a file with no video column exactly as it was', () => {
    const r = parseQuestionCsv('question,answer,points\nس,ج,100');
    expect(r.rows).toHaveLength(1);
    expect(r.mediaFiles).toEqual([]);
    expect(r.issues).toHaveLength(0);
  });

  it('lists every clip once, however many rows share it', () => {
    // The same clip can legitimately answer two questions; uploading it
    // twice would pay for one file twice.
    const r = parseQuestionCsv(
      `${HEAD}\nس١,ج١,100,same.mp4,\nس٢,ج٢,300,same.mp4,\nس٣,ج٣,500,other.mp4,`,
    );
    expect(r.mediaFiles).toEqual(['same.mp4', 'other.mp4']);
  });
});

describe('indexFiles', () => {
  it('matches on the bare name, so the author can nest folders as they like', () => {
    const idx = indexFiles([file('clips/2026/q-101.mp4')]);
    expect(idx.get('q-101.mp4')).toBeTruthy();
  });

  it('ignores case, because a sheet is typed by a person', () => {
    const idx = indexFiles([file('Q-101.MP4')]);
    expect(idx.get('q-101.mp4')).toBeTruthy();
  });

  it('handles a Windows path separator', () => {
    const idx = indexFiles([file('clips\\q-101.mp4')]);
    expect(idx.get('q-101.mp4')).toBeTruthy();
  });
});

describe('checkMedia', () => {
  const parsed = { mediaFiles: ['a.mp4', 'b.mp4', 'gone.mp4'] };

  it('names what is missing — the thing that cannot be fixed afterwards', () => {
    const c = checkMedia(parsed, [file('a.mp4'), file('b.mp4')]);
    expect(c.missing).toEqual(['gone.mp4']);
    expect(c.found).toEqual(['a.mp4', 'b.mp4']);
  });

  it('adds up what is about to be uploaded', () => {
    const c = checkMedia(parsed, [file('a.mp4', 1000), file('b.mp4', 2000)]);
    expect(c.bytes).toBe(3000);
  });

  it('flags a clip nobody compressed, without blocking it', () => {
    const c = checkMedia(parsed, [file('a.mp4', LARGE_CLIP_BYTES + 1), file('b.mp4')]);
    expect(c.oversized.map((o) => o.name)).toEqual(['a.mp4']);
    expect(c.rejected).toHaveLength(0);
  });

  it('separates one the server would refuse — that one IS a wall', () => {
    // Pressing would upload most of the set and then fail, leaving a
    // half-populated category behind.
    const c = checkMedia(parsed, [file('a.mp4', MAX_CLIP_BYTES + 1), file('b.mp4')]);
    expect(c.rejected.map((r) => r.name)).toEqual(['a.mp4']);
    expect(c.oversized).toHaveLength(0);
  });

  it('counts the clips that will get a poster, by matching the stem', () => {
    // No poster column in the sheet: `q.mp4` takes `q.jpg` if it is there.
    const c = checkMedia({ mediaFiles: ['q.mp4'] }, [file('q.mp4'), file('q.jpg')]);
    expect(c.withPoster).toBe(1);
  });

  it('does not invent a poster from an unrelated image', () => {
    const c = checkMedia({ mediaFiles: ['q.mp4'] }, [file('q.mp4'), file('other.jpg')]);
    expect(c.withPoster).toBe(0);
  });

  it('refuses two files with one name — the team failure', () => {
    // Several writers, each numbering from one. The sheet asks for 1.mp4
    // and gets whichever landed first: a question carrying somebody else's
    // clip, with nothing anywhere that looks wrong.
    const c = checkMedia({ mediaFiles: ['1.mp4'] }, [
      file('saud/1.mp4'),
      file('nora/1.mp4'),
    ]);
    expect(c.duplicates).toEqual(['1.mp4']);
  });

  it('catches a duplicate POSTER too, not just a clip', () => {
    const c = checkMedia({ mediaFiles: ['a.mp4'] }, [
      file('a.mp4'),
      file('x/cover.jpg'),
      file('y/cover.jpg'),
    ]);
    expect(c.duplicates).toEqual(['cover.jpg']);
  });

  it('is silent when the sheet asks for nothing', () => {
    const c = checkMedia({ mediaFiles: [] }, []);
    expect(c.missing).toEqual([]);
    expect(c.bytes).toBe(0);
  });
});

describe('findDuplicates', () => {
  it('is empty on a clean selection', () => {
    expect(findDuplicates([file('a.mp4'), file('b.mp4')])).toEqual([]);
  });

  it('ignores case, because two writers on two systems is the whole point', () => {
    expect(findDuplicates([file('A.mp4'), file('a.mp4')])).toHaveLength(1);
  });

  it('names each clash once, however many copies there are', () => {
    expect(findDuplicates([file('x/1.mp4'), file('y/1.mp4'), file('z/1.mp4')])).toEqual([
      '1.mp4',
    ]);
  });

  it('does not confuse the same stem with different extensions', () => {
    // `q.mp4` and `q.jpg` are the clip and its poster, which is the
    // convention working exactly as intended.
    expect(findDuplicates([file('q.mp4'), file('q.jpg')])).toEqual([]);
  });
});

describe('humanBytes', () => {
  it('reads as a size a person can argue with', () => {
    expect(humanBytes(512)).toMatch(/بايت/);
    expect(humanBytes(2048)).toMatch(/كيلو/);
    expect(humanBytes(5 * 1024 * 1024)).toMatch(/ميجا/);
  });
});

describe('mediaPaths (cleaning up after a delete)', () => {
  const PREFIX = 'https://abc.supabase.co/storage/v1/object/public/question-media/';

  it('keeps only files in our bucket, as bucket paths', () => {
    expect(
      mediaPaths(
        [
          `${PREFIX}cars/1111.mp4`,
          `${PREFIX}cars/2222.jpg`,
          'https://raw.githubusercontent.com/someone/pics/main/a.jpg',
          'https://other.supabase.co/storage/v1/object/public/question-media/x.mp4',
        ],
        PREFIX,
      ),
    ).toEqual(['cars/1111.mp4', 'cars/2222.jpg']);
  });

  it('drops query strings, decodes names and removes repeats', () => {
    expect(
      mediaPaths(
        [`${PREFIX}%D8%B3/a.mp4?t=1`, `${PREFIX}%D8%B3/a.mp4`, `${PREFIX}b.jpg#x`],
        PREFIX,
      ),
    ).toEqual(['س/a.mp4', 'b.jpg']);
  });

  it('never returns the bucket root', () => {
    expect(mediaPaths([PREFIX, `${PREFIX}?x=1`], PREFIX)).toEqual([]);
  });
});
