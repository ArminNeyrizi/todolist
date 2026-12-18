"use client";
import {useEffect,useRef,useState} from "react";
import {
 DEVICE_VAULT_OWNER,isBlockDraft,isTaskDraft,openVault,personalSnapshot,projectPlanner,pullPlanner,readDrafts,
 readPlanner,savePlanner,saveVault,withDraftLock,writeDrafts,type EditableTaskFields,type OfflinePlanner,
 type OfflineSnapshot,type OfflineDraft,type OfflineBlockDraft,type OfflineTaskDraft,type VaultSalt
} from "./offline-vault";
import OfflinePlannerPanel,{type PlannerChange} from "./offline-planner";
import {overlayCompletions,readCompletions,removeCompletion,storeCompletion} from "./completion-outbox";
import {taskDetails,type Task,type Workspace} from "./types";

type TagConflict = "tag_unavailable" | "task_tag_changed" | "task_tag_limit";
type OfflineConflict = {draft:OfflineDraft;reason?:TagConflict};
const tagConflictCopy:Record<TagConflict,[string,string]>={
 tag_unavailable:["That tag no longer exists in your catalog.","این برچسب دیگه در فهرستت نیست."],
 task_tag_changed:["This tag assignment changed on another device.","اتصال این برچسب روی دستگاه دیگری عوض شده."],
 task_tag_limit:["This task already has the maximum number of tags.","تعداد برچسب‌های این تسک به سقف رسیده."],
};
type LocalState={workspace:OfflineSnapshot;key:CryptoKey;salt:VaultSalt;drafts:OfflineDraft[];planner:OfflinePlanner|null};

