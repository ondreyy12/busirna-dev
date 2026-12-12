import {useState} from 'react';
import type {Workout} from './types';
import {pointsFor} from './Stats';
type Badge={id:string;icon:string;title:string;description:string;unlocked:boolean};
export function gameStats(workouts:Workout[]){
 const finished=workouts.filter(w=>w.finishedAt);const ids=new Set(finished.flatMap(w=>w.exercises.map(e=>e.exerciseId)));let improvements=0;
 for(const id of ids){const points=pointsFor(finished,id);let best=-1;for(const p of points){if(p.weight>best){if(best>=0)improvements++;best=p.weight}}}
 const totalSets=finished.reduce((n,w)=>n+w.exercises.reduce((m,e)=>m+e.sets.filter(s=>s.completed).length,0),0);
 const reps=finished.reduce((n,w)=>n+w.exercises.reduce((m,e)=>m+e.sets.filter(s=>s.completed).reduce((k,s)=>k+s.reps,0),0),0);
 const days=new Set(finished.map(w=>new Date(w.startedAt).toLocaleDateString('en-CA'))).size;
 const badges:Badge[]=[
 {id:'first',icon:'🚀',title:'První krok',description:'Dokonči první trénink',unlocked:finished.length>=1},
 {id:'five',icon:'🔥',title:'Rozjezd',description:'Dokonči 5 tréninků',unlocked:finished.length>=5},
 {id:'twentyfive',icon:'💪',title:'Železná vůle',description:'Dokonči 25 tréninků',unlocked:finished.length>=25},
 {id:'hundred',icon:'🦍',title:'Gym Beast',description:'Dokonči 100 tréninků',unlocked:finished.length>=100},
 {id:'record',icon:'🏆',title:'Silnější než včera',description:'Překonej svůj první rekord',unlocked:improvements>=1},
 {id:'records10',icon:'👑',title:'Král železa',description:'Překonej 10 rekordů',unlocked:improvements>=10},
 {id:'sets50',icon:'⚡',title:'50 sérií',description:'Dokonči 50 sérií',unlocked:totalSets>=50},
 {id:'reps1000',icon:'🔢',title:'Tisícovka',description:'Zaznamenej 1 000 opakování',unlocked:reps>=1000},
 {id:'days10',icon:'📅',title:'Pravidelnost',description:'Cvič v 10 různých dnech',unlocked:days>=10}
 ];
 const exerciseBlocks=finished.reduce((n,w)=>n+w.exercises.filter(e=>e.sets.some(s=>s.completed)).length,0);
   const volume=finished.reduce((n,w)=>n+w.exercises.reduce((m,e)=>m+e.sets.filter(s=>s.completed).reduce((k,s)=>k+s.weightKg*s.reps,0),0),0);
   const biggestWorkout=Math.max(0,...finished.map(w=>w.exercises.filter(e=>e.sets.some(s=>s.completed)).length));
   badges.push(
    {id:'variety5',icon:'🎯',title:'Pestrý trénink',description:'5 cviků v jednom tréninku',unlocked:biggestWorkout>=5},
    {id:'variety8',icon:'🧩',title:'Kompletní sestava',description:'8 cviků v jednom tréninku',unlocked:biggestWorkout>=8},
    {id:'exercise100',icon:'🏋️',title:'Sto cviků',description:'100 odcvičených cviků celkem',unlocked:exerciseBlocks>=100},
    {id:'sets200',icon:'💥',title:'Dvě stě sérií',description:'Dokonči 200 sérií',unlocked:totalSets>=200},
    {id:'volume10000',icon:'⚖️',title:'Deset tun',description:'Celkový objem 10 000 kg',unlocked:volume>=10000},
    {id:'reps5000',icon:'🔢',title:'Pět tisíc',description:'Zaznamenej 5 000 opakování',unlocked:reps>=5000}
   );
   const earned=badges.filter(b=>b.unlocked).length;const xp=finished.length*50+improvements*25+earned*50+exerciseBlocks*5+totalSets*2;
 const level=Math.floor(xp/200)+1;const progress=xp%200;const titles=['Rookie','Iron Starter','Gym Explorer','Iron Warrior','Power Builder','Gym Legend'];const title=titles[Math.min(titles.length-1,Math.floor((level-1)/3))];
 return {xp,level,progress,title,badges,improvements,earned,exerciseBlocks,totalSets,reps,volume};
}
export default function Gamification({workouts,onlyLevel=false,onlyAchievements=false}:{workouts:Workout[];onlyLevel?:boolean;onlyAchievements?:boolean}){const g=gameStats(workouts);const [expanded,setExpanded]=useState(false);const recent=[...g.badges.filter(b=>b.unlocked)].reverse().slice(0,1);const preview=[...recent,...g.badges.filter(b=>!b.unlocked).slice(0,1-recent.length)];const visible=expanded?g.badges:preview;return <>{!onlyAchievements&&<section className="card gamecard"><div className="row"><div><small>TVŮJ LEVEL</small><h2>LEVEL {g.level} · {g.title}</h2></div><span className="levelbadge">🏅 {g.level}</span></div><div className="xpbar"><div style={{width:`${g.progress/200*100}%`}}/></div><p className="muted">{g.progress} / 200 XP do dalšího levelu · Celkem {g.xp} XP</p><p className="muted">+50 XP za trénink · +5 XP za cvik · +2 XP za sérii · +25 XP za rekord · +50 XP za odznak</p></section>}{!onlyLevel&&<section className="card"><div className="row"><h2>🏆 Achievementy <span className="muted">{g.earned}/{g.badges.length}</span></h2><button className="textbutton" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>{expanded?'Skrýt':'Zobrazit vše →'}</button></div><p className="muted">{g.exerciseBlocks} cviků · {g.totalSets} sérií · {g.reps} opakování · {Math.round(g.volume).toLocaleString("cs-CZ")} kg objemu</p><div className="badges">{visible.map(b=><div key={b.id} className={'badge '+(b.unlocked?'unlocked':'locked')}><span className="badgeicon">{b.icon}</span><div><b>{b.title}</b><small>{b.description}</small></div><span>{b.unlocked?'✓':'🔒'}</span></div>)}</div></section>}</>}
