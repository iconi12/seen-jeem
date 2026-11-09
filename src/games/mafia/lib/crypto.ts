import type { Box } from '../types';

/**
 * Keeping each phone's role to that phone.
 *
 * The room is a broadcast channel: every message reaches every device. So a
 * role sent in the clear could be read off any phone with the browser's
 * developer tools. Instead, each phone and the main screen agree a key
 * (ECDH P-256 → AES-GCM), and everything private travels sealed with it:
 * the role and the choices going down, the mafia's pick and every vote
 * coming back.
 *
 * Web Crypto only exists on HTTPS (and localhost). On a plain-HTTP address
 * — a phone opening the dev server by its LAN IP — there is no
 * `crypto.subtle`, and the room falls back to plain messages rather than
 * not working at all.
 */

const subtle = (): SubtleCrypto | null =>
  typeof crypto !== 'undefined' && crypto.subtle ? crypto.subtle : null;

export const canEncrypt = () => subtle() !== null;

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

export interface KeyPairJwk {
  pub: JsonWebKey;
  priv: JsonWebKey;
}

export async function newKeyPair(): Promise<KeyPairJwk | null> {
  const s = subtle();
  if (!s) return null;
  try {
    const kp = await s.generateKey(ECDH, true, ['deriveKey']);
    return {
      pub: await s.exportKey('jwk', kp.publicKey),
      priv: await s.exportKey('jwk', kp.privateKey),
    };
  } catch {
    return null;
  }
}

/** The shared key between my private key and their public key. */
export async function sharedKey(
  myPriv: JsonWebKey,
  theirPub: JsonWebKey,
): Promise<CryptoKey | null> {
  const s = subtle();
  if (!s) return null;
  try {
    const priv = await s.importKey('jwk', myPriv, ECDH, false, ['deriveKey']);
    const pub = await s.importKey('jwk', theirPub, ECDH, false, []);
    return await s.deriveKey(
      { name: 'ECDH', public: pub },
      priv,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

const toB64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Seals a value for one device; with no key, sends it in the clear. */
export async function seal(key: CryptoKey | null, value: unknown): Promise<Box> {
  const s = subtle();
  if (!key || !s) return { plain: value };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await s.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return { iv: toB64(iv), data: toB64(data) };
}

/**
 * Opens a box. A sealed box needs the key; a plain box is only accepted
 * when no key is expected (`key` null), so a forged plain message cannot
 * stand in for a phone that has one.
 */
export async function open<T>(key: CryptoKey | null, box: Box): Promise<T | null> {
  if ('plain' in box) return key ? null : (box.plain as T);
  const s = subtle();
  if (!key || !s) return null;
  try {
    const out = await s.decrypt(
      { name: 'AES-GCM', iv: fromB64(box.iv) },
      key,
      fromB64(box.data),
    );
    return JSON.parse(new TextDecoder().decode(out)) as T;
  } catch {
    return null;
  }
}
