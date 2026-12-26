import {test,expect} from '@playwright/test';
test('verified users reserve unique handles, challenge, play a ranked checkmate and receive Elo updates',async({browser,request})=>{
 test.skip(process.env.E2E_EMULATORS!=='true','Requires local Firebase Emulator Suite');
 const a=await browser.newContext(),b=await browser.newContext();
 const white=await a.newPage(),black=await b.newPage();
 const wsMoves=[0,0],workerMode=process.env.E2E_WORKER==='true';
 for(const [i,page] of [white,black].entries())page.on('websocket',ws=>ws.on('framesent',frame=>{try{if(JSON.parse(String(frame.payload)).method==='submitMove')wsMoves[i]++}catch{}}));
 const stamp=Date.now().toString().slice(-10);
 const handles=['white'+stamp,'black'+stamp],emails=handles.map(h=>h+'@example.test');
 async function signup(page,index){
  await page.bringToFront();
  await page.goto('/');
  await page.locator('.sidebar [data-nav=Profile]').click();
  await page.getByRole('button',{name:'New player? Create account'}).click();
  await page.getByLabel('Email',{exact:true}).fill(emails[index]);
  await page.getByLabel('Password',{exact:true}).fill('Test-only-12345');
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await page.getByLabel('Username').fill(handles[index]);
  await page.getByLabel('Display name').fill(index?'Black Test':'White Test');
  await page.getByLabel('Country').selectOption(index?'GB':'NG');
  if(index===1){
   await page.getByLabel('Username').fill(handles[0]);
   await page.getByRole('button',{name:'Create profile'}).click();
   await expect(page.locator('#toast')).toContainText('Username already taken');
   await page.getByLabel('Username').fill(handles[1]);
  }
  await page.getByRole('button',{name:'Create profile'}).click();
  await expect(page.locator('.count')).toHaveText('0');
  await page.locator('.sidebar [data-nav=Online]').click();
  const oob=await request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-gozie-chess/oobCodes');
  expect(oob.ok()).toBeTruthy();
  const code=(await oob.json()).oobCodes.find(x=>x.email===emails[index]&&x.requestType==='VERIFY_EMAIL');
  expect(code).toBeTruthy();
  const verification=await request.post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-gozie-chess-key',{data:{oobCode:code.oobCode}});
  expect(verification.ok()).toBeTruthy();
  await page.getByRole('button',{name:'I have verified'}).click();
  await expect(page.getByRole('button',{name:'I have verified'})).toHaveCount(0);
  if(workerMode){await page.reload();await expect(page.getByPlaceholder('@username')).toBeVisible();await expect(page.getByRole('button',{name:'I have verified'})).toHaveCount(0);}
 }
 await signup(white,0); console.log('White signed up');
 await signup(black,1); console.log('Black signed up');
 await white.bringToFront();
 // Mobile-style live prefix search: no Find press required. Select the
 // real opponent from the suggestions before issuing a challenge.
 await white.getByPlaceholder('@username').fill('@'+handles[1].slice(0,-3).toUpperCase());
 const suggestion=white.locator('.search-suggestion').filter({hasText:handles[1]});
 await expect(suggestion).toBeVisible();
 await expect(suggestion).toContainText('Black Test');
 await expect(suggestion).toContainText('🇬🇧');
 await expect(suggestion).toContainText('Unrated');
 await white.getByPlaceholder('@username').fill('zznotfound'+stamp.slice(-6));
 await expect(white.locator('#player-search-results')).toContainText('No matching players');
 await white.getByPlaceholder('@username').fill(handles[1].slice(0,-2));
 await suggestion.click();
 await expect(white.locator('.search-selected')).toContainText('Selected opponent');
 await expect(white.locator('.player-card')).toContainText('Black Test');
 await white.getByRole('button',{name:'Challenge',exact:true}).click(); console.log('Challenge clicked');
 await black.bringToFront();
 await black.getByRole('button',{name:'Accept',exact:true}).click();
 await expect(black.locator('.board .sq')).toHaveCount(64);
 await white.bringToFront();
 await white.getByRole('button',{name:/White Test vs Black Test.*Resume/}).click();
 await expect(white.locator('.board .sq')).toHaveCount(64);
 async function move(page,from,to,observer,san){
  await page.bringToFront();
  await page.locator('[data-square='+from+']').click();
  await page.locator('[data-square='+to+']').click();
  await expect(observer.locator('.moves')).toContainText(san);
  await expect(page.locator('.moves')).toContainText(san);
 }
 // Queue Black's reply before White moves. Hold the real first submit at
 // the network boundary to verify instant optimistic paint, then release it
 // and let the actual emulator server adjudicate both queued moves.
 await black.bringToFront();
 await black.locator('[data-square=e7]').click();await black.locator('[data-square=e5]').click();
 await expect(black.locator('[data-square=e5]')).toHaveClass(/queued-to/);
 if(workerMode){
  await white.bringToFront();await white.locator('[data-square=f2]').click();await white.locator('[data-square=f3]').click();await expect(white.locator('[data-square=f3] .piece.white')).toHaveCount(1);
 }else{
  let release;const gate=new Promise(r=>release=r);
  const hold=async route=>{
   const data=route.request().postDataJSON();
   if((data?.method==='submitMove'&&data.data?.ply===0)||(route.request().url().endsWith('/submitMove')&&data?.data?.ply===0))await gate;
   await route.continue();
  };
  await white.route('**/api',hold);await white.route('**/submitMove',hold);
  try{
   await white.bringToFront();await white.locator('[data-square=f2]').click();await white.locator('[data-square=f3]').click();
   await expect(white.locator('[data-square=f3] .piece.white')).toHaveCount(1);
   await expect(white.locator('[data-square=f3]')).toHaveClass(/pending-move/);
   await expect(black.locator('.moves')).not.toContainText('f3');
  }finally{release()}
 }
 await expect(white.locator('.moves')).toContainText('e5');await expect(black.locator('.moves')).toContainText('e5');
 await expect(black.locator('.queued-to')).toHaveCount(0);await expect(white.locator('.pending-move')).toHaveCount(0);
 await black.bringToFront();await black.locator('[data-square=d8]').click();await black.locator('[data-square=h4]').click();
 await expect(black.locator('[data-square=h4]')).toHaveClass(/queued-to/);
 await move(white,'g2','g4',black,'g4');
 await expect(white.locator('.moves')).toContainText('Qh4#');
 await expect(black.locator('.moves')).toContainText('Qh4#');
 await expect(white.locator('.panel h2')).toHaveText('Checkmate');
 await expect(black.locator('.panel h2')).toHaveText('Checkmate');
 await white.bringToFront();await white.locator('.sidebar [data-nav=Profile]').click();
 await black.bringToFront();await black.locator('.sidebar [data-nav=Profile]').click();
 if(workerMode){expect(wsMoves[0]).toBeGreaterThanOrEqual(2);expect(wsMoves[1]).toBeGreaterThanOrEqual(2);console.log('Authenticated WS move submissions:',wsMoves)}
 await expect(white.locator('.count')).toHaveText('784');
 await expect(black.locator('.count')).toHaveText('816');
 await a.close();await b.close();
});

