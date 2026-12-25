import { Chess } from 'chess.js';
import {MAX_LEVEL,difficultyPoints} from './difficulty.js';
export const levels=Array.from({length:MAX_LEVEL},(_,i)=>({level:i+1,points:difficultyPoints(i+1),title:i<5?'Beginner':i<12?'Club learner':i<19?'Challenger':i<26?'Expert':i<31?'Master':i<40?'Elite engine':i<50?'Deep search':'Ultimate engine'}));
export function gameFrom(moves=[]){const g=new Chess();for(const move of moves)g.move(move);return g}
export function outcome(g){if(g.isCheckmate())return{result:g.turn()==='w'?'0-1':'1-0',reason:'Checkmate'};if(g.isStalemate())return{result:'½-½',reason:'Stalemate'};if(g.isThreefoldRepetition())return{result:'½-½',reason:'Threefold repetition'};if(g.isInsufficientMaterial())return{result:'½-½',reason:'Insufficient material'};if(g.isDraw())return{result:'½-½',reason:'Draw'};return null}
export const elo=(a,b,score,k=32)=>Math.round(k*(score-1/(1+10**((b-a)/400))));
export function formatClock(ms){const seconds=Math.max(0,Math.ceil(ms/1000));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')}
export const flag=code=>/^[A-Z]{2}$/.test(code||'')?String.fromCodePoint(...[...code].map(c=>127397+c.charCodeAt(0))):'🌐';
export function countryList(){const dn=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'});const all='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW';return all.split(' ').map(code=>[code,dn.of(code)||code]).sort((a,b)=>a[1].localeCompare(b[1]))}
export const handlePattern=/^[a-z0-9_]{3,20}$/;

// Tournament progress is contiguous and deliberately separate from free practice.
export const TOURNAMENT_STAGES=MAX_LEVEL;
export function normaliseTournamentProgress(value){
 const n=Number(value?.completed);
 return {completed:Number.isInteger(n)?Math.min(TOURNAMENT_STAGES,Math.max(0,n)):0};
}
export function tournamentStage(progress,stage){
 const {completed}=normaliseTournamentProgress(progress);
 return stage<=completed?'won':stage===completed+1?'available':'locked';
}
export function advanceTournament(progress,stage,result,color){
 const current=normaliseTournamentProgress(progress);
 const won=(color==='w'&&result==='1-0')||(color==='b'&&result==='0-1');
 if(won&&Number.isInteger(stage)&&stage===current.completed+1&&stage<=TOURNAMENT_STAGES)return {completed:stage};
 return current;
}
