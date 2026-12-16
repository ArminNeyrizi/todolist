"use client";
import {useState} from "react";
import {isBlockDraft,projectPlanner,type OfflineBlock,type OfflineBlockDraft,type OfflineDraft,type OfflinePlanner,type PlannerSchedule} from "./offline-vault";
import {dateKey,type Task} from "./types";

export type PlannerChange =
 {action:"block_create";schedule:PlannerSchedule;task_id:string|null} |
 {action:"block_edit";block:OfflineBlock;schedule:PlannerSchedule} |
 {action:"block_remove";block:OfflineBlock};

const clock=(n:number)=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
function minute(value:string){
 if(value==="24:00")return 1440;
 if(!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value))return NaN;
 const [hour,min]=value.split(":").map(Number);
 return hour*60+min;
}
type Fields={title:string;day:string;start:string;end:string;task_id:string};
const blank=():Fields=>({title:"",day:dateKey(),start:"09:00",end:"09:30",task_id:""});

export default function OfflinePlannerPanel({planner,drafts,tasks,fa,busy,onEditing,onChange}:{
 planner:OfflinePlanner|null;drafts:OfflineDraft[];tasks:Task[];fa:boolean;busy:boolean;
 onEditing:(isEditing:boolean)=>void;onChange:(change:PlannerChange)=>Promise<boolean>;
}){
 const [edit,setEdit]=useState<"new"|OfflineBlock|null>(null);
 const [fields,setFields]=useState<Fields>(blank);
 const [error,setError]=useState("");
 const tr=(en:string,faText:string)=>fa?faText:en;
 function open(next:"new"|OfflineBlock|null){
  setEdit(next);onEditing(next!==null);setError("");
  if(next==="new")setFields(blank());
  else if(next)setFields({title:next.title,day:next.day,start:clock(next.start),end:clock(next.end),task_id:next.task_id??""});
 }
 async function submit(){
  if(!edit||busy)return;
  const start=minute(fields.start),end=minute(fields.end),title=fields.title.trim();
  if(!title||!fields.day||!Number.isFinite(start)||!Number.isFinite(end)||start>=1440||end-start<5){
   setError(tr("End must be at least five minutes after start on the same day. Use 24:00 for midnight.","پایان باید دست‌کم پنج دقیقه بعد از شروع در همان روز باشد. برای نیمه‌شب ۲۴:۰۰ را وارد کن."));
   return;
  }
  const schedule={title,day:fields.day,start,end};
  if(edit!=="new"&&edit.title===title&&edit.day===fields.day&&edit.start===start&&edit.end===end){open(null);return;}
  if(await onChange(edit==="new"?{action:"block_create",schedule,task_id:fields.task_id||null}:{action:"block_edit",schedule,block:edit}))open(null);
 }
 const pending:OfflineBlockDraft[]=drafts.filter(isBlockDraft);
 const blocks=planner?projectPlanner(planner,pending):[];
 return <section aria-labelledby="offline-planner-title">
  <h2 id="offline-planner-title">{tr("Offline Planner","پلنر آفلاین")}</h2>
  {!planner?<p>{tr("Prepare the offline copy once while online to add Planner blocks.","برای دسترسی به بازه‌های پلنر، نسخهٔ آفلاین را یک‌بار آنلاین آماده کن.")}</p>:<>
   <p>{tr("Blocks reserve time. They do not change task deadlines or record time worked. Recurring blocks stay online.","بازه‌ها فقط زمان را رزرو می‌کنند؛ مهلت تسک یا زمان واقعاً صرف‌شده را تغییر نمی‌دهند. بازه‌های تکرارشونده فقط آنلاین‌اند.")}</p>
   <p aria-live="polite">{tr("Planner changes pending","تغییرات پلنر در صف همگام‌سازی")}: {pending.length}</p>
   <button type="button" disabled={busy||!!edit} onClick={()=>open("new")}>{tr("Add block","افزودن بازه")}</button>
   {edit&&<form onSubmit={e=>{e.preventDefault();void submit()}} style={{display:"grid",gap:"0.5rem",maxWidth:"24rem"}}>
    <label htmlFor="offline-block-title">{tr("Block title","عنوان بازه")}</label>
    <input id="offline-block-title" required value={fields.title} maxLength={240} onChange={e=>setFields({...fields,title:e.target.value})}/>
    <label htmlFor="offline-block-day">{tr("Block date","تاریخ بازه")}</label>
    <input id="offline-block-day" required type="date" min="0001-01-01" max="9999-12-31" value={fields.day} onChange={e=>setFields({...fields,day:e.target.value})}/>
    <label htmlFor="offline-block-start">{tr("Start time","زمان شروع")}</label>
    <input id="offline-block-start" required type="time" value={fields.start} onChange={e=>setFields({...fields,start:e.target.value})}/>
    <label htmlFor="offline-block-end">{tr("End time (HH:MM)","زمان پایان (ساعت:دقیقه)")}</label>
    <input id="offline-block-end" required inputMode="text" placeholder="10:30" maxLength={5} value={fields.end} onChange={e=>setFields({...fields,end:e.target.value})}/>
    {edit==="new"&&<><label htmlFor="offline-block-task">{tr("Link personal task (optional)","پیوند تسک شخصی (اختیاری)")}</label>
     <select id="offline-block-task" value={fields.task_id} onChange={e=>setFields({...fields,task_id:e.target.value})}>
      <option value="">{tr("No task","بدون تسک")}</option>
      {tasks.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}
     </select></>}
    {error&&<p role="alert">{error}</p>}
    <div><button type="submit" disabled={busy}>{tr("Save block","ذخیرهٔ بازه")}</button>{" "}
     <button type="button" disabled={busy} onClick={()=>open(null)}>{tr("Cancel block edit","لغو ویرایش بازه")}</button></div>
   </form>}
   <ul aria-label={tr("Scheduled blocks","بازه‌های زمان‌بندی‌شده")}>
    {blocks.map(block=><li key={block.id}>
     <strong style={{overflowWrap:"anywhere"}}>{block.title}</strong>{" · "}<span dir="ltr">{block.day} · {clock(block.start)}–{clock(block.end)}</span>
     {block.task_id&&tasks.find(t=>t.id===block.task_id)&&<p>{tr("Linked task","تسک مرتبط")}: {tasks.find(t=>t.id===block.task_id)?.title}</p>}
     <div><button type="button" disabled={busy||!!edit} onClick={()=>open(block)}>{tr("Edit block","ویرایش بازه")}</button>{" "}
      <button type="button" disabled={busy||!!edit} onClick={()=>{if(window.confirm(tr("Remove this Planner block?","این بازه از پلنر حذف شود؟")))void onChange({action:"block_remove",block})}}>{tr("Remove block","حذف بازه")}</button></div>
    </li>)}
   </ul>
  </>}
 </section>
}
