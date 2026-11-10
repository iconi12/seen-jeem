import { afterEach, describe, expect, it } from 'vitest';
import { mediaSource } from './media';
import { mediaUrl, originalImage, smallImage } from '../platform/lib/images';

const SHA = '5b685da9f9b82ce3afaac63220b48b7cdddc2e0f';
const GH = 'https://raw.githubusercontent.com/iconi12/quest-media/';

describe('the /media route', () => {
  it('maps a picture to the same file in the repository', () => {
    const s = mediaSource(`/media/${SHA}/sectionpic/01%20-%20x.png`);
    expect(s?.upstream).toBe(`${GH}${SHA}/sectionpic/01%20-%20x.png`);
    expect(s?.api).toBe(
      `https://api.github.com/repos/iconi12/quest-media/contents/sectionpic/01%20-%20x.png?ref=${SHA}`,
    );
    expect(s?.contentType).toBe('image/png');
  });

  it('keeps a commit’s picture for a year, a branch’s for an hour', () => {
    expect(mediaSource(`/media/${SHA}/a/b.jpg`)?.immutable).toBe(true);
    expect(mediaSource('/media/main/bb/x.jpg')?.immutable).toBe(false);
  });

  it('serves pictures only — never other files in the repository', () => {
    for (const p of ['/media/main/questions.csv', '/media/main/README.md', '/media/main/a.json',
                     '/media/main/noext', '/media/main/x.svg']) {
      expect(mediaSource(p)).toBeNull();
    }
  });

  it('refuses paths that try to climb out', () => {
    for (const p of ['/media/main/../secret.png', '/media/main/%2e%2e/secret.png',
                     '/media/main//x.png', '/media/x.png', '/media/']) {
      expect(mediaSource(p)).toBeNull();
    }
  });
});

describe('picture addresses in the browser', () => {
  const g = globalThis as unknown as { window?: unknown };
  const at = (hostname: string) => {
    g.window = { location: { hostname } };
  };
  afterEach(() => {
    delete g.window;
  });

  it('go through /media on ftnah.com', () => {
    at('ftnah.com');
    expect(mediaUrl(`${GH}main/bb/x.jpg`)).toBe('/media/main/bb/x.jpg');
    expect(smallImage(`${GH}${SHA}/sectionpic/a.png`)).toBe(
      `/cdn-cgi/image/width=640,fit=scale-down,format=auto/media/${SHA}/sectionpic/a.png`,
    );
  });

  it('fall back from a failed resize to the /media original', () => {
    at('ftnah.com');
    const small = smallImage(`${GH}${SHA}/sectionpic/a.png`) as string;
    expect(originalImage(small)).toBe(`/media/${SHA}/sectionpic/a.png`);
  });

  it('are left alone anywhere else, and for other hosts', () => {
    at('localhost');
    expect(mediaUrl(`${GH}main/bb/x.jpg`)).toBe(`${GH}main/bb/x.jpg`);
    at('ftnah.com');
    expect(mediaUrl('https://upload.wikimedia.org/x.png')).toBe('https://upload.wikimedia.org/x.png');
    expect(mediaUrl(null)).toBeNull();
  });
});
