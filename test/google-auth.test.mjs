import test from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleSignIn,googleSignInMessage,beginGoogleRedirect,consumeGoogleCallback,isGoogleCallback,GOOGLE_CALLBACK,GOOGLE_CLIENT_ID} from '../src/google-auth.js';

const now=1700000000000;
function storage(){const data=new Map();return{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}}
function transaction(opts={}){
 const local=storage(),session=storage(),storageList=[local,session],values=['random-state','random-nonce'];
 const url=new URL(beginGoogleRedirect({storageList,now,generate:()=>values.shift(),...opts}));
 return {url,storageList};
}
function fixtureToken(claims={}){
 // Deliberately synthetic. Only Firebase may validate a real signature.
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 return [encode({alg:'RS256'}),encode({nonce:'random-nonce',aud:GOOGLE_CLIENT_ID,iss:'https://accounts.google.com',exp:now/1000+300,...claims}),'synthetic-signature'].join('.');
}
function callback(token=fixtureToken(),state='random-state'){return '#'+new URLSearchParams({id_token:token,state})}

test('same-tab Google redirect is scoped to the official Pages callback and requests no access token',()=>{
 const {url}=transaction();
 assert.equal(url.origin,'https://accounts.google.com');
 assert.equal(url.searchParams.get('redirect_uri'),GOOGLE_CALLBACK);
 assert.equal(url.searchParams.get('client_id'),GOOGLE_CLIENT_ID);
 assert.equal(url.searchParams.get('response_type'),'id_token');
 assert.equal(url.searchParams.get('scope'),'openid email profile');
 assert.equal(url.searchParams.get('state'),'random-state');
 assert.equal(url.searchParams.get('nonce'),'random-nonce');
});
test('callback validates nonce, audience, issuer and expiry; token can only be consumed once',()=>{
 const {storageList}=transaction();
 const token=fixtureToken();
 assert.equal(consumeGoogleCallback(callback(token),{storageList,now}),token);
 assert.throws(()=>consumeGoogleCallback(callback(token),{storageList,now}),{code:'auth/google-invalid-return'});
 for(const claims of [{nonce:'other'},{aud:'other'},{iss:'other'},{exp:now/1000-1}]){
  const t=transaction();
  assert.throws(()=>consumeGoogleCallback(callback(fixtureToken(claims)),{storageList:t.storageList,now}),{code:'auth/google-invalid-return'});
 }
});
test('rejects uninitiated, wrong-state, repeated, expired and denied callbacks',()=>{
 assert.equal(isGoogleCallback('#profile'),false);
 assert.equal(consumeGoogleCallback('#profile',{storageList:[],now}),null);
 assert.throws(()=>consumeGoogleCallback(callback(),{storageList:[],now}),{code:'auth/google-invalid-return'});
 const t=transaction();
 assert.throws(()=>consumeGoogleCallback(callback(fixtureToken(),'unrelated'),{storageList:t.storageList,now}),{code:'auth/google-invalid-return'});
 assert.throws(()=>consumeGoogleCallback(callback(),{storageList:t.storageList,now:now+601000}),{code:'auth/google-invalid-return'});
 const denied=transaction();
 assert.throws(()=>consumeGoogleCallback('#error=access_denied&state=random-state',{storageList:denied.storageList,now}),{code:'auth/popup-closed-by-user'});
 assert.throws(()=>consumeGoogleCallback(callback(),{storageList:denied.storageList,now}),{code:'auth/google-invalid-return'});
 const dup=transaction();
 assert.throws(()=>consumeGoogleCallback(callback()+'&state=random-state',{storageList:dup.storageList,now}),{code:'auth/google-invalid-return'});
});
test('storage failure never starts an unverifiable redirect',()=>{
 assert.throws(()=>beginGoogleRedirect({storageList:[],now}),{code:'auth/web-storage-unsupported'});
});
test('single-flight sign-in deduplicates repeated taps and can retry after a failure',async()=>{
 let release,calls=0,popup=0;const signIn=createGoogleSignIn({preferRedirect:true,redirect:()=>{calls++;return new Promise(r=>release=r)},popup:()=>{popup++}});
 const one=signIn(),two=signIn();assert.equal(one,two);assert.equal(calls,1);assert.equal(popup,0);release('ok');assert.equal(await two,'ok');
 const next=signIn();assert.equal(calls,2);release('ok');await next;
 let count=0;const fallback=createGoogleSignIn({preferRedirect:false,redirect:()=>assert.fail('redirect'),popup:()=>{count++;return Promise.reject({code:'auth/cancelled-popup-request'})}});
 await assert.rejects(fallback(),e=>e.code==='auth/cancelled-popup-request');await assert.rejects(fallback());assert.equal(count,2);
 assert.match(googleSignInMessage({code:'auth/popup-blocked'}),/GitHub Pages/);
});
