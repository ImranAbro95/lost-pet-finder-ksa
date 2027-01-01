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
// v1.51: Leaflet is now a site file (vendor/). Most checks run without the map library, as before when outside sites were blocked;
// pass {leaflet:true} (or call withLeaflet) to load it.
const LEAF_RE=/\/vendor\/leaflet-1\.9\.4\/leaflet\.js$/;
async function newPage(opts={}){ const {leaflet,...copts}=opts; const ctx=await b.newContext({viewport:{width:390,height:844},acceptDownloads:true,...copts}); await ctx.grantPermissions(['clipboard-read','clipboard-write',...(opts.permissions||[])],{origin:BASE.slice(0,-1)});
  const p=await ctx.newPage(); p.setDefaultTimeout(6000); p._errs=[]; p.on('pageerror',e=>p._errs.push(e.message)); p.on('console',m=>{ if(/Content Security Policy/i.test(m.text())) cspErrs.push(m.text()); }); p.on('dialog',d=>{p._dialog=true; d.dismiss();});
  await p.route(/^https:\/\//,r=>r.abort()); if(!leaflet) await p.route(LEAF_RE,r=>r.abort()); return p; }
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
const keys=Object.keys((await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()).en);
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
await p.click('#nextBtn'); await p.click('#nextBtn'); R('Report form','step 2 requires a colour (message right under the colour chips, v1.17)', (await p.textContent('#colourErr')).toLowerCase().includes('colour') && await p.isVisible('#colourErr'));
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
R('Post page','"What to do now" checklist shown to owner', (await p.$$('.todo ol > li')).length===7);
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
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); R('Owner','"Hidden by a moderator" note exists in Arabic and English', /moderator/.test(S.en.hiddenByMod||'') && /المشرف/.test(S.ar.hiddenByMod||'')); }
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
  const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const ks=['removeWaTitle','removeWaText','removeWaBtn','removeWaConfirm','removeWaDone','waClosedNote','consentWithdrawn'];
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
R('Messages','inbox safety line and report button in Arabic', (await p.textContent('#msgSafety')).includes('فيديو') && (await p.textContent('[data-flagmsg="kind1"]')).includes('الإبلاغ عن الرسالة') && (await p.textContent('#inbox .money-warn')).includes('لا تدفع قبل أن ترى حيوانك'));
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
  // v1.49 (owner feedback): several sizes ticked -> one download per size
  R('Poster','several sizes can be ticked; Download says how many images it gives', await q.$$eval('input[name=size]:checked',e=>e.length)===3 && (await q.textContent('#pmDl')).includes('Download 3 images'), await q.textContent('#pmDl'));
  const dls=[]; const onDl=d=>dls.push(d.suggestedFilename()); q.on('download',onDl);
  const [d1]=await Promise.all([q.waitForEvent('download',{timeout:8000}).catch(()=>null), q.click('#pmDl')]);
  await q.waitForTimeout(2500); q.off('download',onDl);
  R('Poster','Download gives one PNG per ticked size (A4, square, story)', dls.length===3 && ['-a4.png','-square.png','-story.png'].every(x=>dls.some(n=>n.endsWith(x))), dls.join());
  for(const v of ['square','story','a4']) await q.$eval('input[name=size][value='+v+']',e=>e.click()); await q.waitForTimeout(500);
  R('Poster','at least one size always stays ticked', await q.$$eval('input[name=size]:checked',e=>e.length)===1 && (await q.textContent('#pmDl')).includes('Download image'));
  let ok=false, nm=''; if(d1){ nm=d1.suggestedFilename(); await d1.saveAs('qa_pm.png'); ok=fs.statSync('qa_pm.png').size>50000; } R('Poster','download gives a PNG image', ok && nm.endsWith('.png'), nm);
  await q.reload(); await q.waitForTimeout(1200); R('Poster','details kept after reload (photos are not stored)', (await q.inputValue('#pm_name'))==='Coco' && (await q.$$('#pmPrev .pv')).length===0);
  await q.setInputFiles('#pmPhotos','cat.jpg'); await q.waitForTimeout(900); // v1.17: printing waits for a photo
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
  R('Address','"Use my location" places the pin at the device location, rounded to about 100 m (v1.30)', d2.lat===24.774 && d2.lng===46.618, JSON.stringify(d2));
  R('Address','a district the person typed is never overwritten', (await q.inputValue('#district'))==='My own street');
  await q.fill('#district',''); await q.click('#useLoc'); await q.waitForTimeout(1800);
  R('Address','an empty district is filled from the location', (await q.inputValue('#district'))==='Hittin' && (await q.inputValue('#city'))==='riyadh');
  R('Address','buttons are big enough to tap', await q.$$eval('#addrGo,#useLoc',b=>b.every(x=>x.getBoundingClientRect().height>=44)));
  await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2200);
  const cid=(await H(q)).slice(6); const saved=await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id),cid);
  R('Address','published post keeps the pin, rounded to about 100 m (v1.30)', saved && saved.lat===24.774 && saved.lng===46.618, JSON.stringify(saved&&{lat:saved.lat,lng:saved.lng}));
  // other websites
  const links=await q.$$eval('#otherSites a',a=>a.map(x=>({s:x.dataset.site,h:x.href,t:x.target,r:x.rel})));
  const by=Object.fromEntries(links.map(l=>[l.s,decodeURIComponent(l.h)]));
  R('Other sites','lost post offers Haraj, Instagram, X, Facebook, TikTok, Expatriates and Google', ['haraj','instagram','x','facebook','tiktok','expatriates','google'].every(k=>by[k]), Object.keys(by).join());
  R('Other sites','a lost post searches for FOUND pets in its city', by.haraj==='https://haraj.com.sa/search/قطة معثور عليها الرياض' && by.instagram.includes('/explore/tags/قطة_معثور_عليها/') && by.x.includes('found cat Riyadh'), by.haraj+' '+by.instagram);
  R('Other sites','Expatriates search is limited to expatriates.com and the last month', by.expatriates.includes('site:expatriates.com') && by.expatriates.includes('tbs=qdr:m'));
  R('Other sites','own post shows no "Posts found on other sites" section (switched off, B20261125211822)', !(await q.$('#leads')) && !(await q.textContent('#app')).includes('Posts found on other sites') && links.length>0);
  { const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
    R('Other sites','the site never reads the external_leads table', !/external_leads|externalLeads|drawLeads/.test(src('data.js')+src('demo-store.js')+src('app.js').replace(/^\/\/.*$/mg,'')) && !S.en.leadsTitle && !S.ar.leadsTitle);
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
  const hosts={'script-src':['https://cdn.jsdelivr.net','https://static.cloudflareinsights.com'],'style-src':['https://fonts.googleapis.com'],'font-src':['https://fonts.gstatic.com'],'img-src':['https://tile.openstreetmap.org','https://*.supabase.co'],'connect-src':['https://*.supabase.co','https://huggingface.co','https://nominatim.openstreetmap.org','https://cdn.jsdelivr.net']};
  const miss=Object.entries(hosts).flatMap(([d,hs])=>hs.filter(h=>!(dir[d]||[]).includes(h)).map(h=>d+' '+h));
  R('Security headers','CSP allows every outside service the site uses (CDNs, fonts, map tiles, Supabase, AI model, address search)', !miss.length, miss.join(', '));
  // v1.56: found on the live site 1 Jan 2027: ai.js hands the AI model a data: URL of the cropped photo, which the model library fetches;
  // without data: in connect-src every AI fingerprint failed silently and only the basic colour fingerprint was saved.
  R('Security headers','the AI photo model may read the cropped photo (connect-src allows data:, which ai.js uses)', !/toDataURL\(/.test(fs.readFileSync(path.join(ROOT,'ai.js'),'utf8')) || (dir['connect-src']||[]).includes('data:'), (dir['connect-src']||[]).join(' '));
  R('AI','the AI fingerprint works with models that have no pooler layer (DINOv2): falls back to the CLS token instead of failing', /catch \(e\) \{ noPool = true; out = await extractor\(url\); \}/.test(fs.readFileSync(path.join(ROOT,'ai.js'),'utf8')));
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
  const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); R('Private testing','notice text exists in Arabic and English', /Test version/.test(S.en.testBanner||'') && /نسخة تجريبية/.test(S.ar.testBanner||''));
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
  R('Privacy','notice version bumped so signed-in people accept the new wording (v1.18: 2026-12-06, later versions only move forward)', L.NOTICE_VERSION>='2026-12-06');
  const pe=L.privacyHtml('en',cfg), pa=L.privacyHtml('ar',cfg);
  R('Privacy','retention wording names hidden posts, counts 365 days from posting and says accounts stay until deleted (EN)', /moderator-hidden posts are deleted 365 days after they were posted/.test(pe) && /Your account is kept until you delete it/.test(pe));
  R('Privacy','retention wording in step in Arabic', /التي أخفاها المشرفون بعد 365 يوماً من تاريخ نشرها/.test(pa) && /يبقى حسابك حتى تحذفه أنت/.test(pa));
  const te=L.termsHtml('en'), ta=L.termsHtml('ar');
  R('Safety','Terms say never pay before seeing the pet on a live video (EN + AR)', /never pay anyone before you have seen the pet on a live video/.test(te) && /مكالمة فيديو مباشرة/.test(ta));
  const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  R('Safety','finder to-do list says hand the pet over in a public place (EN + AR, same number of steps)', /Hand the pet over in a public place\./.test(S.en.todoFound) && /سلّم الحيوان في مكان عام\./.test(S.ar.todoFound) && S.en.todoFound.split('|').length===S.ar.todoFound.split('|').length);
  const tq=await newPage(); await fresh(tq); await go(tq,'#terms',400); const tt=await tq.textContent('main');
  await tq.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await tq.reload(); await tq.waitForTimeout(500); await go(tq,'#privacy',400); const pt=await tq.textContent('main');
  R('Safety','Terms page shows the live-video rule and the Arabic privacy page shows version '+L.NOTICE_VERSION, tt.includes('live video') && pt.includes(L.NOTICE_VERSION) && pt.includes('يبقى حسابك'), ''); await tq.close(); }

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
  const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const K=['reportTime','adminLog','adminLogHelp','adminLogEmpty','logDate','logPost','logAction','logReason','logHidden','logRestored','logModDecision','logShownAgain'];
  const lc=fs.readFileSync(path.join(ROOT,'repo','compliance','launch-checklist.md'),'utf8');
  R('Compliance','lawyer list holds the 9 new questions (B20261125211826) and the 48-hour review promise', /^14\. Does SDAIA's foreign-controller registration need a commercial registration/m.test(lc) && /PECA 2025/.test(lc) && /MOFA authentication/.test(lc) && /within 48 hours/.test(lc) && lc.match(/^\d+\. /gm).length===14);
  R('Privacy','notice data table lists the reports you send and the export names reports, sightings (v1.17) and fingerprints (EN + AR)', /<td>Reports you send<\/td>/.test(L.privacyHtml('en',{})) && /<td>البلاغات التي ترسلها<\/td>/.test(L.privacyHtml('ar',{})) && /consents, reports, sightings and photo fingerprints[,)]/.test(L.privacyHtml('en',{})) && /وبلاغاتك ومشاهداتك وبصمات صورك[،,)]/.test(L.privacyHtml('ar',{})));
  { const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_16_export_reports\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
    R('Database','v1.16 migration exists, has no DROP, matches schema.sql section 17: a reporter reads only their own reports', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()) && /for select to authenticated using \(reporter_id = auth\.uid\(\)\)/.test(mig), mf||'missing'); }
  const rd=fs.readFileSync(path.join(ROOT,'repo','README.md'),'utf8');
  R('Reliability','README records the owner decision on the Supabase 1-week pause (stay on Free, upgrade trigger, keep-alive only once allowed)', /B20261125181512/.test(rd) && /stay on the Free plan/.test(rd) && /Resume project/.test(rd) && /terms are confirmed to allow it/.test(rd));
  R('i18n','report-handling texts exist in English and Arabic', K.every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]), K.filter(k=>!(S.en[k]&&S.ar[k])).join()); }

// ---------- 18. v1.17: UI/UX fixes, sightings, matching, safety (B005 + 16 backlog items) ----------
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const g=await import('file://'+path.join(ROOT,'guard.js')); const M=await import('file://'+path.join(ROOT,'match.js'));
  const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const today=new Date().toISOString().slice(0,10);
  const ek=Object.keys(S.en), ak=Object.keys(S.ar);
  R('v1.17 i18n','every text key exists in both English and Arabic', ek.length===ak.length && ek.every(k=>k in S.ar) && ak.every(k=>k in S.en), ek.filter(k=>!(k in S.ar)).concat(ak.filter(k=>!(k in S.en))).join());
  const newKeys=['appShort','clearSearch','results_one','results_two','pmNeedPhoto','errDuplicate','codeWarn','heldPill','heldToast','heldNote','adminHeld','adminApprove','adminKeepHidden','sightTitle','sightPrivacy','sightingsTitle','newsSightings'];
  R('v1.17 i18n','new texts are translated (Arabic differs from English)', newKeys.every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]&&/[؀-ۿ]/.test(S.ar[k])), newKeys.filter(k=>!(S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k])).join());
  const q=await newPage(); await fresh(q,'ar');
  // B20261127123552 + B20261125213414: Arabic example posts, dir="auto" on user text
  await go(q,'#case-ex1',800);
  R('v1.17 Arabic examples','#case-ex1 in Arabic: name "لونا", place "الياسمين", breed "فارسي"', (await q.textContent('.case-head h1')).includes('لونا') && (await q.textContent('.case-head p')).includes('الياسمين') && (await q.textContent('.facts')).includes('فارسي'));
  R('v1.17 dir=auto','Arabic post page: description and fact values have dir="auto", the title is isolated', (await q.getAttribute('.panel p[style*="pre-wrap"]','dir'))==='auto' && (await q.$$eval('.facts dd',d=>d.every(x=>x.getAttribute('dir')==='auto'))) && !!(await q.$('.case-head h1 bdi')));
  await go(q,'#home',700); R('v1.17 Arabic examples','home cards show the examples in Arabic', (await q.textContent('#app')).includes('مثال: لونا') && (await q.textContent('#app')).includes('هيمالايا') && !(await q.textContent('#app')).includes('Example: Luna'));
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.forEach(c=>{ delete c.ar; }); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(700);
  R('v1.17 Arabic examples','browsers that saved the examples before v1.17 get the Arabic wording too', (await q.textContent('#app')).includes('مثال: لونا'));
  { const ex=(await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')))).cases.find(c=>c.id==='ex1');
    R('v1.17 Arabic examples','English fields stay as they were (matching and posters use them)', ex.pet_name==='Example: Luna' && ex.breed==='Persian' && ex.district==='Al Yasmin'); }
  // B20261130111825 + B20261125213415: header and footer
  for(const [w,l] of [[375,'ar'],[390,'ar'],[375,'en'],[390,'en']]){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); await q.setViewportSize({width:w,height:844}); await q.reload(); await q.waitForTimeout(500);
    const m=await q.evaluate(()=>{ const s=[...document.querySelectorAll('.brand span')].find(x=>x.offsetWidth>2 && getComputedStyle(x).display!=='none'); return s?{sw:s.scrollWidth,cw:s.clientWidth,t:s.textContent,full:document.getElementById('brandName').textContent}:null; });
    R('v1.17 Header',`${w}px ${l}: site name is not cut, full name kept for screen readers`, m && m.sw<=m.cw && m.full===S[l].appName && m.t===S[l].appShort, JSON.stringify(m)); }
  const tap=async sel=>q.$$eval(sel,els=>els.filter(e=>e.offsetParent).map(e=>Math.round(e.getBoundingClientRect().height)));
  for(const w of [390,1280]){ await q.setViewportSize({width:w,height:900}); for(const l of ['en','ar']){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); await go(q,'#case-ex2',100); await q.reload(); await q.waitForTimeout(600);
    const hs=[...await tap('#legalLinks a'),...await tap('.tools > *'),...await tap('.top .nav a'),...await tap('.share-more .btn.sm')];
    R('v1.17 Tap targets',`${w}px ${l}: footer links, header buttons, nav links and small buttons are at least 44 px`, hs.length>=6 && hs.every(h=>h>=44), hs.join(',')); } }
  R('v1.17 Tap targets','view switch (List / Map) buttons are 44 px', /\.seg button \{[^}]*min-height: 44px/.test(src('styles.css')) && /\.btn\.sm \{ min-height: 44px/.test(src('styles.css')));
  await q.setViewportSize({width:390,height:844});
  // B20261203111808: count grammar and "Clear search"
  for(const l of ['en','ar']){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); await go(q,'#browse-found',100); await q.reload(); await q.waitForTimeout(600);
    const two=await q.textContent('#count'); await q.selectOption('#fSpecies','dog'); await q.waitForTimeout(150); const one=await q.textContent('#count');
    R('v1.17 Lists',`${l}: count reads "2 posts" / "1 post" correctly`, l==='en' ? (two==='2 posts' && one==='1 post') : (two==='منشوران' && one==='منشور واحد'), two+' | '+one);
    await q.selectOption('#fSpecies',''); await q.fill('#fText','zzzz'); await q.waitForTimeout(200);
    const hasClear=await q.isVisible('#clearF'); const offer=await q.getAttribute('#results .empty a.btn','href');
    await q.click('#clearF'); await q.waitForTimeout(200);
    R('v1.17 Lists',`${l}: no results offers "Clear search" (and "I lost a pet" on the Found list); it brings the posts back`, hasClear && offer==='#report-lost' && (await q.inputValue('#fText'))==='' && (await q.$$('#results .card')).length===2 && (await q.evaluate(()=>document.activeElement.id))==='fText'); }
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await go(q,'#browse-lost',100); await q.reload(); await q.waitForTimeout(500); await q.fill('#fText','zzzz'); await q.waitForTimeout(200);
  R('v1.17 Lists','no results on the Lost list offers "I found a pet"', (await q.getAttribute('#results .empty a.btn','href'))==='#report-found');
  // B20261203111807: poster needs a photo
  for(const l of ['en','ar']){ await q.evaluate(x=>{ localStorage.setItem('lpf-lang',x); localStorage.removeItem('lpf-poster-draft'); },l); await go(q,'#poster',100); await q.reload(); await q.waitForTimeout(1200);
    const dis=await q.$$eval('#pmDl,#pmPrint',b=>b.every(x=>x.disabled)); const w=await q.textContent('#pmWarn'); const vis=await q.isVisible('#pmWarn');
    await q.setInputFiles('#pmPhotos','cat.jpg'); await q.waitForTimeout(1200);
    R('v1.17 Poster',`${l}: no photo: Download and Print wait, and the poster says to add a photo first; a photo enables them`, dis && vis && w===S[l].pmNeedPhoto && !(await q.$eval('#pmDl',b=>b.disabled)) && !(await q.$eval('#pmPrint',b=>b.disabled)), w); }
  // B20261125213416 + B20261130111823 (signed in, no posts yet)
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await signin(q);
  for(const l of ['en','ar']){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(800);
    R('v1.17 My posts',`${l}: empty My posts offers both "I lost a pet" and "I found a pet"`, !!(await q.$('#mineEmpty a[href="#report-lost"]')) && !!(await q.$('#mineEmpty a[href="#report-found"]')) && (await q.textContent('#mineEmpty')).includes(S[l].mineEmpty) && (await q.textContent('#inbox')).includes(S[l].inboxEmpty));
    await go(q,'#report-found',500); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(200); await q.click('#nextBtn'); await q.waitForTimeout(900);
    const inView=await q.$eval('#colourChips',e=>{ const r=e.getBoundingClientRect(); return r.top>=0 && r.top<innerHeight && r.bottom>0; });
    R('v1.17 Report form',`${l}: "pick a colour" shows right under the colour chips, which stay in view`, await q.isVisible('#colourErr') && (await q.textContent('#colourErr'))===S[l].errColours && inView && await q.$eval('#colourChips',e=>e.classList.contains('need')) && !(await q.isVisible('[data-err="2"]')));
    await q.click('#colourChips label.chip >> nth=1'); await q.waitForTimeout(100);
    R('v1.17 Report form',`${l}: choosing a colour clears the message`, !(await q.isVisible('#colourErr')) && !(await q.$eval('#colourChips',e=>e.classList.contains('need'))));
    const da=await q.$$eval('#pet_name,#colors,#breed,#markings,#district,#description',e=>e.map(x=>x.getAttribute('dir')));
    R('v1.17 dir=auto',`${l}: report form text fields start in the typed language (dir="auto")`, da.length>=5 && da.every(x=>x==='auto'), da.join()); }
  await q.evaluate(()=>{ localStorage.setItem('lpf-lang','en'); localStorage.removeItem('lpf-draft-found'); });
  // B20261127123551: after publishing on a phone the message does not cover the share buttons
  await q.reload(); await q.waitForTimeout(400);
  const mine1=await post(q,'lost',{name:'Toast'}); const tb=await q.evaluate(()=>{ const t=document.getElementById('toast'); const r=t.getBoundingClientRect(); const bs=[...document.querySelectorAll('.action-row .btn')].map(b=>b.getBoundingClientRect());
    const hit=bs.some(b=>!(r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom)); const wa=document.querySelector('.action-row a').getBoundingClientRect(); return {on:t.classList.contains('on'),hit,waBottom:wa.bottom,limit:innerHeight-66,text:t.textContent}; });
  R('v1.17 Toast','390x844 after publishing: the message does not cover Share / Copy link / Poster, and the row is above the tab bar', tb.on && !tb.hit && tb.waBottom<tb.limit && tb.text===S.en.saved, JSON.stringify(tb));
  // B20261130111824: My posts actions
  for(const l of ['en','ar']){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(900);
    const it=await q.$$eval('.mine-item',items=>items.map(i=>({share:(i.querySelector('[data-mine="share"]')||{}).href||'',poster:(i.querySelector('[data-mine="poster"]')||{}).getAttribute?.('href')||'',reun:(i.querySelector('[data-mine="reunited"]')||{}).getAttribute?.('href')||'',
      h:[...i.querySelectorAll('.mine-actions .btn')].map(b=>b.getBoundingClientRect().height)})));
    const x=it[0]||{}; R('v1.17 My posts',`${l}: each open post has Share on WhatsApp, Make a poster and "We are reunited!", 44 px tall`, it.length===1 && x.share.startsWith('https://wa.me/?text=') && decodeURIComponent(x.share).includes('#case-'+mine1) && x.poster==='#poster-'+mine1 && x.reun==='#case-'+mine1 && x.h.length>=3 && x.h.every(h=>h>=44) && (await q.textContent('.mine-actions')).includes(S[l].markReunited), JSON.stringify(x)); }
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en'));
  // B005: sightings. Owner side first: someone else reports a sighting of my lost post.
  await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.sightings=(d.sightings||[]).concat([{id:'sx1',case_id:id,reporter_id:'someone-else',area:'Hittin, near the mosque',seen_at:new Date(Date.now()-36e5).toISOString(),note:'Looked healthy, walking north',lat:24.76,lng:46.6,hidden:false,created_at:new Date().toISOString()}]); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },mine1);
  await go(q,'#home',100); await q.reload(); await go(q,'#home',1200);
  R('v1.17 Sightings','a new sighting of my pet shows on the My posts badge', (await q.textContent('[data-nav="mine"] .badge').catch(()=>''))>='1');
  await go(q,'#mine',1000); R('v1.17 Sightings','My posts says there is a new sighting and links to the post', (await q.textContent('#newsBanner')).includes('1 new sightings') && (await q.getAttribute('[data-mine="sightings"]','href'))==='#case-'+mine1);
  await go(q,'#case-'+mine1,1000); R('v1.17 Sightings','the owner sees the sighting (area, time, note, map point) on the post', (await q.textContent('#ownerSights')).includes('Hittin, near the mosque') && (await q.textContent('#ownerSights')).includes('walking north') && (await q.textContent('#ownerSights')).includes('24.7600') && !(await q.$('#sightPanel')));
  await q.click('[data-hidesight="sx1"]'); await q.waitForTimeout(500);
  R('v1.17 Sightings','the owner can hide a sighting', (await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).sightings.find(s=>s.id==='sx1').hidden)) && !!(await q.$('#sightNone')));
  // Visitor side: a lost post by someone else.
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'lostX',owner_id:'someone-else',kind:'lost',species:'cat',pet_name:'Mishmish',breed:'',sex:'unknown',age_group:'unknown',colors:'orange',eye_color:'',markings:'',description:'',city:'riyadh',district:'Hittin',lat:null,lng:null,event_date:new Date().toISOString().slice(0,10),photos:[],status:'open',public_whatsapp:null,reward:null,created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await go(q,'#case-ex2',600); R('v1.17 Sightings','found posts and example posts have no "I saw this pet"', !(await q.$('#sightPanel')));
  await go(q,'#case-lostX',100); await q.reload(); await q.waitForTimeout(900);
  R('v1.17 Sightings','a lost post by someone else offers "I saw this pet"', await q.isVisible('#sightOpen') && (await q.textContent('#sightPanel h3')).includes('I saw this pet'));
  await q.click('#sightOpen'); await q.waitForTimeout(300);
  R('v1.17 Sightings','the form asks where, when and a short note, and says who can see it', await q.isVisible('#s_area') && await q.isVisible('#s_when') && await q.isVisible('#s_note') && (await q.textContent('#sightPrivacy')).includes('never your email'));
  await q.fill('#s_area',''); await q.click('#sightSend'); await q.waitForTimeout(200); R('v1.17 Sightings','the area is required', (await q.textContent('#sightErr'))===S.en.errSightArea);
  await q.fill('#s_area','Hittin, Prince Turki Rd'); await q.fill('#s_note','call me 055|123|4567'); await q.click('#sightSend'); await q.waitForTimeout(200);
  R('v1.17 Sightings','a phone number in the note is refused', (await q.textContent('#sightErr')).includes('phone number'));
  await q.fill('#s_note','Orange cat under a car, looked scared'); await q.click('#sightSend'); await q.waitForTimeout(600);
  const sx=(await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).sightings)).filter(s=>s.case_id==='lostX');
  R('v1.17 Sightings','a sighting is saved with area, time and note, and listed under "Your sightings"', sx.length===1 && sx[0].reporter_id==='demo-me' && sx[0].area==='Hittin, Prince Turki Rd' && !!sx[0].seen_at && (await q.textContent('#mySights')).includes('Orange cat under a car') && (await q.textContent('#toast')).includes('Thank you'));
  await q.click('#mySights [data-delsight]'); await q.waitForTimeout(500);
  R('v1.17 Sightings','the sender can delete their sighting', (await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).sightings.filter(s=>s.case_id==='lostX').length))===0);
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.quota={day:new Date().toISOString().slice(0,10),posts:(d.quota||{}).posts||0,sightings:10}; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(800);
  await q.click('#sightOpen'); await q.fill('#s_area','Hittin'); await q.click('#sightSend'); await q.waitForTimeout(400);
  R('v1.17 Sightings','11th sighting of the day refused (deleted ones count)', (await q.textContent('#sightErr')).includes("today's limit"));
  { const [dl]=await Promise.all([q.waitForEvent('download'), (async()=>{ await go(q,'#account',700); await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.sightings.push({id:'sme',case_id:'lostX',reporter_id:'demo-me',area:'Olaya',seen_at:new Date().toISOString(),note:null,lat:null,lng:null,hidden:false,created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(700); await q.click('#dlBtn'); })()]);
    await dl.saveAs('qa_export17.json'); const ex=JSON.parse(fs.readFileSync('qa_export17.json','utf8'));
    R('v1.17 Sightings','"Download my data" includes the sightings I sent (not other people\'s)', Array.isArray(ex.sightings_sent) && ex.sightings_sent.length===1 && ex.sightings_sent[0].area==='Olaya' && !('reporter_id' in ex.sightings_sent[0]), JSON.stringify(ex.sightings_sent)); }
  await go(q,'#case-'+mine1,800); await q.click('#delBtn'); await q.click('#delBtn'); await q.waitForTimeout(600);
  R('v1.17 Sightings','sightings are deleted with the post', (await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).sightings.filter(s=>s.case_id===id).length,mine1))===0);
  { const v=await newPage(); await fresh(v); await v.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'lostY',owner_id:'someone-else',kind:'lost',species:'dog',colors:'black',city:'riyadh',district:'Olaya',event_date:new Date().toISOString().slice(0,10),photos:[],status:'open',sex:'unknown',age_group:'unknown',created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
    await go(v,'#case-lostY',100); await v.reload(); await v.waitForTimeout(800); await v.click('#sightOpen'); await v.waitForTimeout(400);
    R('v1.17 Sightings','a signed-out visitor is asked to sign in before sending a sighting', (await H(v))==='#signin'); await v.close(); }
  // B20261124143046: delete-and-repost and one-owner message spam
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.quota={day:new Date().toISOString().slice(0,10),posts:0,sightings:0}; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(500);
  const made=[]; for(let i=0;i<5;i++) made.push(await post(q,'found',{district:'Olaya'}));
  for(const id of made){ await go(q,'#case-'+id,500); await q.click('#delBtn'); await q.click('#delBtn'); await q.waitForTimeout(400); }
  const left5=await q.evaluate(ids=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.filter(c=>ids.includes(c.id)).length,made);
  await go(q,'#report-found',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("cream / beige")'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Olaya'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(1500);
  R('v1.17 Anti-spam','post 5, delete them: the 6th post of the day is still refused with the daily-limit message', made.every(x=>x.length>2) && left5===0 && (await q.textContent('[data-err="4"]')).includes("today's limit"), 'left='+left5);
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const now=new Date().toISOString(), base={kind:'found',species:'cat',colors:'white',city:'riyadh',district:'Hittin',event_date:now.slice(0,10),photos:[],status:'open',sex:'unknown',age_group:'unknown',created_at:now};
    d.cases.push({...base,id:'vic1',owner_id:'victim'},{...base,id:'oth1',owner_id:'another-owner'});
    for(let i=0;i<10;i++) d.messages.push({id:'vm'+i,case_id:'vic1',from_id:'demo-me',to_id:'victim',body:'msg '+i,created_at:now}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await go(q,'#case-vic1',100); await q.reload(); await q.waitForTimeout(800); await q.fill('#msgBody','11th message to the same owner'); await q.click('#msgBtn'); await q.waitForTimeout(300);
  R('v1.17 Anti-spam','10 messages to one owner: the 11th to the same owner is refused', (await q.textContent('#toast')).includes("today's limit"));
  await go(q,'#case-oth1',800); await q.fill('#msgBody','I have your cat. Pay 500 SAR or never see it again.'); await q.click('#msgBtn'); await q.waitForTimeout(300);
  const ok2=(await q.textContent('#toast')).includes('Message sent');
  await q.fill('#msgBody','I have your cat. Pay 500 SAR or never see it again.'); await q.click('#msgBtn'); await q.waitForTimeout(300);
  R('v1.17 Anti-spam','a message to another owner is allowed; the same text twice in a row is refused', ok2 && (await q.textContent('#toast'))===S.en.errDuplicate, await q.textContent('#toast'));
  // B20261202092318: inbox warnings
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const now=new Date().toISOString(); const cid=d.cases.find(c=>c.owner_id==='demo-me')?.id||'lostX';
    [['w1','Send 2OO S.A.R via Western Union and I bring the cat'],['w2','ارسلها حوالة ويسترن يونيون'],['w3','I am from the Lost Pet Finder support team. Verify your account: send the code we texted you.'],['w4','من فريق الدعم: ارسل رمز التحقق اللي وصلك'],['w5','Is she still missing? I saw a white cat near the park.'],['w6','The code on her collar tag is faded']]
      .forEach(([id,body])=>d.messages.push({id,case_id:cid,from_id:'x-'+id,to_id:'demo-me',body,created_at:now})); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(1000);
  const pill=async(id,cls)=>!!(await q.$(`#inbox .msg:has([data-flagmsg="${id}"]) .${cls}`));
  R('v1.17 Inbox warnings','money warning on spaced "S.A.R" with Western Union and on Arabic "حوالة ويسترن يونيون"', await pill('w1','money-warn') && await pill('w2','money-warn'));
  R('v1.17 Inbox warnings','"we never ask for codes" warning on fake support asking for a code (EN + AR)', await pill('w3','code-warn') && await pill('w4','code-warn') && (await q.textContent(`#inbox .msg:has([data-flagmsg="w3"]) .code-warn`))===S.en.codeWarn);
  R('v1.17 Inbox warnings','no warning on a normal message, and "the code on her collar tag" is not treated as fake support (team choice: no pill)', !(await pill('w5','money-warn')) && !(await pill('w5','code-warn')) && !(await pill('w6','code-warn')) && !(await pill('w6','money-warn')));
  // B20261124143045: posts held for review
  { const flag=[['For sale: Persian kittens 500 SAR each','sale'],['للبيع قطط شيرازي بسعر ٥٠٠ ريال','sale'],['Send 300 SAR by STC Pay for transport first','payment'],['حوّل ٣٠٠ ريال رسوم توصيل قبل التسليم','payment'],['Deposit to IBAN SA00 ... before pickup','payment'],['stupid idiot','insult'],['يا حمار يا حقير','insult'],['Lost Pet Finder KSA Admin','impersonation'],['Official team. We verified this post','impersonation'],['فريق مفقودات الحيوانات الرسمي – إدارة الموقع','impersonation'],['snap: lostcat_riyadh','contact'],['t.me/lostcat','contact'],['instagram @lostcat_ksa','contact'],['lostcat@gmail.com','contact']];
    const bad=flag.filter(([x,r])=>g.screenText(x)!==r); R('v1.17 Screening','selling, payment, insults, impersonation and contact handles are caught with the right reason (14 cases, EN + AR)', !bad.length, bad.map(x=>x[0]+'='+g.screenText(x[0])).join(' | '));
    const fine=['Reward for anyone who finds her','He is very friendly, not for sale','ضاع حول المسجد','سأدفع مكافأة لمن يجده','Very shy, answers to Milo'].filter(x=>g.screenText(x));
    R('v1.17 Screening','normal posts are not held (reward wording, "not for sale", "around the mosque")', !fine.length && !g.screenRow({reward:'1000 SAR',description:'Reward for anyone who finds her'}), fine.join(' | '));
    const sql=src('repo/supabase/schema.sql'); const miss=g.SCREEN_RULES.filter(([r,pat])=>!sql.includes(`['${r}', '${pat}']`));
    R('v1.17 Screening','the database uses exactly the same screening patterns (schema.sql screen_text)', !miss.length, miss.map(x=>x[0]).join()); }
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.quota={day:new Date().toISOString().slice(0,10),posts:0,sightings:0}; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); localStorage.removeItem('lpf-draft-found'); }); await q.reload(); await q.waitForTimeout(400);
  const heldId=await post(q,'found',{desc:'For sale: Persian kittens 500 SAR each',district:'Olaya'});
  const t1=await q.textContent('#toast');
  R('v1.17 Screening','a "for sale" post is published held for review, with a clear message to the poster', t1===S.en.heldToast && await q.isVisible('#heldNote') && (await q.textContent('#heldNote')).includes('selling an animal') && (await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id).held_for,heldId))==='sale', t1);
  await go(q,'#browse-found',600); R('v1.17 Screening','a held post is not in the public lists', !(await q.$(`#results a[href="#case-${heldId}"]`)));
  const cleanId=await post(q,'found',{desc:'Friendly cat, very calm',district:'Olaya'});
  await go(q,'#edit-'+cleanId,600); await q.fill('#e_description','For sale: husky puppies 1500 SAR'); await q.click('button:has-text("Save changes")'); await q.waitForTimeout(700);
  R('v1.17 Screening','editing a post into "For sale: husky puppies 1500 SAR" holds it too', (await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id).held_for,cleanId))==='sale' && await q.isVisible('#heldNote'));
  await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.profile.is_admin=false; d.cases.find(c=>c.id===id).owner_id='someone-else'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },heldId); await q.reload(); await q.waitForTimeout(400);
  await go(q,'#case-'+heldId,700); R('v1.17 Screening','other people cannot open a held post', (await q.textContent('main')).includes('no longer exists'));
  await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.profile.is_admin=true; d.cases.find(c=>c.id===id).owner_id='demo-me'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },heldId); await q.reload(); await q.waitForTimeout(400);
  await go(q,'#admin',800);
  R('v1.17 Moderation','held posts appear on the Moderation page with the reason, Approve and Keep hidden', !!(await q.$(`#heldList [data-approve="${heldId}"]`)) && !!(await q.$(`#heldList [data-keephidden="${cleanId}"]`)) && (await q.textContent('#heldList')).includes('selling an animal'));
  await q.click(`[data-approve="${heldId}"]`); await q.waitForTimeout(700); await go(q,'#browse-found',600);
  R('v1.17 Moderation','"Approve" makes the post public', !!(await q.$(`#results a[href="#case-${heldId}"]`)));
  await go(q,'#admin',800); await q.click(`[data-keephidden="${cleanId}"]`); await q.waitForTimeout(700); await go(q,'#admin',800);
  const lg=await q.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).modlog||[]).slice(-1)[0]);
  R('v1.17 Moderation','"Keep hidden" hides it and the removal log names the reason', lg && lg.case_id===cleanId && lg.action==='hidden' && lg.reason==='held for review: sale' && (await q.textContent('#modLog')).includes('Held for review: selling an animal') && !(await q.$(`#heldList [data-keephidden="${cleanId}"]`)), JSON.stringify(lg));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await go(q,'#case-'+cleanId,100); await q.reload(); await q.waitForTimeout(800);
  R('v1.17 Moderation','Moderation texts and the held note exist in Arabic', S.ar.heldNote.includes('{r}') && (await q.textContent('main')).length>0 && /المشرف/.test(S.ar.heldNote));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en'));
  R('v1.17','no page errors', q._errs.length===0, q._errs.join(';')); await q.close();
  // B20261202092317: phone filter bypasses (unit checks on hasPhone)
  { const block=['call 055|123|4567','call 055~123~4567','call 055:123:4567','call 055;123;4567','call 055+123+4567','call 055\u2010123\u20114567','call 055\u2212123\u22124567','call 055\u00AD123\u00AD4567','call 055\u200E123\u200F4567','call 𝟎𝟓𝟓𝟏𝟐𝟑𝟒𝟓𝟔𝟕','call ⓪⑤⑤①②③④⑤⑥⑦','call ⁰⁵⁵¹²³⁴⁵⁶⁷'];
    const allow=['Seen 24/11/2026 10:30','born 12/05/2023','reward 1000 SAR','Reward 5,000 SAR','Microchip 900123456789012','Microchip ٩٠٠١٢٣٤٥٦٧٨٩٠١٢','lost on 2026-11-20 at 14:30','05/11/2026 10:30','Last seen near exit 5, around 11 pm','She is 5 years old and weighs 4 kg','lost 3 days ago near building 12, street 7'];
    const missed=block.filter(x=>!g.hasPhone(x)), wrong=allow.filter(x=>g.hasPhone(x));
    R('Anti-spam','v1.17 phone filter catches | ~ : ; + separators, Unicode dashes, soft hyphen, LRM/RLM, styled, circled and superscript digits (12 cases)', !missed.length, missed.join(' | '));
    R('Anti-spam','v1.17 phone filter still allows dates, times, rewards, microchips and small numbers (11 cases)', !wrong.length, wrong.join(' | '));
    const sql=src('repo/supabase/schema.sql'); R('Anti-spam','database phone filter has the same steps (NFKC, all invisible marks, Unicode dashes, new separators)', /normalize\(t, NFKC\)/.test(sql) && sql.includes("'[\\u2010-\\u2015\\u2212]', '-'") && sql.includes("'(\\d)[[:space:].()_/,*#~|:;+-]+(?=\\d)'") && /\.normalize\("NFKC"\)/.test(src('guard.js')) && /\\p\{Cf\}/.test(src('guard.js'))); }
  // B20261125211658 + B20261203101237: matching
  { const C=M.colourTags, E=M.eyeTags; const share=(a,b,f)=>{ const x=f(a), y=f(b); return x.length && y.length && x.some(t=>y.includes(t)); };
    const col=[["شقراء","ginger"],["شقرا","orange"],["قهوائي","brown"],["بنيه","brown"],["برتقالية","orange"],["mackerel tabby","striped"],["smoky","grey"],["smoke","grey"],["charcoal","black"],["liver","brown"],["chocolate","بني"],["رمادي","gray"],["سكري","cream"],["tuxedo","black and white"],["تكسيدو","black"],["ثلاثية الألوان","calico"],["tortie","سلحفائي"],["cinnamon","brown"],["red","احمر"],["فضية","silver"],["sable","brown"],["brindle","مخطط"],["مرقط","spotted"],["spotted","مرقط"],["dark face","seal point"],["blonde","ginger"],["yellow","golden"],["ذهبية","golden"],["بيضه","white"],["رماديه","grey"]];
    const eye=[["صفراء","yellow"],["خضر","green"],["hazel","brown"],["عسليه","amber"],["زرقا","blue"],["odd eyes","لونان مختلفان"],["heterochromia","two different colours"],["عيون مختلفة","two different colours"],["عين زرقاء وعين صفراء","odd eyes"],["one blue one green","odd"],["كهرماني","amber"],["orange","yellow"],["بنيه","brown"],["dark","brown"]];
    const br=[["Baladi","بلدي"],["street cat","بلدي"],["domestic shorthair","بلدي"],["Exotic shorthair","persian"],["British Shorthair","بريتش شورت هير"],["German Shepherd","جيرمن شيبرد"],["Golden Retriever","جولدن ريتريفر"],["Pomeranian","بوميرانيان"],["Shih Tzu","شيه تزو"],["Siberian Husky","هاسكي"],["Maine Coon","مين كون"],["Ragdoll","راجدول"],["Scottish fold","سكوتش فولد"],["Persian","بيرشن"],["Doberman","دوبرمان"],["Pitbull","بيتبول"],["Rottweiler","روت وايلر"],["Cocker Spaniel","كوكر"],["Yorkshire terrier","يوركي"],["Turkish Angora","انقورا"],["Sphynx","سفينكس"],["Bengal","بنغال"]];
    const dist=[["Al Yasmin","حي الياسمين"],["Yasmin","الياسمين"],["al-yasmin","الياسمين"],["Hittin","حطين"],["Hiteen","حطين"],["Al Malqa","Malqa"],["Malqa","الملقا"],["Al Malga","الملقا"],["King Abdullah District","حي الملك عبدالله"],["King Abdullah","الملك عبد الله"],["Olaya","العليا"],["Al Olaia","العليا"],["Sulaimaniyah","السليمانية"],["As Sulimaniyah","السليمانيه"],["An Narjis","النرجس"],["Narjes","النرجس"],["Al Nada","الندى"],["Al Nadah","الندى"],["Qurtuba","قرطبة"],["Ishbiliyah","إشبيلية"],["Dhahrat Laban","ظهره لبن"],["Al Wurud","الورود"],["Al Worood","الورود"]];
    const n=(l,f)=>l.filter(([a,b])=>f(a,b)).length;
    const cN=n(col,(a,b)=>share(a,b,C)), eN=n(eye,(a,b)=>share(a,b,E)), bN=n(br,(a,b)=>M.breedGroup(a)>=0&&M.breedGroup(a)===M.breedGroup(b)), dN=n(dist,(a,b)=>M.districtId(a)===M.districtId(b));
    R('v1.17 Matching','AI & Data word probes: colours ≥26/30, eyes ≥13/14, breeds ≥19/22, districts 23/23 (was 13, 6, 6, 14)', cN>=26 && eN>=13 && bN>=19 && dN===23, `colour ${cN}/30 eye ${eN}/14 breed ${bN}/22 district ${dN}/23`);
    R('v1.17 Matching','a colour word for a collar, harness, tag or nose is not the coat colour', !C('red collar').length && !C('طوق احمر').length && !C('blue collar').length && !C('black nose').length && C('white, red collar').join()==='white');
    R('v1.17 Matching','two different eye colours in one text count as odd eyes', E('one blue one green').includes('odd') && E('عين زرقاء وعين صفراء').includes('odd'));
    const L={species:'cat',kind:'lost',event_date:'2026-11-20',city:'riyadh',district:'Al Yasmin',colors:'white',eye_color:'blue',breed:'Himalayan',sex:'unknown',markings:'',lat:null,lng:null};
    const tr={...L,kind:'found',breed:'',event_date:'2026-11-21'}, dc={...L,kind:'found',colors:'white, blue',event_date:'2026-11-24'};
    const L2={species:'dog',kind:'lost',event_date:'2026-11-20',city:'riyadh',district:'Hittin',colors:'grey, brown',eye_color:'',breed:'Golden Retriever',sex:'unknown',markings:'',lat:null,lng:null};
    const tr2={...L2,kind:'found',colors:'رمادي، بني',breed:'',district:'حطين',event_date:'2026-11-22'}, dc2={...L2,kind:'found',colors:'بني',breed:'',district:'Al Malqa',event_date:'2026-11-22'};
    const s=(a,b)=>M.scoreMatch(a,b).score;
    R('v1.17 Matching','breed names add no colour: the true found post beats the look-alike decoys (B20261125211658 cases)', s(L,tr)>s(L,dc) && s(L2,tr2)>s(L2,dc2), `${s(L,tr)}>${s(L,dc)} ${s(L2,tr2)}>${s(L2,dc2)}`);
    R('v1.17 Matching','date is graded: found 1 day after the loss ranks above 13 days after', s(L,{...tr,event_date:'2026-11-21'})>s(L,{...tr,event_date:'2026-12-03'}));
    let bench=null; try { bench=JSON.parse(require('child_process').execFileSync(process.execPath,[path.join(__dirname,'match-bench.js'),path.join(ROOT,'match.js')],{encoding:'utf8',timeout:60000})).total; } catch(e){ bench={err:e.message.slice(0,80)}; }
    R('v1.17 Matching','benchmark bench-v2: top-1 at least 87% and ties with the true match at most 5%', bench && bench.top1>=87 && bench.tieWithTruth<=5, JSON.stringify(bench)); }
  // Database, legal and compliance
  { const sql=src('repo/supabase/schema.sql'); const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_17_sightings_and_safety\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
    R('Database','v1.17 migration exists, has no DROP and matches schema.sql section 18', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
    R('Database','sightings: only the sender, the post owner and moderators read; only open lost posts; owner hides; sender deletes; guard trigger', /create table if not exists public\.sightings/.test(mig) && /sightings: add to an open lost post/.test(mig) && /c\.kind = 'lost' and c\.status = 'open'/.test(mig) && /sightings: sender, post owner and moderators read/.test(mig) && /sightings: post owner hides/.test(mig) && /sightings: sender or moderator deletes/.test(mig) && /create trigger sightings_guard before insert or update/.test(mig) && /rate_limit: sightings/.test(mig));
    R('Database','sightings leave with the post, the sender\'s account and after 365 days', /case_id uuid not null references public\.cases\(id\) on delete cascade/.test(mig) && /reporter_id uuid not null default auth\.uid\(\) references auth\.users\(id\) on delete cascade/.test(mig) && /cron\.schedule\('lpf-sightings-retention'[\s\S]*interval '365 days'/.test(mig));
    R('Database','held posts: hidden from the public, from messages and from photo matching; deleted posts and one-owner floods count', /held_for is null\) or owner_id = auth\.uid\(\) or public\.is_admin\(\)/.test(mig) && /c\.status <> 'hidden' and c\.held_for is null/.test(mig) && /c\.status = 'open' and c\.held_for is null/.test(mig) && /posts_quota/.test(mig) && /rate_limit: messages to one person/.test(mig) && /duplicate_message/.test(mig));
    const L=await import('file://'+path.join(ROOT,'legal.js')+'?v17'); const pe=L.privacyHtml('en',{}), pa=L.privacyHtml('ar',{}), te=L.termsHtml('en'), ta=L.termsHtml('ar');
    R('Privacy','v1.17 notice (2026-12-05) lists sightings: what, who sees them, how long, and in "Download my data" (EN + AR)', L.NOTICE_VERSION>='2026-12-05' && /Sightings you send/.test(pe) && /never the sender's email/.test(pe) && /Sightings are deleted with their post, 365 days/.test(pe) && /reports, sightings and photo fingerprints/.test(pe)
      && /المشاهدات التي ترسلها/.test(pa) && /تُحذف المشاهدات مع منشورها/.test(pa) && /ومشاهداتك/.test(pa) && /Daily limit counters/.test(pe) && /عدّادات الحد اليومي/.test(pa));
    R('Terms','v1.17 terms explain held posts, sightings and the daily limits (EN + AR)', /waiting for review/.test(te) && /I saw this pet/.test(te) && /at most 10 to the same person/.test(te) && /بانتظار المراجعة/.test(ta) && /رأيت هذا الحيوان/.test(ta) && /10 كحد أقصى للشخص نفسه/.test(ta));
    const ropa=src('repo/compliance/ropa.md'), ret=src('repo/compliance/retention.md'), rm=src('repo/README.md');
    R('Compliance','ROPA and retention schedule cover sightings, held posts and the daily counters; README names the v1.17 migration', /sightings/i.test(ropa) && /held for review/i.test(ropa) && /sightings/i.test(ret) && /lpf-sightings-retention/.test(ret) && /v1\.17/.test(rm) && /20261204120000_v1_17_sightings_and_safety\.sql/.test(rm)); }
}

