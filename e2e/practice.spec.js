import {test,expect} from '@playwright/test';
test('installable chess, legal moves, and strongest bot offline after reload',async({page,context})=>{
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message)); page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()?.errorText));
 await page.goto('/');
 await expect(page.locator('.level-card')).toHaveCount(60);
 await expect(page.locator('#splash')).toHaveCount(0);
 const manifest=await page.evaluate(async()=>await (await fetch(document.querySelector('link[rel=manifest]').href)).json());
 expect(manifest.display).toBe('standalone');
 await page.getByRole('button',{name:'Two players'}).click();
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await page.locator('[data-square=e2]').click();
 await expect(page.locator('[data-square=e4]')).toHaveClass(/legal/);
 await page.locator('[data-square=e4]').click();
 await expect(page.locator('.moves')).toContainText('e4');
 await page.getByRole('button',{name:'Undo'}).click();
 await expect(page.locator('[data-square=e2] .piece')).toHaveCount(1);
 await page.getByRole('button',{name:'Computer',exact:true}).click();
 await page.evaluate(async()=>{
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
 });
 await context.setOffline(true);
 await page.reload();
 await expect(page.locator('.level-card')).toHaveCount(60);
 await page.evaluate(()=>{window.testToasts=[];new MutationObserver(()=>{const t=document.querySelector('#toast');if(t)window.testToasts.push(t.textContent)}).observe(document.body,{childList:true,subtree:true})});
 await page.locator('[data-level="60"][data-series=practice]').click();
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await expect(page.locator('.count')).toHaveText('6000');
 await page.locator('[data-square=e2]').click();
 await page.locator('[data-square=e4]').click();
 await expect(page.locator('.moves span').nth(2)).not.toHaveText('',{timeout:40000});
 expect(await page.evaluate(()=>window.testToasts.join(' '))).not.toMatch(/fallback|unavailable|timed out/i);
 await expect(page.locator('.panel h2')).not.toContainText('Bot thinking');
 await expect(page.locator('.status')).toContainText('Offline');
});
test('hosting preview does not advertise enabled ranked challenges',async({page})=>{
 test.skip(process.env.E2E_EMULATORS==='true','Production preview only');
 await page.goto('/');
 await page.locator('.sidebar [data-nav=Online]').click();
 await expect(page.getByRole('heading',{name:'Ranked multiplayer is not live yet'})).toBeVisible();
 await expect(page.locator('[data-challenge]')).toHaveCount(0);
});

