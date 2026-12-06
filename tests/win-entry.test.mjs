import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { winState, winAuditReady, winEntryWasCreated, validateWinEntry, sameOriginPost, randomOffset } from '../src/lib/win.ts';

const env = {
  WIN_ENTRIES_ENABLED: 'true',
  WIN_BUSINESS_POSTAL_ADDRESS: 'Unit 3, 123 Example Road, Auckland, New Zealand',
  WIN_OPEN_AT: '2026-11-24T17:50:00+13:00',
  WIN_CLOSE_AT: '2026-12-25T00:00:00+13:00',
  WIN_DRAW_AT: '2026-12-25T12:00:00+13:00',
  WIN_TURNSTILE_SITE_KEY: 'example-test-site-key',
  WIN_TURNSTILE_SECRET_KEY: 'example-test-secret-key',
  WIN_DB: { prepare() {} },
  REPORT_PASSWORD: 'long-example-admin-password',
  REPORT_SESSION_SECRET: 'example-session-secret-with-32-characters-minimum',
};
function entry(overrides={}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    full_name: 'Jane Test',
    email: 'Jane@example.nz',
    phone: '021 123 4567',
    suburb: 'Takapuna',
    property_role: 'Owner',
    service_type: 'Handyman work',
    work_details: 'Please help repair our fence gate and paint the porch.',
    age: 'yes',
    authority: 'yes',
    terms: 'yes',
    ...overrides
  })) form.set(key, value);
  return form;
}

test('successful entry message confirms receipt without suggesting only the winner is contacted', () => {
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  assert.ok(page.includes("Thanks for entering! Your submission has been received."));
  assert.ok(!page.includes('Only the selected winner will be contacted.'));
});

test('giveaway form has no repeated prize and Christmas Eve summary above the fields', () => {
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  assert.ok(page.includes('class="win-key-conditions"'), 'Keep the prize-conditions notice');
  assert.ok(page.includes('class="win-holiday-schedule"'), 'Keep the Christmas Eve and Christmas Day dates');
  assert.ok(page.includes('<form id="win-entry"'), 'Keep the signup form');
  assert.ok(!page.includes('class="win-panel-copy"'), 'Remove the repeated introductory paragraph');
  assert.ok(!page.includes('.win-panel-copy{'), 'Remove unused styling');
});

test('competition remains closed when unconfigured', () => {
  assert.equal(winState({}, Date.now()).phase, 'setup');
  assert.equal(winState({ ...env, WIN_ENTRIES_ENABLED: 'false' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_ENTRIES_ENABLED: undefined }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_BUSINESS_POSTAL_ADDRESS: 'pending' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_BUSINESS_POSTAL_ADDRESS: '' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_TURNSTILE_SECRET_KEY: '' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_DB: undefined }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_OPEN_AT:'2026-11-20T09:00:00' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_OPEN_AT: env.WIN_CLOSE_AT }).phase, 'setup');
});
test('competition respects New Zealand offset and UTC date bounds', () => {
  assert.equal(winState(env, Date.parse('2026-11-19T19:59:00Z')).phase, 'upcoming');
  assert.equal(winState(env, Date.parse(env.WIN_OPEN_AT)).phase, 'open');
  assert.equal(winState(env, Date.parse(env.WIN_CLOSE_AT)).phase, 'closed');
});
test('free-entry giveaway requires a precise published opening and fails closed for launch or pending', () => {
  assert.equal(winState({ ...env, WIN_OPEN_AT: 'pending' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_OPEN_AT: 'launch' }).phase, 'setup');
  assert.equal(winState({ ...env, WIN_OPEN_AT: '2026-11-27T09:00:00+13:00' },
    Date.parse('2026-11-27T08:59:59+13:00')).phase, 'upcoming');
  assert.equal(winState({ ...env, WIN_OPEN_AT: '2026-11-27T09:00:00+13:00' },
    Date.parse('2026-11-27T09:00:00+13:00')).phase, 'open');
  assert.equal(winState(env, Date.parse('2026-12-24T23:59:58+13:00')).phase, 'open');
  assert.equal(winState(env, Date.parse('2026-12-24T23:59:59+13:00')).phase, 'open');
  assert.equal(winState(env, Date.parse('2026-12-25T12:00:00+13:00')).phase, 'closed');
});