export default function OfflineWorkspace(){
 const [lang,setLang]=useState<"en"|"fa">("en"),[pass,setPass]=useState(""),[local,setLocal]=useState<LocalState|null>(null);
 const [owner,setOwner]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [title,setTitle]=useState(""),[editing,setEditing]=useState<string|null>(null);
 const [fields,setFields]=useState<EditableTaskFields|null>(null);
 const typing=useRef(false),plannerEditing=useRef(false);
 const [conflict,setConflict]=useState<OfflineConflict|null>(null);
 const active=useRef<LocalState|null>(null),changing=useRef(false),syncing=useRef(false);
 const fa=lang==="fa";
 function publish(state:LocalState|null){active.current=state;setLocal(state);}
 useEffect(()=>{
  const read=()=>{try{setOwner(localStorage.getItem(DEVICE_VAULT_OWNER));setLang(localStorage.getItem("daymark-language")==="fa"?"fa":"en")}catch{/* disabled */}};
  const change=(e:StorageEvent)=>{if(e.key===DEVICE_VAULT_OWNER||e.key===null||e.key?.startsWith("daymark-offline-drafts-v1:")||e.key?.startsWith("daymark-offline-blocks-v1:")){publish(null);clearEditor();plannerEditing.current=false;setConflict(null);read()}};
  const timer=setTimeout(read,0);
  window.addEventListener("storage",change);return()=>{clearTimeout(timer);window.removeEventListener("storage",change)};
 },[]);
 useEffect(()=>{
  if(!local?.workspace.owner_id)return;
  let alive=true;
  const reconnect=async()=>{
   if(typing.current||plannerEditing.current||changing.current||syncing.current||document.visibilityState==="hidden")return;
   const state=active.current,account=state?.workspace.owner_id;
   if(!state||!account)return;
   let holdsSync=false;
   try{
    const r=await fetch("/api/todo/workspace",{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!alive||!r.ok||active.current!==state||typing.current||plannerEditing.current||changing.current||syncing.current)return;
    syncing.current=true;holdsSync=true;
    const data=await r.json();
    if(!alive||active.current!==state)return;
    if(data.owner_id!==account){
     publish(null);clearEditor();plannerEditing.current=false;setConflict(null);setError(fa?"حساب آنلاین متفاوت است؛ نسخهٔ محلی قفل شد":"Online account differs; offline workspace locked");return;
    }
    if(!navigator.locks&&state.drafts.length===0){location.replace("/dashboard");return;}
    const finished=await withDraftLock(account,async()=>{
     let remaining=await readDrafts(account,state.key);
     const initialCount=remaining.length;
     let rejected:OfflineDraft|null=null;
     let plannerUpdated=false;
     for(const draft of [...remaining]){
      if(!alive||active.current!==state||localStorage.getItem(DEVICE_VAULT_OWNER)!==account)return false;
      const endpoint=isBlockDraft(draft)?"/api/daymark/time/offline-operations":"/api/todo/offline/task-operations";
      const ack=await fetch(endpoint,{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({...draft,owner_id:account}),
        cache:"no-store",signal:AbortSignal.timeout(8000)});
      if(!alive||active.current!==state)return false;
      if(ack.status===404||ack.status===409||ack.status===422){
       if(!rejected){
        rejected=draft;
        let reason:TagConflict|undefined;
        if(draft.action==="tag"&&ack.status===409){
         const body=await ack.json().catch(()=>null);
         const code=body?.detail?.code;
         if(code==="tag_unavailable"||code==="task_tag_changed"||code==="task_tag_limit")reason=code;
        }
        if(!alive||active.current!==state)return false;
        setConflict({draft,reason});
       }
       continue;
      }
      if(!ack.ok||(await ack.json()).applied!==true)return false;
      plannerUpdated||=isBlockDraft(draft);
      remaining=remaining.filter(x=>x.operation_id!==draft.operation_id);
     }
     // Keep acknowledged drafts until their new baseline is safely encrypted.
     // A crash/network failure before this point can replay their receipts.
     if(remaining.length!==initialCount){
      const response=await fetch("/api/todo/workspace",{cache:"no-store",signal:AbortSignal.timeout(5000)});
      if(!response.ok)return false;
      const latest=await response.json() as Workspace;
      if(!alive||active.current!==state||latest.owner_id!==account||localStorage.getItem(DEVICE_VAULT_OWNER)!==account)return false;
      const planner=plannerUpdated?await pullPlanner(account):state.planner;
      if(!alive||active.current!==state||localStorage.getItem(DEVICE_VAULT_OWNER)!==account)return false;
      await saveVault(account,latest,state.key,state.salt);
      if(plannerUpdated&&planner)await savePlanner(account,planner,state.key);
      await writeDrafts(account,state.key,remaining);
      if(rejected&&active.current===state)publish({...state,workspace:personalSnapshot(latest),drafts:remaining,planner});
     }
     return !rejected;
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
    if(alive&&active.current===state&&!typing.current&&!plannerEditing.current)location.replace("/dashboard");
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
   const planner=await readPlanner(owner,key).catch(()=>null);
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
   publish({workspace:state,key,salt,drafts,planner});setPass("");
  }catch{setError(fa?"رمز درست نیست یا نسخهٔ آفلاین در دسترس نیست":"Incorrect passphrase or offline copy unavailable")}
  finally{setBusy(false)}
 }
 let pending:ReturnType<typeof readCompletions>=[];
 try{if(local&&owner)pending=readCompletions(localStorage,owner)}catch{/* storage unavailable */}
 const live=local?overlayCompletions(local.workspace,pending):null;
 const taskDrafts=local?.drafts.filter(isTaskDraft)??[];
 const rendered=live?.tasks.filter(t=>!taskDrafts.some(d=>d.task_id===t.id&&d.action==="trash")).map(t=>{
  const draft=taskDrafts.find(d=>d.task_id===t.id);
  if(draft?.action==="rename")return {...t,title:draft.title};
  if(draft?.action==="edit")return {...t,...draft.changes};
  if(draft?.action==="tag"){
   const name=local?.workspace.tagCatalog?.find(tag=>tag.id===draft.tag_id)?.name;
   if(name){
    const details=taskDetails(t);
    const tags=details.tags.filter(tag=>tag!==name);
    return {...t,details:{...details,tags:draft.tagged?[...tags,name]:tags}};
   }
  }
  return t;
 })??[];
 const editingTask=local?.workspace.tasks.find(t=>t.id===editing);
 const constraints=local?.workspace.fieldEditing;
 function clearEditor(){setTitle("");setFields(null);setEditing(null);typing.current=false;}
 function editTask(task:Task){
  setEditing(task.id);setTitle(task.title);typing.current=true;
  setFields(constraints?{
   title:task.title,description:task.description,due_date:task.due_date,
   priority:task.priority,project_id:task.project_id,
  }:null);
 }
 async function queueTask(action:"create"|"rename"|"edit"|"trash",task?:Task){
  if(!local||!owner||changing.current||syncing.current||action!=="create"&&(!task||taskDrafts.some(d=>d.task_id===task.id)||pending.some(x=>x.taskId===task.id)))return;
  const shared={operation_id:crypto.randomUUID(),task_id:task?.id??crypto.randomUUID()};
  let draft:OfflineTaskDraft;
  if(action==="edit"){
   if(!task||!fields||!constraints)return;
   const candidate={...fields,title:fields.title.trim()};
   if(!candidate.title)return;
   const changes:Partial<EditableTaskFields>={},expected:Partial<EditableTaskFields>={};
   function capture<K extends keyof EditableTaskFields>(key:K){
    if(!task||task[key]===candidate[key])return;
    expected[key]=task[key];changes[key]=candidate[key];
   }
   capture("title");capture("description");capture("due_date");capture("priority");capture("project_id");
   if(!Object.keys(changes).length){clearEditor();return;}
   draft={...shared,action,changes,expected};
  }else if(action==="trash"){
   const revision=local.workspace.task_revisions?.[shared.task_id];
   if(!revision)return;
   draft={...shared,action,base_revision:revision};
  }else{
   const value=title.trim();
   if(!value||value.length>240)return;
   if(action==="rename"&&!task)return;
   draft=action==="create"?{...shared,action,title:value}:{...shared,action,title:value,expected_title:task!.title};
  }
  changing.current=true;setBusy(true);setError("");
  try{
   const next=await withDraftLock(owner,async()=>{
    const current=await readDrafts(owner,local.key);
    if(task&&current.some(x=>isTaskDraft(x)&&x.task_id===task.id))throw Error("Task already pending");
    const updated=[...current,draft];await writeDrafts(owner,local.key,updated);return updated;
   });
   if(active.current===local)publish({...local,drafts:next});
   clearEditor();
  }catch{setError(fa?"تغییر ذخیره نشد":"Change was not saved")}
  finally{changing.current=false;setBusy(false)}
 }
 async function queueTag(task:Task,tagId:string,desired:boolean){
  if(!local||!owner||changing.current||syncing.current||pending.some(x=>x.taskId===task.id))return;
  const tag=local.workspace.tagCatalog?.find(item=>item.id===tagId);
  const original=local.workspace.tasks.find(item=>item.id===task.id);
  if(!tag||!original)return;
  const baseTags=taskDetails(original).tags;
  const expected=baseTags.includes(tag.name);
  if(desired===expected||desired&&baseTags.length>=12)return;
  changing.current=true;setBusy(true);setError("");
  try{
   const next=await withDraftLock(owner,async()=>{
    const current=await readDrafts(owner,local.key);
    if(current.some(item=>isTaskDraft(item)&&item.task_id===task.id))throw Error("Task already pending");
    const draft:OfflineTaskDraft={operation_id:crypto.randomUUID(),task_id:task.id,
      action:"tag",tag_id:tag.id,tagged:desired,expected_tagged:expected};
    const updated=[...current,draft];await writeDrafts(owner,local.key,updated);return updated;
   });
   if(active.current===local)publish({...local,drafts:next});
  }catch{setError(fa?"تغییر برچسب ذخیره نشد":"Tag change was not saved")}
  finally{changing.current=false;setBusy(false)}
 }
 async function queueBlock(change:PlannerChange){
  if(!local?.planner||!owner||changing.current||syncing.current)return false;
  changing.current=true;setBusy(true);setError("");
  try{
   const next=await withDraftLock(owner,async()=>{
    const current=await readDrafts(owner,local.key),planner=await readPlanner(owner,local.key);
    if(!planner)throw Error("Offline Planner unavailable");
    const id=change.action==="block_create"?crypto.randomUUID():change.block.id;
    const queued=current.filter(isBlockDraft);
    const latest=projectPlanner(planner,queued).find(block=>block.id===id);
    const prior=queued.filter(draft=>draft.entry_id===id).at(-1);
    const keys={operation_id:crypto.randomUUID(),entry_id:id,depends_on:prior?.operation_id??null};
    let draft:OfflineBlockDraft;
    if(change.action==="block_create")draft={...keys,action:change.action,schedule:change.schedule,task_id:change.task_id};
    else{
     if(!latest||latest.version!==change.block.version)throw Error("Block changed after editing began");
     draft=change.action==="block_edit"?{...keys,action:change.action,schedule:change.schedule,version:latest.version}:
       {...keys,action:change.action,version:latest.version};
    }
    const updated=[...current,draft];await writeDrafts(owner,local.key,updated);return {updated,planner};
   });
   if(active.current===local)publish({...local,drafts:next.updated,planner:next.planner});
   return true;
  }catch{setError(fa?"بازه ذخیره نشد":"Planner block was not saved");return false}
  finally{changing.current=false;setBusy(false)}
 }
 async function discard(draft:OfflineDraft){
  if(!local||!owner||syncing.current||changing.current)return;
  const isPlanner=isBlockDraft(draft);
  if(!window.confirm(isPlanner
   ?(fa?"تمام تغییرات همگام‌نشدهٔ همین بازه کنار گذاشته شوند؟":"Discard all unsynced changes for this block?")
   :(fa?"این تغییر محلی کنار گذاشته شود؟":"Discard this local change?")))return;
  changing.current=true;
  try{
   const next=await withDraftLock(owner,async()=>{
    const updated=(await readDrafts(owner,local.key)).filter(x=>x.operation_id!==draft.operation_id&&!(isPlanner&&isBlockDraft(x)&&x.entry_id===draft.entry_id));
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
   {!constraints&&<p>{fa?"برای ویرایش جزئیات، یک‌بار آنلاین نسخهٔ آفلاین را دوباره آماده کن.":"Prepare your offline copy again while online to edit task details."}</p>}
   <form onSubmit={e=>{e.preventDefault();void queueTask(editing?(fields?"edit":"rename"):"create",editingTask)}}>
    {fields&&editingTask&&constraints?<div>
     <label>{fa?"عنوان":"Title"} <input value={fields.title} onChange={e=>setFields({...fields,title:e.target.value})} maxLength={240} required/></label>
     <label>{fa?"توضیحات":"Description"} <textarea value={fields.description} onChange={e=>setFields({...fields,description:e.target.value})} maxLength={4000} rows={3}/></label>
     <label>{fa?"مهلت":"Due date"} <input type="date" value={fields.due_date??""} onChange={e=>setFields({...fields,due_date:e.target.value||null})} required={constraints.datesRequired.includes(editingTask.id)}/></label>
     {constraints.datesRequired.includes(editingTask.id)&&<small>{fa?"این تسک یادآور دارد و تاریخش را نمی‌توان خالی گذاشت.":"This task has a reminder, so its date cannot be cleared."}</small>}
     <label>{fa?"اولویت":"Priority"} <select value={fields.priority} onChange={e=>setFields({...fields,priority:Number(e.target.value) as Task["priority"]})}>
      {[1,2,3,4].map(priority=><option key={priority} value={priority}>P{priority}</option>)}
     </select></label>
     <label>{fa?"پروژه":"Project"} <select value={fields.project_id??""} disabled={constraints.projectsLocked.includes(editingTask.id)} onChange={e=>setFields({...fields,project_id:e.target.value||null})}>
      <option value="">{fa?"صندوق ورودی":"Inbox"}</option>
      {live.projects.map(project=><option key={project.id} value={project.id}>{project.name}</option>)}
     </select></label>
     {constraints.projectsLocked.includes(editingTask.id)&&<small>{fa?"این تسک در یک بخش پروژه است. پروژه‌اش را آنلاین عوض کن.":"This task belongs to a project section. Change its project online."}</small>}
    </div>:<label>{editing?(fa?"عنوان جدید":"New title"):(fa?"عنوان تسک جدید":"New task title")} <input value={title} onChange={e=>{setTitle(e.target.value);typing.current=!!editing||!!e.target.value.trim()}} maxLength={240} required/></label>}
    <button type="submit" disabled={busy}>{editing?(fields?(fa?"ذخیرهٔ تغییرات":"Save changes"):(fa?"تغییر عنوان":"Rename")):(fa?"ساخت تسک":"Create task")}</button>
    {editing&&<button type="button" onClick={clearEditor}>{fa?"لغو":"Cancel"}</button>}
   </form>
   {conflict&&<div role="alert">{fa?"تعارض با نسخهٔ سرور؛ پیش‌نویس هنوز ذخیره است.":"Server conflict; your draft is still saved."} {conflict.reason&&tagConflictCopy[conflict.reason][fa?1:0]} <button type="button" onClick={()=>void discard(conflict.draft)}>{fa?"کنار گذاشتن تغییر محلی":"Discard local change"}</button></div>}
   {!local.workspace.tagCatalog&&<p>{fa?"برای تغییر برچسب‌ها، نسخهٔ آفلاین را یک‌بار آنلاین دوباره آماده کن.":"Refresh your offline copy while online to edit tags."}</p>}
   <ul>
    {taskDrafts.filter(d=>d.action==="create").map(d=><li key={d.task_id}>{d.title} · {fa?"در انتظار سینک":"Pending sync"}</li>)}
    {rendered.map(task=>{
     const queued=taskDrafts.some(d=>d.task_id===task.id);
     const tags=taskDetails(task).tags;
     const catalog=local.workspace.tagCatalog??[];
     return <li key={task.id}>
     <label><input type="checkbox" checked={task.completed} disabled={queued||taskDetails(task).repeat!=="none"||pending.some(x=>x.taskId===task.id&&x.conflict)} onChange={()=>toggle(task)}/> {task.title}</label>
     <button type="button" disabled={queued||busy||pending.some(x=>x.taskId===task.id)} onClick={()=>editTask(task)}>{constraints?(fa?"ویرایش تسک":"Edit task"):(fa?"ویرایش عنوان":"Edit title")}</button>
     {constraints&&<div>{task.description&&<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{task.description}</p>}
      <small>{[task.due_date,"P"+task.priority,live.projects.find(p=>p.id===task.project_id)?.name].filter(Boolean).join(" · ")}</small></div>}
     {!!tags.length&&<p aria-label={fa?"برچسب‌های تسک":"Task tags"}>{tags.map(tag=>"#"+tag).join(" · ")}</p>}
     {!!catalog.length&&<details>
      <summary>{fa?"ویرایش برچسب‌های تسک":"Edit task tags"}</summary>
      <fieldset disabled={queued||busy||pending.some(x=>x.taskId===task.id)}>
       <legend>{fa?"برچسب‌های موجود":"Existing tags"}</legend>
       {catalog.map(tag=>{
        const selected=tags.includes(tag.name);
        return <label key={tag.id} style={{display:"block"}}>
         <input type="checkbox" checked={selected} disabled={!selected&&tags.length>=12}
          onChange={event=>void queueTag(task,tag.id,event.target.checked)}/> {tag.name}
        </label>;
       })}
      </fieldset>
     </details>}
     <button type="button" disabled={queued||busy||!live.task_revisions?.[task.id]||pending.some(x=>x.taskId===task.id)} onClick={()=>{if(window.confirm(fa?"به سطل زباله منتقل شود؟":"Move to trash?"))void queueTask("trash",task)}}>{fa?"انتقال به سطل":"Move to trash"}</button>
    </li>})}
   </ul>
   <OfflinePlannerPanel planner={local.planner} drafts={local.drafts} tasks={rendered} fa={fa} busy={busy} onEditing={value=>{plannerEditing.current=value;}} onChange={queueBlock}/>
   <button type="button" onClick={()=>{publish(null);clearEditor();plannerEditing.current=false;setConflict(null)}}>{fa?"قفل کردن":"Lock"}</button></>}
  {error&&<p role="alert">{error}</p>}
  <p><a href="/dashboard">{fa?"بازگشت آنلاین به داشبورد":"Return to online dashboard"}</a></p>
 </main>
}
