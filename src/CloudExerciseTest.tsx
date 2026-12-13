import {useState} from 'react';
import {supabase} from './supabase';
type CloudExercise={id:string;user_id:string;name:string;muscle_group:string;custom:boolean};
export default function CloudExerciseTest(){
 const [rows,setRows]=useState<CloudExercise[]>([]);
 const [createdId,setCreatedId]=useState<string|null>(null);
 const [message,setMessage]=useState('Zatím neotestováno');
 const [busy,setBusy]=useState(false);
 async function currentUser(){const {data,error}=await supabase.auth.getUser();if(error)throw error;if(!data.user)throw new Error('Nejsi přihlášen');return data.user.id}
 async function run(action: () => Promise<void>) {
  setBusy(true);
  try {
    await action();
  } catch (e) {
    setMessage(
      e instanceof Error
        ? e.message
        : JSON.stringify(e)
    );
  } finally {
    setBusy(false);
  }
} const read=()=>run(async()=>{const userId=await currentUser();const {data,error}=await supabase.from('exercises').select('id,user_id,name,muscle_group,custom').eq('user_id',userId).order('name').limit(100);if(error)throw error;setRows((data||[]) as CloudExercise[]);setMessage(`Načteno ${data?.length||0} cviků aktuálního účtu.`)});
 const create=()=>run(async()=>{if(createdId){setMessage('Nejdřív smaž předchozí testovací záznam.');return}const userId=await currentUser();const id=crypto.randomUUID();const {error}=await supabase.from('exercises').insert({id,user_id:userId,name:'Cloud TEST '+id.slice(0,8),muscle_group:'Ostatní',custom:true});if(error)throw error;setCreatedId(id);setMessage('Testovací cvik vytvořen. Klikni Načíst.')});
 const remove=()=>run(async()=>{if(!createdId){setMessage('V této relaci nebyl vytvořen testovací cvik.');return}const userId=await currentUser();const {data,error}=await supabase.from('exercises').delete().eq('user_id',userId).eq('id',createdId).select('id');if(error)throw error;if(!data?.length)throw new Error('Záznam se nepodařilo odstranit');setRows(old=>old.filter(x=>x.id!==createdId));setCreatedId(null);setMessage('Testovací cvik odstraněn.')});
 return <section className="card" style={{marginTop:16}}><h2>☁️ Supabase: test cviků</h2><p className="muted">Testuje jen cloudovou tabulku exercises. Nemění lokální cviky ani tréninky.</p><div style={{display:'flex',flexWrap:'wrap',gap:8}}><button className="outline" disabled={busy} onClick={()=>void read()}>Načíst</button><button className="outline" disabled={busy||!!createdId} onClick={()=>void create()}>Vytvořit TEST cvik</button><button className="outline" disabled={busy||!createdId} onClick={()=>void remove()}>Smazat TEST cvik</button></div><p role="status">{message}</p><ul>{rows.map(x=><li key={x.id}>{x.name} ({x.muscle_group})</li>)}</ul></section>;
}
