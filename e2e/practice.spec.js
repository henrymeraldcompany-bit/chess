import {test,expect} from '@playwright/test';
test('installable chess, legal moves, and strongest bot offline after reload',async({page,context})=>{
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message)); page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()?.errorText));
 await page.goto('/');
 await expect(page.locator('.level-card')).toHaveCount(40);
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
 await expect(page.locator('.level-card')).toHaveCount(40);
 await page.evaluate(()=>{window.testToasts=[];new MutationObserver(()=>{const t=document.querySelector('#toast');if(t)window.testToasts.push(t.textContent)}).observe(document.body,{childList:true,subtree:true})});
 await page.locator('[data-level="40"][data-series=practice]').click();
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await expect(page.locator('.count')).toHaveText('4000');
 await page.locator('[data-square=e2]').click();
 await page.locator('[data-square=e4]').click();
 await expect(page.locator('.moves span').nth(2)).not.toHaveText('',{timeout:30_000});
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
 await expect(page.locator('.level-card')).toHaveCount(40);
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
 await expect(page.locator('.level-card')).toHaveCount(40);
 await expect(page.locator('#level')).toHaveCount(0);
 await page.getByRole('button',{name:'Tournament Unlock the next stage'}).click();
 const stage=n=>page.locator(`[data-level="${n}"][data-series=tournament]`);
 await expect(stage(1)).toBeEnabled();await expect(stage(2)).toBeDisabled();await expect(stage(40)).toBeDisabled();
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
 await expect(page.getByText('1 of 40 stages won')).toBeVisible();await expect(stage(2)).toBeEnabled();await expect(stage(3)).toBeDisabled();
 await page.getByRole('button',{name:'Computer levels Play any opponent'}).click();
 await page.locator('[data-level="40"][data-series=practice]').click();
 await expect(page.locator('.count')).toHaveText('4000');
});
