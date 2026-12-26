// Google authentication on the Pages origin. A same-tab OpenID Connect ID
// token flow avoids popup blockers and third-party Firebase helper storage.
// Firebase exchanges the signed Google credential for the usual Firebase user.
export const GOOGLE_CLIENT_ID='125086254573-p2kuj4ojr3lfth3nu6lad0hus7qvrdo1.apps.googleusercontent.com';
export const GOOGLE_CALLBACK='https://henrymeraldcompany-bit.github.io/chess/';
const PENDING_KEY='gozie-google-redirect-v1',MAX_AGE=10*60*1000;
const failure=code=>Object.assign(new Error(code),{code});
function randomToken(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')}
function stores(){
 const out=[];
 for(const name of ['localStorage','sessionStorage']){try{if(globalThis[name])out.push(globalThis[name])}catch{}}
 return out;
}
function clearPending(storageList){for(const storage of storageList){try{storage.removeItem(PENDING_KEY)}catch{}}}
export function beginGoogleRedirect({storageList=stores(),now=Date.now(),generate=randomToken,clientId=GOOGLE_CLIENT_ID,callback=GOOGLE_CALLBACK}={}){
 const state=generate(),nonce=generate();
 if(!state||!nonce||state===nonce)throw failure('auth/google-invalid-return');
 const transaction={state,nonce,created:now};
 clearPending(storageList);
 let stored=false;
 for(const storage of storageList){try{storage.setItem(PENDING_KEY,JSON.stringify(transaction));stored=true;break}catch{}}
 if(!stored)throw failure('auth/web-storage-unsupported');
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.search=new URLSearchParams({client_id:clientId,redirect_uri:callback,response_type:'id_token',scope:'openid email profile',state,nonce,prompt:'select_account'}).toString();
 return url.href;
}
export function isGoogleCallback(hash){
 const p=new URLSearchParams(String(hash).replace(/^#/,''));
 return p.has('id_token')||p.has('error')&&p.has('state');
}
export function consumeGoogleCallback(hash,{storageList=stores(),now=Date.now(),clientId=GOOGLE_CLIENT_ID}={}){
 if(!isGoogleCallback(hash))return null;
 const params=new URLSearchParams(String(hash).replace(/^#/,''));
 let pending;
 for(const storage of storageList){try{const value=JSON.parse(storage.getItem(PENDING_KEY)||'null');if(value&&value.state===params.get('state')){pending=value;break}}catch{}}
 if(!pending||!Number.isFinite(pending.created)||now-pending.created<0||now-pending.created>MAX_AGE||params.getAll('state').length!==1)throw failure('auth/google-invalid-return');
 // A callback is single-use, including denial or malformed credentials.
 clearPending(storageList);
 if(params.has('error'))throw failure(params.get('error')==='access_denied'?'auth/popup-closed-by-user':'auth/google-invalid-return');
 const token=params.get('id_token');
 if(!token||params.getAll('id_token').length!==1||token.length>16384)throw failure('auth/google-invalid-return');
 try{
  const parts=token.split('.');
  if(parts.length!==3)throw Error();
  const claims=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
  if(claims.nonce!==pending.nonce||claims.aud!==clientId||!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)||!Number.isFinite(claims.exp)||claims.exp*1000<=now)throw Error();
 }catch{throw failure('auth/google-invalid-return')}
 // These checks bind the response to our login attempt; Firebase validates
 // the token's cryptographic signature, identity, audience and expiry.
 return token;
}
export function createGoogleSignIn({redirect,popup,preferRedirect}){
 let pending=null;
 return function signIn(){
  if(pending)return pending;
  const operation=preferRedirect?redirect:popup;
  try{pending=Promise.resolve(operation()).finally(()=>{pending=null});return pending}
  catch(e){return Promise.reject(e)}
 };
}
export function googleSignInMessage(error){
 switch(error?.code){
 case 'auth/cancelled-popup-request':
 case 'auth/popup-closed-by-user':return 'Google sign-in was closed. Please try again.';
 case 'auth/popup-blocked':return 'This browser blocked Google sign-in. Allow pop-ups for this GitHub Pages address, or use email sign-in. Do not open the old Firebase app.';
 case 'auth/google-invalid-return':return 'Google sign-in could not be verified or has expired. Please start again from this screen.';
 case 'auth/unauthorized-domain':return 'Google sign-in is not available on this address. Open the official GOZIE CHESS GitHub Pages website or use email sign-in.';
 case 'auth/web-storage-unsupported':return 'This browser blocks saved sign-in data. Open GOZIE CHESS in Chrome and allow site data.';
 case 'auth/network-request-failed':return 'Check your internet connection and try signing in again.';
 case 'auth/account-exists-with-different-credential':return 'An account already uses this email. Sign in using your original method first.';
 default:return 'Google sign-in could not finish. Please try again, or use email sign-in.';
 }
}
