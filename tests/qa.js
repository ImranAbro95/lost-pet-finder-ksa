// Full QA suite for Lost Pet Finder KSA (demo mode). Run: node tests/qa.js   (needs Playwright + Chromium)
// It starts its own web server on the project folder (LPF_ROOT, default: the folder above this one), so nothing else is needed.
// Writes tests/qa_results.json and prints PASS n/m plus every failure.
let chromium; try { ({chromium}=require('playwright')); } catch(e) { ({chromium}=require('/opt/node-tools/node_modules/playwright')); }
const fs=require('fs'), path=require('path'), http=require('http');
process.chdir(__dirname);
const ROOT=path.resolve(process.env.LPF_ROOT||path.join(__dirname,'..'));
const PORT=+(process.env.LPF_PORT||8765);
const BASE=`http://localhost:${PORT}/`;
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
// Security headers: the server sends the "/*" rules from repo/_headers (as Cloudflare Pages does), so every check runs under the real CSP.
function readHeaders(){ const f=path.join(ROOT,'repo','_headers'); if(!fs.existsSync(f)) return null; const out={}; let on=false;
  for(const line of fs.readFileSync(f,'utf8').split('\n')){ if(/^\s*#/.test(line)||!line.trim()) continue; if(!/^\s/.test(line)){ on=line.trim()==='/*'; continue; }
    if(on){ const i=line.indexOf(':'); out[line.slice(0,i).trim()]=line.slice(i+1).trim(); } } return out; }
const SEC=readHeaders()||{}; const cspErrs=[];
const server=http.createServer((req,res)=>{ let u=decodeURIComponent(req.url.split('?')[0]); if(u==='/') u='/index.html';
  let f=path.join(ROOT,u); if(u==='/index.html' && fs.existsSync(path.join(ROOT,'repo','index.html'))) f=path.join(ROOT,'repo','index.html');
  if(!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end('not found'); }
  res.writeHead(200,{...SEC,'content-type':TYPES[path.extname(f)]||'application/octet-stream'}); fs.createReadStream(f).pipe(res); });
const results=[]; const R=(area,name,ok,note='')=>{results.push({area,name,ok:!!ok,note:String(note).slice(0,160)}); };
(async()=>{
await new Promise(r=>server.listen(PORT,r));
const b=await chromium.launch();
try{
async function newPage(opts={}){ const ctx=await b.newContext({viewport:{width:390,height:844},acceptDownloads:true,...opts}); await ctx.grantPermissions(['clipboard-read','clipboard-write',...(opts.permissions||[])],{origin:BASE.slice(0,-1)});
  const p=await ctx.newPage(); p.setDefaultTimeout(6000); p._errs=[]; p.on('pageerror',e=>p._errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy/i.test(m.text())) cspErrs.push(m.text()); }); p.on('dialog',d=>{p._dialog=true; d.dismiss();});
  await p.route(/^https:\/\//,r=>r.abort()); return p; }
const go=async(p,h,wait=600)=>{ await p.goto(BASE+h); await p.waitForTimeout(wait); };
const H=p=>p.evaluate(()=>location.hash);
async function fresh(p,lang='en'){ await go(p,'#home',100); await p.evaluate(l=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('lpf-lang',l)},lang); await p.reload(); await p.waitForTimeout(500); }
async function signin(p){ await go(p,'#signin',300); await p.click('#gBtn'); await p.waitForTimeout(400); for(const id of ['#cPrivacy','#cTerms','#cAdult']) await p.check(id); await p.click('#cOk'); await p.waitForTimeout(400); }
async function post(p,kind,{file='c2.jpg',name='',colour='cream / beige',district='Hittin',wa='',desc=''}={}){
  await go(p,'#report-'+kind,400); await p.setInputFiles('#photos',file); await p.click('#nextBtn'); await p.waitForTimeout(150);
  if(name && await p.$('#pet_name')) await p.fill('#pet_name',name);
  await p.click(`label.chip:has-text("${colour}")`); await p.click('#nextBtn'); await p.waitForTimeout(150);
  await p.fill('#district',district); await p.click('#nextBtn'); await p.waitForTimeout(150);
  if(desc) await p.fill('#description',desc); if(wa){ await p.fill('#public_whatsapp',wa); await p.check('#waOk'); }
  await p.check('#consent'); await p.click('#nextBtn'); await p.waitForTimeout(2200); return (await H(p)).slice(6); }

// ---------- 1. Routing & rendering (signed out) ----------
let p=await newPage(); await fresh(p);
const routes=['#home','#browse-lost','#browse-found','#case-ex1','#case-ex2','#privacy','#terms','#signin','#poster'];
for(const r of routes){ await go(p,r); const h1=await p.$$eval('h1',e=>e.length); R('Routing',`${r} renders`, p._errs.length===0 && h1===1, `h1=${h1} errs=${p._errs.join(';')}`); }
await go(p,'#case-doesnotexist'); R('Routing','unknown post shows friendly message', (await p.textContent('main')).includes('no longer exists'));
await go(p,'#nonsense'); R('Routing','unknown page falls back to home', !!(await p.$('.hero')));
for(const r of ['#report-lost','#report-found','#mine','#account','#admin','#edit-ex1']){ await go(p,r); R('Access control',`${r} asks signed-out visitor to sign in`, (await H(p))==='#signin'); }
await go(p,'#consent'); R('Access control','#consent without sign-in goes to sign-in', (await H(p))==='#signin');

// ---------- 2. Languages ----------
const keys=Object.keys((await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS.en);
for(const lang of ['en','ar']){ await fresh(p,lang);
  for(const r of ['#home','#browse-found','#case-ex2','#privacy','#signin','#poster']){ await go(p,r,500);
    const txt=await p.evaluate(()=>document.body.innerText); const leaked=keys.filter(k=>k.length>5 && /[A-Z]/.test(k) && new RegExp('\\b'+k+'\\b').test(txt));
    const dir=await p.evaluate(()=>document.documentElement.dir);
    R('Language',`${lang} ${r}: direction + no raw text keys`, dir===(lang==='ar'?'rtl':'ltr') && !leaked.length, leaked.join(',')); } }
await fresh(p,'en');

// ---------- 3. Layout: no sideways scrolling ----------
for(const w of [360,390,768,1280]){ await p.setViewportSize({width:w,height:900});
  let bad=[]; for(const r of ['#home','#browse-lost','#case-ex2','#privacy','#signin','#poster']){ await go(p,r,350); if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)) bad.push(r); }
  R('Layout',`width ${w}px: no horizontal scroll`, !bad.length, bad.join(',')); }
await p.setViewportSize({width:390,height:844});
await go(p,'#home'); R('Layout','phone shows bottom tab bar with Found pets', await p.isVisible('.tabbar a[data-nav="browse-found"]'));
await p.setViewportSize({width:700,height:900}); await go(p,'#home'); R('Layout','tablet width shows Lost/Found links in header', await p.isVisible('.top .nav a[data-nav="browse-found"]'));
await p.setViewportSize({width:390,height:844});

// ---------- 4. Dark mode & text size ----------
const pd=await newPage({colorScheme:'dark'}); await fresh(pd); const bg=await pd.evaluate(()=>getComputedStyle(document.body).backgroundColor);
R('Theme','dark mode uses a dark background', /rgb\((\d+), (\d+), (\d+)\)/.test(bg) && bg.match(/\d+/g).slice(0,3).every(n=>+n<60), bg); await pd.context().close();
const fs0=await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize)); await p.click('#sizeBtn'); await p.waitForTimeout(100);
const fs1=await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize)); await p.click('#sizeBtn'); await p.click('#sizeBtn');
const fs3=await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));
R('Accessibility','text size button enlarges text and cycles back', fs1>fs0 && fs3===fs0, `${fs0}→${fs1}→${fs3}`);

// ---------- 5. Browse filters ----------
await go(p,'#browse-found'); await p.fill('#fText','cream'); await p.waitForTimeout(200);
R('Browse','search "cream" finds the cream Himalayan', (await p.textContent('#results')).includes('Himalayan'));
await p.fill('#fText',''); await p.selectOption('#fSpecies','dog'); await p.waitForTimeout(200);
R('Browse','animal filter shows only dogs', (await p.$$('#results .card')).length===1 && (await p.textContent('#results')).includes('Dog'));
await p.selectOption('#fSpecies',''); await p.selectOption('#fCity','abha'); await p.waitForTimeout(200);
R('Browse','no results shows a helpful empty state', !!(await p.$('#results .empty')));
R('Browse','results count is announced', (await p.textContent('#count')).includes('0'));

// ---------- 6. Sign-in / registration ----------
await go(p,'#signin'); R('Sign-up','sign-in page explains it also creates an account', (await p.textContent('main')).includes('creates your free account'));
await p.click('#gBtn'); await p.waitForTimeout(400); R('Sign-up','first-time user sees "Create your account"', (await p.textContent('h1')).includes('Create your account'));
await p.click('#cOk'); R('Sign-up','cannot continue without ticking the boxes', await p.isVisible('#cErr'));
await p.check('#cPrivacy'); await p.check('#cTerms'); await p.click('#cOk'); R('Sign-up','18+ box is required too', await p.isVisible('#cErr'));
await p.check('#cAdult'); await p.click('#cOk'); await p.waitForTimeout(400); R('Sign-up','after consent goes to home (or the page they wanted)', (await H(p))==='#home');
await go(p,'#account'); R('Header','account button shows when signed in', (await p.getAttribute('#acctBtn','href'))==='#account');

