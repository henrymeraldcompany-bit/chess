import test from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleSignIn,useGoogleRedirect,googleSignInMessage,needsGoogleAlias} from '../src/google-auth.js';
test('Firebase hosted Google auth uses redirect and deduplicates repeated taps',async()=>{
 assert(useGoogleRedirect('gozie-chess.web.app'));assert(useGoogleRedirect('gozie-chess.firebaseapp.com'));assert(!useGoogleRedirect('127.0.0.1'));
 let release,calls=0,popup=0;const signIn=createGoogleSignIn({preferRedirect:true,redirect:()=>{calls++;return new Promise(r=>release=r)},popup:()=>{popup++}});
 const one=signIn(),two=signIn();assert.equal(one,two);assert.equal(calls,1);assert.equal(popup,0);release('ok');assert.equal(await two,'ok');
 const next=signIn();assert.equal(calls,2);release('ok');await next;
});
test('local emulator popup does not expose Firebase error codes to player',async()=>{
 let count=0;const signIn=createGoogleSignIn({preferRedirect:false,redirect:()=>assert.fail('redirect'),popup:()=>{count++;return Promise.reject({code:'auth/cancelled-popup-request'})}});
 await assert.rejects(signIn(),e=>e.code==='auth/cancelled-popup-request');await assert.rejects(signIn());assert.equal(count,2);assert.match(googleSignInMessage({code:'auth/cancelled-popup-request'}),/try again/i);
});

test('unconfigured primary callback goes to same-project Firebase auth host until authorized',()=>{
 assert(needsGoogleAlias('gozie-chess.web.app'));
 assert(!needsGoogleAlias('gozie-chess.web.app',true));
 assert(!needsGoogleAlias('gozie-chess.firebaseapp.com'));
 assert(!needsGoogleAlias('127.0.0.1'));
});

test('GitHub Pages uses the official Firebase auth host regardless of primary callback setting',()=>{
 assert(needsGoogleAlias('henrymeraldcompany-bit.github.io'));
 assert(needsGoogleAlias('henrymeraldcompany-bit.github.io',true));
 assert(!useGoogleRedirect('henrymeraldcompany-bit.github.io'));
 assert(!needsGoogleAlias('example.github.io'));
});