test('verified level 60 rated computer executes a queued premove and updates only computer Elo',async({page,request})=>{
 test.skip(process.env.E2E_WORKER!=='true','Requires actual Cloudflare Worker and Firebase emulator');
 const handle='botqa'+Date.now().toString().slice(-10),email=handle+'@example.test';
 await page.goto('/');await page.locator('.sidebar [data-nav=Profile]').click();
 await page.getByRole('button',{name:'New player? Create account'}).click();
 await page.getByLabel('Email',{exact:true}).fill(email);
 await page.getByLabel('Password',{exact:true}).fill('Test-only-12345');
 await page.getByRole('button',{name:'Create account',exact:true}).click();
 await page.getByLabel('Username').fill(handle);await page.getByLabel('Display name').fill('Rated bot test');await page.getByLabel('Country').selectOption('NG');
 await page.getByRole('button',{name:'Create profile'}).click();await expect(page.locator('.computer-rating')).toHaveText('0');
 await page.locator('.sidebar [data-nav=Online]').click();
 const oob=await request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-gozie-chess/oobCodes');
 const code=(await oob.json()).oobCodes.find(x=>x.email===email&&x.requestType==='VERIFY_EMAIL');
 expect(code).toBeTruthy();const verification=await request.post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-gozie-chess-key',{data:{oobCode:code.oobCode}});expect(verification.ok()).toBeTruthy();
 await page.getByRole('button',{name:'I have verified'}).click();await expect(page.getByRole('button',{name:'I have verified'})).toHaveCount(0);
 await page.reload();await expect(page.getByPlaceholder('@username')).toBeVisible();
 await page.locator('.sidebar [data-nav=Play]').click();await expect(page.getByRole('button',{name:'Rated · On'})).toBeVisible();
 // Mobile settings use a full-width rated toggle and two readable controls.
 await page.setViewportSize({width:360,height:780});
 const panel=page.locator('.rated-options'),mode=panel.locator('.rated-mode'),settings=panel.locator('.rated-setting');
 await expect(panel).toBeVisible();await expect(settings).toHaveCount(2);
 const [panelBox,modeBox,a,b]=await Promise.all([panel.boundingBox(),mode.boundingBox(),settings.nth(0).boundingBox(),settings.nth(1).boundingBox()]);
 expect(panelBox.x+panelBox.width).toBeLessThanOrEqual(360);expect(modeBox.height).toBeLessThan(80);expect(Math.abs(a.y-b.y)).toBeLessThan(3);expect(a.width).toBeGreaterThan(110);expect(b.width).toBeGreaterThan(110);
 if(process.env.E2E_SCREENSHOT){await expect(page.locator('#splash')).toHaveCount(0);await panel.evaluate(el=>el.scrollIntoView({block:'start'}));await panel.screenshot({path:process.env.E2E_SCREENSHOT})}
 await page.setViewportSize({width:1280,height:720});

 await page.locator('[data-level="60"][data-series=practice]').click();await expect(page.locator('.panel-head .eyebrow')).toHaveText('Rated computer match');
 await expect(page.locator('.board .sq')).toHaveCount(64);await expect(page.locator('.count')).toHaveText('6000');
 const sq=s=>page.locator('[data-square='+s+']');
 await sq('e2').click();await sq('e4').click();await expect(sq('e4').locator('.piece.white')).toHaveCount(1);
 await sq('g1').click();await sq('f3').click();
 await expect(sq('f3')).toHaveClass(/queued-to/);
 await expect(page.locator('.moves')).toContainText('Nf3',{timeout:40000});
 await expect(page.locator('.moves span').nth(5)).not.toHaveText('',{timeout:40000});
 await expect(page.locator('.queued-to')).toHaveCount(0);await expect(sq('f3').locator('.piece.white')).toHaveCount(1);
 page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Resign'}).click();
 await expect(page.locator('.panel h2')).toContainText('Resignation',{timeout:15000});
 await page.locator('.sidebar [data-nav=Profile]').click();await expect(page.locator('.count')).toHaveText('0');
 await expect(page.locator('.computer-rating')).toHaveText(/^[1-9][0-9]+$/);
});

