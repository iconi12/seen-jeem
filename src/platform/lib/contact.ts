import { getSupabase } from './supabase';

/** «تواصل معنا» — sending a message from /contact. */

export type ContactTopic = 'game' | 'payment' | 'account' | 'suggestion' | 'other';

export const CONTACT_TOPICS: { value: ContactTopic; label: string }[] = [
  { value: 'game', label: 'سؤال عن لعبة' },
  { value: 'payment', label: 'الدفع والباقات' },
  { value: 'account', label: 'الحساب' },
  { value: 'suggestion', label: 'اقتراح' },
  { value: 'other', label: 'شي ثاني' },
];

export const TOPIC_AR: Record<ContactTopic, string> = Object.fromEntries(
  CONTACT_TOPICS.map((t) => [t.value, t.label]),
) as Record<ContactTopic, string>;

export const MESSAGE_MAX = 2000;

export class ContactError extends Error {
  readonly arabic: string;
  constructor(arabic: string) {
    super(arabic);
    this.arabic = arabic;
  }
}

/**
 * Sends a message. The sender's name and email are taken from their
 * account by the database, so this needs a signed-in player.
 */
export async function sendContactMessage(input: {
  topic: ContactTopic;
  message: string;
  /** The hidden field; empty for a person. */
  website: string;
}): Promise<void> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => PromiseLike<{ error: { message: string } | null }>;
  };
  const { error } = await client.rpc('send_contact_message', {
    p_topic: input.topic,
    p_message: input.message.trim(),
    p_website: input.website,
  });
  if (!error) return;
  const m = error.message;
  if (m.includes('too_many_messages')) {
    throw new ContactError('أرسلت رسائل كثيرة خلال ساعة. جرّب بعد شوي.');
  }
  if (m.includes('not_authenticated')) throw new ContactError('سجّل دخولك أولاً.');
  if (m.includes('bad_message')) throw new ContactError('اكتب رسالتك.');
  throw new ContactError('تعذّر إرسال الرسالة. حاول مرة ثانية.');
}