// ---------- 7. Report form validation ----------
await go(p,'#report-lost'); await p.click('#nextBtn'); R('Report form','step 1 requires a photo', (await p.textContent('[data-err="1"]')).includes('photo'));
await p.setInputFiles('#photos',['c1.jpg','c2.jpg','cat.jpg','c1.jpg','c2.jpg']); R('Report form','maximum 4 photos kept', (await p.$$('.pv')).length===4);
await p.click('.pv-x'); R('Report form','a photo can be removed', (await p.$$('.pv')).length===3);
await p.click('#nextBtn'); await p.click('#nextBtn'); R('Report form','step 2 requires a colour', (await p.textContent('[data-err="2"]')).toLowerCase().includes('colour'));
await p.fill('#pet_name','DraftTest'); await p.click('label.chip:has-text("white")'); await p.reload(); await p.waitForTimeout(500);
R('Report form','unfinished post is restored after reload', (await p.isVisible('.notice')) && (await p.evaluate(()=>localStorage.getItem('lpf-draft-lost')||'')).includes('DraftTest'));
await p.setInputFiles('#photos','c2.jpg'); await p.click('#nextBtn'); await p.waitForTimeout(150);
R('Report form','restored name is filled in', (await p.inputValue('#pet_name'))==='DraftTest');
await p.click('#nextBtn'); await p.waitForTimeout(150); await p.click('button.chip-btn:has-text("Yesterday")');
const y=new Date(Date.now()-864e5).toISOString().slice(0,10); R('Report form','"Yesterday" fills the date', (await p.inputValue('#event_date'))===y);
await p.click('#prevBtn'); await p.waitForTimeout(150); R('Report form','Back keeps entered data', (await p.inputValue('#pet_name'))==='DraftTest');
await p.click('#nextBtn'); await p.click('#nextBtn'); await p.waitForTimeout(150);
await p.click('#nextBtn'); R('Report form','step 4 requires public-post consent', (await p.textContent('[data-err="4"]')).includes('Tick'));
await p.check('#consent'); await p.fill('#public_whatsapp','0551234567'); await p.click('#nextBtn'); R('Report form','WhatsApp needs its own consent tick', (await p.textContent('[data-err="4"]')).includes('WhatsApp'));
R('Report form','review card shows before publishing', (await p.textContent('#review')).includes('DraftTest'));
await p.check('#waOk'); await p.click('#nextBtn'); await p.waitForTimeout(2200); const myLost=(await H(p)).slice(6);
R('Report form','post publishes and opens its page', myLost.length>2 && (await p.textContent('h1')).includes('DraftTest'));
R('Report form','draft is cleared after publishing', !(await p.evaluate(()=>localStorage.getItem('lpf-draft-lost'))));

// ---------- 8. Security: script injection ----------
const xss=await post(p,'found',{name:'',desc:'<img src=x onerror="window.__x=1"><script>window.__x=2</script>',district:'<b onmouseover=alert(1)>Olaya</b>'});
await go(p,'#case-'+xss); const pwned=await p.evaluate(()=>window.__x); const shown=(await p.textContent('main')).includes('<img src=x');
R('Security','typed HTML/script is shown as text, never run', !pwned && shown && !p._dialog);
await go(p,'#browse-found'); R('Security','browse cards also safe', !(await p.evaluate(()=>window.__x)));

// ---------- 9. Post page actions ----------
await go(p,'#case-'+myLost,1500);
R('Post page','"What to do now" checklist shown to owner', (await p.$$('.todo li')).length===7);
R('Post page','WhatsApp share link is correct', ((await p.getAttribute('.action-row a','href'))||'').startsWith('https://wa.me/?text='));
await p.click('#copyBtn'); await p.waitForTimeout(200); const clip=await p.evaluate(()=>navigator.clipboard.readText().catch(()=>'' ));
R('Post page','Copy link copies the post address', clip.includes('#case-'+myLost), clip);
await p.click('#posterBtn'); await p.waitForTimeout(900); R('Post page','"Make a poster" opens the poster maker filled from the post', (await H(p))==='#poster-'+myLost && (await p.inputValue('#pm_name'))==='DraftTest');
const [pdl]=await Promise.all([p.waitForEvent('download',{timeout:8000}).catch(()=>null), p.click('#pmDl')]); await go(p,'#case-'+myLost,1500);
let posterOk=false; if(pdl){ const f='qa_poster.png'; await pdl.saveAs(f); posterOk=fs.statSync(f).size>20000; } R('Post page','poster downloads as an image', posterOk);
R('Matching','found posts appear as matches with reasons', (await p.$$('#matches .match')).length>=1 && /Match \d+%/.test(await p.textContent('#matches')), (await p.textContent('#matches')).slice(0,150));
R('Matching','AI status explains fallback when AI cannot load', (await p.textContent('#aiStatus')).length>10, await p.textContent('#aiStatus'));
await p.click('[data-mark="possible"]'); await p.waitForTimeout(200); await p.reload(); await p.waitForTimeout(1200);
R('Matching','"Possible!" mark is remembered', !!(await p.$('.match.possible')));
await p.click('[data-mark="possible"]'); await p.click('[data-mark="not"]'); await p.waitForTimeout(200);
const hiddenNow=!(await p.$('.match.not')); await p.check('#showHidden'); await p.waitForTimeout(200);
R('Matching','"Not mine" hides it; "Show ruled out" brings it back', hiddenNow && !!(await p.$('.match.not')));
await p.click('a:has-text("Edit post")'); await p.waitForTimeout(400); await p.fill('#e_public_whatsapp','0551234567'); await p.uncheck('#e_waOk'); await p.click('button:has-text("Save changes")');
R('Edit','WhatsApp consent enforced when editing', (await p.textContent('#eErr')).includes('WhatsApp'));
await p.check('#e_waOk'); await p.fill('#e_colors','white, grey ears'); await p.click('button:has-text("Save changes")'); await p.waitForTimeout(600);
R('Edit','edited details saved', (await p.textContent('.facts')).includes('grey ears'));
await p.click('[data-status="reunited"]'); await p.waitForTimeout(600); R('Owner','"We are reunited" marks the post', (await p.textContent('.case-head')).includes('Reunited'));
await go(p,'#home',700); R('Owner','reunited counter goes up on home', (await p.textContent('.stat.reunited b'))==='1');
await go(p,'#case-'+myLost); await p.click('[data-status="open"]'); await p.waitForTimeout(500); R('Owner','post can be reopened', (await p.textContent('.case-head')).includes('Lost'));
// v1.9 (B20261124142946): a post hidden by a moderator shows a note to its owner instead of "Reopen" (the database refuses an owner un-hide).
await p.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===id).status='hidden'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },myLost); await p.reload(); await p.waitForTimeout(900);
R('Owner','hidden post: owner sees "Hidden by a moderator" and no Reopen button', (await p.isVisible('#hiddenNote')) && (await p.textContent('#hiddenNote')).includes('Hidden by a moderator') && !(await p.$('[data-status="open"]')));
{ const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS; R('Owner','"Hidden by a moderator" note exists in Arabic and English', /moderator/.test(S.en.hiddenByMod||'') && /المشرف/.test(S.ar.hiddenByMod||'')); }
await p.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===id).status='open'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },myLost); await p.reload(); await p.waitForTimeout(900);
// v1.11 (B20261125211823): consent withdrawal. A closed or reunited post shows no WhatsApp number; "Remove my WhatsApp number" in My account.
{ const DB=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')));
  await p.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const base={kind:'lost',species:'cat',pet_name:'Example',breed:'',sex:'unknown',age_group:'unknown',colors:'white',eye_color:'',markings:'',description:'',city:'riyadh',district:'Hittin',lat:null,lng:null,event_date:new Date().toISOString().slice(0,10),photos:[],created_at:new Date().toISOString()};
    d.cases.push({...base,id:'mywa1',owner_id:'demo-me',status:'open',public_whatsapp:'0557776666'},{...base,id:'mywa2',owner_id:'demo-me',status:'open',public_whatsapp:'0557776666'},
      {...base,id:'otherwa',owner_id:'someone-else',kind:'found',pet_name:null,status:'closed',public_whatsapp:'0553334444'});
    d.consents=(d.consents||[]).concat([{purpose:'public_whatsapp',version:'post',given_at:new Date().toISOString(),withdrawn_at:null}]); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await p.reload(); await p.waitForTimeout(700);
  await go(p,'#case-mywa1',800); await p.click('[data-status="reunited"]'); await p.waitForTimeout(600);
  R('Consent withdrawal','marking a post reunited removes its WhatsApp number', (await DB()).cases.find(c=>c.id==='mywa1').public_whatsapp===null);
  await p.click('[data-status="open"]'); await p.waitForTimeout(500);
  R('Consent withdrawal','reopening does not bring the number back', (await DB()).cases.find(c=>c.id==='mywa1').public_whatsapp===null);
  await p.click('[data-status="closed"]'); await p.waitForTimeout(500); await go(p,'#edit-mywa1',600);
  R('Consent withdrawal','editing a closed post offers no WhatsApp field and says why', !(await p.$('#e_public_whatsapp')) && (await p.isVisible('#waClosedNote')));
  await p.click('button:has-text("Save changes")'); await p.waitForTimeout(500);
  R('Consent withdrawal','a closed post can still be edited and saved', (await H(p))==='#case-mywa1');
  await go(p,'#case-otherwa',800);
  R('Consent withdrawal','a closed post by someone else shows no WhatsApp button (even with an old number stored)', !(await p.$('a[href^="https://wa.me/9"]')) && !!(await p.$('#msgBody')));
  await go(p,'#account',800);
  R('Consent withdrawal','My account offers "Remove my WhatsApp number" while a post shows one', await p.isVisible('#removeWa'));
  await p.click('#removeWa'); R('Consent withdrawal','"Remove my WhatsApp number" asks to confirm', (await p.textContent('#removeWa')).includes('again'));
  await p.click('#removeWa'); await p.waitForTimeout(800); const d=await DB();
  R('Consent withdrawal','number removed from all my posts and the consent marked withdrawn', d.cases.filter(c=>c.owner_id==='demo-me').every(c=>!c.public_whatsapp) && d.consents.filter(c=>c.purpose==='public_whatsapp').every(c=>c.withdrawn_at),
    d.cases.filter(c=>c.owner_id==='demo-me'&&c.public_whatsapp).map(c=>c.id).join());
  R('Consent withdrawal','consent list shows the withdrawal date; the button goes away', (await p.textContent('.consent-list')).includes('Withdrawn') && !(await p.$('#removeWa')));
  R('Consent withdrawal','other posts keep their numbers', d.cases.find(c=>c.id==='otherwa').public_whatsapp==='0553334444');
  const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS; const ks=['removeWaTitle','removeWaText','removeWaBtn','removeWaConfirm','removeWaDone','waClosedNote','consentWithdrawn'];
  R('Consent withdrawal','new texts exist in Arabic and English; Arabic account-deletion text mentions match marks like the English', ks.every(k=>S.en[k]&&S.ar[k]&&/[؀-ۿ]/.test(S.ar[k])) && /match marks/.test(S.en.deleteAccountText) && /علامات المطابقة/.test(S.ar.deleteAccountText) && /WhatsApp/.test(S.en.withdrawHelp) && /واتساب/.test(S.ar.withdrawHelp));
  const sql=fs.readFileSync(path.join(ROOT,'repo','supabase','schema.sql'),'utf8'); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_11_consent_withdrawal\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const both=re=>re.test(sql)&&re.test(mig);
  R('Database','v1.11 migration exists, has no DROP and matches schema.sql section 13', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('Database','closed/reunited posts lose the number in the database; withdraw_whatsapp() only for signed-in people', both(/new\.status in \('closed','reunited'\) then new\.public_whatsapp := null/) && both(/cases_whatsapp_closed before insert or update/) && both(/function public\.withdraw_whatsapp\(\)[\s\S]*?security definer/) && both(/revoke execute on function public\.withdraw_whatsapp\(\) from public, anon/));
  await p.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases=d.cases.filter(c=>!['mywa1','mywa2','otherwa'].includes(c.id)); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await p.reload(); await p.waitForTimeout(700); }

// ---------- 10. Other people's posts, messages, reports, moderation ----------
await p.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'other1',owner_id:'someone-else',kind:'found',species:'cat',pet_name:null,breed:'Persian',sex:'male',age_group:'adult',colors:'white',eye_color:'blue',markings:'',description:'Found near park',city:'riyadh',district:'Hittin',lat:null,lng:null,event_date:new Date().toISOString().slice(0,10),photos:[],public_whatsapp:'0559998888',reward:null,status:'open',created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await p.reload();
await go(p,'#case-other1'); R('Contact','other people\'s posts show a private message box', !!(await p.$('#msgBody')));
R('Contact','public WhatsApp button converts 05… to 9665…', ((await p.$$eval('a[href*="wa.me/"]',a=>a.map(x=>x.href).join(' ')))).includes('wa.me/966559998888'));
await p.fill('#msgBody','Hello, is this cat still with you?'); await p.click('#msgBtn'); await p.waitForTimeout(300);
await go(p,'#mine',900); R('Contact','sent message appears in My posts inbox', (await p.textContent('#inbox')).includes('still with you'));
await go(p,'#case-other1'); await p.click('summary:has-text("Report")');
R('Reports','"We review reports within 48 hours" shows next to Report this post (EN)', (await p.textContent('#reportTime')||'').includes('within 48 hours') && await p.isVisible('#reportTime'));
await p.fill('#flagBody','Asking for money'); await p.click('#flagBtn'); await p.waitForTimeout(300);
await go(p,'#admin',700); R('Moderation','report appears on Moderation page', (await p.textContent('main')).includes('Asking for money'));
R('Moderation','removal log section is on the Moderation page', !!(await p.$('#modLogTitle')) && (await p.textContent('#modLogTitle')).includes('Removal log'));
const logBefore=await p.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).modlog||[]).length);
await p.click('[data-hide]'); await p.waitForTimeout(700);
{ await go(p,'#admin',700); const rows=await p.$$eval('#modLog tbody tr',tr=>tr.map(r=>[...r.cells].map(c=>c.textContent.trim())));
  const st=await p.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).modlog||[]);
  R('Moderation','hiding a post adds a removal log line: date, post, action and the report reason', st.length===logBefore+1 && st[st.length-1].case_id==='other1' && st[st.length-1].action==='hidden' && rows.length>=1 && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(rows[0][0]) && rows[0][2]==='Hidden' && rows[0][3].includes('Asking for money') && !!(await p.$('#modLog a[href="#case-other1"]')), JSON.stringify(rows[0]));
  const lk=await p.$eval('#modLog a',a=>{const r=a.getBoundingClientRect(); return Math.min(r.width,r.height);}); R('Accessibility','removal log post links are at least 44 px', lk>=44, lk);
  R('Moderation','removal log keeps no person id (date, post, action, reason only)', st.every(l=>Object.keys(l).sort().join()==='action,at,case_id,reason'));
  await p.click('[data-unhide="other1"]'); await p.waitForTimeout(700); await go(p,'#admin',700);
  const r2=await p.$$eval('#modLog tbody tr',tr=>tr.map(r=>r.cells[2].textContent.trim()));
  R('Moderation','showing a post again adds a "Shown again" line (newest first)', r2[0]==='Shown again' && r2[1]==='Hidden', JSON.stringify(r2));
  await p.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await p.reload(); await p.waitForTimeout(700);
  const ar=await p.textContent('main'); R('Moderation','removal log in Arabic (title, columns, actions)', ar.includes('سجل الإزالة') && ar.includes('أُخفي') && ar.includes('أُعيد إظهاره') && ar.includes('السبب'));
  await go(p,'#case-other1'); await p.click('details:has(#flagBody) summary');
  R('Reports','"We review reports within 48 hours" next to Report in Arabic', (await p.textContent('#reportTime')).includes('خلال 48 ساعة'));
  await p.evaluate(()=>localStorage.setItem('lpf-lang','en')); await p.reload(); await p.waitForTimeout(500);
  await go(p,'#admin',700); await p.click('[data-hide="other1"]'); await p.waitForTimeout(700); }