test('Christmas dates are advertised even before launch and the draw stays manual', () => {
  const publicPage = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  const adminPage = readFileSync(new URL('../src/pages/win/admin/index.astro', import.meta.url), 'utf8');
  assert.ok(publicPage.includes('Entries close on Christmas Eve:'));
  assert.ok(publicPage.includes('midnight at the end of Christmas Eve'));
  assert.ok(publicPage.includes('closeLabel'));
  assert.ok(publicPage.includes('promoterAddress'));
  assert.ok(publicPage.includes('correspondence address'));
  assert.ok(publicPage.includes('Christmas Day winner draw:'));
  assert.ok(publicPage.includes('campaign.openAt ?? configuredDate(env.WIN_OPEN_AT)'));
  assert.ok(publicPage.includes('campaign.closeAt ?? configuredDate(env.WIN_CLOSE_AT)'));
  assert.ok(publicPage.includes('campaign.drawAt ?? configuredDate(env.WIN_DRAW_AT)'));
  assert.ok(adminPage.includes('Christmas Day winner draw:'));
  assert.ok(adminPage.includes('The draw is manual'));
  assert.ok(adminPage.includes("const canReview = campaign.phase === 'closed'"));
  assert.ok(adminPage.includes('Draw winner'));
});

test('legal terms and random selection are independently reviewable before launch', () => {
  const legal = JSON.parse(readFileSync(new URL('../content/pages/win.json', import.meta.url), 'utf8'));
  const entryHandler = readFileSync(new URL('../src/pages/api/win/entry.ts', import.meta.url), 'utf8');
  const draw = readFileSync(new URL('../src/pages/api/win/admin/draw.ts', import.meta.url), 'utf8');
  const exclude = readFileSync(new URL('../src/pages/api/win/admin/exclude.ts', import.meta.url), 'utf8');
  const schema = readFileSync(new URL('../migrations/0002_win_draw_audit.sql', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../src/pages/win/admin/index.astro', import.meta.url), 'utf8');

  assert.match(legal.eligibility, /mainland Auckland Council region/);
  assert.match(legal.prizeTerms, /up to eight hours of on-site labour/);
  assert.match(legal.prizeTerms, /Materials and consumables/);
  assert.match(legal.howToEnter, /NOT required/);
  assert.match(legal.socialMedia, /release Facebook and Instagram/);
  assert.match(legal.privacy, /30 June 2027/);
  assert.match(legal.privacy, /business correspondence address is provided in the promoter details/);
  assert.match(entryHandler, /Re-check immediately before writing/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS win_entry_exclusions/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS win_draw_events/);
  assert.match(draw, /win_entry_exclusions/);
  assert.match(draw, /win_draw_events/);
  assert.match(draw, /db\.batch\(/);
  assert.match(exclude, /allowedReasons/);
  assert.match(exclude, /db\.batch\(/);
  assert.match(dashboard, /migration 0002/);
  assert.match(dashboard, /PROVISIONALLY SELECTED ENTRANT/);
});

test('the advanced opening is 5:50 pm Auckland time and the end-of-Christmas-Eve cutoff is exclusive', () => {
  assert.equal(winState(env, Date.parse('2026-11-24T17:49:59+13:00')).phase, 'upcoming');
  assert.equal(winState(env, Date.parse('2026-11-24T17:50:00+13:00')).phase, 'open');
  assert.equal(winState(env, Date.parse('2026-12-24T23:59:59+13:00')).phase, 'open');
  assert.equal(winState(env, Date.parse('2026-12-25T00:00:00+13:00')).phase, 'closed');
});

test('draw-audit schema readiness prevents collecting entries into an unprepared database', async () => {
  const queried = [];
  const prepared = { WIN_DB: { prepare(statement) {
    queried.push(statement);
    return { all: async () => ({results: []}) };
  } } };
  assert.equal(await winAuditReady(prepared), true);
  assert.equal(queried.length, 3);
  assert.ok(queried.some(sql => sql.includes('win_entries')));
  assert.ok(queried.some(sql => sql.includes('win_draw_events')));
  assert.ok(queried.some(sql => sql.includes('win_entry_exclusions')));
  assert.equal(await winAuditReady({ WIN_DB: { prepare() { throw Error('no such table'); } } }), false);
  assert.equal(await winAuditReady({ WIN_DB: undefined }), false);
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  const endpoint = readFileSync(new URL('../src/pages/api/win/entry.ts', import.meta.url), 'utf8');
  assert.ok(page.includes('await winAuditReady(env)'), 'the public form must stay hidden until migration 0002 is installed');
  assert.ok(endpoint.includes('await winAuditReady(env)'), 'the server must refuse writes without migration 0002');
});

test('admin can prepare D1 audit tables without user-controlled SQL or deleting entries', () => {
  const setup = readFileSync(new URL('../src/pages/api/win/admin/setup.ts', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../src/pages/win/admin/index.astro', import.meta.url), 'utf8');
  assert.match(setup, /sameOriginPost\(request\)/);
  assert.match(setup, /db\.batch\(\[/);
  assert.match(setup, /CREATE TABLE IF NOT EXISTS win_entry_exclusions/);
  assert.match(setup, /CREATE TABLE IF NOT EXISTS win_draw_events/);
  assert.match(setup, /await winAuditReady\(env\)/);
  assert.ok(!/\b(?:DROP|DELETE|TRUNCATE)\s+(?:TABLE|FROM)\b/i.test(setup), 'Setup must not remove existing records');
  assert.ok(dashboard.includes('action="/api/win/admin/setup"'));
  assert.ok(dashboard.includes('Prepare draw database'));
  assert.ok(dashboard.includes("!auditReady && typeof env.WIN_DB?.prepare === 'function'"));
});

test('confirmation is shown only for a newly saved D1 giveaway entry', () => {
  assert.equal(winEntryWasCreated({ success: true, meta: { changes: 1 } }), true);
  assert.equal(winEntryWasCreated({ success: true, meta: { changes: 0 } }), false, 'Ignored duplicate must not claim new receipt');
  assert.equal(winEntryWasCreated({ success: false, meta: { changes: 1 } }), false);
  assert.equal(winEntryWasCreated({ success: true }), false, 'Missing write acknowledgement is not a successful save');
  assert.equal(winEntryWasCreated(undefined), false);
  const endpoint = readFileSync(new URL('../src/pages/api/win/entry.ts', import.meta.url), 'utf8');
  assert.ok(endpoint.includes('if (winEntryWasCreated(inserted)) return json({ success: true, entrySaved: true });'));
  assert.ok(endpoint.includes("if (form.get('website')) return json({ success: true });"), 'Honeypot must not report an actual saved entry');
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  assert.ok(page.includes("if (data.success === true && data.entrySaved === true) document.dispatchEvent(new Event('andro:win-entry-saved'));"));
  assert.ok(endpoint.includes('inserted?.meta?.changes === 0'));
  assert.ok(endpoint.includes(' }, 409);'), 'Ignored inserts must return a non-success response');
  assert.ok(endpoint.includes(' }, 503);'), 'Unconfirmed inserts must fail closed');
  assert.ok(!endpoint.includes('    await env.WIN_DB.prepare(\n      \'INSERT OR IGNORE'), 'Do not ignore D1 insert metadata');
});

test('promoter test entries can be excluded with a recorded reason after entries close', () => {
  const endpoint = readFileSync(new URL('../src/pages/api/win/admin/exclude.ts', import.meta.url), 'utf8');
  const dashboard = readFileSync(new URL('../src/pages/win/admin/index.astro', import.meta.url), 'utf8');
  assert.ok(endpoint.includes("'ANDRO promoter, employee or immediate family'"));
  assert.equal(dashboard.split('<option>ANDRO promoter, employee or immediate family</option>').length - 1, 2);
  assert.ok(endpoint.includes("winState(env)"), 'The exclusion must remain restricted to the post-close period');
  assert.ok(endpoint.includes("win_draw_events"), 'Keep an auditable exclusion history');
});

test('valid input normalizes email and does not assume marketing permission', () => {
  const result = validateWinEntry(entry());
  assert.equal(result.error, undefined);
  assert.equal(result.entry.email, 'jane@example.nz');
  assert.equal(result.entry.marketing_opt_in, 0);
  assert.equal(validateWinEntry(entry({ marketing:'yes' })).entry.marketing_opt_in, 1);
});
test('work description box remains visible but is optional, while phone remains required', () => {
  const empty = validateWinEntry(entry({ work_details: '' }));
  const missingForm = entry();
  missingForm.delete('work_details');
  const missing = validateWinEntry(missingForm);
  assert.equal(empty.error, undefined);
  assert.equal(empty.entry.work_details, '', 'Store an empty string for the existing NOT NULL D1 column');
  assert.equal(missing.error, undefined);
  assert.equal(missing.entry.work_details, '');
  assert.equal(validateWinEntry(entry({ work_details: 'a' })).error, undefined);
  assert.ok(validateWinEntry(entry({ work_details: 'x'.repeat(1201) })).error);
  assert.ok(validateWinEntry(entry({ phone: '' })).error, 'Phone remains required as before');
  assert.ok(validateWinEntry(entry({ phone: 'invalid' })).error);
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  assert.ok(page.includes('Tell us what needs doing (optional)'), 'Description box must remain visible');
  assert.ok(page.includes('name="work_details"'), 'Description box must not be removed');
  assert.ok(!/name="work_details"[^>]*required/.test(page), 'Description must not be required');
  assert.ok(/name="phone"[^>]*required/.test(page), 'Phone must remain required');
  const legal = JSON.parse(readFileSync(new URL('../content/pages/win.json', import.meta.url), 'utf8'));
  assert.match(legal.privacy, /work description is not required/);
  assert.match(legal.howToEnter, /entirely optional/);
});

test('rejects missing consent, invalid data, and unapproved property role', () => {
  for (const fields of [
    { terms: 'no' }, { age: '' }, { authority: 'no' },
    { phone:'not a phone' }, { email:'bad@' },
    { work_details: 'x'.repeat(1201) }, { property_role: 'Tenant' }
  ]) assert.ok(validateWinEntry(entry(fields)).error, JSON.stringify(fields));
});
test('cross-origin writes fail origin guard', () => {
  assert.equal(sameOriginPost(new Request('https://andro.co.nz/api/win/entry', {
    method:'POST',headers:{Origin:'https://andro.co.nz'}
  })), true);
  assert.equal(sameOriginPost(new Request('https://andro.co.nz/api/win/entry', {
    method:'POST',headers:{Origin:'https://other.example'}
  })), false);
});
test('winner draw samples within valid bounds', () => {
  for (const count of [1,2,3,10,65537]) {
    const values = new Set();
    for (let i=0;i<100;i++) {
      const value = randomOffset(count);
      assert.ok(value >= 0 && value < count);
      values.add(value);
    }
    if (count===1) assert.deepEqual([...values],[0]);
    else assert.ok(values.size > 1);
  }
  assert.throws(() => randomOffset(0));
});

test('Cloudflare config contains the intended ANDRO D1 binding', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8'));
  const win = config.d1_databases?.find(item => item.binding === 'WIN_DB');
  assert.ok(win, 'WIN_DB must be bound before deployment');
  assert.equal(win.database_name, 'andro-win');
  assert.match(win.database_id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  assert.equal(config.vars?.WIN_TURNSTILE_SITE_KEY, '0x4AAAAAAGBnK_eVlihsb2dT');
  assert.equal(config.vars?.WIN_ENTRIES_ENABLED, 'true', 'approved opening still gated by the clock and D1 audit tables');
  assert.equal(config.vars?.WIN_OPEN_AT, '2026-11-24T17:50:00+13:00');
  assert.equal(config.vars?.WIN_BUSINESS_POSTAL_ADDRESS, '23 Hampton Drive, St Heliers, Auckland, New Zealand');
  assert.equal(config.vars?.WIN_CLOSE_AT, '2026-12-25T00:00:00+13:00');
  assert.equal(config.vars?.WIN_DRAW_AT, '2026-12-25T12:00:00+13:00');
  assert.ok(!Object.keys(config.vars ?? {}).some(key => /turnstile_secret|report_password/i.test(key)), 'private secrets must not be committed to wrangler vars');
  assert.ok(!Object.keys(config).some(key => /turnstile_secret|report_password/i.test(key)), 'secrets must not be committed to wrangler.json');
});

test('Google Ads reports only saved giveaway events with advertising permission', () => {
  const component = readFileSync(new URL('../src/components/GoogleAdsConsent.astro', import.meta.url), 'utf8');
  const source = component.match(/<script is:inline>([\s\S]*?)<\/script>/)[1];
  const setup = (permission, pathname='/win', gpc=false, dnt='0') => {
    const events = new Map();
    const storage = new Map(permission ? [['andro_ads_measurement_v1', permission]] : []);
    const scripts = [];
    const location = { pathname, search:'', hostname:'andro.co.nz' };
    const document = {
      readyState:'loading', cookie:'',
      createElement: () => ({}),
      head:{ appendChild: script => scripts.push(script) },
      addEventListener: (name, cb) => events.set(name, cb),
    };
    const window = { addEventListener() {}, doNotTrack:dnt };
    window.top = window;
    runInNewContext(source, { window, document, location, URLSearchParams,
      navigator:{globalPrivacyControl:gpc, doNotTrack:dnt},
      localStorage:{getItem:key=>storage.get(key)??null, setItem:(key,value)=>storage.set(key,value)} });
    const conversions = () => Array.from(window.dataLayer || []).filter(a=>a[0]==='event' && a[1]==='conversion');
    return {window, events, scripts, conversions, storage, save:()=>events.get('andro:win-entry-saved')?.()};
  };
  const allowed = setup('granted');
  assert.equal(allowed.scripts.length, 1);
  assert.equal(allowed.conversions().length, 0, 'No conversion on page load');
  allowed.save();
  assert.equal(allowed.conversions().length, 1);
  assert.equal(allowed.conversions()[0][2].send_to, 'AW-18498787519/l-3yCLzxysIdEL-x9PRE');
  assert.deepEqual(Object.keys(allowed.conversions()[0][2]), ['send_to'], 'Never include contact or form information');
  allowed.storage.set('andro_ads_measurement_v1','denied');
  allowed.save();
  assert.equal(allowed.conversions().length, 1, 'Revocation blocks further events');
  for (const blocked of [setup('denied'), setup(null), setup('granted','/win',true), setup('granted','/win',false,'1')]) {
    blocked.save();
    assert.equal(blocked.scripts.length, 0);
    assert.equal(blocked.conversions().length, 0);
  }
  const homepage = setup('granted','/');
  homepage.save();
  assert.equal(homepage.conversions().length, 0);
});

test('open-period test removal is audited, preserves other entries, and excludes the test from CSV', async () => {
  const { POST } = await import('../src/pages/api/win/admin/remove-test.ts');
  const { GET } = await import('../src/pages/api/win/admin/export.ts');
  const { DatabaseSync } = await import('node:sqlite');
  const { randomUUID } = await import('node:crypto');
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('PRAGMA foreign_keys=ON');
    for (const name of ['0001_win_entries.sql','0002_win_draw_audit.sql','0003_win_meta_leads.sql']) {
      sqlite.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
    }
    const db = {
      prepare(sql) {
        let args = [];
        const stmt = sqlite.prepare(sql);
        return {
          bind(...values) {args=values;return this;},
          async first(){return stmt.get(...args)??null;},
          async all(){return {success:true,results:stmt.all(...args)};},
          async run(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}};}
        };
      },
      async batch(statements){
        sqlite.exec('BEGIN');
        try{
          const results=[];
          for(const statement of statements) results.push(await statement.run());
          sqlite.exec('COMMIT');return results;
        }catch(e){sqlite.exec('ROLLBACK');throw e;}
      }
    };
    const now = Date.now();
    const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const runtime = {...env,WIN_DB:db,WIN_OPEN_AT:iso(now-60000),WIN_CLOSE_AT:iso(now+60000),WIN_DRAW_AT:iso(now+120000)};
    const insert = sqlite.prepare("INSERT INTO win_entries (id,created_at,full_name,email,phone,suburb,property_role,service_type,work_details,marketing_opt_in) VALUES (?,?,?,?,?,?,?,?,?,1)");
    const testId=randomUUID(), realId=randomUUID();
    insert.run(testId,new Date(now).toISOString(),'Promoter Test','test@example.nz','0211234567','Auckland','Owner','Handyman work','');
    insert.run(realId,new Date(now).toISOString(),'Genuine Entrant','real@example.nz','0211234567','Auckland','Owner','Handyman work','');
    const send=(id,confirmation='test-entry',origin='https://andro.co.nz',flags={})=>POST({request:new Request('https://andro.co.nz/api/win/admin/remove-test',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({entry_id:id,confirmation})}),locals:{runtime:{env:{...runtime,...flags}}}});
    assert.equal((await send(testId,'wrong')).status,400);
    assert.equal((await send(testId,'test-entry','https://other.example')).status,403);
    assert.equal((await send(randomUUID())).status,404);
    assert.equal((await send(testId,'test-entry','https://andro.co.nz',{WIN_ENTRIES_ENABLED:'false'})).status,403);
    assert.equal((await send(testId,'test-entry','https://andro.co.nz',{WIN_OPEN_AT:iso(now-120000),WIN_CLOSE_AT:iso(now-60000)})).status,403);
    assert.equal((await send(testId)).status,303);
    assert.equal((await send(testId)).status,409);
    assert.equal(Number(sqlite.prepare('SELECT count(*) AS n FROM win_entries').get().n),2,'Never delete original entries');
    assert.equal(sqlite.prepare('SELECT entry_id FROM win_entry_exclusions').get().entry_id,testId);
    assert.equal(sqlite.prepare('SELECT reason FROM win_draw_events').get().reason,'Promoter test entry (not eligible for draw)');
    const eligible=sqlite.prepare("SELECT id FROM win_entries e WHERE e.status='valid' AND NOT EXISTS (SELECT 1 FROM win_entry_exclusions x WHERE x.entry_id=e.id)").all();
    assert.deepEqual(eligible.map(x=>x.id),[realId]);
    const csv=await GET({locals:{runtime:{env:runtime}}});
    assert.equal(csv.status,200);
    const body=await csv.text();
    assert.match(body,/real@example.nz/);
    assert.doesNotMatch(body,/test@example.nz/);
    sqlite.prepare("UPDATE win_entries SET status='winner' WHERE id=?").run(realId);
    assert.equal((await send(realId)).status,409);
    const dashboard=readFileSync(new URL('../src/pages/win/admin/index.astro',import.meta.url),'utf8');
    assert.ok(dashboard.includes('Remove test entry'));
    assert.ok(dashboard.includes('data-confirm-test-removal'));
    assert.ok(dashboard.includes('Removed / excluded entries'));
    assert.ok(dashboard.includes("hidden={excludedIds.includes(entry.id)}"));
  }finally{sqlite.close();}
});


test('post-entry sharing is optional, uses a fixed public URL, and appears only for a saved entry', async () => {
  const ts = await import('typescript');
  const page = readFileSync(new URL('../src/pages/win.astro', import.meta.url), 'utf8');
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const source = ts.transpileModule(script, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const shareUrl = page.match(/const shareUrl = '([^']+)'/)[1];
  const url = new URL(shareUrl);
  assert.equal(url.origin + url.pathname, 'https://andro.co.nz/win');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['utm_campaign','utm_medium','utm_source']);
  assert.ok(page.includes('data-share-text={shareText} hidden'));
  assert.ok(page.includes('Sharing is completely optional and does not affect your chances of winning.'));
  assert.ok(page.includes('https://www.facebook.com/sharer/sharer.php?u='));
  assert.ok(page.includes('https://wa.me/?text='));
  assert.ok(page.includes('rel="noopener noreferrer"'));

  async function simulate(data, ok=true, clipboardWorks=true) {
    const nodes = new Map();
    const events = [], copied = [], shared = [];
    for (const id of ['win-entry','win-status','win-submit','win-share','win-share-title','win-share-status','win-share-fallback','win-share-link','win-native-share','win-copy-share']) {
      const handlers = {};
      nodes.set('#'+id, {
        hidden:id==='win-share'||id==='win-native-share'||id==='win-share-fallback',
        disabled:false,textContent:'',dataset:{},handlers,
        addEventListener:(name,cb)=>handlers[name]=cb,
        classList:{add(){},remove(){}},
        reportValidity:()=>true,reset(){},focus(){this.focused=true;},select(){this.selected=true;}
      });
    }
    const form=nodes.get('#win-entry');
    const panel=nodes.get('#win-share');
    panel.dataset={shareUrl,shareText:'Enter the ANDRO Auckland giveaway'};
    const document={
      querySelector:id=>nodes.get(id),
      dispatchEvent:event=>events.push(event.type),
    };
    const navigator={
      share:async payload=>shared.push(payload),
      clipboard:{writeText:async value=>{if(!clipboardWorks)throw new Error('Denied');copied.push(value);}},
    };
    runInNewContext(source,{document,navigator,window:{},Event,Error,
      FormData:class {},
      fetch:async()=>({ok,json:async()=>data})});
    assert.equal(panel.hidden,true);
    await form.handlers.submit({preventDefault(){}});
    return {nodes,events,copied,shared,form,panel};
  }
  for(const [data,ok] of [[{error:'Duplicate entry'},false],[{success:true},true],[{success:true,entrySaved:false},true]]) {
    const state=await simulate(data,ok);
    assert.equal(state.panel.hidden,true);
    assert.equal(state.form.hidden,false);
    assert.deepEqual(state.events,[]);
  }
  const state=await simulate({success:true,entrySaved:true});
  assert.equal(state.panel.hidden,false);
  assert.equal(state.form.hidden,true);
  assert.equal(state.nodes.get('#win-share-title').focused,true);
  assert.deepEqual(state.events,['andro:win-entry-saved']);
  await state.nodes.get('#win-native-share').handlers.click();
  assert.equal(state.shared[0].url,shareUrl);
  await state.nodes.get('#win-copy-share').handlers.click();
  assert.deepEqual(state.copied,[shareUrl]);
  assert.equal(state.nodes.get('#win-share-status').textContent,'Giveaway link copied!');
  // Even a programmatically repeated submit cannot send another conversion after success.
  await state.form.handlers.submit({preventDefault(){}});
  assert.deepEqual(state.events,['andro:win-entry-saved']);
  const fallback=await simulate({success:true,entrySaved:true},true,false);
  await fallback.nodes.get('#win-copy-share').handlers.click();
  assert.equal(fallback.nodes.get('#win-share-fallback').hidden,false);
  assert.equal(fallback.nodes.get('#win-share-link').selected,true);
});

test('private advert period labels preserve confirmed form versions and mark date attribution as estimated', async () => {
  const { winAdAttribution, WIN_AD_CHANGE_REFERENCE } = await import('../src/lib/win-ad-attribution.ts');
  const env = { WIN_META_FORM_ID:'11111',WIN_META_SHEETS_V2_FORM_ID:'22222',WIN_META_SHEETS_V3_FORM_ID:'33333' };
  const before = new Date(Date.parse(WIN_AD_CHANGE_REFERENCE)-1).toISOString();
  const after = new Date(Date.parse(WIN_AD_CHANGE_REFERENCE)+1).toISOString();
  assert.equal(winAdAttribution('11111',before,env).key,'FB-01');
  assert.equal(winAdAttribution('22222',before,env).formVersion,'Facebook V2');
  assert.equal(winAdAttribution('33333',before,env).key,'FB-02');
  assert.equal(winAdAttribution('33333',WIN_AD_CHANGE_REFERENCE,env).key,'FB-03');
  assert.equal(winAdAttribution('33333',after,env).key,'FB-03');
  assert.match(winAdAttribution('33333',after,env).basis,/Estimated/);
  assert.equal(winAdAttribution('33333','invalid',env).key,'FB-V3-UNKNOWN');
  assert.equal(winAdAttribution('33333',after,{...env,WIN_AD_CHANGE_AT:'2026-12-07T00:00:00+13:00'}).key,'FB-02');
  assert.equal(winAdAttribution('',after,env).key,'WEB');
  assert.equal(winAdAttribution('',after,env,false).key,'UNKNOWN');
  assert.equal(winAdAttribution('44444',after,env).key,'FB-OTHER');
});
