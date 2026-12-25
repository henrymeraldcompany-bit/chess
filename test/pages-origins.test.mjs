import test from 'node:test';
import assert from 'node:assert/strict';
import {originAllowed} from '../worker/origins.js';

test('Worker allows only the official Pages owner and Firebase hosting origins',()=>{
 const request=origin=>new Request('https://ranked.example/api',{headers:{Origin:origin}});
 for(const origin of ['https://henrymeraldcompany-bit.github.io','https://gozie-chess.web.app','https://gozie-chess.firebaseapp.com']){
  assert.equal(originAllowed(request(origin),{}),true);
 }
 for(const origin of ['https://another-user.github.io','https://henrymeraldcompany-bit.github.io.evil.example','http://henrymeraldcompany-bit.github.io','https://henrymeraldcompany-bit.github.io:8443','null','http://127.0.0.1:4173']){
  assert.equal(originAllowed(request(origin),{}),false);
 }
 assert.equal(originAllowed(request('http://127.0.0.1:4173'),{TEST_MODE:'true'}),true);
 assert.equal(originAllowed(new Request('https://ranked.example/api'),{}),false);
});
