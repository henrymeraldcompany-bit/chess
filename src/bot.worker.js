import {Chess} from 'chess.js';
import {beginnerMove,enginePreset,searchCommand} from './engine.js';
import {ENGINE_BOOT_TIMEOUT,ENGINE_READY_TIMEOUT,ENGINE_STOP_GRACE,engineSearchGrace,validLan} from './engine-reliability.js';

let sf=null,active=null,timer=null;
function clearWatchdog(){clearTimeout(timer);timer=null}
function watchdog(job,ms,callback){
 clearWatchdog();timer=setTimeout(()=>{if(active===job)callback()},ms);
}
function resetEngine(){
 const engine=sf;sf=null;
 try{engine?.terminate()}catch{}
}
function fail(job,message='Engine temporarily unavailable'){
 if(active!==job)return;
 clearWatchdog();active=null;resetEngine();
 self.postMessage({id:job.id,error:message});
}
function legalMove(fen,lan){
 if(!validLan(lan))return false;
 try{return !!new Chess(fen).move({from:lan.slice(0,2),to:lan.slice(2,4),promotion:lan[4]})}catch{return false}
}
function finish(job,move){
 if(active!==job)return;
 if(!legalMove(job.fen,move)){fail(job,'Engine returned an invalid move');return}
 clearWatchdog();active=null;self.postMessage({id:job.id,move});
}
function launch(){
 if(sf)return sf;
 const engine=new Worker(new URL('../engine/stockfish.js',self.location.href));sf=engine;
 engine.onmessage=({data})=>{
  const job=active;if(sf!==engine||!job||typeof data!=='string')return;
  try{
   if(data==='uciok'&&job.stage==='uci'){
    job.stage='ready';
    const p=job.preset;
    engine.postMessage('setoption name UCI_LimitStrength value '+p.limited);
    if(p.limited)engine.postMessage('setoption name UCI_Elo value '+p.elo);
    watchdog(job,ENGINE_READY_TIMEOUT,()=>fail(job,'Engine initialization timed out'));
    engine.postMessage('isready');
   }else if(data==='readyok'&&job.stage==='ready'){
    job.stage='search';
    watchdog(job,(job.preset.maxMs||3000)+engineSearchGrace(job.preset),()=>{
     if(active!==job)return;
     job.stage='stopping';watchdog(job,ENGINE_STOP_GRACE,()=>fail(job,'Engine search did not finish'));
     try{engine.postMessage('stop')}catch{fail(job,'Engine search interrupted')}
    });
    engine.postMessage('position fen '+job.fen);
    engine.postMessage(searchCommand(job.preset,job.availableMs));
   }else if(data.startsWith('bestmove ')&&['search','stopping'].includes(job.stage)){
    finish(job,data.split(/\s+/)[1]);
   }
  }catch{fail(job)}
 };
 const broken=()=>{if(sf===engine&&active)fail(active);else if(sf===engine)resetEngine()};
 engine.onerror=broken;engine.onmessageerror=broken;
 return engine;
}
self.onmessage=({data})=>{
 const{fen,level,id,availableMs}=data||{};
 if(active){self.postMessage({id,error:'Engine is already searching'});return}
 let preset;try{preset=enginePreset(level)}catch{self.postMessage({id,error:'Invalid engine level'});return}
 if(preset.beginner){
  try{const move=beginnerMove(fen,level);self.postMessage(legalMove(fen,move)?{id,move}:{id,error:'Engine returned an invalid move'})}
  catch{self.postMessage({id,error:'Engine temporarily unavailable'})}
  return;
 }
 const job={fen,level,id,preset,availableMs,stage:'uci'};active=job;
 try{const engine=launch();watchdog(job,ENGINE_BOOT_TIMEOUT,()=>fail(job,'Engine startup timed out'));engine.postMessage('uci')}
 catch{fail(job)}
};
self.onmessageerror=()=>{if(active)fail(active)};
