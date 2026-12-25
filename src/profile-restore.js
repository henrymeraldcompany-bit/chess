// A missing profile is not the same as a failed/cached lookup. Only an
// authoritative negative result may display the first-time profile form.
const identityFields=['uid','handle','displayName','country'];
const statFields=['rating','games','wins','draws','losses','computerRating','computerGames','computerWins','computerDraws','computerLosses'];
export const validProfile=(p,uid)=>!!(p&&p.uid===uid&&typeof p.handle==='string'&&/^[a-z0-9_]{3,20}$/.test(p.handle)&&typeof p.displayName==='string'&&p.displayName.trim()&&/^[A-Z]{2}$/.test(p.country||''));
export function bounded(work,ms=6500){let timer;return Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Profile lookup is taking longer than expected.')),ms)})]).finally(()=>clearTimeout(timer))}
export async function restoreProfile({uid,rankedRead,identityRead,syncRanked,timeoutMs=6500}){
 let confirmedRankedMissing=!rankedRead;
 if(rankedRead){
  try{
   const p=await bounded(rankedRead,timeoutMs);
   if(validProfile(p,uid))return {...p,rankedUnavailable:false,profileStale:false};
   confirmedRankedMissing=p===null;
  }catch{/* Fall back to the authoritative identity document. */}
 }
 const p=await bounded(identityRead,timeoutMs);
 if(p===null){
  if(confirmedRankedMissing)return null;
  throw Error('Your player profile could not be confirmed. Please retry.');
 }
 if(!validProfile(p,uid))throw Error('Your player profile could not be confirmed. Please retry.');
 const identity=p.games===0?{...p,rating:0}:p;
 if(!rankedRead)return {...identity,profileStale:false,rankedUnavailable:false};
 if(syncRanked){
  try{const ranked=await bounded(syncRanked,timeoutMs);if(validProfile(ranked,uid))return {...identity,...ranked,rankedUnavailable:false,profileStale:false}}catch{}
 }
 return {...identity,rating:null,rankedUnavailable:true,profileStale:true};
}
export function saveProfileCache(storage,p){
 if(!validProfile(p,p?.uid)||p.profileStale||p.rankedUnavailable)return;
 try{
  const cached=Object.fromEntries(identityFields.map(k=>[k,p[k]]));
  for(const key of statFields)if(Number.isInteger(p[key])&&p[key]>=0)cached[key]=p[key];
  storage.setItem('gozie-profile-cache-v2:'+p.uid,JSON.stringify(cached));
 }catch{}
}
export function readProfileCache(storage,uid){
 try{
  const p=JSON.parse(storage.getItem('gozie-profile-cache-v2:'+uid)||'null');
  if(!validProfile(p,uid))return null;
  const cached=Object.fromEntries(identityFields.map(k=>[k,p[k]]));
  for(const key of statFields)if(Number.isInteger(p[key])&&p[key]>=0)cached[key]=p[key];
  return {...cached,profileStale:true,rankedUnavailable:true};
 }catch{return null}
}
export function clearProfileCache(storage,uid){try{storage.removeItem('gozie-profile-cache-v2:'+uid)}catch{}}
export function mergeRestoredProfile(old,p){
 if(!p)return old;
 if(p.profileStale&&validProfile(old,p.uid)){const merged={...p};for(const k of statFields)if(Number.isInteger(old[k]))merged[k]=old[k];return merged}
 return {...p};
}
