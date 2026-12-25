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
 return {store,invoke,db,sql,transaction,advance:ms=>{clock+=ms}}
}
test('authoritative ranked game, legal moves, unique usernames, private games, one-time rating',()=>{
 const{invoke}=fixture();
 assert.equal(invoke('alice','profile').rating,0);assert.equal(invoke('bob','profile').rating,0);assert.equal(invoke('alice','topPlayers').length,0);
 assert.throws(()=>invoke('new','syncProfile',{handle:'alice',displayName:'New',country:'NG'}),/Username already taken/);
 assert.throws(()=>invoke('alice','createChallenge',{to:'bob',minutes:5},false),/Verify your email/);
 assert.equal(invoke('alice','findPlayers',{prefix:'bo'})[0].handle,'bobby');
 const c=invoke('alice','createChallenge',{to:'bob',minutes:5});
 assert.throws(()=>invoke('eve','respondChallenge',{id:c.id,accept:true}),/Challenge not found/);
 const {gameId}=invoke('bob','respondChallenge',{id:c.id,accept:true});
 assert.equal(invoke('alice','profile').rating,0);assert.equal(invoke('bob','profile').rating,0);
 assert.throws(()=>invoke('eve','game',{gameId}),/Game not found/);
 assert.throws(()=>invoke('bob','submitMove',{gameId,from:'a7',to:'a5',ply:0}),/not your turn/);
 assert.throws(()=>invoke('alice','submitMove',{gameId,from:'e2',to:'e5',ply:0}),/Illegal move/);
 for(const [ply,uid,from,to] of [[0,'alice','f2','f3'],[1,'bob','e7','e5'],[2,'alice','g2','g4'],[3,'bob','d8','h4']])invoke(uid,'submitMove',{gameId,from,to,ply});
 const g=invoke('alice','game',{gameId});assert.equal(g.status,'finished');assert.equal(g.result,'0-1');assert.equal(g.reason,'Checkmate');assert.equal(invoke('alice','profile').rating,784);assert.equal(invoke('bob','profile').rating,816);
 assert.throws(()=>invoke('bob','resign',{gameId}),/finished/);assert.equal(invoke('bob','profile').rating,816);
 assert.equal(invoke('alice','topPlayers')[0].handle,'bobby');assert.equal(invoke('eve','profile').rating,0);assert(!invoke('alice','topPlayers').some(p=>p.uid==='eve'));
});
test('server clock and one-time short-lived WebSocket tickets',()=>{
 const {invoke,store,advance}=fixture();let {ticket}=invoke('alice','ticket');assert.equal(store.consumeTicket(ticket),'alice');assert.throws(()=>store.consumeTicket(ticket),/Expired/);
 ({ticket}=invoke('bob','ticket'));advance(31000);assert.throws(()=>store.consumeTicket(ticket),/Expired/);
 const c=invoke('alice','createChallenge',{to:'bob',minutes:3});const {gameId}=invoke('bob','respondChallenge',{id:c.id,accept:true});assert.throws(()=>invoke('bob','claimTimeout',{gameId}),/Clock has not expired/);advance(180001);invoke('bob','claimTimeout',{gameId});assert.equal(invoke('alice','game',{gameId}).reason,'Time expired');
});

test('legacy 800 display migrates only accounts without any rated games',()=>{
 const {store,db,sql,transaction}=fixture();
 const a=store.profile('alice'),b=store.profile('bob');store.saveProfile({...a,rating:800});store.saveProfile({...b,rating:800,games:2,wins:1,losses:1});
 db.prepare("DELETE FROM settings WHERE name='zero-unrated-v1'").run();
 const migrated=new RankedStore(sql,transaction);
 assert.equal(migrated.profile('alice').rating,0);
 assert.equal(migrated.profile('alice').games,0);
 assert.equal(migrated.profile('bob').rating,800);
 assert.equal(migrated.profile('bob').games,2);
 assert.equal(migrated.dispatch('alice',true,'topPlayers').data[0].uid,'bob');
 assert.equal(new RankedStore(sql,transaction).profile('bob').rating,800);
});

test('rated computer result is authoritative, separate and applied once',()=>{
 const{invoke,store}=fixture();
 assert.throws(()=>invoke('alice','startComputer',{level:61,minutes:10,color:'w'}),/Invalid computer level/);
 assert.throws(()=>invoke('alice','startComputer',{level:60,minutes:10,color:'w'},false),/Verify your email/);
 const {gameId}=invoke('alice','startComputer',{level:20,minutes:10,color:'w'});
 assert.throws(()=>invoke('bob','game',{gameId}),/Game not found/);
 assert.throws(()=>invoke('alice','startComputer',{level:1,minutes:10,color:'w'}),/active match/);
 assert.equal(store.computerPosition('alice',gameId),null);
 invoke('alice','submitMove',{gameId,from:'f2',to:'f3',ply:0});
 assert.equal(store.computerPosition('alice',gameId).ply,1);
 assert.throws(()=>invoke('alice','submitMove',{gameId,from:'e7',to:'e5',ply:1}),/computer is thinking/);
 store.applyComputerMove('alice',gameId,1,'e7e5');
 assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5').changes,[]);
 invoke('alice','submitMove',{gameId,from:'g2',to:'g4',ply:2});
 store.applyComputerMove('alice',gameId,3,'d8h4');
 const g=invoke('alice','game',{gameId}),p=invoke('alice','profile');
 assert.equal(g.result,'0-1');assert.equal(g.status,'finished');assert.equal(p.computerGames,1);assert.equal(p.computerLosses,1);
 assert.equal(p.rating,0);assert.equal(p.games,0);assert.equal(p.computerRating,800);assert.equal(invoke('alice','topComputerPlayers')[0].uid,'alice');
 assert.throws(()=>invoke('alice','resign',{gameId}),/finished/);assert.equal(invoke('alice','profile').computerGames,1);
 const b=invoke('alice','startComputer',{level:1,minutes:10,color:'b'}).gameId;
 assert.equal(store.computerPosition('alice',b).ply,0);
 store.applyComputerMove('alice',b,0,'e2e4');invoke('alice','resign',{gameId:b});
 assert.equal(invoke('alice','profile').computerGames,2);
 assert.ok(invoke('alice','profile').computerRating<800);
});

