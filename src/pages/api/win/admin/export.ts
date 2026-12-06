import type { APIRoute } from 'astro';
import { noStoreHeaders } from '../../../../lib/win.ts';
import { winAdAttribution } from '../../../../lib/win-ad-attribution.ts';
export const prerender = false;
function cell(value: unknown): string {
  let raw = String(value ?? '').replace(/\r\n?/g, '\n');
  // Block spreadsheet formula injection, even if a cell starts with whitespace.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(raw)) raw = "'" + raw;
  return '"' + raw.replace(/"/g, '""') + '"';
}
export const GET: APIRoute = async ({ locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  if (!env.WIN_DB?.prepare) return new Response('Database unavailable', { status: 503, headers: noStoreHeaders() });
  try {
    const rows = await env.WIN_DB.prepare('SELECT e.id, e.created_at, e.full_name, e.email, e.phone, e.suburb, e.property_role, e.service_type, e.work_details, e.marketing_opt_in, e.status, e.selected_at FROM win_entries e WHERE NOT EXISTS (SELECT 1 FROM win_entry_exclusions x WHERE x.entry_id=e.id) ORDER BY e.created_at ASC').all();
    // Preserve the original export even if the optional Meta ledger is absent.
    let forms = new Map<string,string>();
    let ledgerReady = false;
    try {
      const meta = await env.WIN_DB.prepare("SELECT entry_id,form_id FROM win_meta_leads WHERE status='accepted'").all();
      forms = new Map((meta.results||[]).map((r:any)=>[String(r.entry_id),String(r.form_id)]));
      ledgerReady = true;
    } catch {}
    const enriched = (rows.results||[]).map((r:any)=>{
      const form = forms.get(r.id)||'';
      const v3 = Boolean(form&&form===String(env.WIN_META_SHEETS_V3_FORM_ID||''));
      const ad = winAdAttribution(form, r.created_at, env, ledgerReady);
      return {...r,work_details:v3?'':r.work_details,source:!ledgerReady?'Source not verified':form?'Facebook Instant Form':'ANDRO website',form_id:form,construction_work:v3?r.service_type:'',future_project_12_months:v3?r.work_details:'',form_version:ad.formVersion,advert_period_id:ad.key,advert_period:ad.label,advert_attribution_basis:ad.basis};
    });
    const cols = ['id','created_at','full_name','email','phone','suburb','property_role','service_type','work_details','marketing_opt_in','status','selected_at','source','form_id','construction_work','future_project_12_months','form_version','advert_period_id','advert_period','advert_attribution_basis'];
    const csv = '\uFEFF' + [cols.map(cell).join(','), ...enriched.map((row: any) => cols.map(k => cell(row[k])).join(','))].join('\r\n');
    return new Response(csv, { headers: { ...noStoreHeaders(), 'Content-Type':'text/csv; charset=utf-8', 'Content-Disposition':'attachment; filename="andro-win-entries.csv"' } });
  } catch { return new Response('Database query failed', { status: 503, headers: noStoreHeaders() }); }
};