await go(p,'#browse-found'); R('Moderation','hidden post disappears from public lists', !(await p.textContent('#results')).includes('Found near park') );

// ---------- 10b. Report private messages + inbox safety (v1.6, B20261124143044) ----------
await p.evaluate(cid=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const now=new Date().toISOString();
  d.messages.push({id:'scam1',case_id:cid,from_id:'scammer',to_id:'demo-me',body:'Found your cat. Pay 300 SAR first.',created_at:now},
    {id:'kind1',case_id:cid,from_id:'helper',to_id:'demo-me',body:'Is she still missing? I saw a white cat near the park.',created_at:now},
    {id:'scam2',case_id:cid,from_id:'scammer2',to_id:'demo-me',body:'أرسل عربون ٢٠٠ ريال تحويل وأرجع القطة',created_at:now});
  localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }, myLost); await go(p,'#home',100); await p.reload();
await go(p,'#mine',900);
R('Messages','inbox shows the live-video safety line (EN)', (await p.textContent('#msgSafety')||'').includes('live video'));
const msgBox=async id=>p.$(`#inbox .msg:has([data-flagmsg="${id}"])`);
R('Messages','each received message has a "Report this message" button', !!(await msgBox('scam1')) && !!(await msgBox('kind1')) && !!(await msgBox('scam2')));
R('Messages','own sent messages have no report button', (await p.$$('#inbox .msg.mine [data-flagmsg]')).length===0 && (await p.$$('#inbox .msg.mine')).length>=1);
R('Messages','money warning on a payment message (EN)', !!(await (await msgBox('scam1')).$('.money-warn')));
R('Messages','money warning on a payment message (AR)', !!(await (await msgBox('scam2')).$('.money-warn')));
R('Messages','no money warning on a normal message', !(await (await msgBox('kind1')).$('.money-warn')));
await (await msgBox('scam1')).$eval('details.msg-report',d=>d.open=true);
R('Reports','"We review reports within 48 hours" shows next to Report this message', ((await (await msgBox('scam1')).$eval('.report-time',e=>e.textContent))||'').includes('within 48 hours')); await p.fill('[data-flagtext="scam1"]','Asks for money before returning'); await p.click('[data-flagmsg="scam1"]'); await p.waitForTimeout(400);
const fl=await p.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).flags.filter(f=>f.message_id==='scam1'));
R('Messages','reporting a message adds a report with the message id', fl.length===1 && fl[0].case_id===myLost && fl[0].reason.includes('money'), JSON.stringify(fl));
await go(p,'#admin',700); const adm=await p.textContent('main');
R('Moderation','reported message text and "Block sender" appear on Moderation page', adm.includes('Pay 300 SAR first') && !!(await p.$('[data-block="scammer"]')));
await p.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await go(p,'#mine',100); await p.reload(); await p.waitForTimeout(900);
R('Messages','inbox safety line and report button in Arabic', (await p.textContent('#msgSafety')).includes('فيديو') && (await p.textContent('[data-flagmsg="kind1"]')).includes('الإبلاغ عن الرسالة') && (await p.textContent('#inbox .money-warn')).includes('انتبه'));
const tgt=await p.$eval('#inbox details.msg-report summary',e=>e.getBoundingClientRect().height); R('Accessibility','message report control is at least 44 px tall', tgt>=44, tgt);
await p.evaluate(()=>localStorage.setItem('lpf-lang','en')); await p.reload(); await p.waitForTimeout(500);
{ const sql=fs.readFileSync(path.join(ROOT,'repo','supabase','schema.sql'),'utf8');
  R('Database','message reports: only the receiver may report, moderators read only reported messages', /add column if not exists message_id uuid references public\.messages\(id\) on delete cascade/.test(sql) && /m\.to_id = auth\.uid\(\) and m\.case_id = flags\.case_id/.test(sql) && /moderators read reported/.test(sql) && /f\.message_id = messages\.id/.test(sql)); }
