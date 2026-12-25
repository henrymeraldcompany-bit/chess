import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreProfile,readProfileCache,saveProfileCache,mergeRestoredProfile} from '../src/profile-restore.js';
const p={uid:'alice',handle:'alice',displayName:'Alice',country:'NG',rating:1200,games:12,wins:7,draws:1,losses:4,computerRating:1450,computerGames:10};
const fail=async()=>{throw Error('Network down')};
test('ranked identity restores directly without Firestore and preserves ratings',async()=>{
 let read=false;const result=await restoreProfile({uid:'alice',rankedRead:async()=>p,identityRead:async()=>{read=true;throw Error('offline')}});
 assert.equal(read,false);assert.equal(result.rating,1200);assert.equal(result.computerRating,1450);assert.equal(result.profileStale,false);
});
test('only confirmed authoritative absence opens onboarding',async()=>{
 assert.equal(await restoreProfile({uid:'alice',rankedRead:async()=>null,identityRead:async()=>null}),null);
 await assert.rejects(restoreProfile({uid:'alice',rankedRead:fail,identityRead:async()=>null}),/could not be confirmed/);
 await assert.rejects(restoreProfile({uid:'alice',rankedRead:async()=>null,identityRead:fail}),/Network down/);
 await assert.rejects(restoreProfile({uid:'alice',rankedRead:async()=>undefined,identityRead:async()=>null}),/could not be confirmed/);
 await assert.rejects(restoreProfile({uid:'alice',rankedRead:async()=>({...p,uid:'bob'}),identityRead:async()=>null}),/could not be confirmed/);
});
test('Firestore-positive identity survives ranked outage and can sync later',async()=>{
 const identity={...p,rating:0,games:0};
 const stale=await restoreProfile({uid:'alice',rankedRead:fail,identityRead:async()=>identity,syncRanked:fail});
 assert.equal(stale.uid,'alice');assert.equal(stale.profileStale,true);assert.equal(stale.rankedUnavailable,true);assert.equal(stale.rating,null);
 assert.equal(mergeRestoredProfile(p,stale).rating,1200);
 const fresh=await restoreProfile({uid:'alice',rankedRead:async()=>null,identityRead:async()=>identity,syncRanked:async()=>p});
 assert.equal(fresh.rankUnavailable,undefined);assert.equal(fresh.rankedUnavailable,false);assert.equal(fresh.rating,1200);
});
test('hung lookup has bounded timeout and cannot appear missing',async()=>{
 await assert.rejects(restoreProfile({uid:'alice',rankedRead:async()=>null,identityRead:()=>new Promise(()=>{}),timeoutMs:20}),/taking longer/);
});
test('public cache is UID-scoped, does not store auth secrets, and never overwrites good stats with stale values',()=>{
 const map=new Map(),storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)};
 saveProfileCache(storage,{...p,token:'secret',email:'private@example.test'});
 const cached=readProfileCache(storage,'alice');assert.equal(cached.handle,'alice');assert.equal(cached.rating,1200);assert.equal(cached.profileStale,true);assert.equal(cached.token,undefined);assert.equal(cached.email,undefined);assert.equal(readProfileCache(storage,'bob'),null);
 saveProfileCache(storage,{...p,rating:0,profileStale:true});assert.equal(readProfileCache(storage,'alice').rating,1200);
});
