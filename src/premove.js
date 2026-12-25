import {gameFrom} from './core.js';
const squarePattern=/^[a-h][1-8]$/;
const point=s=>[s.charCodeAt(0)-97,Number(s[1])-1];
const square=(f,r)=>String.fromCharCode(97+f)+(r+1);
const moveset=(game,from,color,to)=>{
 if(!squarePattern.test(from)||!squarePattern.test(to)||from===to)return false;
 const piece=game.get(from);if(!piece||piece.color!==color)return false;
 const [fx,fy]=point(from),[tx,ty]=point(to),dx=tx-fx,dy=ty-fy;
 const x=Math.abs(dx),y=Math.abs(dy),target=game.get(to);
 if(piece.type==='n')return x*y===2;
 if(piece.type==='p'){
  const d=color==='w'?1:-1;
  if(x===1&&dy===d)return true; // speculative capture, including en passant
  if(dx||target?.color===color)return false;
  if(dy===d)return true;
  const middle=game.get(square(fx,fy+d));
  return dy===2*d&&fy===(color==='w'?1:6)&&!middle;
 }
 if(piece.type==='k'){
  if(Math.max(x,y)===1)return true;
  if(dy||x!==2||fx!==4||fy!==(color==='w'?0:7))return false;
  const castling=game.getCastlingRights(color);
  if(dx>0&&!castling.k||dx<0&&!castling.q)return false;
  // A castling premove may only be attempted along an open path.
  for(let f=fx+Math.sign(dx);f!==(dx>0?7:0);f+=Math.sign(dx))if(game.get(square(f,fy)))return false;
  return true;
 }
 const diagonal=x===y&&x>0,straight=(dx===0)!==(dy===0);
 if(piece.type==='b'&&!diagonal||piece.type==='r'&&!straight||piece.type==='q'&&!diagonal&&!straight)return false;
 if(!['b','r','q'].includes(piece.type))return false;
 // An opponent may move one blocking piece before our turn. Own pieces on
 // intervening squares cannot be moved by the opponent. Destination squares
 // occupied by an own piece are allowed for speculative recaptures.
 const steps=Math.max(x,y);let enemyBlockers=0;
 for(let i=1;i<steps;i++){
  const blocker=game.get(square(fx+i*Math.sign(dx),fy+i*Math.sign(dy)));
  if(blocker?.color===color)return false;
  if(blocker&&++enemyBlockers>1)return false;
 }
 return true;
};
export function premoveTargets(game,from,color){
 if(!from||!color)return [];
 const destinations=[];
 for(let r=0;r<8;r++)for(let f=0;f<8;f++){const to=square(f,r);if(moveset(game,from,color,to))destinations.push(to)}
 return destinations;
}
export function createPremove(game,from,to,color){
 if(!color||!moveset(game,from,color,to))return null;
 const piece=game.get(from);
 return{from,to,color,piece:piece.type,promotion:piece.type==='p'&&/[18]$/.test(to)?'q':undefined};
}
export function resolvePremove(game,queued,color){
 if(!queued||queued.color!==color||game.turn()!==color||game.isGameOver())return null;
 const piece=game.get(queued.from);
 if(!piece||piece.color!==color||piece.type!==queued.piece)return null;
 const legal=game.moves({square:queued.from,verbose:true}).find(m=>m.to===queued.to&&(!m.promotion||m.promotion===queued.promotion));
 if(!legal)return null;
 return{from:legal.from,to:legal.to,promotion:legal.promotion};
}
// Fast live update: append confirmed moves to the existing board when possible,
// falling back to a fresh authoritative reconstruction only on a conflict.
export function reconcileBoard(game,authoritativeMoves){
 const old=game.history();
 if(old.length<=authoritativeMoves.length&&old.every((m,i)=>m===authoritativeMoves[i])){
  try{for(const m of authoritativeMoves.slice(old.length))game.move(m);return game}catch{}
 }
 return gameFrom(authoritativeMoves);
}
export function classifySnapshot(previous,pending,next){
 if(!next||!Array.isArray(next.moves))return 'ignore';
 if(previous&&previous.id===next.id){
  if(next.moves.length<previous.moves.length)return 'ignore';
  if(previous.status==='finished'&&next.status!=='finished')return 'ignore';
 }
 if(pending){
  if(next.id!==pending.gameId)return 'ignore';
  if(next.status==='active'&&next.moves.length===pending.ply)return 'pending';
  return next.moves[pending.ply]===pending.san?'confirmed':'conflict';
 }
 if(previous&&previous.id===next.id&&previous.status===next.status&&previous.moves.length===next.moves.length&&previous.moves.every((m,i)=>m===next.moves[i])&&previous.reason===next.reason&&previous.result===next.result)return 'duplicate';
 return 'changed';
}
