import {createPlayerSearch} from './player-search.js';
import './style.css';
import {Chess} from 'chess.js';
import {MAX_LEVEL,validLevel} from './difficulty.js';
import {enginePreset} from './engine.js';
import {MAX_ENGINE_ATTEMPTS,engineRetryDelay,browserSearchTimeout,validLan} from './engine-reliability.js';
import {levels,gameFrom,outcome,formatClock,flag,countryList,handlePattern,normaliseTournamentProgress,tournamentStage,advanceTournament} from './core.js';
import * as cloud from './firebase.js';
import {validProfile,readProfileCache,saveProfileCache,clearProfileCache,mergeRestoredProfile} from './profile-restore.js';
import {emailSignInMessage} from './auth-session.js';
import {googleSignInMessage} from './google-auth.js';
import {premoveTargets,createPremove,resolvePremove,reconcileBoard,classifySnapshot} from './premove.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={Play:'♟',Online:'⚡',Leaderboard:'♜',Profile:'♔',Learn:'✦'};
const pieces={p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'};const pieceNames={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
let g=new Chess(),selected=null,flipped=false,level=1,mode='bot',playerColor='w',minutes=10,clock={w:600000,b:600000},clockAt=Date.now(),running=false,view='Play',bot=null,botBusy=false,seq=0,match=null,matchUnsub=null,user=null,profile=null,authMode='signin',challenges=[],outgoing=[],games=[],subs=[],leader=[],installEvent=null,notice='',history=[],localResult=null,playTab='levels',series='practice',tournament={completed:0},gameStarted=false;
let authReady=false,authSlow=false,authBusy=false,authNotice='',authEmail='',profileState='loading',profileRequest=null,profileRetryTimer=null,profileRetryDelay=2500,profileRevision=0,boundUid=null,profileDraft={handle:'',displayName:'',country:''};
const cacheStorage=()=>{try{return localStorage}catch{return null}};
let googleBusy=false,computerRated=true,computerStarting=false,computerRetry=null,leaderKind='human',timeoutKey=null;
let botSearch=null,botWatchdog=null,botRetryTimer=null,computerRecovery=null,computerResumeJob=null;
function resetLocalEngine(){
 clearTimeout(botWatchdog);clearTimeout(botRetryTimer);botWatchdog=null;botRetryTimer=null;botSearch=null;
 seq++;botBusy=false;try{bot?.terminate()}catch{}bot=null;
}
function resetComputerRecovery(){clearTimeout(computerRetry);computerRetry=null;computerRecovery=null;computerResumeJob=null}
function botClock(color){return match?.kind==='computer'&&color!==match.humanColor||!match&&mode==='bot'&&color!==playerColor}
function localBotTurn(){return !match&&mode==='bot'&&g.turn()!==playerColor&&!localResult}
function computerTurn(d=match){return d?.kind==='computer'&&d.status==='active'&&d.turn!==d.humanColor}
function computerPhase(d=match){return computerTurn(d)?d.engineSearch?.phase||'thinking':null}
function engineStatusText(){
 if(localBotTurn())return botSearch?.phase==='paused'?'Engine paused · tap Retry engine':botSearch?.phase==='retry'?'Reconnecting engine…':botSearch?.attempts>1?'Bot thinking · retry '+(botSearch.attempts-1)+'…':'Bot thinking…';
 if(computerTurn()||match?.kind==='computer'&&g.turn()!==match.humanColor){
  const phase=computerPhase();
  return phase==='paused'||computerRecovery?.paused?'Engine paused · retry available':phase==='retry'?'Reconnecting engine…':'Bot thinking…';
 }
 return null;
}
function localEngineNotice(){
 if(!localBotTurn())return '';
 if(botSearch?.phase==='paused')return '<div class="notice engine-status" role="status">The engine could not finish the search. Your position and premove are safe; the clock is paused. Retry this same level.</div><button class="primary" data-action="retry-engine">Retry engine</button>';
 if(botSearch?.phase==='retry'||botSearch?.attempts>1)return '<div class="notice engine-status" role="status">Reconnecting the same-strength engine. Your clock is paused; no move is lost.</div>';
 return '<small class="engine-status">The engine has a fixed search budget. Your clock runs only on your turn.</small>';
}
function ratedEngineNotice(){
 if(!computerTurn())return '';
 const phase=computerPhase(),paused=phase==='paused'||computerRecovery?.paused;
 if(paused)return '<div class="notice engine-status" role="status">The engine could not finish. Your game and rating are safe, and your clock is paused. Retry the same level.</div><button class="primary" data-action="resume-computer" '+(computerResumeJob?'disabled':'')+'>Retry computer move</button>';
 if(phase==='retry'||(match.engineSearch?.attempts||0)>1)return '<div class="notice engine-status" role="status">Reconnecting the same-strength engine. Your clock is paused.</div>';
 return '<small class="engine-status">Engine searching at the selected level. Your clock is paused.</small>';
}

try{computerRated=localStorage.getItem('gozie-computer-rated')!=='off'}catch{}
const canRateComputer=()=>cloud.computerRankedEnabled&&navigator.onLine&&!!user?.emailVerified&&!!profile&&!profile.rankedUnavailable;
let premovesEnabled=true,queuedPremove=null,livePending=null,liveMatchId=null,liveRefreshTimer=null,liveLoading=false;
try{premovesEnabled=localStorage.getItem('gozie-premoves')!=='off'}catch{}
function ownColor(){if(match){if(match.white.uid===user?.uid)return 'w';if(match.black.uid===user?.uid)return 'b';return null}return mode==='bot'?playerColor:null}
function canPremove(){const color=ownColor();return !!(premovesEnabled&&color&&g.turn()!==color&&!currentResult()&&(!match||match.status==='active'&&navigator.onLine))}
function clearPremove(){queuedPremove=null;selected=null}
function clearLivePending(){clearTimeout(liveRefreshTimer);liveRefreshTimer=null;livePending=null}
function queuePremove(from,to){const q=createPremove(g,from,to,ownColor());if(!canPremove()||!q)return false;queuedPremove={...q,route:gameRouteId};selected=null;render();return true}
function cancelPremove(message){const had=!!queuedPremove;clearPremove();if(had&&message)toast(message);render()}
function executePremove(){
 const q=queuedPremove;if(!q||g.turn()!==ownColor()||livePending||botBusy)return false;
 queuedPremove=null;selected=null;
 if(!premovesEnabled||q.route!==gameRouteId||view!=='Game'||currentResult())return false;
 const next=resolvePremove(g,q,ownColor());
 if(!next){toast('Premove canceled: no longer legal.');return false}
 if(!match)clock[q.color]=Math.max(0,clock[q.color]-100);
 playMove(next.from,next.to,next.promotion);
 return true;
}
function premoveInfo(){
 if(mode==='local'||!ownColor()||currentResult())return '';
 const text=queuedPremove?'Queued: '+queuedPremove.from+' → '+queuedPremove.to+(queuedPremove.promotion?' = Queen':''):premovesEnabled?'On your opponent’s turn, select your piece and its destination.':'Premoves disabled.';
 return `<div class="premove-controls"><div class="premove-actions"><button data-action="toggle-premove" aria-pressed="${premovesEnabled}" class="${premovesEnabled?'premove-on':''}">⚡ Premoves ${premovesEnabled?'on':'off'}</button>${queuedPremove?'<button data-action="cancel-premove" class="cancel-premove">Cancel</button>':''}</div><small id="premove-hint" role="status" class="${queuedPremove?'queued-notice':''}">${esc(text)}${queuedPremove?' · only executes if legal':''}</small>${premovesEnabled&&!queuedPremove?'<small class="premove-help">Right-click or press Esc to cancel. Promotion premoves auto-queen.</small>':''}</div>`;
}
const googleAliasArrival=location.hostname==='gozie-chess.firebaseapp.com'&&(location.hash==='#google-signin'||new URLSearchParams(location.search).get('google')==='1');
if(googleAliasArrival){const clean=new URL(location.href);clean.searchParams.delete('google');clean.hash='#profile';window.history.replaceState(window.history.state,'',clean)}
try{history=JSON.parse(localStorage.getItem('gozie-history')||'[]');if(!Array.isArray(history))history=[]}catch{}
try{tournament=normaliseTournamentProgress(JSON.parse(localStorage.getItem('gozie-tournament-v1')||'{}'))}catch{}
const toast=s=>{const old=$('toast');old?.remove();const div=document.createElement('div');div.className='toast';div.id='toast';div.textContent=s;document.body.append(div);setTimeout(()=>div.remove(),5000)};
const err=e=>toast(e?.message?.includes('internal')?'The online server is not deployed yet. Offline games are available.':e?.message||'Something went wrong.');
// Real browser history gives Android's system Back (and browser Forward) a
// screen to restore instead of sending the user out of the PWA.
const screens=new Set(['Play','Game','Online','Leaderboard','Profile','Learn']);
const browserHistory=window.history;
let gameRouteId=null,pendingPromotion=null;
const routeKey=r=>r.view==='Play'?'Play:'+r.tab:r.view==='Profile'?'Profile:'+r.auth:r.view==='Game'?'Game:'+r.game+(r.modal?':'+r.modal:''):r.view;
function routeHash(r){if(r.view==='Play')return r.tab==='tournament'?'#tournament':'#play';if(r.view==='Profile')return r.auth==='signup'?'#signup':'#profile';return '#'+r.view.toLowerCase()+(r.modal?'-'+r.modal:'')}
function currentRoute(){return{gozie:true,view,tab:playTab,auth:authMode,game:gameRouteId,scroll:window.scrollY,parent:browserHistory.state?.gozie?browserHistory.state.parent:null}}
function routeFromHash(){const hash=location.hash.toLowerCase();if(hash==='#tournament')return{view:'Play',tab:'tournament'};if(hash==='#google-signin')return{view:'Profile',auth:'signin'};if(hash==='#signup')return{view:'Profile',auth:'signup'};if(['#online','#leaderboard','#profile','#learn'].includes(hash))return{view:hash[1].toUpperCase()+hash.slice(2)};return{view:'Play',tab:'levels'}}
function closePromotion(){document.querySelector('.overlay[data-promotion-dialog]')?.remove()}
function showPromotion(){if(!pendingPromotion||pendingPromotion.game!==gameRouteId)return;const {from,to}=pendingPromotion;const div=document.createElement('div');div.className='overlay';div.dataset.promotionDialog='true';div.setAttribute('role','dialog');div.setAttribute('aria-modal','true');div.setAttribute('aria-label','Promote your pawn');div.innerHTML='<div class="dialog"><h2>Promote your pawn</h2><div class="row">'+['q','r','b','n'].map(p=>'<button data-promote="'+p+'" aria-label="Promote to '+pieceNames[p]+'">'+pieces[p]+'</button>').join('')+'</div><button data-close-promotion>Cancel</button></div>';div.onclick=e=>{const p=e.target.closest('[data-promote]')?.dataset.promote;if(p){pendingPromotion=null;closePromotion();browserHistory.back();playMove(from,to,p)}else if(e.target===div||e.target.closest('[data-close-promotion]'))browserHistory.back()};document.body.append(div)}
function displayRoute(r,{scroll=true,renderNow=true}={}){
 if(r.view!=='Game'&&view==='Game')clearPremove();
 if(r.view!=='Online'&&view==='Online')playerSearch.reset();
 view=r.view;playTab=r.tab==='tournament'?'tournament':'levels';authMode=r.auth==='signup'?'signup':'signin';
 closePromotion();if(renderNow){render();if(r.modal==='promotion'&&pendingPromotion)showPromotion();if(scroll)window.scrollTo(0,Math.max(0,r.scroll||0))}
 if(view==='Leaderboard'&&profile&&cloud.rankedEnabled)loadLeaderboard();
}
function navigate(x,{tab=playTab,auth=authMode,replace=false,modal=null,renderNow=true}={}){
 if(!screens.has(x))return;
 const old=browserHistory.state?.gozie?browserHistory.state:currentRoute();
 const next={gozie:true,view:x,tab,auth,game:gameRouteId,modal,scroll:0,parent:null};
 const same=routeKey(old)===routeKey(next);
 // Updating a board never creates more Back entries for the same screen.
 const replaceEntry=replace||same;
 if(!replaceEntry){browserHistory.replaceState({...old,scroll:window.scrollY},'',routeHash(old));next.parent=routeKey(old);browserHistory.pushState(next,'',routeHash(next))}
 else{next.parent=old.parent||null;browserHistory.replaceState(next,'',routeHash(next))}
 displayRoute(next,{renderNow});
}
function backToLevels(tab){const previous=browserHistory.state?.parent;if(previous==='Play:'+tab)browserHistory.back();else navigate('Play',{tab})}
function nav(x){navigate(x==='Play'&&match?.status==='active'?'Game':x)}
function installNavigation(){
 if('scrollRestoration' in browserHistory)browserHistory.scrollRestoration='manual';
 const initial={gozie:true,view:'Play',tab:'levels',auth:'signin',game:null,modal:null,scroll:0,parent:null,...routeFromHash()};
 browserHistory.replaceState(initial,'',routeHash(initial));
 displayRoute(initial);
 window.addEventListener('popstate',event=>{
  let r=event.state?.gozie&&screens.has(event.state.view)?event.state:{gozie:true,view:'Play',tab:'levels',auth:'signin',game:null,modal:null,scroll:0,parent:null,...routeFromHash()};
  // A refreshed document or a replaced match has no old board to restore.
  if(r.view==='Game'&&(!gameRouteId||r.game!==gameRouteId)){r={...r,view:'Play',tab:series==='tournament'?'tournament':'levels',game:null,modal:null,scroll:0};browserHistory.replaceState(r,'',routeHash(r))}
  if(r.modal==='promotion'&&(!pendingPromotion||pendingPromotion.game!==gameRouteId)){r={...r,modal:null};browserHistory.replaceState(r,'',routeHash(r))}
  if(!r.modal)pendingPromotion=null;
  displayRoute(r);
 });
}
function navHTML(mobile=false){return Object.keys(icons).map(x=>`<button class="${(view===x||(view==='Game'&&x==='Play'))?'active':''}" data-nav="${x}"><span>${icons[x]}</span>${x}</button>`).join('')}
function currentClock(){if(match?.status==='active'&&livePending?.gameId===match.id){const c={...livePending.clocks},color=g.turn();c[color]=Math.max(0,c[color]-(Date.now()-livePending.sentAt));return c}const c={...clock};if(running&&!localResult&&!match&&!localBotTurn())c[g.turn()]=Math.max(0,c[g.turn()]-(Date.now()-clockAt));if(match?.status==='active'){const t=match.turn;const elapsed=Date.now()-(match.turnAt?.toMillis?.()??match.turnAt??Date.now());c[t]=Math.max(0,match.clocks[t]-elapsed);c[t==='w'?'b':'w']=match.clocks[t==='w'?'b':'w']}return c}
function saveGame(result){
 if(match||!result||localResult)return;
 localResult=result;running=false;resetLocalEngine();clearPremove();
 history.unshift({date:new Date().toISOString(),mode,series,level,result:result.result,reason:result.reason,pgn:g.pgn()});
 history=history.slice(0,50);
 if(series==='tournament'&&mode==='bot'){tournament=advanceTournament(tournament,level,result.result,playerColor);try{localStorage.setItem('gozie-tournament-v1',JSON.stringify(tournament))}catch{}}
 try{localStorage.setItem('gozie-history',JSON.stringify(history))}catch{}
 render();
}
function settleLocal(){const c=currentClock();clock=c;clockAt=Date.now();if(!match&&!localBotTurn()&&c[g.turn()]<=0){saveGame({result:g.turn()==='w'?'0-1':'1-0',reason:'Time expired'});return true}return false}
function newGame(nextMode=mode,{nextLevel=level,nextSeries=series}={}){
 if(nextMode==='online')nextMode='bot';
 if(match?.status==='active'){toast('Resign or finish the online game first.');return false}
 if(nextSeries==='tournament'&&tournamentStage(tournament,nextLevel)==='locked'){toast('Win the previous stage to unlock this opponent.');return false}
 resetComputerRecovery();matchUnsub?.();matchUnsub=null;match=null;liveMatchId=null;liveLoading=false;clearLivePending();clearPremove();mode=nextMode;level=nextLevel;series=nextMode==='bot'?nextSeries:'practice';
 resetLocalEngine();g=new Chess();selected=null;flipped=nextMode==='bot'&&playerColor==='b';
 clock={w:minutes*60000,b:minutes*60000};clockAt=Date.now();running=false;localResult=null;gameStarted=true;gameRouteId=crypto.randomUUID();
 navigate('Game',{replace:view==='Game'});
 if(mode==='bot'&&playerColor==='b'){running=true;startBot()}
 return true;
}
function inProgress(){return gameStarted&&!match&&!currentResult()&&(g.history().length||running||botBusy||localBotTurn())}
async function chooseGame(l,kind='practice'){
 if(!validLevel(l))return;
 if(kind==='tournament'&&tournamentStage(tournament,l)==='locked'){toast('Win the previous stage first.');return;}
 if(inProgress()&&!confirm('Leave the current game and start a new one?'))return;
 if(kind==='tournament'){playerColor='w';minutes=10;}
 if(computerStarting||liveLoading)return;
 if(match?.status==='active'){toast('Finish or resign your current match first.');navigate('Game');return}
 const active=games.find(g=>g.status==='active');if(active){toast('Resume or resign your active match first.');openMatch(active.id);return}
 if(computerRated&&canRateComputer()){
  computerStarting=true;render();
  try{const r=await cloud.call('startComputer',{level:l,series:kind,color:playerColor,minutes});await openMatch(r.gameId)}catch(e){err(e)}finally{computerStarting=false;render()}
  return;
 }
 newGame('bot',{nextLevel:l,nextSeries:kind});
}
function playHome(tab='levels'){navigate('Play',{tab})}
const chapters=[
 {name:'First moves',caption:'Learn the board and find your rhythm',glyph:'♟',tone:'jade'},
 {name:'Rising contender',caption:'Sharpen tactics and play with confidence',glyph:'♞',tone:'teal'},
 {name:'Masterclass',caption:'Test your calculation and endgame skill',glyph:'♜',tone:'violet'},
 {name:'Elite calculation',caption:'Challenge unrestricted Stockfish',glyph:'♛',tone:'gold'},
 {name:'Beyond grandmaster',caption:'Deeper tactical and positional searches',glyph:'♜',tone:'ruby'},
 {name:'The final ascent',caption:'Our maximum engine search budgets',glyph:'♚',tone:'platinum'}
];
function stageCard(l,kind){
 const status=kind==='tournament'?tournamentStage(tournament,l.level):'practice';
 const locked=status==='locked';
 const verb=status==='won'?'Replay':status==='available'?'Enter stage':status==='locked'?'Locked':'Play';
 return `<button class="level-card ${status}" data-level="${l.level}" data-series="${kind}" ${locked?'disabled aria-disabled="true"':''} aria-label="${verb} level ${l.level}, ${l.points} difficulty points"><span class="level-top"><span class="level-number">LEVEL ${String(l.level).padStart(2,'0')}</span><span class="level-emblem" aria-hidden="true">${status==='won'?'✓':locked?'🔒':chapters[Math.floor((l.level-1)/10)].glyph}</span></span><strong>${l.points.toLocaleString('en-US')}</strong><span class="level-label">${l.title}</span><span class="level-cta">${verb} <span aria-hidden="true">${locked?'':'→'}</span></span></button>`;
}
function ratedOptionsHTML(tour){
 if(!cloud.computerRankedEnabled)return '';
 const eligible=canRateComputer(),playingRated=eligible&&computerRated,rating=profile?.computerRating??0;
 const ratingLabel=profile?.computerGames?'Your computer Elo':'Unrated';
 const statusText=playingRated?'Rated games earn Elo after a confirmed result.':eligible?'Practice games do not change your rating.':user?(!user.emailVerified?'Verify your email to play rated computer games.':'Reconnecting to your player profile and online rating.'):'Sign in to earn a computer rating.';
 const mode=eligible?`<button data-action="computer-rated" aria-pressed="${computerRated}" aria-label="${computerRated?'Rated · On':'Practice · Off'}" class="rated-mode ${computerRated?'is-rated':''}"><span class="rated-mode-icon" aria-hidden="true">♞</span><span class="rated-mode-copy"><strong>${computerRated?'Rated games':'Unrated practice'}</strong><small>${computerRated?'Rating enabled':'No rating changes'}</small></span><span class="rated-switch" aria-hidden="true"><span></span></span></button>`:`<button class="rated-mode account-mode" data-nav="Profile"><span class="rated-mode-icon" aria-hidden="true">♔</span><span class="rated-mode-copy"><strong>Your account</strong><small>Sign in or reconnect</small></span><span class="rated-chevron" aria-hidden="true">→</span></button>`;
 const settings=tour?'<div class="rated-cup-settings"><span>Time control</span><strong>10 min</strong><span>Side</span><strong>White</strong></div>':`<label class="rated-setting"><span>Time control</span><select id="rated-time" aria-label="Computer time control">${[3,5,10,15,30].map(m=>'<option '+(m===minutes?'selected':'')+' value="'+m+'">'+m+' min</option>').join('')}</select></label><label class="rated-setting"><span>Your side</span><select id="rated-color" aria-label="Computer side"><option value="w" ${playerColor==='w'?'selected':''}>♙ White</option><option value="b" ${playerColor==='b'?'selected':''}>♟ Black</option></select></label>`;
 return `<section class="rated-options card" aria-label="Computer match settings"><div class="rated-header"><div><p class="eyebrow">COMPUTER RATING</p><div class="rated-score"><strong>${esc(rating)}</strong><span>${ratingLabel}</span></div></div><span class="rated-badge ${playingRated?'is-rated':''}"><i aria-hidden="true"></i>${playingRated?'Rated ready':eligible?'Practice':user?'Reconnecting':'Guest practice'}</span></div><p class="rated-copy">${statusText}</p><div class="rated-controls ${tour?'cup-controls':''}">${mode}${settings}</div>${computerStarting?'<div class="rated-loading" role="status">Starting rated game…</div>':''}</section>`;
}
function levelsHTML(){
 const tour=playTab==='tournament',complete=tournament.completed,next=Math.min(MAX_LEVEL,complete+1),active=games.find(g=>g.status==='active');
 return `<section class="play-hero ${tour?'tournament-hero':''}"><div class="hero-copy"><p class="eyebrow">${tour?'THE ROAD TO 6,000':'YOUR NEXT MOVE STARTS HERE'}</p><h2>${tour?'The GOZIE Cup':'Chess, your way.'}</h2><p>${tour?'Sixty computer opponents. One victory at a time. Win the current stage to unlock the next and claim your championship.':'Pick any of sixty computer levels, from your first move to the toughest challenge. No limits. Just you and the board.'}</p><div class="hero-actions"><button class="primary" ${tour?'data-action="tournament-start"':'data-action="quick-start"'}>${tour?(complete===MAX_LEVEL?'Replay the final':'Enter level '+next):'Quick play · Level '+level} <span aria-hidden="true">→</span></button>${active?'<button data-game="'+esc(active.id)+'">Resume rated match</button>':gameStarted&&!match?'<button data-action="resume">Resume board</button>':''}<button data-action="localmode">Two players</button></div></div><div class="hero-art" aria-hidden="true"><div class="hero-board"></div><div class="hero-piece">${tour?'♛':'♞'}</div><span class="hero-tag">${tour?'60 STAGES':'60 LEVELS'}</span></div></section><div class="play-tabs" role="group" aria-label="Play modes"><button data-action="levels-tab" class="${!tour?'selected-tab':''}" aria-pressed="${!tour}"><span aria-hidden="true">♞</span><span><strong>Computer levels</strong><small>Play any opponent</small></span></button><button data-action="tournament-tab" class="${tour?'selected-tab':''}" aria-pressed="${tour}"><span aria-hidden="true">♛</span><span><strong>Tournament</strong><small>Unlock the next stage</small></span></button></div>${ratedOptionsHTML(tour)}${tour?`<section class="tournament-progress" aria-label="Tournament progress"><div><p class="eyebrow">${complete===MAX_LEVEL?'CHAMPION':'YOUR PROGRESS'}</p><h3>${complete===MAX_LEVEL?'All 60 stages conquered!':complete+' of 60 stages won'}</h3><small>Progress is saved on this device. Practice wins do not count.</small></div><div class="progress-side"><strong>${Math.round(complete/MAX_LEVEL*100)}%</strong><progress max="${MAX_LEVEL}" value="${complete}" aria-label="Tournament stages won"></progress></div></section>`:''}<div class="levels-intro"><div><p class="eyebrow">${tour?'THE TOURNAMENT LADDER':'CHOOSE YOUR OPPONENT'}</p><h3>${tour?'Conquer every stage':'All 60 levels'}</h3></div><small>Difficulty points are challenge labels, not calibrated human Elo. Higher tiers think longer.</small></div>${chapters.map((c,i)=>`<section class="level-chapter ${c.tone}"><header class="chapter-header"><span class="chapter-symbol" aria-hidden="true">${c.glyph}</span><div><strong>${c.name}</strong><small>${c.caption}</small></div><span class="chapter-range">${i*10+1}–${(i+1)*10}</span></header><div class="level-grid">${levels.slice(i*10,(i+1)*10).map(l=>stageCard(l,tour?'tournament':'practice')).join('')}</div></section>`).join('')}`;
}
function info(color){if(match){const p=color==='w'?match.white:match.black;return match.kind==='computer'&&color===match.humanColor?{...p,rating:match.status==='finished'?(match.computerRating??profile?.computerRating??p.computerRating??0):(profile?.computerRating??p.computerRating??0)}:p}const p=profile||{displayName:'You',country:'',rating:null,handle:'guest'};if(mode==='local')return color==='w'?{displayName:'White player'}:{displayName:'Black player'};return color===playerColor?p:{displayName:'GOZIE Bot '+level,country:'',rating:level*100,handle:'DIFFICULTY'}}
function playerHTML(color){const p=info(color)||{};const c=currentClock()[color];return `<div class="player"><div class="avatar">${color==='w'?'♙':'♞'}</div><div class="player-info"><strong>${esc(p.displayName||'Player')} ${p.country?flag(p.country):''}</strong><small>${p.rating!=null?esc(p.rating)+(p.handle==='DIFFICULTY'?' difficulty pts':p.rating===0?' · Unrated':' rating'):'Unrated'}${p.handle&&p.handle!=='DIFFICULTY'?' · @'+esc(p.handle):''}</small></div><div class="clock ${g.turn()===color?'turn':''}" id="clock-${color}">${botClock(color)?'ENGINE':formatClock(c)}</div></div>`}
function boardHTML(){let squares='';const isPremove=canPremove(),legal=selected&&!isPremove?g.moves({square:selected,verbose:true}).map(m=>m.to):[],possible=selected&&isPremove?premoveTargets(g,selected,ownColor()):[];const last=g.history({verbose:true}).at(-1);for(let r=0;r<8;r++)for(let f=0;f<8;f++){const rank=flipped?r+1:8-r,file=flipped?7-f:f,sq=String.fromCharCode(97+file)+rank,p=g.get(sq),cls=(file+rank)%2===1?'dark':'light';squares+=`<button class="sq ${cls} ${last&&(last.from===sq||last.to===sq)?'last':''} ${selected===sq?'selected':''} ${legal.includes(sq)?p?'legal capture':'legal':''} ${possible.includes(sq)?'premove-target':''} ${queuedPremove?.from===sq?'queued-from':''} ${queuedPremove?.to===sq?'queued-to':''} ${livePending?.from===sq||livePending?.to===sq?'pending-move':''}" data-square="${sq}" aria-label="${sq}${p?' '+(p.color==='w'?'white':'black')+' '+pieceNames[p.type]:''}" ${p?'draggable="true"':''} ${queuedPremove?.from===sq||queuedPremove?.to===sq?'aria-describedby="premove-hint"':''}>${f===0?'<span class="coord">'+rank+'</span>':''}${r===7?'<span class="coord file">'+sq[0]+'</span>':''}${p?'<span class="piece '+(p.color==='w'?'white':'black')+'">'+pieces[p.type]+'</span>':''}</button>`}return `<div class="board" role="group" aria-label="Chess board">${squares}</div>`}
function currentResult(){if(match)return match.status==='finished'?{result:match.result,reason:match.reason}:null;return mode==='online'?null:localResult||outcome(g)}
function gameHTML(){
 if(mode==='online'&&(!match||liveLoading))return '<section class="card"><p class="eyebrow">Live game</p><h2>Connecting to the match…</h2><small>Waiting for the authoritative board state.</small><button data-action="refresh-match">Reconnect match</button><button data-nav="Online">Back to online</button></section>';
 const moves=g.history(),result=currentResult(),top=flipped?'w':'b',bottom=flipped?'b':'w',ratedBot=match?.kind==='computer',tour=series==='tournament'&&(mode==='bot'||ratedBot);
 let moveRows='';for(let i=0;i<moves.length;i+=2)moveRows+=`<span>${i/2+1}.</span><span>${esc(moves[i])}</span><span>${esc(moves[i+1]||'')}</span>`;
 const won=result&&(playerColor==='w'?result.result==='1-0':result.result==='0-1');
 const levelControls=mode==='bot'||ratedBot?`<div class="opponent-summary"><div class="opponent-emblem">${chapters[Math.floor((level-1)/10)].glyph}</div><div><p class="eyebrow">${tour?'TOURNAMENT STAGE':'PRACTICE LEVEL'} ${level}/${MAX_LEVEL}</p><div class="count">${level*100}</div><small>${levels[level-1].title} · difficulty pts</small></div></div>`:'';
 const tournamentResult=tour&&result?`<div class="result-card ${won?'victory':'defeat'}" role="status"><span aria-hidden="true">${won?'♛':'♟'}</span><div><strong>${won?(level===MAX_LEVEL?'GOZIE Cup champion!':'Stage '+level+' conquered!'):result.result==='½-½'?'Draw — try again':'Challenge not completed'}</strong><small>${won?(level===MAX_LEVEL?'All 60 stages completed.':level<tournament.completed?'Keep climbing the ladder.':'Stage '+(level+1)+' is now available.'): 'Only a victory unlocks the next stage.'}</small></div></div>${won&&level<MAX_LEVEL?`<button class="primary" data-action="next-stage">Enter level ${level+1} →</button>`:''}`:'';
 return `${!match||ratedBot?`<div class="game-toolbar"><button data-action="back-levels" class="ghost">← ${tour?'Tournament ladder':'All levels'}</button><span class="game-mode-tag">${tour?'♛  GOZIE CUP':mode==='local'?'♟  LOCAL GAME':ratedBot?'♞  RATED COMPUTER':'♞  COMPUTER PRACTICE'}</span></div>`:''}<div class="game-layout"><div class="board-wrap">${playerHTML(top)}${boardHTML()}${playerHTML(bottom)}<div class="row"><button data-action="flip">⇅ Flip</button><button data-action="copy">Copy PGN</button><button data-action="undo" ${mode==='online'||result||tour?'disabled':''}>↶ Undo</button></div>${premoveInfo()}</div><section class="panel"><div class="panel-head"><p class="eyebrow">${ratedBot?'Rated computer match':match?'Ranked match':mode==='local'?'Local match':tour?'GOZIE Cup':'Computer · practice'}</p><h2>${result?esc(result.reason):engineStatusText()||(livePending?'Move sent…':g.isCheck()?'Check!':(g.turn()==='w'?'White':'Black')+' to move')}</h2><small>${result?esc(result.result)+(ratedBot?' · Computer rating '+esc(match.computerRating??'—'):''):(level>40&&(ratedBot||mode==='bot')?'Deep engine search · replies may take longer.':'Every move matters.')}</small></div><div class="panel-body">${!match?`<div class="row"><button data-action="botmode" class="${mode==='bot'?'primary':''}">Computer</button><button data-action="localmode" class="${mode==='local'?'primary':''}">Two players</button></div>${levelControls}${tour?'<div class="notice">Win this game to unlock the next stage. Tournament games use a 10-minute player clock, White pieces and no undo.</div>':`<div class="setting"><label for="time">Time control</label><select id="time"><option value="3" ${minutes===3?'selected':''}>3 min</option><option value="5" ${minutes===5?'selected':''}>5 min</option><option value="10" ${minutes===10?'selected':''}>10 min</option><option value="15" ${minutes===15?'selected':''}>15 min</option><option value="30" ${minutes===30?'selected':''}>30 min</option></select></div>${mode==='bot'?'<div class="setting"><label for="color">Your side</label><select id="color"><option value="w" '+(playerColor==='w'?'selected':'')+'>White</option><option value="b" '+(playerColor==='b'?'selected':'')+'>Black</option></select></div>':''}`}${tournamentResult}${localEngineNotice()}<button class="${tour&&won&&level<MAX_LEVEL?'ghost':'primary'}" data-action="new">${tour?'Retry stage':'New game'}</button>`:`<div class="notice">${ratedBot?'Rated computer · your clock is live; the engine has a fixed search budget. Rating is separate from human games. No undo or free draws.':'Live match · rating changes only after the server confirms its result.'}</div>${ratedBot?levelControls+tournamentResult:''}${ratedBot?ratedEngineNotice():''}${livePending?`<div class="live-sync" role="status"><span class="sync-pulse"></span>${livePending.delayed?'Waiting for the server…':'Confirming move…'}</div>${livePending.delayed?'<button data-action="refresh-match">Reconnect match</button>':''}`:''}`}<h3>Moves <span class="muted">${moves.length}</span></h3><div class="moves">${moveRows||'<small style="grid-column:span 3">Your moves appear here.</small>'}</div><div class="row"><button data-action="resign" ${result?'disabled':''}>⚑ Resign</button>${match?'<button data-action="claim" '+(result||ratedBot&&match.turn!==match.humanColor?'disabled':'')+'>Claim timeout</button>':'<button data-action="draw" '+(result?'disabled':'')+'>½ Draw</button>'}</div>${match&&result?'<button class="primary" data-action="botmode">Return to levels</button>'+(ratedBot?'<button data-action="retry-rated">Play again</button>':'<button data-nav="Online">Find another player</button>'):''}${notice?'<div class="notice">'+esc(notice)+'</div>':''}</div></section></div>`;
}
function playerCard(p,action=true){return `<div class="player-card"><div class="avatar">${flag(p.country)}</div><div class="player-info"><strong>${esc(p.displayName)} <span class="muted"> ${esc(p.rating??'—')}${p.rating===0?' · Unrated':''}</span></strong><small>@${esc(p.handle)} · ${esc(p.games||0)} games</small></div>${action&&cloud.rankedEnabled&&navigator.onLine&&p.uid!==user?.uid?'<button class="primary" data-challenge="'+esc(p.uid)+'">Challenge</button>':''}</div>`}
function accountRestoreHTML(){
 const loading=!authReady||profileState==='loading',title=!authReady?(authSlow?'Still restoring your session…':'Restoring your session…'):loading?'Loading your player account…':'Reconnecting to your profile';
 return `<section class="card form account-restore" role="status"><p class="eyebrow">PLAYER ACCOUNT</p><h2>${title}</h2><p class="muted">${loading?(authSlow&&!authReady?'Your browser is taking longer to restore the saved sign-in. You can retry without creating another account.':'Checking your saved account.'):'Your sign-in is still active. We could not confirm your existing player profile yet. You do not need to create it again.'}</p>${user?'<button data-action="retry-profile" class="primary" '+(profileRequest?'disabled':'')+'>Retry connection</button><button data-action="logout">Sign out</button>':!authReady&&authSlow?'<button data-action="retry-session" class="primary">Retry sign-in restoration</button>':''}</section>`;
}
function profileConnectionNotice(){return profile?.rankedUnavailable||profile?.profileStale?'<div class="notice">Your saved profile is available. We are reconnecting to your online ratings. <button data-action="retry-profile">Retry connection</button></div>':''}
const playerSearch=createPlayerSearch({find:prefix=>cloud.findPlayers(prefix),active:()=>view==='Online'&&navigator.onLine&&profile&&user?.uid||null,change:()=>{const results=$('player-search-results');if(results)results.innerHTML=playerSearchHTML()}});
function playerSearchHTML(){
 const {status,players,selected}=playerSearch.state;
 if(selected)return '<div class="search-selected"><small>Selected opponent</small>'+playerCard(selected)+'<button class="ghost" data-action="search-again">Choose another player</button></div>';
 if(status==='loading')return '<p class="search-feedback" role="status">Searching players…</p>';
 if(status==='invalid')return '<p class="search-feedback" role="status">Use letters, numbers or underscores in a username.</p>';
 if(status==='error')return '<p class="search-feedback" role="status">Could not search right now. Tap Find to retry.</p>';
 if(status==='empty')return '<p class="search-feedback" role="status">No matching players. Try another username.</p>';
 if(!players.length)return '<p class="search-feedback">Start typing a username to find a player.</p>';
 return '<small class="search-caption" role="status">'+players.length+' matching player'+(players.length===1?'':'s')+'</small><div class="search-suggestions">'+players.map(p=>'<button type="button" class="search-suggestion" data-select-player="'+esc(p.uid)+'"><span class="avatar">'+flag(p.country)+'</span><span class="player-info"><strong>'+esc(p.displayName)+'</strong><small>@'+esc(p.handle)+'</small></span><span class="search-rating">'+esc(p.rating??'—')+'<small>'+(p.rating===0?'Unrated':'Rating')+'</small></span><span aria-hidden="true">›</span></button>').join('')+'</div>';
}
function playerSearchCard(){return '<div class="card player-search-card"><h2>Find a player</h2><small>Suggestions appear as you type a username.</small><form id="search" class="search-row"><input name="q" aria-label="Search players" aria-controls="player-search-results" placeholder="@username" value="'+esc(playerSearch.state.text)+'" maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search"><button class="primary">Find</button></form><div id="player-search-results">'+playerSearchHTML()+'</div></div>'}
function onlineHTML(){if(!cloud.rankedEnabled)return '<div class="card"><p class="eyebrow">Coming online</p><h2>Ranked multiplayer is not live yet</h2><p class="muted">The secure game server must be deployed before challenges and ratings are enabled. You can still practise against all 60 computer levels or play a friend on this device.</p><button class="primary" data-nav="Play">Play chess</button> <button data-nav="Profile">Your account</button></div>';if(!navigator.onLine)return '<div class="card"><h2>You are offline</h2><p class="muted">Reconnect to search for players or play ranked matches.</p><button data-nav="Play" class="primary">Play offline</button></div>';if(!authReady)return accountRestoreHTML();if(!user)return '<div class="card"><h2>Play anyone, anywhere</h2><p class="muted">Sign in, choose a username and challenge players worldwide.</p><button class="primary" data-nav="Profile">Sign in or join</button></div>';if(!profile&&profileState!=='missing')return accountRestoreHTML();if(!profile)return '<div class="card"><h2>Complete your player profile</h2><button class="primary" data-nav="Profile">Create username</button></div>';return `${profileConnectionNotice()}${!user.emailVerified?'<div class="notice">Verify your email before ranked games. <button data-action="verify">Resend verification</button> <button data-action="refresh-auth">I have verified</button></div>':''}<div class="cards">${playerSearchCard()}<div class="card"><h2>Challenges</h2>${challenges.filter(c=>c.status==='pending').map(c=>'<div class="player-card"><div class="player-info"><strong>'+esc(c.fromProfile?.displayName)+' '+flag(c.fromProfile?.country)+'</strong><small>'+c.minutes+' min · rated</small></div><button data-accept="'+esc(c.id)+'" class="primary">Accept</button><button data-decline="'+esc(c.id)+'">Decline</button></div>').join('')||'<small>No incoming requests.</small>'}${outgoing.filter(c=>c.status==='pending').map(c=>'<p class="notice">Challenge sent to '+esc(c.toProfile?.displayName||'player')+'</p>').join('')}</div><div class="card"><h2>Recent games</h2>${games.sort((a,b)=>(b.createdAt?.toMillis?.()||b.createdAt||0)-(a.createdAt?.toMillis?.()||a.createdAt||0)).slice(0,15).map(m=>'<button data-game="'+esc(m.id)+'">'+esc(m.white?.displayName)+' vs '+esc(m.black?.displayName)+' · '+esc(m.status==='active'?'Resume':m.result)+'</button>').join('')||'<small>Your matches will appear here.</small>'}</div></div>`}
function signInHTML(){
 const signup=authMode==='signup',busy=authBusy||googleBusy;
 return `<section class="card form auth-card"><p class="eyebrow">Your chess journey starts here</p><h2>${signup?'Create account':'Welcome back'}</h2><p class="muted">Sign in once. Your account stays on this device when your browser supports saved sessions.</p>${!navigator.onLine?'<div class="notice" role="status">Connect to the internet to sign in. Offline computer play is available.</div>':''}${authNotice?'<div class="notice auth-notice" role="alert">'+esc(authNotice)+'</div>':''}<button class="google-signin" data-action="google" ${busy?'disabled aria-busy="true"':''}><span class="google-letter" aria-hidden="true">G</span>${googleBusy?'Opening Google…':'Continue with Google'}</button>${cloud.googleRequiresAlias?'<small>Google sign-in opens on our official Firebase address. Stay on that address for your saved Google session.</small>':''}<div class="auth-divider"><span>or use email</span></div><form class="form" id="auth-form"><label>Email<input name="email" type="email" required autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" value="${esc(authEmail)}" ${busy?'disabled':''}></label><label>Password<input name="password" type="password" required ${signup?'minlength="6"':''} autocomplete="${signup?'new-password':'current-password'}" ${busy?'disabled':''}></label><button class="primary" ${busy?'disabled aria-busy="true"':''}>${authBusy?(signup?'Creating account…':'Signing in…'):(signup?'Create account':'Sign in')}</button></form><button data-action="toggle-auth" ${busy?'disabled':''}>${signup?'Already have an account? Sign in':'New player? Create account'}</button><button data-action="reset" ${busy?'disabled':''}>Reset password</button><small class="auth-persistence-hint">Your session is saved by Firebase. Sign out if this is a shared device.</small><small>Only your display name, username, chosen country and chess stats are public.</small></section>`;
}
function profileHTML(){if(!authReady)return accountRestoreHTML();if(!user)return signInHTML();if(!profile&&profileState!=='missing')return accountRestoreHTML();if(!profile)return `<div class="card form"><h2>Choose your player identity</h2><small>Your country flag and rating will be visible to other players.</small><form id="profile-form" class="form"><label>Username<input name="handle" required pattern="[a-zA-Z0-9_]{3,20}" placeholder="3–20 letters, numbers or underscores" value="${esc(profileDraft.handle)}"></label><label>Display name<input name="displayName" required maxlength="40" value="${esc(profileDraft.displayName||user.displayName||'')}"></label><label>Country<select name="country" required><option value="">Select country</option>${countryList().map(([code,name])=>'<option value="'+code+'" '+(profileDraft.country===code?'selected':'')+'>'+flag(code)+' '+esc(name)+'</option>').join('')}</select></label><button class="primary">Create profile</button></form><button data-action="logout">Sign out</button></div>`;return `${profileConnectionNotice()}<div class="cards"><div class="card"><div class="avatar" style="width:78px;height:78px;font-size:42px">${flag(profile.country)}</div><h2>${esc(profile.displayName)}</h2><p>@${esc(profile.handle)}</p><div class="count">${profile.rating??'—'}</div><small>${profile.rankedUnavailable?'Last saved rating · reconnecting':profile.games===0?'Unrated · complete a ranked match to earn your first rating':'Ranked online rating'}</small><div class="row"><div><b>${profile.wins}</b><small> wins</small></div><div><b>${profile.draws}</b><small> draws</small></div><div><b>${profile.losses}</b><small> losses</small></div></div><div class="computer-rating-card"><p class="eyebrow">COMPUTER RATING</p><strong class="computer-rating">${esc(profile.computerRating??0)}</strong><small>${profile.computerGames?'Rated computer games · '+(profile.computerGames<30?'Provisional':'Established'):'Unrated · play a rated computer game'}</small><div class="row"><div><b>${profile.computerWins??0}</b><small> wins</small></div><div><b>${profile.computerDraws??0}</b><small> draws</small></div><div><b>${profile.computerLosses??0}</b><small> losses</small></div></div></div><button data-action="logout">Sign out</button></div><div class="card"><h2>Local game history</h2>${history.slice(0,12).map(h=>'<p>'+esc(h.result)+' · '+esc(h.reason)+' <small>'+esc(new Date(h.date).toLocaleDateString())+'</small></p>').join('')||'<small>No completed practice games yet.</small>'}</div></div>`}
function learnHTML(){return `<div class="cards">${[['♙','Pawn','Move one square forward; capture diagonally. On its first move, a pawn may move two squares.'],['♞','Knight','L-shaped moves, and can jump over other pieces.'],['♝','Bishop','Moves any distance diagonally.'],['♜','Rook','Moves horizontally or vertically.'],['♛','Queen','Moves any distance in any straight direction.'],['♚','King','Moves one square; never into check. Castle when allowed.'],['✦','Win by checkmate','Threaten the king with no legal rescue. A stalemate is a draw.'],['♟','Promotion','Reach the opposite edge with a pawn and choose queen, rook, bishop or knight.']].map(([a,b,c])=>'<article class="card"><div class="avatar">'+a+'</div><h3>'+b+'</h3><p class="muted">'+c+'</p></article>').join('')}</div>`}
function render(){const focusedSearch=document.activeElement?.matches('#search input'),caret=focusedSearch?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null;const subtitle={Play:'Play chess',Game:series==='tournament'&&mode==='bot'?'Tournament stage '+level:'Make your next move',Online:'Find your next rival',Leaderboard:'See who rules the board',Profile:'Your player account',Learn:'Master the basics'}[view];$('app').innerHTML=`<div class="layout"><aside class="sidebar"><div class="brand"><b>♞</b> GOZIE <span>CHESS</span></div><nav class="nav">${navHTML()}</nav><div class="sidefoot"><button data-action="install"><span>↓</span> Install app</button><small>made by Gozie</small></div></aside><main class="main"><header class="top"><div><p class="eyebrow">GOZIE CHESS · ${esc(view)}</p><h1>${subtitle}</h1></div><div class="status"><i class="dot" style="background:${navigator.onLine?'#a8d98b':'#c9a16c'}"></i>${navigator.onLine?'Online':'Offline'} · ${profile?'@'+esc(profile.handle):!authReady?'Restoring account…':user?'Signed in':'Guest'}</div></header>${view==='Play'?levelsHTML():view==='Game'?gameHTML():view==='Online'?onlineHTML():view==='Profile'?profileHTML():view==='Learn'?learnHTML():'<div class="card"><h2>World leaderboard</h2><div class="row"><button data-action="leader-human" class="'+(leaderKind==='human'?'primary':'')+'">Human matches</button><button data-action="leader-computer" class="'+(leaderKind==='computer'?'primary':'')+'">Computer matches</button></div><small>'+(leaderKind==='human'?'Ranked human games only':'Separate rated computer leaderboard')+'</small>'+(!cloud.rankedEnabled?'<p class="notice">Ranked multiplayer is not live yet.</p>':'')+ (leader.map((p,i)=>'<div class="row"><strong style="flex:0 0 36px">#'+(i+1)+'</strong><div style="flex:1">'+playerCard(leaderKind==='computer'?{...p,rating:p.computerRating,games:p.computerGames}:p,false)+'</div></div>').join('')||'<p class="muted">Sign in and play ranked games to appear here.</p>')+'</div>'}</main><nav class="mobile-nav">${navHTML(true)}</nav></div>`;const moveList=document.querySelector('.moves');if(moveList)moveList.scrollTop=moveList.scrollHeight;if(caret){const input=document.querySelector('#search input');if(input){input.focus({preventScroll:true});input.setSelectionRange(...caret)}}}
function applyLiveSnapshot(d,route=gameRouteId){
 if(route!==gameRouteId||d?.id!==liveMatchId||mode!=='online')return;
 const previous=match,pending=livePending,decision=classifySnapshot(previous,pending,d);
 // HTTP recovery reads can arrive after a newer same-ply engine state over
 // WebSocket. Do not regress its retry/paused status.
 if(previous?.id===d.id&&d.status==='active'&&previous.status==='active'&&previous.moves.length===d.moves.length&&(previous.engineSearch?.revision??0)>(d.engineSearch?.revision??0))return;
 if(decision==='ignore')return;
 match=d;liveLoading=false;clock={...d.clocks};running=false;gameStarted=true;
 if(d.kind==='computer'){level=d.level;series=d.series;playerColor=d.humanColor;minutes=d.minutes;}
 scheduleComputerRecovery(d);
 if(!previous||previous.id!==d.id)flipped=d.black.uid===user?.uid;
 if(decision==='pending'||decision==='duplicate'){if(JSON.stringify(previous?.engineSearch)!==JSON.stringify(d.engineSearch))render();return;}
 if(pending)clearLivePending();
 if(decision==='conflict'){clearPremove();if(d.status==='active')toast('The board changed before your move was confirmed.')}
 g=reconcileBoard(g,d.moves);
 if(selected&&g.get(selected)?.color!==ownColor())selected=null;
 if(d.status==='finished'){
  if(d.kind==='computer'&&d.series==='tournament'){tournament=advanceTournament(tournament,d.level,d.result,d.humanColor);try{localStorage.setItem('gozie-tournament-v1',JSON.stringify(tournament))}catch{}}
  clearPremove();pendingPromotion=null;closePromotion();
  if(previous?.status!=='finished'&&user){loadProfile()}
 }else if(executePremove())return;
 render();
}
function scheduleComputerRecovery(d=match){
 if(!computerTurn(d)){resetComputerRecovery();return}
 const key=d.id+':'+d.moves.length;
 if(computerRecovery?.key!==key){clearTimeout(computerRetry);computerRetry=null;computerRecovery={key,attempts:0,paused:false}}
 if(d.engineSearch?.phase==='paused'||computerRecovery.paused||computerResumeJob||computerRetry)return;
 if(!navigator.onLine){return}
 const due=d.engineSearch?.phase==='retry'?d.engineSearch.nextRetryAt:d.engineSearch?.phase==='thinking'?d.engineSearch.leaseUntil:Date.now()+12000;
 const delay=Math.max(1500,Math.min(90000,(due||Date.now()+12000)-Date.now()+750));
 computerRetry=setTimeout(()=>{
  computerRetry=null;
  if(computerTurn()&&computerRecovery?.key===key)resumeComputer(false);
 },delay);
}
async function resumeComputer(manual=true){
 const id=match?.id,route=gameRouteId;
 if(!id||!computerTurn()||!navigator.onLine)return;
 const key=id+':'+match.moves.length;
 if(computerRecovery?.key!==key)computerRecovery={key,attempts:0,paused:false};
 if(computerResumeJob)return;
 if(!manual&&(match.engineSearch?.phase==='paused'||computerRecovery.paused))return;
 if(manual){computerRecovery.attempts=0;computerRecovery.paused=false}
 if(computerRecovery.attempts>=MAX_ENGINE_ATTEMPTS){computerRecovery.paused=true;render();return}
 clearTimeout(computerRetry);computerRetry=null;
 const recovery=computerRecovery,request={key,route};
 computerResumeJob=request;recovery.attempts++;render();
 try{const d=await cloud.call('resumeComputer',{gameId:id,manual});if(route===gameRouteId)applyLiveSnapshot(d,route)}
 catch(e){if(manual&&route===gameRouteId)err(e)}
 finally{
  // Do not let the completion of a replaced game or old ply unset the new job.
  if(computerResumeJob===request){computerResumeJob=null;if(route===gameRouteId&&computerRecovery===recovery){if(recovery.attempts>=MAX_ENGINE_ATTEMPTS&&computerTurn())recovery.paused=true;scheduleComputerRecovery();render()}}
 }
}
async function refreshLive(expected=livePending,route=gameRouteId){
 if(!liveMatchId||route!==gameRouteId)return;
 try{const state=await cloud.readGame(liveMatchId);if(route!==gameRouteId||expected&&expected!==livePending)return;applyLiveSnapshot(state,route);return state}
 catch(e){if(route===gameRouteId&&!expected)err(e);return null}
}
function scheduleLiveRefresh(pending,attempt=0){
 if(livePending!==pending)return;
 clearTimeout(liveRefreshTimer);
 liveRefreshTimer=setTimeout(async()=>{
  if(livePending!==pending)return;
  const state=await refreshLive(pending,pending.route);if(livePending!==pending)return;
  if(state&&pending.rejected&&state.moves.length===pending.ply&&state.status==='active'){
   clearLivePending();clearPremove();g=gameFrom(state.moves);err(pending.rejected);render();return;
  }
  if(attempt<2){scheduleLiveRefresh(pending,attempt+1);return}
  pending.delayed=true;render();
  // Do not resend an unknown result; a reconnect or explicit refresh will
  // reconcile from the server. This protects against duplicate or stale moves.
 },[450,1200,2500][Math.min(attempt,2)]);
}
async function sendLiveMove(move){
 if(!match||match.status!=='active'||livePending||!navigator.onLine)return;
 const id=match.id,route=gameRouteId,ply=match.moves.length,clocks=currentClock();
 if(g.history().length!==ply||g.turn()!==ownColor())return;
 const accepted=g.move(move);if(!accepted)return;
 const pending={gameId:id,route,ply,san:accepted.san,from:move.from,to:move.to,clocks,sentAt:Date.now(),delayed:false,rejected:null};
 livePending=pending;selected=null;render();scheduleLiveRefresh(pending);
 try{
  const response=await cloud.call('submitMove',{gameId:id,from:move.from,to:move.to,promotion:move.promotion||null,ply});
  if(livePending!==pending||route!==gameRouteId)return;
  if(response?.game?.id===id)applyLiveSnapshot(response.game,route);
  if(livePending===pending)scheduleLiveRefresh(pending);
 }catch(e){
  if(livePending!==pending||route!==gameRouteId)return;
  pending.rejected=e;
  const state=await refreshLive(pending,route);
  if(livePending!==pending)return;
  if(state&&state.moves.length===ply&&state.status==='active'){
   clearLivePending();clearPremove();g=gameFrom(state.moves);err(e);render();
  }else scheduleLiveRefresh(pending);
 }
}
async function playMove(from,to,promotion){
 if(currentResult()||mode==='online'&&!match)return false;
 const color=ownColor();
 if(color&&g.turn()!==color){return queuePremove(from,to)}
 if(botBusy||livePending)return false;
 const options=g.moves({square:from,verbose:true}).filter(m=>m.to===to);
 if(!options.length){selected=null;render();return false}
 if(options.some(m=>m.promotion)&&!promotion){promotionDialog(from,to);return true}
 if(match){if(!navigator.onLine){toast('Reconnect to make a move.');return false}return sendLiveMove({from,to,promotion})}
 if(settleLocal())return false;
 try{g.move({from,to,promotion});selected=null;running=true;clockAt=Date.now();const r=outcome(g);if(r)saveGame(r);else{render();if(mode==='bot')startBot()}return true}catch(e){err(e);return false}
}
function promotionDialog(from,to){pendingPromotion={from,to,game:gameRouteId};navigate('Game',{modal:'promotion'})}
function startBot(manual=false){
 if(!localBotTurn()||currentResult()||botBusy||botRetryTimer)return;
 const position=g.fen(),route=gameRouteId,ply=g.history().length;
 if(!botSearch||botSearch.route!==route||botSearch.ply!==ply||botSearch.fen!==position){
  botSearch={route,ply,fen:position,level,attempts:0,phase:'thinking'};
 }else if(manual){botSearch.attempts=0;botSearch.phase='thinking'}
 if(botSearch.attempts>=MAX_ENGINE_ATTEMPTS){botSearch.phase='paused';running=false;render();return}
 const search=botSearch,preset=enginePreset(search.level);
 search.attempts++;search.phase='thinking';running=false;clockAt=Date.now();botBusy=true;
 const id=++seq;let active=null,attemptSettled=false;
 const currentSearch=()=>botSearch===search&&gameRouteId===route&&mode==='bot'&&g.fen()===search.fen&&level===search.level&&!localResult;
 const stillCurrent=()=>!attemptSettled&&id===seq&&currentSearch();
 const fail=message=>{
  if(!stillCurrent())return;attemptSettled=true;
  clearTimeout(botWatchdog);botWatchdog=null;botBusy=false;
  try{active?.terminate()}catch{}if(bot===active)bot=null;
  running=false;clockAt=Date.now();search.phase=search.attempts<MAX_ENGINE_ATTEMPTS?'retry':'paused';
  // Keep the same board and queued legal premove; retry uses the original
  // preset and a fresh worker, never a weaker engine.
  if(search.phase==='retry'){
   botRetryTimer=setTimeout(()=>{botRetryTimer=null;if(currentSearch())startBot()},engineRetryDelay(search.attempts));
  }else toast(message||'Engine temporarily unavailable. Retry this same level.');
  render();
 };
 const handle=m=>{
  if(!stillCurrent()||active!==bot)return;
  if(!validLan(m)){fail('Computer move could not be verified.');return}
  try{if(!g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]}))throw Error('Illegal engine move')}
  catch{fail('Computer move could not be verified.');return}
  attemptSettled=true;clearTimeout(botWatchdog);botWatchdog=null;botBusy=false;botSearch=null;
  // Bot computation is a fixed-budget engine task, not player clock time.
  running=true;clockAt=Date.now();
  const r=outcome(g);if(r)saveGame(r);else if(!executePremove())render();
 };
 try{
  // Warm worker on successful turns. Failures terminate and recreate it.
  if(!bot)bot=new Worker(new URL('./bot.worker.js',import.meta.url),{type:'module'});
  active=bot;active.onmessage=({data})=>{if(data?.id===id&&stillCurrent()){if(data.error||data.fallback||!data.move)fail(data.error);else handle(data.move)}};
  active.onerror=()=>fail('Engine interrupted.');active.onmessageerror=()=>fail('Engine interrupted.');
  botWatchdog=setTimeout(()=>fail('Engine search timed out. Retry this same level.'),browserSearchTimeout(preset));
  active.postMessage({id,fen:search.fen,level:search.level,availableMs:Infinity});
 }catch{fail('Engine startup failed.')}
 render();
}
function squareClick(s){
 if(view!=='Game'||currentResult()||mode==='online'&&!match)return;
 const color=ownColor(),p=g.get(s),premove=canPremove();
 const targets=selected?(premove?premoveTargets(g,selected,color):g.moves({square:selected,verbose:true}).map(m=>m.to)):[];
 if(selected&&selected!==s&&targets.includes(s)){playMove(selected,s);return}
 if(selected===s){selected=null;render();return}
 selected=p?.color===(premove?color:g.turn())&&(!color||premove||g.turn()===color)?s:null;
 render();
}
async function openMatch(id){
 if(match?.status==='active'&&match.id!==id){toast('Finish the current match first.');return}
 if(match?.id===id){navigate('Game');if(match.kind==='computer'&&match.status==='active'&&match.turn!==match.humanColor)resumeComputer(false);return}
 resetComputerRecovery();matchUnsub?.();matchUnsub=null;resetLocalEngine();
 clearPremove();clearLivePending();match=null;g=new Chess();running=false;localResult=null;liveMatchId=id;liveLoading=true;mode='online';series='practice';gameRouteId=crypto.randomUUID();
 const route=gameRouteId;navigate('Game',{replace:view==='Game'});
 matchUnsub=cloud.watchGame(id,d=>applyLiveSnapshot(d,route),e=>{if(route===gameRouteId)err(e)});
 // A cached WebSocket state can arrive immediately; otherwise obtain one fresh
 // authoritative snapshot without waiting indefinitely for a new WebSocket.
 setTimeout(()=>{if(route===gameRouteId&&!match)refreshLive(null,route)},500);
}
async function startGoogleSignIn(){
 if(googleBusy||authBusy||user)return;
 if(!navigator.onLine){authNotice='Connect to the internet to sign in with Google.';render();return}
 authNotice='';
 if(cloud.googleRequiresAlias){location.assign('https://gozie-chess.firebaseapp.com/?google=1#profile');return}
 googleBusy=true;render();try{await cloud.google()}catch(e){authNotice=googleSignInMessage(e);toast(authNotice);console.warn('Google sign-in:',e.code||'unknown')}finally{googleBusy=false;render()}
}
async function submitEmailSignIn(data){
 if(authBusy||googleBusy||user)return;
 authEmail=String(data.email||'').trim();authNotice='';
 if(!navigator.onLine){authNotice='Connect to the internet to sign in.';render();return}
 const signup=authMode==='signup';authBusy=true;render();
 try{
  const result=await cloud.emailLogin(authEmail,data.password,signup);
  toast(signup?(result.verificationSent?'Account created. Check your email to verify.':'Account created. You can resend the verification email from Online.'):'Signed in.');
 }catch(e){authNotice=emailSignInMessage(e,signup);toast(authNotice)}
 finally{authBusy=false;render()}
}
async function loadLeaderboard(){try{const kind=leaderKind,list=kind==='computer'?await cloud.topComputerPlayers():await cloud.topPlayers();if(leaderKind!==kind)return;leader=list;render()}catch(e){err(e)}}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(d.selectPlayer){playerSearch.select(d.selectPlayer);return}if(d.nav){nav(d.nav);return}if(d.square){squareClick(d.square);return}if(d.level){chooseGame(Number(d.level),d.series);return}try{if((d.challenge||d.accept||d.decline||d.game)&&(!cloud.rankedEnabled||!navigator.onLine)){toast('Ranked multiplayer is unavailable.');return}if(d.challenge){await cloud.call('createChallenge',{to:d.challenge,minutes});toast('Challenge sent!');return}if(d.accept){const r=await cloud.call('respondChallenge',{id:d.accept,accept:true});openMatch(r.gameId);return}if(d.decline){await cloud.call('respondChallenge',{id:d.decline,accept:false});return}if(d.game){openMatch(d.game);return}
switch(d.action){case'search-again':playerSearch.search(playerSearch.state.text);document.querySelector('#search input')?.focus();break;case'levels-tab':playHome('levels');break;
case'tournament-tab':playHome('tournament');break;
case'back-levels':backToLevels(series==='tournament'?'tournament':'levels');break;
case'resume':navigate('Game');break;
case'quick-start':chooseGame(level);break;
case'tournament-start':chooseGame(Math.min(MAX_LEVEL,tournament.completed+1),'tournament');break;
case'next-stage':if(currentResult()&&tournamentStage(tournament,level)==='won')chooseGame(Math.min(level+1,MAX_LEVEL),'tournament');break;
case'retry-session':location.reload();break;
case'retry-profile':await loadProfile({manual:true});break;
case'computer-rated':computerRated=!computerRated;try{localStorage.setItem('gozie-computer-rated',computerRated?'on':'off')}catch{}render();break;
case'leader-human':leaderKind='human';leader=[];render();loadLeaderboard();break;
case'leader-computer':leaderKind='computer';leader=[];render();loadLeaderboard();break;
case'resume-computer':await resumeComputer();break;
case'retry-engine':if(!botBusy)startBot(true);break;
case'retry-rated':chooseGame(level,series);break;
case'new':if(!inProgress()||confirm('Restart this game?'))newGame();break;
case'toggle-premove':premovesEnabled=!premovesEnabled;if(!premovesEnabled)clearPremove();try{localStorage.setItem('gozie-premoves',premovesEnabled?'on':'off')}catch{}render();break;
case'cancel-premove':cancelPremove();break;
case'refresh-match':{const pending=livePending,state=await refreshLive(pending);if(pending&&pending===livePending&&state?.moves?.length===pending.ply&&state.status==='active'){if(pending.rejected){clearLivePending();clearPremove();g=gameFrom(state.moves);err(pending.rejected);render()}else{pending.delayed=true;render();toast('Still waiting for server confirmation.')}}break}
case'botmode':playHome('levels');break;
case'localmode':if(!inProgress()||confirm('Leave the current game and play locally?'))newGame('local');break;case'flip':flipped=!flipped;render();break;case'copy':await navigator.clipboard.writeText(g.pgn()||'[Event "GOZIE CHESS"]');toast('PGN copied');break;case'undo':if(match||series==='tournament')break;resetLocalEngine();clearPremove();g.undo();if(mode==='bot'&&g.turn()!==playerColor)g.undo();selected=null;localResult=null;running=false;clockAt=Date.now();render();break;case'resign':if(!confirm('Resign this game?'))break;clearPremove();if(match)await cloud.call('resign',{gameId:match.id});else saveGame({result:(mode==='bot'?playerColor:g.turn())==='w'?'0-1':'1-0',reason:'Resignation'});break;case'draw':if(confirm('Finish this practice game as a draw?'))saveGame({result:'½-½',reason:'Agreed draw'});break;case'claim':await cloud.call('claimTimeout',{gameId:match.id});break;case'google':await startGoogleSignIn();break;case'toggle-auth':authNotice='';navigate('Profile',{auth:authMode==='signin'?'signup':'signin'});break;case'reset':{const email=prompt('Email address for password reset',authEmail);if(email){await cloud.resetPassword(email);toast('Password reset requested. Check your inbox.')}break}case'verify':await cloud.sendEmailVerification(user);toast('Verification email sent.');break;case'refresh-auth':await user.reload();await user.getIdToken(true);render();toast(user.emailVerified?'Email verified.':'Check your email verification link.');break;case'logout':await cloud.signOut(cloud.auth);break;case'install':if(installEvent){await installEvent.prompt();installEvent=null}else toast('Use your browser menu → Install app or Add to Home Screen.');break}
}catch(e){err(e)}});
document.addEventListener('input',e=>{if(e.target.name==='email'&&e.target.closest('#auth-form'))authEmail=e.target.value;if(e.target.name==='q'&&e.target.closest('#search'))playerSearch.search(e.target.value)});
document.addEventListener('change',e=>{if(e.target.id==='rated-time'){minutes=+e.target.value;return}if(e.target.id==='rated-color'){playerColor=e.target.value;return}if(series==='tournament')return;if(e.target.id==='time'){minutes=+e.target.value;if(!g.history().length)newGame();else toast('Time control applies to the next game.')}if(e.target.id==='color'){if(!inProgress()||confirm('Changing sides starts a new game. Continue?')){playerColor=e.target.value;newGame()}else render()}});
document.addEventListener('dragstart',e=>{const s=e.target.closest('[data-square]');if(!s)return;const p=g.get(s.dataset.square),color=ownColor();if(!p||currentResult()||p.color!==(color||g.turn())||color&&g.turn()!==color&&!canPremove()){e.preventDefault();return}e.dataTransfer.setData('text/plain',s.dataset.square)});document.addEventListener('dragover',e=>{if(e.target.closest('[data-square]'))e.preventDefault()});document.addEventListener('drop',e=>{const s=e.target.closest('[data-square]');if(s){e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(/^[a-h][1-8]$/.test(from))playMove(from,s.dataset.square)}});
document.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));try{if(e.target.id==='auth-form'){await submitEmailSignIn(data);return}if(e.target.id==='profile-form'){const handle=data.handle.trim().toLowerCase(),displayName=data.displayName.trim();if(!handlePattern.test(handle)||!displayName||!data.country)throw Error('Choose a valid username, country and display name.');profileDraft={handle,displayName,country:data.country};const creatingUser=user;if(!creatingUser||profileState!=='missing')throw Error('Your existing account is being restored.');profileState='loading';render();try{const p=await cloud.createProfile(creatingUser,handle,displayName,data.country);if(user?.uid!==creatingUser.uid)return;acceptProfile(p,creatingUser.uid);profileDraft={handle:'',displayName:'',country:''};bindOnline();if(profile?.rankedUnavailable)scheduleProfileRetry();render();toast('Profile created!')}catch(e){if(user?.uid===creatingUser.uid){profileState=e?.message?.includes('Username already taken')?'missing':'unavailable';if(profileState==='unavailable')scheduleProfileRetry();render()}throw e}}if(e.target.id==='search'){playerSearch.search(data.q,true)}}catch(e){err(e)}});
function accountViewRender(){if(view!=='Game')render()}
function acceptProfile(p,uid){
 if(!validProfile(p,uid)||user?.uid!==uid)return false;
 profile=mergeRestoredProfile(profile,p);profileState='ready';profileRevision++;
 saveProfileCache(cacheStorage(),profile);return true;
}
function scheduleProfileRetry(){
 clearTimeout(profileRetryTimer);profileRetryTimer=null;
 if(!user||!navigator.onLine||profileState==='missing')return;
 const uid=user.uid;profileRetryTimer=setTimeout(()=>{if(user?.uid===uid)loadProfile()},profileRetryDelay);profileRetryDelay=Math.min(30000,profileRetryDelay*2);
}
async function loadProfile({manual=false}={}){
 const uid=user?.uid;if(!uid)return null;
 if(profileRequest?.uid===uid)return profileRequest.promise;
 if(manual)profileRetryDelay=2500;
 clearTimeout(profileRetryTimer);profileRetryTimer=null;
 const revision=profileRevision,request={uid,promise:null};profileRequest=request;
 if(!profile)profileState='loading';accountViewRender();
 request.promise=(async()=>{
  try{
   const p=await cloud.getProfile(uid);if(user?.uid!==uid||profileRequest!==request)return null;
   if(profileRevision!==revision&&profile&&!profile.profileStale)return profile;
   if(p===null){
    if(profile){profileState='ready';profile={...profile,profileStale:true,rankedUnavailable:true};scheduleProfileRetry()}
    else{profileState='missing';if(view!=='Profile'&&view!=='Game')navigate('Profile')}
   }else if(acceptProfile(p,uid)){
    bindOnline();if(profile.rankedUnavailable)scheduleProfileRetry();else profileRetryDelay=2500;
   }
   return profile;
  }catch(e){
   if(user?.uid===uid&&profileRequest===request&&!(profileRevision!==revision&&profile&&!profile.profileStale)){
    profileState=profile?'ready':'unavailable';if(profile)profile={...profile,profileStale:true,rankedUnavailable:true};scheduleProfileRetry();
    if(manual)toast('Your sign-in is still active. Unable to refresh your profile yet.');
   }
   return null;
  }finally{if(profileRequest===request){profileRequest=null;accountViewRender()}}
 })();
 return request.promise;
}
function bindOnline(){
 const uid=user?.uid;if(!uid||!profile||!cloud.rankedEnabled||boundUid===uid)return;
 subs.forEach(f=>f());subs=[];boundUid=uid;
 const active=()=>user?.uid===uid;
 const backgroundError=e=>{if(active()&&(view==='Online'||view==='Game')&&navigator.onLine)err(e)};
 subs.push(cloud.watchRankedProfile(p=>{if(active()&&validProfile(p,uid)){
  acceptProfile({...p,profileStale:false,rankedUnavailable:false},uid);clearTimeout(profileRetryTimer);profileRetryTimer=null;profileRetryDelay=2500;
  if(view==='Profile'||view==='Online')render();
 }},backgroundError),cloud.watchChallenges(uid,c=>{if(active()){challenges=c;if(view==='Online')render()}},backgroundError),cloud.watchOutgoing(uid,c=>{if(active()){outgoing=c;if(view==='Online')render()}},backgroundError),cloud.watchGames(uid,c=>{if(active()){games=c;if(view==='Online'||view==='Play')render()}},backgroundError));
}
cloud.onAuthStateChanged(cloud.auth,u=>{
 const previousUid=user?.uid;authReady=true;authSlow=false;user=u;if(u){authNotice='';authEmail=''}
 if(previousUid!==u?.uid||!u){
  clearTimeout(profileRetryTimer);profileRetryTimer=null;profileRetryDelay=2500;profileRequest=null;profileRevision++;
  subs.forEach(f=>f());subs=[];boundUid=null;
  if(previousUid&&previousUid!==u?.uid)clearProfileCache(cacheStorage(),previousUid);
  profileDraft={handle:'',displayName:'',country:''};profile=u?readProfileCache(cacheStorage(),u.uid):null;profileState=profile?'ready':u?'loading':'signed-out';
  if(previousUid){resetComputerRecovery();matchUnsub?.();match=null;liveMatchId=null;liveLoading=false;clearLivePending();clearPremove();games=[];challenges=[];outgoing=[];playerSearch.reset();if(mode==='online'){gameStarted=false;mode='bot';series='practice';gameRouteId=null;if(view==='Game')navigate('Play',{replace:true})}}
 }
 if(u){if(profile)bindOnline();loadProfile()}else render();
});
const redirectReady=cloud.restoreGoogleRedirect().catch(e=>{console.warn('Google redirect:',e.code||'unknown');authNotice=googleSignInMessage(e);toast(authNotice);if(view==='Profile')render()});
window.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(browserHistory.state?.modal==='promotion'){e.preventDefault();browserHistory.back()}else if(view==='Game'&&(queuedPremove||selected)){e.preventDefault();cancelPremove()}});
document.addEventListener('contextmenu',e=>{if(e.target.closest('.board')&&(queuedPremove||selected)){e.preventDefault();cancelPremove()}});