test('mobile layout fits small phone and shows branded splash',async({page})=>{
 await page.setViewportSize({width:360,height:780});
 await page.goto('/');
 await expect(page.locator('#splash small')).toHaveText('made by Gozie');
 await expect(page.locator('#splash')).toHaveCount(0);
 await expect(page.locator('.level-card')).toHaveCount(60);
 await page.locator('[data-level="1"]').click();
 await expect(page.locator('.board')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await expect(page.locator('.mobile-nav')).toBeVisible();
});

test('tournament requires a win and persists each unlock across reload',async({page})=>{
 // Script a legal opponent response to exercise actual UI/game adjudication
 // deterministically. The offline engine test above uses real Stockfish.
 await page.addInitScript(()=>{
  const RealWorker=window.Worker;
  window.Worker=class{
   constructor(url,opts){if(!String(url).includes('bot.worker'))return new RealWorker(url,opts);}
   terminate(){this.stopped=true}
   postMessage({id,fen}){const number=Number(fen.split(' ').at(-1));const move=({1:'e7e5',2:'b8c6',3:'g8f6'})[number];setTimeout(()=>{if(!this.stopped&&move)this.onmessage?.({data:{id,move}})},10)}
  };
 });
 await page.goto('/');
 await expect(page.locator('.level-card')).toHaveCount(60);
 await expect(page.locator('#level')).toHaveCount(0);
 await page.getByRole('button',{name:'Tournament Unlock the next stage'}).click();
 const stage=n=>page.locator(`[data-level="${n}"][data-series=tournament]`);
 await expect(stage(1)).toBeEnabled();await expect(stage(2)).toBeDisabled();await expect(stage(60)).toBeDisabled();
 await stage(1).click();await expect(page.getByRole('button',{name:'Undo'})).toBeDisabled();
 page.on('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Resign'}).click();
 await expect(page.getByText('Challenge not completed')).toBeVisible();await page.getByRole('button',{name:'Tournament ladder'}).click();
 await expect(stage(2)).toBeDisabled();await stage(1).click();
 async function move(f,t){await page.locator('[data-square='+f+']').click();await page.locator('[data-square='+t+']').click();}
 await move('e2','e4');await expect(page.locator('.moves')).toContainText('e5');
 await move('f1','c4');await expect(page.locator('.moves')).toContainText('Nc6');
 await move('d1','h5');await expect(page.locator('.moves')).toContainText('Nf6');
 await move('h5','f7');await expect(page.getByText('Stage 1 conquered!')).toBeVisible();
 await page.getByRole('button',{name:'Enter level 2'}).click();await expect(page.locator('.count')).toHaveText('200');
 await page.getByRole('button',{name:'Tournament ladder'}).click();
 await expect(stage(1)).toHaveClass(/won/);await expect(stage(2)).toBeEnabled();await expect(stage(3)).toBeDisabled();
 await page.reload();await page.getByRole('button',{name:'Tournament Unlock the next stage'}).click();
 await expect(page.getByText('1 of 60 stages won')).toBeVisible();await expect(stage(2)).toBeEnabled();await expect(stage(3)).toBeDisabled();
 await page.getByRole('button',{name:'Computer levels Play any opponent'}).click();
 await page.locator('[data-level="60"][data-series=practice]').click();
 await expect(page.locator('.count')).toHaveText('6000');
});

