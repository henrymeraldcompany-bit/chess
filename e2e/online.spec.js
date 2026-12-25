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
 await white.getByPlaceholder('@username').fill(handles[1]);
 await white.getByRole('button',{name:'Find',exact:true}).click(); console.log('Search submitted');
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

test('verified level 40 rated computer executes a queued premove and updates only computer Elo',async({page,request})=>{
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
 await page.locator('[data-level="40"][data-series=practice]').click();await expect(page.locator('.panel-head .eyebrow')).toHaveText('Rated computer match');
 await expect(page.locator('.board .sq')).toHaveCount(64);await expect(page.locator('.count')).toHaveText('4000');
 const sq=s=>page.locator('[data-square='+s+']');
 await sq('e2').click();await sq('e4').click();await expect(sq('e4').locator('.piece.white')).toHaveCount(1);
 await sq('g1').click();await sq('f3').click();
 await expect(sq('f3')).toHaveClass(/queued-to/);
 await expect(page.locator('.moves')).toContainText('Nf3',{timeout:30000});
 await expect(page.locator('.moves span').nth(5)).not.toHaveText('',{timeout:30000});
 await expect(page.locator('.queued-to')).toHaveCount(0);await expect(sq('f3').locator('.piece.white')).toHaveCount(1);
 page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Resign'}).click();
 await expect(page.locator('.panel h2')).toContainText('Resignation',{timeout:15000});
 await page.locator('.sidebar [data-nav=Profile]').click();await expect(page.locator('.count')).toHaveText('0');
 await expect(page.locator('.computer-rating')).toHaveText(/^[1-9][0-9]+$/);
});
