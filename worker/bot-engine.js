import factory from './stockfish-factory.generated.js';
import wasm from '../node_modules/stockfish/bin/stockfish-19-lite-single.wasm';
import {beginnerMove,enginePreset,searchCommand} from '../src/engine.js';
import {validLevel} from '../src/difficulty.js';
import {DurableObject} from 'cloudflare:workers';
export class BotEngine extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.queue=Promise.resolve();this.engine=null}
 async fetch(req){
  const {fen,level}=await req.json();
  if(!validLevel(level)||typeof fen!=='string')return Response.json({error:'Invalid position'},{status:400});
  const p=enginePreset(level);
  if(p.beginner)return Response.json({move:beginnerMove(fen,level)});
  const job=this.queue.then(async()=>{
   let best=null;
   if(!this.engine)this.engine=await factory({instantiateWasm:(imports,ready)=>{const instance=new WebAssembly.Instance(wasm,imports);ready(instance);return instance.exports},listener:()=>{}});
   const sf=this.engine;sf.listener=line=>{if(line.startsWith('bestmove '))best=line.split(' ')[1]};
   const cmd=(s,async=false)=>sf.ccall('command',null,['string'],[s],{async});
   cmd('setoption name Hash value 8');cmd('ucinewgame');
   cmd('setoption name UCI_LimitStrength value '+p.limited);
   if(p.limited)cmd('setoption name UCI_Elo value '+p.elo);
   cmd('position fen '+fen);
   // Use the same bounded node budgets as the offline 60-level ladder.
   await cmd(searchCommand(p),true);
   if(!best||! /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best))throw Error('Engine did not return a move');
   return best;
  });
  this.queue=job.catch(()=>{this.engine=null});
  try{return Response.json({move:await job})}catch(e){console.error('Computer engine failed',e);return Response.json({error:'Computer temporarily unavailable'},{status:503})}
 }
}
