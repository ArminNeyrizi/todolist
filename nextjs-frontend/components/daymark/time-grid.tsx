"use client";
import {useState} from "react";
import {Bell,Check,Grid2X2,Undo2} from "lucide-react";
import {clock,initialBlock,occurs,overlap,readable,type TimeStore,type Block,type LogCategory,type TimeEntry} from "./time-data";
import {parseTags,taskDetails,dateKey,type Task,type TaskInput,type ProjectColor,blankDetails} from "./types";

const palette: {key:LogCategory;en:string;fa:string;color:ProjectColor}[]=[
  {key:"focus",en:"Deep work",fa:"کار عمیق",color:"blue"},{key:"meeting",en:"Meeting",fa:"جلسه",color:"violet"},
  {key:"learning",en:"Study",fa:"مطالعه",color:"green"},{key:"admin",en:"Admin",fa:"امور اجرایی",color:"orange"},
  {key:"personal",en:"Personal",fa:"شخصی",color:"pink"},{key:"break",en:"Rest",fa:"استراحت",color:"green"},
  {key:"other",en:"Other",fa:"سایر",color:"violet"}];
export function TimeGrid({store,day,tasks,lang,onTask,announce}:{store:TimeStore;day:string;tasks:Task[];lang:"en"|"fa";onTask:(input:Partial<TaskInput>)=>void;announce:(s:string)=>void}){
  const tr=(en:string,fa:string)=>lang==="fa"?fa:en;
  const [mode,setMode]=useState<"plan"|"log">("log"),[size,setSize]=useState(30),[cat,setCat]=useState<LogCategory>("focus"),[title,setTitle]=useState(""),[tags,setTags]=useState(""),[task,setTask]=useState(""),[alarm,setAlarm]=useState(false),[full,setFull]=useState(false),[selected,setSelected]=useState<number[]>([]),[last,setLast]=useState<TimeEntry[]>([]),[working,setWorking]=useState(false);
  const preset=palette.find(x=>x.key===cat)!;
  const start=full?0:Math.floor(store.settings.workStart/size)*size,end=full?1440:Math.ceil(store.settings.workEnd/size)*size;
  const slots=Array.from({length:Math.max(0,Math.floor((end-start)/size))},(_,i)=>start+i*size);
  const blocks=store.blocks.filter(x=>occurs(x.data,day));
  const logs=store.logs.filter(x=>dateKey(new Date(x.data.started))===day);
  function occupying(n:number){
    return mode==="plan"?blocks.filter(x=>overlap(x.data,{start:n,duration:size})).map(x=>({title:x.data.title,color:x.data.color})):logs.filter(x=>{const d=new Date(x.data.started);return overlap({start:d.getHours()*60+d.getMinutes(),duration:x.data.minutes},{start:n,duration:size})}).map(x=>({title:x.data.title,color:palette.find(p=>p.key===x.data.category)?.color??"blue"}));
  }
  const taskItem=tasks.find(t=>t.id===task);
  const label=title.trim()||taskItem?.title||tr(preset.en,preset.fa);
  const customTags=Array.from(new Set([...parseTags(tags),...(taskItem?taskDetails(taskItem).tags:[])])).slice(0,12);
  async function save(){
    if(!selected.length||working||store.busy)return;
    const groups:number[][]=[];
    for(const n of [...selected].sort((a,b)=>a-b)){if(occupying(n).length)continue;const last=groups[groups.length-1];if(last&&last[last.length-1]+size===n&&last.length*size<720)last.push(n);else groups.push([n]);}
    setWorking(true);const created:TimeEntry[]=[];let count=0;
    for(const g of groups){const start=g[0],duration=g.length*size;
      const data=mode==="plan"?{...initialBlock(day,start,duration),title:label,task_id:task||null,color:preset.color,category:(["learning","admin"].includes(cat)?"other":cat) as Block["category"],tags:[...new Set([cat,...customTags])].slice(0,12),remind:alarm}:
        {kind:"log" as const,title:label,task_id:task||null,project_id:taskItem?.project_id??null,started:new Date(day+"T"+clock(start)).toISOString(),minutes:duration,method:"manual" as const,category:cat,notes:"",tags:customTags};
      const saved=await store.save(data);if(!saved)break;created.push(saved);count+=duration;
    }
    setLast(created);setSelected([]);setWorking(false);announce(count?tr("Saved","ثبت شد")+" · "+readable(count):tr("Nothing saved","زمانی ثبت نشد"));
  }
  async function undo(){setWorking(true);const remaining=[];for(const entry of last){if(!(await store.remove(entry)))remaining.push(entry)}setLast(remaining);setWorking(false);}
  return <section className="dm-panel dm-tap-grid"><div className="d3-panel-head"><div><h3><Grid2X2 size={20}/>{tr("Tap to track","ثبت زمان با لمس")}</h3><p>{tr("Choose a category, tap time slots, then save them together.","دسته را انتخاب کنید، خانه‌های زمانی را لمس و یکجا ثبت کنید.")}</p></div><button className="dm-secondary" onClick={()=>{setFull(!full);setSelected([])}}>{full?tr("Work hours","ساعات کاری"):tr("24 hours","۲۴ ساعت")}</button></div>
    <div className="dm-grid-controls"><div className="d3-tabs">{(["log","plan"] as const).map(x=><button key={x} className={mode===x?"active":""} onClick={()=>{setSelected([]);setMode(x)}}>{x==="log"?tr("Actual time","زمان واقعی"):tr("Plan","برنامه")}</button>)}</div><div className="d3-tabs" dir="ltr">{[15,30,60].map(n=><button key={n} className={size===n?"active":""} onClick={()=>{setSize(n);setSelected([])}}>{n}m</button>)}</div></div>
    <div className="dm-grid-tags">{palette.map(p=><button type="button" className={"dm-grid-tag dm-slot-color-"+p.color+(cat===p.key?" selected":"")} aria-pressed={cat===p.key} key={p.key} onClick={()=>setCat(p.key)}><span/>{tr(p.en,p.fa)}</button>)}</div>
    <div className="dm-grid-form"><input aria-label={tr("Activity title","عنوان فعالیت")} placeholder={tr("Optional name","نام اختیاری")} maxLength={240} value={title} onChange={e=>setTitle(e.target.value)}/><input aria-label={tr("Custom tags","تگ‌های دلخواه")} placeholder="#study, #project" maxLength={480} value={tags} onChange={e=>setTags(e.target.value)}/><select aria-label={tr("Link task","اتصال تسک")} value={task} onChange={e=>setTask(e.target.value)}><option value="">{tr("No linked task","بدون تسک مرتبط")}</option>{tasks.filter(t=>!t.completed).map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></div>
    {mode==="plan"&&<label className="dm-checkbox-label"><input type="checkbox" checked={alarm} onChange={e=>setAlarm(e.target.checked)}/><Bell size={15}/>{tr("Alarm before planned blocks","آلارم قبل از بلوک برنامه‌ریزی")}</label>}
    <div className="dm-slot-grid" dir="ltr">{slots.map(n=>{const occ=occupying(n),active=selected.includes(n);return <button key={n} className={"dm-time-slot "+(occ.length?"occupied dm-slot-color-"+occ[0].color:active?"selected dm-slot-color-"+preset.color:"")} disabled={!!occ.length||working||store.busy} aria-pressed={active} aria-label={clock(n)+" "+(occ[0]?.title??(active?tr("selected","انتخاب شده"):tr("available","خالی")))} title={occ.map(x=>x.title).join(", ")} onClick={()=>setSelected(xs=>xs.includes(n)?xs.filter(x=>x!==n):[...xs,n])}><strong>{clock(n)}</strong><small dir="auto">{occ[0]?.title??(active?label:"·")}</small>{active&&<Check size={14}/>}</button>})}</div>
    <div className="dm-grid-footer"><strong>{readable(selected.length*size)} {tr("selected","انتخاب شده")}</strong><div><button className="dm-secondary" disabled={!selected.length||working} onClick={()=>setSelected([])}>{tr("Clear","پاک کردن")}</button><button className="dm-secondary" disabled={!selected.length||working} onClick={()=>onTask({title:label,due_date:day,details:{...blankDetails(),estimate:Math.min(720,selected.length*size),time:clock(Math.min(...selected)),tags:customTags,reminder:alarm}})}>{tr("Create task","ساخت تسک")}</button><button className="dm-primary" disabled={!selected.length||working||store.busy} onClick={()=>void save()}><Check size={16}/>{tr("Save slots","ثبت زمان‌ها")}</button>{!!last.length&&<button className="dm-secondary" disabled={working||store.busy} onClick={()=>void undo()}><Undo2 size={16}/>{tr("Undo last save","بازگردانی آخرین ثبت")}</button>}</div></div>
  </section>
}
