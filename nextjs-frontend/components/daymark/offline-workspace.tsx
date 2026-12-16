"use client";
import {useEffect,useState} from "react";
import {DEVICE_VAULT_OWNER,openVault} from "./offline-vault";
import {overlayCompletions,readCompletions,storeCompletion} from "./completion-outbox";
import {taskDetails,type Task,type Workspace} from "./types";

export default function OfflineWorkspace(){
 const [lang,setLang]=useState<"en"|"fa">("en"),[pass,setPass]=useState(""),[workspace,setWorkspace]=useState<Workspace|null>(null);
 const [owner,setOwner]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const fa=lang==="fa";
 useEffect(()=>{
  const read=()=>{try{setOwner(localStorage.getItem(DEVICE_VAULT_OWNER));setLang(localStorage.getItem("daymark-language")==="fa"?"fa":"en")}catch{/* disabled */}};
  const change=(e:StorageEvent)=>{if(e.key===DEVICE_VAULT_OWNER||e.key===null){setWorkspace(null);read()}};
  const timer=setTimeout(read,0);
  window.addEventListener("storage",change);return()=>{clearTimeout(timer);window.removeEventListener("storage",change)};
 },[]);
 useEffect(()=>{
  if(!workspace?.owner_id)return;
  let alive=true,checking=false;
  const reconnect=async()=>{
   if(checking||document.visibilityState==="hidden")return;
   checking=true;
   try{
    const r=await fetch("/api/todo/workspace",{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!alive||!r.ok)return;
    const data=await r.json();
    if(!alive)return;
    if(data.owner_id===workspace.owner_id)location.replace("/dashboard");
    else{setWorkspace(null);setError(fa?"حساب آنلاین متفاوت است؛ نسخهٔ محلی قفل شد":"Online account differs; offline workspace locked");}
   }catch{/* stay available offline */}
   finally{checking=false;}
  };
  const id=setInterval(reconnect,4000);
  window.addEventListener("online",reconnect);
  return()=>{alive=false;clearInterval(id);window.removeEventListener("online",reconnect);};
 },[workspace?.owner_id,fa]);
 async function unlock(){
  if(!owner||busy)return;
  setBusy(true);setError("");
  try{
   const {state}=await openVault(owner,pass);
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
   setWorkspace(state);setPass("");
  }catch{setError(fa?"رمز درست نیست یا نسخهٔ آفلاین در دسترس نیست":"Incorrect passphrase or offline copy unavailable")}
  finally{setBusy(false)}
 }
 let pending:ReturnType<typeof readCompletions>=[];
 try{if(workspace&&owner)pending=readCompletions(localStorage,owner)}catch{/* storage unavailable */}
 const live=workspace?overlayCompletions(workspace,pending):null;
 function toggle(task:Task){
  if(!live||!owner||taskDetails(task).repeat!=="none")return;
  try{
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
   storeCompletion(localStorage,{owner_id:owner,taskId:task.id,base_version:task.details?.completion_version??null,
      mutation_id:crypto.randomUUID(),completed:!task.completed,on:new Date().toISOString()});
   setWorkspace({...workspace!,tasks:[...workspace!.tasks]});setError("");
  }catch{setError(fa?"تغییر ذخیره نشد":"Change was not saved")}
 }
 return <main dir={fa?"rtl":"ltr"} style={{maxWidth:"38rem",margin:"3rem auto",padding:"1rem"}}>
  <h1>{fa?"دی‌مارک آفلاین":"Daymark offline"}</h1>
  <p>{fa?"نسخهٔ محلی تسک‌های شخصی. برای سینک وارد همان حساب شو.":"Local copy of personal tasks. Sign in to the same account to sync."}</p>
  {!live&&owner&&<form onSubmit={e=>{e.preventDefault();void unlock()}}>
   <label>{fa?"رمز آفلاین":"Offline passphrase"} <input type="password" autoComplete="current-password" value={pass} onChange={e=>setPass(e.target.value)} required/></label>
   <button type="submit" disabled={busy}>{fa?"بازکردن":"Unlock"}</button>
  </form>}
  {!owner&&<p>{fa?"روی این دستگاه نسخه‌ای فعال نیست. یک بار آنلاین وارد شو و دسترسی آفلاین را فعال کن.":"No copy is enabled. Sign in once while online and prepare an offline copy."}</p>}
  {live&&<><p role="status">{fa?"در انتظار سینک":"Pending sync"}: {pending.filter(x=>!x.conflict).length}</p><ul>
   {live.tasks.map(task=><li key={task.id}>
     <label><input type="checkbox" checked={task.completed} disabled={taskDetails(task).repeat!=="none"||pending.some(x=>x.taskId===task.id&&x.conflict)} onChange={()=>toggle(task)}/> {task.title}</label>
   </li>)}
  </ul><button type="button" onClick={()=>setWorkspace(null)}>{fa?"قفل کردن":"Lock"}</button></>}
  {error&&<p role="alert">{error}</p>}
  <p><a href="/dashboard">{fa?"بازگشت آنلاین به داشبورد":"Return to online dashboard"}</a></p>
 </main>
}
