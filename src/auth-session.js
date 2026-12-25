// Keep credentials under Firebase Auth's own persistence APIs. A storage
// probe writes only a disposable marker, never an auth token or password.
export function canUseLocalStorage(storage,random=()=>Math.random().toString(36).slice(2)){
 const key='gozie-storage-check-'+random();
 try{storage.setItem(key,'1');const ok=storage.getItem(key)==='1';storage.removeItem(key);return ok}catch{return false}
}
export function createSessionPreparation({ready,localAvailable,setLocal}){
 let pending=null;
 return function prepare(){
  if(pending)return pending;
  pending=(async()=>{
   try{
    await ready();
    if(!localAvailable())return {mode:'browser-managed'};
    // Firebase migrates the selected session; on existing local sessions this
    // is a no-op. Never copy or read Firebase credential records directly.
    await setLocal();return {mode:'local'};
   }catch{return {mode:'browser-managed'}}
  })();
  return pending;
 };
}
export function emailSignInMessage(error,signup=false){
 switch(error?.code){
  case 'auth/invalid-email':return 'Enter a valid email address.';
  case 'auth/invalid-login-credentials':
  case 'auth/invalid-credential':
  case 'auth/wrong-password':
  case 'auth/user-not-found':return 'The email or password is incorrect. Try again or reset your password.';
  case 'auth/email-already-in-use':return 'This email already has an account. Choose Sign in or reset your password.';
  case 'auth/weak-password':return 'Choose a password with at least 6 characters.';
  case 'auth/user-disabled':return 'This account is disabled. Contact support if this is unexpected.';
  case 'auth/network-request-failed':
  case 'auth/timeout':return 'The connection was interrupted. Check your internet and try again.';
  case 'auth/too-many-requests':return 'Too many attempts. Wait a moment before trying again.';
  case 'auth/web-storage-unsupported':return 'This browser blocks sign-in storage. Open GOZIE CHESS in Chrome and allow site data.';
  case 'auth/operation-not-allowed':return 'Email sign-in is temporarily unavailable. Try Google sign-in.';
  default:return signup?'Could not create the account. Try again shortly.':'Could not sign in. Try again shortly.';
 }
}
