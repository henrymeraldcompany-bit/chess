import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlayerSearch} from '../src/player-search.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const p=(uid,handle)=>({uid,handle,displayName:handle,rating:0,country:'NG'});
test('debounced case-insensitive suggestions, selection and explicit exact search',async()=>{
 const calls=[];const s=createPlayerSearch({active:()=> 'me',find:async q=>{calls.push(q);return [p('me','gozie'),p('other','gozierook'),p('third','gozieking')]},change:()=>{},delay:10});
 s.search('G');s.search('@Go');s.search('@GOZ');await wait(30);
 assert.deepEqual(calls,['goz']);assert.deepEqual(s.state.players.map(x=>x.uid),['other','third']);assert.equal(s.state.selected,null);
 s.select('third');assert.equal(s.state.selected.handle,'gozieking');
 s.search('GOZIEROOK',true);await wait(0);assert.equal(s.state.selected.uid,'other');
 s.search('');assert.equal(s.state.status,'idle');assert.deepEqual(s.state.players,[]);
});
test('late responses cannot replace newer results or leak across account changes',async()=>{
 const pending=[];let uid='me';
 const s=createPlayerSearch({active:()=>uid,find:q=>new Promise(resolve=>pending.push({q,resolve})),change:()=>{},delay:0});
 s.search('a',true);s.search('b',true);
 pending[1].resolve([p('b','black')]);await wait(0);pending[0].resolve([p('a','alice')]);await wait(0);
 assert.equal(s.state.players[0].uid,'b');
 s.search('a',true);uid='another';s.reset();pending[2].resolve([p('a','alice')]);await wait(0);assert.equal(s.state.status,'idle');
});
test('empty, invalid, failure and timeout states clear stale suggestions',async()=>{
 let mode='empty';const s=createPlayerSearch({active:()=> 'me',find:async()=>{if(mode==='error')throw Error('network');if(mode==='hang')return new Promise(()=>{});return []},change:()=>{},timeout:15});
 s.search('x!',true);assert.equal(s.state.status,'invalid');
 s.search('x',true);await wait(0);assert.equal(s.state.status,'empty');
 mode='error';s.search('x',true);await wait(0);assert.equal(s.state.status,'error');
 mode='hang';s.search('x',true);await wait(30);assert.equal(s.state.status,'error');
});
