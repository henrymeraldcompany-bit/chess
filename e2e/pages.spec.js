import {test,expect} from '@playwright/test';

test('GitHub Pages subpath loads 40 levels, installs a scoped PWA and runs Stockfish offline',async({page,context})=>{
 test.skip(process.env.E2E_BASE_PATH!=='/chess/','Requires a Pages /chess/ build and preview');
 const expectPath=url=>expect(new URL(url).pathname).toMatch(/^\/chess\//);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/chess/');
 await expect(page.locator('#splash')).toHaveCount(0);
 await expect(page.locator('.level-card')).toHaveCount(40);
 await expect(page.getByRole('heading',{name:'Play chess'})).toBeVisible();
 const manifest=await page.evaluate(async()=>{
  const url=document.querySelector('link[rel=manifest]').href;
  const response=await fetch(url),manifest=await response.json();
  return {url,start:new URL(manifest.start_url,url).href,scope:new URL(manifest.scope,url).href,icons:manifest.icons.map(i=>new URL(i.src,url).href),display:manifest.display};
 });
 expectPath(manifest.url);expect(new URL(manifest.start).pathname).toBe('/chess/');expect(new URL(manifest.scope).pathname).toBe('/chess/');for(const url of manifest.icons)expectPath(url);expect(manifest.display).toBe('standalone');
 await page.goto('/chess/#profile');
 await expect(page.getByLabel('Email',{exact:true})).toBeVisible();
 await expect(page.getByLabel('Password',{exact:true})).toBeVisible();
 await page.goto('/chess/#tournament');
 await expect(page.getByText('0 of 40 stages won')).toBeVisible();
 await expect(page.locator('[data-series=tournament][data-level="2"]')).toBeDisabled();
 const sw=await page.evaluate(async()=>{
  const registration=await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
  const keys=await caches.keys();
  return {scope:registration.scope,script:navigator.serviceWorker.controller.scriptURL,keys};
 });
 expect(new URL(sw.scope).pathname).toBe('/chess/');expect(new URL(sw.script).pathname).toBe('/chess/sw.js');
 expect(sw.keys.some(key=>key.startsWith('gozie-/chess/:'))).toBeTruthy();
 await context.setOffline(true);
 await page.goto('/chess/');await page.reload();
 await expect(page.locator('.level-card')).toHaveCount(40);
 await page.evaluate(()=>{window.testToasts=[];new MutationObserver(()=>{const toast=document.querySelector('#toast');if(toast)window.testToasts.push(toast.textContent)}).observe(document.body,{childList:true,subtree:true})});
 await page.locator('[data-level="40"][data-series=practice]').click();
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await expect(page.locator('.count')).toHaveText('4000');
 await page.locator('[data-square=e2]').click();await page.locator('[data-square=e4]').click();
 await expect(page.locator('.moves span').nth(2)).not.toHaveText('',{timeout:30_000});
 expect(await page.evaluate(()=>window.testToasts.join(' '))).not.toMatch(/fallback|unavailable|timed out/i);
 await expect(page.locator('.status')).toContainText('Offline');
 expect(errors).toEqual([]);
});
