import NumberField from './NumberField';
import {useRef,useState} from 'react';
import type {SetEntry} from './types';
export default function SwipeSetRow({set,index,onChange,onDelete,onDuplicate}:{set:SetEntry;index:number;onChange:(patch:Partial<SetEntry>)=>void;onDelete:()=>void;onDuplicate:()=>void}){
 const [menu,setMenu]=useState(false);const startX=useRef<number|null>(null);const startY=useRef<number|null>(null);const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const clear=()=>{if(timer.current){clearTimeout(timer.current);timer.current=null}};
 return <div className="swipewrapper"><div className="set-row" onContextMenu={e=>{e.preventDefault();setMenu(true)}} onTouchStart={e=>{startX.current=e.touches[0].clientX;startY.current=e.touches[0].clientY;clear();timer.current=setTimeout(()=>setMenu(true),600)}} onTouchMove={e=>{if(startX.current!==null&&(Math.abs(e.touches[0].clientX-startX.current)>15||Math.abs(e.touches[0].clientY-(startY.current||0))>15))clear()}} onTouchEnd={e=>{clear();if(startX.current!==null&&startX.current-e.changedTouches[0].clientX>60)setMenu(true);startX.current=null;startY.current=null}} onTouchCancel={clear}>
 <span>{index+1}</span><NumberField label={`Váha série ${index+1}`} value={set.weightKg} step="0.5" onChange={weightKg=>onChange({weightKg})}/><NumberField label={`Opakování série ${index+1}`} value={set.reps} integer onChange={reps=>onChange({reps})}/><input aria-label={`Dokončení série ${index+1}`} type="checkbox" checked={set.completed} onChange={e=>onChange({completed:e.target.checked})}/><button className="danger" aria-label={`Možnosti série ${index+1}`} onClick={()=>setMenu(v=>!v)}>⋯</button></div>
 {menu&&<div className="swipeactions"><button onClick={()=>{onDuplicate();setMenu(false)}}>Duplikovat</button><button className="danger" onClick={()=>{onDelete();setMenu(false)}}>🗑 Smazat</button><button onClick={()=>setMenu(false)}>Zavřít</button></div>}</div>
}
