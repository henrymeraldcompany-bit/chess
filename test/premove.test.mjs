import test from 'node:test';import assert from 'node:assert/strict';import {Chess} from 'chess.js';
import {gameFrom} from '../src/core.js';
import {premoveTargets,createPremove,resolvePremove,reconcileBoard,classifySnapshot} from '../src/premove.js';
test('premove geometry supports both colors and speculative pawn captures while rejecting impossible paths',()=>{
 const g=gameFrom(['e4']);
 assert(premoveTargets(g,'g1','w').includes('f3'));
 assert(!premoveTargets(g,'g1','w').includes('g3'));
 assert(!premoveTargets(g,'a1','w').includes('a5'));
 assert(premoveTargets(g,'e4','w').includes('d5'));
 assert.equal(createPremove(g,'e7','e5','w'),null);
 const black=gameFrom(['e4','e5']);
 assert(premoveTargets(black,'d7','b').includes('d5'));
});
test('queued move executes exactly once only when legal in actual position',()=>{
 const g=gameFrom(['e4']);const queued=createPremove(g,'g1','f3','w');
 assert.equal(resolvePremove(g,queued,'w'),null);g.move('e5');
 const move=resolvePremove(g,queued,'w');assert.deepEqual(move,{from:'g1',to:'f3',promotion:undefined});g.move(move);
 assert.equal(resolvePremove(g,queued,'w'),null);
 const capture=gameFrom(['e4']);const q=createPremove(capture,'e4','d5','w');capture.move('e5');assert.equal(resolvePremove(capture,q,'w'),null);
 const valid=gameFrom(['e4']);const q2=createPremove(valid,'e4','d5','w');valid.move('d5');assert.equal(resolvePremove(valid,q2,'w').to,'d5');
});
test('premove promotion is auto-queen; moved or captured pieces and self-check invalidate queued moves',()=>{
 const promo=new Chess('7k/P7/8/8/8/8/8/7K b - - 0 1');const q=createPremove(promo,'a7','a8','w');assert.equal(q.promotion,'q');
 promo.move('Kg7');assert.equal(resolvePremove(promo,q,'w').promotion,'q');
 const check=new Chess('4k3/8/8/8/8/8/4r3/4K2R b - - 0 1');const p=createPremove(check,'h1','h2','w');check.move('Re3+');assert.equal(resolvePremove(check,p,'w'),null);
});
test('authoritative snapshot appends opponent responses, ignores old revisions and resolves optimistic conflict',()=>{
 const game=gameFrom(['e4']);const pending={gameId:'g1',ply:0,san:'e4'},before={id:'g1',moves:[],status:'active'};
 assert.equal(classifySnapshot(before,pending,before),'pending');
 const reply={id:'g1',moves:['e4','e5'],status:'active'};
 assert.equal(classifySnapshot(before,pending,reply),'confirmed');assert.equal(reconcileBoard(game,reply.moves),game);assert.deepEqual(game.history(),reply.moves);
 assert.equal(classifySnapshot(reply,null,before),'ignore');
 assert.equal(classifySnapshot(reply,null,{...reply}),'duplicate');
 const conflict={id:'g1',moves:['d4'],status:'active'};assert.equal(classifySnapshot(before,pending,conflict),'conflict');assert.deepEqual(reconcileBoard(game,conflict.moves).history(),['d4']);
 assert.equal(classifySnapshot(before,pending,{...before,status:'finished'}),'conflict');
});
