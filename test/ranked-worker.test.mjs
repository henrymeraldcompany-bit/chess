import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {RankedStore} from '../worker/core.js';
function fixture(){
 const db=new DatabaseSync(':memory:');let clock=Date.now(),serial=0;
 const sql={exec:(q,...a)=>db.prepare(q).all(...a)};
 const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
 const store=new RankedStore(sql,transaction,()=>clock,()=> 'test_'+(++serial));
 const invoke=(uid,m,d={},verified=true)=>store.dispatch(uid,verified,m,d).data;
 for(const [uid,handle] of [['alice','alice'],['bob','bobby'],['eve','evelyn']])invoke(uid,'syncProfile',{handle,displayName:uid,country:'NG',rating:4000});
 return {store,invoke,advance:ms=>{clock+=ms}}
}
test('authoritative ranked game, legal moves, unique usernames, private games, one-time rating',()=>{
 const{invoke}=fixture();
 assert.equal(invoke('alice','profile').rating,800);
 assert.throws(()=>invoke('new','syncProfile',{handle:'alice',displayName:'New',country:'NG'}),/Username already taken/);
 assert.throws(()=>invoke('alice','createChallenge',{to:'bob',minutes:5},false),/Verify your email/);
 assert.equal(invoke('alice','findPlayers',{prefix:'bo'})[0].handle,'bobby');
 const c=invoke('alice','createChallenge',{to:'bob',minutes:5});
 assert.throws(()=>invoke('eve','respondChallenge',{id:c.id,accept:true}),/Challenge not found/);
 const {gameId}=invoke('bob','respondChallenge',{id:c.id,accept:true});
 assert.throws(()=>invoke('eve','game',{gameId}),/Game not found/);
 assert.throws(()=>invoke('bob','submitMove',{gameId,from:'a7',to:'a5',ply:0}),/not your turn/);
 assert.throws(()=>invoke('alice','submitMove',{gameId,from:'e2',to:'e5',ply:0}),/Illegal move/);
 for(const [ply,uid,from,to] of [[0,'alice','f2','f3'],[1,'bob','e7','e5'],[2,'alice','g2','g4'],[3,'bob','d8','h4']])invoke(uid,'submitMove',{gameId,from,to,ply});
 const g=invoke('alice','game',{gameId});assert.equal(g.status,'finished');assert.equal(g.result,'0-1');assert.equal(g.reason,'Checkmate');assert.equal(invoke('alice','profile').rating,784);assert.equal(invoke('bob','profile').rating,816);
 assert.throws(()=>invoke('bob','resign',{gameId}),/finished/);assert.equal(invoke('bob','profile').rating,816);
 assert.equal(invoke('alice','topPlayers')[0].handle,'bobby');
});
test('server clock and one-time short-lived WebSocket tickets',()=>{
 const {invoke,store,advance}=fixture();let {ticket}=invoke('alice','ticket');assert.equal(store.consumeTicket(ticket),'alice');assert.throws(()=>store.consumeTicket(ticket),/Expired/);
 ({ticket}=invoke('bob','ticket'));advance(31000);assert.throws(()=>store.consumeTicket(ticket),/Expired/);
 const c=invoke('alice','createChallenge',{to:'bob',minutes:3});const {gameId}=invoke('bob','respondChallenge',{id:c.id,accept:true});assert.throws(()=>invoke('bob','claimTimeout',{gameId}),/Clock has not expired/);advance(180001);invoke('bob','claimTimeout',{gameId});assert.equal(invoke('alice','game',{gameId}).reason,'Time expired');
});