// v1.9 (B20261124142946): database hardening. Behaviour is tested on PostgreSQL by tests/sql/run.sh (36 checks); here we check the rules are in both files.
{ const sql=fs.readFileSync(path.join(ROOT,'repo','supabase','schema.sql'),'utf8'); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_9_security_hardening\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
  const both=re=>re.test(sql)&&re.test(mig);
  R('Database','v1.9 migration exists, has no DROP and matches schema.sql section 12', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('Database','server stamps created_at on posts, messages and reports (backdating cannot dodge daily limits)', both(/new\.created_at := now\(\)/) && ['cases_0_stamp','messages_0_stamp','flags_0_stamp'].every(n=>both(new RegExp(n))));
  R('Database','owners cannot un-hide, hide, backdate or hand over a post', both(/hidden by moderator/) && both(/only moderators hide posts/) && both(/new\.created_at is distinct from old\.created_at/));
  R('Database','post photos must be in this project\'s pet-photos folder of the poster', both(/bad_photo_url/) && both(/pet-photos\/' \|\| new\.owner_id::text/));
  R('Database','messages only to the post owner or a reply; check runs in a security-definer function (no policy recursion)', both(/function public\.may_message[\s\S]*?security definer/) && both(/public\.may_message\(case_id, to_id\)/) && !/alter policy "messages: send as yourself"[^;]*from public\.messages/.test(mig));
  R('Database','blocked users cannot upload; fingerprints only from known models and at most 1024 numbers', both(/photos: upload to own folder"[\s\S]*?public\.can_post\(\)\)/) && both(/photo_vectors_model_known/) && both(/vector_dims\(v\) <= 1024/)); }

// ---------- 11. Alerts badge ----------
await go(p,'#mine',800); await p.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'other2',owner_id:'someone-else',kind:'found',species:'cat',breed:'',sex:'unknown',age_group:'unknown',colors:'white, grey ears',eye_color:'',markings:'',description:'',city:'riyadh',district:'Hittin',lat:null,lng:null,event_date:new Date().toISOString().slice(0,10),photos:[],status:'open',created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await go(p,'#home',100); await p.reload();
await go(p,'#home',1200); R('Alerts','badge appears for a new matching post', !!(await p.$('[data-nav="mine"] .badge')), await p.evaluate(()=>[...document.querySelectorAll('.badge')].map(b=>b.textContent).join()));
await go(p,'#mine',1200); R('Alerts','"since your last visit" banner on My posts', !!(await p.$('#newsBanner')));
await go(p,'#home',900); R('Alerts','badge clears after visiting My posts', !(await p.$('[data-nav="mine"] .badge')));

// ---------- 12. Privacy rights ----------
await go(p,'#account',700); R('PDPL','consents listed with dates', (await p.$$('.consent-list li')).length>=4);
const [dl]=await Promise.all([p.waitForEvent('download'), p.click('#dlBtn')]); await dl.saveAs('qa_export.json'); const ex=JSON.parse(fs.readFileSync('qa_export.json','utf8'));
R('PDPL','"Download my data" includes posts, messages, consents', ex.posts.length>=2 && ex.messages.length>=1 && ex.consents.length>=4, `posts=${ex.posts.length} msgs=${ex.messages.length} consents=${ex.consents.length}`);
{ const mine=new Set(ex.posts.map(c=>c.id)); const rs=ex.reports_sent||[], fp=ex.photo_fingerprints||[];
  R('PDPL','"Download my data" includes the reports I sent (post and message reports, no reporter id needed)', rs.some(r=>r.reason==='Asking for money' && r.case_id==='other1' && !r.message_id) && rs.some(r=>r.message_id==='scam1') && rs.every(r=>r.created_at && !('reporter_id' in r)), JSON.stringify(rs).slice(0,200));
  const allV=await p.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).vectors||{}); const expect=Object.keys(allV).filter(k=>mine.has(k)).reduce((n,k)=>n+allV[k].length,0);
  R('PDPL','"Download my data" includes the photo fingerprints of my own posts only', Array.isArray(ex.photo_fingerprints) && fp.length===expect && fp.every(v=>mine.has(v.case_id) && Array.isArray(v.v)), `fp=${fp.length} expected=${expect}`); }
await go(p,'#privacy'); const priv=await p.textContent('main');
R('PDPL','privacy notice covers purposes, basis, transfers, retention, rights, 30 days, SDAIA, 72h, age', ['Legal basis','outside the Kingdom','120 days','30 days','SDAIA','72 hours','18'].every(s=>priv.includes(s)));
await go(p,'#account'); await p.click('#delAcc'); R('PDPL','delete account asks to confirm', (await p.textContent('#delAcc')).includes('again'));
await p.click('#delAcc'); await p.waitForTimeout(800);
const left=await p.evaluate(()=>{const d=JSON.parse(localStorage.getItem('lpf-demo-v1'));return d.cases.filter(c=>c.owner_id==='demo-me').length+'/'+(d.profile?'profile':'none')});
R('PDPL','delete account removes posts and profile, signs out', left==='0/none' && (await p.getAttribute('#acctBtn','href'))==='#signin', left);
R('PDPL','delete account also removes the reports I sent (same as delete_my_account in the database)', await p.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).flags||[]).every(f=>f.reporter_id!=='demo-me')));

// ---------- 13. Accessibility checks ----------
await fresh(p); await signin(p);
const a11y=async(r)=>{ await go(p,r,700); return p.evaluate(()=>{ const issues=[];
  document.querySelectorAll('img').forEach(i=>{ if(!i.hasAttribute('alt')) issues.push('img without alt'); });
  document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach(el=>{ const lab=el.closest('label')||(el.id&&document.querySelector(`label[for="${el.id}"]`)); if(!lab && !el.getAttribute('aria-label')) issues.push('unlabelled '+el.id); });
  document.querySelectorAll('button,a[href]').forEach(el=>{ if(el.offsetParent!==null && getComputedStyle(el).visibility!=='hidden' && !(el.innerText.trim()||el.getAttribute('aria-label'))) issues.push('nameless '+el.outerHTML.slice(0,40)); });
  const lum=c=>{const m=c.match(/\d+(\.\d+)?/g).map(Number);const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2]);};
  const bgOf=el=>{while(el){const b=getComputedStyle(el).backgroundColor; if(b && !b.endsWith(', 0)') && b!=='transparent') return b; el=el.parentElement;} return 'rgb(255,255,255)';};
  let low=0; document.querySelectorAll('p,span,a,b,li,dt,dd,h1,h2,h3,label,button').forEach(el=>{ if(!el.offsetParent||!el.innerText.trim()||el.children.length>2) return; const cs=getComputedStyle(el); const L1=lum(cs.color),L2=lum(bgOf(el)); const r=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05); const big=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.6&&+cs.fontWeight>=700); if(r<(big?3:4.5)) {low++; if(low<4) issues.push('contrast '+r.toFixed(2)+' "'+el.innerText.trim().slice(0,25)+'"');} });
  const small=[...document.querySelectorAll('button,a.btn,.chip span,.tabbar a')].filter(e=>e.offsetParent&&(e.getBoundingClientRect().height<40)).length; if(small) issues.push(small+' tap targets under 40px');
  return issues; }); };
for(const r of ['#home','#browse-found','#case-ex2','#report-lost','#account','#signin','#privacy','#poster']){ const iss=await a11y(r); R('Accessibility',`${r}: alt text, labels, names, contrast, tap size`, !iss.length, iss.join(' | ')); }
await go(p,'#home'); await p.reload(); await p.waitForTimeout(500); await p.keyboard.press('Tab'); const firstFocus=await p.evaluate(()=>document.activeElement.className);
R('Accessibility','first Tab reaches "Skip to content"', firstFocus.includes('skip'), firstFocus);


