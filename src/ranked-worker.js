export function createRankedClient(auth,base){
 let socket=null,reconnect=null,backoff=1000,userId=null,latest=null,timer=null;const listeners=new Set(),pending=new Map();let wsReadyAt=0,wsVerified=false,wsExpires=0;
 function failPending(){for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error('Connection interrupted; checking game state.'))}pending.clear()}
 const api=async(method,data={})=>{
  const user=auth.currentUser;if(!user)throw Error('Sign in first.');
  // Reuse an authenticated live connection for move submission, avoiding an
  // HTTP round trip and repeated JWT verification for every move.
  if(method==='submitMove'&&socket?.readyState===WebSocket.OPEN&&userId===user.uid&&Date.now()<wsExpires-5000&&Date.now()-wsReadyAt<24*60000&&user.emailVerified&&wsVerified){
   const id=crypto.randomUUID();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('Move confirmation delayed. Checking board.'))},10000);pending.set(id,{resolve,reject,timer});try{socket.send(JSON.stringify({id,method,data}))}catch(e){clearTimeout(timer);pending.delete(id);reject(e)}})
  }
  const token=await user.getIdToken();
  let r;try{r=await fetch(base+'/api',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({method,data})})}catch{throw Error('Ranked server unavailable. Try again shortly.')}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Ranked server unavailable. Try again shortly.');return j.data
 };
 function disconnect(){failPending();clearTimeout(reconnect);clearInterval(timer);reconnect=null;timer=null;if(socket){const old=socket;socket=null;old.close()}latest=null;userId=null;backoff=1000}
 function dispatch(state){latest=state;for(const l of listeners)try{l.cb(l.select(state))}catch(e){l.err(e)}}
 async function connect(){
  const uid=auth.currentUser?.uid;if(!uid||!listeners.size||socket)return;
  if(userId!==uid){latest=null;userId=uid}
  try{const verified=auth.currentUser?.emailVerified===true;const {ticket,sessionExpires}=await api('ticket');if(auth.currentUser?.uid!==uid||!listeners.size)return;
   const ws=new WebSocket(base.replace(/^http/,'ws')+'/ws?ticket='+encodeURIComponent(ticket));socket=ws;
   ws.onopen=()=>{wsVerified=verified;wsExpires=sessionExpires||0;wsReadyAt=Date.now();backoff=1000;clearInterval(timer);timer=setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send('ping')},45000)}
   ws.onmessage=e=>{if(ws!==socket||auth.currentUser?.uid!==uid||e.data==='pong')return;try{const j=JSON.parse(e.data);if(j.type==='state')dispatch(j.data);else if(j.type==='reply'){const p=pending.get(j.id);if(p){clearTimeout(p.timer);pending.delete(j.id);if(j.error)p.reject(Error(j.error));else p.resolve(j.data)}}}catch{}}
   ws.onclose=()=>{if(ws!==socket)return;socket=null;failPending();clearInterval(timer);retry()}
   ws.onerror=()=>ws.close()
  }catch(e){for(const l of listeners)l.err(e);retry()}
 }
 let connecting=false;
 window.addEventListener('online',()=>start());
 function start(){if(connecting||socket||!listeners.size)return;connecting=true;connect().finally(()=>{connecting=false;if(!socket&&listeners.size&&!reconnect)retry()})}
 function retry(){if(reconnect||!listeners.size||!auth.currentUser)return;reconnect=setTimeout(()=>{reconnect=null;start()},backoff);backoff=Math.min(30000,backoff*2)}
 function watch(select,cb,err){const l={select,cb,err};listeners.add(l);if(latest&&userId===auth.currentUser?.uid)cb(select(latest));start();return()=>{listeners.delete(l);if(!listeners.size)disconnect()}}
 return {api,watch,disconnect};
}
