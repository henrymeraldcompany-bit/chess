export function createRankedClient(auth,base){
 let socket=null,reconnect=null,backoff=1000,userId=null,latest=null,timer=null;const listeners=new Set();
 const api=async(method,data={})=>{
  const user=auth.currentUser;if(!user)throw Error('Sign in first.');
  const token=await user.getIdToken();
  let r;try{r=await fetch(base+'/api',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({method,data})})}catch{throw Error('Ranked server unavailable. Try again shortly.')}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||'Ranked server unavailable. Try again shortly.');return j.data
 };
 function disconnect(){clearTimeout(reconnect);clearInterval(timer);reconnect=null;timer=null;if(socket){const old=socket;socket=null;old.close()}latest=null;userId=null;backoff=1000}
 function dispatch(state){latest=state;for(const l of listeners)try{l.cb(l.select(state))}catch(e){l.err(e)}}
 async function connect(){
  const uid=auth.currentUser?.uid;if(!uid||!listeners.size||socket)return;
  if(userId!==uid){latest=null;userId=uid}
  try{const {ticket}=await api('ticket');if(auth.currentUser?.uid!==uid||!listeners.size)return;
   const ws=new WebSocket(base.replace(/^http/,'ws')+'/ws?ticket='+encodeURIComponent(ticket));socket=ws;
   ws.onopen=()=>{backoff=1000;clearInterval(timer);timer=setInterval(()=>{if(ws.readyState===WebSocket.OPEN)ws.send('ping')},45000)}
   ws.onmessage=e=>{if(ws!==socket||auth.currentUser?.uid!==uid||e.data==='pong')return;try{const j=JSON.parse(e.data);if(j.type==='state')dispatch(j.data)}catch{}}
   ws.onclose=()=>{if(ws!==socket)return;socket=null;clearInterval(timer);retry()}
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
