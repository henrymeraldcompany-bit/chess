import test from 'node:test';import assert from 'node:assert/strict';import {Chess} from 'chess.js';import{levels,gameFrom,outcome,elo,countryList,flag}from '../src/core.js';import{beginnerMove,enginePreset}from '../src/engine.js';
test('40 difficulty tiers exactly 100–4000',()=>{assert.equal(levels.length,40);levels.forEach((v,i)=>assert.equal(v.points,(i+1)*100));assert.equal(enginePreset(14).elo,1400);assert.equal(enginePreset(40).limited,false)});
test('legal computer move at every beginner level',()=>{const g=new Chess();for(let i=1;i<=13;i++){const m=beginnerMove(g.fen(),i,()=>.4);assert.ok(g.moves({verbose:true}).some(x=>x.lan===m))}});
test('fools mate and replay',()=>{const g=gameFrom(['f3','e5','g4','Qh4#']);assert.deepEqual(outcome(g),{result:'0-1',reason:'Checkmate'})});
test('special moves and draw',()=>{const g=gameFrom(['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8']);assert.equal(outcome(g).reason,'Threefold repetition');const p=new Chess('7k/P7/8/8/8/8/8/7K w - - 0 1');p.move({from:'a7',to:'a8',promotion:'n'});assert.equal(p.get('a8').type,'n')});
test('rating and countries',()=>{assert.equal(elo(800,800,1),16);assert.equal(elo(800,800,0),-16);assert.ok(countryList().length>=249);assert.equal(flag('NG'),'🇳🇬')});

test('tournament progression is contiguous, only wins unlock and replays cannot skip',async()=>{
 const {normaliseTournamentProgress,tournamentStage,advanceTournament}=await import('../src/core.js');
 let p=normaliseTournamentProgress({completed:0});
 assert.equal(tournamentStage(p,1),'available');assert.equal(tournamentStage(p,2),'locked');
 assert.deepEqual(advanceTournament(p,1,'0-1','w'),p);
 assert.deepEqual(advanceTournament(p,1,'½-½','w'),p);
 assert.deepEqual(advanceTournament(p,10,'1-0','w'),p);
 p=advanceTournament(p,1,'1-0','w');assert.deepEqual(p,{completed:1});
 assert.equal(tournamentStage(p,1),'won');assert.equal(tournamentStage(p,2),'available');assert.equal(tournamentStage(p,3),'locked');
 assert.deepEqual(advanceTournament(p,1,'1-0','w'),p);
 p=advanceTournament(p,2,'0-1','b');assert.equal(p.completed,2);
 assert.deepEqual(normaliseTournamentProgress({completed:99}),{completed:40});
 assert.deepEqual(normaliseTournamentProgress({completed:'bad'}),{completed:0});
 assert.deepEqual(advanceTournament({completed:39},40,'1-0','w'),{completed:40});
});
