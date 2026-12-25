import {Chess} from 'chess.js';
import factory from './stockfish-factory.generated.js';
import wasm from '../node_modules/stockfish/bin/stockfish-19-lite-single.wasm';
import {beginnerMove,enginePreset,searchCommand} from '../src/engine.js';
import {validLevel} from '../src/difficulty.js';
import {serverSearchTimeout,validLan} from '../src/engine-reliability.js';
import {DurableObject} from 'cloudflare:workers';

function legalMove(fen,move){
 if(!validLan(move))return false;
 try{return !!new Chess(fen).move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]})}catch{return false}
}
export class BotEngine extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.queue=Promise.resolve();this.engine=null}
 async fetch(req){
  let fen,level;try{({fen,level}=await req.json());if(!validLevel(level)||typeof fen!=='string'||fen.length>200)throw Error('Invalid position');new Chess(fen)}catch{return Response.json({error:'Invalid position'},{status:400})}
  const p=enginePreset(level);
  if(p.beginner){try{const move=beginnerMove(fen,level);if(!legalMove(fen,move))throw Error('Invalid engine move');return Response.json({move})}catch{return Response.json({error:'Computer temporarily unavailable'},{status:503})}}
  const job=this.queue.then(async()=>{
   let best=null,sf=null,timer=null,expired=false;
   const search=(async()=>{
    // Do not publish a late-initialized instance after the watchdog expires.
    sf=this.engine||await factory({instantiateWasm:(imports,ready)=>{const instance=new WebAssembly.Instance(wasm,imports);ready(instance);return instance.exports},listener:()=>{}});
    if(expired)throw Error('Engine initialization expired');
    this.engine=sf;
    sf.listener=line=>{if(!expired&&typeof line==='string'&&line.startsWith('bestmove '))best=line.split(/\s+/)[1]};
    const cmd=(s,async=false)=>sf.ccall('command',null,['string'],[s],{async});
    cmd('setoption name Hash value 8');cmd('ucinewgame');cmd('setoption name UCI_LimitStrength value '+p.limited);
    if(p.limited)cmd('setoption name UCI_Elo value '+p.elo);
    cmd('position fen '+fen);
    await cmd(searchCommand(p),true);
    if(expired||!legalMove(fen,best))throw Error('Engine did not return a legal move');
    return best;
   })();
   try{return await Promise.race([search,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Engine search deadline exceeded')),serverSearchTimeout(p)-1000)})])}
   catch(e){
    expired=true;
    if(sf)sf.listener=()=>{};
    // Never reuse a potentially corrupted or hung WASM instance.
    this.engine=null;throw e;
   }finally{clearTimeout(timer)}
  });
  this.queue=job.catch(()=>{});
  try{return Response.json({move:await job})}catch(e){console.error('Computer engine failed',e?.message||'unavailable');return Response.json({error:'Computer temporarily unavailable'},{status:503})}
 }
}
