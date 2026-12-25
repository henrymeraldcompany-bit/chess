import {initializeApp} from 'firebase-admin/app';
import {getFirestore,FieldValue,Timestamp} from 'firebase-admin/firestore';
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {Chess} from 'chess.js';
initializeApp();const db=getFirestore();
const cfg={region:'us-central1',maxInstances:10};
const assert=(cond,msg,code='failed-precondition')=>{if(!cond)throw new HttpsError(code,msg)};
const uidOf=req=>{assert(req.auth,'Sign in first.','unauthenticated');assert(req.auth.token.email_verified===true,'Verify your email before playing ranked games.');return req.auth.uid};
const id=v=>{assert(typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v),'Invalid ID.','invalid-argument');return v};
const snapData=s=>{assert(s.exists,'Record not found.','not-found');return s.data()};
const shownRating=p=>p.games===0?0:p.rating;
const calculationRating=p=>p.games===0?800:p.rating;
const publicProfile=p=>({uid:p.uid,handle:p.handle,displayName:p.displayName,country:p.country,rating:shownRating(p),games:p.games});
const gameRef=gameId=>db.doc('games/'+id(gameId));
const profiles=u=>db.doc('profiles/'+id(u));
const buildGame=moves=>{const g=new Chess();for(const m of moves)g.move(m);return g};
const elo=(a,b,s)=>Math.round(32*(s-1/(1+10**((b-a)/400))));
const finishOutcome=g=>g.isCheckmate()?{result:g.turn()==='w'?'0-1':'1-0',reason:'Checkmate'}:g.isStalemate()?{result:'½-½',reason:'Stalemate'}:g.isThreefoldRepetition()?{result:'½-½',reason:'Threefold repetition'}:g.isInsufficientMaterial()?{result:'½-½',reason:'Insufficient material'}:g.isDraw()?{result:'½-½',reason:'Draw'}:null;
const now=()=>Date.now();
function remaining(m,t){return Math.max(0,m.clocks[m.turn]-(t-m.turnAt.toMillis()))}
function timeoutResult(m){return{result:m.turn==='w'?'0-1':'1-0',reason:'Time expired'}}
function active(m,uid){assert(m.players.includes(uid),'Only players can act.','permission-denied');assert(m.status==='active','This game is finished.')}
async function finalize(tx,ref,m,result,patch={}){
 const [w,b]=await Promise.all([tx.get(profiles(m.white.uid)),tx.get(profiles(m.black.uid))]);const wp=snapData(w),bp=snapData(b),score=result.result==='1-0'?1:result.result==='0-1'?0:.5;const delta=elo(calculationRating(wp),calculationRating(bp),score);
 function stats(p,s,r){return{rating:Math.max(100,calculationRating(p)+r),games:FieldValue.increment(1),wins:FieldValue.increment(s===1?1:0),draws:FieldValue.increment(s===.5?1:0),losses:FieldValue.increment(s===0?1:0)}}
 tx.update(w.ref,stats(wp,score,delta));tx.update(b.ref,stats(bp,1-score,-delta));tx.update(ref,{...patch,...result,status:'finished',finishedAt:FieldValue.serverTimestamp(),ratingDelta:{w:Math.max(100,calculationRating(wp)+delta)-shownRating(wp),b:Math.max(100,calculationRating(bp)-delta)-shownRating(bp)}});
}
export const createChallenge=onCall(cfg,async req=>{const from=uidOf(req),to=id(req.data?.to),minutes=Number(req.data?.minutes);assert(from!==to,'You cannot challenge yourself.');assert([3,5,10,15,30].includes(minutes),'Invalid time control.');const ref=db.doc('challenges/'+from+'_'+to);await db.runTransaction(async tx=>{const [a,b,c]=await Promise.all([tx.get(profiles(from)),tx.get(profiles(to)),tx.get(ref)]);const data=c.data();assert(!data||data.status!=='pending'||now()-data.createdAt.toMillis()>600000,'Challenge already pending.');tx.set(ref,{from,to,fromProfile:publicProfile(snapData(a)),toProfile:publicProfile(snapData(b)),minutes,status:'pending',createdAt:FieldValue.serverTimestamp()})});return{id:ref.id}});
export const respondChallenge=onCall(cfg,async req=>{const uid=uidOf(req),ref=db.doc('challenges/'+id(req.data?.id));assert(typeof req.data?.accept==='boolean','Invalid response.');return db.runTransaction(async tx=>{const c=snapData(await tx.get(ref));assert(c.to===uid,'Only the challenged player can respond.','permission-denied');assert(c.status==='pending','Challenge already answered.');assert(now()-c.createdAt.toMillis()<600000,'Challenge expired.');if(!req.data.accept){tx.update(ref,{status:'declined'});return{accepted:false}}const [a,b]=await Promise.all([tx.get(profiles(c.from)),tx.get(profiles(c.to))]);const white=publicProfile(snapData(a)),black=publicProfile(snapData(b)),game=db.collection('games').doc(),ms=c.minutes*60000;tx.create(game,{white,black,players:[white.uid,black.uid],clocks:{w:ms,b:ms},turn:'w',turnAt:Timestamp.now(),moves:[],status:'active',createdAt:FieldValue.serverTimestamp(),minutes:c.minutes});tx.update(ref,{status:'accepted',gameId:game.id});return{accepted:true,gameId:game.id}})});
export const submitMove=onCall(cfg,async req=>{const uid=uidOf(req),ref=gameRef(req.data?.gameId),{from,to,promotion,ply}=req.data;assert(/^[a-h][1-8]$/.test(from)&&/^[a-h][1-8]$/.test(to)&&(!promotion||/^[qrbn]$/.test(promotion)),'Invalid move.','invalid-argument');return db.runTransaction(async tx=>{const m=snapData(await tx.get(ref));active(m,uid);assert(m.moves.length===ply,'Board changed. Try again.');const color=m.white.uid===uid?'w':'b';assert(m.turn===color,'It is not your turn.');const t=now(),left=remaining(m,t);if(!left){await finalize(tx,ref,m,timeoutResult(m),{clocks:{...m.clocks,[m.turn]:0}});return{finished:true}}const g=buildGame(m.moves);let move;try{move=g.move({from,to,promotion:promotion||undefined})}catch{throw new HttpsError('invalid-argument','Illegal move.')}assert(move,'Illegal move.','invalid-argument');const patch={moves:[...m.moves,move.san],turn:g.turn(),turnAt:Timestamp.fromMillis(t),clocks:{...m.clocks,[color]:left}};const result=finishOutcome(g);if(result){await finalize(tx,ref,m,result,patch);return{finished:true}}tx.update(ref,patch);return{finished:false}})});
export const resign=onCall(cfg,async req=>{const uid=uidOf(req),ref=gameRef(req.data?.gameId);return db.runTransaction(async tx=>{const m=snapData(await tx.get(ref));active(m,uid);await finalize(tx,ref,m,{result:m.white.uid===uid?'0-1':'1-0',reason:'Resignation'});return{finished:true}})});
export const claimTimeout=onCall(cfg,async req=>{const uid=uidOf(req),ref=gameRef(req.data?.gameId);return db.runTransaction(async tx=>{const m=snapData(await tx.get(ref));active(m,uid);assert(!remaining(m,now()),'Clock has not expired.');await finalize(tx,ref,m,timeoutResult(m),{clocks:{...m.clocks,[m.turn]:0}});return{finished:true}})});
