// Bounded, case-insensitive username prefix search. Invalidate old requests
// immediately on input, selection, navigation, or account changes.
export function createPlayerSearch({find,change,active,delay=250,timeout=10000}){
 let generation=0,timer=null,deadline=null;
 let state={text:'',status:'idle',players:[],selected:null};
 const publish=next=>{state=next;change(state)};
 const cancel=()=>{generation++;clearTimeout(timer);clearTimeout(deadline);timer=null;deadline=null};
 function search(text,immediate=false){
  cancel();
  const prefix=text.trim().replace(/^@/,'').toLowerCase();
  const base={text,players:[],selected:null};
  if(!prefix){publish({...base,status:'idle'});return}
  if(!/^[a-z0-9_]{1,20}$/.test(prefix)){publish({...base,status:'invalid'});return}
  if(!active()){publish({...base,status:'idle'});return}
  const id=generation,uid=active();
  publish({...base,status:'loading'});
  const current=()=>generation===id&&active()===uid;
  async function run(){
   if(!current())return;
   deadline=setTimeout(()=>{if(current()){cancel();publish({...base,status:'error'})}},timeout);
   try{
    const players=(await find(prefix)).filter(p=>p.uid!==uid&&p.handle?.toLowerCase().startsWith(prefix));
    if(!current())return;
    clearTimeout(deadline);
    const exact=immediate?players.find(p=>p.handle===prefix):null;
    publish({...base,status:players.length?'results':'empty',players,selected:exact||null});
   }catch{if(current()){clearTimeout(deadline);publish({...base,status:'error'})}}
  }
  if(immediate)void run();else timer=setTimeout(run,delay);
 }
 function select(uid){
  const player=state.players.find(p=>p.uid===uid);
  if(!player||!active())return;
  cancel();publish({...state,selected:player});
 }
 function reset(){cancel();publish({text:'',status:'idle',players:[],selected:null})}
 return {search,select,reset,get state(){return state}};
}