test.describe('Android-style system navigation',()=>{
 test.use({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
 test('Back and Forward restore nested screens and the existing board',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#splash')).toHaveCount(0);
  const nav=name=>page.locator('.mobile-nav [data-nav='+name+']');
  await nav('Online').click();
  await expect(page).toHaveURL(/#online$/);
  await page.getByRole('button',{name:'Your account'}).click();
  await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await page.getByRole('button',{name:'New player? Create account'}).click();
  await expect(page).toHaveURL(/#signup$/);
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#online$/);
  await page.goBack();
  await expect(page.getByRole('heading',{name:'All 60 levels'})).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#online$/);
  await page.goBack();
  await page.getByRole('button',{name:'Tournament Unlock the next stage'}).click();
  await expect(page).toHaveURL(/#tournament$/);
  await page.locator('[data-level="1"][data-series=tournament]').click();
  await expect(page).toHaveURL(/#game$/);
  await expect(page.locator('.board .sq')).toHaveCount(64);
  await page.locator('[data-square=e2]').click();
  await page.locator('[data-square=e4]').click();
  await expect(page.locator('.moves span').nth(2)).not.toHaveText('');
  await page.goBack();
  await expect(page.getByRole('heading',{name:'The GOZIE Cup'})).toBeVisible();
  await page.goForward();
  await expect(page.locator('.moves')).toContainText('e4');
  await page.goBack();
  await expect(page.getByRole('heading',{name:'The GOZIE Cup'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading',{name:'All 60 levels'})).toBeVisible();
 });
 test('Back dismisses pawn promotion before leaving the board',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#splash')).toHaveCount(0);
  await page.getByRole('button',{name:'Two players',exact:true}).click();
  async function move(f,t){await page.locator('[data-square='+f+']').click();await page.locator('[data-square='+t+']').click()}
  for(const [f,t] of [['a2','a4'],['h7','h5'],['a4','a5'],['h5','h4'],['a5','a6'],['h4','h3'],['a6','b7'],['h3','g2']])await move(f,t);
  await move('b7','a8');
  await expect(page.getByRole('dialog',{name:'Promote your pawn'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.board .sq')).toHaveCount(64);
  await expect(page.locator('[data-square=b7] .piece')).toBeVisible();
  await page.locator('[data-square=a8]').click();
  await page.getByRole('button',{name:'Promote to queen'}).click();
  await expect(page.locator('[data-square=a8] .piece')).toHaveText('♛');
  await page.goBack();
  await expect(page.getByRole('heading',{name:'All 60 levels'})).toBeVisible();
 });
});

test('offline service worker does not intercept Firebase reserved auth navigation',async({page,context})=>{
 await page.goto('/');
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}))});
 const authPage=await context.newPage();
 await context.setOffline(true);
 // A Firebase handler must fail normally offline, never display the app's
 // cached index.html as a fake OAuth handler.
 await expect(authPage.goto('/__/auth/handler')).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
 await expect(page.locator('.level-card')).toHaveCount(60);
});

test.describe('computer premoves',()=>{
 test.beforeEach(async({page})=>{
  // Hold only the opponent's legal reply to let a player genuinely queue
  // while it is the opponent's turn. Real board rules/client remain intact.
  await page.addInitScript(()=>{
   const RealWorker=window.Worker;
   window.Worker=class{
    constructor(url,opts){if(!String(url).includes('bot.worker'))return new RealWorker(url,opts)}
    terminate(){this.stopped=true}
    postMessage({id}){window.replyBot=move=>{if(!this.stopped)this.onmessage?.({data:{id,move}})}}
   };
  });
  await page.goto('/');await expect(page.locator('#splash')).toHaveCount(0);
  await page.locator('[data-level="1"][data-series=practice]').click();
 });
 test('queues, replaces, cancels and executes on the actual next turn',async({page})=>{
  const sq=s=>page.locator('[data-square='+s+']');
  await sq('e2').click();await sq('e4').click();
  await expect(page.locator('.panel h2')).toContainText('Bot thinking');
  await sq('g1').click();await expect(sq('f3')).toHaveClass(/premove-target/);await sq('f3').click();
  await expect(sq('g1')).toHaveClass(/queued-from/);await expect(sq('f3')).toHaveClass(/queued-to/);
  await page.keyboard.press('Escape');await expect(page.locator('.queued-from')).toHaveCount(0);
  await sq('g1').click();await sq('f3').click();
  await sq('d2').click();await sq('d4').click();
  await expect(sq('g1')).not.toHaveClass(/queued-from/);await expect(sq('d2')).toHaveClass(/queued-from/);
  await expect(page.locator('#premove-hint')).toContainText('d2 → d4');
  await page.evaluate(()=>window.replyBot('e7e5'));
  await expect(page.locator('.moves')).toContainText('d4');
  await expect(sq('d4')).toHaveClass(/last/);await expect(page.locator('.queued-from')).toHaveCount(0);
  await sq('g1').click();await sq('f3').click();await expect(sq('f3')).toHaveClass(/queued-to/);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(sq('f3')).not.toHaveClass(/queued-to/);
  await sq('g1').click();await sq('f3').click();await page.getByRole('button',{name:'Premoves on'}).click();
  await expect(page.locator('.queued-from')).toHaveCount(0);await sq('g1').click();await sq('f3').click();await expect(page.locator('.queued-from')).toHaveCount(0);
  await page.getByRole('button',{name:'Premoves off'}).click();await expect(page.getByRole('button',{name:'Premoves on'})).toBeVisible();
  await page.evaluate(()=>window.replyBot('d7d5'));await expect(page.locator('.moves')).toContainText('d5');
  await expect(page.locator('.moves')).not.toContainText('Nf3');
 });
 test('a speculative illegal capture is canceled and Black can queue the first reply',async({page})=>{
  const sq=s=>page.locator('[data-square='+s+']');
  await sq('e2').click();await sq('e4').click();await sq('e4').click();await sq('d5').click();
  await expect(sq('d5')).toHaveClass(/queued-to/);
  await page.evaluate(()=>window.replyBot('e7e5'));
  await expect(page.locator('#toast')).toContainText('Premove canceled');
  await expect(sq('e4').locator('.piece')).toHaveCount(1);
  await expect(page.locator('.moves')).not.toContainText('exd5');
  page.on('dialog',d=>d.accept());
  await page.locator('#color').selectOption('b');
  await expect(page.locator('.panel h2')).toContainText('Bot thinking');
  await sq('e7').click();await sq('e5').click();await expect(sq('e5')).toHaveClass(/queued-to/);
  await page.evaluate(()=>window.replyBot('e2e4'));await expect(page.locator('.moves')).toContainText('e5');
  await expect(sq('e5').locator('.piece.black')).toHaveCount(1);
  await expect(page.locator('.queued-from')).toHaveCount(0);
 });
});

test('existing 40-stage champions can continue into the new 60-stage Cup',async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('gozie-tournament-v1',JSON.stringify({completed:40})));
 await page.goto('/#tournament');
 await expect(page.getByText('40 of 60 stages won')).toBeVisible();
 await expect(page.locator('[data-series=tournament][data-level="40"]')).toBeEnabled();
 await expect(page.locator('[data-series=tournament][data-level="41"]')).toBeEnabled();
 await expect(page.locator('[data-series=tournament][data-level="42"]')).toBeDisabled();
 await expect(page.locator('[data-series=tournament][data-level="60"]')).toBeDisabled();
 await page.locator('[data-series=tournament][data-level="41"]').click();
 await expect(page.locator('.opponent-summary .count')).toHaveText('4100');
 await expect(page.locator('.opponent-summary')).toContainText('41/60');
});

test('level 60 retries an interrupted engine at the same strength, ignores stale replies and pauses clocks',async({page})=>{
 await page.addInitScript(()=>{
  const RealWorker=window.Worker;
  window.engineRequests=[];window.failEngine=true;
  window.Worker=class{
   constructor(url,opts){if(!String(url).includes('bot.worker'))return new RealWorker(url,opts)}
   terminate(){this.stopped=true}
   postMessage(data){
    const {id,fen,level}=data;
    window.engineRequests.push({id,fen,level,availableMs:data.availableMs});
    if(window.failEngine){
     setTimeout(()=>this.onmessage?.({data:{id,error:'Engine interrupted'}}),20);
     // Simulate an incorrectly delivered late result after the failure.
     setTimeout(()=>this.onmessage?.({data:{id,move:'e7e5'}}),80);
    }else setTimeout(()=>this.onmessage?.({data:{id,move:'e7e5'}}),80);
   }
  };
 });
 await page.goto('/');await expect(page.locator('#splash')).toHaveCount(0);
 await page.locator('[data-level="60"][data-series=practice]').click();await expect(page.locator('.count')).toHaveText('6000');
 await page.locator('[data-square=e2]').click();await page.locator('[data-square=e4]').click();
 await expect(page.locator('#clock-b')).toHaveText('ENGINE');
 const humanClock=await page.locator('#clock-w').innerText();
 await page.locator('[data-square=g1]').click();await page.locator('[data-square=f3]').click();
 await expect(page.locator('[data-square=f3]')).toHaveClass(/queued-to/);
 await expect(page.getByRole('button',{name:'Retry engine'})).toBeVisible({timeout:12000});
 await expect(page.locator('.panel h2')).toContainText('Engine paused');
 await expect(page.locator('.moves')).not.toContainText('e5');
 expect(await page.evaluate(()=>window.engineRequests.length)).toBe(3);
 expect(await page.evaluate(()=>window.engineRequests.every(r=>r.level===60&&r.fen===window.engineRequests[0].fen&&r.availableMs===Infinity))).toBeTruthy();
 await page.waitForTimeout(400);await expect(page.locator('#clock-w')).toHaveText(humanClock);
 expect(await page.evaluate(()=>window.engineRequests.length)).toBe(3);
 // Persisted premove remains attached to the actual position and runs only
 // after a successful legal reply, even following a failed retry budget.
 await page.evaluate(()=>{window.failEngine=false});
 await page.getByRole('button',{name:'Retry engine'}).click();
 await expect(page.locator('.moves')).toContainText('e5');
 await expect(page.locator('.moves')).toContainText('Nf3');
 await expect(page.locator('.queued-to')).toHaveCount(0);
 expect(await page.evaluate(()=>window.engineRequests[3].level)).toBe(60);
});