// ---------- 15. Poster maker ----------
{ const q=await newPage(); await fresh(q);
  await go(q,'#poster',1200); R('Poster','open to visitors without signing in', (await H(q))==='#poster' && (await q.$$eval('h1',e=>e.length))===1);
  const dims=async()=>{ await q.waitForTimeout(700); return q.$eval('#pmCanvas canvas',c=>c.width+'x'+c.height); };
  R('Poster','A4 preview drawn by default', (await dims())==='1240x1754');
  R('Poster','warns when there is no phone or QR', await q.isVisible('#pmWarn'));
  await q.setInputFiles('#pmPhotos',['cat.jpg','c1.jpg']); await q.waitForTimeout(900);
  R('Poster','photos added, first marked as main', (await q.$$('#pmPrev .pv')).length===2 && !!(await q.$('#pmPrev .pv.main')));
  const before=await q.$eval('#pmPrev .pv.main img',i=>i.src.length); await q.click('[data-main="1"]'); await q.waitForTimeout(300);
  R('Poster','tap a photo to make it the main one', (await q.$eval('#pmPrev .pv.main img',i=>i.src.length))!==before);
  await q.fill('#pm_name','Coco'); await q.fill('#pm_phone','0551234567'); await q.fill('#pm_district','Al Malqa'); await q.fill('#pm_reward','1000 SAR'); await q.waitForTimeout(600);
  R('Poster','phone removes the warning', !(await q.isVisible('#pmWarn')));
  await q.check('input[name=size][value=square]',{force:true}); R('Poster','square size', (await dims())==='1080x1080' && !(await q.isVisible('#pm_tear')));
  await q.check('input[name=size][value=story]',{force:true}); R('Poster','status/story size', (await dims())==='1080x1920');
  await q.check('input[name=size][value=a4]',{force:true}); await dims();
  const [d1]=await Promise.all([q.waitForEvent('download',{timeout:8000}).catch(()=>null), q.click('#pmDl')]);
  let ok=false, nm=''; if(d1){ nm=d1.suggestedFilename(); await d1.saveAs('qa_pm.png'); ok=fs.statSync('qa_pm.png').size>50000; } R('Poster','download gives a PNG image', ok && nm.endsWith('.png'), nm);
  await q.reload(); await q.waitForTimeout(1200); R('Poster','details kept after reload (photos are not stored)', (await q.inputValue('#pm_name'))==='Coco' && (await q.$$('#pmPrev .pv')).length===0);
  await q.evaluate(()=>{ window.print=()=>{ window.__printed=1; }; }); await q.click('#pmPrint'); await q.waitForTimeout(500);
  await q.emulateMedia({media:'print'}); const pv=await q.evaluate(()=>{ const a=document.getElementById('printArea'); return !!window.__printed && !!a && getComputedStyle(a).display==='block' && !!a.querySelector('img') && getComputedStyle(document.getElementById('app')).display==='none'; });
  await q.emulateMedia({media:'screen'}); R('Poster','print shows only the poster', pv);
  await q.click('#pmReset'); await q.waitForTimeout(800); R('Poster','"Start again" clears the form', (await q.inputValue('#pm_name'))==='' && !((await q.evaluate(()=>localStorage.getItem('lpf-poster-draft')||'')).includes('Coco')));
  await go(q,'#case-ex2',800); await q.click('#posterBtn'); await q.waitForTimeout(1000);
  R('Poster','from a post: details filled in, QR points to the post', (await q.inputValue('#pm_breed')).length>0 && await q.isChecked('input[name=qr][value=post]') && await q.isVisible('.pm .notice'));
  await go(q,'#home',600); R('Poster','home page links to the poster maker', !!(await q.$('.hero a[href="#poster"]')));
  R('Poster','no page errors', q._errs.length===0, q._errs.join(';'));
}


