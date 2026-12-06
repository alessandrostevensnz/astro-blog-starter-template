/** Private reporting only. Form IDs are recorded; Meta advert IDs are not.
 * Reference time is the owner's reported update, not verified Meta delivery time.
 * Never use advert attribution to determine consent or draw eligibility.
 */
export const WIN_AD_CHANGE_REFERENCE = '2026-12-06T16:13:00+13:00';
export const WIN_AD_PERIODS = [
  {key:'FB-01',label:'Original advert period (pre-V3)'},
  {key:'FB-02',label:'Earlier Construction V3 advert period'},
  {key:'FB-03',label:'New renovation advert period'},
  {key:'WEB',label:'ANDRO website'},
  {key:'FB-V3-UNKNOWN',label:'Construction V3 — period unknown'},
  {key:'FB-OTHER',label:'Other Facebook form'},
  {key:'UNKNOWN',label:'Source not verified'},
] as const;
export function winAdAttribution(formId: unknown, submittedAt: unknown, env: Record<string, any>, ledgerReady = true) {
  const form = String(formId || '');
  const isForm = (configured: unknown) => Boolean(form && configured && form === String(configured));
  if (!ledgerReady) return {...WIN_AD_PERIODS[6],formVersion:'Unavailable',basis:'Facebook ledger unavailable'};
  if (!form) return {...WIN_AD_PERIODS[3],formVersion:'Website',basis:'No accepted Facebook lead record'};
  if (isForm(env.WIN_META_FORM_ID)) return {...WIN_AD_PERIODS[0],formVersion:'Original Facebook form',basis:'Form ID only; advert not verified'};
  if (isForm(env.WIN_META_SHEETS_V2_FORM_ID)) return {...WIN_AD_PERIODS[0],formVersion:'Facebook V2',basis:'Form ID only; advert not verified'};
  if (isForm(env.WIN_META_SHEETS_V3_FORM_ID)) {
    const stamp = typeof submittedAt === 'string' ? Date.parse(submittedAt) : NaN;
    const cutoff = Date.parse(String(env.WIN_AD_CHANGE_AT || WIN_AD_CHANGE_REFERENCE));
    if (!Number.isFinite(stamp) || !Number.isFinite(cutoff)) return {...WIN_AD_PERIODS[4],formVersion:'Construction V3',basis:'Form ID only; submission time or reference unavailable'};
    return {...WIN_AD_PERIODS[stamp >= cutoff ? 2 : 1],formVersion:'Construction V3',basis:'Estimated from form ID and submission time; not Meta advert ID'};
  }
  return {...WIN_AD_PERIODS[5],formVersion:'Unrecognised Facebook form',basis:'Form ID only; advert not verified'};
}