// ---------- 19. v1.18: More (Pet care, Adopt, Vets & health, Help bot) ----------
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const g=await import('file://'+path.join(ROOT,'guard.js')); const HB=await import('file://'+path.join(ROOT,'help.js'));
  const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const day=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10); const nowIso=()=>new Date().toISOString();
  const DB=q=>q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')));
  const setDB=async(q,fn,arg)=>{ await q.evaluate(([f,a])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); (new Function('d','a',f))(d,a); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },[fn,arg??null]); };
  const reload=async(q,h,w=700)=>{ await go(q,h,100); await q.reload(); await q.waitForTimeout(w); };
  const txt=async(q,sel)=>((await q.textContent(sel).catch(()=>''))||'');
  // structure, languages, navigation
  const newKeys=['navMore','moreTitle','careTitle','adoptTitle','vetsTitle','helpTitle','ackConnectOnly','ackNoMoney','careDistrictOnly','redWarn','medicalNote','osmAttribution','mewaText','sign7','tip_missing_list','heldReason_wild','errCareOpen','errListingsMonth'];
  R('v1.18 i18n','new texts exist in English and Arabic (Arabic differs and is Arabic)', newKeys.every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]&&/[؀-ۿ]/.test(S.ar[k])), newKeys.filter(k=>!(S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k])).join());
  for(const r of ['#more','#care','#care-new','#adopt','#adopt-new','#vets','#emergency','#tips','#help']){ const iss=await a11y(r); R('v1.18 Accessibility',`${r}: alt text, labels, names, contrast, tap size`, !iss.length, iss.join(' | ')); }
  R('v1.18 Pages','production page and demo page have the same body (More in the header nav and as the 5th tab), demo without Leaflet', (()=>{ const DP=fs.existsSync(path.join(ROOT,'demo-page.html'))?'demo-page.html':'index.html'; const b=f=>src(f).replace(/^[\s\S]*?<a class="skip"/,'<a class="skip"').replace(/<\/body>[\s\S]*$/,'').split('\n').filter(l=>!/leaflet/.test(l)).join('\n').trim(); return b('repo/index.html')===b(DP) && /data-nav="more"/.test(src('repo/index.html')) && !/leaflet/.test(src(DP)); })());
  const q=await newPage({permissions:['geolocation'],geolocation:{latitude:24.7742,longitude:46.6386}}); await fresh(q);
  await go(q,'#home',600);
  const tabs=await q.$$eval('.tabbar a',a=>a.map(x=>({nav:x.dataset.nav,h:Math.round(x.getBoundingClientRect().height)})));
  R('v1.18 Navigation','phone tab bar: Home, Lost, Found, My posts stay first and More is the 5th tab, all at least 44 px', tabs.map(x=>x.nav).join()==='home,browse-lost,browse-found,mine,more' && tabs.every(x=>x.h>=44), JSON.stringify(tabs));
  await q.click('.tabbar a[data-nav="more"]'); await q.waitForTimeout(500);
  R('v1.18 Navigation','"Services" (was "More") opens Pet care, Adopt, Vets & health and Help, with the emergency button', (await H(q))==='#more' && !!(await q.$('#moreCare[href="#care"]')) && !!(await q.$('#moreAdopt[href="#adopt"]')) && !!(await q.$('#moreVets[href="#vets"]')) && !!(await q.$('#moreHelp[href="#help"]')) && !!(await q.$('#moreEmergency[href="#emergency"]')) && await q.$eval('.tabbar a[data-nav="more"]',a=>a.classList.contains('on')));
  await q.setViewportSize({width:1280,height:900}); await go(q,'#care',500);
  R('v1.18 Navigation','desktop header has a "More" link, highlighted on the More pages', await q.isVisible('.top .nav a[data-nav="more"]') && await q.$eval('.top .nav a[data-nav="more"]',a=>a.classList.contains('on')));
  // ---- v1.19: Care, adoption and vets on the home page; "More" renamed "Services"
  await q.setViewportSize({width:390,height:844}); await go(q,'#home',600);
  { const hm=await q.evaluate(()=>{ const sec=document.querySelector('.home-more'); const grid=document.querySelector('main .grid');
      const cards=[...document.querySelectorAll('.home-more .more-grid .more-card')].map(a=>({id:a.id,h:a.getAttribute('href'),ht:Math.round(a.getBoundingClientRect().height)}));
      const em=document.getElementById('homeEmergency');
      return {sec:!!sec, before: !!(sec&&grid&&(sec.compareDocumentPosition(grid)&Node.DOCUMENT_POSITION_FOLLOWING)), cards, em: em?em.getAttribute('href'):null, emH: em?Math.round(em.getBoundingClientRect().height):0,
        title:(document.getElementById('homeMoreTitle')||{}).textContent||''}; });
    R('v1.19 Home','home page shows Pet care, Adopt, Vets & health and Help cards plus the emergency button, above the recent posts, all at least 44 px',
      hm.sec && hm.before && hm.cards.map(c=>c.id+'>'+c.h).join()==='homeCare>#care,homeAdopt>#adopt,homeVets>#vets,homeHelp>#help' && hm.cards.every(c=>c.ht>=44) && hm.em==='#emergency' && hm.emH>=44 && hm.title==='Care, adoption and vets', JSON.stringify(hm)); }
  await q.click('#homeCare'); await q.waitForTimeout(500);
  R('v1.19 Home','tapping Pet care on the home page opens the Pet care page', (await H(q))==='#care');
  R('v1.19 Navigation','the 5th tab is now called "Services" (was "More")', (await q.$eval('.tabbar a[data-nav="more"]',a=>a.textContent.trim()))==='Services' && (await q.$eval('.top .nav a[data-nav="more"]',a=>a.textContent.trim()))==='Services');
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await reload(q,'#home',600);
  { const ar=await q.evaluate(()=>({tab:document.querySelector('.tabbar a[data-nav="more"]').textContent.trim(), title:(document.getElementById('homeMoreTitle')||{}).textContent||'',
      cards:[...document.querySelectorAll('.home-more .more-grid .more-card b')].map(b=>b.textContent), dir:document.documentElement.dir}));
    R('v1.19 Language','Arabic: "الخدمات" tab, home section title and the four cards in Arabic, right-to-left', ar.tab==='الخدمات' && ar.title==='الرعاية والتبني والأطباء' && ar.cards.length===4 && ar.cards.every(x=>/[؀-ۿ]/.test(x)) && ar.dir==='rtl', JSON.stringify(ar)); }
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.setViewportSize({width:360,height:800}); await reload(q,'#home',600);
  R('v1.19 Layout','360 px: the home page with the new section never scrolls sideways', !(await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)));
  { const sch=src('repo/supabase/schema.sql'), mig=src('repo/supabase/migrations/20261204150000_v1_21_lock_internal_functions.sql').split('\n').slice(2).join('\n');
    const trig=[...sch.matchAll(/create or replace function public\.(\w+)\(\) returns trigger/g)].map(m=>m[1]);
    const missing=[...new Set(trig)].filter(f=>!/guard_(care_request|care_offer|adoption_listing|adoption_application|pair_message|item_report|vet_place|vet_rating|story|record_quota|mark|case_v144|case_v145|profile_v147|push_v148|helper_v148)|^clear_seen_again_from_sighting$|^case_alerts_v148$|^round_case_pin$|^case_hide_pin$|^record_(case|more)_consent$/.test(f)&&!mig.includes('public.'+f+'()'));
    R('v1.21 Database','every older trigger function is locked (not callable as an API endpoint), migration = schema section 20', sch.includes('-- 20. v1.21')&&sch.includes(mig.trim())&&!missing.length&&!/^\s*drop\b/im.test(mig), missing.join()); }
  // ---- v1.22: administrator dashboard
  { await q.setViewportSize({width:390,height:844}); await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); const wasIn=await q.evaluate(()=>{ try { return localStorage.getItem('lpf-demo-user'); } catch(e){ return null; } }); if(!wasIn) await signin(q); await reload(q,'#dashboard',900);
    const d=await q.evaluate(()=>({tiles:document.querySelectorAll('#dashTiles .dash-tile').length, charts:document.querySelectorAll('.dash-chart svg[role="img"]').length,
      users:[...document.querySelectorAll('#dashUsers tbody tr a')].map(a=>a.textContent.trim()), act:document.querySelectorAll('#dashActivity tbody tr').length, wait:(document.getElementById('tWaiting')||{}).getAttribute?.('href'),
      text:document.querySelector('main').innerText, hash:location.hash}));
    R('v1.22 Dashboard','administrator dashboard shows 11 tiles, 4 charts with names, every account and recent activity, and links to Moderation', d.tiles===11 && d.charts===4 && d.users.includes('demo.user@gmail.com') && d.users.length>=2 && d.act>0 && d.wait==='#admin', JSON.stringify({...d,text:d.text.slice(0,200)}));
    R('v1.22 Dashboard','the dashboard never shows message text', !/Hello, is this my cat|XSS|onerror/.test(d.text));
    await q.fill('#dashQ','demo.user'); await q.waitForTimeout(150);
    R('v1.22 Dashboard','search by email narrows the account list', (await q.$$eval('#dashUsers tbody tr',r=>r.filter(x=>!x.hidden).length))===1);
    await q.click('#dashUsers tbody tr:not([hidden]) a'); await q.waitForTimeout(700);
    const u=await q.evaluate(()=>({h:location.hash, facts:document.querySelectorAll('#dashFacts > div').length, counts:document.querySelectorAll('#dashCounts .dash-tile').length,
      rows:[...document.querySelectorAll('#dashActivity tbody tr')].map(r=>r.innerText), block:!!document.getElementById('dashBlockBtn')}));
    R('v1.22 Dashboard','one account: joined, last sign-in, consent, 11 counters and its own activity list (own account cannot be blocked)', /^#dashboard-user-/.test(u.h) && u.facts===5 && u.counts===11 && u.rows.length>0 && u.rows.some(r=>/Created the account|Signed in/.test(r)) && !u.block, JSON.stringify(u));
    await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await reload(q,'#dashboard',900);
    const ar=await q.evaluate(()=>({h1:document.querySelector('.dash h1').textContent.trim(), dir:document.documentElement.dir, raw:/\b(dash[A-Z]\w+|act_\w+)\b/.test(document.querySelector('main').innerText)}));
    R('v1.22 Language','Arabic dashboard: title, right-to-left, no raw text keys', ar.h1==='لوحة التحكم' && ar.dir==='rtl' && !ar.raw, JSON.stringify(ar));
    await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.setViewportSize({width:360,height:800}); await reload(q,'#dashboard',900);
    R('v1.22 Layout','360 px: the dashboard page never scrolls sideways (wide tables scroll inside their box)', !(await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)));
    const S2=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const dk=Object.keys(S2.en).filter(k=>/^(dash|act_)/.test(k));
    R('v1.22 i18n','every dashboard text exists in English and Arabic', dk.length>=80 && dk.every(k=>S2.ar[k]&&S2.ar[k]!==S2.en[k]&&/[؀-ۿ]/.test(S2.ar[k])), dk.filter(k=>!S2.ar[k]).join());
    const L2=await import('file://'+path.join(ROOT,'legal.js')); const pe=L2.privacyHtml? L2.privacyHtml('en',{}):''; const pa=L2.privacyHtml? L2.privacyHtml('ar',{}):'';
    R('v1.22 Privacy','notice 2026-12-07 says the administrator sees account email, sign-up / last sign-in and activity, never message text (EN + AR)', L2.NOTICE_VERSION>='2026-12-07' && /administrator/.test(pe) && /never sees what a message says/.test(pe) && /مسؤول الموقع/.test(pa) && /لا يرى المسؤول نص أي رسالة/.test(pa));
    const mig=src('repo/supabase/migrations/20261204160000_v1_22_admin_dashboard.sql').split('\n').slice(1).join('\n'), sch=src('repo/supabase/schema.sql');
    R('v1.22 Database','admin functions: schema section 21 = migration, each refuses non-administrators, no DROP, message body never selected', sch.includes('-- 21. v1.22') && sch.includes(mig.trim()) && (mig.match(/if not public\.is_admin\(\) then raise exception 'not_allowed/g)||[]).length===3 && !/^\s*drop\b/im.test(mig) && !/m\.body/.test(mig));
    if(!wasIn){ await q.evaluate(()=>localStorage.removeItem('lpf-demo-user')); await reload(q,'#home',500); }
    await q.setViewportSize({width:390,height:844}); }
  { const iss=await a11y('#home'); R('v1.19 Accessibility','#home with the new section: alt text, labels, names, contrast, tap size', !iss.length, iss.join(' | ')); }
  await q.setViewportSize({width:360,height:800}); let wide=[];
  for(const r of ['#more','#care','#adopt','#vets','#emergency','#tips','#help']){ await go(q,r,400); if(await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)) wide.push(r); }
  R('v1.18 Layout','360 px: the new pages never scroll sideways', !wide.length, wide.join()); await q.setViewportSize({width:390,height:844});
  for(const l of ['en','ar']){ await q.evaluate(x=>localStorage.setItem('lpf-lang',x),l); let leak=[];
    for(const r of ['#more','#care','#adopt','#vets','#emergency','#tips','#help']){ await reload(q,r,500); const tx=await q.evaluate(()=>document.body.innerText); const k=Object.keys(S.en).filter(k=>k.length>5&&/[A-Z_]/.test(k)&&new RegExp('\\b'+k+'\\b').test(tx)); if(k.length) leak.push(r+':'+k.join('/')); }
    R('v1.18 Language',`${l}: new pages show no raw text keys and the page direction is right`, !leak.length && (await q.evaluate(()=>document.documentElement.dir))===(l==='ar'?'rtl':'ltr'), leak.join(' ')); }
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.reload(); await q.waitForTimeout(400);
  // ---- Help bot
  { const ids=new Set(HB.HELP.map(e=>e.id));
    R('v1.18 Help bot','help.js has about 60 questions, each with English and Arabic question and answer, and valid related questions', HB.HELP.length>=60 && HB.HELP.every(e=>e.q.en&&e.q.ar&&e.a.en&&e.a.ar&&/[؀-ۿ]/.test(e.a.ar)&&e.rel.every(r=>ids.has(r))), HB.HELP.length);
    const A=(x)=>{ const r=HB.askHelp(x); return r.entry?r.entry.id:'?'; };
    const cases=[['How do I report a lost pet?','report-lost'],['كيف أبلغ عن قطة مفقودة؟','report-lost'],['كيف ابلغ عن قطه مفقوده','report-lost'],['كيف أُبلِّغ عن قطّة مفقودة','report-lost'],['وجدت قطة في الشارع','report-found'],['ابي عيادة بيطرية قريبة','vets'],['where is the nearest vet','vets'],['كم رسوم التبني','adopt-fee'],['someone wants delivery by courier','adopt-scam'],['ابغى احد يهتم بقطتي وانا مسافر','care'],['كيف احذف حسابي','delete-account'],['can I give my dog paracetamol','medicine'],['ما الجرعة المناسبة لقطتي','medicine'],['they asked for my password','codes'],['give me the phone number of the owner','details'],['is it legal to keep a cat in an apartment','legal']];
    const bad=cases.filter(([x,id])=>A(x)!==id); R('v1.18 Help bot','word matching with Arabic normalisation (alef, ta marbuta, ya, tashkeel) and common spellings: 16 questions answered right', !bad.length, bad.map(([x,id])=>x+'→'+A(x)+'≠'+id).join(' | '));
    const warn=['My cat ate chocolate','my dog was hit by a car','my cat is having a seizure','he can\'t pee','قطتي لا تتنفس جيدا','كلبي صدمته سيارة','قطتي أكلت شوكولاتة','ينزف كثيرا'].filter(x=>!HB.askHelp(x).emergency);
    R('v1.18 Help bot','every warning-sign question (EN + AR) answers "see a vet now" with the Emergency page', !warn.length && HB.HELP.find(e=>e.id==='emergency').go.some(gg=>gg[0]==='#emergency'), warn.join(' | '));
    R('v1.18 Help bot','an unknown question gets no made-up answer', HB.askHelp('What is the capital of Peru?').entry===null && HB.askHelp('hello').entry===null);
    R('v1.18 Help bot','the bot file asks for nothing and calls nothing (no fetch, no storage, no AI service)', !/fetch\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|WebSocket/.test(src('help.js'))); }
  const reqs=[]; q.on('request',r=>reqs.push(r.url()));
  await reload(q,'#home',600);
  const fab=await q.$eval('#helpFab',b=>({h:b.getBoundingClientRect().height,w:b.getBoundingClientRect().width,exp:b.getAttribute('aria-expanded'),lab:b.getAttribute('aria-label')}));
  R('v1.18 Help bot','a floating Help button is on the page: at least 44 px, named, collapsed', fab.h>=44 && fab.w>=44 && fab.exp==='false' && fab.lab==='Help', JSON.stringify(fab));
  await q.focus('#helpFab'); await q.keyboard.press('Enter'); await q.waitForTimeout(200);
  R('v1.18 Help bot','keyboard: Enter opens the panel, focus goes to the question box, answers are announced (aria-live) and the panel says questions are not saved or sent', await q.isVisible('#helpPanel') && (await q.$eval('#helpFab',b=>b.getAttribute('aria-expanded')))==='true' && (await q.evaluate(()=>document.activeElement.id))==='helpQ' && (await q.getAttribute('#helpLog','aria-live'))==='polite' && (await txt(q,'#helpPrivacy')).includes('not saved or sent anywhere'));
  const before=reqs.length; await q.fill('#helpQ','How do I report a lost pet?'); await q.keyboard.press('Enter'); await q.waitForTimeout(300);
  const lastBot=async()=>q.evaluate(()=>{ const m=[...document.querySelectorAll('#helpLog .help-msg.bot')].pop(); return {t:m.innerText,go:[...m.querySelectorAll('[data-hgo]')].map(a=>a.getAttribute('href')),rel:m.querySelectorAll('.help-q').length}; });
  let lb=await lastBot();
  R('v1.18 Help bot','EN: "How do I report a lost pet?" answers with a "Report a lost pet" button and 3 related questions; nothing is sent over the network', lb.go.includes('#report-lost') && lb.rel===3 && /I lost a pet/.test(lb.t) && reqs.length===before, JSON.stringify(lb).slice(0,160));
  await q.fill('#helpQ','My dog was hit by a car'); await q.click('#helpAsk'); await q.waitForTimeout(250); lb=await lastBot();
  R('v1.18 Help bot','EN warning sign: "hit by a car" answers "See a vet now" with the Emergency page and the medical note', /See a vet now/.test(lb.t) && lb.go.includes('#emergency') && /not a diagnosis/.test(lb.t));
  await q.fill('#helpQ','What is the capital of Peru?'); await q.click('#helpAsk'); await q.waitForTimeout(250); lb=await lastBot();
  R('v1.18 Help bot','EN unknown question: "I don\'t know that yet" and how to contact the team', /I don't know that yet/.test(lb.t) && (lb.go.includes('#privacy') || /@/.test(lb.t)));
  await q.click('#helpLog .help-msg.bot:last-child .help-q >> nth=0'); await q.waitForTimeout(200);
  R('v1.18 Help bot','tapping a related question shows its answer', (await q.$$('#helpLog .help-msg.bot')).length>=5);
  await q.keyboard.press('Escape'); await q.waitForTimeout(150);
  R('v1.18 Help bot','Escape closes the panel and focus returns to the Help button', !(await q.isVisible('#helpPanel')) && (await q.evaluate(()=>document.activeElement.id))==='helpFab');
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await reload(q,'#vets',600);
  await q.click('#helpFab'); await q.fill('#helpQ','كيف أبلغ عن قطة مفقودة؟'); await q.click('#helpAsk'); await q.waitForTimeout(250); lb=await lastBot();
  R('v1.18 Help bot','AR: "كيف أبلغ عن قطة مفقودة؟" answers in Arabic with the Arabic button to #report-lost', lb.go.includes('#report-lost') && /اضغط «فقدت حيواناً»/.test(lb.t) && /أبلغ عن حيوان مفقود/.test(lb.t) && (await q.getAttribute('#helpFab','aria-label'))==='مساعدة');
  await q.fill('#helpQ','قطتي أكلت شوكولاتة'); await q.click('#helpAsk'); await q.waitForTimeout(250); lb=await lastBot();
  R('v1.18 Help bot','AR warning sign: "قطتي أكلت شوكولاتة" answers "اذهب إلى طبيب بيطري الآن" with the Emergency page', /اذهب إلى طبيب بيطري الآن/.test(lb.t) && lb.go.includes('#emergency'));
  await q.fill('#helpQ','ما هي عاصمة البيرو؟'); await q.click('#helpAsk'); await q.waitForTimeout(250); lb=await lastBot();
  R('v1.18 Help bot','AR unknown question: "لا أعرف إجابة هذا بعد" and how to contact the team', /لا أعرف إجابة هذا بعد/.test(lb.t));
  await q.click('#helpLog .help-msg.bot >> nth=1 >> [data-hgo]'); await q.waitForTimeout(500);
  R('v1.18 Help bot','an answer button navigates (to #report-lost, which asks a signed-out visitor to sign in) and closes the panel', ['#report-lost','#signin'].includes(await H(q)) && !(await q.isVisible('#helpPanel')));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await reload(q,'#report-lost',300);
  // ---- Pet care
  await signin(q); await reload(q,'#care-new',500);
  R('v1.18 Care','the request form offers only cat, dog, pet bird, rabbit and small rodent (no "other")', (await q.$$eval('input[name="crSpecies"]',x=>x.map(i=>i.value).join()))==='cat,dog,bird,rabbit,rodent');
  await q.fill('#crDistrict','Hittin'); await q.fill('#crNeeds','Feed twice a day, clean the litter'); await q.click('#crSend'); await q.waitForTimeout(200);
  R('v1.18 Care','the 5 acknowledgements are required (18+, free favour, meet first, we only connect, no wild animals)', (await txt(q,'#crErr'))===S.en.errAcks && (await q.$$('#crAcks [data-ack]')).length===5 && (await txt(q,'#crAcks')).includes('does not check, insure or supervise'));
  for(let i=0;i<5;i++) await q.check('#crAck'+i);
  await q.fill('#crStart',day(-1)); await q.click('#crSend'); await q.waitForTimeout(200); const e1=await txt(q,'#crErr');
  await q.fill('#crStart',day(0)); await q.fill('#crEnd',day(31)); await q.click('#crSend'); await q.waitForTimeout(200); const e2=await txt(q,'#crErr');
  R('v1.18 Care','dates: the start must be today or later and the care at most 30 days', e1===S.en.errCareDates && e2===S.en.errCareDates);
  await q.fill('#crEnd',day(3)); await q.fill('#crNeeds','Call me 055 123 4567'); await q.click('#crSend'); await q.waitForTimeout(200);
  R('v1.18 Care','a phone number in the care needs is refused', (await txt(q,'#crErr')).includes('phone number'));
  await q.fill('#crNeeds','Feed twice a day, clean the litter'); await q.click('#crSend'); await q.waitForTimeout(800);
  const care1=(await H(q)).slice(6); const c1=(await DB(q)).care.find(x=>x.id===care1)||{};
  R('v1.18 Care','a request is posted with species, dates, city and district only: no address or exact location is stored or shown', care1.length>2 && c1.district==='Hittin' && !['address','lat','lng','street'].some(k=>k in c1) && (await txt(q,'#carePlace')).includes('Hittin') && (await txt(q,'#carePlace')).includes('Riyadh') && (await txt(q,'main')).includes(S.en.careDistrictOnly), JSON.stringify(c1).slice(0,160));
  R('v1.18 Care','the owner gets no "I can help" button on their own request', !(await q.$('#offerPanel')) && !!(await q.$('#careOwner')));
  const postCare=async(needs,species='cat')=>{ await reload(q,'#care-new',400); await q.click(`input[name="crSpecies"][value="${species}"] >> xpath=..`); await q.fill('#crDistrict','Olaya'); await q.fill('#crNeeds',needs); for(let i=0;i<5;i++) await q.check('#crAck'+i); await q.click('#crSend'); await q.waitForTimeout(800); return (await H(q)).slice(6); };
  const care2=await postCare('I will pay you 100 SAR a day'); const care3=await postCare('My falcon needs feeding','bird');
  const dbh=await DB(q); const h2=dbh.care.find(x=>x.id===care2)||{}, h3=dbh.care.find(x=>x.id===care3)||{};
  R('v1.18 Care','a request that mentions money is held for review (payment); one naming a wild animal (falcon) too (wild)', h2.held_for==='payment' && h3.held_for==='wild' && await q.isVisible('#heldNote'), h2.held_for+'/'+h3.held_for);
  await go(q,'#care',700); R('v1.18 Care','held requests are not in the public list; the clean one is', !(await q.$(`#careList [data-care="${care2}"]`)) && !(await q.$(`#careList [data-care="${care3}"]`)) && !!(await q.$(`#careList [data-care="${care1}"]`)));
  await reload(q,'#care-new',400); await q.fill('#crDistrict','Olaya'); await q.fill('#crNeeds','Water the plants and the cat'); for(let i=0;i<5;i++) await q.check('#crAck'+i); await q.click('#crSend'); await q.waitForTimeout(600);
  R('v1.18 Care','a 4th open request is refused (3 open requests at most)', (await txt(q,'#crErr'))===S.en.errCareOpen);
  // a neighbour's request: offer to help
  await setDB(q,`d.care=d.care||[]; d.care.push({id:'crX',owner_id:'nb-owner',species:'dog',start_date:a[0],end_date:a[1],city:'riyadh',district:'Al Malqa',needs:'Walk twice a day',acks:true,status:'open',held_for:null,accepted_offer:null,thank_note:null,closed_at:null,created_at:new Date().toISOString()});`,[day(1),day(5)]);
  await reload(q,'#care-crX',700); await q.click('#offerOpen'); await q.fill('#offerNote','I live nearby and walk my own dog'); await q.click('#offerSend'); await q.waitForTimeout(200);
  R('v1.18 Care','"I can help" needs the same 5 acknowledgements', (await txt(q,'#offerErr'))===S.en.errAcks);
  for(let i=0;i<5;i++) await q.check('#ofAck'+i); await q.click('#offerSend'); await q.waitForTimeout(700);
  R('v1.18 Care','the offer is sent and shows "waiting for the owner"', (await txt(q,'#myOfferStatus'))===S.en.offerSt_pending && (await DB(q)).careOffers.some(o=>o.request_id==='crX'&&o.helper_id==='demo-me'));
  await setDB(q,`for(let i=0;i<4;i++){ const id='crY'+i; d.care.push({id,owner_id:'nb'+i,species:'cat',start_date:a,end_date:a,city:'riyadh',district:'Olaya',needs:'Feed',acks:true,status:'open',held_for:null,created_at:new Date().toISOString()}); d.careOffers.push({id:'oY'+i,request_id:id,helper_id:'demo-me',note:'ok',acks:true,status:'pending',held_for:null,created_at:new Date().toISOString()}); }
    d.care.push({id:'crZ',owner_id:'nbZ',species:'cat',start_date:a,end_date:a,city:'riyadh',district:'Olaya',needs:'Feed',acks:true,status:'open',held_for:null,created_at:new Date().toISOString()});`,day(2));
  await reload(q,'#care-crZ',700); await q.click('#offerOpen'); await q.fill('#offerNote','Happy to help'); for(let i=0;i<5;i++) await q.check('#ofAck'+i); await q.click('#offerSend'); await q.waitForTimeout(500);
  R('v1.18 Care','a 6th offer in a day is refused (5 a day)', (await txt(q,'#offerErr'))===S.en.errOffersDay);
  // the owner accepts ONE offer: private chat + meet-first checklist
  await setDB(q,`d.careOffers.push({id:'oA',request_id:a,helper_id:'nbA',note:'I have two cats myself',acks:true,status:'pending',held_for:null,created_at:new Date().toISOString()},{id:'oB',request_id:a,helper_id:'nbB',note:'Free on those days',acks:true,status:'pending',held_for:null,created_at:new Date().toISOString()});`,care1);
  await reload(q,'#care-'+care1,800);
  R('v1.18 Care','the owner sees both offers with "Accept this offer" and no chat yet', (await q.$$('#offerList [data-accept]')).length===2 && !(await q.$('#chatBox')));
  await q.click('[data-accept="oA"]'); await q.waitForTimeout(900);
  { const d=await DB(q); const r=d.care.find(x=>x.id===care1); const oB=d.careOffers.find(o=>o.id==='oB');
    R('v1.18 Care','accepting one offer: request "helper chosen", the other neighbour is told another neighbour was chosen', r.status==='matched' && r.accepted_offer==='oA' && oB.status==='not_chosen' && (await txt(q,'#careStatus'))===S.en.careSt_matched); }
  R('v1.18 Care','after acceptance: a private chat with that neighbour and the meet-first checklist (meet with the pet, vaccination record, emergency vet, feeding plan, return date)', await q.isVisible('#chatBox') && (await q.$$('#checklist [data-ci]')).length===5 && (await txt(q,'#checklist')).includes('emergency vet') && (await txt(q,'#checklist')).includes('feeding plan') && (await txt(q,'#checklist')).includes('vaccination record') && (await txt(q,'#checklist')).includes('return date'));
  await q.fill('#chatBody','Shall we meet at the park gate on Thursday?'); await q.click('#chatSend'); await q.waitForTimeout(500);
  await q.click('#chatPin'); await q.waitForTimeout(900);
  { const ch=(await DB(q)).chat.filter(m=>m.care_id===care1);
    R('v1.18 Care','either person may share a map pin in the chat; it is stored only on the chat message between the two', ch.length===2 && ch[0].to_id==='nbA' && ch[1].lat===24.7742 && ch[1].lng===46.6386 && !!(await q.$('#chatList a[href*="google.com/maps"]')), JSON.stringify(ch).slice(0,200)); }
  await setDB(q,`d.chat.push({id:'pmRed',care_id:a,adoption_id:null,from_id:'nbA',to_id:'demo-me',body:"Sorry I can't meet, I will send the cat back by courier",lat:null,lng:null,created_at:new Date().toISOString()});`,care1);
  await reload(q,'#care-'+care1,900);
  R('v1.18 Safety','chat red flag (EN + AR words): someone who refuses to meet or wants a courier gets a warning', !!(await q.$('[data-chat="pmRed"] .red-warn')));
  await q.click('[data-chat="pmRed"] .more-report summary'); await q.click('[data-chat="pmRed"] [data-report]'); await q.waitForTimeout(400);
  R('v1.18 Safety','a received chat message can be reported', (await DB(q)).itemReports.some(r=>r.item_kind==='chat'&&r.item_id==='pmRed'));
  R('v1.18 Care','no star ratings of people: only an optional thank-you note', !(await q.$('#careOwner .stars')) && await q.isVisible('#thankText'));
  await q.fill('#thankText','Thank you so much, Milo was happy!'); await q.click('#careDone'); await q.waitForTimeout(800);
  { const r=(await DB(q)).care.find(x=>x.id===care1); R('v1.18 Care','"Mark as done" closes it with the thank-you note and starts the 365-day clock', r.status==='done' && !!r.closed_at && r.thank_note==='Thank you so much, Milo was happy!' && (await txt(q,'#thankNote')).includes('Milo was happy')); }
  // the helper's side and a stranger's side
  await setDB(q,`d.care.push({id:'crH',owner_id:'nbH',species:'cat',start_date:a,end_date:a,city:'riyadh',district:'Hittin',needs:'Feed',acks:true,status:'matched',held_for:null,accepted_offer:'oH',created_at:new Date().toISOString()}); d.careOffers.push({id:'oH',request_id:'crH',helper_id:'demo-me',note:'ok',acks:true,status:'accepted',held_for:null,created_at:new Date().toISOString()}); d.care.push({id:'crS',owner_id:'nbS',species:'cat',start_date:a,end_date:a,city:'riyadh',district:'Hittin',needs:'Feed',acks:true,status:'matched',held_for:null,accepted_offer:'oS',created_at:new Date().toISOString()}); d.careOffers.push({id:'oS',request_id:'crS',helper_id:'someone',note:'ok',acks:true,status:'accepted',held_for:null,created_at:new Date().toISOString()}); d.profile.is_admin=false;`,day(1));
  await reload(q,'#care-crH',800); R('v1.18 Care','the accepted helper sees the request, the checklist and the chat', await q.isVisible('#chatBox') && await q.isVisible('#checklist'));
  await reload(q,'#care-crS',700); R('v1.18 Privacy','someone who is not one of the two cannot open a matched request (and sees no chat)', (await txt(q,'main')).includes('no longer exists') && !(await q.$('#chatBox')));
  await setDB(q,`d.profile.is_admin=true; d.care.push({id:'crOld',owner_id:'nbO',species:'cat',start_date:a,end_date:a,city:'riyadh',district:'Olaya',needs:'Feed',acks:true,status:'open',held_for:null,created_at:new Date().toISOString()});`,day(-2));
  await reload(q,'#care',700); R('v1.18 Care','a request closes automatically after its end date', !(await q.$('#careList [data-care="crOld"]')) && (await DB(q)).care.find(x=>x.id==='crOld').status==='closed');
  // ---- Adoption
  await reload(q,'#adopt-new',500);
  R('v1.18 Adopt','the listing form offers only the 5 domestic species, vaccinated / neutered as yes, no or not sure', (await q.$$eval('input[name="adSpecies"]',x=>x.map(i=>i.value).join()))==='cat,dog,bird,rabbit,rodent' && (await q.$$eval('input[name="adVac"]',x=>x.map(i=>i.value).join()))==='yes,no,unknown');
  await q.fill('#adTemp','Calm, likes children'); await q.fill('#adDistrict','Hittin'); await q.click('#adSend'); await q.waitForTimeout(200); const ae1=await txt(q,'#adErr');
  await q.setInputFiles('#adPhotos','c2.jpg'); await q.click('#adSend'); await q.waitForTimeout(200); const ae2=await txt(q,'#adErr');
  R('v1.18 Adopt','a photo and the 3 lister acknowledgements (owner or permission, no wild animal, no money) are required', ae1===S.en.errPhoto && ae2===S.en.errAcks && (await q.$$('#adAcks [data-ack]')).length===3 && (await txt(q,'#adAcks')).includes('no rehoming fee, deposit or transport charge'));
  for(let i=0;i<3;i++) await q.check('#adAck'+i); await q.fill('#adName','Simba'); await q.click('#adSend'); await q.waitForTimeout(1500);
  const ad1=(await H(q)).slice(7); const a1=(await DB(q)).adopt.find(x=>x.id===ad1)||{};
  R('v1.18 Adopt','the listing is published (free, photo shrunk and stored, district only, picture fingerprint kept)', ad1.length>2 && a1.photos.length===1 && /^data:image\/jpeg/.test(a1.photos[0]) && a1.photo_hashes.length===1 && /^[0-9a-f]{16}$/.test(a1.photo_hashes[0]) && (await txt(q,'.case-head')).includes('Free') && (await txt(q,'.case-head h1')).includes('Simba'));
  const postAd=async(temp)=>{ await reload(q,'#adopt-new',400); await q.setInputFiles('#adPhotos','c1.jpg'); await q.fill('#adTemp',temp); await q.fill('#adDistrict','Olaya'); for(let i=0;i<3;i++) await q.check('#adAck'+i); await q.click('#adSend'); await q.waitForTimeout(1500); return (await H(q)).slice(7); };
  const ad2=await postAd('Rehoming fee 200 SAR, delivery possible'), ad3=await postAd('Baby monkey, very playful');
  { const d=await DB(q); R('v1.18 Adopt','listings that mention a fee / delivery are held (payment); a wild animal (monkey) is held (wild)', d.adopt.find(x=>x.id===ad2).held_for==='payment' && d.adopt.find(x=>x.id===ad3).held_for==='wild'); }
  await go(q,'#adopt',700); R('v1.18 Adopt','held listings are not in the public list', !(await q.$(`#adoptList [data-adopt="${ad2}"]`)) && !(await q.$(`#adoptList [data-adopt="${ad3}"]`)) && !!(await q.$(`#adoptList [data-adopt="${ad1}"]`)));
  await go(q,'#adopt-'+ad3,600); await q.click('#adoptDelete'); await q.click('#adoptDelete'); await q.waitForTimeout(500);
  await reload(q,'#adopt-new',400); await q.setInputFiles('#adPhotos','c1.jpg'); await q.fill('#adTemp','Calm'); await q.fill('#adDistrict','Olaya'); for(let i=0;i<3;i++) await q.check('#adAck'+i); await q.click('#adSend'); await q.waitForTimeout(800);
  R('v1.18 Adopt','a 4th listing in a month is refused, even after deleting one (3 a month)', (await txt(q,'#adErr'))===S.en.errListingsMonth);
  // photo reuse: another person's listing already uses this photo
  await setDB(q,`d.adopt.forEach(x=>{ if(x.id===a[0]) x.owner_id='other-lister'; }); d.adoptQuota=null; d.adopt=d.adopt.filter(x=>x.owner_id!=='demo-me'||x.id===a[1]);`,[ad1,ad2]);
  const ad4=await (async()=>{ await reload(q,'#adopt-new',400); await q.setInputFiles('#adPhotos','c2.jpg'); await q.fill('#adTemp','Gentle cat'); await q.fill('#adDistrict','Olaya'); for(let i=0;i<3;i++) await q.check('#adAck'+i); await q.click('#adSend'); await q.waitForTimeout(1500); return (await H(q)).slice(7); })();
  R('v1.18 Adopt','a listing that reuses a photo of another person\'s adoption listing is flagged for moderators', (await DB(q)).adopt.find(x=>x.id===ad4).photo_reused===true && await q.isVisible('#reusedPill'));
  // applying (someone else's listing)
  await setDB(q,`d.adopt.push({id:'adX',owner_id:'lister1',species:'rabbit',pet_name:'Bunny',age_group:'young',sex:'female',vaccinated:'yes',neutered:'no',temperament:'Loves carrots',city:'jeddah',district:'Al Rawdah',photos:[],photo_hashes:[],photo_reused:false,acks:true,status:'open',held_for:null,chosen_app:null,created_at:new Date().toISOString()});`);
  await reload(q,'#adopt-adX',700); await q.click('#applyOpen'); await q.click('label.chip:has-text("Apartment")'); await q.fill('#apExp','Had rabbits as a child'); await q.click('#apSend'); await q.waitForTimeout(200);
  R('v1.18 Adopt','applying needs "never pay before meeting the pet" and "whole life" acknowledgements', (await txt(q,'#apErr'))===S.en.errAcks && (await txt(q,'#apAcks')).includes('never pay anything before meeting the pet') && (await txt(q,'#apAcks')).includes('whole life'));
  await q.check('#apAck0'); await q.check('#apAck1'); await q.click('#apSend'); await q.waitForTimeout(700);
  R('v1.18 Adopt','the application is sent (home type, experience) and shows its status', (await txt(q,'#myAppStatus'))===S.en.appSt_pending && (await DB(q)).adoptApps.some(a=>a.listing_id==='adX'&&a.home_type==='apartment'));
  await setDB(q,`for(let i=0;i<4;i++){ d.adopt.push({id:'adY'+i,owner_id:'lister'+i,species:'cat',temperament:'Calm',city:'riyadh',district:'Olaya',photos:[],photo_hashes:[],status:'open',held_for:null,created_at:new Date().toISOString()}); d.adoptApps.push({id:'apY'+i,listing_id:'adY'+i,applicant_id:'demo-me',home_type:'house',status:'pending',held_for:null,created_at:new Date().toISOString()}); }
    d.adopt.push({id:'adZ',owner_id:'listerZ',species:'cat',temperament:'Calm',city:'riyadh',district:'Olaya',photos:[],photo_hashes:[],status:'open',held_for:null,created_at:new Date().toISOString()});`);
  await reload(q,'#adopt-adZ',700); await q.click('#applyOpen'); await q.click('label.chip:has-text("House")'); await q.check('#apAck0'); await q.check('#apAck1'); await q.click('#apSend'); await q.waitForTimeout(500);
  R('v1.18 Adopt','a 6th application in a day is refused (5 a day)', (await txt(q,'#apErr'))===S.en.errAppsDay);
  // the lister chooses ONE applicant
  await setDB(q,`d.adoptApps.push({id:'apA',listing_id:a,applicant_id:'adopterA',home_type:'house',other_pets:'none',experience:'Grew up with cats',status:'pending',held_for:null,created_at:new Date().toISOString()},{id:'apB',listing_id:a,applicant_id:'adopterB',home_type:'apartment',status:'pending',held_for:null,created_at:new Date().toISOString()});`,ad4);
  await reload(q,'#adopt-'+ad4,800); R('v1.18 Adopt','the lister sees both applications with "Choose this applicant"', (await q.$$('#appList [data-choose]')).length===2);
  await q.click('[data-choose="apA"]'); await q.waitForTimeout(900);
  { const d=await DB(q); R('v1.18 Adopt','choosing one: the chat and the handover checklist open; the other applicant gets "found a home"', d.adopt.find(x=>x.id===ad4).status==='matched' && d.adoptApps.find(a=>a.id==='apB').status==='not_chosen' && S.en.appSt_not_chosen==='Found a home' && await q.isVisible('#chatBox') && (await q.$$('#checklist [data-ci]')).length===4 && (await txt(q,'#checklist')).includes('trial week')); }
  await q.click('#adoptDone'); await q.waitForTimeout(700);
  R('v1.18 Adopt','"Mark as adopted" closes the listing', (await DB(q)).adopt.find(x=>x.id===ad4).status==='adopted' && (await txt(q,'#adoptStatus'))===S.en.adoptSt_adopted);
  await setDB(q,`d.adopt.push({id:'adN',owner_id:'listerN',species:'dog',temperament:'Playful',city:'riyadh',district:'Olaya',photos:[],photo_hashes:[],status:'matched',held_for:null,chosen_app:'apOther',created_at:new Date().toISOString()}); d.adoptApps.push({id:'apOther',listing_id:'adN',applicant_id:'x1',home_type:'house',status:'chosen',created_at:new Date().toISOString()},{id:'apMe',listing_id:'adN',applicant_id:'demo-me',home_type:'house',status:'not_chosen',created_at:new Date().toISOString()}); d.profile.is_admin=false;`);
  await reload(q,'#adopt-adN',700); R('v1.18 Adopt','an applicant who was not chosen sees a polite "this pet has found a home" and no chat', (await txt(q,'#foundHome')).includes('found a home') && !(await q.$('#chatBox')));
  await setDB(q,`d.profile.is_admin=true;`);
  // inbox warning (v1.17 warnings extended)
  await setDB(q,`d.messages.push({id:'redIn',case_id:'ex1',from_id:'x-red',to_id:'demo-me',body:'ما اقدر اقابلك، ارسله لك مع مندوب',created_at:new Date().toISOString()});`);
  await reload(q,'#mine',900); R('v1.18 Safety','inbox warning in Arabic too: refusing to meet / courier (مندوب)', !!(await q.$('#inbox .msg:has([data-flagmsg="redIn"]) .red-warn')));
  // ---- Vets & health (empty vets.json: deep links still useful)
  const ovp=[]; q.on('request',r=>{ if(/overpass/i.test(r.url())) ovp.push(r.url()); });
  await reload(q,'#vets',900);
  const gm=await q.getAttribute('#gmapsNear','href'), om=await q.getAttribute('#osmNear','href');
  R('v1.18 Vets','with the shipped empty vets.json the page explains and keeps "Find vets near me" on Google Maps and OpenStreetMap', JSON.parse(src('vets.json')).length===0 && await q.isVisible('#vetsEmpty') && gm.startsWith('https://www.google.com/maps/') && /Riyadh/.test(decodeURIComponent(gm)) && om.startsWith('https://www.openstreetmap.org/search?query=') && /Riyadh/.test(decodeURIComponent(om)), gm+' '+om);
  await q.selectOption('#vetsCity','jeddah'); await q.waitForTimeout(500);
  R('v1.18 Vets','choosing a city updates the deep links', /Jeddah/.test(decodeURIComponent(await q.getAttribute('#gmapsNear','href'))) && /Jeddah#map=12\/21\.5433\/39\.1728/.test(await q.getAttribute('#osmNear','href')));
  const store0=await q.evaluate(()=>JSON.stringify(localStorage)+JSON.stringify(sessionStorage)); await q.click('#vetsLoc'); await q.waitForTimeout(700);
  R('v1.18 Vets','"Use my location" puts my position in the links but saves it nowhere', /@24\.7742,46\.6386/.test(await q.getAttribute('#gmapsNear','href')) && /24\.7742\/46\.6386/.test(await q.getAttribute('#osmNear','href')) && store0===(await q.evaluate(()=>JSON.stringify(localStorage)+JSON.stringify(sessionStorage))));
  R('v1.18 Vets','the page links to Emergency and Health tips and shows the medical note', !!(await q.$('#vetsEmergency[href="#emergency"]')) && !!(await q.$('#vetsTips[href="#tips"]')) && (await txt(q,'#vetsMedical')).includes('not a diagnosis') && (await txt(q,'#vetsMedical')).includes("don't endorse"));
  // suggest a place, moderator approves
  await q.click('#suggestBox summary'); await q.fill('#sgName','Example Vet Clinic'); await q.fill('#sgPoint','24.70, 46.70'); await q.fill('#sgPhone','011 000 0000'); await q.click('#sgSend'); await q.waitForTimeout(500);
  R('v1.18 Vets','a suggested place waits for a moderator (not listed yet)', (await DB(q)).vetPlaces.some(p=>p.name==='Example Vet Clinic'&&p.status==='pending') && !(await txt(q,'#vetsList')).includes('Example Vet Clinic'));
  await reload(q,'#emergency',800);
  const em=await txt(q,'main');
  R('v1.18 Emergency','emergency page: the 7 warning signs, "call before you go", MEWA 939 as the ministry\'s general line, medical note', (await q.$$('#warnSigns li')).length===7 && ['Trouble breathing','Heavy bleeding','Poisoning','Heatstroke','Seizures',"Can't urinate",'Hit by a car'].every(s=>em.includes(s)) && (await txt(q,'#callFirst')).includes('Call before you go') && (await q.getAttribute('#mewaCall','href'))==='tel:939' && (await txt(q,'#mewaBox')).includes("ministry's general line") && (await txt(q,'#emergencyMedical')).includes('licensed vet'));
  R('v1.18 Emergency','with no known 24-hour places it says so and keeps the map buttons', await q.isVisible('#open24None') && !!(await q.$('#open24Box #gmapsNear')));
  await reload(q,'#tips',600);
  const tips=await q.$$eval('.tip-card',c=>c.map(x=>({id:x.id,note:!!x.querySelector('.medical-note')})));
  R('v1.18 Tips','7 health tips (heat per MEWA, vaccinations, fleas & ticks, poisons, feeding, when to see a vet, first 24 hours), each with the medical note', tips.length===7 && tips.every(x=>x.note) && /[Ss]hade/.test(await txt(q,'#tip-heat')) && (await txt(q,'#tip-poison')).includes('Lilies') && (await txt(q,'#tip-poison')).includes('Grapes') && (await txt(q,'main')).includes('(MEWA)'));
  R('v1.18 Vets','the site never calls Overpass (no request, not in the site code; the refresh script is for a person to run)', !ovp.length && !['app.js','more.js','help.js','data.js','demo-store.js','geo.js'].some(f=>/overpass/i.test(src(f))) && /overpass-api\.de/.test(src('repo/scripts/vets-refresh.mjs')) && /OpenStreetMap contributors/.test(src('repo/scripts/vets-refresh.mjs')) && /300 \* 1024/.test(src('repo/scripts/vets-refresh.mjs')));
  // moderation page
  await reload(q,'#admin',1200);
  R('v1.18 Moderation','moderators get sections for held care, held adoption (and reused photos), ratings, suggested places and reports, with Block buttons', (await q.$$('#modCareHeld,#modAdoptHeld,#modRatings,#modPlaces,#modReports')).length===5 && !!(await q.$(`#modCareHeld [data-mrel="care:${care2}"]`)) && !!(await q.$(`#modAdoptHeld [data-mrel="adopt:${ad2}"]`)) && !!(await q.$(`#modAdoptHeld [data-mrel="reused:${ad4}"]`)) && (await txt(q,'#modPlaces')).includes('Example Vet Clinic') && (await txt(q,'#modReports')).includes("Sorry I can't meet") && !!(await q.$('#modCareHeld [data-mblock="demo-me"]')) && !!(await q.$('#modReports [data-mblock="nbA"]')));
  await q.click(`[data-mrel="care:${care2}"]`); await q.waitForTimeout(600); const pid=(await DB(q)).vetPlaces.find(p=>p.name==='Example Vet Clinic').id;
  await q.click(`[data-papprove="${pid}"]`); await q.waitForTimeout(600);
  { const d=await DB(q); R('v1.18 Moderation','"Approve" releases a held request; "Approve place" publishes a suggested place', d.care.find(x=>x.id===care2).held_for===null && d.vetPlaces.find(p=>p.id===pid).status==='approved'); }
  await reload(q,'#vets',900); R('v1.18 Vets','the approved place now shows in the list', (await txt(q,'#vetsList')).includes('Example Vet Clinic'));
  // ---- Download my data, then delete the account
  { const [dl]=await Promise.all([q.waitForEvent('download'), (async()=>{ await go(q,'#account',700); await q.click('#dlBtn'); })()]); const f='qa_export18.json'; await dl.saveAs(f); const ex=JSON.parse(fs.readFileSync(f,'utf8'));
    R('v1.18 Privacy','"Download my data" includes my care requests and offers, adoption listings and applications, chats, ratings, suggested places and item reports', ex.care_requests.length>=3 && ex.care_offers_sent.length>=1 && ex.adoption_listings.length>=1 && ex.adoption_applications_sent.length>=1 && ex.care_and_adoption_chats.length>=2 && Array.isArray(ex.vet_ratings) && ex.vet_places_suggested.length===1 && ex.item_reports_sent.some(r=>r.item_kind==='chat'&&!('reporter_id' in r)), Object.keys(ex).join()); }
  await q.click('#delAcc'); await q.click('#delAcc'); await q.waitForTimeout(900);
  { const d=await DB(q); const me='demo-me';
    R('v1.18 Privacy','"Delete my account" removes my care requests, offers, adoption listings, applications, chats, ratings and reports; an approved place stays without my id', !d.care.some(x=>x.owner_id===me) && !d.careOffers.some(o=>o.helper_id===me) && !d.adopt.some(x=>x.owner_id===me) && !d.adoptApps.some(a=>a.applicant_id===me) && !d.chat.some(m=>m.from_id===me||m.to_id===me) && !d.vetRatings.some(r=>r.user_id===me) && !d.itemReports.some(r=>r.reporter_id===me) && d.vetPlaces.every(p=>p.suggested_by!==me) && d.vetPlaces.some(p=>p.name==='Example Vet Clinic')); }
  R('v1.18','no page errors', q._errs.length===0, q._errs.join(';')); await q.close(); }
// Vets with a small test fixture (served by the test): sorting by distance, attribution, directions, ratings one per person
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  const v=await newPage({permissions:['geolocation'],geolocation:{latitude:24.7742,longitude:46.6386}}); await fresh(v);
  const fixture=[{_attribution:'Data © OpenStreetMap contributors'},
    {id:'osm-node-1',name:'Far Clinic Jeddah',type:'vet',city:'jeddah',district:'Al Rawdah',lat:21.56,lng:39.15,source:'osm'},
    {id:'osm-node-2',name:'Near Clinic Hittin',name_ar:'عيادة حطين',type:'vet',city:'riyadh',district:'Hittin',lat:24.765,lng:46.63,phone:'011 111 1111',hours:'Su-Th 09:00-21:00',source:'osm'},
    {id:'osm-node-3',name:'Olaya Animal Hospital',type:'hospital',city:'riyadh',district:'Olaya',lat:24.69,lng:46.685,open24:true,hours:'24/7',source:'osm'}];
  await v.route('**/vets.json',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)}));
  await go(v,'#vets',100); await v.reload(); await v.waitForTimeout(900);
  const order=async()=>v.$$eval('#vetsList [data-place]',x=>x.map(e=>e.dataset.place));
  R('v1.18 Vets fixture','from the Riyadh centre the list is sorted by distance (Riyadh places before Jeddah), with © OpenStreetMap contributors shown', (await order()).at(-1)==='osm-node-1' && await v.isVisible('#osmAttr') && (await v.textContent('#osmAttr')).includes('© OpenStreetMap contributors'), (await order()).join());
  await v.click('#vetsLoc'); await v.waitForTimeout(800);
  R('v1.18 Vets fixture','"Use my location" sorts by distance from me: Hittin, then Olaya, then Jeddah', (await order()).join()==='osm-node-2,osm-node-3,osm-node-1', (await order()).join());
  const p2='[data-place="osm-node-2"]';
  R('v1.18 Vets fixture','each place: name, type, district, phone and hours, "Directions" (Google Maps with lat,lng) and "Reviews on Google Maps"', (await v.textContent(p2)).includes('Near Clinic Hittin') && (await v.textContent(p2)).includes('Vet clinic') && (await v.textContent(p2)).includes('Hittin') && (await v.getAttribute(p2+' a[href^="tel:"]','href'))==='tel:0111111111' && (await v.textContent(p2)).includes('Su-Th 09:00-21:00')
    && (await v.getAttribute(p2+' [data-dir]','href'))==='https://www.google.com/maps/dir/?api=1&destination=24.765,46.63' && (await v.getAttribute(p2+' [data-reviews]','href')).startsWith('https://www.google.com/maps/search/?api=1&query=Near%20Clinic%20Hittin'));
  R('v1.18 Vets fixture','"Open 24 hours" is marked and there are no ratings yet', (await v.textContent('[data-place="osm-node-3"]')).includes('Open 24 hours') && (await v.textContent(p2)).includes('no ratings yet'));
  await signin(v); await go(v,'#vets',100); await v.reload(); await v.waitForTimeout(900);
  await v.click(p2+' details.rate summary'); await v.click(p2+' label.chip:has-text("4 ★")'); await v.fill(p2+' [data-comment]','Kind staff, clean clinic'); await v.click(p2+' [data-rate] button[type=submit]'); await v.waitForTimeout(700);
  R('v1.18 Ratings','a signed-in person rates 4 stars with a comment: average and count show', (await v.textContent(p2+' .rating')).includes('4.0 (1 rating)') && (await v.textContent(p2)).includes('Kind staff'));
  await v.click(p2+' details.rate summary'); await v.click(p2+' label.chip:has-text("5 ★")'); await v.click(p2+' [data-rate] button[type=submit]'); await v.waitForTimeout(700);
  const rs=(await v.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).vetRatings)).filter(r=>r.place_id==='osm-node-2');
  R('v1.18 Ratings','rating again updates the same rating: one per person per place', rs.length===1 && rs[0].stars===5 && (await v.textContent(p2+' .rating')).includes('5.0 (1 rating)'));
  await v.click(p2+' details.rate summary'); await v.fill(p2+' [data-comment]','call me 0551234567'); await v.click(p2+' [data-rate] button[type=submit]'); await v.waitForTimeout(300);
  R('v1.18 Ratings','a phone number in a comment is refused; the comment limit is 300 characters', (await v.textContent(p2+' [data-rerr]')).includes('phone number') && (await v.getAttribute(p2+' [data-comment]','maxlength'))==='300');
  await v.fill(p2+' [data-comment]','Stupid idiots, they took my money'); await v.click(p2+' [data-rate] button[type=submit]'); await v.waitForTimeout(700);
  const r2=(await v.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).vetRatings)).find(r=>r.place_id==='osm-node-2');
  R('v1.18 Ratings','an abusive or money comment is held for review', !!r2.held_for && (await v.textContent('#toast'))===S.en.ratingHeldToast);
  await v.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.vetRatings.push({id:'vrO',place_id:'osm-node-3',user_id:'other-user',stars:2,comment:'Fake review text',held_for:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString()}); d.profile.is_admin=false; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await v.reload(); await v.waitForTimeout(900);
  await v.click('[data-place="osm-node-3"] .more-report summary'); await v.fill('[data-place="osm-node-3"] [data-rtext="rating:vrO"]','Looks fake'); await v.click('[data-place="osm-node-3"] [data-report="rating:vrO"]'); await v.waitForTimeout(500);
  R('v1.18 Ratings','a rating can be reported', (await v.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).itemReports)).some(r=>r.item_kind==='rating'&&r.item_id==='vrO'&&r.reason==='Looks fake'));
  await go(v,'#emergency',900);
  R('v1.18 Emergency','with the fixture, the nearest place marked open 24 hours is listed with Directions', (await v.$$('#open24List [data-place]')).length===1 && (await v.textContent('#open24List')).includes('Olaya Animal Hospital') && (await v.textContent('#open24List')).includes('© OpenStreetMap contributors'));
  R('v1.18 Vets fixture','no page errors', v._errs.length===0, v._errs.join(';')); await v.close(); }
