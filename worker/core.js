import {Chess} from 'chess.js';
import {validLevel,opponentRating} from '../src/difficulty.js';
import {enginePreset} from '../src/engine.js';
import {MAX_ENGINE_ATTEMPTS,engineRetryDelay,serverLeaseTimeout,validLan} from '../src/engine-reliability.js';
export const assert=(yes,message,status=400)=>{if(!yes)throw Object.assign(new Error(message),{status})};
const identifier=x=>{assert(typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x),'Invalid ID');return x};
const handle=x=>{assert(typeof x==='string'&&/^[a-z0-9_]{3,20}$/.test(x),'Invalid username');return x};
const json=x=>JSON.stringify(x);
const parse=x=>x?JSON.parse(x):null;
const displayedRating=p=>p.games===0?0:p.rating;
// Zero means no rated results, not an estimated playing strength. The first
// completed match places a player using the usual provisional Elo baseline.
const calculationRating=p=>p.games===0?800:p.rating;
const profileView=p=>p&&({uid:p.uid,handle:p.handle,displayName:p.displayName,country:p.country,rating:displayedRating(p),games:p.games,wins:p.wins,draws:p.draws,losses:p.losses,computerRating:p.computerRating??0,computerGames:p.computerGames??0,computerWins:p.computerWins??0,computerDraws:p.computerDraws??0,computerLosses:p.computerLosses??0});
const gview=g=>{if(!g||g.status!=='active')return g;const engineSearch=g.engineSearch?{...g.engineSearch}:null;if(engineSearch)delete engineSearch.token;return{...g,engineSearch,white:profileView(g.white),black:profileView(g.black)}};
const gameOutcome=g=>g.isCheckmate()?{result:g.turn()==='w'?'0-1':'1-0',reason:'Checkmate'}:g.isStalemate()?{result:'½-½',reason:'Stalemate'}:g.isThreefoldRepetition()?{result:'½-½',reason:'Threefold repetition'}:g.isInsufficientMaterial()?{result:'½-½',reason:'Insufficient material'}:g.isDraw()?{result:'½-½',reason:'Draw'}:null;
const elo=(a,b,s,k=32)=>Math.round(k*(s-1/(1+10**((b-a)/400))));
// Preserve the expected-score weights of matches started before this release.
const legacyBotRating=level=>Math.min(3200,level*100);
const botProfile=level=>({uid:'bot:computer_'+level,handle:'DIFFICULTY',displayName:'GOZIE Bot '+level,country:'',rating:level*100});
export class RankedStore{
 constructor(sql,transaction,now=()=>Date.now(),uuid=()=>crypto.randomUUID()){
  this.sql=sql;this.transaction=transaction;this.now=now;this.uuid=uuid;
  for(const statement of [
   'CREATE TABLE IF NOT EXISTS profiles(uid TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, rating INTEGER NOT NULL, data TEXT NOT NULL)',
   'CREATE INDEX IF NOT EXISTS profiles_rating ON profiles(rating, handle)',
   'CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT NOT NULL)',
   'CREATE TABLE IF NOT EXISTS challenges(id TEXT PRIMARY KEY, sender TEXT NOT NULL, recipient TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL, data TEXT NOT NULL)',
   'CREATE INDEX IF NOT EXISTS challenges_sender ON challenges(sender, status, created)',
   'CREATE INDEX IF NOT EXISTS challenges_recipient ON challenges(recipient, status, created)',
   'CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY, white TEXT NOT NULL, black TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL, data TEXT NOT NULL)',
   'CREATE INDEX IF NOT EXISTS games_white ON games(white, status, created)',
   'CREATE INDEX IF NOT EXISTS games_black ON games(black, status, created)',
   "CREATE INDEX IF NOT EXISTS games_active_computer ON games(status) WHERE status='active' AND json_extract(data,'$.kind')='computer'",
   'CREATE TABLE IF NOT EXISTS tickets(ticket TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL)',
   'CREATE INDEX IF NOT EXISTS tickets_expires ON tickets(expires)',
   'CREATE TABLE IF NOT EXISTS ticket_auth(ticket TEXT PRIMARY KEY, verified INTEGER NOT NULL, expires INTEGER NOT NULL)'
  ])sql.exec(statement);
  // One-time migration resets only players who have never completed a ranked
  // match. Rated players, match history and wins/losses are not rewritten.
  this.transaction(()=>{if(!this.one('SELECT value FROM settings WHERE name=?','zero-unrated-v1')){
   this.sql.exec("UPDATE profiles SET rating=0, data=json_set(data, '$.rating', 0) WHERE rating<>0 AND json_extract(data, '$.games')=0");
   this.sql.exec('INSERT INTO settings(name,value) VALUES(?,?)','zero-unrated-v1','done');
  }})
 }
 rows(q,...a){return [...this.sql.exec(q,...a)]}
 one(q,...a){return this.rows(q,...a)[0]||null}
 profile(uid){return parse(this.one('SELECT data FROM profiles WHERE uid=?',identifier(uid))?.data)}
 saveProfile(p){this.sql.exec('UPDATE profiles SET rating=?,data=? WHERE uid=?',p.rating,json(p),p.uid)}
 getGame(id){return parse(this.one('SELECT data FROM games WHERE id=?',identifier(id))?.data)}
 getChallenge(id){return parse(this.one('SELECT data FROM challenges WHERE id=?',identifier(id))?.data)}
 saveGame(g){this.sql.exec('UPDATE games SET status=?,data=? WHERE id=?',g.status,json(g),g.id)}
 saveChallenge(c){this.sql.exec('UPDATE challenges SET status=?,data=? WHERE id=?',c.status,json(c),c.id)}
 active(uid){return !!this.one("SELECT id FROM games WHERE status='active' AND (white=? OR black=?) LIMIT 1",uid,uid)}
 state(uid){const t=this.now()-600000;return{incoming:this.rows("SELECT data FROM challenges WHERE recipient=? AND status='pending' AND created>? ORDER BY created DESC LIMIT 50",uid,t).map(x=>parse(x.data)),outgoing:this.rows("SELECT data FROM challenges WHERE sender=? AND status='pending' AND created>? ORDER BY created DESC LIMIT 50",uid,t).map(x=>parse(x.data)),games:this.rows('SELECT data FROM games WHERE white=? OR black=? ORDER BY created DESC LIMIT 30',uid,uid).map(x=>gview(parse(x.data))),profile:profileView(this.profile(uid))}}
 verifyGame(uid,id){const g=this.getGame(id);assert(g&&g.players.includes(uid),'Game not found',404);return g}
 ensureRanked(uid,verified){assert(verified,'Verify your email before playing ranked games.',403);assert(this.profile(uid),'Complete your profile first.',403)}
 finish(g,result,patch={}){
  if(g.kind==='computer'){
   const color=g.humanColor, p=this.profile(g.players[0]),score=result.result==='½-½'?.5:result.result===(color==='w'?'1-0':'0-1')?1:0;
   const n=p.computerGames??0,old=p.computerRating??0,base=n?old:800;
   const delta=elo(base,g.opponentRating??legacyBotRating(g.level),score,n<30?40:20);
   p.computerRating=Math.max(100,base+delta);p.computerGames=n+1;
   for(const key of ['computerWins','computerDraws','computerLosses'])p[key]??=0;
   p[score===1?'computerWins':score===0?'computerLosses':'computerDraws']++;
   this.saveProfile(p);
   Object.assign(g,patch,result,{status:'finished',engineSearch:null,finishedAt:this.now(),ratingDelta:{[color]:p.computerRating-old},computerRating:p.computerRating});this.saveGame(g);return;
  }
  const w=this.profile(g.white.uid),b=this.profile(g.black.uid);const score=result.result==='1-0'?1:result.result==='0-1'?0:.5;const delta=elo(calculationRating(w),calculationRating(b),score);
  const oldW=displayedRating(w),oldB=displayedRating(b);
  function apply(p,s,r){p.rating=Math.max(100,calculationRating(p)+r);p.games++;if(s===1)p.wins++;else if(s===0)p.losses++;else p.draws++}
  apply(w,score,delta);apply(b,1-score,-delta);this.saveProfile(w);this.saveProfile(b);
  Object.assign(g,patch,result,{status:'finished',finishedAt:this.now(),ratingDelta:{w:w.rating-oldW,b:b.rating-oldB}});this.saveGame(g);
 }
 dispatch(uid,verified,method,data={}){
  uid=identifier(uid);const t=this.now();
  return this.transaction(()=>{
   let changes=[];
   if(method==='syncProfile'){
    const h=handle(data.handle),name=data.displayName,country=data.country;
    assert(typeof name==='string'&&name.trim().length>0&&name.length<=40&&typeof country==='string'&&/^[A-Z]{2}$/.test(country),'Invalid profile');
    const current=this.profile(uid);if(current)return{data:profileView(current),changes};
    assert(!this.one('SELECT uid FROM profiles WHERE handle=?',h),'Username already taken',409);
    const p={uid,handle:h,displayName:name,country,rating:0,games:0,wins:0,draws:0,losses:0};
    this.sql.exec('INSERT INTO profiles(uid,handle,rating,data) VALUES(?,?,?,?)',uid,h,0,json(p));return{data:p,changes:[uid]};
   }
   if(method==='profile')return{data:profileView(this.profile(uid)),changes};
   if(method==='state')return{data:this.state(uid),changes};
   if(method==='ticket'){this.sql.exec('DELETE FROM tickets WHERE expires<?',t);const outstanding=this.one('SELECT COUNT(*) AS count FROM tickets WHERE uid=?',uid).count;assert(outstanding<5,'Too many connection attempts',429);const ticket=this.uuid(),sessionExpires=Math.min(t+25*60000,Number.isFinite(data.sessionExpires)?data.sessionExpires:t+25*60000);this.sql.exec('DELETE FROM ticket_auth WHERE expires<?',t);this.sql.exec('INSERT INTO tickets(ticket,uid,expires) VALUES(?,?,?)',ticket,uid,t+30000);this.sql.exec('INSERT INTO ticket_auth(ticket,verified,expires) VALUES(?,?,?)',ticket,verified?1:0,sessionExpires);return{data:{ticket,sessionExpires},changes}}
   if(method==='findPlayers'){const prefix=String(data.prefix||'');assert(/^[a-z0-9_]{1,20}$/.test(prefix),'Invalid username search');return{data:this.rows('SELECT data FROM profiles WHERE handle>=? AND handle<? ORDER BY handle LIMIT 20',prefix,prefix+'\uffff').map(x=>profileView(parse(x.data))),changes}}
   if(method==='topComputerPlayers')return{data:this.rows("SELECT data FROM profiles WHERE json_extract(data, '$.computerGames')>0 ORDER BY json_extract(data, '$.computerRating') DESC,handle LIMIT 30").map(x=>profileView(parse(x.data))),changes};
   if(method==='topPlayers')return{data:this.rows("SELECT data FROM profiles WHERE rating>0 AND json_extract(data, '$.games')>0 ORDER BY rating DESC,handle LIMIT 30").map(x=>profileView(parse(x.data))),changes};
   if(method==='game')return{data:gview(this.verifyGame(uid,data.gameId)),changes};
   this.ensureRanked(uid,verified);
   if(method==='startComputer'){
    const level=data.level,minutes=data.minutes,color=data.color,series=data.series==='tournament'?'tournament':'practice';
    assert(validLevel(level),'Invalid computer level');assert([3,5,10,15,30].includes(minutes),'Invalid time control');assert(['w','b'].includes(color),'Invalid color');
    assert(!this.active(uid),'Finish or resign your active match first.');
    const recent=this.one("SELECT COUNT(*) AS count FROM games WHERE (white=? OR black=?) AND created>? AND json_extract(data,'$.kind')='computer'",uid,uid,t-600000).count;assert(recent<15,'Too many recent computer games. Wait a moment.',429);
    const human=profileView(this.profile(uid)),bot=botProfile(level),ms=minutes*60000,white=color==='w'?human:bot,black=color==='b'?human:bot;
    const g={id:this.uuid(),kind:'computer',level,opponentRating:opponentRating(level),series,humanColor:color,white,black,players:[uid],clocks:{w:ms,b:ms},turn:'w',turnAt:t,moves:[],status:'active',createdAt:t,minutes};
    this.sql.exec('INSERT INTO games(id,white,black,status,created,data) VALUES(?,?,?,?,?,?)',g.id,white.uid,black.uid,g.status,t,json(g));return{data:{gameId:g.id},changes:[uid]};
   }
   if(method==='createChallenge'){
    const to=identifier(data.to),minutes=Number(data.minutes);assert(uid!==to,'You cannot challenge yourself');assert([3,5,10,15,30].includes(minutes),'Invalid time control');
    const p=this.profile(uid),q=this.profile(to);assert(q,'Player not found',404);assert(!this.active(uid)&&!this.active(to),'One of the players is already in a match.');
    const pending=this.one("SELECT id FROM challenges WHERE sender=? AND recipient=? AND status='pending' AND created>? LIMIT 1",uid,to,t-600000);assert(!pending,'Challenge already pending',409);
    const count=this.one("SELECT COUNT(*) AS count FROM challenges WHERE sender=? AND created>?",uid,t-600000).count;assert(count<10,'Too many recent challenges',429);
    const c={id:this.uuid(),from:uid,to,fromProfile:profileView(p),toProfile:profileView(q),minutes,status:'pending',createdAt:t};
    this.sql.exec('INSERT INTO challenges(id,sender,recipient,status,created,data) VALUES(?,?,?,?,?,?)',c.id,uid,to,c.status,t,json(c));return{data:{id:c.id},changes:[uid,to]};
   }
   if(method==='respondChallenge'){
    const c=this.getChallenge(data.id);assert(c&&c.to===uid,'Challenge not found',404);assert(typeof data.accept==='boolean','Invalid response');assert(c.status==='pending'&&t-c.createdAt<600000,'Challenge expired or already answered',409);
    if(!data.accept){c.status='declined';this.saveChallenge(c);return{data:{accepted:false},changes:[uid,c.from]}}
    assert(!this.active(uid)&&!this.active(c.from),'One player is already in a match.');
    const white=profileView(this.profile(c.from)),black=profileView(this.profile(c.to)),ms=c.minutes*60000;
    const g={id:this.uuid(),white,black,players:[white.uid,black.uid],clocks:{w:ms,b:ms},turn:'w',turnAt:t,moves:[],status:'active',createdAt:t,minutes:c.minutes};
    this.sql.exec('INSERT INTO games(id,white,black,status,created,data) VALUES(?,?,?,?,?,?)',g.id,white.uid,black.uid,g.status,t,json(g));c.status='accepted';c.gameId=g.id;this.saveChallenge(c);return{data:{accepted:true,gameId:g.id},changes:g.players};
   }
   if(!['submitMove','resign','claimTimeout'].includes(method))throw Object.assign(new Error('Unknown operation'),{status:404});
   const g=this.verifyGame(uid,data.gameId);assert(g.status==='active','This game is finished',409);
   const remaining=Math.max(0,g.clocks[g.turn]-(t-g.turnAt));
   if(g.kind==='computer'&&g.turn!==g.humanColor&&method==='claimTimeout')assert(false,'The computer is thinking.');
   if(g.kind==='computer'&&g.turn!==g.humanColor&&method==='submitMove')assert(false,'The computer is thinking.');
   if(method==='claimTimeout'||method==='submitMove'&&!remaining){assert(!remaining,'Clock has not expired');this.finish(g,{result:g.turn==='w'?'0-1':'1-0',reason:'Time expired'},{clocks:{...g.clocks,[g.turn]:0}});return{data:{finished:true},changes:g.players}}
   if(method==='resign'){this.finish(g,{result:g.white.uid===uid?'0-1':'1-0',reason:'Resignation'});return{data:{finished:true},changes:g.players}}
   assert(Number.isInteger(data.ply)&&g.moves.length===data.ply,'Board changed. Try again.',409);
   const color=g.kind==='computer'?g.humanColor:g.white.uid===uid?'w':'b';assert(g.turn===color,'It is not your turn',403);
   assert(typeof data.from==='string'&&/^[a-h][1-8]$/.test(data.from)&&typeof data.to==='string'&&/^[a-h][1-8]$/.test(data.to)&&(!data.promotion||/^[qrbn]$/.test(data.promotion)),'Invalid move');
   const chess=new Chess();for(const m of g.moves)chess.move(m);let move;try{move=chess.move({from:data.from,to:data.to,promotion:data.promotion||undefined})}catch{assert(false,'Illegal move')};assert(move,'Illegal move');
   const patch={moves:[...g.moves,move.san],turn:chess.turn(),turnAt:t,clocks:{...g.clocks,[color]:remaining},...(g.kind==='computer'?{engineSearch:null}:{})};const result=gameOutcome(chess);
   if(result)this.finish(g,result,patch);else{Object.assign(g,patch);this.saveGame(g)}
   return{data:{finished:!!result},changes:g.players};
  })
 }
 computerPosition(uid,id){const g=this.verifyGame(uid,id);if(g.kind!=='computer'||g.status!=='active'||g.turn===g.humanColor)return null;const chess=new Chess();for(const m of g.moves)chess.move(m);return{fen:chess.fen(),level:g.level,ply:g.moves.length}}
 // Each bot ply has its own persisted bounded attempt budget and lease. This
 // survives reconnects, DO eviction and interrupted waitUntil work. Old
 // games with no engineSearch field start normally on their next resume.
 beginComputerAttempt(uid,id,manual=false){return this.transaction(()=>{
  const g=this.verifyGame(uid,id),t=this.now();if(g.kind!=='computer'||g.status!=='active'||g.turn===g.humanColor)return{changes:[],position:null};
  const ply=g.moves.length,current=g.engineSearch?.ply===ply?g.engineSearch:null;
  if(current?.phase==='thinking'&&current.leaseUntil>t)return{changes:[],position:null};
  if(current?.phase==='retry'&&current.nextRetryAt>t&&!manual)return{changes:[],position:null};
  if(current?.phase==='paused'&&!manual)return{changes:[],position:null};
  const exhausted=(current?.attempts||0)>=MAX_ENGINE_ATTEMPTS;
  if(exhausted&&!manual){g.engineSearch={ply,attempts:MAX_ENGINE_ATTEMPTS,phase:'paused',revision:(current?.revision??0)+1};this.saveGame(g);return{changes:g.players,position:null}}
  // Manual retries can restart an exhausted budget only after its lease has
  // expired; concurrent clicks never create another search for a live lease.
  const attempts=exhausted&&manual||current?.phase==='paused'&&manual?1:(current?.attempts||0)+1;
  const token=this.uuid(),leaseUntil=t+serverLeaseTimeout(enginePreset(g.level));
  g.engineSearch={ply,attempts,phase:'thinking',leaseUntil,token,revision:(current?.revision??0)+1};this.saveGame(g);
  return{changes:g.players,position:{...this.computerPosition(uid,id),attempts,token}};
 })}
 failComputerAttempt(uid,id,ply,token){return this.transaction(()=>{
  const g=this.verifyGame(uid,id),search=g.engineSearch;
  if(g.kind!=='computer'||g.status!=='active'||g.turn===g.humanColor||g.moves.length!==ply||search?.token!==token)return{changes:[]};
  const attempts=search.attempts;
  g.engineSearch=attempts>=MAX_ENGINE_ATTEMPTS?{ply,attempts,phase:'paused',revision:(search.revision??0)+1}:{ply,attempts,phase:'retry',revision:(search.revision??0)+1,nextRetryAt:this.now()+engineRetryDelay(attempts)};
  this.saveGame(g);return{changes:g.players};
 })}
 computerJobs(){
  const t=this.now(),list=[];
  for(const row of this.rows("SELECT data FROM games WHERE status='active' AND json_extract(data,'$.kind')='computer' AND json_extract(data,'$.turn')<>json_extract(data,'$.humanColor')")){
   const g=parse(row.data),search=g.engineSearch?.ply===g.moves.length?g.engineSearch:null;
   if(search?.phase==='paused')continue;
   const due=search?.phase==='thinking'?search.leaseUntil:search?.phase==='retry'?search.nextRetryAt:t;
   list.push({id:g.id,uid:g.players[0],due:Number.isFinite(due)?due:t});
  }
  return list.sort((a,b)=>a.due-b.due);
 }
 applyComputerMove(uid,id,ply,lan,token){return this.transaction(()=>{
  const g=this.verifyGame(uid,id);if(g.kind!=='computer'||g.status!=='active'||g.turn===g.humanColor||g.moves.length!==ply||(g.engineSearch?(g.engineSearch.phase!=='thinking'||g.engineSearch.token!==token):token!==undefined))return{changes:[]};
  assert(validLan(lan),'Invalid computer move',503);
  const chess=new Chess();for(const m of g.moves)chess.move(m);let move;
  try{move=chess.move({from:lan.slice(0,2),to:lan.slice(2,4),promotion:lan[4]})}catch{assert(false,'Invalid computer move',503)}
  assert(move,'Invalid computer move',503);
  const t=this.now(),color=g.turn;
  // No bot retry or computation delay can be charged to the human. The
  // human clock begins only once an authoritative legal reply is committed.
  const patch={moves:[...g.moves,move.san],turn:chess.turn(),turnAt:t,engineSearch:null,clocks:{...g.clocks,[color]:Math.max(1000,g.clocks[color]-Math.min(1000,Math.max(0,t-g.turnAt)))}};const result=gameOutcome(chess);
  if(result)this.finish(g,result,patch);else{Object.assign(g,patch);this.saveGame(g)}
  return{changes:g.players};
 })}
 consumeTicket(ticket,withAuth=false){return this.transaction(()=>{const r=this.one('SELECT uid,expires FROM tickets WHERE ticket=?',identifier(ticket));assert(r&&r.expires>=this.now(),'Expired connection ticket',401);const a=this.one('SELECT verified,expires FROM ticket_auth WHERE ticket=?',ticket);this.sql.exec('DELETE FROM tickets WHERE ticket=?',ticket);this.sql.exec('DELETE FROM ticket_auth WHERE ticket=?',ticket);return withAuth?{uid:r.uid,verified:a?.verified===1,expires:a?.expires??0}:r.uid})}
}
