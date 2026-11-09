import { getSupabase } from '@platform/lib/supabase';
import { MEDIA_BUCKET } from '@platform/lib/questionMedia';
import { LINES, type LineId } from './lines';
import type { Role } from '../types';

/**
 * The narrator's lines and the role cards, as set in the admin panel
 * (الألعاب ← مافيا). Anything not set falls back to the built-in text, no
 * recording, and the plain card — so the game works before a single file
 * is uploaded.
 */

export type CardKey = Role | 'back';

export interface MafiaAssets {
  lines: Partial<Record<LineId, { text: string | null; audio: string | null }>>;
  cards: Partial<Record<CardKey, string>>;
}

export const EMPTY_ASSETS: MafiaAssets = { lines: {}, cards: {} };

type Rpc = (
  name: string,
  params?: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

const rpc = async <T>(name: string, params?: Record<string, unknown>): Promise<T> => {
  const client = getSupabase() as unknown as { rpc: Rpc };
  const { data, error } = await client.rpc(name, params);
  if (error) throw new Error(error.message);
  return data as T;
};

/** Best effort: a database without mafia-assets-apply.sql reads as nothing set. */
export async function loadMafiaAssets(): Promise<MafiaAssets> {
  try {
    const rows =
      (await rpc<{ key: string; text_ar: string | null; url: string | null }[] | null>(
        'mafia_assets',
      )) ?? [];
    const out: MafiaAssets = { lines: {}, cards: {} };
    for (const r of rows) {
      const [kind, id] = r.key.split(':');
      if (kind === 'line' && id && id in LINES) {
        out.lines[id as LineId] = { text: r.text_ar, audio: r.url };
      } else if (kind === 'role' && id && r.url) {
        out.cards[id as CardKey] = r.url;
      }
    }
    return out;
  } catch (err) {
    console.warn('mafia_assets failed; using the built-in lines and cards', err);
    return EMPTY_ASSETS;
  }
}

/** A line's text and recording, with the built-in one where nothing is set. */
export function resolveLine(assets: MafiaAssets, id: LineId) {
  const set = assets.lines[id];
  return {
    text: set?.text || LINES[id].text,
    audio: set?.audio || LINES[id].audio,
  };
}

export function saveMafiaAsset(key: string, text: string | null, url: string | null) {
  return rpc<void>('admin_set_mafia_asset', { p_key: key, p_text: text, p_url: url });
}

/**
 * Uploads a picture or a recording to the public bucket and returns its URL.
 * A fresh path every time, so a replaced file is never served stale.
 */
export async function uploadMafiaFile(file: File, folder: 'cards' | 'lines'): Promise<string> {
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
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const id =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `mafia/${folder}/${id}.${ext}`;
  const { error } = await bucket.upload(path, file, {
    cacheControl: '31536000',
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) throw new Error(`تعذّر رفع «${file.name}»: ${error.message}`);
  return bucket.getPublicUrl(path).data.publicUrl;
}
