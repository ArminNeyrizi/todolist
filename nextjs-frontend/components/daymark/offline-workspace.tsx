"use client";
import {useEffect,useRef,useState} from "react";
import {DEVICE_VAULT_OWNER,openVault,readDrafts,saveVault,withDraftLock,writeDrafts,type OfflineTaskDraft} from "./offline-vault";
import {overlayCompletions,readCompletions,removeCompletion,storeCompletion} from "./completion-outbox";
import {taskDetails,type Task,type Workspace} from "./types";

type LocalState={workspace:Workspace;key:CryptoKey;salt:Uint8Array<ArrayBuffer>;drafts:OfflineTaskDraft[]};

export default function OfflineWorkspace(){
 const [lang,setLang]=useState<"en"|"fa">("en"),[pass,setPass]=useState(""),[local,setLocal]=useState<LocalState|null>(null);
 const [owner,setOwner]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [title,setTitle]=useState(""),[editing,setEditing]=useState<string|null>(null);
 const typing=useRef(false);
 const [conflict,setConflict]=useState<OfflineTaskDraft|null>(null);
 const active=useRef<LocalState|null>(null),changing=useRef(false),syncing=useRef(false);
 const fa=lang==="fa";
 function publish(state:LocalState|null){active.current=state;setLocal(state);}
 useEffect(()=>{
  const read=()=>{try{setOwner(localStorage.getItem(DEVICE_VAULT_OWNER));setLang(localStorage.getItem("daymark-language")==="fa"?"fa":"en")}catch{/* disabled */}};
  const change=(e:StorageEvent)=>{if(e.key===DEVICE_VAULT_OWNER||e.key===null||e.key?.startsWith("daymark-offline-drafts-v1:")){publish(null);read()}};
  const timer=setTimeout(read,0);
  window.addEventListener("storage",change);return()=>{clearTimeout(timer);window.removeEventListener("storage",change)};
 },[]);
 useEffect(()=>{
  if(!local?.workspace.owner_id)return;
  let alive=true;
  const reconnect=async()=>{
   if(typing.current||changing.current||syncing.current||document.visibilityState==="hidden")return;
   const state=active.current,account=state?.workspace.owner_id;
   if(!state||!account)return;
   let holdsSync=false;
   try{
    const r=await fetch("/api/todo/workspace",{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!alive||!r.ok||active.current!==state||typing.current||changing.current||syncing.current)return;
    syncing.current=true;holdsSync=true;
    const data=await r.json();
    if(!alive||active.current!==state)return;
    if(data.owner_id!==account){
     publish(null);setError(fa?"حساب آنلاین متفاوت است؛ نسخهٔ محلی قفل شد":"Online account differs; offline workspace locked");return;
    }
    if(!navigator.locks&&state.drafts.length===0){location.replace("/dashboard");return;}
    const finished=await withDraftLock(account,async()=>{
     let remaining=await readDrafts(account,state.key);
     for(const draft of [...remaining]){
      if(!alive||active.current!==state||localStorage.getItem(DEVICE_VAULT_OWNER)!==account)return false;
      const ack=await fetch("/api/todo/offline/task-operations",{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({...draft,owner_id:account}),
        cache:"no-store",signal:AbortSignal.timeout(8000)});
      if(!alive||active.current!==state)return false;
      if(ack.status===404||ack.status===409||ack.status===422){
       setConflict(draft);return false;
      }
      if(!ack.ok||(await ack.json()).applied!==true)return false;
      remaining=remaining.filter(x=>x.operation_id!==draft.operation_id);
      await writeDrafts(account,state.key,remaining);
     }
     return true;
    });
    if(!finished)return;
    // Do not reopen from a pre-sync snapshot the next time the network drops.
    for(const entry of readCompletions(localStorage,account)){
     if(entry.conflict)continue;
     if(!alive||active.current!==state||localStorage.getItem(DEVICE_VAULT_OWNER)!==account)return;
     const ack=await fetch(`/api/todo/tasks/${entry.taskId}/completion`,{method:"PATCH",
       headers:{"Content-Type":"application/json"},body:JSON.stringify({owner_id:account,base_version:entry.base_version,mutation_id:entry.mutation_id,completed:entry.completed}),
       cache:"no-store",signal:AbortSignal.timeout(8000)});
     if(ack.status===404||ack.status===409||ack.status===422){
      storeCompletion(localStorage,{...entry,conflict:true});
      break; // online dashboard already has completion conflict recovery
     }
     if(!ack.ok)return;
     removeCompletion(localStorage,entry);
    }
    const refreshed=await fetch("/api/todo/workspace",{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!refreshed.ok)return;
    const latest=await refreshed.json() as Workspace;
    if(!alive||active.current!==state||latest.owner_id!==account)return;
    await saveVault(account,latest,state.key,state.salt);
    if(alive&&active.current===state&&!typing.current)location.replace("/dashboard");
   }catch{/* stay available offline; encrypted drafts are retained */}
   finally{if(holdsSync)syncing.current=false;}
  };
  const id=setInterval(reconnect,4000);
  window.addEventListener("online",reconnect);
  return()=>{alive=false;clearInterval(id);window.removeEventListener("online",reconnect);};
 },[local?.workspace.owner_id,fa]);
 async function unlock(){
  if(!owner||busy)return;
  setBusy(true);setError("");setConflict(null);
  try{
   const {state,key,salt}=await openVault(owner,pass);
   const drafts=await readDrafts(owner,key);
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
   publish({workspace:state,key,salt,drafts});setPass("");
  }catch{setError(fa?"رمز درست نیست یا نسخهٔ آفلاین در دسترس نیست":"Incorrect passphrase or offline copy unavailable")}
  finally{setBusy(false)}
 }
 let pending:ReturnType<typeof readCompletions>=[];
 try{if(local&&owner)pending=readCompletions(localStorage,owner)}catch{/* storage unavailable */}
 const live=local?overlayCompletions(local.workspace,pending):null;
 const rendered=live?.tasks.filter(t=>!local?.drafts.some(d=>d.task_id===t.id&&d.action==="trash")).map(t=>{
  const rename=local?.drafts.find(d=>d.task_id===t.id&&d.action==="rename");
  return rename?.title?{...t,title:rename.title}:t;
 })??[];
 async function queueTask(action:"create"|"rename"|"trash",task?:Task){
  if(!local||!owner||changing.current||syncing.current||action!=="create"&&(!task||local.drafts.some(d=>d.task_id===task.id)||pending.some(x=>x.taskId===task.id)))return;
  const value=title.trim();
  if(action!=="trash"&&(!value||value.length>240))return;
  const revision=task?local.workspace.task_revisions?.[task.id]:undefined;
  if(action==="trash"&&!revision)return;
  changing.current=true;setBusy(true);setError("");
  try{
   const draft:OfflineTaskDraft={operation_id:crypto.randomUUID(),task_id:task?.id??crypto.randomUUID(),action,
    ...(action!=="trash"?{title:value}:{}),...(action==="rename"?{expected_title:task?.title}:{}),
    ...(action==="trash"?{base_revision:revision}:{})};
   const next=await withDraftLock(owner,async()=>{
    const current=await readDrafts(owner,local.key);
    if(task&&current.some(x=>x.task_id===task.id))throw Error("Task already pending");
    const updated=[...current,draft];await writeDrafts(owner,local.key,updated);return updated;
   });
   if(active.current===local)publish({...local,drafts:next});
   setTitle("");setEditing(null);typing.current=false;
  }catch{setError(fa?"تغییر ذخیره نشد":"Change was not saved")}
  finally{changing.current=false;setBusy(false)}
 }
 async function discard(draft:OfflineTaskDraft){
  if(!local||!owner||syncing.current||changing.current)return;
  if(!window.confirm(fa?"این تغییر محلی کنار گذاشته شود؟":"Discard this local change?"))return;
  changing.current=true;
  try{
   const next=await withDraftLock(owner,async()=>{
    const updated=(await readDrafts(owner,local.key)).filter(x=>x.operation_id!==draft.operation_id);
    await writeDrafts(owner,local.key,updated);return updated;
   });
   if(active.current===local)publish({...local,drafts:next});setConflict(null);
  }catch{setError(fa?"تغییر ذخیره نشد":"Change was not saved")}
  finally{changing.current=false;}
 }
 function toggle(task:Task){
  if(!local||!owner||taskDetails(task).repeat!=="none")return;
  try{
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
   storeCompletion(localStorage,{owner_id:owner,taskId:task.id,base_version:task.details?.completion_version??null,
      mutation_id:crypto.randomUUID(),completed:!task.completed,on:new Date().toISOString()});
   publish({...local});setError("");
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
  {live&&local&&<><p role="status">{fa?"در انتظار سینک":"Pending sync"}: {pending.filter(x=>!x.conflict).length+local.drafts.length}</p>
   <form onSubmit={e=>{e.preventDefault();void queueTask(editing?"rename":"create",rendered.find(t=>t.id===editing))}}>
    <label>{editing?(fa?"عنوان جدید":"New title"):(fa?"عنوان تسک جدید":"New task title")} <input value={title} onChange={e=>{setTitle(e.target.value);typing.current=!!e.target.value.trim()}} maxLength={240} required/></label>
    <button type="submit" disabled={busy}>{editing?(fa?"تغییر عنوان":"Rename"):(fa?"ساخت تسک":"Create task")}</button>
    {editing&&<button type="button" onClick={()=>{setTitle("");setEditing(null);typing.current=false}}>{fa?"لغو":"Cancel"}</button>}
   </form>
   {conflict&&<div role="alert">{fa?"تعارض با نسخهٔ سرور؛ پیش‌نویس هنوز ذخیره است.":"Server conflict; your draft is still saved."} <button type="button" onClick={()=>void discard(conflict)}>{fa?"کنار گذاشتن تغییر محلی":"Discard local change"}</button></div>}
   <ul>
    {local.drafts.filter(d=>d.action==="create").map(d=><li key={d.task_id}>{d.title} · {fa?"در انتظار سینک":"Pending sync"}</li>)}
    {rendered.map(task=>{const queued=local.drafts.some(d=>d.task_id===task.id);return <li key={task.id}>
     <label><input type="checkbox" checked={task.completed} disabled={queued||taskDetails(task).repeat!=="none"||pending.some(x=>x.taskId===task.id&&x.conflict)} onChange={()=>toggle(task)}/> {task.title}</label>
     <button type="button" disabled={queued||busy||pending.some(x=>x.taskId===task.id)} onClick={()=>{setEditing(task.id);setTitle(task.title);typing.current=true}}>{fa?"ویرایش عنوان":"Edit title"}</button>
     <button type="button" disabled={queued||busy||!live.task_revisions?.[task.id]||pending.some(x=>x.taskId===task.id)} onClick={()=>{if(window.confirm(fa?"به سطل زباله منتقل شود؟":"Move to trash?"))void queueTask("trash",task)}}>{fa?"انتقال به سطل":"Move to trash"}</button>
    </li>})}
   </ul>
   <button type="button" onClick={()=>{publish(null);setTitle("");setEditing(null);setConflict(null);typing.current=false}}>{fa?"قفل کردن":"Lock"}</button></>}
  {error&&<p role="alert">{error}</p>}
  <p><a href="/dashboard">{fa?"بازگشت آنلاین به داشبورد":"Return to online dashboard"}</a></p>
 </main>
}