test('existing account never shows profile creation during a failed read and recovers without re-entering identity',async({page,context})=>{
 test.skip(process.env.E2E_WORKER!=='true','Requires actual Cloudflare Worker and Firebase emulator');
 const handle='restore'+Date.now().toString().slice(-10),email=handle+'@example.test';
 await page.goto('/#profile');
 await page.getByRole('button',{name:'New player? Create account'}).click();
 await page.getByLabel('Email',{exact:true}).fill(email);
 await page.getByLabel('Password',{exact:true}).fill('Test-only-12345');
 await page.getByRole('button',{name:'Create account',exact:true}).click();
 await page.getByLabel('Username').fill(handle);
 await page.getByLabel('Display name').fill('Restore QA');
 await page.getByLabel('Country').selectOption('NG');
 await page.getByRole('button',{name:'Create profile'}).click();
 await expect(page.getByRole('heading',{name:'Restore QA'})).toBeVisible();
 await expect(page.locator('.computer-rating')).toHaveText('0');
 await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('gozie-profile-cache-v2:')))).toBe(true);
 // Even without the public local cache, a failed authoritative read is not
 // proof of a missing profile. Block both sources, but leave Firebase auth.
 const rankedPattern='http://127.0.0.1:8787/api',firestorePattern='http://127.0.0.1:8080/**';
 let rankedBlocked=0,firestoreBlocked=0;
 const blockRanked=route=>{rankedBlocked++;return route.abort('failed')};
 const blockFirestore=route=>{firestoreBlocked++;return route.abort('failed')};
 await context.route(rankedPattern,blockRanked);await context.route(firestorePattern,blockFirestore);
 // Close the old page first so a live WebSocket/profile watcher cannot
 // repopulate the cache between deletion and the new document's startup.
 // A one-shot init script removes only the public profile cache, never auth.
 await page.evaluate(()=>localStorage.setItem('gozie-qa-clear-profile-cache','1'));
 await page.close();page=await context.newPage();
 await page.addInitScript(()=>{
  if(location.origin==='null')return;
  try{
   if(localStorage.getItem('gozie-qa-clear-profile-cache')!=='1')return;
   for(const k of Object.keys(localStorage))if(k.startsWith('gozie-profile-cache-v2:'))localStorage.removeItem(k);
   localStorage.removeItem('gozie-qa-clear-profile-cache');
   window.__qaProfileCacheCleared=!Object.keys(localStorage).some(k=>k.startsWith('gozie-profile-cache-v2:'));
  }catch{}
 });
 await page.goto('/#profile');
 expect(await page.evaluate(()=>window.__qaProfileCacheCleared)).toBe(true);
 try{
  await expect(page.getByRole('heading',{name:/Loading your player account|Reconnecting to your profile/})).toBeVisible({timeout:20000});
  await expect(page.locator('#profile-form')).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Reconnecting to your profile'})).toBeVisible({timeout:20000});
  await expect(page.locator('#profile-form')).toHaveCount(0);
  expect(rankedBlocked).toBeGreaterThan(0);expect(firestoreBlocked).toBeGreaterThan(0);
 }catch(e){
  console.error('Profile recovery QA',JSON.stringify({headings:await page.locator('h1,h2').allTextContents(),rankedBlocked,firestoreBlocked,profileForm:await page.locator('#profile-form').count(),cachePresent:await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('gozie-profile-cache-v2:')))}));
  throw e;
 }
 await context.unroute(rankedPattern,blockRanked);await context.unroute(firestorePattern,blockFirestore);
 await expect(page.getByRole('heading',{name:'Restore QA'})).toBeVisible({timeout:30000});
 await expect(page.locator('#profile-form')).toHaveCount(0);
 // A warm PWA opened offline still shows its previously verified identity.
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(r=>navigator.serviceWorker.addEventListener('controllerchange',r,{once:true}))});
 await context.setOffline(true);await page.reload();
 await expect(page.getByRole('heading',{name:'Restore QA'})).toBeVisible({timeout:15000});
 await expect(page.locator('#profile-form')).toHaveCount(0);
 await expect(page.getByText(/Your saved profile is available/)).toBeVisible();
 await context.setOffline(false);
 await expect(page.getByRole('heading',{name:'Restore QA'})).toBeVisible();
});

