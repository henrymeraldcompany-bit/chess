import {test,expect} from '@playwright/test';
test('installable chess, legal moves, and strongest bot offline after reload',async({page,context})=>{
 page.on('pageerror',e=>console.log('PAGE ERROR',e.message)); page.on('requestfailed',r=>console.log('REQUEST FAILED',r.url(),r.failure()?.errorText));
 await page.goto('/');
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await expect(page.locator('#splash')).toHaveCount(0);
 const manifest=await page.evaluate(async()=>await (await fetch(document.querySelector('link[rel=manifest]').href)).json());
 expect(manifest.display).toBe('standalone');
 await page.getByRole('button',{name:'Two players'}).click();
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
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await page.evaluate(()=>{window.testToasts=[];new MutationObserver(()=>{const t=document.querySelector('#toast');if(t)window.testToasts.push(t.textContent)}).observe(document.body,{childList:true,subtree:true})});
 await page.locator('#level').fill('40');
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
 await expect(page.locator('.board')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await expect(page.locator('.mobile-nav')).toBeVisible();
});
