import type { APIRoute } from 'astro';
import { noStoreHeaders, sameOriginPost, winState } from '../../../../lib/win.ts';

export const prerender = false;
const headers = noStoreHeaders();
const reason = 'Promoter test entry (not eligible for draw)';

// The /api/win/admin namespace is protected by the signed admin session in middleware.
// Keep entries and the exclusion audit intact; never delete rows or release duplicate emails.
export const POST: APIRoute = async ({ request, locals }) => {
  if (!sameOriginPost(request)) return new Response('Forbidden', { status: 403, headers });
  const env = (locals as any).runtime?.env ?? {};
  if (winState(env).phase !== 'open') return new Response('Test removal is available during the open entry period. Use the documented exclusion process after entries close.', { status: 403, headers });
  try {
    const form = await request.formData();
    const id = form.get('entry_id');
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || form.get('confirmation') !== 'test-entry') {
      return new Response('A valid entry and test confirmation are required.', { status: 400, headers });
    }
    const db = env.WIN_DB;
    const existing = await db.prepare('SELECT id,status FROM win_entries WHERE id=?').bind(id).first();
    if (!existing?.id) return new Response('Entry not found.', { status: 404, headers });
    if (existing.status !== 'valid') return new Response('Selected entries cannot be removed as tests.', { status: 409, headers });
    const excluded = await db.prepare('SELECT entry_id FROM win_entry_exclusions WHERE entry_id=?').bind(id).first();
    if (excluded) return new Response('Entry already excluded.', { status: 409, headers });
    if (winState(env).phase !== 'open') return new Response('Entry period has ended.', { status: 403, headers });
    const stamp = new Date().toISOString();
    // Atomic audit pair; guard against simultaneous selection or duplicate exclusion.
    const results = await db.batch([
      db.prepare("INSERT INTO win_entry_exclusions (entry_id,excluded_at,reason) SELECT id,?,? FROM win_entries WHERE id=? AND status='valid' AND NOT EXISTS (SELECT 1 FROM win_entries WHERE status='winner')").bind(stamp,reason,id),
      db.prepare("INSERT INTO win_draw_events (id,entry_id,event_type,recorded_at,reason) SELECT ?,entry_id,'excluded',excluded_at,reason FROM win_entry_exclusions WHERE entry_id=? AND excluded_at=? AND reason=?").bind(crypto.randomUUID(),id,stamp,reason),
    ]);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      return new Response('No test entry was removed. Check the audit log.', { status: 409, headers });
    }
    return new Response(null,{status:303,headers:{...headers,Location:'/win/admin'}});
  } catch {
    return new Response('Could not safely record test removal. No permanent deletion was attempted.', { status: 503, headers });
  }
};
