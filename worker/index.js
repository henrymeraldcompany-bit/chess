import {DurableObject} from 'cloudflare:workers';
import {createRemoteJWKSet,jwtVerify,decodeJwt} from 'jose';
import {RankedStore,assert} from './core.js';
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const error=e=>json({error:e.status?e.message:'Server temporarily unavailable'},e.status||500);
function originAllowed(req,env){const origin=req.headers.get('Origin');return ['https://gozie-chess.web.app','https://gozie-chess.firebaseapp.com'].includes(origin)||(env.TEST_MODE==='true'&&origin==='http://127.0.0.1:4173')}
function cors(res,origin){const h=new Headers(res.headers);h.set('Access-Control-Allow-Origin',origin);h.set('Vary','Origin');h.set('Access-Control-Allow-Headers','Authorization, Content-Type');h.set('Access-Control-Allow-Methods','POST, OPTIONS');return new Response(res.body,{status:res.status,headers:h})}
async function authenticate(req,env){
 const header=req.headers.get('Authorization')||'';assert(header.startsWith('Bearer ')&&header.length<10000,'Sign in first',401);const token=header.slice(7);
 let p;
 if(env.TEST_MODE==='true'&&env.FIREBASE_PROJECT==='demo-gozie-chess'){
  const decoded=decodeJwt(token);assert(decoded.aud===env.FIREBASE_PROJECT,'Invalid test token',401);
  const res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-gozie-chess-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token})});
  const u=(await res.json()).users?.[0];assert(res.ok&&u?.localId===decoded.sub,'Invalid test user',401);p={sub:u.localId,email_verified:u.emailVerified===true};
 }else{
  try{({payload:p}=await jwtVerify(token,keys,{issuer:'https://securetoken.google.com/'+env.FIREBASE_PROJECT,audience:env.FIREBASE_PROJECT,algorithms:['RS256'],requiredClaims:['exp','iat','sub','auth_time']}))}catch{assert(false,'Invalid or expired sign-in',401)}
  assert(typeof p.auth_time==='number'&&p.auth_time<=Math.floor(Date.now()/1000)+5,'Invalid sign-in',401);
 }
 assert(typeof p.sub==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(p.sub),'Invalid user',401);return{uid:p.sub,verified:p.email_verified===true,token};
}
async function firestoreProfile(user,env){
 const base=env.TEST_MODE==='true'?'http://127.0.0.1:8080':'https://firestore.googleapis.com';
 const res=await fetch(base+'/v1/projects/'+env.FIREBASE_PROJECT+'/databases/(default)/documents/profiles/'+encodeURIComponent(user.uid),{headers:{Authorization:'Bearer '+user.token}});
 assert(res.ok,'Create your Firebase profile first.',403);const fields=(await res.json()).fields||{};
 assert(fields.uid?.stringValue===user.uid,'Invalid profile identity',403);
 return{handle:fields.handle?.stringValue,displayName:fields.displayName?.stringValue,country:fields.country?.stringValue}
}
const operations=new Set(['syncProfile','profile','state','ticket','findPlayers','topPlayers','game','createChallenge','respondChallenge','submitMove','resign','claimTimeout']);
export default {
 async fetch(req,env){
  const url=new URL(req.url),origin=req.headers.get('Origin');
  if(url.pathname==='/health'&&req.method==='GET')return json({ok:true,service:'gozie-chess-ranked',version:1});
  if(!originAllowed(req,env))return json({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return cors(new Response(null,{status:204}),origin);
  const stub=env.RANKED.get(env.RANKED.idFromName('ranked-v1'));
  try{
   if(url.pathname==='/ws'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){
    const ticket=url.searchParams.get('ticket');assert(ticket&&ticket.length<=128,'Missing ticket',401);
    return await stub.fetch(new Request('https://ranked.internal/ws?ticket='+encodeURIComponent(ticket),{headers:{Upgrade:'websocket'}}))
   }
   assert(url.pathname==='/api'&&req.method==='POST','Unknown endpoint',404);
   assert(Number(req.headers.get('Content-Length')||0)<12000,'Request too large',413);
   const user=await authenticate(req,env);
   const raw=await req.text();assert(raw.length<12000,'Request too large',413);let body;try{body=JSON.parse(raw)}catch{assert(false,'Invalid request')}
   assert(body&&operations.has(body.method),'Unknown operation',404);
   const data=body.method==='syncProfile'?await firestoreProfile(user,env):body.data||{};
   const res=await stub.fetch('https://ranked.internal/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uid:user.uid,verified:user.verified,method:body.method,data})});
   return cors(res,origin);
  }catch(e){return cors(error(e),origin)}
 }
};
export class RankedChess extends DurableObject{
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));this.store=new RankedStore(ctx.storage.sql,fn=>ctx.storage.transactionSync(fn))}
 notify(uids){
  for(const uid of new Set(uids)){
   const message=JSON.stringify({type:'state',data:this.store.state(uid)});
   for(const ws of this.ctx.getWebSockets(uid))try{ws.send(message)}catch{}
  }
 }
 async fetch(req){
  const url=new URL(req.url);
  try{
   if(url.pathname==='/ws'){
    const uid=this.store.consumeTicket(url.searchParams.get('ticket'));const pair=new WebSocketPair();const client=pair[0],server=pair[1];
    // Avoid unlimited concurrent stale browser tabs while allowing phone + desktop.
    const old=this.ctx.getWebSockets(uid);for(const socket of old.slice(0,Math.max(0,old.length-3)))try{socket.close(1000,'New connection')}catch{}
    this.ctx.acceptWebSocket(server,[uid]);server.send(JSON.stringify({type:'state',data:this.store.state(uid)}));return new Response(null,{status:101,webSocket:client})
   }
   assert(url.pathname==='/api'&&req.method==='POST','Unknown operation',404);
   const{uid,verified,method,data}=await req.json();const result=this.store.dispatch(uid,verified,method,data);if(result.changes.length)this.notify(result.changes);return json({data:result.data});
  }catch(e){return error(e)}
 }
 webSocketMessage(ws,message){if(message==='ping')ws.send('pong');else ws.close(1003,'Read-only connection')}
 webSocketClose(ws,code,reason){try{ws.close(code,reason)}catch{}}
 webSocketError(ws){try{ws.close(1011,'Reconnect')}catch{}}
}