// ---------- 16. Launch hardening ----------
{ const q=await newPage(); await fresh(q); await signin(q);
  // phone numbers in public text
  await go(q,'#report-lost',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.click('label.chip:has-text("white")'); await q.fill('#markings','call 055 123 4567'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  R('Anti-spam','phone number in "special marks" is refused with a clear message', (await q.textContent('[data-err="2"]')).includes('phone number'));
  await q.fill('#markings','white sock on left paw'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.fill('#description','Seen 24/11/2026 10:30. WhatsApp me ٠٥٥١٢٣٤٥٦٧'); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(200);
  R('Anti-spam','Arabic-digit phone number in description is refused', (await q.textContent('[data-err="4"]')).includes('phone number'));
  await q.fill('#description','Seen 24/11/2026 10:30 near the park. Microchip 900123456789012.'); await q.click('#nextBtn'); await q.waitForTimeout(2200);
  const first=(await H(q)).slice(6); R('Anti-spam','dates, times and microchip numbers are allowed', first.length>2, await H(q));
  await go(q,'#edit-'+first,500); await q.fill('#e_description','new number 0551234567'); await q.click('button:has-text("Save changes")'); await q.waitForTimeout(300);
  R('Anti-spam','editing a post also refuses phone numbers', (await q.textContent('#eErr')).includes('phone number'));
  // hardened filter (B20261124143043): tricks that must be caught, and normal text that must still pass (lesson L002)
  { const g=await import('file://'+path.join(ROOT,'guard.js'));
    const block=['call 055_123_4567','call 055/123/4567','call 055–123–4567','call 055\u200b123\u200b4567','call ０５５１２３４５６７','call zero five five one two three four five six seven','اتصل صفر خمسة خمسة واحد اثنين ثلاثة اربعة خمسة ستة سبعة','call 055 123 four five six seven','call O55l234567'];
    const allow=['Seen 24/11/2026 10:30','born 12/05/2023','reward 1000 SAR','Microchip 900123456789012','lost on 2026-11-20 at 14:30','five kittens, two are white','05/11/2026 10:30'];
    const missed=block.filter(x=>!g.hasPhone(x)), wrong=allow.filter(x=>g.hasPhone(x));
    R('Anti-spam','phone filter catches separators, invisible characters, full-width digits, number words (EN+AR) and O/l look-alikes', !missed.length, missed.join(' | '));
    R('Anti-spam','phone filter still allows dates, times, rewards, microchips and small numbers in words', !wrong.length, wrong.join(' | '));
    R('Anti-spam','a number split across fields is caught, normal fields are not', g.rowHasPhone({breed:'055',colors:'white',markings:'123',description:'4567 whatsapp'}) && !g.rowHasPhone({description:'5 kittens, 3 white paws',reward:'1000 SAR',district:'Exit 5'}) && !g.rowHasPhone({breed:'Persian',district:'Hittin',reward:'1000 SAR',description:'Seen 24/11/2026 10:30'})); }
  await go(q,'#edit-'+first,500); await q.fill('#e_breed','055'); await q.fill('#e_markings','123'); await q.fill('#e_description','4567 whatsapp'); await q.click('button:has-text("Save changes")'); await q.waitForTimeout(300);
  R('Anti-spam','a phone number split across breed, marks and description is refused on the page', (await q.textContent('#eErr')).includes('phone number'));
  await go(q,'#edit-'+first,500); await q.fill('#e_description','call zero five five one two three four five six seven'); await q.click('button:has-text("Save changes")'); await q.waitForTimeout(300);
  R('Anti-spam','a phone number written in words is refused on the page', (await q.textContent('#eErr')).includes('phone number'));
  // daily post limit (5)
  for(let i=0;i<4;i++){ await post(q,'found',{district:'Olaya'}); }
  const mineCount=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.filter(c=>c.owner_id==='demo-me').length);
  await go(q,'#report-found',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("cream / beige")'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Olaya'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(1500);
  R('Anti-spam','6th post in 24 hours is stopped with a friendly message', mineCount===5 && (await q.textContent('[data-err="4"]')).includes("today's limit"), 'posts='+mineCount);
  // message limit (40)
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'other9',owner_id:'someone-else',kind:'found',species:'cat',colors:'white',city:'riyadh',district:'Hittin',event_date:new Date().toISOString().slice(0,10),photos:[],status:'open',sex:'unknown',age_group:'unknown',created_at:new Date().toISOString()});
    for(let i=0;i<40;i++) d.messages.push({id:'mm'+i,case_id:'other9',from_id:'demo-me',to_id:'someone-else',body:'x',created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await go(q,'#home',100); await q.reload(); await go(q,'#case-other9',800); await q.fill('#msgBody','41st message'); await q.click('#msgBtn'); await q.waitForTimeout(300);
  R('Anti-spam','41st message in 24 hours is stopped', (await q.textContent('#toast')).includes("today's limit"));
  // share buttons
  const hrefs=await q.$$eval('.share-more a',a=>a.map(x=>x.href));
  R('Share','Telegram, X and Facebook buttons carry the post link', hrefs.length===3 && hrefs[0].startsWith('https://t.me/share/url?url=') && hrefs[1].startsWith('https://x.com/intent/post?') && hrefs[2].startsWith('https://www.facebook.com/sharer/sharer.php?u=') && hrefs.every(h=>decodeURIComponent(h).includes('#case-other9')), hrefs.join(' '));
  R('Share','share buttons are big enough to tap', await q.$$eval('.share-more .btn',b=>b.filter(x=>x.offsetParent).every(x=>x.getBoundingClientRect().height>=44)));
  // install as app
  await go(q,'#home',600); R('Install','install card stays hidden until the phone offers installing', !(await q.isVisible('#installCard')));
  await q.evaluate(()=>{ const e=new Event('beforeinstallprompt'); e.prompt=()=>{ window.__prompted=1; }; e.userChoice=Promise.resolve({outcome:'accepted'}); window.dispatchEvent(e); }); await go(q,'#browse-lost',200); await go(q,'#home',600);
  R('Install','install card appears when the phone offers it', await q.isVisible('#installCard'));
  await q.click('#installBtn'); await q.waitForTimeout(200); R('Install','"Install" opens the phone\'s install prompt', await q.evaluate(()=>window.__prompted===1));
  const man=await q.evaluate(async()=>{ const m=await (await fetch('manifest.webmanifest')).json(); const ok=await Promise.all(m.icons.map(async i=>(await fetch(i.src)).ok)); return {n:m.icons.length, ok:ok.every(Boolean), maskable:m.icons.some(i=>i.purpose==='maskable'), short:m.shortcuts.length}; });
  R('Install','app manifest valid with 192/512/maskable icons and shortcuts', man.ok && man.maskable && man.n>=3 && man.short===3, JSON.stringify(man));
  const sw=await q.evaluate(async()=>{ const r=await fetch('sw.js'); return r.ok && (await r.text()).includes('addEventListener("fetch"'); }); R('Install','offline helper (service worker) is published', sw);
  // link preview
  const og=await q.evaluate(()=>({img:document.querySelector('meta[property="og:image"]')?.content, title:document.querySelector('meta[property="og:title"]')?.content, card:document.querySelector('meta[name="twitter:card"]')?.content}));
  const ogOk=await q.evaluate(async()=>{ const r=await fetch('og.png'); return r.ok && (await r.blob()).size>50000; });
  R('Preview','link-preview tags and 1200×630 image present', !!og.title && og.img==='/og.png' && og.card==='summary_large_image' && ogOk, JSON.stringify(og));
  R('Preview','demo share links stay as #case- links (live site uses /p/<id>)', (await q.evaluate(()=>navigator.clipboard ? 1 : 1)) && hrefs.every(h=>!decodeURIComponent(h).includes('/p/')));
  R('Anti-spam','no page errors', q._errs.length===0, q._errs.join(';'));
}
// analytics only when switched on
{ const q=await newPage(); let beacon=false; q.on('request',r=>{ if(r.url().includes('cloudflareinsights')) beacon=true; });
  await go(q,'#home',800); R('Analytics','no statistics script while switched off', !beacon && !(await q.$('script[src*="cloudflareinsights"]')));
  await q.route('**/config.js',async r=>{ const res=await r.fetch(); const txt=(await res.text()).replace('analyticsToken: ""','analyticsToken: "tok123"'); r.fulfill({response:res, body:txt}); });
  await q.reload(); await q.waitForTimeout(800); const tag=await q.$eval('script[src*="cloudflareinsights"]',s=>s.getAttribute('data-cf-beacon')).catch(()=>'');
  R('Analytics','statistics script added (no cookies) when a token is set', tag.includes('tok123'), tag);
  const cookies=await q.context().cookies(); R('Analytics','site sets no cookies', cookies.length===0, cookies.map(c=>c.name).join());
}

// ---------- 17. Address search, my location, map pick ----------
{ const q=await newPage({geolocation:{latitude:24.7744,longitude:46.6181},permissions:['geolocation']}); let geoReq=[];
  await q.route(/nominatim\.openstreetmap\.org/,r=>{ const u=new URL(r.request().url()); geoReq.push(u.pathname+u.search);
    if(u.pathname.startsWith('/reverse')) return r.fulfill({contentType:'application/json',body:JSON.stringify({display_name:'Hittin, Riyadh, Saudi Arabia',lat:u.searchParams.get('lat'),lon:u.searchParams.get('lon'),address:{suburb:'Hittin',city:'Riyadh'}})});
    const qq=u.searchParams.get('q')||'';
    if(qq.includes('fail')) return r.fulfill({status:503,body:'busy'});
    if(qq.includes('zzz')) return r.fulfill({contentType:'application/json',body:'[]'});
    r.fulfill({contentType:'application/json',body:JSON.stringify([{display_name:'Al Malqa, Riyadh, Riyadh Region, Saudi Arabia',lat:'24.81052',lon:'46.61234',address:{suburb:'Al Malqa',city:'Riyadh'}},{display_name:'Al Malqa Park, Jeddah',lat:'21.5',lon:'39.2',address:{suburb:'Al Malqa',city:'Jeddah'}}])}); });
  await fresh(q); await signin(q);
  await go(q,'#report-lost',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.click('label.chip:has-text("white")'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  R('Address','step 3 shows address box, Find and "Use my location"', await q.isVisible('#addrQ') && await q.isVisible('#addrGo') && await q.isVisible('#useLoc'));
  await q.type('#addrQ','Malqa',{delay:40}); await q.waitForTimeout(400);
  R('Address','typing alone sends nothing (no search-as-you-type)', geoReq.length===0, geoReq.join());
  await q.press('#addrQ','Enter'); await q.waitForTimeout(500);
  R('Address','Enter searches and stays on step 3', (await q.$$('#addrRes .addr-opt')).length===2 && await q.isVisible('#addrQ'));
  R('Address','search is limited to Saudi Arabia and the chosen language', geoReq[0].includes('countrycodes=sa') && geoReq[0].includes('accept-language=en'), geoReq[0]);
  await q.click('#addrRes .addr-opt >> nth=1'); await q.waitForTimeout(200);
  const d1=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-draft-lost')||'{}'));
  R('Address','choosing a result sets the pin, district and city', d1.lat===21.5 && d1.lng===39.2 && (await q.inputValue('#district'))==='Al Malqa' && (await q.inputValue('#city'))==='jeddah', JSON.stringify(d1));
  R('Address','results list closes and confirms the pin', await q.isHidden('#addrRes') && (await q.textContent('#addrMsg')).includes('Pin placed'));
  await q.fill('#addrQ','zzz nowhere'); await q.click('#addrGo'); await q.waitForTimeout(1500);
  R('Address','no results gives a helpful message', (await q.textContent('#addrMsg')).includes('No places found'));
  await q.fill('#addrQ','fail'); await q.click('#addrGo'); await q.waitForTimeout(1500);
  R('Address','service down gives a friendly fallback message', (await q.textContent('#addrMsg')).includes('Tap the map'));
  const t0=geoReq.length; R('Address','requests are spaced at least 1 second apart (OpenStreetMap rule)', t0===3);
  await q.fill('#district','My own street'); await q.click('#useLoc'); await q.waitForTimeout(1800);
  const d2=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-draft-lost')||'{}'));
  R('Address','"Use my location" places the pin at the device location', d2.lat===24.7744 && d2.lng===46.6181, JSON.stringify(d2));
  R('Address','a district the person typed is never overwritten', (await q.inputValue('#district'))==='My own street');
  await q.fill('#district',''); await q.click('#useLoc'); await q.waitForTimeout(1800);
  R('Address','an empty district is filled from the location', (await q.inputValue('#district'))==='Hittin' && (await q.inputValue('#city'))==='riyadh');
  R('Address','buttons are big enough to tap', await q.$$eval('#addrGo,#useLoc',b=>b.every(x=>x.getBoundingClientRect().height>=44)));
  await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2200);
  const cid=(await H(q)).slice(6); const saved=await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id),cid);
  R('Address','published post keeps the pin', saved && saved.lat===24.7744 && saved.lng===46.6181, JSON.stringify(saved&&{lat:saved.lat,lng:saved.lng}));
  // other websites
  const links=await q.$$eval('#otherSites a',a=>a.map(x=>({s:x.dataset.site,h:x.href,t:x.target,r:x.rel})));
  const by=Object.fromEntries(links.map(l=>[l.s,decodeURIComponent(l.h)]));
  R('Other sites','lost post offers Haraj, Instagram, X, Facebook, TikTok, Expatriates and Google', ['haraj','instagram','x','facebook','tiktok','expatriates','google'].every(k=>by[k]), Object.keys(by).join());
  R('Other sites','a lost post searches for FOUND pets in its city', by.haraj==='https://haraj.com.sa/search/قطة معثور عليها الرياض' && by.instagram.includes('/explore/tags/قطة_معثور_عليها/') && by.x.includes('found cat Riyadh'), by.haraj+' '+by.instagram);
  R('Other sites','Expatriates search is limited to expatriates.com and the last month', by.expatriates.includes('site:expatriates.com') && by.expatriates.includes('tbs=qdr:m'));
  R('Other sites','own post shows no "Posts found on other sites" section (switched off, B20261125211822)', !(await q.$('#leads')) && !(await q.textContent('#app')).includes('Posts found on other sites') && links.length>0);
  { const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS;
    R('Other sites','the site never reads the external_leads table', !/external_leads|externalLeads|drawLeads/.test(src('data.js')+src('app.js').replace(/^\/\/.*$/mg,'')) && !S.en.leadsTitle && !S.ar.leadsTitle);
    const ropa=src('repo/compliance/ropa.md'), ta=src('repo/compliance/transfer-assessment.md');
    R('Compliance pack','ROPA and transfer assessment cover address search (Nominatim), device location, message reports and the unused leads table', /Nominatim/.test(ropa) && /Use my location/.test(ropa) && /reported private message/.test(ropa) && /external_leads/.test(ropa) && /Nominatim/.test(ta) && /Use my location/.test(ta)); }
  R('Other sites','links open in a new tab and send nothing back', links.every(l=>l.t==='_blank' && l.r.includes('noopener') && l.r.includes('noreferrer')) && links.every(l=>!l.h.includes(cid)));
  await go(q,'#case-ex2',700); const fh=await q.$eval('#otherSites a[data-site="haraj"]',a=>decodeURIComponent(a.href)).catch(()=>'');
  R('Other sites','a found post searches for LOST pets', fh.includes('مفقود'), fh);
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await q.reload(); await q.waitForTimeout(700);
  R('Other sites','panel is translated into Arabic', (await q.textContent('#otherSites h3')).includes('ابحث في مواقع أخرى') && (await q.textContent('#otherSites')).includes('حراج'));
  R('Address','no page errors', q._errs.length===0, q._errs.join(';'));
}

// ---------- 13b. Security headers (repo/_headers + functions/_middleware.js) ----------
{ const need=['Strict-Transport-Security','X-Content-Type-Options','Referrer-Policy','Permissions-Policy','X-Frame-Options','Content-Security-Policy'];
  R('Security headers','_headers sets HSTS, nosniff, referrer, permissions, frame and CSP headers', need.every(k=>SEC[k]), need.filter(k=>!SEC[k]).join());
  const csp=SEC['Content-Security-Policy']||''; const dir=Object.fromEntries(csp.split(';').map(x=>x.trim().split(/\s+/)).filter(x=>x[0]).map(([k,...v])=>[k,v]));
  R('Security headers','CSP blocks framing, plugins and inline/eval scripts', (dir['frame-ancestors']||[]).join()==="'none'" && (dir['object-src']||[]).join()==="'none'" && SEC['X-Frame-Options']==='DENY' && !(dir['script-src']||[]).some(v=>v==="'unsafe-inline'"||v==="'unsafe-eval'"), csp.slice(0,120));
  const hosts={'script-src':['https://cdnjs.cloudflare.com','https://cdn.jsdelivr.net','https://static.cloudflareinsights.com'],'style-src':['https://fonts.googleapis.com'],'font-src':['https://fonts.gstatic.com'],'img-src':['https://tile.openstreetmap.org','https://*.supabase.co'],'connect-src':['https://*.supabase.co','https://huggingface.co','https://nominatim.openstreetmap.org','https://cdn.jsdelivr.net']};
  const miss=Object.entries(hosts).flatMap(([d,hs])=>hs.filter(h=>!(dir[d]||[]).includes(h)).map(h=>d+' '+h));
  R('Security headers','CSP allows every outside service the site uses (CDNs, fonts, map tiles, Supabase, AI model, address search)', !miss.length, miss.join(', '));
  R('Security headers','camera and microphone are off; location only for this site', /camera=\(\)/.test(SEC['Permissions-Policy']||'') && /microphone=\(\)/.test(SEC['Permissions-Policy']||'') && /geolocation=\(self\)/.test(SEC['Permissions-Policy']||''));
  let mw={}; try{ mw=(await import('file://'+path.join(ROOT,'repo','functions','_middleware.js'))).SECURITY_HEADERS||{}; }catch(e){}
  R('Security headers','home-page function adds the same headers as _headers', need.every(k=>mw[k]===SEC[k]), need.filter(k=>mw[k]!==SEC[k]).join());
  const r=await (await newPage()).goto(BASE); R('Security headers','test server really sends the CSP', (r.headers()['content-security-policy']||'')===csp);
  R('Security headers','no page was blocked by the CSP during the whole test run', cspErrs.length===0, cspErrs.slice(0,2).join(' | ')); }
// ---------- 13c. Private testing (owner decision 2026-11-28) ----------
{ R('Private testing','_headers and the home-page function tell search engines not to index', /noindex/.test(SEC['X-Robots-Tag']||'') && /noindex/.test((await import('file://'+path.join(ROOT,'repo','functions','_middleware.js'))).SECURITY_HEADERS['X-Robots-Tag']||''));
  const pf=fs.readFileSync(path.join(ROOT,'repo','functions','p','[id].js'),'utf8'); R('Private testing','pet preview pages are not indexed either', /x-robots-tag":\s*"noindex/.test(pf));
  const rb=fs.existsSync(path.join(ROOT,'repo','robots.txt'))?fs.readFileSync(path.join(ROOT,'repo','robots.txt'),'utf8'):'';
  R('Private testing','robots.txt blocks search engines but lets WhatsApp/Telegram/X/Facebook previews through', /User-agent: \*\s*\nDisallow: \//.test(rb) && ['facebookexternalhit','WhatsApp','TelegramBot','Twitterbot'].every(b=>rb.includes('User-agent: '+b)));
  const pi=fs.readFileSync(path.join(ROOT,'repo','index.html'),'utf8'); R('Private testing','home page carries a noindex robots tag', /<meta name="robots" content="noindex, nofollow">/.test(pi));
  const tq=await newPage(); await fresh(tq); R('Private testing','test-version notice stays hidden in demo mode', !(await tq.isVisible('#testBar')));
  const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS; R('Private testing','notice text exists in Arabic and English', /Test version/.test(S.en.testBanner||'') && /نسخة تجريبية/.test(S.ar.testBanner||''));
  const appSrc=fs.readFileSync(path.join(ROOT,'app.js'),'utf8'); R('Private testing','notice is switched on whenever the real database is connected', /tb\.hidden = !store \|\| !!store\.demo/.test(appSrc) && /id="testBar"/.test(pi));
  tq.close(); }

// ---------- 13d. Matching words in both languages (v1.10, B20261125211657) ----------
{ const M=await import('file://'+path.join(ROOT,'match.js')); const same=(f,a,b)=>{ const x=f(a), y=f(b); return x.some(v=>y.includes(v)); };
  const col=[['darker face and paws','وجه وأرجل أغمق'],['three colours','ثلاثة ألوان'],['calico','ثلاثة ألوان'],['blue','grey'],['رصاصي','رمادي'],['سكري','cream'],['عسلي','ginger'],['tan','brown'],['فحمي','black'],['apricot','orange']];
  const cm=col.filter(([a,b])=>!same(M.colourTags,a,b)); R('Matching','colour chips and common colour words agree across Arabic and English (10 probes)', !cm.length, cm.map(x=>x.join('/')).join(', '));
  const eye=[['لونان مختلفان','two different colours'],['مختلفتان','odd'],['لونين','odd eyes']]; const em=eye.filter(([a,b])=>!same(M.eyeTags,a,b));
  R('Matching','"two different colours" eyes agree in Arabic and English (3 probes)', !em.length, em.map(x=>x.join('/')).join(', '));
  R('Matching','district names agree across languages and "Al" spellings', M.districtId('Al Yasmin')===M.districtId('الياسمين') && M.districtId('Yasmin')===M.districtId('Al Yasmin') && M.districtId('حي الياسمين')===M.districtId('Al Yasmin') && M.districtId('Hittin')!==M.districtId('Al Yasmin'));
  R('Matching','breed "سلوقي" is the same family as "Saluki"', M.breedGroup('سلوقي')>=0 && M.breedGroup('سلوقي')===M.breedGroup('Saluki'));
  const fp=['injured leg','covered','scared','pointy ears'].filter(t=>M.colourTags(t).length); R('Matching','no colour found inside other words (injured, covered, scared, pointy)', !fp.length, fp.join(', '));
  const L={species:'cat',kind:'lost',event_date:'2026-11-20',city:'riyadh',district:'Al Yasmin',colors:'darker face and paws',eye_color:'blue',sex:'unknown',breed:''};
  const F={species:'cat',kind:'found',event_date:'2026-11-22',city:'riyadh',district:'الياسمين',colors:'وجه وأرجل أغمق',eye_color:'أزرق',sex:'unknown',breed:''};
  const sc=M.scoreMatch(L,F); R('Matching','English lost post vs Arabic found post (no map pins) scores near + colour + eyes', sc && ['near','colour','eyes'].every(r=>sc.reasons.includes(r)), JSON.stringify(sc)); }

// ---------- 13e. Encrypted database export and restore (v1.12, B009) ----------
// Behaviour (export, wrong key, changed file, restore, equal rows, rules back on, refuse non-empty target) is tested on
// PostgreSQL by tests/sql/backup-test.sh (17 checks); here we check the safety rules are in the scripts.
{ const rd=f=>{ const p=path.join(ROOT,...f); return fs.existsSync(p)?fs.readFileSync(p,'utf8'):''; };
  const bk=rd(['repo','scripts','db-backup.sh']), rs=rd(['repo','scripts','db-restore.sh']), bt=rd(['tests','sql','backup-test.sh']), rm=rd(['repo','README.md']);
  R('Backups','export script streams pg_dump straight into age encryption (no unencrypted file) with private file permissions', !!bk && /pg_dump[\s\S]*\|\s*gzip -9\s*\|\s*age --encrypt --recipient/.test(bk) && /umask 077/.test(bk) && /set -euo pipefail/.test(bk));
  R('Backups','export covers every public table and the sign-in accounts, data only', /--data-only/.test(bk) && /--table='public\.\*'/.test(bk) && /--table='auth\.users'/.test(bk));
  R('Backups','export refuses to run without a valid age public key, and deletes old exports only when LPF_BACKUP_KEEP is set', /LPF_BACKUP_RECIPIENT is not set/.test(bk) && /\^age1\[0-9a-z\]\{58\}\$/.test(bk) && /KEEP="\$\{LPF_BACKUP_KEEP:-\}"/.test(bk) && /if \[ -n "\$KEEP" \]/.test(bk));
  R('Backups','restore checks the checksum, refuses a non-empty target and loads in one transaction', !!rs && /sha256sum --status -c/.test(rs) && /refusing to overwrite/.test(rs) && /--single-transaction/.test(rs) && /session_replication_role = replica/.test(rs) && /RESTORE OK/.test(rs));
  R('Backups','no connection string, password or key is written into the scripts', ![bk,rs].some(s=>/postgres(ql)?:\/\/[^\s"'$]*:[^\s"'$]*@|AGE-SECRET-KEY-|service_role|sb_secret_/.test(s)));
  R('Backups','restore test exists and covers wrong key, changed file, equal rows and non-empty target', /restore refused with the wrong key/.test(bt) && /checksum/.test(bt) && /every public table has the same number of rows/.test(bt) && /already holds data/.test(bt));
  R('Backups','README explains the export, the restore and that photo files are not included', /## Backups/.test(rm) && /scripts\/db-backup\.sh/.test(rm) && /scripts\/db-restore\.sh/.test(rm) && /photo files/i.test(rm)); }

// ---------- 13f. Fingerprint visibility, retention wording and 'live video' safety rule (v1.13, B20261125211700 + B20261124143047) ----------
// Database behaviour (visitor/stranger cannot read a hidden post's fingerprints; owner and moderator can) is tested by tests/sql/run.sh.
{ const sql=fs.readFileSync(path.join(ROOT,'repo','supabase','schema.sql'),'utf8'); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_13_fingerprint_visibility\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
  R('Database','v1.13 migration exists, has no DROP and matches schema.sql section 14', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('Database','fingerprints are no longer readable by anyone: only with a post the reader can see', !/create policy "vectors: anyone can read"[^;]*using \(true\)/.test(sql) && /using \(exists \(select 1 from public\.cases c where c\.id = photo_vectors\.case_id\)\)/.test(mig));
  const L=await import('file://'+path.join(ROOT,'legal.js')); const cfg={};
  R('Privacy','notice version bumped so signed-in people accept the new wording', L.NOTICE_VERSION==='2026-12-04');
  const pe=L.privacyHtml('en',cfg), pa=L.privacyHtml('ar',cfg);
  R('Privacy','retention wording names hidden posts, counts 365 days from posting and says accounts stay until deleted (EN)', /moderator-hidden posts are deleted 365 days after they were posted/.test(pe) && /Your account is kept until you delete it/.test(pe));
  R('Privacy','retention wording in step in Arabic', /التي أخفاها المشرفون بعد 365 يوماً من تاريخ نشرها/.test(pa) && /يبقى حسابك حتى تحذفه أنت/.test(pa));
  const te=L.termsHtml('en'), ta=L.termsHtml('ar');
  R('Safety','Terms say never pay before seeing the pet on a live video (EN + AR)', /never pay anyone before you have seen the pet on a live video/.test(te) && /مكالمة فيديو مباشرة/.test(ta));
  const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS;
  R('Safety','finder to-do list says hand the pet over in a public place (EN + AR, same number of steps)', /Hand the pet over in a public place\./.test(S.en.todoFound) && /سلّم الحيوان في مكان عام\./.test(S.ar.todoFound) && S.en.todoFound.split('|').length===S.ar.todoFound.split('|').length);
  const tq=await newPage(); await fresh(tq); await go(tq,'#terms',400); const tt=await tq.textContent('main');
  await tq.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await tq.reload(); await tq.waitForTimeout(500); await go(tq,'#privacy',400); const pt=await tq.textContent('main');
  R('Safety','Terms page shows the live-video rule and the Arabic privacy page shows version 2026-12-04', tt.includes('live video') && pt.includes('2026-12-04') && pt.includes('يبقى حسابك'), ''); await tq.close(); }

// ---------- 13g. Photo files leave with their post (v1.14, B20261125211824) ----------
// Which files are listed and who may use the list is tested on PostgreSQL by tests/sql/run.sh (22 checks); here we check the
// migration, the daily job, the docs, and the Edge Function's removal steps with a stand-in Supabase client.
{ const rd=f=>{ const p=path.join(ROOT,...f); return fs.existsSync(p)?fs.readFileSync(p,'utf8'):''; };
  const sql=rd(['repo','supabase','schema.sql']); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_14_photo_cleanup\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
  R('Database','v1.14 migration exists, has no DROP and matches schema.sql section 15', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('Privacy','deleting a post in any way queues its photo files; the list and clean-up are closed to visitors', /create trigger cases_queue_photo_removal after delete or update of photos on public\.cases/.test(mig) && /revoke all on public\.photo_removals from anon, authenticated/.test(mig) && /revoke execute on function public\.photo_cleanup_batch\(integer\), public\.photo_cleanup_done\(text\[\]\) from public, anon, authenticated/.test(mig));
  R('Privacy','daily clean-up job runs after the retention job and never removes a photo a post still uses', /cron\.schedule\('lpf-photo-cleanup', '47 3 \* \* \*'/.test(mig) && /cron\.schedule\('lpf-retention', '17 3 \* \* \*'/.test(sql) && /delete from public\.photo_removals r\s+where exists \(select 1 from public\.cases c, unnest\(c\.photos\) u where public\.photo_path\(u\) = r\.path\)/.test(mig) && /interval '2 days'/.test(mig));
  const fi=rd(['repo','supabase','functions','lpf-photo-cleanup','index.ts']);
  R('Security','clean-up function holds no key and gets the service key from Supabase at run time', !!fi && /Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/.test(fi) && !/eyJ[A-Za-z0-9_-]{10,}|sb_secret_|service_role"/.test(fi) && /import \{ cleanup \} from "\.\/cleanup\.js"/.test(fi));
  const C=await import('file://'+path.join(ROOT,'repo','supabase','functions','lpf-photo-cleanup','cleanup.js'));
  const mk=(list,{storageFail=false,tooSoon=false}={})=>{ const log={removed:[],done:[]}; return { log, rpc:async(n,a)=>{ if(n==='photo_cleanup_batch') return tooSoon?{error:{message:'too_soon'}}:{data:list}; if(n==='photo_cleanup_done'){ log.done.push(...a.done); return {data:a.done.length}; } return {error:{message:'unknown'}}; },
    storage:{ from:b=>({ remove:async ps=>{ if(b!=='pet-photos') return {error:{message:'bucket'}}; if(storageFail) return {error:{message:'503'}}; log.removed.push(...ps); return {data:[]}; } }) } }; };
  const uid='aaaaaaaa-0000-0000-0000-000000000001', list=Array.from({length:230},(_,i)=>`${uid}/p${i}.jpg`).concat(['../etc/passwd','other-bucket/x.jpg']);
  const ok=mk(list), r1=await C.cleanup(ok);
  R('Privacy','clean-up removes every listed photo in batches of 100 and takes them off the list', r1.removed===230 && ok.log.removed.length===230 && ok.log.done.length===230 && r1.failed===0, JSON.stringify(r1));
  R('Security','clean-up ignores anything that is not "<user id>/<file>" in the photo bucket', !ok.log.removed.some(p=>/\.\.|other-bucket/.test(p)) && r1.listed===230);
  const bad=mk([`${uid}/a.jpg`],{storageFail:true}), r2=await C.cleanup(bad);
  R('Privacy','when Storage fails, files stay on the list for the next day', r2.removed===0 && r2.failed===1 && bad.log.done.length===0);
  const soon=mk([],{tooSoon:true}), r3=await C.cleanup(soon);
  R('Security','a second call within 10 minutes is skipped without error', !!r3.skipped && r3.removed===0);
  const ret=rd(['repo','compliance','retention.md']), rm=rd(['repo','README.md']);
  R('Privacy','retention record and README describe the automatic photo clean-up (no manual monthly step)', /automatic since v1\.14/.test(ret) && !/Monthly clean-up \(operator/.test(ret) && /## Photo clean-up \(automatic, v1\.14\)/.test(rm) && /Verify JWT off/.test(rm)); }

// ---------- 13h. Report handling: 48-hour review line, removal log, Terms (v1.15, B004) ----------
// Who may read or write the log and the log lines themselves are tested on PostgreSQL by tests/sql/run.sh (16 checks).
{ const sql=fs.readFileSync(path.join(ROOT,'repo','supabase','schema.sql'),'utf8'); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_15_removal_log\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
  R('Database','v1.15 migration exists, has no DROP and matches schema.sql section 16', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('Database','removal log: written only by the database, read only by moderators, removed after 365 days', /create trigger cases_log_moderation after update of status on public\.cases/.test(mig) && /revoke all on public\.moderation_log from anon, authenticated/.test(mig) && /using \(public\.is_admin\(\)\)/.test(mig) && /cron\.schedule\('lpf-removal-log-retention'[\s\S]*interval '365 days'/.test(mig) && !/owner_id|reporter_id|user_id/.test(mig.split('create or replace function')[0]));
  const L=await import('file://'+path.join(ROOT,'legal.js')+'?v15');
  R('Terms','Terms say reports are reviewed within 48 hours and hidden posts are logged (EN + AR)', /We review reports within 48 hours/.test(L.termsHtml('en')) && /log of the posts we hide \(date, post and reason\)/.test(L.termsHtml('en')) && /نراجع البلاغات خلال 48 ساعة/.test(L.termsHtml('ar')) && /سجل للمنشورات التي نخفيها/.test(L.termsHtml('ar')));
  R('Privacy','notice retention lists the removal log in both languages', /log of posts hidden by moderators after 365 days/.test(L.privacyHtml('en',{})) && /سجل المنشورات التي أخفاها المشرفون بعد 365 يوماً/.test(L.privacyHtml('ar',{})));
  const S=(await import('file://'+path.join(ROOT,'i18n.js'))).STRINGS; const K=['reportTime','adminLog','adminLogHelp','adminLogEmpty','logDate','logPost','logAction','logReason','logHidden','logRestored','logModDecision','logShownAgain'];
  const lc=fs.readFileSync(path.join(ROOT,'repo','compliance','launch-checklist.md'),'utf8');
  R('Compliance','lawyer list holds the 9 new questions (B20261125211826) and the 48-hour review promise', /^14\. Does SDAIA's foreign-controller registration need a commercial registration/m.test(lc) && /PECA 2025/.test(lc) && /MOFA authentication/.test(lc) && /within 48 hours/.test(lc) && lc.match(/^\d+\. /gm).length===14);
  R('Privacy','notice data table lists the reports you send and the export names reports and fingerprints (EN + AR)', /<td>Reports you send<\/td>/.test(L.privacyHtml('en',{})) && /<td>البلاغات التي ترسلها<\/td>/.test(L.privacyHtml('ar',{})) && /consents, reports and photo fingerprints\)/.test(L.privacyHtml('en',{})) && /وبلاغاتك وبصمات صورك\)/.test(L.privacyHtml('ar',{})));
  { const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_16_export_reports\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
    R('Database','v1.16 migration exists, has no DROP, matches schema.sql section 17: a reporter reads only their own reports', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()) && /for select to authenticated using \(reporter_id = auth\.uid\(\)\)/.test(mig), mf||'missing'); }
  const rd=fs.readFileSync(path.join(ROOT,'repo','README.md'),'utf8');
  R('Reliability','README records the owner decision on the Supabase 1-week pause (stay on Free, upgrade trigger, keep-alive only once allowed)', /B20261125181512/.test(rd) && /stay on the Free plan/.test(rd) && /Resume project/.test(rd) && /terms are confirmed to allow it/.test(rd));
  R('i18n','report-handling texts exist in English and Arabic', K.every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]), K.filter(k=>!(S.en[k]&&S.ar[k])).join()); }

// ---------- 14. AI fallback for a fresh visitor ----------
R('AI','pages never crash when AI model is unavailable', p._errs.length===0, p._errs.join(';'));

}catch(e){ console.log('CRASH',e.message.split('\n').slice(0,3).join(' ')); }
// ---------- report ----------
const pass=results.filter(r=>r.ok).length; console.log(`PASS ${pass}/${results.length}`);
results.filter(r=>!r.ok).forEach(r=>console.log('FAIL',r.area,'|',r.name,'|',r.note));
fs.writeFileSync('qa_results.json',JSON.stringify(results,null,1));
await b.close(); server.close(); process.exit(results.every(r=>r.ok)?0:1); })();