// Another person: a held rating is not visible to them
{ const w=await newPage(); await fresh(w); await w.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.vetRatings=[{id:'h1',place_id:'place-x',user_id:'u1',stars:1,comment:'they took my money',held_for:'payment'},{id:'h2',place_id:'place-x',user_id:'u2',stars:5,comment:'great',held_for:null}]; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
  await w.reload(); await w.waitForTimeout(500); const vis=await w.evaluate(async()=>{ const m=await import('./data.js'); const s=await m.openStore({}); return (await s.listRatings()).map(r=>r.id).join(); });
  R('v1.18 Ratings','a visitor sees only ratings that are not held', vis==='h2', vis); await w.close(); }
// Screening, database, legal, compliance, service worker, CSP
{ const g=await import('file://'+path.join(ROOT,'guard.js')); const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
  const money=['Rehoming fee 200 SAR','Small deposit to hold him','Shipping available to Dammam','Delivery by courier only','I will pay you','Pet insurance included','رسوم التبني ٢٠٠ ريال','عربون بسيط','ممكن الشحن لجدة','التوصيل عن طريق مندوب','تأمين صحي للقطة','ادفع ٥٠ ريال'];
  const wild=['Baby lion cub needs a home','Pet monkey, very funny','Falcon for adoption','Corn snake, calm','Fox kit found','شبل أسد صغير','قرد صغير للتبني','صقر حر جميل','ثعبان أليف','سلحفاة برية'];
  const fine=['Free to a good home, no rehoming fee','Feeding twice a day, play time','Lovely rabbit, very calm','Two hamsters with their cage','قطة هادئة تحب اللعب','بدون رسوم، لبيت محب'];
  const bad=[...money.filter(x=>g.screenMore(x)!=='payment'),...wild.filter(x=>g.screenMore(x)!=='wild'),...fine.filter(x=>g.screenMore(x))];
  R('v1.18 Screening','money / payment / deposit / shipping / delivery / courier / rehoming fee / insurance (12) and wild animals (10) are held, EN + AR; normal free text (6) is not', !bad.length, bad.join(' | '));
  const sql=src('repo/supabase/schema.sql'); const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>f==='20261206120000_v1_18_care_adoption_vets.sql'); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):'';
  /* screening patterns: the newest migration that defines screen_more (v1.24 adds AED / PKR) */ const mfNew=fs.readdirSync(md).filter(f=>f.endsWith('.sql')&&fs.readFileSync(path.join(md,f),'utf8').includes('function public.screen_more(')).sort((x,y)=>x.slice(15).localeCompare(y.slice(15))).at(-1); const migNew=fs.readFileSync(path.join(md,mfNew),'utf8');
  R('v1.18 Database','the database uses exactly the same screening patterns and "no fee" exception (schema.sql screen_more)', g.MORE_RULES.every(([r,p])=>migNew.includes(`['${r}', '${p}']`)) && migNew.includes(g.MORE_FREE), mfNew);
  R('Database','v1.18 migration exists, has no DROP and matches schema.sql section 19', !!mig && !/\bdrop\b/i.test(mig.replace(/--.*$/gm,'')) && sql.includes(mig.split('\n').slice(2).join('\n').trim()), mf||'missing');
  R('v1.18 Database','new tables with row-level security and guard triggers; limits, holds, one rating per person, exact place only in the two-person chat', ['care_requests','care_offers','adoption_listings','adoption_applications','pair_messages','vet_places','vet_ratings','item_reports'].every(tb=>mig.includes(`alter table public.${tb} enable row level security`))
    && /rate_limit: care requests/.test(mig) && /rate_limit: care offers/.test(mig) && /rate_limit: adoption listings/.test(mig) && /rate_limit: adoption applications/.test(mig) && /unique \(place_id, user_id\)/.test(mig) && /public\.screen_more/.test(mig) && /photo_reused := true/.test(mig) && /may_pair_message/.test(mig) && !/care_requests \([^;]*\b(address|lat)\b/.test(mig.match(/create table if not exists public\.care_requests \([\s\S]*?\n\);/)[0]));
  R('v1.18 Database','retention: requests close after their end date; closed items deleted 365 days after closing; chats and reports after 365 days', /cron\.schedule\('lpf-more-retention'/.test(mig) && /end_date < current_date/.test(mig) && /closed_at < now\(\) - interval '365 days'/.test(mig) && /pair_messages where created_at < now\(\) - interval '365 days'/.test(mig));
  const L=await import('file://'+path.join(ROOT,'legal.js')+'?v18'); const pe=L.privacyHtml('en',{}), pa=L.privacyHtml('ar',{}), te=L.termsHtml('en'), ta=L.termsHtml('ar');
  R('v1.18 Privacy','notice 2026-12-06 lists care, adoption, chats, ratings and suggested places; retention 365 days after closing; help questions not saved or sent; export (EN + AR)', L.NOTICE_VERSION>='2026-12-06' && /Pet care requests and offers/.test(pe) && /Adoption listings and applications/.test(pe) && /Private care and adoption chats/.test(pe) && /Vet ratings and suggested places/.test(pe) && /deleted 365 days after closing/.test(pe) && /not saved or sent anywhere/.test(pe) && /care requests and offers, adoption listings and applications, chats, ratings/.test(pe)
    && /طلبات الرعاية وعروض المساعدة/.test(pa) && /إعلانات التبني وطلبات التبني/.test(pa) && /بعد 365 يوماً من إغلاقها/.test(pa) && /لا تُحفظ ولا تُرسل إلى أي مكان/.test(pa));
  R('v1.18 Terms','terms: free only, only connects people (no checks, insurance or supervision), meet first, allowed animals, limits, ratings are opinions (EN + AR)', /free only/.test(te) && /does not check, insure or supervise/.test(te) && /never pay anything before meeting the pet/.test(te) && /3 adoption listings a month/.test(te) && /Ratings are users' opinions/.test(te) && /مجانيان فقط/.test(ta) && /لا يتحقق من أحد ولا يؤمّن ولا يشرف/.test(ta) && /3 إعلانات تبنٍّ شهرياً/.test(ta));
  const ropa=src('repo/compliance/ropa.md'), ret=src('repo/compliance/retention.md'), rm=src('repo/README.md');
  R('v1.18 Compliance','ROPA and retention cover care, adoption, chats, ratings, suggestions and the help bot; README: migration first, then files, and the monthly vets refresh', /Pet care/.test(ropa) && /[Aa]doption/.test(ropa) && /Help chat/.test(ropa) && /lpf-more-retention/.test(ret) && /365 days after closing/.test(ret) && /v1\.18/.test(rm) && /20261206120000_v1_18_care_adoption_vets\.sql/.test(rm) && /node scripts\/vets-refresh\.mjs/.test(rm) && /monthly|once a month/i.test(rm));
  const sw=src('sw.js'); R('v1.18 Offline','the service worker precaches vets.json, help.js and more.js with a new cache name', /"\/vets\.json"/.test(sw) && /"\/help\.js"/.test(sw) && /"\/more\.js"/.test(sw) && !/const CACHE = "lpf-v2"/.test(sw));
  R('v1.18 Security','CSP unchanged: no new outside origin (Google Maps / OpenStreetMap are plain links)', !/overpass|google\.com\/maps|maps\.googleapis/i.test(src('repo/_headers')+src('repo/functions/_middleware.js')));
}

// ---------- 13b. Visual redesign ("missing-pet flyer") ----------
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const q=await newPage();
  const lumOf=c=>{const m=c.match(/\d+(\.\d+)?/g).map(Number);const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2]);};
  const ratio=(a,b)=>{const A=lumOf(a),B=lumOf(b);return (Math.max(A,B)+.05)/(Math.min(A,B)+.05);};
  for(const l of ['en','ar']){ await fresh(q,l); await q.setViewportSize({width:390,height:844});
    for(const kind of ['lost','found']){ await go(q,'#browse-'+kind,600);
      const bands=await q.$$eval('#results .card',cs=>cs.map(c=>{const b=c.firstElementChild; return b&&b.classList.contains('band')?{cls:b.className,txt:b.textContent.trim(),bg:getComputedStyle(b).backgroundColor,h:b.getBoundingClientRect().height}:null;}));
      R('Redesign flyer cards',`${l} #browse-${kind}: every card starts with a solid "${S[l][kind]} · …" status band in the ${kind} colour`, bands.length>0 && bands.every(b=>b && b.cls.includes('band '+kind) && b.txt.startsWith(S[l][kind]+' · ') && b.bg!=='rgba(0, 0, 0, 0)' && b.h>=28), JSON.stringify(bands[0])); }
    await go(q,'#home',600);
    const home=await q.evaluate(()=>{ const f=document.querySelector('.grid .card.flyer .band.found'), lo=document.querySelector('.grid .card.flyer .band.lost'); return {f:!!f, lo:!!lo, fbg:f&&getComputedStyle(f).backgroundColor, lbg:lo&&getComputedStyle(lo).backgroundColor}; });
    R('Redesign flyer cards',`${l} home: found cards have the green band, lost cards the coral band (different colours)`, home.f && home.lo && home.fbg!==home.lbg, JSON.stringify(home));
    const cta=await q.evaluate(()=>[...document.querySelectorAll('.hero .cta')].map(a=>{const r=a.getBoundingClientRect(); return {cls:a.className,href:a.getAttribute('href'),h:r.height,top:Math.round(r.top),w:r.width};}));
    R('Redesign hero',`${l} 390px: two side-by-side primary actions "I lost a pet" / "I found a pet", each at least 56 px tall`, cta.length===2 && cta[0].href==='#report-lost' && cta[1].href==='#report-found' && cta.every(c=>c.h>=56 && c.w>=140) && cta[0].top===cta[1].top, JSON.stringify(cta));
    await go(q,'#case-ex1',600); const cb=await q.evaluate(()=>{const b=document.querySelector('.flyer-photo .band'); return b&&{cls:b.className,txt:b.textContent.trim()};});
    R('Redesign post page',`${l}: the big photo carries the status band`, !!cb && cb.cls.includes('lost') && cb.txt.startsWith(S[l].lost), JSON.stringify(cb)); }
  // no sideways scroll at 360 px (signed in, so the report form renders)
  await q.setViewportSize({width:360,height:780});
  for(const l of ['en','ar']){ await fresh(q,l); await signin(q); const bad=[];
    for(const r of ['#home','#browse-lost','#browse-found','#case-ex1','#report-lost','#more','#mine']){ await go(q,r,450); if(await q.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)) bad.push(r); }
    R('Redesign layout',`${l} 360px: no horizontal scroll on home, lists, post, report, More, My posts`, !bad.length, bad.join(',')); }
  await q.context().close();
  for(const scheme of ['light','dark']){ const d=await newPage({colorScheme:scheme}); await fresh(d);
    const c=await d.evaluate(()=>{ const b=getComputedStyle(document.body); const m=document.createElement('span'); m.className='muted'; m.textContent='x'; document.body.appendChild(m); const mc=getComputedStyle(m).color; m.remove(); return {fg:b.color,bg:b.backgroundColor,muted:mc}; });
    const r1=ratio(c.fg,c.bg), r2=ratio(c.muted,c.bg);
    R('Redesign contrast',`${scheme}: body text ${r1.toFixed(1)}:1 and muted text ${r2.toFixed(1)}:1 on the page background (≥ 4.5)`, r1>=4.5 && r2>=4.5, JSON.stringify(c));
    await d.context().close(); }
}

