import {test,expect} from '@playwright/test';

test('GitHub Pages subpath loads 60 levels, installs a scoped PWA and runs Stockfish offline',async({page,context})=>{
 test.skip(process.env.E2E_BASE_PATH!=='/chess/','Requires a Pages /chess/ build and preview');
 const expectPath=url=>expect(new URL(url).pathname).toMatch(/^\/chess\//);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/chess/');
 await expect(page.locator('#splash')).toHaveCount(0);
 await expect(page.locator('.level-card')).toHaveCount(60);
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
 await expect(page.getByText('0 of 60 stages won')).toBeVisible();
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
 await expect(page.locator('.level-card')).toHaveCount(60);
 await page.evaluate(()=>{window.testToasts=[];new MutationObserver(()=>{const toast=document.querySelector('#toast');if(toast)window.testToasts.push(toast.textContent)}).observe(document.body,{childList:true,subtree:true})});
 await page.locator('[data-level="60"][data-series=practice]').click();
 await expect(page.locator('.board .sq')).toHaveCount(64);
 await expect(page.locator('.count')).toHaveText('6000');
 await page.locator('[data-square=e2]').click();await page.locator('[data-square=e4]').click();
 await expect(page.locator('.moves span').nth(2)).not.toHaveText('',{timeout:40000});
 expect(await page.evaluate(()=>window.testToasts.join(' '))).not.toMatch(/fallback|unavailable|timed out/i);
 await expect(page.locator('.status')).toContainText('Offline');
 expect(errors).toEqual([]);
});

test('a Google callback on the GitHub app is scrubbed and an unverified response cannot sign in',async({browser,baseURL})=>{
 test.skip(process.env.E2E_BASE_PATH!=='/chess/','Requires a Pages /chess/ build');
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const host='https://henrymeraldcompany-bit.github.io';
 try{
  await context.route(host+'/chess/**',async route=>{
   const original=new URL(route.request().url());
   const response=await route.fetch({url:baseURL+original.pathname+original.search});
   await route.fulfill({response});
  });
  const page=await context.newPage();
  await page.goto(host+'/chess/#id_token=invalid-token&state=uninitiated');
  await expect(page).toHaveURL(host+'/chess/#profile');
  await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await expect(page.getByRole('alert').filter({hasText:'could not be verified or has expired'})).toBeVisible();
  await expect(page.getByLabel('Email',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled();
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('invalid-token');
 }finally{await context.close()}
});

test('same-tab Google flow opens the chooser without a popup and rejects an invalid return',async({browser,baseURL})=>{
 test.skip(process.env.E2E_GOOGLE_REDIRECT_READY!=='true','Requires a build with the direct callback enabled');
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const host='https://henrymeraldcompany-bit.github.io';
 try{
  await context.route(host+'/chess/**',async route=>{
   const original=new URL(route.request().url());
   const response=await route.fetch({url:baseURL+original.pathname+original.search});
   await route.fulfill({response});
  });
  let oauthRequest;
  await context.route('https://accounts.google.com/o/oauth2/v2/auth?**',async route=>{
   oauthRequest=new URL(route.request().url());
   await route.fulfill({status:200,contentType:'text/html',body:'<h1>Test Google chooser</h1>'});
  });
  const page=await context.newPage();
  await page.goto(host+'/chess/#profile');
  // Explicitly deny any window-opening attempt; the same tab must navigate.
  await page.evaluate(()=>{window.open=()=>null});
  await page.getByRole('button',{name:'Continue with Google'}).click();
  await expect(page.getByRole('heading',{name:'Test Google chooser'})).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  expect(oauthRequest.searchParams.get('redirect_uri')).toBe(host+'/chess/');
  expect(oauthRequest.searchParams.get('response_type')).toBe('id_token');
  expect(oauthRequest.searchParams.get('nonce')).toMatch(/^[0-9a-f]{64}$/);
  const state=oauthRequest.searchParams.get('state');
  expect(state).toMatch(/^[0-9a-f]{64}$/);
  await page.goto(host+'/chess/#'+new URLSearchParams({id_token:'invalid-token',state}));
  await expect(page).toHaveURL(host+'/chess/#profile');
  await expect(page.getByRole('alert').filter({hasText:'could not be verified or has expired'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled();
 }finally{await context.close()}
});
