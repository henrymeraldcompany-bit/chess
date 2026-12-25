import {test,expect} from '@playwright/test';
test('verified users reserve unique handles, challenge, play a ranked checkmate and receive Elo updates',async({browser,request})=>{
 test.skip(process.env.E2E_EMULATORS!=='true','Requires local Firebase Emulator Suite');
 const a=await browser.newContext(),b=await browser.newContext();
 const white=await a.newPage(),black=await b.newPage();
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
  await expect(page.locator('.count')).toHaveText('800');
  await page.locator('.sidebar [data-nav=Online]').click();
  const oob=await request.get('http://127.0.0.1:9099/emulator/v1/projects/demo-gozie-chess/oobCodes');
  expect(oob.ok()).toBeTruthy();
  const code=(await oob.json()).oobCodes.find(x=>x.email===emails[index]&&x.requestType==='VERIFY_EMAIL');
  expect(code).toBeTruthy();
  const verification=await request.post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-gozie-chess-key',{data:{oobCode:code.oobCode}});
  expect(verification.ok()).toBeTruthy();
  await page.getByRole('button',{name:'I have verified'}).click();
  await expect(page.getByRole('button',{name:'I have verified'})).toHaveCount(0);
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
 await move(white,'f2','f3',black,'f3');
 await move(black,'e7','e5',white,'e5');
 await move(white,'g2','g4',black,'g4');
 await move(black,'d8','h4',white,'Qh4#');
 await expect(white.locator('.panel h2')).toHaveText('Checkmate');
 await expect(black.locator('.panel h2')).toHaveText('Checkmate');
 await white.bringToFront();await white.locator('.sidebar [data-nav=Profile]').click();
 await black.bringToFront();await black.locator('.sidebar [data-nav=Profile]').click();
 await expect(white.locator('.count')).toHaveText('784');
 await expect(black.locator('.count')).toHaveText('816');
 await a.close();await b.close();
});