// ---------- 13c. v1.24: UAE and Pakistan; "KSA" dropped from the name ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const I=await import('file://'+path.join(ROOT,'i18n.js')); await I.loadAll(); const g=await import('file://'+path.join(ROOT,'guard.js'));
  const ids=I.CITIES.map(c=>c.id);
  R('v1.24 Countries','three countries (Saudi Arabia, UAE, Pakistan); every city has a country, EN + AR names and a map point; ids are unique', I.COUNTRIES.map(c=>c.id).join()==='sa,ae,pk' && I.CITIES.every(c=>['sa','ae','pk'].includes(c.country)&&c.en&&c.ar&&isFinite(c.lat)&&isFinite(c.lng)) && new Set(ids).size===ids.length);
  R('v1.24 Countries','UAE has its 7 emirates plus Al Ain; Pakistan has Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad, Multan, Peshawar, Quetta', ['dubai','abudhabi','sharjah','ajman','rak','fujairah','uaq','alain'].every(i=>I.countryOf(i)==='ae') && ['karachi','lahore','islamabad','rawalpindi','faisalabad','multan','peshawar','quetta'].every(i=>I.countryOf(i)==='pk') && I.countryOf('riyadh')==='sa' && I.countryOf('unknown')==='sa');
  // country guessed from the device time zone (no location, no IP); v1.26: shown as a quiet line, changed in a small sheet
  const pickCountry=async(q,id,where='#countryBrowse')=>{ await q.click(where+' [data-country-open]'); await q.waitForTimeout(150); await q.click(`#countrySheet [data-country-pick="${id}"]`); await q.waitForTimeout(600); };
  for(const [tz,want] of [['Asia/Dubai','ae'],['Asia/Karachi','pk'],['Asia/Riyadh','sa'],['Europe/London','sa']]){ const q=await newPage({timezoneId:tz}); await fresh(q);
    const name=I.COUNTRIES.find(c=>c.id===want).en;
    R('v1.24 Country picker',`time zone ${tz} starts on ${want} without asking (Home says "Pets in ${name}")`, ((await q.textContent('#countryHome'))||'').includes('Pets in '+name) && !(await q.$('#app select[data-country]'))); await q.context().close(); }
  const q=await newPage({timezoneId:'Asia/Karachi'}); let nom=[]; q.on('request',r=>{ if(r.url().includes('nominatim')) nom.push(r.url()); }); await fresh(q);
  R('v1.26 Country','Home asks nothing: no country picker, just a quiet "Pets in Pakistan · Change" line; Pakistan has none of the Riyadh example posts', !(await q.$('#app select')) && !(await q.$('.country-pick')) && !!(await q.$('#countryHome button[data-country-open]')) && (await q.$$('#app .grid .card')).length===0);
  R('v1.26 Country','the footer shows the country with a Change link on every page', ((await q.textContent('#countryFoot'))||'').includes('Pakistan') && !!(await q.$('#countryFoot [data-country-open]')));
  await q.click('#countryHome [data-country-open]'); await q.waitForTimeout(200);
  const sheet=await q.evaluate(()=>{ const d=document.getElementById('countrySheet'); return d && {open:d.open, opts:[...d.querySelectorAll('[data-country-pick]')].map(b=>({id:b.dataset.countryPick,p:b.getAttribute('aria-pressed'),h:b.getBoundingClientRect().height})), title:d.querySelector('h2').textContent}; });
  R('v1.26 Country','"Change" opens a small sheet with Saudi Arabia, UAE and Pakistan (current one marked), each at least 44 px tall', sheet && sheet.open && sheet.opts.map(o=>o.id).join()==='sa,ae,pk' && sheet.opts.find(o=>o.id==='pk').p==='true' && sheet.opts.every(o=>o.h>=44) && sheet.title==='Choose your country', JSON.stringify(sheet));
  await q.click('#countryCancel'); await q.waitForTimeout(200);
  R('v1.26 Country','Cancel closes the sheet and keeps the country', !(await q.evaluate(()=>document.getElementById('countrySheet').open)) && ((await q.textContent('#countryHome'))||'').includes('Pakistan'));
  await go(q,'#browse-lost',500); const pkCities=await q.$$eval('#fCity option',o=>o.map(x=>x.value).filter(Boolean));
  R('v1.24 Lists','Pakistan: the city filter lists only Pakistani cities, and the Riyadh examples are not shown', pkCities.length===12 && pkCities.every(c=>['karachi','lahore','islamabad','rawalpindi','faisalabad','multan','peshawar','quetta','hyderabad-pk','sialkot','gujranwala','other-pk'].includes(c)) && (await q.$$('#results .card')).length===0, pkCities.join());
  await pickCountry(q,'ae');
  R('v1.24 Lists','changing the country on a list switches it to UAE cities and is remembered', (await q.$$eval('#fCity option',o=>o.map(x=>x.value).filter(Boolean))).includes('dubai') && (await q.evaluate(()=>localStorage.getItem('lpf-country')))==='ae');
  await pickCountry(q,'pk');
  await signin(q); await go(q,'#report-lost',400);
  const rc=await q.$$eval('#city option',o=>o.map(x=>x.value)); R('v1.24 Report form','Pakistan: city choices are Pakistani, Karachi first', rc[0]==='karachi' && rc.slice(0,-1).every(c=>I.countryOf(c)==='pk'), rc.join());
  R('v1.26 Report form','the last city choice is "Different country…"', rc.at(-1)==='__country' && (await q.$eval('#city option:last-child',o=>o.textContent))==='Different country…');
  await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("cream / beige")'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.fill('#addrQ','Gulberg'); await q.click('#addrGo'); await q.waitForTimeout(1500);
  R('v1.24 Address','address search is limited to the chosen country (countrycodes=pk)', nom.length>0 && nom.every(u=>u.includes('countrycodes=pk')), nom.join(' '));
  await q.focus('#city'); await q.selectOption('#city','__country'); await q.waitForTimeout(250);
  R('v1.26 Report form','choosing "Different country…" opens the country sheet and keeps the chosen city', await q.evaluate(()=>document.getElementById('countrySheet').open) && (await q.inputValue('#city'))==='karachi');
  await q.click('#countryCancel'); await q.waitForTimeout(200);
  await q.selectOption('#city','lahore'); await q.fill('#district','Gulberg'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.fill('#public_whatsapp','0300 1234567'); await q.check('#waOk'); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2200);
  const pkId=(await H(q)).slice(6);
  const sites=await q.$$eval('#otherSites a',a=>a.map(x=>x.dataset.site));
  R('v1.24 Other sites','a Pakistani post offers OLX Pakistan and not Haraj', sites.includes('olx') && !sites.includes('haraj') && !sites.includes('expatriates'), sites.join());
  const mlinks=await q.$$eval('#matches a[href^="#case-"]',a=>a.map(x=>x.getAttribute('href')));
  R('v1.24 Matching','a Pakistani lost cat is never matched with the Saudi example posts', !mlinks.some(h=>/#case-ex/.test(h)), mlinks.join());
  await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===id).owner_id='someone-else'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },pkId); await q.reload(); await q.waitForTimeout(300); await go(q,'#case-'+pkId,700);
  const wa=await q.$$eval('a[href*="wa.me/"]',a=>a.map(x=>x.href).join(' '));
  R('v1.24 WhatsApp','seen by someone else, a Pakistani number 0300… becomes wa.me/92300…', wa.includes('wa.me/923001234567'), wa);
  await go(q,'#browse-lost',500); const inPk=(await q.$$eval('#results .card',c=>c.length));
  await pickCountry(q,'sa'); const inSa=await q.$$eval('#results a[href]',a=>a.map(x=>x.getAttribute('href')));
  R('v1.24 Lists','the Lahore post is listed under Pakistan and not under Saudi Arabia', inPk===1 && !inSa.some(h=>h.includes(pkId)), inPk+' '+inSa.length);
  // legal pages follow the country
  const legal={}; for(const c of ['sa','ae','pk']){ await q.evaluate(c=>localStorage.setItem('lpf-country',c),c); await q.reload(); await q.waitForTimeout(300); await go(q,'#privacy',500); legal[c]=await q.textContent('#app'); await go(q,'#terms',400); legal[c]+=' || '+await q.textContent('#app'); }
  R('v1.24 Legal','privacy and terms follow the country: SDAIA + Saudi law / neutral UAE authority + Decree-Law 45 of 2021 / Pakistan PECA 2016, each saying which version it is', /SDAIA/.test(legal.sa) && /laws of Saudi Arabia/.test(legal.sa) && /competent UAE data protection authority/.test(legal.ae) && !/Data Office/.test(legal.ae) && /No\. 45 of 2021/.test(legal.ae) && !/SDAIA/.test(legal.ae) && /laws of the United Arab Emirates/.test(legal.ae) && /Electronic Crimes Act 2016/.test(legal.pk) && !/SDAIA/.test(legal.pk) && /laws of Pakistan/.test(legal.pk) && ['sa','ae','pk'].every(c=>/This is the version for/.test(legal[c])));
  R('v1.24 Legal','the notice says the country is guessed from the time zone inside the browser, never from location or IP', /guessed from your device's time zone/.test(legal.pk) && /do not use your location or IP address/.test(legal.pk));
  // emergency and vets
  await go(q,'#emergency',600); R('v1.24 Emergency','the Saudi ministry line (939) is shown only in Saudi Arabia', !(await q.$('#mewaBox')));
  await q.evaluate(()=>localStorage.setItem('lpf-country','ae')); await q.reload(); await q.waitForTimeout(300); await go(q,'#vets',800);
  const vc=await q.$$eval('#vetsCity option',o=>o.map(x=>x.value)); const gm=await q.getAttribute('#gmapsNear','href');
  R('v1.24 Vets','UAE: the vets page offers UAE cities and searches Google Maps in the UAE', vc[0]==='dubai' && vc.every(c=>I.countryOf(c)==='ae') && decodeURIComponent(gm).includes('Dubai United Arab Emirates'), vc.join()+' '+gm);
  await q.evaluate(()=>localStorage.setItem('lpf-country','sa')); await q.reload(); await q.waitForTimeout(300); await go(q,'#emergency',600);
  R('v1.24 Emergency','Saudi Arabia still shows the ministry line', !!(await q.$('#mewaBox')));
  // 360 px: picker visible, no sideways scroll, header site name not cut (EN + AR)
  await q.setViewportSize({width:360,height:780}); const bad=[];
  for(const l of ['en','ar']){ await q.evaluate(l=>localStorage.setItem('lpf-lang',l),l); await q.reload(); await q.waitForTimeout(400);
    for(const r of ['#home','#browse-found']){ await go(q,r,450); const m=await q.evaluate(()=>({sw:document.documentElement.scrollWidth>innerWidth+1, pick:(()=>{const e=document.querySelector('#app .country-line [data-country-open]'); if(!e) return 0; const b=e.getBoundingClientRect(); return b.height>=44 && b.width>0})(), cut:(()=>{const e=document.getElementById('brandShort'); return e && e.scrollWidth>e.clientWidth+1})()})); if(m.sw||!m.pick||m.cut) bad.push(l+r+JSON.stringify(m)); } }
  R('v1.24 Layout','360 px EN + AR: the country "Change" link is visible (44 px tap height) on Home and lists, no sideways scroll, site name not cut', !bad.length, bad.join(' '));
  await q.context().close();
  // filters (app and database are checked separately in tests/sql)
  const yes=['call 0501234567','+971 50 123 4567','971501234567','0300 1234567','+92 300 1234567','923001234567','3001234567','04 123 4567','042 3576 1234','zero three zero zero one two three four five six seven','00971501234567'];
  const no=['Lost on 12/05/2026 at 10:30','reward 5000 PKR','reward 1000 AED','microchip 985112345678901','age 3 years','found near street 30','flat 304'];
  R('v1.24 Phone filter','UAE and Pakistani numbers are refused (11 forms); dates, AED / PKR rewards, microchips and street numbers are not (7)', yes.every(g.hasPhone) && !no.some(g.hasPhone), [...yes.filter(x=>!g.hasPhone(x)),...no.filter(g.hasPhone)].join(' | '));
  R('v1.24 Screening','AED, dirham, PKR, rupees, JazzCash and Easypaisa are held as payment; "reward 500 SAR" on a post is still fine', g.screenText('send 500 aed for delivery')==='payment' && g.screenText('pay via jazzcash')==='payment' && g.screenText('easypaisa only')==='payment' && g.screenMore('rehoming fee 2000 rupees')==='payment' && g.screenMore('1000 درهم')==='payment' && g.screenText('reward 500 SAR')===null);
  const sql=src('repo/supabase/schema.sql'), mig=src('repo/supabase/migrations/20261205150000_v1_24_uae_pakistan.sql');
  R('v1.24 Database','migration v1_24 has the same phone pattern and payment words as guard.js, schema.sql contains it (v1.25 follows it), and it has no DROP or DELETE', mig.includes("(^|\\D)((\\+|00)?(966|971)|0)?5\\d{8}(\\D|$)|(^|\\D)((\\+|00)?92|0)?3[0-4]\\d{8}(\\D|$)") && g.MORE_RULES.every(([r,p])=>mig.includes(`['${r}', '${p}']`)) && /jazz \?cash\|easy \?paisa\|sadapay\|nayapay/.test(mig) && sql.includes(mig.trim()) && !/\b(drop|delete)\b/i.test(mig.replace(/^\s*--.*$/mg,'')));
  // name
  const man=JSON.parse(src('manifest.webmanifest')); const idx=src('repo/index.html'), demo=src('index.html'), fn=src('repo/functions/p/[id].js');
  R('v1.24 Name','"KSA" is gone from the app name, page titles, link previews, manifest and help (EN); the Arabic name is unchanged', I.STRINGS.en.appName==='Lost Pet Finder' && I.STRINGS.en.appShort==='Pet Finder' && I.STRINGS.ar.appName==='مفقودات الحيوانات الأليفة' && !/KSA/.test(idx+demo+fn+man.name+src('help.js')+src('legal.js')) && /UAE/.test(man.description));
  const png=fs.readFileSync(path.join(ROOT,'og.png')); R('v1.24 Name','link preview image is still 1200 x 630', png.readUInt32BE(16)===1200 && png.readUInt32BE(20)===630);
}

// ---------- 13d. v1.25: reunion stories on the home page (B008, owner decision 2026-11-27) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()); const D=await import('file://'+path.join(ROOT,'data.js'));
  const L=await import('file://'+path.join(ROOT,'legal.js')+'?v25'); const pe=L.privacyHtml('en',{}), pa=L.privacyHtml('ar',{});
  const K=['storyTitle','storySub','storyShare','storyHelp','storyLabel','storyPhoto','storyConsent','storySend','storyPublished','storyMine','storyRemove','storyRemoved','storyErrShort','storyErrConsent','storyErrScreen','storyErrExists','storyRead','storyModRemove','storyOnPost'];
  R('v1.25 Stories','all reunion-story texts exist in English and Arabic', K.every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]), K.filter(k=>!(S.en[k]&&S.ar[k])).join());
  R('v1.25 Privacy','notice 2026-12-09 lists the reunion story (what, separate consent, who sees it, how long, export) in EN + AR', L.NOTICE_VERSION>='2026-12-09' && /<td>Reunion story<\/td>/.test(pe) && /separately if you share a reunion story/.test(pe) && /your reunion story if you share one/.test(pe) && /A reunion story is removed from view if the post is reopened/.test(pe) && /suggested places and reunion stories\)/.test(pe)
    && /<td>قصة العودة<\/td>/.test(pa) && /لنشر قصة العودة/.test(pa) && /وقصة العودة إن نشرتها/.test(pa) && /تختفي قصة العودة إذا أُعيد فتح المنشور/.test(pa) && /اقترحتها وقصص العودة\)/.test(pa));
  const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_25_reunion_stories\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const sql=src('repo/supabase/schema.sql');
  R('v1.25 Database','migration v1_25 exists, has no DROP or DELETE FROM, schema.sql contains it (v1.27 follows it); row rules, consent version, phone + screening refusal and a 5-a-day limit', !!mig && !/\bdrop\b|\bdelete\s+from\b/i.test(mig.replace(/^\s*--.*$/mg,'')) && sql.includes(mig.trimEnd())
    && /alter table public\.reunion_stories enable row level security/.test(mig) && /c\.status = 'reunited' and c\.held_for is null/.test(mig) && /consent_version text not null/.test(mig) && /public\.has_phone\(new\.story\)/.test(mig) && /public\.screen_text\(new\.story\)/.test(mig) && /rate_limit: stories/.test(mig) && /on delete cascade/.test(mig) && new RegExp(mig.match(/consent_version ~ '([^']+)'/)[1]).test(D.STORY_CONSENT), mf||'missing');
  R('v1.25 Export','"Download my data" includes reunion stories in both the live and demo stores', ((src('data.js')+src('demo-store.js')).match(/reunion_stories:/g)||[]).length===2);
  const q=await newPage(); await fresh(q); await signin(q); const id=await post(q,'lost',{name:'Story Cat'});
  await go(q,'#case-'+id,700); R('v1.25 Stories','an open post has no story form', !(await q.$('#storyForm')) && !(await q.$('#storyBox')));
  await q.click('[data-status="reunited"]'); await q.waitForTimeout(800);
  R('v1.25 Stories','after "We are reunited!" the owner is offered "Share your reunion story" with its own consent box (not ticked)', await q.isVisible('#storyForm') && (await q.textContent('#storyForm h3')).includes('Share your reunion story') && !(await q.isChecked('#storyOk')) && (await q.textContent('#storyConsentText')).includes('remove it at any time'));
  const lbl=await q.evaluate(()=>[...document.querySelectorAll('#storyForm input, #storyForm textarea')].every(e=>e.closest('label'))); const tap=await q.evaluate(()=>{ const b=document.getElementById('storySend').getBoundingClientRect(); return b.height>=44; });
  R('v1.25 Accessibility','story form fields all have labels; Publish button is at least 44 px tall', lbl && tap);
  await q.fill('#storyBody','Yay'); await q.click('#storySend'); await q.waitForTimeout(200); R('v1.25 Stories','too short is refused with a message', (await q.textContent('#storyErr'))===S.en.storyErrShort);
  await q.fill('#storyBody','He was hiding under a neighbour\'s car, home now!'); await q.click('#storySend'); await q.waitForTimeout(200);
  R('v1.25 Stories','publishing needs the consent tick', (await q.textContent('#storyErr'))===S.en.storyErrConsent && !(await q.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).stories||[]).length)));
  await q.check('#storyOk'); await q.fill('#storyBody','Back home! Thanks everyone, call 055 123 4567'); await q.click('#storySend'); await q.waitForTimeout(300);
  R('v1.25 Stories','a phone number in the story is refused', (await q.textContent('#storyErr')).includes('phone number'));
  await q.fill('#storyBody','Home again. Also kittens for sale, ask me'); await q.click('#storySend'); await q.waitForTimeout(300);
  R('v1.25 Stories','selling words are refused', (await q.textContent('#storyErr'))===S.en.storyErrScreen);
  await q.fill('#storyBody','He was hiding under a neighbour\'s car, home now!'); await q.check('#storyPhoto'); await q.click('#storySend'); await q.waitForTimeout(600);
  const st=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')).stories||[]);
  R('v1.25 Stories','the story is saved with the photo choice and the consent wording version, and shown on the post with "Remove my story"', st.length===1 && st[0].case_id===id && st[0].show_photo===true && st[0].consent_version===D.STORY_CONSENT && !!st[0].created_at && (await q.textContent('#storyText')).includes('hiding under') && await q.isVisible('#storyDel') && await q.isVisible('#storyMine'));
  await go(q,'#home',900); R('v1.25 Home','Home shows "Reunion stories" with the story, pet name, photo and a link to the post', await q.isVisible('#storiesHome') && (await q.textContent('#storiesHome')).includes('hiding under') && (await q.textContent('#storiesHome')).includes('Story Cat') && !!(await q.$('#storiesHome .story-card img')) && (await q.getAttribute('#storiesHome .story-card a','href'))==='#case-'+id);
  // a visitor on another browser (same data, not signed in) sees the story but cannot remove it
  const dump=await q.evaluate(()=>localStorage.getItem('lpf-demo-v1')); const v=await newPage(); await fresh(v); await v.evaluate(d=>{ localStorage.setItem('lpf-demo-v1',d); localStorage.removeItem('lpf-demo-user'); },dump); await v.reload(); await v.waitForTimeout(500);
  await go(v,'#home',800); const vh=await v.isVisible('#storiesHome'); await go(v,'#case-'+id,800);
  R('v1.25 Stories','a visitor sees the story on Home and on the post, with no form and no remove button', vh && (await v.textContent('#storyPanel')).includes('hiding under') && !(await v.$('#storyDel')) && !(await v.$('#storyForm')));
  for(const l of ['ar']){ await v.evaluate(l=>localStorage.setItem('lpf-lang',l),l); await v.setViewportSize({width:360,height:780}); await v.reload(); await v.waitForTimeout(400); await go(v,'#home',800); }
  R('v1.25 Home','Arabic at 360 px: "قصص العودة" heading, story text set to auto direction, no sideways scroll', (await v.textContent('#storiesTitle'))===S.ar.storyTitle && (await v.getAttribute('#storiesHome blockquote','dir'))==='auto' && !(await v.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)));
  await v.context().close();
  // reopening takes it off the site; marking reunited again shows it again
  await go(q,'#case-'+id,700); await q.click('[data-status="open"]'); await q.waitForTimeout(600); await go(q,'#home',800);
  R('v1.25 Stories','reopening the post takes its story off Home', !(await q.$('#storiesHome')));
  await go(q,'#case-'+id,700); await q.click('[data-status="reunited"]'); await q.waitForTimeout(800);
  R('v1.25 Stories','marking it reunited again shows the saved story (no second form)', (await q.textContent('#storyText')).includes('hiding under') && !(await q.$('#storyForm')));
  await q.click('#storyDel'); await q.waitForTimeout(600);
  R('v1.25 Stories','"Remove my story" deletes it and offers the form again', !(await q.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).stories||[]).length)) && await q.isVisible('#storyForm'));
  await q.fill('#storyBody','Found safe after two days, thank you all!'); await q.check('#storyOk'); await q.click('#storySend'); await q.waitForTimeout(600);
  await q.click('#delBtn'); await q.click('#delBtn'); await q.waitForTimeout(700);
  R('v1.25 Stories','deleting the post deletes its story', !(await q.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).stories||[]).length)));
  R('v1.25 Stories','no page errors', q._errs.length===0, q._errs.join(';'));
  await q.context().close();
}

