import {createGoogleSignIn,beginGoogleRedirect,consumeGoogleCallback,isGoogleCallback,GOOGLE_CALLBACK} from './google-auth.js';
import {canUseLocalStorage,createSessionPreparation} from './auth-session.js';
import {restoreProfile,bounded,validProfile} from './profile-restore.js';
import {createRankedClient} from './ranked-worker.js';
import {initializeApp} from 'firebase/app';
import {initializeAuth,browserLocalPersistence,indexedDBLocalPersistence,browserSessionPersistence,browserPopupRedirectResolver,setPersistence,connectAuthEmulator,GoogleAuthProvider,signInWithPopup,signInWithCredential,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendEmailVerification,sendPasswordResetEmail,signOut,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,getDocFromServer,query,collection,where,orderBy,limit,getDocs,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore';
import {getFunctions,connectFunctionsEmulator,httpsCallable} from 'firebase/functions';
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const emulated=local&&import.meta.env.VITE_USE_EMULATORS==='true';
const workerUrl=import.meta.env.VITE_RANKED_WORKER_URL||'';
const workerEnabled=!!workerUrl&&(!emulated||local);
export const computerRankedEnabled=workerEnabled;
export const rankedEnabled=workerEnabled||emulated||import.meta.env.VITE_RANKED_ENABLED==='true';
const app=initializeApp(emulated?{apiKey:'demo-gozie-chess-key',authDomain:'demo-gozie-chess.firebaseapp.com',projectId:'demo-gozie-chess',appId:'1:000000000000:web:gozie'}:{apiKey:'AIzaSyAaWfHCE7QRRKxEtkEMFExqa5grDa2urfE',authDomain:'gozie-chess.firebaseapp.com',projectId:'gozie-chess',storageBucket:'gozie-chess.firebasestorage.app',messagingSenderId:'125086254573',appId:'1:125086254573:web:c7c61d16b39baea8e9d3e4'});
// The full-page GitHub callback is enabled only after the exact URI is
// registered with Google. The existing popup is retained as a desktop fallback.
const redirectHere=!emulated&&import.meta.env.VITE_GOOGLE_REDIRECT_READY==='true'&&location.origin+location.pathname===GOOGLE_CALLBACK;
export const googleReturning=!emulated&&location.origin+location.pathname===GOOGLE_CALLBACK&&isGoogleCallback(location.hash);
let googleReturnToken=null,googleReturnError=null;
if(googleReturning){
 try{googleReturnToken=consumeGoogleCallback(location.hash)}catch(e){googleReturnError=e}
 // Remove the credential from the address/history before app routing or
 // rendering. Never persist or log the ID token ourselves.
 const clean=new URL(location.href);clean.hash='#profile';window.history.replaceState(window.history.state,'',clean);
}
export const auth=initializeAuth(app,{persistence:[browserLocalPersistence,indexedDBLocalPersistence,browserSessionPersistence]}),db=getFirestore(app),functions=getFunctions(app,'us-central1');
if(emulated){connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8080);connectFunctionsEmulator(functions,'127.0.0.1',5001)}
const ranked=workerEnabled?createRankedClient(auth,workerUrl.replace(/\/$/,'')):null;
const prepareSession=createSessionPreparation({ready:()=>auth.authStateReady(),localAvailable:()=>{try{return canUseLocalStorage(window.localStorage)}catch{return false}},setLocal:()=>setPersistence(auth,browserLocalPersistence)});
export const sessionPreparation=prepareSession();
let sessionRefresh=null,lastSessionRefresh=0;
export function refreshSession(){const user=auth.currentUser;if(!user||!navigator.onLine)return Promise.resolve();if(sessionRefresh)return sessionRefresh;if(Date.now()-lastSessionRefresh<30000)return Promise.resolve();lastSessionRefresh=Date.now();sessionRefresh=user.getIdToken().catch(()=>{}).finally(()=>{sessionRefresh=null});return sessionRefresh}
const googleProvider=()=>new GoogleAuthProvider();
export const google=createGoogleSignIn({preferRedirect:redirectHere,redirect:()=>{location.assign(beginGoogleRedirect())},popup:()=>signInWithPopup(auth,googleProvider(),browserPopupRedirectResolver)});
export async function restoreGoogleRedirect(){
 if(!googleReturning)return null;
 if(googleReturnError)throw googleReturnError;
 const token=googleReturnToken;googleReturnToken=null;
 if(!token)return null;
 await prepareSession();
 if(auth.currentUser)return null;
 return signInWithCredential(auth,GoogleAuthProvider.credential(token));
}
export async function emailLogin(email,password,signup){
 await prepareSession();
 if(signup){
  const result=await createUserWithEmailAndPassword(auth,email,password);
  let verificationSent=true;try{await sendEmailVerification(result.user)}catch{verificationSent=false}
  return {user:result.user,verificationSent};
 }
 return signInWithEmailAndPassword(auth,email,password);
}
export const resetPassword=email=>sendPasswordResetEmail(auth,email);
export {signOut,onAuthStateChanged,sendEmailVerification};
const showUnrated=p=>p&&p.games===0?{...p,rating:0}:p;
export const getProfile=async uid=>{
 const ensureIdentity=()=>{if(auth.currentUser?.uid!==uid)throw Error('Account changed.');};
 ensureIdentity();
 const p=await restoreProfile({uid,rankedRead:ranked?()=>{ensureIdentity();return ranked.api('profile')}:null,identityRead:async()=>{ensureIdentity();const d=await getDocFromServer(doc(db,'profiles',uid));return d.exists()?d.data():null},syncRanked:ranked?()=>{ensureIdentity();return ranked.api('syncProfile')}:null});
 ensureIdentity();return p;
};
export async function createProfile(user,handle,displayName,country){const profile=doc(db,'profiles',user.uid),claim=doc(db,'handles',handle);const result=await runTransaction(db,async tx=>{const [old,taken]=await Promise.all([tx.get(profile),tx.get(claim)]);if(old.exists())return showUnrated(old.data());if(taken.exists())throw new Error('Username already taken. Try another.');const data={uid:user.uid,handle,displayName,country,rating:0,games:0,wins:0,draws:0,losses:0,createdAt:serverTimestamp()};tx.set(claim,{uid:user.uid});tx.set(profile,data);return data});if(!ranked)return {...result,profileStale:false,rankedUnavailable:false};try{const p=await bounded(()=>ranked.api('syncProfile'));if(!validProfile(p,user.uid))throw Error('Profile not confirmed');return {...result,...p,profileStale:false,rankedUnavailable:false}}catch{return {...result,rating:null,rankedUnavailable:true,profileStale:true}}}
export const findPlayers=async prefix=>ranked?ranked.api('findPlayers',{prefix}):(await getDocs(query(collection(db,'profiles'),orderBy('handle'),where('handle','>=',prefix),where('handle','<=',prefix+'\uf8ff'),limit(20)))).docs.map(d=>showUnrated(d.data()));
export const topComputerPlayers=async()=>ranked?ranked.api('topComputerPlayers'):[];
export const topPlayers=async()=>ranked?ranked.api('topPlayers'):(await getDocs(query(collection(db,'profiles'),orderBy('rating','desc'),limit(30)))).docs.map(d=>showUnrated(d.data())).filter(p=>p.games>0);
export const watchChallenges=(uid,cb,err)=>ranked?ranked.watch(s=>s.incoming,cb,err):onSnapshot(query(collection(db,'challenges'),where('to','==',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const watchOutgoing=(uid,cb,err)=>ranked?ranked.watch(s=>s.outgoing,cb,err):onSnapshot(query(collection(db,'challenges'),where('from','==',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const watchGame=(id,cb,err)=>ranked?ranked.watch(s=>s.games.find(g=>g.id===id),g=>{if(g)cb(g)},err):onSnapshot(doc(db,'games',id),d=>{if(d.exists())cb({id,...d.data()})},err);
export const watchGames=(uid,cb,err)=>ranked?ranked.watch(s=>s.games,cb,err):onSnapshot(query(collection(db,'games'),where('players','array-contains',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const call=async(name,data)=>ranked?ranked.api(name,data):(await httpsCallable(functions,name)(data)).data;

// Authoritative read used only when the live stream needs confirmation or recovery.
export const readGame=async id=>{if(ranked)return ranked.api('game',{gameId:id});const d=await getDoc(doc(db,'games',id));if(!d.exists())throw Error('Game not found.');return {id:d.id,...d.data()}};

export const watchRankedProfile=(cb,err)=>ranked?ranked.watch(s=>s.profile,cb,err):()=>{};