test('new 60-tier ladder admits the final stages and freezes conservative opponent weights',()=>{
 const {invoke,advance}=fixture();
 let previous=0;
 for(let level=41;level<=60;level++){
  const {gameId}=invoke('alice','startComputer',{level,minutes:10,color:'w'});
  const g=invoke('alice','game',{gameId});assert.equal(g.black.rating,level*100);assert.ok(g.opponentRating>previous&&g.opponentRating<g.black.rating);previous=g.opponentRating;
  // Use distinct logical timestamps to avoid start-rate limiter during tests.
  advance(700000);
  invoke('alice','resign',{gameId});
 }
 assert.equal(invoke('alice','profile').computerGames,20);assert.equal(invoke('alice','profile').rating,0);
});

test('computer engine failures preserve position, rating and human clock and retry per ply',()=>{
 const {invoke,store,advance}=fixture();
 const {gameId}=invoke('alice','startComputer',{level:60,minutes:3,color:'w'});
 invoke('alice','submitMove',{gameId,from:'e2',to:'e4',ply:0});
 const original=invoke('alice','game',{gameId}),humanMs=original.clocks.w;
 const first=store.beginComputerAttempt('alice',gameId).position;assert.equal(first.level,60);assert.equal(first.ply,1);
 assert.equal(store.beginComputerAttempt('alice',gameId,true).position,null);
 assert.equal(invoke('alice','game',{gameId}).engineSearch.token,undefined);
 assert.equal(invoke('alice','game',{gameId}).engineSearch.phase,'thinking');
 assert.equal(store.computerJobs()[0].id,gameId);
 advance(20000);store.failComputerAttempt('alice',gameId,1,first.token);
 let game=invoke('alice','game',{gameId});assert.equal(game.engineSearch.phase,'retry');assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5',first.token).changes,[]);assert.deepEqual(game.moves,['e4']);assert.equal(game.clocks.w,humanMs);assert.equal(invoke('alice','profile').computerGames??0,0);
 assert.throws(()=>invoke('alice','claimTimeout',{gameId}),/computer is thinking/);
 assert.equal(store.beginComputerAttempt('alice',gameId).position,null);
 advance(500);const second=store.beginComputerAttempt('alice',gameId).position;assert.equal(second.level,60);assert.equal(second.fen,first.fen);assert.equal(second.attempts,2);
 assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5',first.token).changes,[]);
 assert.deepEqual(store.failComputerAttempt('alice',gameId,1,first.token).changes,[]);
 store.failComputerAttempt('alice',gameId,1,second.token);advance(1600);
 const third=store.beginComputerAttempt('alice',gameId).position;assert.equal(third.attempts,3);
 store.failComputerAttempt('alice',gameId,1,third.token);game=invoke('alice','game',{gameId});assert.equal(game.engineSearch.phase,'paused');assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5',third.token).changes,[]);assert.deepEqual(store.computerJobs(),[]);
 advance(180000);assert.equal(store.beginComputerAttempt('alice',gameId).position,null);assert.equal(game.clocks.w,humanMs);
 const manual=store.beginComputerAttempt('alice',gameId,true).position;assert.equal(manual.attempts,1);assert.equal(manual.level,60);
 assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5',third.token).changes,[]);
 store.applyComputerMove('alice',gameId,1,'e7e5',manual.token);
 game=invoke('alice','game',{gameId});assert.deepEqual(game.moves,['e4','e5']);assert.equal(game.turn,'w');assert.equal(game.clocks.w,humanMs);assert.equal(game.engineSearch,null);
 assert.equal(invoke('alice','profile').computerGames??0,0);assert.deepEqual(store.applyComputerMove('alice',gameId,1,'e7e5',manual.token).changes,[]);
});

test('interrupted search lease is recovered after state reload without duplicate moves',()=>{
 const {invoke,store,advance,sql,transaction}=fixture();
 const {gameId}=invoke('alice','startComputer',{level:60,minutes:5,color:'b'});
 const first=store.beginComputerAttempt('alice',gameId).position;
 const lease=invoke('alice','game',{gameId}).engineSearch.leaseUntil;
 advance(100000);
 const reloaded=new RankedStore(sql,transaction,()=>lease+100,()=> 'reload_retry');
 const second=reloaded.beginComputerAttempt('alice',gameId).position;
 assert.equal(second.attempts,2);assert.equal(second.ply,0);assert.equal(second.level,60);
 assert.deepEqual(reloaded.applyComputerMove('alice',gameId,0,'e2e4',first.token).changes,[]);
 reloaded.applyComputerMove('alice',gameId,0,'e2e4',second.token);
 const g=invoke('alice','game',{gameId});assert.deepEqual(g.moves,['e4']);assert.equal(g.clocks.b,300000);
 assert.deepEqual(reloaded.computerJobs(),[]);
});
