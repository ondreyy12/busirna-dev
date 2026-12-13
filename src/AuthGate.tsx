import {useEffect,useState,type FormEvent} from 'react';
import type {Session} from '@supabase/supabase-js';
import {supabase} from './supabase';
import {setActiveUserId} from './userDb';
import App from './App';
type Mode='login'|'register'|'forgot'|'recover';
export default function AuthGate(){
 const [session,setSession]=useState<Session|null>(null);
 const [loading,setLoading]=useState(true);
 const [mode,setMode]=useState<Mode>('login');
 const [email,setEmail]=useState('');const [password,setPassword]=useState('');
 const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 useEffect(()=>{
  let alive=true;
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
   if(!alive)return;
   setActiveUserId(next?.user.id??null);
   setSession(next);
   if(event==='PASSWORD_RECOVERY')setMode('recover');
   if(event==='SIGNED_OUT')setMode('login');
   setLoading(false);
  });
  return()=>{alive=false;subscription.unsubscribe();setActiveUserId(null)};
 },[]);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setMessage('');
  try{
   if(mode==='register'){
    const {error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:'https://ondreyy12.github.io/busirna-dev/'}});
    if(error)throw error;setMessage('Zkontroluj e-mail a potvrď registraci.');
   }else if(mode==='login'){
    const {error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error;
   }else if(mode==='forgot'){
    const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:'https://ondreyy12.github.io/busirna-dev/'});if(error)throw error;
    setMessage('Pokud účet existuje, dorazí e-mail s odkazem pro obnovení hesla.');
   }else{
    const {error}=await supabase.auth.updateUser({password});if(error)throw error;
    setMode('login');setMessage('Heslo bylo změněno.');
   }
  }catch(error){setMessage(error instanceof Error?error.message:'Operace selhala.')}finally{setBusy(false)}
 }
 if(loading)return <main className="authpanel">Ověřuji přihlášení…</main>;
 if(session&&mode!=='recover')return <div key={session.user.id}>
  <div className="authsession"><span>☁️ {session.user.email}</span><button type="button" onClick={()=>void supabase.auth.signOut()}>Odhlásit se</button></div>
  <App key={session.user.id}/>
 </div>;
 return <main className="authpanel"><h1>BUŠÍRNA DEV</h1><h2>{mode==='login'?'Přihlášení':mode==='register'?'Registrace':mode==='forgot'?'Obnovení hesla':'Nové heslo'}</h2>
 <form onSubmit={e=>void submit(e)}>
 {mode!=='recover'&&<label>E-mail<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
 {mode!=='forgot'&&<label>Heslo<input type="password" required minLength={10} autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
 <button className="primary" type="submit" disabled={busy}>{busy?'Zpracovávám…':mode==='login'?'Přihlásit':mode==='register'?'Registrovat':mode==='forgot'?'Odeslat odkaz':'Uložit heslo'}</button>
 </form>
 {mode!=='recover'&&<div className="authactions"><button type="button" onClick={()=>{setMode('login');setMessage('')}}>Přihlášení</button><button type="button" onClick={()=>{setMode('register');setMessage('')}}>Registrace</button><button type="button" onClick={()=>{setMode('forgot');setMessage('')}}>Zapomenuté heslo</button></div>}
 {message&&<p role="status">{message}</p>}
 </main>
}