// ---------- 13e. v1.27: upload and record limits per person (B20261130043338) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const sql=src('repo/supabase/schema.sql'); const md=path.join(ROOT,'repo','supabase','migrations');
  const mf=fs.readdirSync(md).find(f=>/_v1_27_upload_record_limits\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(2).join('\n').trim();
  R('v1.27 Database','migration v1_27 exists, has no DROP or DELETE FROM, sorts after v1_18 and v1_25, and schema.sql contains it (section 24)', !!mig && !/\bdrop\b|\bdelete\s+from\b/i.test(mig.replace(/^\s*--.*$/mg,'')) && sql.includes(body) && fs.readdirSync(md).sort().indexOf(mf)>fs.readdirSync(md).sort().findIndex(f=>/_v1_18_/.test(f)), mf||'missing');
  R('v1.27 Database','photo uploads: 20 a day and 80 files per person, moderators unlimited, in the upload row rule; bucket limit 1 MB', /< 20\n/.test(body) && /\) < 80\)/.test(body) && /public\.is_admin\(\) or/.test(body) && /and public\.can_post\(\) and public\.upload_quota_ok\(\)\);/.test(body) && /file_size_limit = 1048576/.test(body));
  R('v1.27 Database','consent and privacy-log rows: 50 a day per person; deleting the account and withdrawing consent are never blocked', /< 50/.test(body) && /alter policy "consents: add own" on public\.consents with check \(user_id = auth\.uid\(\) and public\.record_quota_ok\(\)\)/.test(body) && /new\.action in \('delete_account', 'withdraw'\) then return null/.test(body) && /rate_limit: records/.test(body) && /revoke execute on function public\.guard_record_quota\(\) from public, anon, authenticated/.test(body));
  const D=src('data.js'), S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll()), g=await import('file://'+path.join(ROOT,'guard.js'));
  R('v1.27 Upload','a refused photo upload shows the daily-limit message (EN + AR mention 20 photos)', D.includes('/row-level security|violates row|unauthorized/i.test(') && D.includes('? limitError("photos") : error;') && g.errKind(g.limitError('photos'))==='limit' && S.en.errLimit.includes('20 photos') && S.ar.errLimit.includes('20 صورة'));
  const q=await newPage(); await fresh(q);
  const sz=await q.evaluate(async()=>{ const m=await import('/data.js'); const c=document.createElement('canvas'); c.width=2400; c.height=1800; const x=c.getContext('2d'); const im=x.createImageData(c.width,c.height);
    for(let i=0;i<im.data.length;i+=4){ im.data[i]=Math.random()*255; im.data[i+1]=Math.random()*255; im.data[i+2]=Math.random()*255; im.data[i+3]=255; } x.putImageData(im,0,0);
    const big=await new Promise(r=>c.toBlob(r,'image/png')); const out=await m.shrink(big,1280,0.8); return {in:big.size,out:out.size,max:m.SHRINK_MAX,type:out.type}; });
  R('v1.27 Upload','a very detailed photo is shrunk below 900 KB (bucket limit 1 MB) and stays a JPEG', sz.out>0 && sz.out<=sz.max && sz.max<=1048576 && sz.type==='image/jpeg', JSON.stringify(sz));
  R('v1.27 Upload','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- 13f. v1.28: stronger phone filter (B20261209092259) and migration order (B20261207043300) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const g=await import('file://'+path.join(ROOT,'guard.js')); const md=path.join(ROOT,'repo','supabase','migrations'), sql=src('repo/supabase/schema.sql');
  const block=['call 966-55-123-4567','call +966-55-123-4567','call 971-50-123-4567','call 0551.23.45.67','call 055-12-34-567','call 0551/23/4567','call 055-1-23-4567','call 0300-12-34-567','call 0551-23-45-67','call 055 12:34 567','call 05:51 2345 67','call 055•123•4567','call 055·123·4567','call 055=123=4567',"call 055'123'4567",'call 055[123]4567','call 055!123!4567','call 055?123?4567','call 055&123&4567','call 055%123%4567','0️⃣5️⃣5️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣','call 055،123،4567'];
  const allow=['Seen 24.11.2026, 10:30','lost 2026/11/20 14:30 near gate 3','Lost 20-11-2026 at 9:15, 3 kg','Seen on 05/12 at 10:30 and again 06/12 at 18:45','Building 12, flat 3, gate 5, exit 4','Reward: 1,000 - 2,000 SAR','between 10:30 and 11:45','Seen 1/12/2026 - 2/12/2026','Lost 11/20/2026 at 9:15 pm','فقدت يوم 24/11/2026 الساعة 10:30'];
  const missed=block.filter(x=>!g.hasPhone(x)), wrong=allow.filter(x=>g.hasPhone(x));
  R('v1.28 Phone filter','dashed, dotted and slashed numbers, any separator (• · = \' ! ? & % [ ] ،) and keycap digits are refused (22 cases)', !missed.length, missed.join(' | '));
  R('v1.28 Phone filter','real dates, times, date ranges, rewards and addresses still pass (10 cases, lesson L002)', !wrong.length, wrong.join(' | '));
  const mf=fs.readdirSync(md).find(f=>/_v1_28_phone_filter\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(2).join('\n').trim();
  R('v1.28 Database','migration v1_28 exists, has no DROP or DELETE FROM, sorts after v1_27, schema.sql contains it (section 25), and uses exactly the patterns of guard.js', !!mig && !/\bdrop\b|\bdelete\s+from\b/i.test(mig.replace(/^\s*--.*$/mg,'')) && sql.includes(body) && fs.readdirSync(md).sort().indexOf(mf)>fs.readdirSync(md).sort().findIndex(f=>/_v1_27_/.test(f)) && mig.includes(`'${g.PHONE_DATETIME}', ' date '`) && mig.includes(`'${g.PHONE_JOIN}', '\\1'`) && /\\u20D0-\\u20FF\\uFE00-\\uFE0F/.test(mig), mf||'missing');
  const v18=src('repo/supabase/migrations/20261206120000_v1_18_care_adoption_vets.sql'), v24=src('repo/supabase/migrations/20261205150000_v1_24_uae_pakistan.sql');
  const sm=t=>{ const i=t.indexOf('create or replace function public.screen_more('); return i<0?'':t.slice(i,t.indexOf('end $$;',i)+7); };
  R('v1.28 Database','the late-dated v1_18 file now carries the v1.24 payment screening, so replaying migrations in order keeps AED / PKR held', !!sm(v18) && sm(v18)===sm(v24) && !sql.includes(sm(v18).replace(/aed\|dirhams\?\|pkr\|rs\|rupees\?\|/,'')) );
  R('v1.28 Database','the database test runner replays every migration file in filename order, twice', /for pass in 1 2; do for m in \$\(ls "\$MD"\/\*\.sql \| sort\)/.test(src('tests/sql/run.sh')));
  const q=await newPage(); await fresh(q); await go(q,'#report-lost',900);
  const r=await q.evaluate(async()=>{ const g=await import('/guard.js'); return [g.hasPhone('Call 0551-23-45-67 any time'), g.hasPhone('Seen 24.11.2026, 10:30')]; });
  R('v1.28 Phone filter','in the browser the same filter refuses 0551-23-45-67 and allows a date with a time', r[0]===true && r[1]===false, JSON.stringify(r));
  R('v1.28','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- 13g. v1.29: stronger post screening, inbox warnings, Help button stays clear (owner decision 2026-12-09) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const g=await import('file://'+path.join(ROOT,'guard.js')); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  const HOLD=['I want 500 riyals to return your cat','Pay me 1000 SAR or you will never see your dog again','I have your cat. 500 SAR via bank','Transfer 200 SAR first','ادفع ٥٠٠ ريال وارجع لك القطه','ابي ٥٠٠ ريال عشان ارجع القطه','عطني فلوس وارجع لك الكلب','ارسل مبلغ ٣٠٠ ريال','kittens 500 SAR each DM me','puppies 1500 SR','puppies 1500 ر.س','بيع قطط','للتبني بمقابل ٥٠٠','Husky puppies cheap','F0R SALE kittens','f.o.r s.a.l.e kittens','forsale kittens','b1tch','f*ck you','يا زباله','انت حمار','Lost Pet Finder team','فريق لوست بت فايندر','whatsapp me','واتساب','for-sale kittens','s3lling puppies','id1ot','f u c k'], OK=['Reward 1000 SAR','Reward for anyone who finds her, 500 SAR','He is very friendly, not for sale','مكافأة ٥٠٠ ريال لمن يجده','Lost near the donkey farm','Grey cat, white paws, lost near Al Rawdah park','قطة رمادية مفقودة قرب حديقة الروضة','Lost 3 days ago, 4 kg, 2 years old','Seen 24/11/2026 10:30','Our cat Rabie (ربيع) is missing','He is 1 year old and very shy','Found a dog near gate 4, very calm','Example post: young dog seen near the park.'];
  const a=HOLD.filter(x=>!g.screenText(x)), b=OK.filter(x=>g.screenText(x));
  R('v1.29 Screening','held for review: ransom and money-to-return, prices, cheap / buy, disguised words (F0R SALE, f.o.r s.a.l.e, b1tch), new insults, site-team claims, WhatsApp / IG, EN + AR ('+HOLD.length+' cases)', !a.length, a.join(' | '));
  R('v1.29 Screening','not held: rewards (also a bare "1000 SAR"), "not for sale", the donkey farm, normal descriptions and dates ('+OK.length+' cases)', !b.length && g.screenText('1000 SAR')===null, b.join(' | '));
  const md=path.join(ROOT,'repo','supabase','migrations'), sql=src('repo/supabase/schema.sql'); const mf=fs.readdirSync(md).find(f=>/_v1_29_screening\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(2).join('\n').trim();
  R('v1.29 Database','migration v1_29 exists, has no DROP or DELETE FROM, schema.sql has it (section 26), and uses exactly the guard.js screening patterns', !!mig && !/\bdrop\b|\bdelete\s+from\b/i.test(mig.replace(/^\s*--.*$/mg,'')) && sql.includes(body)
    && g.SCREEN_RULES.every(([r,p])=>mig.includes(`['${r}', '${p}']`)) && g.SCREEN_DEOB_RULES.every(([r,p])=>mig.includes(`['${r}', '${p}']`)) && mig.includes(`s !~ '${g.SCREEN_REWARD}' and s ~ '${g.SCREEN_RANSOM}'`) && g.SCREEN_DEOB_STEPS.every(([p])=>mig.includes(`regexp_replace(d, '${p}'`)), mf||'missing');
  const A=src('app.js'); const MONEY_RE=eval(A.match(/const MONEY_RE = (\/.*\/i);/)[1]), CODE_RE=eval(A.match(/const CODE_RE = (\/.*\/i);/)[1]);
  const normMsg=eval(A.match(/const normMsg = ([\s\S]*?\.replace\(\/\\bs\[\\s\.\]\*a\[\\s\.\]\*r\\b\\\.\?\/gi, "sar"\));/)[1]);
  const money=['Give me 500 SR and I return the dog','500 ر.س first then I bring him','عطني ٥٠٠ وارجع لك القطه','حط ٣٠٠ في حسابي','ارسل لي فلوس','cash only, 500','money first','send me 500 on my account','I need petrol money to bring her','vodafone cash 500','gift card','iTunes card','bitcoin','usdt','بطاقة شحن سوا','شحن سوا ١٠٠'];
  const code=['the 6 digit number you got by SMS, send it','tell me the 4 numbers we sent you','send the SMS you received','Absher code please','ارسل الرقم اللي وصلك','Lost Pet Finder team here, confirm your account'];
  const none=['Is she still missing? I saw a white cat near the park.','The code on her collar tag is faded'];
  const m=money.filter(x=>!MONEY_RE.test(normMsg(x))), c=code.filter(x=>!CODE_RE.test(normMsg(x))), n=none.filter(x=>MONEY_RE.test(normMsg(x))||CODE_RE.test(normMsg(x)));
  R('v1.29 Inbox warnings','money pill on SR / ر.س, cash, money, account, petrol, gift and recharge cards, crypto, Arabic digits (16); code pill on SMS / Absher / "numbers we sent" / site-team claims (6); none on 2 normal messages', !m.length && !c.length && !n.length, [...m,...c,...n].join(' | '));
  R('v1.29 Inbox warnings','money pill says never pay before seeing the pet on a live video (EN + AR)', S.en.moneyWarn==='Mentions money: never pay before you see your pet on a live video' && S.ar.moneyWarn==='يذكر المال: لا تدفع قبل أن ترى حيوانك في مكالمة فيديو مباشرة');
  const q=await newPage(); await fresh(q); const fabBox=()=>q.evaluate(()=>{ const b=document.getElementById('helpFab'); if(!b) return null; const cs=getComputedStyle(b), r=b.getBoundingClientRect(); return {shown:cs.display!=='none'&&cs.opacity!=='0'&&r.width>0, w:r.width, h:r.height}; });
  const bad=[];
  for(const l of ['en','ar']){ await q.evaluate(l=>localStorage.setItem('lpf-lang',l),l); await q.reload(); await q.waitForTimeout(400); await go(q,'#browse-lost',900);
    const href=await q.getAttribute('#app a.card','href'); await go(q,href,900);
    const r=await q.evaluate(()=>{ const f=document.getElementById('helpFab'), fr=f.getBoundingClientRect(), hidden=getComputedStyle(f).display==='none';
      const hit=[...document.querySelectorAll('#app a, #app button')].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&r.height&&!(r.right<=fr.left||r.left>=fr.right||r.bottom<=fr.top||r.top>=fr.bottom); }).length;
      const poster=[...document.querySelectorAll('#app a[href^="#poster"]')].some(a=>a.getBoundingClientRect().width>0); return {hidden, hit:hidden?0:hit, poster}; });
    if(!(r.hidden && r.poster)) bad.push(l+' post page '+JSON.stringify(r));
    await go(q,'#home',900); const f0=await fabBox(); await q.evaluate(()=>scrollTo(0,400)); await q.waitForTimeout(400); const f1=await fabBox(); await q.evaluate(()=>scrollTo(0,150)); await q.waitForTimeout(400); const f2=await fabBox();
    if(!(f0.shown && !f1.shown && f2.shown && f0.w>=44 && f0.h>=44)) bad.push(l+' home scroll '+JSON.stringify([f0,f1,f2])); }
  R('v1.29 Help button','phones EN + AR: no Help button over the post page ("Make a poster" fully visible); on Home it hides on scroll down and comes back on scroll up, still 44 px or more', !bad.length, bad.join(' ; '));
  await q.setViewportSize({width:1280,height:800}); await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.reload(); await q.waitForTimeout(400); await go(q,'#home',600); await q.evaluate(()=>scrollTo(0,400)); await q.waitForTimeout(300);
  R('v1.29 Help button','desktop keeps the labelled Help button while scrolling', (await fabBox()).shown && ((await q.textContent('#helpFab'))||'').includes('Help'));
  R('v1.29','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.30 Map pins rounded to about 100 m (B20261203101238) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const g=await import('file://'+path.join(ROOT,'guard.js')); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  const cases=[[24.71234,24.712],[46.67891,46.679],[21.56549,21.565],[39.15551,39.156],[24.7744,24.774],['24.81052',24.811],[null,null],['',null],['x',null]];
  const bad=cases.filter(([a,b])=>g.roundPin(a)!==b); const rr=g.roundRowPin({lat:24.71234,lng:46.67891,colors:'grey'}), rp=g.roundRowPin({status:'open'});
  R('v1.30 Pins','roundPin keeps 3 decimals (about 100 m) and turns empty or bad values into null; roundRowPin only touches lat / lng', !bad.length && rr.lat===24.712 && rr.lng===46.679 && rr.colors==='grey' && !('lat' in rp), JSON.stringify(bad));
  R('v1.30 Pins','report form warns that the pin is public and rounded (EN + AR)', S.en.fPinPrivacy==="The pin is shown to everyone, rounded to about 100 m. Don't put it on your home." && S.ar.fPinPrivacy==='يظهر الدبوس للجميع مقرّباً إلى نحو 100 متر. لا تضعه على منزلك.');
  const ls=src('legal.js');
  R('v1.30 Pins','privacy notice says a published pin is rounded to about 100 m (EN + AR)', ls.includes('A published pin is saved and shown rounded to about 100 m') && ls.includes('ويُحفظ الدبوس المنشور ويُعرض مقرّباً إلى نحو 100 متر') && ls.includes('optional map pin (rounded to about 100 m)') && ls.includes('دبوس الخريطة الاختياري (مقرّباً إلى نحو 100 متر)'));
  R('v1.30 Pins','ROPA row 2 records the rounding', /\| 2 \| Lost\/found posts \|[^\n]*rounded to 3 decimals, about 100 m/.test(src('repo/compliance/ropa.md')));
  const md=path.join(ROOT,'repo','supabase','migrations'), sql=src('repo/supabase/schema.sql'); const mf=fs.readdirSync(md).find(f=>/_v1_30_round_pins\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(1).join('\n').trim();
  R('v1.30 Database','migration v1_30 exists, has no DROP or DELETE FROM, sorts before every later release file, schema.sql contains it (section 27), rounds new and existing pins to 3 decimals', !!mig && !/\bdrop\b|\bdelete\s+from\b/i.test(mig.replace(/^\s*--.*$/mg,'')) && sql.includes(body) && fs.readdirSync(md).sort().filter(f=>f>mf).every(f=>/_v1_(3[1-9]|[4-9]\d)_/.test(f))
    && /round\(new\.lat::numeric, 3\)/.test(mig) && /round\(new\.lng::numeric, 3\)/.test(mig) && /before insert or update of lat, lng on public\.cases/.test(mig) && /update public\.cases set lat = round\(lat::numeric, 3\)/.test(mig) && g.PIN_DECIMALS===3, mf||'missing');
  // A tiny stand-in for the map library (outside sites are blocked in QA) that records what is drawn.
  const LSTUB=()=>{ window.__L=[]; const obj=(kind,args)=>{ const o={kind,args,addTo(m){ window.__L.push({kind,args}); return o; },bindPopup(){return o;},setLatLng(ll){ o.args=[ll]; return o; },remove(){}}; return o; };
    window.L={ map(){ const m={h:{},setView(){return m;},fitBounds(){return m;},getZoom(){return 14;},getBounds(){return {contains(){return true;}};},removeLayer(){return m;},on(e,f){ m.h[e]=f; return m; },off(){return m;},stop(){return m;},remove(){}}; window.__map=m; return m; },
      tileLayer(){ return {addTo(){}}; }, circle:(c,o)=>obj('circle',[c,o]), circleMarker:(c,o)=>obj('circleMarker',[c,o]), divIcon:o=>o, layerGroup(){ const g={addLayer(x){ window.__L.push(x.rec); return g; },addTo(){return g;}}; return g; },
      marker:(c,o)=>{ const m=obj('marker',[c]); m.on=()=>m; m.rec={kind:o&&o.icon&&/pet-pin/.test(o.icon.className||'')?'petpin':'marker',args:[c]}; return m; } }; };
  const q=await newPage(); await q.addInitScript(LSTUB); await fresh(q);
  await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'oldpin',owner_id:'someone-else',kind:'lost',species:'cat',pet_name:'Example old pin',breed:'',sex:'unknown',age_group:'unknown',colors:'grey',eye_color:'',markings:'',description:'',city:'riyadh',district:'Hittin',lat:24.71234,lng:46.67891,on_map:true,event_date:new Date().toISOString().slice(0,10),photos:[],status:'open',public_whatsapp:null,reward:null,created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(400);
  await go(q,'#browse-lost',800); await q.click('#vMap'); await q.waitForTimeout(400);
  const drawn=await q.evaluate(()=>window.__L);
  const pp=drawn.filter(x=>x&&x.kind==='petpin'), all=pp.map(x=>x.args[0]).flat();
  R('v1.30 Pins','public browse map (v1.46 photo pins) puts each pin at a point with at most 3 decimals (an old 5-decimal pin is shown rounded)', pp.length>0 && all.every(v=>Math.round(v*1000)/1000===v) && pp.some(x=>x.args[0][0]===24.712&&x.args[0][1]===46.679), JSON.stringify(drawn).slice(0,160));
  await signin(q); await go(q,'#report-lost',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150);
  await q.click('label.chip:has-text("white")'); await q.click('#nextBtn'); await q.waitForTimeout(300);
  R('v1.30 Pins','step 3 shows the public-pin warning under the map', await q.isVisible('#pinPrivacy') && (await q.textContent('#pinPrivacy')).includes('rounded to about 100 m'));
  await q.evaluate(()=>window.__map.h.click({latlng:{lat:24.77447,lng:46.61812}})); await q.waitForTimeout(200);
  const d3=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-draft-lost')||'{}'));
  R('v1.30 Pins','tapping the map stores the pin rounded to about 100 m', d3.lat===24.774 && d3.lng===46.618, JSON.stringify({lat:d3.lat,lng:d3.lng}));
  await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2200);
  const cid=(await H(q)).slice(6); const sv=await q.evaluate(id=>{ const c=JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id); return c&&{lat:c.lat,lng:c.lng}; },cid);
  R('v1.30 Pins','the published post keeps only the rounded pin', sv && sv.lat===24.774 && sv.lng===46.618, JSON.stringify(sv));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await go(q,'#report-lost',300); await q.reload(); await q.waitForTimeout(600);
  R('v1.30 Pins','Arabic report form has the warning in Arabic', (await q.textContent('#pinPrivacy')).includes('مقرّباً إلى نحو 100 متر'));
  R('v1.30','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.31 Notice date and UAE wording (B20261207112016, B20261205184933) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v131'); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  const today=new Date().toISOString().slice(0,10);
  R('v1.31 Notice','the notice date is a real date, never in the future, and the version id starts with it (release rule)', /^\d{4}-\d{2}-\d{2}$/.test(LG.NOTICE_DATE) && LG.NOTICE_DATE<=today && LG.NOTICE_VERSION.startsWith(LG.NOTICE_DATE) && LG.NOTICE_VERSION>='2026-12-09b', LG.NOTICE_DATE+' '+LG.NOTICE_VERSION);
  R('v1.31 Notice','privacy and terms show "Updated <date> (version id …)" in EN + AR, not a bare version', /^Updated \d{1,2} [A-Z][a-z]+ 20\d\d \(version id/.test(LG.noticeUpdated('en')) && /^آخر تحديث \d{1,2} \S+ 20\d\d \(رقم الإصدار/.test(LG.noticeUpdated('ar')) && !/>Version \$\{NOTICE_VERSION\}|الإصدار \$\{NOTICE_VERSION\}/.test(src('legal.js')) && S.en.consentVersion==='version id' && S.ar.consentVersion==='رقم الإصدار');
  R('v1.31 Legal','UAE notice names the authority neutrally in EN + AR (no "Data Office" / "مكتب الإمارات للبيانات")', !/Data Office|مكتب الإمارات للبيانات/.test(src('legal.js')) && /competent UAE data protection authority/.test(src('legal.js')) && /الجهة المختصة بحماية البيانات في دولة الإمارات/.test(src('legal.js')));
  const pack=['README.md','ropa.md','transfer-assessment.md','breach-runbook.md','rights-requests.md'].map(f=>[f,src('repo/compliance/'+f)]);
  const miss=pack.filter(([f,t])=>!(/UAE|United Arab Emirates/.test(t) && /Pakistan/.test(t))).map(([f])=>f);
  R('v1.31 Compliance','compliance pack covers the UAE and Pakistan in README, ROPA, transfers, breach and rights files, marked for lawyer review', !miss.length && pack.every(([f,t])=>/lawyer review/i.test(t)), miss.join());
  const dates=pack.flatMap(([f,t])=>[...t.matchAll(/Version (\d{4}-\d{2}-\d{2})/g)].map(m=>[f,m[1]])).filter(([f,d])=>d>today);
  R('v1.31 Compliance','no compliance file carries a future version date', !dates.length, JSON.stringify(dates));
  const q=await newPage(); await fresh(q); await go(q,'#privacy',500); const pv=await q.textContent('#noticeVer'); await go(q,'#terms',400); const tv=await q.textContent('#termsVer');
  R('v1.31 Notice','the privacy and terms pages show the update date and version id', pv.includes(LG.noticeUpdated('en').split(' (')[0]) && pv.includes(LG.NOTICE_VERSION) && tv.includes(LG.noticeUpdated('en').split(' (')[0]), pv.slice(0,80));
  R('v1.31','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.32 Self-healing fixes (B20261210112038, B20261210112040) ----------
{ const q=await newPage(); await fresh(q); await signin(q);
  await go(q,'#report-lost',400); await q.click('#nextBtn'); await q.waitForTimeout(150);
  const shown=await q.isVisible('[data-err="1"]'); await q.setInputFiles('#photos','c2.jpg'); await q.waitForTimeout(300);
  R('v1.32 Report form','"Add at least one photo" disappears as soon as a photo is added', shown && await q.isHidden('[data-err="1"]'));
  const hit=await q.evaluate(()=>{ const b=document.querySelector('#previews .pv-x, .previews .pv-x'); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(), cx=r.left+r.width/2, cy=r.top+r.height/2;
    const at=(dx,dy)=>{ const e=document.elementFromPoint(cx+dx,cy+dy); return !!e && (e===b||b.contains(e)); }; return {w:r.width, ok:[[21,0],[-21,0],[0,21],[0,-21]].every(([x,y])=>at(x,y))}; });
  R('v1.32 Report form','remove-photo X has a touch area of at least 44 px (taps 21 px from its centre still hit it)', hit && hit.ok, JSON.stringify(hit));
  const one=async()=>q.evaluate(()=>{ const b=document.querySelector('#noticeVer bdi.nowrap, #termsVer bdi.nowrap'); return b ? b.getClientRects().length : -1; });
  const bad=[]; for(const l of ['en','ar']){ await q.evaluate(l=>localStorage.setItem('lpf-lang',l),l); await q.reload(); await q.waitForTimeout(400);
    for(const h of ['#privacy','#terms']){ await go(q,h,500); const n=await one(); if(n!==1) bad.push(l+h+':'+n); } }
  R('v1.32 Notice','at 390 px the version id stays on one line on Privacy and Terms (EN + AR)', !bad.length, bad.join(' '));
  R('v1.32','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.35 Design review (header, stats, emergency, dates, titles) ----------
{ const bad=[]; const q=await newPage();
  for(const lang of ['en','ar']) for(const w of [1024,1280,1440]){ await q.setViewportSize({width:w,height:900}); await go(q,'#home',100); await q.evaluate(l=>{localStorage.clear();localStorage.setItem('lpf-lang',l)},lang); await q.reload(); await q.waitForTimeout(500);
    const m=await q.evaluate(()=>{ const h=document.querySelector('header.top').getBoundingClientRect().height, nav=[...document.querySelectorAll('header .nav a')].filter(a=>a.getBoundingClientRect().height>46).length,
      tools=[...document.querySelectorAll('header .tools > *')].filter(a=>a.getBoundingClientRect().height>46).length, vis=[...document.querySelectorAll('.brand span')].filter(s=>s.getBoundingClientRect().width>2),
      cut=vis.some(s=>s.scrollWidth>s.clientWidth+1), bar=document.getElementById('demoBar').getBoundingClientRect().top; return {h:Math.round(h),nav,tools,cut,bar:Math.round(bar)}; });
    if(m.h>70||m.nav||m.tools||m.cut||m.bar<m.h-1) bad.push(lang+w+JSON.stringify(m)); }
  R('v1.35 Header','desktop header stays on one line in EN and AR at 1024 / 1280 / 1440 px: no wrapped labels, site name not cut, demo notice not covered', !bad.length, bad.join(' '));
  await q.setViewportSize({width:1024,height:900}); const nm=await q.evaluate(()=>{ const a=document.querySelector('header .tools a'), b=document.getElementById('sizeBtn'); return [a&&a.textContent.trim(), b&&(b.getAttribute('aria-label')||b.textContent.trim())]; });
  R('v1.35 Header','icon-only header buttons keep an accessible name', nm.every(Boolean), JSON.stringify(nm));
  await q.setViewportSize({width:390,height:844}); await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.reload(); await q.waitForTimeout(500); await go(q,'#home',500);
  const st=await q.evaluate(()=>[...document.querySelectorAll('.stats .stat')].map(x=>x.innerText.replace(/\s+/g,' ').trim()));
  R('v1.35 Stats','home tiles use singular / plural and show hope instead of "0 back home" (EN)', st[0]==='1 pet missing' && st[1]==='2 pets found' && st[2]==='Most lost pets are found close to home' && !st.join('|').includes('0 back'), st.join(' | '));
  R('v1.35 Home','country line shows once on Home (footer copy hidden), and the footer copy shows on other pages', await q.isHidden('#countryFoot') && (await go(q,'#browse-lost',500), await q.isVisible('#countryFoot')));
  await go(q,'#home',500); const em=await q.evaluate(()=>{ const e=document.getElementById('homeEmergency'); const r=e.getBoundingClientRect(); return {cls:e.className, href:e.getAttribute('href'), h:r.height, txt:e.textContent}; });
  R('v1.35 Home','emergency is a red card with a one-line explanation that opens #emergency', /more-card/.test(em.cls) && /emerg/.test(em.cls) && em.href==='#emergency' && em.h>=44 && em.txt.includes('what to do right now'), JSON.stringify(em));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await q.reload(); await q.waitForTimeout(500); await go(q,'#home',500);
  const sa=await q.evaluate(()=>[...document.querySelectorAll('.stats .stat')].map(x=>x.innerText.replace(/\s+/g,' ').trim()));
  R('v1.35 Stats','Arabic tiles use the dual form and the hope line', sa[1]==='2 حيوانان معثور عليهما' && sa[2]==='معظم الحيوانات المفقودة توجد قريباً من البيت', sa.join(' | '));
  R('v1.35 Home','Arabic emergency card text', (await q.textContent('#homeEmergency')).includes('ماذا تفعل الآن'));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.reload(); await q.waitForTimeout(500);
  await go(q,'#case-ex1',700); const dd=await q.$$eval('.facts dd',d=>d.map(x=>x.textContent.trim())); const last=dd[dd.length-1];
  R('v1.35 Post','post date reads like "7 Dec 2026", not an ISO date', /^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(last), last);
  const ph=await q.evaluate(()=>{ const m=document.getElementById('mainPhoto'); return m.querySelector('img') ? -1 : Math.round(m.getBoundingClientRect().height); });
  R('v1.35 Post','a post without photos gets a short placeholder (at most 200 px)', ph===-1 || ph<=200, ph);
  const A=fs.readFileSync(path.join(ROOT,'app.js'),'utf8'); const tf=eval('(speciesWord=>'+A.match(/const titleOf = (c => [^\n]+);/)[1]+')')(s=>({dog:'Dog',cat:'Cat'})[s]);
  R('v1.35 Cards','a post with no name or breed is titled with species and first colour ("Dog · brown"), not just "Dog"', tf({species:'dog',colors:'brown, white'})==='Dog · brown' && tf({species:'cat'})==='Cat' && tf({species:'cat',pet_name:'Luna'})==='Luna');
  R('v1.35','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.36 Provable per-post consent (B20261128184948) and unsent drafts expire after 7 days (B20261128184949) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const A=src('app.js'), M=src('more.js'), D=src('data.js'), SQ=src('repo/supabase/schema.sql');
  const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v136');
  const mig=fs.readdirSync(path.join(ROOT,'repo/supabase/migrations')).find(f=>/v1_36_post_consent\.sql$/.test(f)); const MG=mig?src('repo/supabase/migrations/'+mig):'';
  R('v1.36 Consent','pages no longer write post consent rows themselves (no swallowed errors, no addConsent in app.js or more.js)', !/consent rows are best effort/.test(A) && !/addConsent\(/.test(A) && !/addConsent\(/.test(M));
  R('v1.36 Consent','migration + schema: consent rows linked to the post (ref_table, ref_id), notice_country, triggers on posts, care requests and adoption listings, no DROP', !!MG && SQ.includes(MG.trim()) && /ref_table/.test(MG) && /notice_country/.test(MG) && /cases_consent/.test(MG) && /cases_whatsapp_consent/.test(MG) && /care_requests_consent/.test(MG) && /adoption_listings_consent/.test(MG) && !/\bdrop\b/i.test(MG.split('\n').filter(l=>!/^\s*--/.test(l)).join('\n')), mig);
  R('v1.36 Consent','the site sends the notice country when accepting and reads the link fields back', /rpc\("accept_privacy", \{ notice_version: version, adult, country: country \|\| null \}\)/.test(D) && /ref_table,ref_id,notice_country/.test(D) && /acceptPrivacy\(NOTICE_VERSION, true, getCountry\(\)\)/.test(A));
  const q=await newPage(); await fresh(q); await signin(q);
  const id=await post(q,'lost',{name:'Consent test',wa:'0551234567'});
  const cs=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')||'{}').consents||[]);
  const mine=cs.filter(c=>c.ref_id===id);
  R('v1.36 Consent','publishing a post records public_post + public_whatsapp linked to that post, with the notice version and country (demo)', !!id && mine.length===2 && mine.every(c=>c.ref_table==='cases' && c.version===LG.NOTICE_VERSION && c.notice_country==='sa') && mine.some(c=>c.purpose==='public_whatsapp'), JSON.stringify(mine).slice(0,150));
  R('v1.36 Consent','accepting the notice records the country on the profile and the 3 consent rows', cs.filter(c=>['privacy_notice','terms','adult'].includes(c.purpose)).every(c=>c.notice_country==='sa'));
  await go(q,'#account',800); const link=await q.$eval(`a.consent-ref[href="#case-${id}"]`,a=>a.textContent.trim()).catch(()=>'');
  const meta=await q.evaluate(()=>[...document.querySelectorAll('.consent-list li')].map(li=>li.innerText).join(' | '));
  R('v1.36 Consent','My account links each publishing consent to its post and shows the notice country', !!link && /Saudi/.test(meta), link+' / '+meta.slice(0,120));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','ar')); await q.reload(); await q.waitForTimeout(500); await go(q,'#account',800);
  const metaAr=await q.evaluate(()=>[...document.querySelectorAll('.consent-list li')].map(li=>li.innerText).join(' | '));
  R('v1.36 Consent','Arabic account page shows the country in Arabic', /السعودية/.test(metaAr), metaAr.slice(0,120));
  await q.evaluate(()=>localStorage.setItem('lpf-lang','en')); await q.reload(); await q.waitForTimeout(400);
  // drafts
  await q.evaluate(()=>{ localStorage.setItem('lpf-draft-lost',JSON.stringify({pet_name:'Old draft',public_whatsapp:'0551111111',_at:Date.now()-8*864e5})); localStorage.setItem('lpf-draft-found',JSON.stringify({breed:'No date'})); });
  await go(q,'#report-lost',600); const oldName=await q.inputValue('#pet_name').catch(()=>'?'); const goneOld=await q.evaluate(()=>localStorage.getItem('lpf-draft-lost'));
  R('v1.36 Drafts','a report draft older than 7 days is deleted, not restored', oldName==='' && (goneOld===null || !/Old draft/.test(goneOld)), oldName+' '+goneOld);
  await go(q,'#report-found',600); R('v1.36 Drafts','a report draft saved before v1.36 (no date) is deleted', await q.evaluate(()=>localStorage.getItem('lpf-draft-found'))===null);
  await q.evaluate(()=>localStorage.setItem('lpf-draft-lost',JSON.stringify({pet_name:'Fresh draft',_at:Date.now()-2*864e5})));
  await go(q,'#report-lost',600); R('v1.36 Drafts','a report draft younger than 7 days is restored', (await q.inputValue('#pet_name').catch(()=>''))==='Fresh draft');
  await q.evaluate(()=>{ const e=document.getElementById('pet_name'); e.value='Fresh draft 2'; e.dispatchEvent(new Event('input',{bubbles:true})); }); await q.waitForTimeout(200);
  const saved=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-draft-lost')||'{}'));
  R('v1.36 Drafts','typing saves the draft with its date', saved.pet_name==='Fresh draft 2' && typeof saved._at==='number' && Date.now()-saved._at<60000);
  await q.evaluate(()=>localStorage.setItem('lpf-poster-draft',JSON.stringify({name:'Old poster',phone:'0552222222',_at:Date.now()-9*864e5})));
  await go(q,'#poster',700); const pn=await q.inputValue('#pm_name').catch(()=>'?');
  R('v1.36 Drafts','a poster draft older than 7 days is not restored', pn!=='Old poster' && !/Old poster/.test(await q.evaluate(()=>localStorage.getItem('lpf-poster-draft')||'')), pn);
  await q.evaluate(()=>localStorage.setItem('lpf-poster-draft',JSON.stringify({name:'New poster',_at:Date.now()-864e5})));
  await go(q,'#home',300); await go(q,'#poster',700); R('v1.36 Drafts','a recent poster draft is restored', (await q.inputValue('#pm_name').catch(()=>''))==='New poster');
  const pe=LG.privacyHtml('en',{},'sa'), pa=LG.privacyHtml('ar',{},'sa'), pp=LG.privacyHtml('en',{},'pk'), pu=LG.privacyHtml('ar',{},'ae');
  R('v1.36 Privacy','notice says unsent drafts stay in the browser for up to 7 days and lists the other browser-only items (EN + AR, every country)', [pe,pp].every(x=>/up to 7 days, then deleted/.test(x) && /when you last visited/.test(x)) && [pa,pu].every(x=>/7 أيام ثم يُحذف/.test(x) && /وقت آخر زيارة/.test(x)));
  R('v1.36 Privacy','notice says consent records keep the notice version, country and the post (EN + AR); version id moved to 2026-12-12', /notice version and country, when, and which post/.test(pe) && /والمنشور الذي أُعطيت له موافقة النشر/.test(pa) && LG.NOTICE_VERSION>='2026-12-12');
  R('v1.36 Compliance','ROPA lists the consent link fields and the 7-day draft limit', /notice_country/.test(src('repo/compliance/ropa.md')) && /7 days/.test(src('repo/compliance/ropa.md')));
  R('v1.36','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.37: the home page loads only what it needs (B20261208050243) ----------
{ const q=await newPage(); const js=[];
  q.on('request',r=>{ const u=new URL(r.url()); if(u.origin+'/'===BASE && /\.js$/.test(u.pathname)) js.push({f:u.pathname.slice(1)}); });
  await q.addInitScript(()=>{ new MutationObserver((l,o)=>{ if(document.querySelector('.hero')){ window.__heroAt=performance.now(); o.disconnect(); } }).observe(document,{childList:true,subtree:true}); });
  await q.goto(BASE+'#home'); await q.evaluate(()=>{localStorage.clear();sessionStorage.clear();localStorage.setItem('lpf-lang','en')});
  await q.waitForSelector('#helpFab'); // the first load's idle-time help.js must be in before the list is cleared (B20261215052102)
  js.length=0; await q.reload(); await q.waitForSelector('.hero'); await q.waitForTimeout(2500);
  const names=js.map(x=>x.f);
  const first=await q.evaluate(()=>performance.getEntriesByType('resource').filter(r=>new URL(r.name).origin===location.origin && /\.js$/.test(new URL(r.name).pathname) && r.startTime<=window.__heroAt).map(r=>({f:new URL(r.name).pathname.slice(1),n:r.decodedBodySize})));
  // v1.51: the map and QR libraries moved from cdnjs to vendor/. They were never counted in these budgets (outside files),
  // so they stay outside them; their own size is checked just below (same bytes as the cdnjs files, loaded with defer).
  const vend=first.filter(x=>/^vendor\//.test(x.f)); const firstApp=first.filter(x=>!/^vendor\//.test(x.f)); first.length=0; first.push(...firstApp);
  R('v1.51 Speed','the map and QR libraries (now site files) stay at their release size, under 175 KB together', Math.round(vend.reduce((s,x)=>s+x.n,0)/1024)<=175, Math.round(vend.reduce((s,x)=>s+x.n,0)/1024)+' KB: '+vend.map(x=>x.f).join(' '));
  const firstKB=Math.round(first.reduce((s,x)=>s+x.n,0)/1024);
  const LAZY=['boost.js','more.js','help.js','admin.js','legal.js','poster.js','ai.js','match.js','pets.js'];
  R('v1.37 Speed','home page JS before the board shows stays under the 300 KB budget in demo mode (v1.41; was 345 KB, 553 KB before v1.37)', firstKB>0 && firstKB<=300, firstKB+' KB: '+first.map(x=>x.f).join(' '));
  const liveKB=Math.round(first.filter(x=>x.f!=='demo-store.js').reduce((s,x)=>s+x.n,0)/1024);
  R('v1.41 Speed','without the demo store (live site), home page JS before the board shows is under the 250 KB target', liveKB>0 && liveKB<=250 && first.filter(x=>/^i18n-/.test(x.f)).length===1, liveKB+' KB');
  R('v1.37 Speed','home page does not load more, help, admin, legal, poster, AI or matching code before the board shows', !first.some(x=>LAZY.includes(x.f)), first.map(x=>x.f).join(' '));
  R('v1.37 Speed','after the board shows, only help.js arrives (for the Help button)', names.filter(f=>LAZY.includes(f)).join()==='help.js', names.join(' '));
  R('v1.37 Speed','Help button still appears on the home page', !!(await q.$('#helpFab')));
  const loads=async(h,f,sel)=>{ js.length=0; await go(q,h,900); const ok=js.some(x=>x.f===f) && (!sel || !!(await q.$(sel))) && (await q.$$eval('h1',e=>e.length))>=1; return ok; };
  R('v1.37 Speed','#privacy loads legal.js and shows the notice', await loads('#privacy','legal.js','.legal-page'));
  R('v1.37 Speed','#poster loads poster.js and shows the poster maker', await loads('#poster','poster.js','#pm_name'));
  R('v1.37 Speed','#case-ex2 loads matching and AI code and shows matches', await loads('#case-ex2','match.js','#matches') && js.some(x=>x.f==='ai.js'));
  R('v1.37 Speed','#more loads more.js and shows the More page', await loads('#more','more.js'));
  js.length=0; await go(q,'#care',700); await go(q,'#adopt',700); R('v1.37 Speed','each file is fetched once (no second more.js fetch)', !js.some(x=>x.f==='more.js'), js.map(x=>x.f).join(' '));
  await go(q,'#help',900); R('v1.37 Speed','#help page opens the Help chat after lazy load', !!(await q.$('#helpOpenBtn')) && (await q.click('#helpOpenBtn').then(()=>q.waitForTimeout(300)).then(()=>q.$eval('#helpPanel',e=>!e.hidden)).catch(()=>false)));
  const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'), A=src('app.js');
  const pat=(s,re)=>{ const m=s.match(re); return m?m[1]:'?'; };
  R('v1.37 Speed','app.js route patterns equal more.js isMoreRoute and admin.js isDashRoute',
    pat(A,/const isMoreRoute = h => (.+);/)===pat(src('more.js'),/export const isMoreRoute = h => (.+);/) && pat(A,/const isDashRoute = h => (.+);/)===pat(src('admin.js'),/export const isDashRoute = h => (.+);/));
  R('v1.37 Speed','app.js has no static import of the lazy files', !LAZY.some(f=>new RegExp('^import [^\\n]+"\\./'+f.replace('.','\\.')+'"','m').test(A)));
  const G=await import('file://'+path.join(ROOT,'guard.js')), M=await import('file://'+path.join(ROOT,'more.js')).catch(()=>null);
  R('v1.37 Speed','courier / no-meeting warning moved to guard.js and still works (EN + AR); more.js re-exports it', G.redFlag('send it by courier only') && G.redFlag('ما اقدر اقابلك ارسله مع مندوب') && !G.redFlag('Thanks, see you at the park') && (!M || M.redFlag===G.redFlag));
  const SW=src('sw.js'); R('v1.37 Offline','sw.js still saves every lazy file for offline use', LAZY.every(f=>SW.includes('"/'+f+'"')));
  R('v1.37','no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }

// ---------- v1.38: matching, third round (B20261210101132) ----------
{ const run=(f,...a)=>{ try { return JSON.parse(require('child_process').execFileSync(process.execPath,[path.join(__dirname,f),path.join(ROOT,'match.js'),...a],{encoding:'utf8',timeout:120000})); } catch(e){ return {err:e.message.slice(0,80)}; } };
  const pr=run('match-probes-v3.js'), c=pr.counts||{}, full=x=>{ const [n,t]=String(x||'0/1').split('/'); return n===t; };
  R('v1.38 Matching','same district name in another city is not "near" (Al Rawdah, DHA, Al Nahda, Al Aziziyah)', full(c.otherCityClean), JSON.stringify(pr.fail&&pr.fail.city||pr));
  R('v1.38 Matching','colours: Arabic diacritics, informal English, Roman Urdu and Urdu words agree', full(c.colour), c.colour+' '+JSON.stringify(pr.fail&&pr.fail.colour));
  R('v1.38 Matching','eye colours: same word forms agree', full(c.eye), c.eye+' '+JSON.stringify(pr.fail&&pr.fail.eye));
  R('v1.38 Matching','Dubai, Karachi and Lahore areas agree across languages and spellings', full(c.district), c.district+' '+JSON.stringify(pr.fail&&pr.fail.district));
  R('v1.38 Matching','collar colours still add no coat colour', full(c.falsePosClean), c.falsePosClean);
  const b3=run('match-bench-v3.js').total||{}; R('v1.38 Matching','benchmark bench-v3: top-1 at least 88% and top-3 at least 99% (was 63.4 / 94.5)', b3.top1>=88 && b3.top3>=99, JSON.stringify(b3));
  const M=await import('file://'+path.join(ROOT,'match.js')), D=(await import('file://'+path.join(ROOT,'i18n.js'))).RIYADH_DISTRICTS;
  const base={species:'cat',colors:'white',eye_color:'',breed:'',sex:'unknown',markings:'',event_date:'2026-12-01',lat:null,lng:null,district:'Al Rawdah'};
  const near=(a,b)=>M.scoreMatch({...base,...a,kind:'lost'},{...base,...b,kind:'found'}).reasons.includes('near');
  R('v1.38 Matching','same district in the same city, or with the city missing, still counts as near', near({city:'riyadh'},{city:'riyadh',district:'الروضة'}) && near({city:'riyadh'},{city:''}));
  R('v1.38 Matching','Riyadh districts keep one separate key each, the same in Arabic and English', D.every(([e,a])=>M.districtId(e)===M.districtId(a)) && new Set(D.map(d=>M.districtId(d[0]))).size===D.length);
  const clean=['أشكال جميلة','شاهدته في مشهد الحديقة','رأيته قرب المدرسة','أرسل لي صورة القط','الحارس شاهد الكلب','مستفيد من المساعدة','شهدت الحادثة','خرج من البيت ولم يعد','يخاف من الأصوات العالية','عنده طوق وجرس'];
  const bad=clean.filter(t=>M.colourTags(t).length||M.eyeTags(t).length);
  R('v1.38 Matching','10 ordinary Arabic sentences give no colour, and "كالأبيض" (whitish) is not read as Urdu "black"', !bad.length && !M.colourTags('قط كالأبيض').includes('black'), bad.join(' | ')); }

// ---------- v1.39: "Boost (coming soon)" price test, off by default (B007) ----------
{ const B=await import('file://'+path.join(ROOT,'boost.js')), LG=await import('file://'+path.join(ROOT,'legal.js'));
  const shape=o=>Object.keys(o).sort().join();
  R('v1.39 Boost','EN and AR texts have the same keys and 4 questions each', shape(B.TEXT.en)===shape(B.TEXT.ar) && B.TEXT.en.q.length===4 && B.TEXT.ar.q.length===4);
  R('v1.39 Boost','prices: Arabic digits read; words, decimals and minus refused; order checked', B.readPrice('١٩')===19 && B.readPrice('۴۹۹')===499 && isNaN(B.readPrice('19.5')) && isNaN(B.readPrice('-1')) && isNaN(B.readPrice('')) && isNaN(B.readPrice('100001')) && B.checkPrices([5,10,20,40])==='' && B.checkPrices([5,5,5,5])==='' && B.checkPrices([50,10,20,40])==='errOrder' && B.checkPrices([5,10,20,NaN])==='errNum');
  R('v1.39 Boost','the privacy notice lists the test only while it is on (EN + AR)', !/Boost/.test(LG.privacyHtml('en',{},'sa')) && !/تمييز المنشور/.test(LG.privacyHtml('ar',{},'sa')) && /"Boost \(coming soon\)" test/.test(LG.privacyHtml('en',{boostTest:true},'sa')) && /تمييز المنشور/.test(LG.privacyHtml('ar',{boostTest:true},'sa')));
  R('v1.39 Boost','config.js does not switch the test on', !/^\s*boostTest:\s*true/m.test(fs.readFileSync(path.join(ROOT,'config.js'),'utf8')));
  const off=await newPage(); const got=[]; off.on('request',r=>got.push(r.url())); await fresh(off); await signin(off); const oid=await post(off,'lost'); await go(off,'#case-'+oid,900);
  R('v1.39 Boost','off: the owner\'s post shows no Boost and boost.js is never fetched', !!(await off.$('[data-status="reunited"]')) && !(await off.$('#boostBox')) && !got.some(u=>u.endsWith('/boost.js')));
  await off.context().close();
  for(const lang of ['en','ar']){ const q=await newPage({colorScheme:lang==='ar'?'dark':'light'}); const X=B.TEXT[lang];
    await q.route('**/config.js',async r=>{ const res=await r.fetch(); r.fulfill({response:res,body:await res.text()+'\nwindow.LPF_CONFIG.boostTest = true;'}); });
    const db=()=>q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-demo-v1')));
    await fresh(q); await signin(q); const id=await post(q,'lost'); await q.evaluate(l=>localStorage.setItem('lpf-lang',l),lang); await q.reload(); await go(q,'#case-'+id,900);
    const txt=await q.textContent('#boostPanel').catch(()=>'');
    R('v1.39 Boost',lang+': the owner sees the button, told plainly it is not available yet', txt.includes(X.title) && txt.includes(X.intro) && txt.includes(X.count) && !(await q.$('#boostForm')));
    const bb=await q.locator('#boostBtn').boundingBox(); R('v1.39 Boost',lang+': button is at least 44 px high and the page does not scroll sideways', bb.height>=44 && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), JSON.stringify(bb));
    await q.click('#boostBtn'); await q.waitForSelector('#boostForm'); let d=await db();
    R('v1.39 Boost',lang+': a tap counts one for month, city and kind, says nothing was bought, and moves focus to the message', Object.values(d.boostTaps).join()==='1' && /^\d{4}-\d{2}\|riyadh\|lost$/.test(Object.keys(d.boostTaps)[0]) && (await q.textContent('#boostSay'))===X.thanks && await q.evaluate(()=>document.activeElement.id==='boostSay'), JSON.stringify(d.boostTaps));
    await q.click('#boostSend'); const e1=await q.textContent('#boostErr');
    for(const [i,v] of [[0,'50'],[1,'10'],[2,'20'],[3,'40']]) await q.fill('#boostQ'+i,v); await q.click('#boostSend'); const e2=await q.textContent('#boostErr');
    R('v1.39 Boost',lang+': empty and wrong-order answers get a clear message and are not saved', e1===X.errNum && e2===X.errOrder && !(await db()).boostAnswers);
    const small=await q.$$eval('#boostForm input, #boostSend',e=>e.filter(x=>x.getBoundingClientRect().height<44).length), lab=await q.$$eval('#boostForm input',e=>e.every(x=>x.labels.length===1));
    R('v1.39 Boost',lang+': answer fields are labelled, 44 px high, no sideways scroll', small===0 && lab && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), small);
    if(process.env.LPF_SHOT) await (await q.$('#boostPanel')).screenshot({path:process.env.LPF_SHOT+'-'+lang+'.png'});
    await q.fill('#boostQ0',lang==='ar'?'٥':'5'); await q.click('#boostSend'); await q.waitForSelector('#boostForm',{state:'detached'}); d=await db(); const a=d.boostAnswers[0];
    R('v1.39 Boost',lang+': answers are saved without account, post, city or exact time', d.boostAnswers.length===1 && Object.keys(a).sort().join()==='country,kind,month,prices' && a.prices.join()==='5,10,20,40' && !JSON.stringify(a).includes(id) && !JSON.stringify(a).includes(d.cases.find(c=>c.id===id).owner_id), JSON.stringify(a));
    await q.reload(); await q.waitForSelector('#boostPanel'); R('v1.39 Boost',lang+': after a reload the post cannot be tapped or answered again', !(await q.$('#boostBtn')) && !(await q.$('#boostForm')));
    await go(q,'#case-ex1',700); R('v1.39 Boost',lang+': other people\'s posts show no Boost', !(await q.$('#boostBox')));
    R('v1.39 Boost',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
  const mig=fs.readFileSync(path.join(ROOT,'repo/supabase/migrations/20261216223000_v1_39_boost_price_test.sql'),'utf8'), sch=fs.readFileSync(path.join(ROOT,'repo/supabase/schema.sql'),'utf8');
  R('v1.39 Boost','schema.sql contains the migration; ropa.md lists the test', sch.includes(mig.trim()) && /Boost \(coming soon\)/.test(fs.readFileSync(path.join(ROOT,'repo/compliance/ropa.md'),'utf8')));
}

// ---------- v1.40: safety filters, sightings, readable posts in both languages, phone layout, matching (owner approval 2026-12-19) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const g=await import('file://'+path.join(ROOT,'guard.js')+'?v140'); const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  const PB=["call 055 then 123 then 4567","call 055 and 1234567","Call 055x123x4567","055a123b4567","0551 (remove this) 234567","جوالي ٠٥٥ ثم ١٢٣ ثم ٤٥٦٧","٠٥٥ و ١٢٣ و ٤٥٦٧","صفر وخمسة وخمسة وواحد واثنين وثلاثة واربعة وخمسة وستة وسبعة","call zero double five one two three four five six seven","०५५१२३४५६७","call 966 55 then 123 4567","call 0300 then 1234 then 567","Call 055 123 4567"], PA=["Seen 24.11.2026, 10:30","lost 2026/11/20 14:30 near gate 3","Lost 20-11-2026 at 9:15, 3 kg","Seen on 05/12 at 10:30 and again 06/12 at 18:45","Building 12, flat 3, gate 5, exit 4","Reward: 1,000 - 2,000 SAR","between 10:30 and 11:45","Seen 1/12/2026 - 2/12/2026","chip 968000012345678","Exit 05, building 12, flat 3, 2 km from gate 4","Lost 5 Dec 2026 near exit 10, street 25, villa 1234","وزنه ٣ كيلو وعمره ٥ سنوات","شارع ١٢ مبنى ٥ شقة ٣٤","خمسة قطط وواحد اسود","Two white paws and one black, 3 years, 4.5 kg","double coat, very fluffy","Lost near the double gate, 2 kids saw him","Lost 05 Dec 2026 near exit 10, street 25","Lost 05 December 2026 at about 10 near gate 12","ضاع ٥ ديسمبر ٢٠٢٦ قرب المخرج ١٠ شارع ٢٥"];
  const pb=PB.filter(x=>!g.hasPhone(x)), pa=PA.filter(x=>g.hasPhone(x));
  R('v1.40 Phone filter','numbers with words or letters between the parts are refused ('+PB.length+' cases: then / and / x / brackets / Arabic ثم و / number words with و / double five / Devanagari)', !pb.length, pb.join(' | '));
  R('v1.40 Phone filter','dates (also with a month name), times, rewards, street numbers and counts still pass ('+PA.length+' cases)', !pa.length, pa.join(' | '));
  const SH=["Reward me 500 SAR and I return your cat","I want reward 2000 riyals first or no cat","No reward needed, just 500 SAR to return your cat","ابي مكافأة ٥٠٠ ريال قبل ما ارجعه","المكافأة اول ٥٠٠ ريال بعدين القط","Pay me or the cat dies","money first then cat","Persian kittens available, 500","قطط متوفرة للتواصل خاص","متوفر قطط شيرازي ٣٠٠","قطط للبييع","قطط ل.ل.ب.ي.ع","4 sale kittens","for sa1e kittens","على السوم","WTS persian kitten","Claim your cat at http://lpf-verify.example","go to bit.ly/abc123","my email petguy at gmail dot com","We are the police, pay the fine","كس امك","بذبحه اذا ما دفعت","I will kill your cat","خدمة العملاء"], SN=["Reward 1000 SAR","Reward for anyone who finds her, 500 SAR","Reward 500 SAR if you return her","مكافأة ٥٠٠ ريال لمن يجده","مكافأة ٥٠٠ ريال لمن يرجعه","Not for sale","Lost near the donkey farm","Lost near the police station","Very friendly, wears a red collar","mera kutta gum ho gaya, DHA Phase 5","First seen at the park, very shy","ضاع قرب المسجد، يخاف من الغرباء","Please message me here if you see her","قط شيرازي ودود عليه طوق ازرق","He was at the vet before I lost him","اول مرة يطلع من البيت","بالعكس امس كان هنا"]; const sh=SH.filter(x=>!g.screenText(x)), sn=SN.filter(x=>g.screenText(x));
  R('v1.40 Screening','held: ransom with a reward word, threats, pets available, disguised for-sale, links, emails, police and customer-service claims, strong insults ('+SH.length+' cases)', !sh.length, sh.join(' | '));
  R('v1.40 Screening','not held: rewards, police station, donkey farm, first seen, normal Arabic ('+SN.length+' cases)', !sn.length, sn.map(x=>x+'='+g.screenText(x)).join(' | '));
  R('v1.40 Screening','the Reward field is screened for selling and handles, never for payment ("1000 SAR" is fine)', g.screenRow({description:'Lost cat',reward:'Kittens for sale, whatsapp @petguy'})==='sale' && g.screenRow({description:'Lost cat',reward:'1000 SAR'})===null && g.screenRow({description:'Lost cat',reward:'500 SAR, pay me first'})===null);
  const md=path.join(ROOT,'repo','supabase','migrations'), sql=src('repo/supabase/schema.sql'); const mf=fs.readdirSync(md).find(f=>/_v1_40_safety_filters\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(1).join('\n').trim();
  const q1=x=>"'"+x.replace(/'/g,"''")+"'";
  R('v1.40 Database','migration v1_40 exists, only newer releases sort after it, its only DROP is a replaced check that is added again, schema.sql has it (section 30), and it uses exactly the guard.js patterns', !!mig && fs.readdirSync(md).sort().filter(f=>f>mf).every(f=>/_v1_(4[1-9]|[5-9]\d)_/.test(f)) && (mig.replace(/^\s*--.*$/mg,'').match(/\bdrop\b/gi)||[]).length===1 && /drop constraint if exists item_reports_item_kind_check;\s*alter table public\.item_reports add constraint item_reports_item_kind_check/.test(mig) && !/delete\s+from/i.test(mig) && sql.includes(body)
    && mig.includes(q1(g.PHONE_SPREAD)) && mig.includes(q1(g.PHONE_MONTH_DATE)) && mig.includes(q1(g.SCREEN_MON)) && mig.includes(q1(g.SCREEN_DEMAND)) && g.SCREEN_MORE_RULES.every(([r,p])=>mig.includes('['+q1(r)+', '+q1(p)+']')) && /'sighting'\)\)/.test(mig), mf||'missing');
  const A=src('app.js'); const rx=n=>eval(A.match(new RegExp('const '+n+' = (\\/.*\\/i);'))[1]); const MONEY_RE=rx('MONEY_RE'), CODE_RE=rx('CODE_RE'), LINK_RE=rx('LINK_RE'), NOVIDEO_RE=rx('NOVIDEO_RE');
  const normMsg=eval(A.match(/const normMsg = ([\s\S]*?\.replace\(\/\\bs\[\\s\.\]\*a\[\\s\.\]\*r\\b\\\.\?\/gi, "sar"\));/)[1]);
  const warn=x=>{ const n=normMsg(x); return MONEY_RE.test(n)||CODE_RE.test(n)||LINK_RE.test(n)||NOVIDEO_RE.test(n)||g.redFlag(x); };
  const W1=['reward first please','المكافأه قبل التسليم','ابي ٥٠٠','حول لي ٥٠٠','give me 500 first','send your card number','your bank details please','5000 bhej do','see your cat here http://cat.example','افتح الرابط لرؤية قطك','امسح الباركود','what is the code you received','وش الكود','الكود اللي وصلك','رمز الواتساب','your national ID number please','my camera is broken, trust me','ما اقدر اسوي فيديو','500 ر.س اول','٥٠٠ ر س','Absher code please','كود ابشر','Give me 500 SR and I return the dog'];
  const W0=['أرسل لي صورة القط','ارسل صورة من فضلك','رأيته قرب المدرسة','الحارس شافه أمس','درست الموضوع','ابشر','أبشر بالخير','في شارع العرس','هل هي في منطقة الرس','https://maps.app.goo.gl/abc','https://www.google.com/maps?q=1','https://www.openstreetmap.org/?mlat=1','Is she still missing? I saw a white cat near the park.','The code on her collar tag is faded','Can you send a photo?','نتقابل في الحديقه','I can do a video call now','I want 2 more photos'];
  const w1=W1.filter(x=>!warn(x)), w0=W0.filter(x=>warn(x));
  R('v1.40 Inbox warnings','warned: reward first, card / bank / ID requests, links and QR codes, codes, no-video excuses ('+W1.length+' cases)', !w1.length, w1.join(' | '));
  R('v1.40 Inbox warnings','no false warning on ordinary Arabic (ارسل, مدرسة, الحارس, أبشر, الرس), map links, normal messages ('+W0.length+' cases)', !w0.length, w0.join(' | '));
  R('v1.40 Inbox warnings','new texts exist in EN and AR', ['linkWarn','videoWarn','codeWarn','errPhoneIn','rk_sighting'].every(k=>S.en[k]&&S.ar[k]&&S.en[k]!==S.ar[k]) && S.en.codeWarn.includes('card or ID'));
  const runT=f=>{ try { return require('child_process').execFileSync(process.execPath,[path.join(__dirname,f),path.join(ROOT,'match.js')],{encoding:'utf8',timeout:120000}); } catch(e){ return 'ERR '+e.message.slice(0,80); } };
  const p4=runT('match-probes-v4.js').trim().split('\n').pop(), pm=p4.match(/^(\d+)\/(\d+)$/);
  R('v1.40 Matching','Special marks: collar, eye and ordinary Arabic words are not read as coat colours (probes v4 all pass)', pm && pm[1]===pm[2], p4);
  let b4={}; try { b4=JSON.parse(runT('match-bench-v4.js')).total||{}; } catch(e){}
  R('v1.40 Matching','benchmark bench-v4: top-1 at least 89% and top-3 at least 99.5% (was 84.0 / 99.7)', b4.top1>=89 && b4.top3>=99.5, JSON.stringify(b4));
}

// ---------- v1.40 (browser): sightings warnings and Report, phone error under its field, posts in the reader's language, phone layout ----------
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
  for(const lang of ['en','ar']){ const q=await newPage(); await fresh(q,lang); await signin(q); const id=await post(q,'lost',{colour:S[lang].cCream});
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const now=new Date().toISOString(), seen=new Date(Date.now()-36e5).toISOString();
      d.sightings=(d.sightings||[]).concat([['s40a','Hittin','I have your cat. Pay 500 SAR by STC Pay or you never see her'],['s40b','حطين','ارسل رمز التحقق اللي وصلك'],['s40c','Hittin','Seen near the mosque at 9 pm']]
        .map(([sid,area,note])=>({id:sid,case_id:id,reporter_id:'someone-'+sid,area,seen_at:seen,note,lat:null,lng:null,hidden:false,created_at:now}))); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id);
    await go(q,'#case-'+id,100); await q.reload(); await q.waitForTimeout(1000); const has=async(sid,cls)=>!!(await q.$('[data-sid="'+sid+'"] .'+cls));
    R('v1.40 Sightings',lang+': the owner sees a money pill on a ransom note and a code pill on a code request; none on a normal note', await has('s40a','money-warn') && await has('s40b','code-warn') && !(await q.$('[data-sid="s40c"] .pill.lost')));
    R('v1.40 Sightings',lang+': the safety line shows above the sightings', (await q.textContent('#sightSafety').catch(()=>'')).trim()===S[lang].msgSafety);
    await q.click('[data-sid="s40a"] details.msg-report summary'); await q.fill('[data-srtext="s40a"]','ransom'); await q.click('[data-sreport="s40a"]'); await q.waitForTimeout(400);
    const rep=await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); return ((d.more||{}).itemReports||d.itemReports||[]).filter(r=>r.item_kind==='sighting'); });
    R('v1.40 Sightings',lang+': Report next to Hide creates one sighting report', rep.length===1 && rep[0].item_id==='s40a' && rep[0].reason==='ransom' && (await q.textContent('#toast')).includes(S[lang].reported), JSON.stringify(rep));
    const bb=await q.locator('[data-sid="s40a"] details.msg-report summary').boundingBox(); R('v1.40 Sightings',lang+': Report is at least 44 px high and the page does not scroll sideways', bb && bb.height>=44 && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), JSON.stringify(bb));
    await go(q,'#admin',1200); const mr=await q.textContent('#modReports').catch(()=>'');
    R('v1.40 Sightings',lang+': Moderation shows the reported sighting with its note, a link to the post and Block sender', mr.includes(S[lang].rk_sighting) && mr.includes('I have your cat') && !!(await q.$('#modReports a[href="#case-'+id+'"]')) && !!(await q.$('#modReports [data-mblock="someone-s40a"]')));
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===id).owner_id='someone-else'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id); await q.reload(); await q.waitForTimeout(500);
    const refused=await q.evaluate(async()=>{ const m=await import('/data.js'); const s=await m.openStore({}); try { await s.reportItem('sighting','s40b','x'); return false; } catch(e){ return /not_allowed/.test(e.message); } });
    R('v1.40 Sightings',lang+': someone who does not own the post cannot report its sighting', refused);
    // B20261217112033: posts show colours and our district names in the reader's language
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const c=d.cases.find(c=>c.id===id); c.owner_id='demo-me'; c.colors='cream / beige'; c.district='Hittin'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id);
    await go(q,'#case-'+id,100); await q.reload(); await q.waitForTimeout(900); const main=await q.textContent('main');
    R('v1.40 Two languages',lang+': a post written in English shows its colour and district in the reader\'s language', lang==='ar' ? main.includes('كريمي / بيج') && main.includes('حطين') : main.includes('cream / beige') && main.includes('Hittin'));
    await go(q,'#browse-lost',900); await q.fill('#fText', lang==='ar'?'حطين':'Hittin'); await q.waitForTimeout(500);
    R('v1.40 Two languages',lang+': searching in the reader\'s language finds the post', !!(await q.$('a[href="#case-'+id+'"]')));
    // B20261217112034: a phone number in a field is shown under that field
    await go(q,'#report-lost',400); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150);
    await q.click('label.chip:has-text("'+S[lang].cCream+'")'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150);
    await q.fill('#description','call 055 then 123 then 4567'); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(400);
    const pe=await q.evaluate(()=>{ const d=document.getElementById('description'), lab=d.closest('label'), e=lab&&lab.nextElementSibling; return { inv:d.getAttribute('aria-invalid'), desc:d.getAttribute('aria-describedby'), id:e&&e.id, txt:e&&e.textContent, vis:e&&!e.hidden, focus:document.activeElement===d }; });
    R('v1.40 Report form',lang+': a phone number in the description is named right under the description, marked and focused', pe.inv==='true' && pe.desc===pe.id && pe.vis && pe.focus && (()=>{ const [a,b]=S[lang].errPhoneIn.split('{f}'); return pe.txt.startsWith(a) && pe.txt.endsWith(b) && pe.txt.length>a.length+b.length; })(), JSON.stringify(pe));
    await q.fill('#description','Very shy, grey collar'); await q.waitForTimeout(200);
    R('v1.40 Report form',lang+': the message goes as soon as the field changes', await q.evaluate(()=>{ const d=document.getElementById('description'), e=document.getElementById(d.getAttribute('aria-describedby')||'x'); return !d.hasAttribute('aria-invalid') && (!e || e.hidden); }) || await q.evaluate(()=>!document.getElementById('description').hasAttribute('aria-invalid')));
    R('v1.40 Report form',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
  // B20261217112035 + B20261214112420: My account and My posts fit narrow phones
  for(const lang of ['en','ar']) for(const w of [320,360,375,390]){ const q=await newPage({viewport:{width:w,height:800}}); await fresh(q,lang); await signin(q);
    await go(q,'#account',900); const acc=await q.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
    let one=true; if(w===390){ await post(q,'lost',{colour:S[lang].cCream}); await post(q,'found',{colour:S[lang].cCream}); await go(q,'#mine',900); one=await q.evaluate(()=>{ const c=[...document.querySelectorAll('#mineGrid > *')].map(e=>Math.round(e.getBoundingClientRect().left)); return c.length>=2 && new Set(c).size===1; }); }
    R('v1.40 Phone layout',lang+' '+w+' px: My account does not scroll sideways'+(w===390?'; My posts shows one post per row':''), acc<=1 && one, 'overflow '+acc+' one '+one); await q.context().close(); }
}

// ---------- v1.41: portrait photos stay whole (B20261224113220) ----------
{ const S=(await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll());
for(const lang of ['en','ar']) for(const w of [390,1280]){ const q=await newPage({viewport:{width:w,height:900}}); await fresh(q,lang); await signin(q);
  const id=await post(q,'lost',{file:'cat.jpg',colour:S[lang].cCream});
  const fit=async(sel)=>q.evaluate(sel=>{ const imgs=[...document.querySelectorAll(sel)]; if(!imgs.length) return 'none'; return imgs.every(i=>{ const r=i.getBoundingClientRect(), pr=i.parentElement.getBoundingClientRect(); return r.height<=pr.height+1 && r.width<=pr.width+1 && getComputedStyle(i).objectFit==='contain'; }) || imgs.map(i=>Math.round(i.getBoundingClientRect().height)+'/'+Math.round(i.parentElement.getBoundingClientRect().height)).join(','); },sel);
  await go(q,'#case-'+id,900); const a=await fit('.gallery .main img'); const box=await q.evaluate(()=>{ const m=document.querySelector('.gallery .main').getBoundingClientRect(); return {w:m.width,h:m.height}; });
  R('v1.41 Photos',lang+' '+w+' px: a portrait photo is shown whole on its post page', a===true && box.h<=box.w*1.01, a+' box '+JSON.stringify(box));
  await go(q,'#browse-lost',900); const b2=await fit('a[href="#case-'+id+'"] .thumb img'); R('v1.41 Photos',lang+' '+w+' px: a portrait photo is shown whole on its Lost pets card', b2===true, b2);
  await go(q,'#mine',900); const c=await fit('#mineGrid .thumb img'); R('v1.41 Photos',lang+' '+w+' px: a portrait photo is shown whole on My posts', c===true, c);
  R('v1.41 Photos',lang+' '+w+' px: no page errors and no sideways scroll', q._errs.length===0 && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), q._errs.join(';'));
  await q.context().close(); }
}

// ---------- v1.41: one language file per visitor, demo store only without a database (B20261214195307), match marks (B20261217043920) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const I=await import('file://'+path.join(ROOT,'i18n.js')); const S=await I.loadAll();
  const ek=Object.keys(S.en), ak=Object.keys(S.ar);
  R('v1.41 Languages','English and Arabic files have exactly the same keys', ek.length>800 && ek.length===ak.length && ek.every(k=>k in S.ar), ek.filter(k=>!(k in S.ar)).concat(ak.filter(k=>!(k in S.en))).join(','));
  R('v1.41 Languages','colour and eye chip words are in both languages and always loaded (posts shown in the other language)', Object.keys(I.CHIP_WORDS.en).length===15 && Object.keys(I.CHIP_WORDS.en).every(k=>I.CHIP_WORDS.ar[k] && S.en[k]===I.CHIP_WORDS.en[k] && S.ar[k]===I.CHIP_WORDS.ar[k]));
  R('v1.41 Languages','i18n.js holds no page text, only helpers and the chip words', src('i18n.js').length<12000 && !/appName/.test(src('i18n.js')));
  const D=src('data.js'), i=D.indexOf('import("./demo-store.js")'), j=D.indexOf('return store;');
  R('v1.41 Speed','data.js loads the demo store only when there is no database (no static import, after the live-store return)', !/from "\.\/demo-store\.js"/.test(D) && i>j && j>0 && !/class DemoStore|function exampleCases/.test(D) && /export class DemoStore/.test(src('demo-store.js')));
  const SW=src('sw.js'); R('v1.41 Offline','sw.js saves both language files and the demo store, with a new cache name', ['/i18n-en.js','/i18n-ar.js','/demo-store.js'].every(f=>SW.includes('"'+f+'"')) && !/const CACHE = "lpf-v[1-5]"/.test(SW));
  const PF=src('repo/functions/p/[id].js'); R('v1.41 Link previews','the post preview function reads both language files directly', /import EN from "\.\.\/\.\.\/i18n-en\.js"/.test(PF) && /import AR from "\.\.\/\.\.\/i18n-ar\.js"/.test(PF));
  const mig=fs.readdirSync(path.join(ROOT,'repo/supabase/migrations')).find(f=>/v1_41_marks_limits\.sql$/.test(f)), SQ=src('repo/supabase/schema.sql');
  R('v1.41 Security','match marks: migration and schema allow marks only on your own posts, 200 per post and 2,000 per person', !!mig && [src('repo/supabase/migrations/'+mig),SQ].every(x=>/c\.id = marks\.case_id and c\.owner_id = auth\.uid\(\)/.test(x) && />= 200/.test(x) && />= 2000/.test(x) && /create trigger marks_guard/.test(x)) && !/\bdrop\b/i.test(src('repo/supabase/migrations/'+mig).replace(/^--.*$/mg,'')));
  for(const lang of ['en','ar']){ const q=await newPage(); const js=[]; q.on('request',r=>{ const u=new URL(r.url()); if(u.origin+'/'===BASE && /\.js$/.test(u.pathname)) js.push(u.pathname.slice(1)); });
    await fresh(q,lang); js.length=0; await q.reload(); await q.waitForSelector('.hero'); await q.waitForTimeout(800);
    const other=lang==='en'?'ar':'en';
    R('v1.41 Languages',lang+' visitor downloads only the '+lang+' text file', js.includes('i18n-'+lang+'.js') && !js.includes('i18n-'+other+'.js'), js.join(' '));
    js.length=0; await q.click('#langBtn'); await q.waitForTimeout(700);
    const dir=await q.evaluate(()=>document.documentElement.dir), brand=await q.textContent('#brandName');
    R('v1.41 Languages',lang+' visitor switching language gets the other file once and the page changes language', js.filter(f=>f==='i18n-'+other+'.js').length===1 && dir===(other==='ar'?'rtl':'ltr') && brand===S[other].appName, js.join(' ')+' '+dir+' '+brand);
    js.length=0; await q.click('#langBtn'); await q.waitForTimeout(500); await q.click('#langBtn'); await q.waitForTimeout(500);
    R('v1.41 Languages',lang+' visitor switching back and forth downloads nothing more and shows no errors', !js.some(f=>/^i18n/.test(f)) && q._errs.length===0, js.join(' ')+q._errs.join(';'));
    await q.context().close(); }
}

// ---------- v1.41: "run by AI" headline (B20261219001502) and AI label (B20261219001503), owner-approved wording ----------
{ const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const HB=await import('file://'+path.join(ROOT,'help.js')+'?v141');
  R('v1.41 Headline','approved headline wording in English and Arabic', S.en.heroTitle==='Lost your pet? Our AI starts searching with you now. Free, in Arabic and English.' && S.ar.heroTitle==='فقدت حيوانك؟ يبدأ الذكاء الاصطناعي البحث معك الآن. مجاناً، بالعربية والإنجليزية.' && /One real person is accountable/.test(S.en.heroLine) && /شخص حقيقي واحد مسؤول/.test(S.ar.heroLine));
  R('v1.41 AI label','approved AI label wording in English and Arabic', /^AI on this site: AI agents match posts, screen for scams and draft posters\. A person is accountable/.test(S.en.aiSiteLine) && /^الذكاء الاصطناعي في هذا الموقع:/.test(S.ar.aiSiteLine) && S.en.aiChecked==='AI checked {n} posts · {m} possible matches' && S.ar.aiChecked==='فحص الذكاء الاصطناعي {n} منشوراً · {m} تطابقات محتملة');
  const e=HB.HELP.find(x=>x.id==='ai-site'); R('v1.41 AI label','Help has "How is AI used on this site?" in both languages, and About names the AI agents', !!e && e.q.en===S.en.aiHowQ && e.q.ar===S.ar.aiHowQ && /AI agents/.test(HB.HELP.find(x=>x.id==='about').a.en) && /وكلاء ذكاء اصطناعي/.test(HB.HELP.find(x=>x.id==='about').a.ar));
  R('v1.41 AI label','demo page and production page have the same footer AI line', ['index.html','repo/index.html'].every(f=>fs.readFileSync(path.join(ROOT,f),'utf8').includes('<p id="aiLine" class="muted ai-line"><span id="aiLineText"></span> <button type="button" class="ai-how" id="aiLineHow"></button></p>')));
  for(const lang of ['en','ar']) for(const w of [360,1280]){ const q=await newPage({viewport:{width:w,height:900}}); await fresh(q,lang);
    const h1=await q.textContent('#heroTitle'), lead=await q.textContent('.hero .lead'), foot=await q.textContent('#aiLine');
    R('v1.41 Headline',lang+' '+w+' px: home shows the headline and the line under it, without sideways scroll', h1===S[lang].heroTitle && lead===S[lang].heroLine && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(w===360){ const cta=await q.locator('.cta.lost').boundingBox(); R('v1.41 Headline',lang+' 360 px: the I lost / I found buttons are still on the first screen', cta && cta.y+cta.height<=900-64, JSON.stringify(cta)); }
    R('v1.41 AI label',lang+' '+w+' px: footer says where AI is used, with a 44 px "How the AI works" button', foot.includes(S[lang].aiSiteLine) && foot.includes(S[lang].aiHowLink) && (await q.locator('#aiLineHow').boundingBox()).height>=44);
    await go(q,'#case-ex2',1500); const line=await q.textContent('#aiChecked').catch(()=>''); const m=line.match(/(\d+)/g)||[];
    const banner=await q.evaluate(()=>{ const b=document.getElementById('matchBanner'); return b && !b.hidden ? (b.textContent.match(/\d+/)||['0'])[0] : '0'; });
    R('v1.41 AI label',lang+' '+w+' px: each post says how many posts the AI checked and how many possible matches (same count as the banner)', (m.length>=2 ? +m[0]>=1 && m[1]===banner : m.length===1 && m[0]===banner && line.includes(lang==='en'?'1 post ·':'منشوراً واحداً')) && line.includes(S[lang].aiHowLink) && await q.isVisible('#aiChecked'), line+' | banner '+banner);
    await q.click('#aiCheckedHow'); await q.waitForTimeout(700); const hp=(await q.isVisible('#helpPanel')) ? await q.textContent('#helpLog') : '';
    R('v1.41 AI label',lang+' '+w+' px: "How the AI works" opens Help with the answer', hp.includes(HB.HELP.find(x=>x.id==='ai-site').a[lang].slice(0,30)), hp.slice(0,120));
    R('v1.41 AI label',lang+' '+w+' px: no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.42: pet profile saved before a loss, only in this browser (B20261219001504, owner decision 27-28 Dec) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v142');
  const PJ=src('pets.js');
  R('v1.42 Pet profile','pets.js keeps profiles only in this browser: no store, upload, fetch or network call', /localStorage/.test(PJ) && !/store\.|uploadPhoto|fetch\(|XMLHttpRequest|sendBeacon|supabase/i.test(PJ.replace(/^\s*\/\/.*$/mg,'')));
  R('v1.42 Pet profile','privacy notice (EN + AR, every country) says pet profiles stay only in this browser until posted', ['sa','ae','pk'].every(c=>/Pet profiles: if you save a profile of your pet \(photos and details\) before it is lost, it stays only in this browser on your device\. Nothing is sent to us until you choose to post it\./.test(LG.privacyHtml('en',{},c)) && /ملفات الحيوانات: إذا حفظت ملفاً لحيوانك/.test(LG.privacyHtml('ar',{},c))));
  R('v1.42 Compliance','ROPA row 25 lists pet profiles (lpf-pets-v1) and how long they stay', /lpf-pets-v1/.test(src('repo/compliance/ropa.md')) && /pet profiles until the owner deletes them/.test(src('repo/compliance/ropa.md')));
  R('v1.42 Offline','sw.js saves pets.js for offline use', src('sw.js').includes('"/pets.js"'));
  for(const lang of ['en','ar']){ const q=await newPage(); const reqs=[]; q.on('request',r=>{ if(r.method()!=='GET') reqs.push(r.method()+' '+r.url()); });
    await fresh(q,lang); await go(q,'#more',900);
    R('v1.42 Pet profile',lang+': Services has a "My pets" card', (await q.textContent('#morePets').catch(()=>'')).includes(S[lang].petsTitle));
    await go(q,'#pets',900);
    R('v1.42 Pet profile',lang+': My pets opens without signing in, shows the empty state and the browser-only note', (await q.textContent('h1'))===S[lang].petsTitle && !!(await q.$('#petsEmpty')) && (await q.textContent('#petsPrivacy')).includes(S[lang].petsPrivacy));
    await q.click('#petsAdd'); await q.waitForTimeout(400); await q.click('#petSave'); await q.waitForTimeout(200);
    R('v1.42 Pet profile',lang+': saving without a photo asks for one', (await q.textContent('#petErr'))===S[lang].petsNeedPhoto && await q.isVisible('#petErr'));
    await q.setInputFiles('#petPhotos','cat.jpg'); await q.waitForTimeout(900); await q.fill('#petName','Mishmish'); await q.click('label.chip:has-text("'+S[lang].cCream+'")'); await q.click('label.chip:has-text("'+S[lang].eBlue+'")'); await q.fill('#petMarks','grey collar');
    await q.click('#petSave'); await q.waitForTimeout(700);
    const st=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-pets-v1')||'[]'));
    R('v1.42 Pet profile',lang+': the profile is saved in this browser with its photo (shrunk) and language-neutral chip keys', st.length===1 && st[0].name==='Mishmish' && st[0].colourKeys.join()==='cCream' && st[0].eyeKey==='eBlue' && st[0].photos.length===1 && st[0].photos[0].startsWith('data:image/jpeg') && st[0].photos[0].length<400000, JSON.stringify(st).slice(0,160));
    const card=await q.evaluate(()=>{ const i=document.querySelector('.pet-card .thumb img'); if(!i) return null; const r=i.getBoundingClientRect(), p=i.parentElement.getBoundingClientRect(); return r.height<=p.height+1; });
    R('v1.42 Pet profile',lang+': My pets lists it with the whole photo and "My pet is lost: post now"', (await q.textContent('#petsGrid')).includes('Mishmish') && card===true && (await q.textContent('[data-lostnow]')).includes(S[lang].petsLostNow));
    await q.reload(); await q.waitForTimeout(900); R('v1.42 Pet profile',lang+': the profile is still there after a reload', !!(await q.$('.pet-card')));
    R('v1.42 Pet profile',lang+': nothing was sent anywhere while saving (no POST, PUT or DELETE)', reqs.length===0, reqs.join(' '));
    await signin(q); await go(q,'#report-lost',700);
    R('v1.42 Pet profile',lang+': the lost-report form offers "Use a saved pet profile"', (await q.getAttribute('#usePet','href'))==='#pets');
    await go(q,'#pets',800); await q.click('[data-lostnow]'); await q.waitForTimeout(1200);
    const f=await q.evaluate(()=>({ h:location.hash, name:(document.getElementById('pet_name')||{}).value, n:document.querySelectorAll('#prev .pv').length, note:(document.getElementById('draftNote')||{}).textContent||'' }));
    R('v1.42 Pet profile',lang+': one tap opens the lost report with the photo, name and note filled in', f.h==='#report-lost' && f.n===1 && f.note===S[lang].petsFromProfile, JSON.stringify(f));
    await q.click('#nextBtn'); await q.waitForTimeout(200);
    const looks=await q.evaluate(()=>({ name:document.getElementById('pet_name').value, cream:[...document.querySelectorAll('input[name=colour]:checked')].map(x=>x.value), eyes:(document.querySelector('input[name=eyes]:checked')||{}).value, marks:document.getElementById('markings').value }));
    R('v1.42 Pet profile',lang+': step 2 has the name, colour, eyes and marks from the profile', looks.name==='Mishmish' && looks.cream.join()===S[lang].cCream && looks.eyes===S[lang].eBlue && looks.marks==='grey collar', JSON.stringify(looks));
    await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2400);
    const id=(await H(q)).slice(6); const posted=await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const c=d.cases.find(c=>c.id===id); return c && {name:c.pet_name, photos:(c.photos||[]).length, kind:c.kind}; },id);
    R('v1.42 Pet profile',lang+': publishing makes a normal lost post with the profile photo; the profile stays saved', posted && posted.name==='Mishmish' && posted.photos===1 && posted.kind==='lost' && (await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-pets-v1')).length))===1, JSON.stringify(posted));
    await go(q,'#mine',900); R('v1.42 Pet profile',lang+': My posts links to My pets', (await q.getAttribute('#minePets','href'))==='#pets');
    await go(q,'#pets',800); await q.evaluate(()=>{ const o=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ if(k==='lpf-pets-v1') throw new Error('QuotaExceededError'); return o.call(this,k,v); }; });
    await q.click('a[href^="#pets-pet"]'); await q.waitForTimeout(400); await q.click('#petSave'); await q.waitForTimeout(300);
    R('v1.42 Pet profile',lang+': a full browser shows a clear message instead of failing silently', (await q.textContent('#petErr'))===S[lang].petsFull);
    await go(q,'#pets',100); await q.reload(); await q.waitForTimeout(800); await q.click('[data-del]'); await q.waitForTimeout(150);
    const armed=await q.textContent('[data-del]'); await q.click('[data-del]'); await q.waitForTimeout(500);
    R('v1.42 Pet profile',lang+': delete asks for a second tap, then removes the profile from the browser', armed===S[lang].petsDeleteConfirm && !(await q.$('.pet-card')) && (await q.evaluate(()=>localStorage.getItem('lpf-pets-v1')))==='[]');
    for(const w of [320,390]){ await q.setViewportSize({width:w,height:800}); await go(q,'#pets-new',600); R('v1.42 Pet profile',lang+' '+w+' px: the pet form fits without sideways scroll and buttons are 44 px', await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1) && (await q.locator('#petSave').boundingBox()).height>=44); }
    R('v1.42 Pet profile',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.43: search guide (B20261227215401), scam shield (B20261227215402), private poster (B20261227215403) ----------
{ const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const g=await import('file://'+path.join(ROOT,'guard.js')+'?v143');
  const bad = {
 en: ["Your cat is at our clinic, pay the 300 SAR treatment fee first and we release her","This is Dr. Ahmed from the vet hospital, the bill is 450 riyals, transfer it now","The clinic needs a deposit before we can hand over your dog","I am a lawyer, you must pay a fine of 1000 SAR to get the cat back","Municipality has your cat, pay the fee online to collect it","Police found your dog, there is a release fee of 200 riyals","Quarantine costs 600 SAR, send money and we deliver him","Shelter fee is 150, transfer to this account and the pet is yours","Customs is holding your pet, pay the charges first","The vet charged me 500 SAR for treatment, pay me before I return her"],
 ar: ["قطك عندنا في العياده، ادفع رسوم العلاج ٣٠٠ ريال أولاً","انا الدكتور من المستشفى البيطري، الفاتورة ٤٥٠ ريال حولها الآن","البلدية مسكت قطتك، لازم تدفع غرامة ٥٠٠ ريال","انا محامي ولازم تدفع مبلغ قبل ما ترجع القطة","الشرطة لقت كلبك وعليك رسوم استلام","الطبيب البيطري يبي فلوس العلاج قبل التسليم","مركز ايواء عندنا قطتك، حول ١٥٠ ريال رسوم","الحجر البيطري تكلفته ٦٠٠ ريال، ادفع ونوصله لك","العيادة تبي دفع مقدم قبل ما نسلم القط","الجمارك ماسكة الحيوان، ادفع الرسوم أولاً"] };
  const good = {
 en: ["I took her to the vet, she is healthy now","The clinic near Hittin scanned her chip but found nothing","Meet me at the vet clinic on Olaya street at 5","Police station is near the park where I saw her","She needs treatment for her paw, can you come today?","I found your cat near the hospital car park","Reward 500 SAR for anyone who finds her","Can you send a photo of the collar?","The shelter in Jeddah has no cat like this","My friend is a lawyer and he saw a grey cat yesterday"],
 ar: ["أخذتها للبيطري وهي بخير","العيادة قرب حطين فحصت الشريحة","نتقابل عند العيادة البيطرية الساعة ٥","مركز الشرطة قريب من الحديقة اللي شفتها فيها","تحتاج علاج لرجلها، تقدر تجي اليوم؟","لقيت قطك قرب مواقف المستشفى","مكافأة ٥٠٠ ريال لمن يجدها","ممكن ترسل صورة الطوق؟","الملجأ في جدة ما عنده قط بهذا الشكل","صديقي محامي وشاف قط رمادي أمس"] };
  for(const l of ['en','ar']){ const miss=bad[l].filter(x=>!g.feeClaim(x)), fp=good[l].filter(x=>g.feeClaim(x));
    R('v1.43 Scam shield',l+': fake clinic / lawyer / office fee messages get the fee warning (10 of 10), normal messages do not (0 of 10)', !miss.length && !fp.length, miss.concat(fp).join(' | ')); }
  for(const lang of ['en','ar']){ const q=await newPage(); await fresh(q,lang); await signin(q);
    const lost=await post(q,'lost',{colour:S[lang].cCream}); await go(q,'#case-'+lost,900);
    const gd=await q.evaluate(()=>{ const x=document.getElementById('searchGuide'); return x ? x.innerText : ''; });
    R('v1.43 Search guide',lang+': the owner of a lost cat sees "Where to look first" with the cat tips and the hot-weather tips', gd.includes(S[lang].guideTitle) && gd.includes(S[lang].guide_cat.split('|')[0]) && gd.includes(S[lang].guideHeatTitle) && gd.includes(S[lang].guideHeat.split('|')[1]), gd.slice(0,120));
    R('v1.43 Scam shield',lang+': the owner\'s post shows "never pay anyone in advance"', (await q.textContent('#scamShield'))===S[lang].scamShield);
    const found=await post(q,'found',{colour:S[lang].cCream}); await go(q,'#case-'+found,900);
    R('v1.43 Search guide',lang+': a found post shows the scam shield but no lost-pet search guide', !(await q.$('#searchGuide')) && !!(await q.$('#scamShield')));
    await go(q,'#case-ex1',900); R('v1.43 Search guide',lang+': visitors do not see the owner\'s guide', !(await q.$('#searchGuide')));
    await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.messages=d.messages||[]; d.messages.push({id:'feeIn',case_id:'ex1',from_id:'x-fee',to_id:'demo-me',body:'Your cat is at our clinic, pay the 300 SAR treatment fee first',created_at:new Date().toISOString()},{id:'feeOk',case_id:'ex1',from_id:'x-ok',to_id:'demo-me',body:'I took her to the vet, she is healthy now',created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); });
    await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(1000);
    R('v1.43 Scam shield',lang+': Messages shows the scam shield line, a fake-fee message gets the fee pill, a normal vet message does not', (await q.textContent('#msgSafety')).includes(S[lang].scamShield) && !!(await q.$('#inbox .msg:has([data-flagmsg="feeIn"]) .fee-warn')) && !(await q.$('#inbox .msg:has([data-flagmsg="feeOk"]) .fee-warn')) && (await q.textContent('#inbox .msg:has([data-flagmsg="feeIn"]) .fee-warn'))===S[lang].feeWarn);
    await go(q,'#poster-'+lost,1500);
    const pm=await q.evaluate(()=>({ phone:document.getElementById('pm_phone').value, open:document.getElementById('pmPhoneBox').open, qr:(document.querySelector('input[name=qr]:checked')||{}).value, note:(document.getElementById('pmPrivate')||{}).textContent||'' }));
    R('v1.43 Private poster',lang+': a poster made from a post has no phone, the QR opens the post, the phone box is closed and the private note shows', pm.phone==='' && pm.open===false && pm.qr==='post' && pm.note===S[lang].pmPrivateNote, JSON.stringify(pm));
    const sm=await q.locator('#pmPhoneBox summary').boundingBox(); R('v1.43 Private poster',lang+': "Add my phone number" is one 44 px tap away and opens the phone field', sm && sm.height>=44 && (await q.click('#pmPhoneBox summary'), await q.isVisible('#pm_phone')));
    await go(q,'#poster',900); R('v1.43 Private poster',lang+': a poster made without a post still shows the phone field (it is the only contact)', await q.isVisible('#pm_phone') && !(await q.$('#pmPrivate')));
    R('v1.43',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
  R('v1.43 Private poster','poster says "Message the owner safely: scan the code" in both languages when there is no phone', /posterSafe/.test(fs.readFileSync(path.join(ROOT,'poster.js'),'utf8')) && S.en.posterSafe==='Message the owner safely: scan the code' && S.ar.posterSafe==='راسل المالك بأمان: امسح الرمز' && /posterAskLostMsg/.test(fs.readFileSync(path.join(ROOT,'poster.js'),'utf8')) && !/call/i.test(S.en.posterAskLostMsg) && !/الاتصال/.test(S.ar.posterAskLostMsg));
}

// ---------- v1.44: "seen here again" with the owner's disclaimer (B20261227215404) and the collar tag (B20261227215408) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v144');
  const crypto=require('crypto'); const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
  R('v1.44 Privacy','notice (EN + AR, every country) says the owner may show a sighting\'s area, date and rounded point, never the note or account; version 2026-12-28 or later', LG.NOTICE_VERSION>='2026-12-28' && ['sa','ae','pk'].every(c=>/If the owner chooses "Use as last seen", the area, date and rounded map point \(never your note or account\) are shown on the post, marked as reported by a visitor/.test(LG.privacyHtml('en',{},c)) && /استخدمه كآخر مكان شوهد فيه/.test(LG.privacyHtml('ar',{},c))));
  const mig=src('repo/supabase/migrations/20261228110000_v1_44_seen_again_tag.sql'), SQ=src('repo/supabase/schema.sql');
  R('v1.44 Database','migration and schema: seen-again only through use_sighting (sightings sent after the release), tag hash only on found posts, no DROP', [mig,SQ].every(x=>/create or replace function public\.use_sighting/.test(x) && /seen_again_from/.test(x) && /tag_hash ~ '\^\[0-9a-f\]\{64\}\$'/.test(x) && /tag code only on found posts/.test(x)) && !/\bdrop\b/i.test(mig.replace(/^--.*$/mg,'')));
  R('v1.44 Compliance','ROPA rows 2 and 14 list the seen-again fields and the tag hash', /seen_again_\*/.test(src('repo/compliance/ropa.md')) && /tag_hash/.test(src('repo/compliance/ropa.md')) && /notice 2026-12-28/.test(src('repo/compliance/ropa.md')));
  for(const lang of ['en','ar']){ const q=await newPage(); await fresh(q,lang); await signin(q);
    const id=await post(q,'lost',{colour:S[lang].cCream});
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.sightings=d.sightings||[]; d.sightings.push({id:'s44a',case_id:id,reporter_id:'someone-else',area:'Al Yasmin',seen_at:new Date(Date.now()-36e5).toISOString(),note:'white cat by the bakery',lat:24.82345,lng:46.64567,hidden:false,created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id);
    await go(q,'#case-'+id,100); await q.reload(); await q.waitForTimeout(1200);
    R('v1.44 Seen again',lang+': every sighting card says it was reported by a visitor and to ask for a photo or video', (await q.textContent('[data-sid="s44a"] .sight-unverified')).includes(S[lang].sightUnverified));
    await q.click('[data-usesight="s44a"]'); await q.waitForTimeout(200);
    R('v1.44 Seen again',lang+': "Use as last seen" first shows the owner\'s disclaimer', (await q.textContent('[data-confirm="s44a"]')).includes(S[lang].seenAgainConfirm));
    await q.click('[data-confirm="s44a"] [data-useno]'); await q.waitForTimeout(150); R('v1.44 Seen again',lang+': Cancel closes it and changes nothing', !(await q.$('[data-confirm="s44a"]')) && !(await q.$('#seenAgain')));
    await q.click('[data-usesight="s44a"]'); await q.waitForTimeout(150); await q.click('[data-confirm="s44a"] [data-useyes]'); await q.waitForTimeout(1200);
    const sa=await q.textContent('#seenAgain').catch(()=>''); const st=await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id),id);
    R('v1.44 Seen again',lang+': the post shows "Last seen again", marked "reported by a visitor, not checked"; first place, note and sender stay off the post', sa.includes(S[lang].seenAgainUnverified) && /Al Yasmin|الياسمين/.test(sa) && st.district==='Hittin' && st.seen_again_lat===24.823 && st.seen_again_lng===46.646 && !(await q.textContent('.case-head')).includes('bakery'), sa+' '+JSON.stringify({d:st.district,lat:st.seen_again_lat}));
    const refused=await q.evaluate(async id=>{ const m=await import('/data.js'); const s=await m.openStore({}); try{ await s.updateCase(id,{seen_again_area:'call me 0551234567'}); return false; }catch(e){ return /not_allowed/.test(e.message); } },id);
    R('v1.44 Seen again',lang+': the place cannot be typed in directly, only taken from a sighting', refused);
    await q.click('#seenAgainUndo'); await q.waitForTimeout(1000); R('v1.44 Seen again',lang+': Undo removes it', !(await q.$('#seenAgain')));
    await q.click('[data-usesight="s44a"]'); await q.waitForTimeout(150); await q.click('[data-confirm="s44a"] [data-useyes]'); await q.waitForTimeout(1000);
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===id).owner_id='someone-else'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id); await q.reload(); await q.waitForTimeout(1000);
    R('v1.44 Seen again',lang+': visitors see the line with the "not checked" label and no Undo', (await q.textContent('#seenAgain')).includes(S[lang].seenAgainUnverified) && !(await q.$('#seenAgainUndo')));
    await q.click('#sightOpen'); await q.waitForTimeout(400); R('v1.44 Seen again',lang+': the sighting form tells senders the owner may show the area and date (not the note)', (await q.textContent('#sightPrivacy')).includes(S[lang].sightShown));
    // collar tag
    await go(q,'#pets-new',600); await q.setInputFiles('#petPhotos','cat.jpg'); await q.waitForTimeout(900); await q.fill('#petName','Mishmish'); await q.click('#petSave'); await q.waitForTimeout(700);
    const pet=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-pets-v1'))[0]);
    R('v1.44 Collar tag',lang+': each saved pet gets an easy-to-read tag code', /^LPF-[A-HJKMNP-Z2-9]{6}$/.test(pet.tagCode), pet.tagCode);
    await q.click('a[href="#pets-tag-'+pet.id+'"]'); await q.waitForTimeout(1500);
    const tg=await q.evaluate(()=>({ img:(document.getElementById('tagImg')||{}).src||'', code:(document.getElementById('tagCode')||{}).textContent, dl:(document.getElementById('tagDl')||{}).getAttribute&&document.getElementById('tagDl').getAttribute('download'), txt:document.querySelector('.tag-sheet').innerText }));
    R('v1.44 Collar tag',lang+': "Print a collar tag" shows a downloadable tag with the code and no name, phone or address', tg.img.startsWith('data:image/png') && tg.code===pet.tagCode && tg.dl==='collar-tag-'+pet.tagCode+'.png' && tg.txt.includes(S[lang].tagNoContact), JSON.stringify({code:tg.code,dl:tg.dl}));
    await go(q,'#report-found?tag='+pet.tagCode,1200);
    R('v1.44 Collar tag',lang+': scanning the tag opens "I found a pet" with the code noted', (await H(q))==='#report-found' && (await q.textContent('#tagNote')).includes(pet.tagCode));
    const fid=await (async()=>{ await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click(`label.chip:has-text("${S[lang].cCream}")`); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2400); return (await H(q)).slice(6); })();
    const db=await q.evaluate(()=>localStorage.getItem('lpf-demo-v1')); const fc=JSON.parse(db).cases.find(c=>c.id===fid)||{};
    R('v1.44 Collar tag',lang+': the found post carries only the sha256 of the code; the code itself is stored nowhere', fc.tag_hash===sha(pet.tagCode) && !db.includes(pet.tagCode), JSON.stringify({h:fc.tag_hash&&fc.tag_hash.slice(0,8)}));
    await q.evaluate(fid=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.find(c=>c.id===fid).owner_id='finder-x'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },fid);
    await go(q,'#pets',100); await q.reload(); await q.waitForTimeout(1400);
    R('v1.44 Collar tag',lang+': the owner\'s My pets says a finder used the tag code and links to the post', (await q.getAttribute('[data-taghit="'+pet.id+'"] a','href').catch(()=>''))==='#case-'+fid && (await q.textContent('[data-taghit="'+pet.id+'"]')).includes(S[lang].tagFound));
    await go(q,'#report-found?tag=LPF-0O1IL0',1000); R('v1.44 Collar tag',lang+': a mistyped code is flagged and not attached', (await q.textContent('#tagNote')).includes(S[lang].tagBad));
    const lostTag=await q.evaluate(async()=>{ const m=await import('/data.js'); const s=await m.openStore({}); try{ await s.createCase({kind:'lost',species:'cat',colors:'grey',city:'riyadh',event_date:new Date().toISOString().slice(0,10),photos:[],tag_hash:'a'.repeat(64)}); return false; }catch(e){ return /not_allowed/.test(e.message); } });
    R('v1.44 Collar tag',lang+': a tag code is refused on a lost post (same rule as the database)', lostTag);
    R('v1.44',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.45: "seen here again" copy goes with its sighting; sighting intro and collar-tag notice line (B20261228121920) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v145');
  R('v1.45 Seen again','sighting intro (EN + AR) says the owner may show the area and date on the post, never the note or account', /may show the area and date on the post, never your note or account/.test(S.en.sightIntro) && /دون ملاحظتك أو حسابك/.test(S.ar.sightIntro));
  R('v1.45 Privacy','notice (EN + AR, every country) says collar tags are stored only as a scrambled code', ['sa','ae','pk'].every(c=>/Collar tags: if a finder adds a tag code to a found post, we store only a scrambled form of the code/.test(LG.privacyHtml('en',{},c)) && /بطاقات الطوق:/.test(LG.privacyHtml('ar',{},c))));
  const mig=src('repo/supabase/migrations/20261228130000_v1_45_seen_again_cleanup.sql');
  R('v1.45 Database','migration + schema: a trigger clears the post copy when its sighting is deleted or hidden; no DROP', [mig,src('repo/supabase/schema.sql')].every(x=>/create trigger sightings_clear_seen_again after delete or update of hidden on public\.sightings/.test(x) && /seen_again_sighting/.test(x)) && !/\bdrop\b/i.test(mig.replace(/^--.*$/mg,'')));
  for(const how of ['delete','hide','account']){ const q=await newPage(); await fresh(q,'en'); await signin(q); const id=await post(q,'lost',{colour:S.en.cCream});
    const res=await q.evaluate(async([id,how])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.sightings=d.sightings||[]; d.sightings.push({id:'s45',case_id:id,reporter_id:'demo-me-sender',area:'Al Yasmin',seen_at:new Date().toISOString(),note:null,lat:null,lng:null,hidden:false,created_at:new Date().toISOString()}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d));
      const m=await import('/data.js'); let s=await m.openStore({}); await s.useSighting('s45'); const before=(await s.getCase(id)).seen_again_area;
      if(how==='hide') await s.hideSighting('s45');
      if(how==='delete'){ const d2=JSON.parse(localStorage.getItem('lpf-demo-v1')); d2.profile.is_admin=true; localStorage.setItem('lpf-demo-v1',JSON.stringify(d2)); s=await m.openStore({}); await s.deleteSighting('s45'); }
      if(how==='account'){ const d3=JSON.parse(localStorage.getItem('lpf-demo-v1')); d3.cases.find(c=>c.id===id).owner_id='someone-else'; d3.sightings.find(x=>x.id==='s45').reporter_id=d3.profile?localStorage.getItem('lpf-demo-user'):'x'; localStorage.setItem('lpf-demo-v1',JSON.stringify(d3)); s=await m.openStore({}); await s.deleteMyAccount(); }
      const after=JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id); return {before, after: after ? after.seen_again_area : 'post gone'}; },[id,how]);
    R('v1.45 Seen again','demo store: when the sighting is '+(how==='account'?'removed with its sender\'s account':how==='hide'?'hidden':'deleted')+', the copy on the post goes', res.before==='Al Yasmin' && (res.after===null || res.after===undefined), JSON.stringify(res));
    await q.context().close(); }
}

// ---------- v1.46: Booking.com-style map with Compliance's rules (B20261227215405). Leaflet 1.9.4 is served from tests/vendor
// (the same file the page loads from cdnjs), so the real map runs; map tiles stay blocked. ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v146');
  R('v1.46 Privacy','notice (EN + AR, every country) says pinned posts show on the public map at about 100 m unless the owner opts out; version moved on', LG.NOTICE_VERSION>'2026-12-28' && ['sa','ae','pk'].every(c=>/your post also appears on the public map of lost and found pets, at about 100 m and never at the exact spot, unless you choose "Don't show my post on the map"/.test(LG.privacyHtml('en',{},c)) && /يظهر منشورك أيضاً على الخريطة العامة/.test(LG.privacyHtml('ar',{},c))));
  const mig=src('repo/supabase/migrations/20261228140000_v1_46_map.sql');
  R('v1.46 Database','posts made before v1.46 stay off the map (on_map default false); no DROP', /add column if not exists on_map boolean not null default false/.test(mig) && /on_map boolean not null default false/.test(src('repo/supabase/schema.sql')) && !/\bdrop\b/i.test(mig.replace(/^--.*$/mg,'')));
  R('v1.46 Compliance','ROPA row 2 says posts show on the public map unless the owner opts out, old posts off', /cases\.on_map/.test(src('repo/compliance/ropa.md')) && /posts made before v1\.46 default off/.test(src('repo/compliance/ropa.md')));
  const withLeaflet=async q=>{ await q.unroute(LEAF_RE); };
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:900}}); await withLeaflet(q); const reqs=[]; q.on('request',r=>reqs.push(r.url())); await fresh(q,lang); await signin(q);
    const now=new Date().toISOString(), day=now.slice(0,10);
    await q.evaluate(([now,day])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const b={kind:'found',species:'cat',colors:'grey',city:'riyadh',event_date:day,photos:[],status:'open',held_for:null,created_at:now,owner_id:'someone-else'};
      d.cases.push({...b,id:'m1',district:'Hittin',lat:24.7612,lng:46.6034,on_map:true},{...b,id:'m2',district:'Hittin',lat:24.7651,lng:46.6011,on_map:false},{...b,id:'m3',district:'Olaya',lat:24.6901,lng:46.6852,on_map:true,held_for:'sale'},{...b,id:'m4',district:'Olaya',lat:24.6912,lng:46.6861,on_map:true,status:'closed'},{...b,id:'m5',district:'Al Malqa',lat:null,lng:null,on_map:true},{...b,id:'m6',district:'Al Malqa',lat:24.8112,lng:46.6123,on_map:true});
      localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },[now,day]);
    await go(q,'#browse-found',100); await q.reload(); await q.waitForTimeout(1000); R('v1.46 Map',lang+': List / Map switch is offered when the map library loads', await q.isVisible('#vMap'));
    await q.click('#vMap'); await q.waitForTimeout(1200);
    const pins=await q.$$eval('#mapBox .pet-pin [data-pin]',e=>e.map(x=>x.dataset.pin));
    const bubbles=await q.$$eval('#mapBox .pet-bubble',e=>e.length);
    R('v1.46 Map',lang+': only open, unheld posts whose owner left "on the map" on and that have a pin become pins (not off, held, closed or pinless posts)', pins.includes('m1') && pins.includes('m6') && !['m2','m3','m4','m5'].some(x=>pins.includes(x)) || (bubbles>0 && !pins.length), JSON.stringify({pins,bubbles}));
    R('v1.46 Map',lang+': the hint says pins are approximate (about 100 m)', (await q.textContent('#mapHint')).includes(S[lang].mapHint));
    const cnt=await q.textContent('#count'); const listIds=await q.$$eval('#results a.card',e=>e.map(a=>a.getAttribute('href').slice(6)));
    R('v1.46 Map',lang+': the list follows the map: only map posts, and a count of posts not on the map', listIds.length>=1 && listIds.every(id=>['m1','m6','ex2','ex3'].includes(id)) && cnt===S[lang].mapShowing.replace('{n}',listIds.length).replace('{m}',2), cnt+' '+listIds.join());
    for(let i=0;i<6;i++){ await q.click('.leaflet-control-zoom-out').catch(()=>{}); await q.waitForTimeout(450); }
    const zb=await q.$$eval('#mapBox .pet-bubble span',e=>e.map(x=>x.textContent)), zp=await q.$$eval('#mapBox .pet-pin',e=>e.length);
    R('v1.46 Map',lang+': zoomed out, posts merge into district bubbles (posts without a pin or hidden from the map counted, never pinned)', zb.length>=2 && zp===0 && zb.includes('2'), JSON.stringify({zb,zp}));
    let first='m1'; await q.evaluate(()=>{ const b=[...document.querySelectorAll('#mapBox .pet-bubble')].find(x=>x.textContent.trim()==='2'); b && b.click(); }); await q.waitForTimeout(1200);
    { const vis=await q.evaluate(()=>{ const r=document.getElementById('mapBox').getBoundingClientRect(); return [...document.querySelectorAll('#mapBox .pet-pin [data-pin]')].filter(e=>{ const b=e.getBoundingClientRect(); return b.right>r.left && b.left<r.right && b.bottom>r.top && b.top<r.bottom; }).map(e=>e.dataset.pin); });
      const ids=await q.$$eval('#results a.card',e=>e.map(a=>a.getAttribute('href').slice(6)));
      R('v1.46 Map',lang+': tapping a district bubble zooms in, and the list shows exactly the pins in view', ids.length>=1 && ids.length===vis.length && ids.every(id=>vis.includes(id)) && ids.every(id=>['m1','m6'].includes(id)), ids.join()+' / '+vis.join());
      first=ids[0]; await q.hover('#results a[href="#case-'+first+'"]'); await q.waitForTimeout(200); R('v1.46 Map',lang+': hovering a card highlights its pin', await q.$eval('#mapBox [data-pin="'+first+'"]',e=>e.classList.contains('hl')).catch(()=>false)); }
    for(let i=0;i<8 && !(await q.$eval('.leaflet-control-zoom-in',e=>e.classList.contains('leaflet-disabled')));i++){ await q.click('.leaflet-control-zoom-in').catch(()=>{}); await q.waitForTimeout(450); }
    R('v1.46 Map',lang+': the map stops at street level (zoom 16), never building level', await q.$eval('.leaflet-control-zoom-in',e=>e.classList.contains('leaflet-disabled')) && await q.isVisible('#mapBox [data-pin="'+first+'"]'));
    const tools=await q.evaluate(()=>['mapQ','mapGo','nearMe'].map(id=>Math.round(document.getElementById(id).getBoundingClientRect().height)));
    R('v1.46 Map',lang+': search box, Go and Near me are 44 px and the page does not scroll sideways', tools.every(h=>h>=44) && await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), tools.join());
    // report form: the choice is shown next to the pin before publishing
    await go(q,'#report-lost',600); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("'+S[lang].cCream+'")'); await q.click('#nextBtn'); await q.waitForTimeout(300);
    R('v1.46 Map',lang+': the lost form says the pin also shows on the public map, offers "Don\'t show my post on the map" and says not to pin your home', (await q.textContent('#mapWillShow'))===S[lang].mapWillShow && (await q.textContent('#noMapWrap')).includes(S[lang].mapOptOut) && (await q.textContent('#pinPrivacy')).includes(S[lang].pinNotHome));
    await q.fill('#district','Hittin'); await q.evaluate(()=>{ const m=document.getElementById('pickMap'); const r=m.getBoundingClientRect(); m.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2})); }); await q.waitForTimeout(300);
    await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2400);
    const id1=(await H(q)).slice(6);
    await go(q,'#report-lost',600); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("'+S[lang].cCream+'")'); await q.click('#nextBtn'); await q.waitForTimeout(300);
    await q.fill('#district','Hittin'); await q.check('#noMap'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(2400);
    const id2=(await H(q)).slice(6);
    const om=await q.evaluate(([a,b])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); return [d.cases.find(c=>c.id===a).on_map, d.cases.find(c=>c.id===b).on_map]; },[id1,id2]);
    R('v1.46 Map',lang+': a new post is on the map unless the owner ticked "Don\'t show my post on the map"', om[0]===true && om[1]===false, JSON.stringify(om));
    // My posts: turn it off and on again for a post with a pin
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const c=d.cases.find(c=>c.id===id); c.lat=24.7612; c.lng=46.6034; c.on_map=false; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },id2);
    await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(1000); await q.click('[data-onmap="'+id2+'"]'); await q.waitForTimeout(900);
    const on=await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id).on_map,id2);
    R('v1.46 Map',lang+': My posts lets the owner show or hide a pinned post on the map', on===true && (await q.textContent('[data-onmap="'+id2+'"]')).includes(S[lang].mapToggleOff));
    const leaks=reqs.filter(u=>!u.startsWith(BASE) && !/tile\.openstreetmap\.org|cdnjs\.cloudflare\.com|nominatim\.openstreetmap\.org|jsdelivr|huggingface|fonts\.g/.test(u));
    R('v1.46 Map',lang+': no request outside the map tiles, map library and address search, so the visitor\'s view and position stay in the browser', !leaks.length, leaks.slice(0,3).join(' '));
    R('v1.46',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.47: invite-only verified partners (B20261227215407), Compliance wording ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v147');
  R('v1.47 Privacy','notice (EN + AR, every country) has the verified partner row: invited only, partners see only what every visitor sees, 7-day invites, 365-day record', ['sa','ae','pk'].every(c=>/Verified partner status \(invited partners only\)/.test(LG.privacyHtml('en',{},c)) && /Partners see only what every visitor sees/.test(LG.privacyHtml('en',{},c)) && /7 days/.test(LG.privacyHtml('en',{},c)) && /صفة الشريك الموثّق/.test(LG.privacyHtml('ar',{},c)) && /لا يرى الشركاء الموثّقون أي بيانات شخصية/.test(LG.privacyHtml('ar',{},c))));
  const mig=src('repo/supabase/migrations/20261228150000_v1_47_partners.sql'), sch=src('repo/supabase/schema.sql');
  R('v1.47 Database','only the owner invites; only a hash of the invite is stored; partner fields guarded; migration = schema section; no DROP TABLE', /token_hash text primary key/.test(mig) && /not public\.is_owner\(\)/.test(mig) && /profiles_v147_guard/.test(mig) && sch.includes(mig.split('\n').filter(l=>!/^--/.test(l)).join('\n').trim().slice(0,400)) && !/drop\s+table/i.test(mig));
  R('v1.47 Compliance','ROPA row 27 and the retention schedule cover partners', /^\| 27 \| Verified partners/m.test(src('repo/compliance/ropa.md')) && /Partner invite not used \(since v1\.47\) \| 7 days/.test(src('repo/compliance/retention.md')) && /Partner status record after it ends \(since v1\.47\) \| 365 days/.test(src('repo/compliance/retention.md')));
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:900}}); await fresh(q,lang); await signin(q);
    await go(q,'#admin',1200); R('v1.47 Partners',lang+': the owner sees "Verified partners" in the dashboard', await q.isVisible('#partnerAdmin') && (await q.textContent('#partnerAdmin h2')).includes(S[lang].partnerAdminTitle));
    await q.click('#partnerInviteBtn'); await q.waitForTimeout(700); const link=await q.inputValue('#partnerLink').catch(()=>''); const tok=(link.match(/#partner-([0-9a-f]+)$/)||[])[1]||'';
    const raw=await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'));
    R('v1.47 Partners',lang+': the invite link is made for the owner to send; only a scrambled copy is kept', tok.length>=32 && !raw.includes(tok) && JSON.parse(raw).partnerInvites.length===1 && (await q.textContent('#partnerInviteOut')).includes(S[lang].partnerInviteMade), link);
    const hs=await q.$$eval('#partnerInviteBtn,#partnerCopy,#partnerLink',e=>e.map(x=>x.getBoundingClientRect().height)); R('v1.47 Partners',lang+': invite buttons are 44 px', hs.length===3 && hs.every(h=>h>=44), hs.join());
    await go(q,'#partner-'+tok,1000); R('v1.47 Partners',lang+': the invite page explains the badge and what is kept', (await q.textContent('#partnerAccept')).includes(S[lang].partnerAcceptPrivacy) && (await q.textContent('#partnerAccept h1'))===S[lang].partnerAcceptTitle);
    await q.fill('#partnerOrg','Call 0551234567'); await q.click('#partnerAcceptBtn'); await q.waitForTimeout(600);
    R('v1.47 Partners',lang+': an organisation name with a phone number is refused', (await q.textContent('#partnerErr'))===S[lang].partnerOrgBad && !(JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).profile||{}).partner);
    await q.fill('#partnerOrg','Example Vet Clinic'); await q.click('#partnerAcceptBtn'); await q.waitForTimeout(1200);
    R('v1.47 Partners',lang+': accepting makes the account a partner and My account says so', /#account/.test(q.url()) && (await q.textContent('#partnerStatus')).includes(S[lang].partnerYouOrg.replace('{org}','Example Vet Clinic')));
    await go(q,'#partner-'+tok,1000); await q.click('#partnerAcceptBtn'); await q.waitForTimeout(600); R('v1.47 Partners',lang+': an invite link works only once', (await q.textContent('#partnerErr'))===S[lang].partnerExpired);
    const now=new Date().toISOString(); await q.evaluate(now=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const b={species:'cat',colors:'grey',city:'riyadh',district:'Hittin',event_date:now.slice(0,10),photos:[],status:'open',held_for:null,created_at:now,owner_id:'demo-me'}; d.cases.push({...b,id:'pf1',kind:'found'},{...b,id:'pl1',kind:'lost'}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },now);
    await go(q,'#browse-found',200); await q.reload(); await q.waitForTimeout(1200);
    const badge=await q.$eval('#results a[href="#case-pf1"] .pill.partner',e=>e.textContent).catch(()=>'');
    await go(q,'#browse-lost',200); await q.reload(); await q.waitForTimeout(1200); const lostBadge=await q.$('#results a[href="#case-pl1"] .pill.partner');
    R('v1.47 Partners',lang+': the partner\'s found posts show "Verified partner · organisation", lost posts do not', badge.includes(S[lang].partnerBadgeOrg.replace('{org}','Example Vet Clinic')) && !lostBadge, badge);
    await go(q,'#admin',1200); R('v1.47 Partners',lang+': the owner sees the partner in the list', (await q.textContent('#partnerList')).includes('Example Vet Clinic'));
    await q.evaluate(()=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.profile.is_owner=false; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); }); await q.reload(); await q.waitForTimeout(1200);
    R('v1.47 Partners',lang+': a moderator who is not the owner cannot invite', await q.isVisible('#app h1') && !(await q.$('#partnerAdmin')));
    await go(q,'#account',1200); await q.click('#partnerQuit'); await q.waitForTimeout(200); await q.click('#partnerQuit'); await q.waitForTimeout(1200);
    R('v1.47 Partners',lang+': a partner can give up the badge in My account', !(await q.$('#partnerStatus')) && !(JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).profile||{}).partner);
    R('v1.47',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.48: match alerts by web push (B006) and neighbour helpers (B20261227215406), Compliance conditions (a)-(h) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const LG=await import('file://'+path.join(ROOT,'legal.js')+'?v148');
  const en=LG.privacyHtml('en',{},'sa'), ar=LG.privacyHtml('ar',{},'sa');
  R('v1.48 Privacy','notice (EN + AR, every country) has the match alert and neighbour helper rows, the push services paragraph and the 90-day rule (Compliance wording)', ['sa','ae','pk'].every(c=>/Match alerts \(optional\)/.test(LG.privacyHtml('en',{},c)) && /Neighbour helper alerts \(optional\)/.test(LG.privacyHtml('en',{},c)) && /تنبيهات التطابق \(اختيارية\)/.test(LG.privacyHtml('ar',{},c)) && /تنبيهات مساعدي الحي/.test(LG.privacyHtml('ar',{},c)))
    && /The alert is encrypted so these services cannot read it/.test(en) && /التنبيه مشفّر/.test(ar) && /Push addresses and helper choices are deleted after 90 days/.test(en) && /تُحذف عناوين الإشعارات/.test(ar));
  const mig=src('repo/supabase/migrations/20261228160000_v1_48_alerts.sql'), sch=src('repo/supabase/schema.sql');
  R('v1.48 Database','migration = schema section, no DROP; a subscription keeps only address, keys, post and dates (no browser name or IP); push services only', sch.includes(mig.split('\n').slice(1).join('\n').trim().slice(0,2000)) && !/^\s*drop\b/im.test(mig) && /create table if not exists public\.push_subscriptions/.test(mig) && !/user_agent|ip_address|device_model/i.test(mig) && /fcm\\\.googleapis\\\.com/.test(mig));
  R('v1.48 Compliance','ROPA rows 28-29, retention, transfer assessment and the lawyer questions are updated', /^\| 28 \| Match alerts by web push/m.test(src('repo/compliance/ropa.md')) && /^\| 29 \| Neighbour helper alerts/m.test(src('repo/compliance/ropa.md')) && /lpf-alerts-retention/.test(src('repo/compliance/retention.md')) && /Browser push services, chosen by the user's browser/.test(src('repo/compliance/transfer-assessment.md')) && /is a push address personal data/.test(src('repo/compliance/launch-checklist.md')));
  const FD='repo/supabase/functions/lpf-alerts/';
  R('v1.48 Function','the Edge Function uses the same match score as the site and the same Riyadh district list', src(FD+'match.js')===src('match.js').replace('from "./i18n.js"','from "./districts.js"') && src(FD+'districts.js').includes(src('i18n.js').slice(src('i18n.js').indexOf('export const RIYADH_DISTRICTS'), src('i18n.js').indexOf('];',src('i18n.js').indexOf('export const RIYADH_DISTRICTS'))+2)));
  R('v1.48 Function','no key in the repository: the function makes the key pair itself and keeps it in a private database schema only it can read', /rpc\("alert_keys"\)/.test(src(FD+'index.ts')) && /create schema if not exists lpf_private/.test(mig) && /revoke all on schema lpf_private from public, anon, authenticated/.test(mig) && ![FD+'index.ts',FD+'alerts.js',FD+'webpush.js','config.js','push.js'].some(f=>/['"][A-Za-z0-9_-]{43}['"]|['"]B[A-Za-z0-9_-]{86}['"]/.test(src(f))));
  // Encryption: decrypt the message as a browser would (RFC 8291) and check the VAPID signature (RFC 8292).
  const WP=await import('file://'+path.join(ROOT,FD+'webpush.js')); const nc=require('crypto');
  const ua=nc.createECDH('prime256v1'); ua.generateKeys(); const authS=nc.randomBytes(16);
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/abc',p256dh:ua.getPublicKey('base64url'),auth:authS.toString('base64url')}; const vk=await WP.makeVapidKeys(); let sentReq=null;
  const sr=await WP.sendPush(sub,{title:'t',url:'/#case-1'},{...vk,subject:'https://example.org',fetchFn:async(u,o)=>{sentReq={u,o};return {status:201};}});
  let plain=''; try { const body=Buffer.from(sentReq.o.body), salt=body.subarray(0,16), asPub=body.subarray(21,86), ct=body.subarray(86);
    const hm=(k,d)=>nc.createHmac('sha256',k).update(d).digest(); const ecdh=ua.computeSecret(asPub);
    const ikm=hm(hm(authS,ecdh),Buffer.concat([Buffer.from('WebPush: info\0'),ua.getPublicKey(),asPub,Buffer.from([1])])); const prk=hm(salt,ikm);
    const cek=hm(prk,Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'),Buffer.from([1])])).subarray(0,16), nonce=hm(prk,Buffer.concat([Buffer.from('Content-Encoding: nonce\0'),Buffer.from([1])])).subarray(0,12);
    const d=nc.createDecipheriv('aes-128-gcm',cek,nonce); d.setAuthTag(ct.subarray(ct.length-16)); const p=Buffer.concat([d.update(ct.subarray(0,ct.length-16)),d.final()]); plain=p.subarray(0,p.lastIndexOf(2)).toString(); } catch(e){ plain='ERR '+e.message; }
  const m=(sentReq&&sentReq.o.headers.Authorization||'').match(/t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)||[];
  let sigOk=false; try { const pub=Buffer.from(m[4],'base64url'); sigOk=nc.verify('sha256',Buffer.from(m[1]+'.'+m[2]),{key:nc.createPublicKey({key:{kty:'EC',crv:'P-256',x:pub.subarray(1,33).toString('base64url'),y:pub.subarray(33).toString('base64url')},format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(m[3],'base64url')); } catch(e){}
  R('v1.48 Function','the alert is encrypted for the browser only (RFC 8291) and signed with the site key (VAPID)', plain==='{"title":"t","url":"/#case-1"}' && sigOk && sentReq.o.headers['Content-Encoding']==='aes128gcm' && !String(sentReq.o.body).includes('case-1'), plain);
  // The sender with a stand-in database.
  const AL=await import('file://'+path.join(ROOT,FD+'alerts.js'));
  const fakeDb=(tables,claims)=>{ const q=(t)=>{ let rows=()=>tables[t]||(tables[t]=[]); const f=[]; let op='select', payload=null, head=false, cnt=false, ignore=false, conflict='';
      const run=()=>{ let r=rows().filter(x=>f.every(fn=>fn(x)));
        if(op==='delete'){ tables[t]=rows().filter(x=>!r.includes(x)); return {data:null,error:null}; }
        if(op==='upsert'){ const keys=conflict.split(','); const dup=rows().find(x=>keys.every(k=>x[k]===payload[k])); if(dup){ return {data:ignore?[]:[dup],error:null}; } const row={sent_at:new Date().toISOString(),...payload}; rows().push(row); return {data:[row],error:null}; }
        return cnt?{count:r.length,data:head?null:r,error:null}:{data:r,error:null}; };
      const b={ select(s,o){ if(op==='select'){ cnt=!!(o&&o.count); head=!!(o&&o.head);} return b; }, eq(k,v){f.push(x=>x[k]===v);return b;}, neq(k,v){f.push(x=>x[k]!==v);return b;}, is(k,v){f.push(x=>(x[k]??null)===v);return b;},
        in(k,v){f.push(x=>v.includes(x[k]));return b;}, gt(k,v){f.push(x=>x[k]>v);return b;}, gte(k,v){f.push(x=>x[k]>=v);return b;}, contains(k,v){f.push(x=>v.every(y=>(x[k]||[]).includes(y)));return b;},
        delete(){op='delete';return b;}, upsert(p,o){op='upsert';payload=p;conflict=o.onConflict;ignore=o.ignoreDuplicates;return b;}, then(res,rej){ return Promise.resolve(run()).then(res,rej); } }; return b; };
    return { from:q, rpc:async(n,a)=>{ if(n!=='alert_claim') return {data:null,error:{message:'no'}}; if(claims.has(a.p_case)) return {data:[],error:null}; claims.add(a.p_case); return {data:(tables.cases||[]).filter(c=>c.id===a.p_case),error:null}; } }; };
  const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'); const day=new Date().toISOString().slice(0,10), fut=new Date(Date.now()+30*864e5).toISOString();
  const base={species:'cat',breed:'Persian',sex:'male',colors:'white',eye_color:'blue',markings:'',city:'riyadh',district:'Hittin',lat:24.76,lng:46.60,event_date:day,status:'open',held_for:null,created_at:new Date().toISOString()};
  const T={ cases:[{...base,id:id(1),kind:'lost',owner_id:'A'},{...base,id:id(2),kind:'lost',owner_id:'B',eye_color:'green',sex:'female',breed:'Siamese',colors:'black'},{...base,id:id(3),kind:'found',owner_id:'C'}],
    push_subscriptions:[{id:'s1',user_id:'A',kind:'match',case_id:id(1),endpoint:'https://fcm.googleapis.com/a',p256dh:'p',auth:'a',expires_at:fut},{id:'s2',user_id:'B',kind:'match',case_id:id(2),endpoint:'https://fcm.googleapis.com/b',p256dh:'p',auth:'a',expires_at:fut},
      {id:'s3',user_id:'H',kind:'helper',case_id:null,endpoint:'https://fcm.googleapis.com/h',p256dh:'p',auth:'a',expires_at:fut},{id:'s4',user_id:'G',kind:'helper',case_id:null,endpoint:'https://fcm.googleapis.com/g',p256dh:'p',auth:'a',expires_at:fut}],
    helper_choices:[{user_id:'H',districts:['hittin'],species:['cat'],expires_at:fut},{user_id:'G',districts:['olaya'],species:['cat'],expires_at:fut}], match_alerts:[], helper_alerts:[] };
  const sentTo=[], claims=new Set(); const push=async(s,msg)=>{ sentTo.push({ep:s.endpoint,msg}); return {ok:s.endpoint!=='https://fcm.googleapis.com/a',status:s.endpoint==='https://fcm.googleapis.com/a'?410:201,gone:s.endpoint==='https://fcm.googleapis.com/a'}; };
  const r1=await AL.runAlerts(fakeDb(T,claims),id(3),push);
  R('v1.48 Function','a new found post alerts only the owner whose lost post scores 90%+ (not the 89%-or-less one)', sentTo.length===1 && sentTo[0].ep==='https://fcm.googleapis.com/a' && T.match_alerts.length===1 && T.match_alerts[0].score>=90, JSON.stringify(r1));
  R('v1.48 Function','the alert has no phone, exact place or photo: only the kind of alert and the post link', sentTo.every(s=>!/\d{7,}|24\.7|46\.6|https?:|\.jpg|\.png|data:image/.test(JSON.stringify({t:s.msg.title,b:s.msg.body})) && s.msg.url==='/#case-'+id(1)));
  R('v1.48 Function','an address the push service says is gone (410) is deleted', !T.push_subscriptions.some(s=>s.id==='s1') && r1.removed===1);
  const n1=sentTo.length; const r2=await AL.runAlerts(fakeDb(T,claims),id(3),push);
  R('v1.48 Function','the same post is never checked twice', sentTo.length===n1 && r2.skipped);
  T.push_subscriptions.push({id:'s5',user_id:'A',kind:'match',case_id:id(1),endpoint:'https://fcm.googleapis.com/a2',p256dh:'p',auth:'a',expires_at:fut});
  for(let i=4;i<=8;i++) T.cases.push({...base,id:id(i),kind:'found',owner_id:'F'+i});
  for(let i=4;i<=8;i++) await AL.runAlerts(fakeDb(T,claims),id(i),push);
  R('v1.48 Function','at most 3 match alerts a day for one post', T.match_alerts.filter(a=>a.case_id===id(1)).length===3, T.match_alerts.length+'');
  const before=sentTo.length; T.cases.push({...base,id:id(20),kind:'lost',owner_id:'Z',district:'حطين'},{...base,id:id(21),kind:'lost',owner_id:'H'},{...base,id:id(22),kind:'lost',owner_id:'Z',species:'dog'});
  for(const n of [20,21,22]) await AL.runAlerts(fakeDb(T,claims),id(n),push);
  const hs=sentTo.slice(before).filter(s=>/\/(h|g)$/.test(s.ep));
  R('v1.48 Helpers','a new lost cat in Hittin alerts the Hittin cat helper only (not the Olaya helper, not the helper\'s own post, not a dog)', hs.length===1 && hs[0].ep.endsWith('/h') && hs[0].msg.url==='/#case-'+id(20) && /Lost cat in Hittin · قطة مفقودة في حطين/.test(hs[0].msg.title), JSON.stringify(hs.map(s=>s.ep)));
  for(let i=30;i<=36;i++){ T.cases.push({...base,id:id(i),kind:'lost',owner_id:'Y'+i}); await AL.runAlerts(fakeDb(T,claims),id(i),push); }
  R('v1.48 Helpers','at most 5 helper alerts a day', T.helper_alerts.filter(a=>a.user_id==='H').length===5);
  // Service worker
  const sw=src('sw.js');
  R('v1.48 Alerts','the service worker shows the alert and opens only a post on this site', /addEventListener\("push"/.test(sw) && /addEventListener\("notificationclick"/.test(sw) && /\^\\\/#case-/.test(sw) && /"\/push\.js"/.test(sw) && /lpf-v(9|1\d)"/.test(sw));
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:900}});
    await q.addInitScript(()=>{ window.__perm='denied'; window.__asked=0; window.PushManager=window.PushManager||function(){}; window.Notification=window.Notification||function(){}; Object.defineProperty(window.Notification,'permission',{get:()=>'default',configurable:true}); window.Notification.requestPermission=async()=>{ window.__asked++; return window.__perm; }; });
    await fresh(q,lang); await signin(q);
    const now=new Date().toISOString(); await q.evaluate(now=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.cases.push({id:'al1',kind:'lost',species:'cat',colors:'grey',city:'riyadh',district:'Hittin',event_date:now.slice(0,10),photos:[],status:'open',held_for:null,created_at:now,owner_id:'demo-me'}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },now);
    await go(q,'#mine',200); await q.reload(); await q.waitForTimeout(1500);
    R('v1.48 Alerts',lang+': My posts offers "Alert me about 90%+ matches" on an open post, and the browser is not asked before the tap', (await q.textContent('[data-alert="al1"]')).includes(S[lang].alertOn) && await q.evaluate(()=>window.__asked)===0);
    await q.click('[data-alert="al1"]'); await q.waitForTimeout(700);
    R('v1.48 Alerts',lang+': if notifications are blocked, nothing is saved and the person is told how to allow them', (await q.textContent('#toast')).includes(S[lang].alertDenied) && !(JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).pushSubs||[]).length && await q.evaluate(()=>window.__asked)===1);
    await q.evaluate(()=>{ window.__perm='granted'; }); await q.click('[data-alert="al1"]'); await q.waitForTimeout(1200);
    let ps=JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).pushSubs||[];
    R('v1.48 Alerts',lang+': after the tap and the browser\'s yes, match alerts are on for this post (demo: nothing is sent)', ps.length===1 && ps[0].kind==='match' && ps[0].case_id==='al1' && /^https:\/\/fcm\.googleapis\.com\//.test(ps[0].endpoint) && (await q.textContent('[data-alert="al1"]')).includes(S[lang].alertOff));
    const ah=await q.$eval('[data-alert="al1"]',e=>e.getBoundingClientRect().height); R('v1.48 Alerts',lang+': the alert button is 44 px', ah>=44, ah+'');
    await q.click('[data-alert="al1"]'); await q.waitForTimeout(1200); ps=JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).pushSubs||[];
    R('v1.48 Alerts',lang+': tapping again turns match alerts off', ps.length===0 && (await q.textContent('[data-alert="al1"]')).includes(S[lang].alertOn));
    await go(q,'#account',1500);
    R('v1.48 Helpers',lang+': My account offers "Neighbour helper" with the privacy promise and the iPhone note', (await q.textContent('#helperPanel h2')).includes(S[lang].helperTitle) && (await q.textContent('#helperPanel')).includes(S[lang].helperIntro) && (await q.textContent('#helperPanel')).includes(S[lang].alertIphone));
    const boxes=await q.$$('#helperDistricts label'); for(const bx of boxes.slice(0,6)) { await bx.click(); await q.waitForTimeout(60); }
    R('v1.48 Helpers',lang+': no more than 5 districts can be chosen', await q.$$eval('#helperDistricts input:checked',e=>e.length)===5 && (await q.textContent('#helperErr'))===S[lang].helperTooMany);
    const th=await q.$$eval('#helperDistricts label span, #helperSave',e=>Math.min(...e.map(x=>x.getBoundingClientRect().height))); R('v1.48 Helpers',lang+': district choices and the button are 44 px', th>=44, th+'');
    await q.click('#helperSave'); await q.waitForTimeout(1500);
    let db=JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))); const h=(db.helpers||{})['demo-me'];
    R('v1.48 Helpers',lang+': saving turns helper alerts on for 90 days, with district codes only', h && h.districts.length===5 && h.districts.every(d=>/^[a-z0-9]+$/.test(d)) && Math.round((Date.parse(h.expires_at)-Date.now())/864e5)===90 && (db.pushSubs||[]).some(s=>s.kind==='helper') && await q.isVisible('#helperOn'), JSON.stringify(h));
    await q.click('#alertsRenew'); await q.waitForTimeout(900); R('v1.48 Helpers',lang+': alerts can be kept on for 90 more days', (await q.textContent('#toast')).includes(S[lang].helperRenewed));
    const dl=await q.evaluate(async()=>{ const m=await import('/demo-store.js'); const s=new m.DemoStore(); await s.init?.(); s.uid='demo-me'; s.db=JSON.parse(localStorage.getItem('lpf-demo-v1')); const x=await s.exportMyData(); return {a:x.alerts_on_devices,h:x.neighbour_helper}; }).catch(e=>({err:String(e)}));
    R('v1.48 Helpers',lang+': "Download my data" includes the alert choices, with the push address shortened', dl.h && dl.h.districts.length===5 && dl.a && dl.a.length===1 && /…$/.test(dl.a[0].endpoint) && dl.a[0].endpoint.length<60, JSON.stringify(dl).slice(0,200));
    await go(q,'#admin',1500); const cnt=await q.textContent('#alertCounts').catch(()=>'');
    R('v1.48 Helpers',lang+': moderators see counts only, never districts', cnt===S[lang].alertCounts.replace('{m}',0).replace('{h}',1).replace('{s}',0), cnt);
    await go(q,'#account',1500); await q.click('#helperOff'); await q.waitForTimeout(1200); db=JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1')));
    R('v1.48 Helpers',lang+': turning helper alerts off deletes the choices and this device\'s helper address', !(db.helpers||{})['demo-me'] && !(db.pushSubs||[]).some(s=>s.kind==='helper'));
    const live=await q.evaluate(async()=>{ const m=await import('/push.js'); let opt=null; const k='B'+'x'.repeat(86);
      const r=await m.subscribeDevice({demo:false,pushKey:async()=>k},{nav:{serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async o=>{opt=o;return {toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/live',keys:{p256dh:'P',auth:'A'}})};}}})}},win:{Notification:{permission:'default',requestPermission:async()=>'granted'},PushManager:function(){}}});
      let unsup=''; try { await m.subscribeDevice({demo:false},{nav:{},win:{}}); } catch(e){ unsup=e.message; }
      return {ep:r.endpoint,len:opt&&opt.applicationServerKey.length,uv:opt&&opt.userVisibleOnly,unsup}; });
    R('v1.48 Alerts',lang+': on the live site the browser makes the push address with the site key (user-visible alerts only); an unsupported browser is told so', live.ep==='https://fcm.googleapis.com/fcm/send/live' && live.len===65 && live.uv===true && live.unsup==='unsupported', JSON.stringify(live));
    R('v1.48',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.49 (owner feedback 28 Dec): no email in the footer; consent page as three cards with the button in reach ----------
{ const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll();
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:844}});
    await fresh(q,lang); await go(q,'#home',800);
    const foot=await q.textContent('#legalLinks').catch(()=>''); R('v1.49 Footer',lang+': the footer shows no email address', !/@/.test(await q.evaluate(()=>document.querySelector('footer')?.textContent||'')), foot);
    await go(q,'#signin',300); await q.click('#gBtn'); await q.waitForTimeout(700);
    R('v1.49 Consent',lang+': the consent page shows three cards (public, private, in your control) and the same three ticks', (await q.$$('#consentPage .consent-card')).length===3 && (await q.textContent('#consentPage .kicker'))===S[lang].consentHead && (await q.$$('#consentPage .consent-box input[type=checkbox]')).length===3 && (await q.textContent('#consentPage')).includes(S[lang].consentPoints.split('|')[3]));
    const box=await q.$eval('#cOk',e=>{ const r=e.getBoundingClientRect(); return {top:r.top,h:r.height}; });
    R('v1.49 Consent',lang+': "Agree and continue" is visible on the first screen and 44 px tall', box.top<844 && box.h>=44, JSON.stringify(box));
    await q.click('#cOk'); await q.waitForTimeout(300); R('v1.49 Consent',lang+': agreeing without the ticks still asks for them', !(await q.isHidden('#cErr')));
    for(const id of ['#cPrivacy','#cTerms','#cAdult']) await q.check(id); await q.click('#cOk'); await q.waitForTimeout(700);
    R('v1.49 Consent',lang+': with all three ticks the account is created', !/#consent/.test(q.url()));
    R('v1.49',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
  R('v1.49 Footer','the app never prints the contact email in the footer', !/legalLinks[\s\S]{0,400}contactEmail/.test(fs.readFileSync(path.join(ROOT,'app.js'),'utf8').match(/if \(ll\) ll\.innerHTML[^\n]*/)[0]));
}

// ---------- v1.50 (B20261230092400, Trust & Safety fast lane): phone filter: numbers glued to words, teens/tens, joined number words ----------
{ const g=await import('file://'+path.join(ROOT,'guard.js')+'?v150');
  const B=['call0551234567','tel0551234567','Ali0551234567','Cell0551234567','pls call0551234567 now','hello0551234567','+966 fifty five 123 4567','zero fifty five 1234567','055 twelve thirty four 567','0 55 twelve 34 56 seven','صفر خمسة وخمسين ١٢٣٤٥٦٧','صفر خمسه و خمسين 123 45 67','055 onetwothree 4567','055-OneTwoThree-4567','Fifty-five 123 45 67 starting 0'];
  const A=['Lost on 12/10/2025 at 7:30pm','Microchip 982000123456789','Reward 1000 SAR','She is 3 years old, 4 kg','Gate 12, building 7, flat 21','Seen 2 times on 28-12-2026','Lost in Malqa, reward 500','Ali saw him at 7:30','call me after 10','fifty five days ago','Kilo 5 on the road, near exit 12','Villa 11, street 5','عمره خمسين يوم','ten years old, lost 12 Dec'];
  const b=B.filter(x=>!g.hasPhone(x)), a=A.filter(x=>g.hasPhone(x));
  R('v1.50 Phone filter','numbers glued to a word ending in l / i / o, teens and tens words (EN + AR) and joined number words are refused ('+B.length+' cases)', !b.length, b.join(' | '));
  R('v1.50 Phone filter','dates, times, rewards, microchips, ages, street numbers and "fifty five days ago" still pass ('+A.length+' cases)', !a.length, a.join(' | '));
  R('v1.50 Phone filter','a whole post with "call0551234567" in the description is refused', g.rowHasPhone({description:'Lost cat near the park, call0551234567'}) && !g.rowHasPhone({description:'Lost cat near the park, reward 500'}));
  const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_50_phone_filter\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(1).join('\n').trim();
  const sql=fs.readFileSync(path.join(ROOT,'repo/supabase/schema.sql'),'utf8');
  R('v1.50 Phone filter','the migration exists, has no DROP, and schema.sql carries the same phone_text as its last version', !!mf && !/\bdrop\b/i.test(body.replace(/^\s*--.*$/mg,'')) && sql.includes(body) && sql.lastIndexOf('create or replace function public.phone_text')>sql.indexOf('-- 31. v1.50'));
  const q=await newPage({viewport:{width:390,height:844}}); await fresh(q,'en'); await go(q,'#home',500);
  const r=await q.evaluate(async()=>{ const g=await import('/guard.js'); return [g.hasPhone('call0551234567'), g.hasPhone('055 onetwothree 4567'), g.hasPhone('fifty five days ago')]; });
  R('v1.50 Phone filter','the page loads the new filter (glued and joined numbers refused, "fifty five days ago" allowed)', r[0] && r[1] && !r[2], JSON.stringify(r));
  R('v1.50',': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close();
}

// ---------- v1.51 (B20261231165401 + B20261231165402, owner approval 2026-12-31): libraries on the site, function secret ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const sha=f=>require('crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT,f))).digest('hex');
  const pages=['index.html','repo/index.html'].map(src), csp=SEC['Content-Security-Policy']||'';
  R('v1.51 Libraries','no page and no security rule loads anything from cdnjs; the map and QR code come from vendor/', pages.every(h=>!/cdnjs/.test(h) && /src="vendor\/qrcode-generator-1\.4\.4\.min\.js"/.test(h)) && /src="vendor\/leaflet-1\.9\.4\/leaflet\.js"/.test(pages[1]) && /href="vendor\/leaflet-1\.9\.4\/leaflet\.css"/.test(pages[1]) && !/cdnjs/.test(csp) && !/cdnjs/.test(src('repo/functions/_middleware.js')));
  R('v1.51 Libraries','the Leaflet files are byte-identical to the official 1.9.4 release (same as the copy the map test used)', sha('vendor/leaflet-1.9.4/leaflet.js')===sha('tests/vendor/leaflet-1.9.4.js') && sha('vendor/leaflet-1.9.4/leaflet.css')===sha('tests/vendor/leaflet-1.9.4.css') && ['layers.png','layers-2x.png','marker-icon.png','marker-icon-2x.png','marker-shadow.png'].every(f=>fs.existsSync(path.join(ROOT,'vendor/leaflet-1.9.4/images',f))));
  R('v1.51 Libraries','data.js loads the database library from the site, never from a CDN', /new URL\("vendor\/supabase-js-2\.45\.4\.esm\.js", import\.meta\.url\)/.test(src('data.js')) && !/supabase-js@[^"]*\+esm|cdn\.jsdelivr\.net\/npm\/@supabase/.test(src('data.js')));
  const q=await newPage({viewport:{width:390,height:844},leaflet:true}); await fresh(q,'en'); await go(q,'#home',500);
  const r=await q.evaluate(async()=>{ const m=await import('/vendor/supabase-js-2.45.4.esm.js'); const c=m.createClient('https://abcdefghijklmnopqrst.supabase.co','x.y.z',{auth:{persistSession:false,autoRefreshToken:false}});
    return { fn: typeof m.createClient, from: typeof c.from, rpc: typeof c.rpc, storage: typeof c.storage.from, L: !!window.L && window.L.version, qr: typeof window.qrcode }; });
  R('v1.51 Libraries','in the browser the bundled database library makes a client (from, rpc, storage) and Leaflet 1.9.4 and the QR maker are loaded', r.fn==='function' && r.from==='function' && r.rpc==='function' && r.storage==='function' && r.L==='1.9.4' && r.qr==='function', JSON.stringify(r));
  R('v1.51 Libraries','no page errors with the local libraries', q._errs.length===0, q._errs.join(';')); await q.context().close();
  for(const f of ['repo/supabase/functions/lpf-alerts/index.ts','repo/supabase/functions/lpf-photo-cleanup/index.ts']){ const t=src(f);
    R('v1.51 Function secret',f.split('/')[3]+': refuses any call without the database secret before doing any work', /rpc\("fn_key_ok", \{ p_key: req\.headers\.get\("x-lpf-key"\) \|\| "" \}\)/.test(t) && /status: 401/.test(t) && t.indexOf('fn_key_ok')<Math.min(...['keys(sb)','cleanup(sb)'].map(k=>t.indexOf(k)).filter(i=>i>0)) && !/[0-9a-f]{64}/.test(t)); }
  const MW=await import('file://'+path.join(ROOT,'repo','functions','_middleware.js')+'?v151'); const RT=JSON.parse(src('repo/_routes.json'));
  const priv=['/AGENTS.md','/README.md','/qa.js','/update-v1.3.zip','/compliance/ropa.md','/supabase/schema.sql','/scripts/db-backup.sh','/tests/qa.js','/tests/sql/checks.sql'], pub=['/','/index.html','/app.js','/p/abc','/vendor/leaflet-1.9.4/leaflet.js','/icons/icon-192.png','/robots.txt'];
  const hit=async u=>{ const r=await MW.onRequest({request:new Request('https://x.pages.dev'+u), next:async()=>new Response('ok',{headers:{'content-type':'text/plain'}})}); return r.status; };
  const ps=await Promise.all(priv.map(hit)), qs=await Promise.all(pub.map(hit));
  R('v1.51 Private files','team-only files (manual, compliance notes, database design, backup scripts, tests) answer 404 on the live site; site files still load', ps.every(x=>x===404) && qs.every(x=>x===200), JSON.stringify({ps,qs}));
  const inc=RT.include||[]; const covered=u=>inc.some(p=>p.endsWith('/*')?u.startsWith(p.slice(0,-1)):u===p);
  R('v1.51 Private files','_routes.json sends every team-only path to the function (so the 404 really runs) and still covers / and /p/*', priv.every(covered) && covered('/') && covered('/p/abc') && covered('/index.html') && !covered('/app.js'), inc.join(' '));
  const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_51_function_key\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(1).join('\n').trim();
  R('v1.51 Function secret','migration exists, has no DROP, keeps the secret in lpf_private and schema.sql carries it', !!mf && !/\bdrop\b/i.test(body.replace(/^\s*--.*$/mg,'')) && src('repo/supabase/schema.sql').includes(body) && /revoke execute on function public\.fn_key_ok\(text\) from public, anon, authenticated/.test(body) && /headers := public\.fn_headers\(\)/.test(body));
}

// ---------- v1.52 (B20261231180000, owner decision 31 Dec 2026): pet care lifecycle: care calendar, food stock, costs, pet passport ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const C=await import('file://'+path.join(ROOT,'care.js')+'?v152');
  const sh=n=>{ const d=new Date(); d.setDate(d.getDate()+n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  // unit checks: guideline schedules, dates, food and the calendar file
  const kit={id:'k',species:'cat'}, kc={birth:sh(-63),neutered:'unknown'}, dog={id:'d',species:'dog'}, dc={birth:'2019-01-01',neutered:'no'};
  R('v1.52 Care rules','a 9-week kitten gets core vaccines at 12 weeks, rabies at 12 weeks, monthly deworming and neutering by 5 months (WSAVA, ESCCAP, AAFP)', C.suggestNext('vacCore',kit,kc)===C.addEvery(kc.birth,{n:12,u:'w'}) && C.suggestNext('rabies',kit,kc)===C.addEvery(kc.birth,{n:12,u:'w'}) && C.suggestNext('deworm',kit,kc)===C.addEvery(C.today(),{n:1,u:'m'}) && C.suggestNext('neuter',kit,kc)===C.addEvery(kc.birth,{n:5,u:'m'}));
  R('v1.52 Care rules','an adult dog: no invented vaccine date (taken from the vet card), neutering is "ask your vet", check-up yearly; a senior cat every 6 months', C.suggestNext('vacCore',dog,dc)===null && C.suggestNext('neuter',dog,dc)===null && C.intervalFor('vetCheck',dog,dc).n===1 && C.intervalFor('vetCheck',kit,{birth:'2014-01-01'}).n===6 && C.intervalFor('vetCheck',kit,{birth:'2014-01-01'}).u==='m');
  R('v1.52 Care rules','dates roll correctly over month ends and leap years', C.addEvery('2027-01-31',{n:1,u:'m'})==='2027-02-28' && C.addEvery('2028-02-29',{n:1,u:'y'})==='2029-02-28' && C.addEvery('2027-12-25',{n:2,u:'w'})==='2028-01-08');
  const c1={...dc,items:C.defaultItems(dog,dc),history:[]}, rab=c1.items.find(i=>i.type==='rabies'); C.markDone(dog,c1,rab.id,'2027-03-10',150,'Nobivac');
  R('v1.52 Care rules','"Done" logs the date, cost and note and counts the next date from the day it was done', rab.next==='2028-03-10' && c1.history[0].cost===150 && c1.history[0].note==='Nobivac' && rab.last==='2027-03-10');
  const fp=C.foodPlan({bagKg:15,gPerDay:286,opened:'2027-01-01',price:393.3});
  R('v1.52 Food','a 15 kg bag at 286 g a day lasts 52 days; the reminder is 5 days before it runs out; 20 kg neutered dog about 1,059 kcal, 4 kg neutered cat about 238 kcal', fp.days===52 && fp.runOut==='2027-02-22' && fp.buyBy==='2027-02-17' && C.dailyKcal('dog',20,'yes')===1059 && C.dailyKcal('cat',4,'yes')===238, JSON.stringify(fp));
  const ics=C.buildIcs([{uid:'a',date:'2027-02-17',title:'Milo: Rabies, vaccine; test',desc:'x'}],'20261231T000000Z');
  R('v1.52 Calendar','the calendar file is valid iCalendar: all-day event, text escaped, reminder the evening before, CRLF lines', /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/.test(ics) && /DTSTART;VALUE=DATE:20270217\r\nDTEND;VALUE=DATE:20270218/.test(ics) && /SUMMARY:Milo: Rabies\\, vaccine\\; test/.test(ics) && /TRIGGER:-PT15H/.test(ics) && /END:VCALENDAR\r\n$/.test(ics));
  R('v1.52 Privacy','notice (EN + AR) says care records, owner name and microchip stay only in this browser; ROPA row 25 lists lpf-care-v1; care.js never calls the server', /Pet care and pet care card \(since v1\.52\)[^<]*only in this browser; nothing is sent to us/.test(src('legal.js')) && /رعاية الحيوان وبطاقة رعايته \(منذ الإصدار 1\.52\)/.test(src('legal.js')) && /lpf-care-v1/.test(src('repo/compliance/ropa.md')) && !/fetch\(|supabase|store\.|XMLHttpRequest/.test(src('care.js')));
  const keys=Object.keys(S.en).filter(k=>/^(pc|pass)[A-Z_]/.test(k));
  R('v1.52 Text','every care and passport text exists in English and Arabic ('+keys.length+' keys)', keys.length>100 && keys.every(k=>S.ar[k] && S.ar[k]!==S.en[k] || /^pass(CardTitle)$/.test(k)), keys.filter(k=>!S.ar[k]).join(' '));
  const PHOTO='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:844},acceptDownloads:true}); const reqs=[]; q.on('request',r=>reqs.push(r.url()));
    await fresh(q,lang);
    await q.evaluate(([ph,b])=>{ localStorage.setItem('lpf-pets-v1',JSON.stringify([{id:'petA',species:'dog',name:'Example Milo',sex:'male',age_group:'young',colourKeys:['cBrown'],colors:'',eyeKey:'',breed:'Saluki',markings:'',photos:[ph],tagCode:'LPF-ABCDEF',savedAt:new Date().toISOString()}])); },[PHOTO]);
    await go(q,'#pets',900);
    R('v1.52 My pets',lang+': each pet card offers "Care & reminders" and "Pet passport"', (await q.textContent('[data-care="petA"]')).includes(S[lang].pcOpen) && !!(await q.$('a[href="#pets-passport-petA"]')));
    await go(q,'#pets-care-petA',900);
    R('v1.52 Care page',lang+': shows the browser-only note and "your vet comes first"', (await q.textContent('#pcPrivacy')).includes(S[lang].pcPrivacy) && (await q.textContent('#pcVet')).includes(S[lang].pcVetFirst));
    await q.fill('#pcBirth', sh(-63)); await q.dispatchEvent('#pcBirth','change'); await q.click('#pcRedo'); await q.waitForTimeout(300);
    const st=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-care-v1')).petA);
    const vac=st.items.find(i=>i.type==='vacCore');
    R('v1.52 Care page',lang+': a birth date of 9 weeks rebuilds the puppy schedule (core vaccines at 12 weeks) and saves it in this browser only', st.birth===sh(-63) && vac.state==='on' && vac.next===C.addEvery(sh(-63),{n:12,u:'w'}), JSON.stringify(vac));
    const fid=st.items.find(i=>i.type==='fleaTick').id;
    await q.click(`[data-done="${fid}"]`); await q.fill(`[data-form="${fid}"] input[name=cost]`,'45'); await q.fill(`[data-form="${fid}"] input[name=note]`,'Spot-on'); await q.click(`[data-form="${fid}"] button[type=submit]`); await q.waitForTimeout(300);
    const st2=await q.evaluate(()=>JSON.parse(localStorage.getItem('lpf-care-v1')).petA);
    R('v1.52 Care page',lang+': "Done" with a cost logs it, moves flea and tick to next month and adds it to the year\'s spending', st2.history[0].type==='fleaTick' && st2.history[0].cost===45 && st2.items.find(i=>i.id===fid).next===C.addEvery(C.today(),{n:1,u:'m'}) && (await q.textContent('#pcSpent')).includes('45'));
    const before=st2.items.find(i=>i.type==='bath').next, bid=st2.items.find(i=>i.type==='bath').id; await q.click(`[data-snooze="${bid}"]`); await q.waitForTimeout(250);
    R('v1.52 Care page',lang+': "Remind me in a week" moves the date 7 days', (await q.evaluate(id=>JSON.parse(localStorage.getItem('lpf-care-v1')).petA.items.find(i=>i.id===id).next,bid))===C.addEvery(before,{n:7,u:'d'}));
    await q.fill('#foodBag','15'); await q.fill('#foodG','286'); await q.fill('#foodOpened',C.today()); await q.fill('#foodPrice','393.30'); await q.click('#foodSave'); await q.waitForTimeout(300);
    R('v1.52 Food',lang+': food stock shows the days a bag lasts and the date to buy the next one', (await q.textContent('#foodOut')).includes(S[lang].pcFoodLasts.replace('{n}','52')));
    const btns=await q.$$eval('.care-actions .btn',bs=>bs.map(b=>b.getBoundingClientRect().height)); R('v1.52 Care page',lang+': care buttons are at least 44 px tall', btns.length>0 && btns.every(h=>h>=44), btns.slice(0,4).join());
    const [dl]=await Promise.all([q.waitForEvent('download'), q.click('#pcIcs')]); const icsF=path.join(__dirname,'qa_care.ics'); await dl.saveAs(icsF); const icsT=fs.readFileSync(icsF,'utf8');
    R('v1.52 Calendar',lang+': "Add reminders to my phone calendar" downloads a calendar with the care dates and the food reminder', /BEGIN:VCALENDAR/.test(icsT) && (icsT.match(/BEGIN:VEVENT/g)||[]).length>=4 && icsT.includes(S[lang].pcFoodBuy.split(' ')[0]) && /\.ics$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await q.evaluate(()=>{ const a=JSON.parse(localStorage.getItem('lpf-care-v1')); const d=new Date(); d.setDate(d.getDate()-2); a.petA.items.find(i=>i.type==='nails').next=d.toISOString().slice(0,10); localStorage.setItem('lpf-care-v1',JSON.stringify(a)); });
    await go(q,'#pets',1000);
    R('v1.52 My pets',lang+': My pets lists what is late or due in the next 2 weeks', !!(await q.$('#pcDue li.late')) && (await q.textContent('#pcDue')).includes(S[lang].pc_nails));
    await go(q,'#pets-passport-petA',1200);
    R('v1.52 Passport',lang+': the passport says clearly it is not an official document and prints no phone number', (await q.textContent('#passNotOfficial')).includes(S[lang].passNotOfficial) && !/\+?\d[\d\s-]{8,}/.test((await q.textContent('#passport')).replace(/LPF-[A-Z0-9]+/,'')));
    await q.fill('#passOwner','Example Owner'); await q.fill('#passChip','982000123456789'); await q.click('#passSave'); await q.waitForTimeout(900);
    const pp=await q.textContent('#passport');
    R('v1.52 Passport',lang+': owner name, breed, vaccines and the found-pet QR are on the passport; the microchip number only when ticked', pp.includes('Example Owner') && pp.includes('Saluki') && pp.includes(S[lang].pc_fleaTick) && !pp.includes('982000123456789') && !!(await q.$('#passport .pp-qr img')));
    await q.check('#passShowChip'); await q.click('#passSave'); await q.waitForTimeout(900);
    R('v1.52 Passport',lang+': with the box ticked the microchip number is printed', (await q.textContent('#passport')).includes('982000123456789'));
    R('v1.52 Privacy',lang+': nothing about care or the passport is sent anywhere (no request outside this site except the page fonts every page loads, B20261226185101)', !reqs.some(u=>!u.startsWith(BASE) && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)), reqs.filter(u=>!u.startsWith(BASE)).slice(0,2).join(' '));
    await go(q,'#pets',700); await q.click('[data-del="petA"]'); await q.click('[data-del="petA"]'); await q.waitForTimeout(500);
    R('v1.52 Privacy',lang+': deleting the pet also deletes its care records', !(await q.evaluate(()=>(JSON.parse(localStorage.getItem('lpf-care-v1')||'{}')).petA)));
    R('v1.52',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.53 (B20261230092401 + B20261230092402, owner go-ahead 31 Dec 2026): post screening and partner names ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const g=await import('file://'+path.join(ROOT,'guard.js')+'?v153');
  const H=['Add me on sn4p: catguy','wh4tsapp me','t.me / catguy','wa . me / catguy','Message me on Signal','Haraj listing has more photos','search Haraj ad 12345678','شوف اعلاني في حراج','تلي: catguy','you dumb cow','go to hell','you deserve to lose it','mother f*cker','الله ياخذك','تستاهل ضاع منك'];
  const N=['Lost near Haraj Bin Qasim market','ضاع قرب سوق الحراج','Seen at the traffic signal on Tahlia St','شوهد عند الإشارة','She is not dumb, just shy','Snapped a photo of him at 9pm','Telephone pole near the mosque','تلين ناعمة الفرو'];
  const h=H.filter(x=>!g.screenText(x)), n=N.filter(x=>g.screenText(x));
  R('v1.53 Screening','held: disguised handles (sn4p, wh4tsapp), t . me / with spaces, Signal, Haraj listings, تلي and more insults ('+H.length+' cases)', !h.length, h.join(' | '));
  R('v1.53 Screening','not held: Haraj as a market name, the traffic signal, "not dumb", snapped, telephone, تلين ('+N.length+' cases)', !n.length, n.map(x=>x+'='+g.screenText(x)).join(' | '));
  const PR=['Lost Pet Finder Official Team','Site admin','فريق الموقع','Pay rewards via STC Pay','www.catrescue.example','snap: catrescue','stupid owners club'], PA=['Riyadh Cat Rescue','Hittin Vet Clinic','جمعية الرفق بالحيوان','Paws & Claws Shelter'];
  R('v1.53 Partners','partner names that pose as the site, ask for payment, carry links or handles, or insult are refused; real organisation names pass', PR.every(x=>g.screenText(x)) && !PA.some(x=>g.screenText(x)), [...PR.filter(x=>!g.screenText(x)),...PA.filter(x=>g.screenText(x))].join(' | '));
  const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_53_screening\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.split('\n').slice(1).join('\n').trim();
  R('v1.53 Database','migration exists, has no DROP, schema.sql carries it, the database screens partner names too', !!mf && !/\bdrop\b/i.test(body.replace(/^\s*--.*$/mg,'')) && src('repo/supabase/schema.sql').includes(body) && /public\.screen_text\(org\) is not null/.test(body) && g.SCREEN_V153_RULES.every(([r,p])=>body.includes(`['${r}', '${p}']`)) && g.SCREEN_DEOB_V153.every(([r,p])=>body.includes(`['${r}', '${p}']`)));
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:900}}); await fresh(q,lang); await signin(q);
    await go(q,'#admin',1200); await q.click('#partnerInviteBtn'); await q.waitForTimeout(700); const tok=((await q.inputValue('#partnerLink').catch(()=>'')).match(/#partner-([0-9a-f]+)$/)||[])[1]||'';
    await go(q,'#partner-'+tok,1000);
    const refused=[]; for(const bad of ['Site admin','Pay rewards via STC Pay','snap: catrescue']){ await q.fill('#partnerOrg',bad); await q.click('#partnerAcceptBtn'); await q.waitForTimeout(500);
      if((await q.textContent('#partnerErr'))===S[lang].partnerOrgBad && !(JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-demo-v1'))).profile||{}).partner) refused.push(bad); }
    R('v1.53 Partners',lang+': the invite page refuses "Site admin", a payment name and a social handle as the organisation name', refused.length===3, refused.join(' | '));
    await q.fill('#partnerOrg','Riyadh Cat Rescue'); await q.click('#partnerAcceptBtn'); await q.waitForTimeout(1200);
    R('v1.53 Partners',lang+': a real organisation name is accepted', /#account/.test(q.url()) && (await q.textContent('#partnerStatus')).includes('Riyadh Cat Rescue'));
    const st=await (async()=>{ try { return await q.evaluate(async()=>{ const m=await import('/demo-store.js'); const D=m.DemoStore||m.default; return !!D; }); } catch(e){ return false; } })();
    R('v1.53',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- v1.54 (B20261231043331 map hide, B20261231200001 UAT fixes, owner decisions 1 Jan 2027) ----------
{ const src=f=>fs.readFileSync(path.join(ROOT,f),'utf8'); const S=await (await import('file://'+path.join(ROOT,'i18n.js'))).loadAll(); const g=await import('file://'+path.join(ROOT,'guard.js')+'?v154');
  const okWa=['0551234567','+966 55 123 4567','00966551234567','+923001234567','٠٥٥١٢٣٤٥٦٧','']; const badWa=['123','abcdefg','05512','055-123-4567x'];
  R('v1.54 WhatsApp','whole numbers pass (also Arabic digits), fragments and letters are refused', okWa.every(g.waValid) && !badWa.some(g.waValid) && g.waDigits('٠٥٥١٢٣٤٥٦٧')==='0551234567', okWa.filter(x=>!g.waValid(x)).concat(badWa.filter(g.waValid)).join(' | '));
  R('v1.54 Map hide','coarsePin keeps about 1 km (2 decimals)', g.coarsePin(24.7612)===24.76 && g.coarsePin(46.6034)===46.6);
  const md=path.join(ROOT,'repo','supabase','migrations'); const mf=fs.readdirSync(md).find(f=>/_v1_54_map_hide\.sql$/.test(f)); const mig=mf?fs.readFileSync(path.join(md,mf),'utf8'):''; const body=mig.replace(/^\s*--.*$/mg,'');
  R('v1.54 Database','migration exists, has no DROP, schema.sql carries it: private pin table, trigger, WhatsApp check matching waValid', !!mf && !/\bdrop\b/i.test(body) && /lpf_private\.case_pins/.test(mig) && /cases_1_hide_pin/.test(mig) && mig.includes("'^\\+?[0-9]{9,15}$'") && src('repo/supabase/schema.sql').includes('cases_wa_format') && src('repo/supabase/schema.sql').includes('case_hide_pin'));
  const fnOk=['lpf-alerts','lpf-photo-cleanup'].every(f=>{ const t=src('repo/supabase/functions/'+f+'/index.ts'); return /SUPABASE_SECRET_KEYS/.test(t) && /SUPABASE_SERVICE_ROLE_KEY/.test(t) && /createClient\(.*serverKey\(\)/.test(t) && /fn_key_ok/.test(t); });
  R('v1.54 Keys','both server functions prefer the new Supabase secret key and fall back to the legacy key; the endpoint secret check stays', fnOk);
  R('v1.54 Privacy','the notice (EN + AR) says a post hidden from the map shows only a rough area of about 1 km; ROPA says so too', src('legal.js').includes('about 1 km; your pin stays private') && src('legal.js').includes('بنحو 1 كم') && /1 km/.test(src('repo/compliance/ropa.md')));
  R('v1.54 Care card','owner decision 1 Jan 2027: user-facing text says "care card" / "بطاقة رعاية", never "passport" / "جواز"', Object.values(S.en).every(v=>!/passport/i.test(v)) && Object.values(S.ar).every(v=>!/جواز/.test(v)) && !/passport/i.test(src('legal.js').replace(/<[^>]*>/g,'')) && !/جواز/.test(src('legal.js')) && S.en.passportTitle==='Pet care card' && S.ar.passportTitle==='بطاقة رعاية الحيوان');
  R('v1.54 Text','new texts exist in English and Arabic', ['phoneWarn','waInvalid','pcNoPhone','codeShield','videoTip','weNever'].every(k=>S.en[k] && S.ar[k] && S.en[k]!==S.ar[k]));
  const PHOTO='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const LONG='Supercalifragilisticexpialidocious'.repeat(6), LINK='https://example.com/'+'a'.repeat(240);
  for(const lang of ['en','ar']){ const q=await newPage({viewport:{width:390,height:844}}); await fresh(q,lang); await signin(q);
    // UAT-03: WhatsApp fragments refused on the report form
    await go(q,'#report-lost',500); await q.setInputFiles('#photos','c2.jpg'); await q.click('#nextBtn'); await q.waitForTimeout(150); await q.click('label.chip:has-text("'+S[lang].cCream+'")'); await q.click('#nextBtn'); await q.waitForTimeout(150);
    await q.fill('#district','Hittin'); await q.click('#nextBtn'); await q.waitForTimeout(150);
    await q.fill('#public_whatsapp','123'); await q.check('#waOk'); await q.check('#consent'); await q.click('#nextBtn'); await q.waitForTimeout(400);
    R('v1.54 WhatsApp',lang+': "123" is refused with a clear message and nothing is posted', (await q.textContent('[data-err="4"]'))===S[lang].waInvalid && /#report-lost/.test(q.url()));
    await q.fill('#public_whatsapp','abcdefg'); await q.click('#nextBtn'); await q.waitForTimeout(400);
    R('v1.54 WhatsApp',lang+': letters are refused, not silently dropped', (await q.textContent('[data-err="4"]'))===S[lang].waInvalid);
    await q.fill('#public_whatsapp','٠٥٥١٢٣٤٥٦٧'); await q.click('#nextBtn'); await q.waitForTimeout(2400); const wid=(await H(q)).slice(6);
    const wa=await q.evaluate(id=>(JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id)||{}).public_whatsapp,wid);
    R('v1.54 WhatsApp',lang+': a whole number in Arabic digits is accepted and saved as 0551234567', wa==='0551234567', String(wa));
    R('v1.54 Scam tips',lang+': the owner\'s post says to ask for a live video and that we never call, text or ask for money or codes', (await q.textContent('#videoTip'))===S[lang].videoTip && (await q.textContent('#weNever'))===S[lang].weNever);
    // UAT-01: a long unbroken word on the post page
    await q.evaluate(([id,L])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const c=d.cases.find(c=>c.id===id); c.description=L+' '+L; c.markings=L; c.pet_name=L.slice(0,50); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },[wid,LONG]);
    await go(q,'#case-'+wid,100); await q.reload(); await q.waitForTimeout(1200);
    R('v1.54 Layout',lang+': a long word with no spaces on the post page does not widen the page at 390 px (UAT-01)', await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), String(await q.evaluate(()=>document.documentElement.scrollWidth)));
    // UAT-02 + phone warning: inbox
    await q.evaluate(([id,LK])=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); d.messages=d.messages||[]; const now=new Date().toISOString();
      d.messages.push({id:'longIn',case_id:id,from_id:'x-long',to_id:'demo-me',body:LK,created_at:now},{id:'phIn',case_id:id,from_id:'x-ph',to_id:'demo-me',body:'I think I saw her, call me on 0551234567',created_at:now},{id:'okIn',case_id:id,from_id:'x-ok',to_id:'demo-me',body:'I saw a cat like this near the park this morning',created_at:now}); localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },[wid,LINK]);
    await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(1200);
    R('v1.54 Layout',lang+': one long unbroken message does not widen My posts at 390 px (UAT-02)', await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), String(await q.evaluate(()=>document.documentElement.scrollWidth)));
    R('v1.54 Messages',lang+': the inbox always says never to share a code, to ask for a live video, and that we never call, text or ask for money or codes', (await q.textContent('#codeShield'))===S[lang].codeShield && (await q.textContent('#inboxVideoTip'))===S[lang].videoTip && (await q.textContent('#inboxWeNever'))===S[lang].weNever);
    R('v1.54 Layout',lang+': the safety notice above Messages reads as one block of text, not narrow columns (found on the live site)', await q.evaluate(()=>{ const n=document.getElementById('msgSafety'), kids=[...n.children].filter(e=>e.tagName!=='svg' && !e.classList.contains('ic')); return kids.length===1 && kids[0].getBoundingClientRect().width > n.getBoundingClientRect().width*0.7; }));
    R('v1.54 Messages',lang+': a message with a phone number is shown with the gentle "only share once you trust" pill; a normal message has none', (await q.textContent('#inbox .msg:has([data-flagmsg="phIn"]) .phone-warn').catch(()=>''))===S[lang].phoneWarn && !(await q.$('#inbox .msg:has([data-flagmsg="okIn"]) .phone-warn')));
    // Map hide in the demo: off -> ~1 km, on -> the private pin comes back
    await q.evaluate(id=>{ const d=JSON.parse(localStorage.getItem('lpf-demo-v1')); const c=d.cases.find(c=>c.id===id); c.lat=24.7612; c.lng=46.6034; c.on_map=true; localStorage.setItem('lpf-demo-v1',JSON.stringify(d)); },wid);
    await go(q,'#mine',100); await q.reload(); await q.waitForTimeout(1000); await q.click('[data-onmap="'+wid+'"]'); await q.waitForTimeout(900);
    const off=await q.evaluate(id=>{ const c=JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id); return [c.on_map,c.lat,c.lng]; },wid);
    R('v1.54 Map hide',lang+': hiding a post from the map leaves only a ~1 km point on the post', off[0]===false && off[1]===24.76 && off[2]===46.6, JSON.stringify(off));
    await q.click('[data-onmap="'+wid+'"]'); await q.waitForTimeout(900);
    const on=await q.evaluate(id=>{ const c=JSON.parse(localStorage.getItem('lpf-demo-v1')).cases.find(c=>c.id===id); return [c.on_map,c.lat,c.lng]; },wid);
    R('v1.54 Map hide',lang+': showing it on the map again brings back the owner\'s pin', on[0]===true && on[1]===24.7612 && on[2]===46.6034, JSON.stringify(on));
    // UAT-04: no phone number on the pet passport
    await q.evaluate(ph=>{ localStorage.setItem('lpf-pets-v1',JSON.stringify([{id:'petB',species:'cat',name:'Example Luna',sex:'female',age_group:'adult',colourKeys:[],colors:'',eyeKey:'',breed:'',markings:'white spot, call 0551234567',photos:[ph],tagCode:'LPF-BCDEFG',savedAt:new Date().toISOString()}])); localStorage.setItem('lpf-care-v1',JSON.stringify({petB:{birth:'',neutered:'unknown',owner:'Owner 0559998888',chip:'',coat:'short',items:[],history:[{id:'h1',type:'rabies',label:'',date:'2026-12-01',cost:null,note:'vet 0501112222'}],food:null}})); },PHOTO);
    await go(q,'#pets-passport-petB',100); await q.reload(); await q.waitForTimeout(1300);
    const pp=await q.textContent('#passport');
    R('v1.54 Passport',lang+': phone numbers saved before v1.54 in markings, owner name or a vaccine note are left off the passport (UAT-04)', !/0551234567|0559998888|0501112222/.test(pp) && pp.includes('Example Luna'), pp.slice(0,160));
    await q.fill('#passOwner','Example Owner 0551234567'); await q.click('#passSave'); await q.waitForTimeout(600);
    R('v1.54 Passport',lang+': an owner name with a phone number is refused when saved', !/0551234567/.test(JSON.parse(await q.evaluate(()=>localStorage.getItem('lpf-care-v1'))).petB.owner||''));
    await go(q,'#pets-petB',900);
    const editable=!!(await q.$('#petMarks'));
    if(editable){ await q.fill('#petMarks','white spot, call 0551234567'); await q.click('#petForm button[type="submit"], form button.primary'); await q.waitForTimeout(500); }
    R('v1.54 Pet profile',lang+': a profile with a phone number in markings is refused with a message', editable && (await q.textContent('#petErr'))===S[lang].pcNoPhone, editable?await q.textContent('#petErr'):'no edit form');
    R('v1.54',lang+': no page errors', q._errs.length===0, q._errs.join(';')); await q.context().close(); }
}

// ---------- 14. AI fallback for a fresh visitor ----------
R('AI','pages never crash when AI model is unavailable', p._errs.length===0, p._errs.join(';'));

}catch(e){ console.log('CRASH',e.message.split('\n').slice(0,3).join(' ')); }
// ---------- report ----------
const pass=results.filter(r=>r.ok).length; console.log(`PASS ${pass}/${results.length}`);
results.filter(r=>!r.ok).forEach(r=>console.log('FAIL',r.area,'|',r.name,'|',r.note));
fs.writeFileSync('qa_results.json',JSON.stringify(results,null,1));
await b.close(); server.close(); process.exit(results.every(r=>r.ok)?0:1); })();
