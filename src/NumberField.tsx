import {useEffect,useState} from 'react';
export default function NumberField({value,onChange,label,step='1',integer=false}:{value:number;onChange:(v:number)=>void;label:string;step?:string;integer?:boolean}){
 const [text,setText]=useState(String(value));const [focused,setFocused]=useState(false);
 useEffect(()=>{if(!focused)setText(String(value))},[value,focused]);
 const commit=()=>{setFocused(false);const n=Number(text.replace(',','.'));if(text.trim()!==''&&Number.isFinite(n)&&n>0){const next=integer?Math.floor(n):n;if(next>0){onChange(next);setText(String(next));return}}setText(String(value))};
 return <input aria-label={label} type="text" inputMode={integer?'numeric':'decimal'} value={text} onFocus={e=>{setFocused(true);e.currentTarget.select()}} onChange={e=>{const v=e.target.value;if(/^\d*(?:[.,]\d*)?$/.test(v))setText(v)}} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} />;
}
