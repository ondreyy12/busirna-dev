import {useEffect,useRef,useState,type ReactNode} from 'react';

type Kind='workouts'|'exercises'|'plans';
type State='waiting'|'ok'|'busy'|'offline'|'warning';
type Item={state:State;detail:string};
const labels:Record<Kind,string>={workouts:'Tréninky',exercises:'Cviky',plans:'Tréninkové plány'};
const initial:Record<Kind,Item>={
 workouts:{state:'waiting',detail:'Čeká na první kontrolu'},
 exercises:{state:'waiting',detail:'Čeká na první kontrolu'},
 plans:{state:'waiting',detail:'Čeká na první kontrolu'}
};
function classify(text:string,online:boolean):State{
 if(!online)return 'offline';
 if(/synchronizuji|probíhá operace/i.test(text))return 'busy';
 if(/selhala|selhalo|⚠️|vyžaduje|nelze potvrdit|nevyřešen|zastavena/i.test(text))return 'warning';
 if(/konflikt(?:y|ů|u)?\s*:\s*[1-9]/i.test(text)||/čekající odstranění\s*:\s*[1-9]/i.test(text))return 'warning';
 if(/✓|synchronizováno|hotovo|načteno/i.test(text))return 'ok';
 return 'waiting';
}
export default function SyncOverview({workouts,exercises,visible}:{workouts:ReactNode;exercises:ReactNode;visible:boolean}){
 const root=useRef<HTMLDivElement>(null);
 const [online,setOnline]=useState(navigator.onLine);
 const [items,setItems]=useState<Record<Kind,Item>>(initial);
 useEffect(()=>{
  const handle=(event:Event)=>{const {status,busy}=(event as CustomEvent<{status:string;busy:boolean}>).detail;setItems(old=>({...old,plans:{state:busy?'busy':classify(status,navigator.onLine),detail:status}}));};
  window.addEventListener('busirna:plan-sync-status',handle);
  return()=>window.removeEventListener('busirna:plan-sync-status',handle);
 },[]);
 useEffect(()=>{
  const connected=()=>setOnline(true),disconnected=()=>setOnline(false);
  window.addEventListener('online',connected);window.addEventListener('offline',disconnected);
  return()=>{window.removeEventListener('online',connected);window.removeEventListener('offline',disconnected)};
 },[]);
 useEffect(()=>{
  const node=root.current;if(!node)return;
  const scan=()=>{
   const next={} as Record<Kind,Item>;
   for(const kind of ['workouts','exercises'] as Kind[]){
    const section=node.querySelector(`[data-sync-kind="${kind}"]`);
    const text=section?.querySelector('[role="status"]')?.textContent?.trim()||'';
    next[kind]={state:classify(text,online),detail:text||'Čeká na první kontrolu'};
   }
   setItems(previous=>{const merged={...previous,...next};return JSON.stringify(previous)===JSON.stringify(merged)?previous:merged;});
  };
  const observer=new MutationObserver(scan);
  observer.observe(node,{subtree:true,childList:true,characterData:true});scan();
  return()=>observer.disconnect();
 },[online,visible]);
 const states=Object.values(items).map(x=>x.state);
 const aggregate:State=!online?'offline':states.includes('warning')?'warning':states.includes('busy')?'busy':states.includes('waiting')?'waiting':'ok';
 const caption:Record<State,string>={waiting:'Čeká na kontrolu',ok:'Vše synchronizováno',busy:'Probíhá synchronizace',offline:'Offline',warning:'Vyžaduje pozornost'};
 const icon:Record<State,string>={waiting:'◷',ok:'✅',busy:'🔄',offline:'📴',warning:'⚠️'};
 return <section className="card" aria-label="Synchronizace dat">
  <h2>☁️ Synchronizace dat</h2>
  <p role="status" aria-live="polite"><strong>{icon[aggregate]} {caption[aggregate]}</strong></p>
  <p className="muted">Automatická synchronizace běží při otevřené aplikaci. Technické podrobnosti a ruční ovládání jsou níže.</p>
  <div ref={root}>
   <details><summary>Podrobnosti synchronizace</summary>
    {(['workouts','exercises','plans'] as Kind[]).map(kind=><p key={kind} className="muted"><b>{labels[kind]}:</b> {icon[items[kind].state]} {items[kind].detail}</p>)}
    <div data-sync-kind="workouts">{workouts}</div>
    <div data-sync-kind="exercises">{exercises}</div>
    <div data-sync-kind="plans"><button type="button" className="outline" onClick={()=>window.dispatchEvent(new Event('busirna:plan-sync-now'))}>Synchronizovat plány nyní</button></div>
   </details>
  </div>
 </section>;
}
