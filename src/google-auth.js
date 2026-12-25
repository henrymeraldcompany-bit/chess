// Same-origin Firebase Hosting supports a full-page OAuth round trip, avoiding
// Android popup cancellation, blocked popups, and mobile PWA popup quirks.
export function needsGoogleAlias(hostname,primaryCallbackReady=false){
 return hostname==='henrymeraldcompany-bit.github.io'||(hostname==='gozie-chess.web.app'&&!primaryCallbackReady);
}
export function useGoogleRedirect(hostname){
 return hostname==='gozie-chess.web.app'||hostname==='gozie-chess.firebaseapp.com';
}
export function createGoogleSignIn({redirect,popup,preferRedirect}){
 let pending=null;
 return function signIn(){
  if(pending)return pending;
  // Call immediately in the user gesture. Share one in-flight request across taps.
  const operation=preferRedirect?redirect:popup;
  try{pending=Promise.resolve(operation()).finally(()=>{pending=null});return pending}
  catch(e){return Promise.reject(e)}
 };
}
export function googleSignInMessage(error){
 switch(error?.code){
 case 'auth/cancelled-popup-request':
 case 'auth/popup-closed-by-user':return 'Google sign-in was closed. Please try again.';
 case 'auth/popup-blocked':return 'Google sign-in was blocked. Open GOZIE CHESS in your browser and try again.';
 case 'auth/unauthorized-domain':return 'Google sign-in is not available on this address. Open gozie-chess.firebaseapp.com.';
 case 'auth/web-storage-unsupported':return 'This browser blocks saved sign-in data. Open GOZIE CHESS in Chrome and allow site data.';
 case 'auth/network-request-failed':return 'Check your internet connection and try signing in again.';
 case 'auth/account-exists-with-different-credential':return 'An account already uses this email. Sign in using your original method first.';
 default:return 'Google sign-in could not finish. Please try again, or use email sign-in.';
 }
}
