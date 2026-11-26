import { getSupabase } from './supabase';

/**
 * Saves the signed-in account's mobile number and whether it agreed to
 * offers on it. `phone` is the stored form (+9665…, see lib/phone.ts);
 * blank removes the number. Goes through set_my_phone(): the columns are
 * read-only to the account.
 */
export async function saveMyPhone(phone: string, marketing: boolean): Promise<void> {
  const client = getSupabase() as unknown as {
    rpc: (
      name: string,
      params: Record<string, unknown>,
    ) => PromiseLike<{ error: { message: string } | null }>;
  };
  const { error } = await client.rpc('set_my_phone', {
    p_phone: phone,
    p_marketing: !!phone && marketing,
  });
  if (error) throw new Error(error.message);
}
