import test from 'node:test';
import assert from 'node:assert/strict';
import {canUseLocalStorage,createSessionPreparation,emailSignInMessage} from '../src/auth-session.js';
test('storage probe writes and removes only a harmless marker',()=>{
 const store=new Map(),storage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)};
 assert.equal(canUseLocalStorage(storage,()=> 'probe'),true);assert.equal(store.size,0);
 assert.equal(canUseLocalStorage({setItem(){throw Error('denied')}},()=> 'probe'),false);
});
test('session persistence waits for auth restoration and deduplicates requests',async()=>{
 let readyRelease,localCalls=0;const prepare=createSessionPreparation({ready:()=>new Promise(r=>readyRelease=r),localAvailable:()=>true,setLocal:()=>{localCalls++}});
 const a=prepare(),b=prepare();assert.equal(a,b);assert.equal(localCalls,0);
 readyRelease();assert.deepEqual(await a,{mode:'local'});assert.equal(localCalls,1);
 assert.deepEqual(await prepare(),{mode:'local'});assert.equal(localCalls,1);
});
test('blocked browser storage never forces logout or blocks the supported SDK fallback',async()=>{
 let calls=0;
 const unavailable=createSessionPreparation({ready:async()=>{},localAvailable:()=>false,setLocal:()=>{calls++}});
 assert.deepEqual(await unavailable(),{mode:'browser-managed'});assert.equal(calls,0);
 const failing=createSessionPreparation({ready:async()=>{},localAvailable:()=>true,setLocal:async()=>{throw Error('quota')}});
 assert.deepEqual(await failing(),{mode:'browser-managed'});
});
test('sign-in errors are actionable and do not expose raw SDK messages',()=>{
 assert.match(emailSignInMessage({code:'auth/invalid-credential'}),/incorrect/);
 assert.match(emailSignInMessage({code:'auth/email-already-in-use'},true),/already has an account/);
 assert.match(emailSignInMessage({code:'auth/network-request-failed'}),/connection/);
 assert.match(emailSignInMessage({code:'auth/web-storage-unsupported'}),/browser/);
});
