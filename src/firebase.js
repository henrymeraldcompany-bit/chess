import {initializeApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult,createUserWithEmailAndPassword,signInWithEmailAndPassword,sendEmailVerification,sendPasswordResetEmail,signOut,onAuthStateChanged} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,query,collection,where,orderBy,limit,getDocs,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore';
import {getFunctions,connectFunctionsEmulator,httpsCallable} from 'firebase/functions';
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const emulated=local&&import.meta.env.VITE_USE_EMULATORS==='true';
export const rankedEnabled=emulated||import.meta.env.VITE_RANKED_ENABLED==='true';
const app=initializeApp(emulated?{apiKey:'demo-gozie-chess-key',authDomain:'demo-gozie-chess.firebaseapp.com',projectId:'demo-gozie-chess',appId:'1:000000000000:web:gozie'}:{apiKey:'AIzaSyAaWfHCE7QRRKxEtkEMFExqa5grDa2urfE',authDomain:location.hostname==='gozie-chess.web.app'?'gozie-chess.web.app':'gozie-chess.firebaseapp.com',projectId:'gozie-chess',storageBucket:'gozie-chess.firebasestorage.app',messagingSenderId:'125086254573',appId:'1:125086254573:web:c7c61d16b39baea8e9d3e4'});
export const auth=getAuth(app),db=getFirestore(app),functions=getFunctions(app,'us-central1');
if(emulated){connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8080);connectFunctionsEmulator(functions,'127.0.0.1',5001)}
export async function google(){const provider=new GoogleAuthProvider();try{return await signInWithPopup(auth,provider)}catch(e){if(e.code==='auth/popup-blocked'&&['gozie-chess.firebaseapp.com','gozie-chess.web.app'].includes(location.hostname))return signInWithRedirect(auth,provider);throw e}}
export async function emailLogin(email,password,signup){if(signup){const result=await createUserWithEmailAndPassword(auth,email,password);await sendEmailVerification(result.user);return result}return signInWithEmailAndPassword(auth,email,password)}
export const resetPassword=email=>sendPasswordResetEmail(auth,email);
export {signOut,onAuthStateChanged,getRedirectResult,sendEmailVerification};
export const getProfile=async uid=>(await getDoc(doc(db,'profiles',uid))).data();
export async function createProfile(user,handle,displayName,country){const profile=doc(db,'profiles',user.uid),claim=doc(db,'handles',handle);return runTransaction(db,async tx=>{const [old,taken]=await Promise.all([tx.get(profile),tx.get(claim)]);if(old.exists())return old.data();if(taken.exists())throw new Error('Username already taken. Try another.');const data={uid:user.uid,handle,displayName,country,rating:800,games:0,wins:0,draws:0,losses:0,createdAt:serverTimestamp()};tx.set(claim,{uid:user.uid});tx.set(profile,data);return data})}
export const findPlayers=async prefix=>(await getDocs(query(collection(db,'profiles'),orderBy('handle'),where('handle','>=',prefix),where('handle','<=',prefix+'\uf8ff'),limit(20)))).docs.map(d=>d.data());
export const topPlayers=async()=>(await getDocs(query(collection(db,'profiles'),orderBy('rating','desc'),limit(30)))).docs.map(d=>d.data());
export const watchChallenges=(uid,cb,err)=>onSnapshot(query(collection(db,'challenges'),where('to','==',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const watchOutgoing=(uid,cb,err)=>onSnapshot(query(collection(db,'challenges'),where('from','==',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const watchGame=(id,cb,err)=>onSnapshot(doc(db,'games',id),d=>{if(d.exists())cb({id,...d.data()})},err);
export const watchGames=(uid,cb,err)=>onSnapshot(query(collection(db,'games'),where('players','array-contains',uid)),s=>cb(s.docs.map(d=>({id:d.id,...d.data()}))),err);
export const call=async(name,data)=>(await httpsCallable(functions,name)(data)).data;