window.addEventListener('online',()=>{cloud.refreshSession();if(user&&(profileState!=='ready'||profile?.rankedUnavailable||profile?.profileStale))loadProfile();if(mode==='online'&&liveMatchId){refreshLive();if(computerTurn())scheduleComputerRecovery()}render()});window.addEventListener('offline',()=>{playerSearch.reset();if(mode==='online')clearPremove();render()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){cloud.refreshSession();if(user&&(profileState==='unavailable'||profile?.rankedUnavailable||profile?.profileStale))loadProfile();if(computerTurn()&&navigator.onLine){refreshLive();scheduleComputerRecovery()}}});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e});
setInterval(()=>{const c=currentClock();if(view==='Game'){for(const color of ['w','b'])if($('clock-'+color))$('clock-'+color).textContent=botClock(color)?'ENGINE':formatClock(c[color]);}if(match?.status==='active'&&navigator.onLine&&c[match.turn]<=0&&(!match.kind||match.kind!=='computer'||match.turn===match.humanColor)){const key=match.id+':'+match.moves.length;if(timeoutKey!==key){timeoutKey=key;cloud.call('claimTimeout',{gameId:match.id}).catch(()=>{if(timeoutKey===key)setTimeout(()=>{if(timeoutKey===key)timeoutKey=null},2000)})}}if(!match&&running&&!localResult&&!localBotTurn()&&c[g.turn()]<=0)settleLocal()},300);
installNavigation();setTimeout(()=>{if(!authReady){authSlow=true;if(view==='Profile'||view==='Online')render()}},10000);if(googleAliasArrival)redirectReady.then(()=>cloud.auth.authStateReady()).then(()=>{if(!cloud.auth.currentUser)startGoogleSignIn()}).catch(err);setTimeout(()=>{$('splash').classList.add('hide');setTimeout(()=>$('splash')?.remove(),400)},1100);
if('serviceWorker' in navigator&&import.meta.env.PROD)window.addEventListener('load',()=>navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js').catch(console.warn));
