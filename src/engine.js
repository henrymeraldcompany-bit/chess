import {Chess} from 'chess.js';
import {BEGINNER_MAX_LEVEL,validLevel,difficultyPoints} from './difficulty.js';

const val={p:100,n:320,b:330,r:500,q:900,k:0};
function evaluate(g,color){
 let score=0;const opening=Number(g.fen().split(' ').at(-1))<=12;
 for(const row of g.board())for(const p of row){
  if(!p)continue;
  const file=p.square.charCodeAt(0)-97,rank=Number(p.square[1])-1,center=7-Math.abs(file-3.5)-Math.abs(rank-3.5),advance=p.color==='w'?rank:7-rank;
  let positional=p.type==='p'?advance*5+center*5:p.type==='k'?-center*3:center*(p.type==='n'||p.type==='b'?8:3);
  if(opening){
   if(p.type==='p'){
    if((file===3||file===4)&&advance>=2)positional+=24;
    if((file===5||file===6||file===7)&&advance>=2)positional-=22;
   }else if(p.type==='n'||p.type==='b'){if(advance>=1)positional+=18}
   else if(p.type==='q'&&advance>=2)positional-=20;
   else if(p.type==='k'&&advance===0&&(file===6||file===2))positional+=25;
  }
  score+=(p.color===color?1:-1)*(val[p.type]+positional);
 }
 return score;
}
function search(g,depth,alpha,beta,color){
 if(g.isCheckmate())return g.turn()===color?-100000-depth:100000+depth;
 if(g.isDraw())return 0;
 if(!depth)return evaluate(g,color);
 const max=g.turn()===color;let best=max?-Infinity:Infinity;
 const ordered=g.moves({verbose:true}).sort((a,b)=>(val[b.captured]||0)-(val[a.captured]||0));
 for(const m of ordered){g.move(m);const score=search(g,depth-1,alpha,beta,color);g.undo();if(max){best=Math.max(best,score);alpha=Math.max(alpha,best)}else{best=Math.min(best,score);beta=Math.min(beta,best)}if(beta<=alpha)break}
 return best;
}
export function beginnerPreset(level){
 const l=Math.max(1,Math.min(BEGINNER_MAX_LEVEL,level));
 return {beginner:true,temperature:Math.round(600*.74**(l-1)),replyWeight:Math.max(0,(l-5)/7),lapse:.20*(1-(l-1)/11)};
}
// Sample moves based on visible chess ideas (development, captures, safety)
// rather than purely random moves. Increasing levels notice more tactical
// replies and become more selective; occasional mistakes remain deliberate.
export function beginnerMove(fen,level,rng=Math.random){
 const g=new Chess(fen),moves=g.moves({verbose:true});if(!moves.length)return null;
 const p=beginnerPreset(level),color=g.turn();
 if(rng()<p.lapse)return moves[Math.min(moves.length-1,Math.floor(rng()*moves.length))].lan;
 const scored=moves.map(m=>{
  g.move(m);const immediate=search(g,0,-Infinity,Infinity,color);
  const reply=p.replyWeight?search(g,1,-Infinity,Infinity,color):immediate;
  g.undo();
  const castle=m.flags.includes('k')||m.flags.includes('q')?35:0;
  return {move:m.lan,score:Math.max(-1800,Math.min(1800,immediate))*(1-p.replyWeight)+Math.max(-1800,Math.min(1800,reply))*p.replyWeight+castle};
 });
 const best=Math.max(...scored.map(m=>m.score)),weights=scored.map(m=>Math.exp((m.score-best)/p.temperature));
 let sample=Math.max(0,Math.min(.999999999,rng()))*weights.reduce((a,b)=>a+b,0);
 for(let i=0;i<weights.length;i++){sample-=weights[i];if(sample<=0)return scored[i].move}
 return scored.at(-1).move;
}
export function enginePreset(level){
 if(!validLevel(level))throw RangeError('Invalid computer level');
 if(level<=BEGINNER_MAX_LEVEL)return beginnerPreset(level);
 const points=difficultyPoints(level);
 if(level<=31)return{limited:true,elo:Math.max(1320,points),nodes:35000+(level-13)*8500,maxMs:3000};
 if(level<=40)return{limited:false,nodes:100000+(level-31)*120000,maxMs:3500+(level-32)*400};
 // Wider searches for the new engine-only tiers, bounded for free-tier CPU
 // and mobile responsiveness. Both nodes and wall-clock caps are increasing.
 return{limited:false,nodes:1180000+(level-40)*160000,maxMs:6700+(level-40)*465};
}
export function searchCommand(preset,availableMs=Infinity){
 const limit=Math.max(50,Math.min(preset.maxMs,Math.floor(availableMs)));
 return 'go nodes '+preset.nodes+' movetime '+limit;
}