test('Firebase sign-in persists across reload and closing and reopening the browser, and explicit sign-out works',async({baseURL})=>{
 test.skip(process.env.E2E_WORKER!=='true','Requires actual Cloudflare Worker and Firebase emulator');
 const {chromium}=await import('@playwright/test'),{mkdtemp,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const userDataDir=await mkdtemp(join(tmpdir(),'gozie-auth-persist-'));
 const handle='persistent'+Date.now().toString().slice(-8),email=handle+'@example.test',password='Test-only-12345';
 const open=()=>chromium.launchPersistentContext(userDataDir,{headless:true,baseURL,viewport:{width:390,height:844},...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 let context;
 const pageFor=async()=>{context=await open();const page=context.pages()[0]||await context.newPage();await page.goto('/#profile');return page};
 try{
  let page=await pageFor();
  await page.getByRole('button',{name:'New player? Create account'}).click();
  await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Create account',exact:true}).click();
  await page.getByLabel('Username').fill(handle);await page.getByLabel('Display name').fill('Persistent QA');await page.getByLabel('Country').selectOption('NG');await page.getByRole('button',{name:'Create profile'}).click();
  await expect(page.getByRole('heading',{name:'Persistent QA'})).toBeVisible();
  // Inspect key names only, never the credential values.
  await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('firebase:authUser:')))).toBe(true);
  await page.reload();await expect(page.getByRole('heading',{name:'Persistent QA'})).toBeVisible();
  await expect(page.locator('#profile-form')).toHaveCount(0);
  await context.close();context=null;
  page=await pageFor();await expect(page.getByRole('heading',{name:'Persistent QA'})).toBeVisible();await expect(page.locator('#profile-form')).toHaveCount(0);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await context.close();context=null;
  page=await pageFor();await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill('wrong-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.locator('.auth-notice')).toContainText(/incorrect|could not sign in/i);
  await expect(page.getByLabel('Email',{exact:true})).toHaveValue(email);
  await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Persistent QA'})).toBeVisible();
  await expect(page.locator('#profile-form')).toHaveCount(0);
 }finally{if(context)await context.close();await rm(userDataDir,{recursive:true,force:true})}
});
