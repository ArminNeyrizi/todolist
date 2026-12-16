"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {dateKey, dateFromKey, taskDetails, type ProjectColor, type Task, type FocusSession} from "./types";

export type Block={kind:"block";title:string;date:string;start:number;duration:number;color:ProjectColor;category:"focus"|"meeting"|"personal"|"break"|"other";task_id:string|null;repeat:"none"|"daily"|"weekdays"|"weekly";until:string|null;completed:string[];skipped:string[];notes:string;remind:boolean;tags?:string[];alarm_minutes?:number|null};
export type LogCategory="focus"|"meeting"|"admin"|"learning"|"personal"|"break"|"other";
export type TimeLog={kind:"log";title:string;started:string;minutes:number;method:"manual"|"stopwatch"|"pomodoro";task_id:string|null;project_id:string|null;notes:string;category?:LogCategory;billable?:boolean;distractions?:number;energy?:number|null;tags?:string[]};
export type TimeSettings={kind:"settings";workStart:number;workEnd:number;focusGoal:number;workMinutes:number;shortBreak:number;longBreak:number;cycles:number;autoBreak:boolean;autoFocus:boolean;sound:boolean;reminderMinutes:number;defaultBlock:number;workDays:number[];bufferMinutes:number;dailyPlanLimit:number};
export type TimeData=Block|TimeLog|TimeSettings;
export type TimeEntry<T extends TimeData=TimeData>={id:string;data:T;version:number;updated_at:string};
export type BlockEntry=TimeEntry<Block>;
export type LogEntry=TimeEntry<TimeLog>;
export const defaultSettings:TimeSettings={kind:"settings",workStart:480,workEnd:1200,focusGoal:120,workMinutes:25,shortBreak:5,longBreak:15,cycles:4,autoBreak:false,autoFocus:false,sound:false,reminderMinutes:5,defaultBlock:30,workDays:[1,2,3,4,5],bufferMinutes:0,dailyPlanLimit:720};
export const initialBlock=(date:string,start=540,duration=30):Block=>({kind:"block",title:"",date,start,duration,color:"blue",category:"focus",task_id:null,repeat:"none",until:null,completed:[],skipped:[],notes:"",remind:false});
export const clock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;
export const fromClock=(value:string)=>{const [h,m]=value.split(":").map(Number);return h*60+m};
export const readable=(n:number)=>n>=60?`${Math.floor(n/60)}h ${n%60}m`:`${n}m`;
export function occurs(block:Block,day:string):boolean{
  if(day<block.date||block.until&&day>block.until||block.skipped.includes(day))return false;
  if(day===block.date)return true;
  if(block.repeat==="none")return false;
  const d=dateFromKey(day),base=dateFromKey(block.date);
  return block.repeat==="daily"||block.repeat==="weekdays"&&d.getDay()!==0&&d.getDay()!==6||block.repeat==="weekly"&&d.getDay()===base.getDay();
}
export const overlap=(a:{start:number;duration:number},b:{start:number;duration:number})=>a.start<b.start+b.duration&&b.start<a.start+a.duration;
export function freeSlot(blocks:Block[],duration:number,start:number,end:number):number|null{
  let cursor=start;
  for(const block of [...blocks].sort((a,b)=>a.start-b.start)){
    if(block.start+block.duration<=cursor)continue;
    if(block.start>=cursor+duration)return cursor+duration<=end?cursor:null;
    cursor=Math.max(cursor,block.start+block.duration);
  }
  return cursor+duration<=end?cursor:null;
}
export function autoPlan(tasks:Task[],blocks:BlockEntry[],day:string,settings:TimeSettings):Block[]{
  if(!(settings.workDays??defaultSettings.workDays).includes(dateFromKey(day).getDay()))return [];
  const eligible=tasks.filter(t=>!t.completed&&!t.details?.trashed_at&&(!t.due_date||t.due_date<=day)&&!blocks.some(b=>b.data.task_id===t.id&&occurs(b.data,day))).sort((a,b)=>a.priority-b.priority||(a.due_date??"9999").localeCompare(b.due_date??"9999"));
  const taken=blocks.filter(b=>occurs(b.data,day)).map(b=>b.data);
  const added:Block[]=[];
  const buffer=settings.bufferMinutes??0,limit=settings.dailyPlanLimit??720;
  let workload=taken.filter(b=>b.category!=="break").reduce((n,b)=>n+b.duration,0);
  const padded=()=>taken.map(b=>({...b,duration:Math.min(1440-b.start,b.duration+buffer)}));
  for(const task of eligible){const d=taskDetails(task),duration=d.estimate||settings.defaultBlock;const desired=d.time?fromClock(d.time):null;
    if(workload+duration>limit)continue;
    const start=desired!==null&&desired>=settings.workStart&&desired+duration<=settings.workEnd&&!padded().some(x=>overlap(x,{start:desired,duration:duration+buffer}))?desired:freeSlot(padded(),duration+buffer,settings.workStart,settings.workEnd);
    if(start===null)continue;
    const block={...initialBlock(day,start,duration),title:task.title,task_id:task.id,tags:d.tags};added.push(block);taken.push(block);workload+=duration;
  }
  return added;
}
export function legacyLog(s:FocusSession):TimeLog{return {kind:"log",title:s.title||"Focus session",started:new Date(new Date(s.finished).getTime()-s.minutes*60000).toISOString(),minutes:s.minutes,method:"pomodoro",task_id:s.task_id,project_id:null,notes:"",category:"focus",tags:s.tags??[]}}
export const onDate=(log:TimeLog,day:string)=>dateKey(new Date(log.started))===day;
export async function daymarkApi<T>(path:string,method="GET",body?:unknown):Promise<T>{
  const response=await fetch("/api/daymark/"+path,{method,headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
  if(!response.ok){let detail="Request failed ("+response.status+")";try{const data=await response.json();if(typeof data.detail==="string")detail=data.detail}catch{/* optional device or network capability is unavailable */};throw new Error(detail);}
  return response.status===204?undefined as T:await response.json();
}
export function useTimeWorkspace(mode:"local"|"cloud",enabled:boolean){
  const [entries,setEntries]=useState<TimeEntry[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false),[scope,setScope]=useState(""),ref=useRef<TimeEntry[]>([]),pending=useRef(false);
  const storage="daymark-time-v3";
  const publish=useCallback((next:TimeEntry[])=>{if(mode==="local")localStorage.setItem(storage,JSON.stringify(next));ref.current=next;setEntries(next)},[mode]);
  const reload=useCallback(async()=>{if(!enabled||pending.current)return;setError("");try{
    if(mode==="cloud"){const before=ref.current;const data=await daymarkApi<{entries:TimeEntry[];user_id:string}>("time");if(pending.current||ref.current!==before)return;ref.current=data.entries;setEntries(data.entries);setScope(data.user_id||"cloud")}
    else {let data:TimeEntry[]=[];try{const raw=JSON.parse(localStorage.getItem(storage)||"[]");if(Array.isArray(raw))data=raw.filter(x=>x&&typeof x.id==="string"&&x.data&&["block","log","settings"].includes(x.data.kind)&&Number.isInteger(x.version))}catch{/* optional device or network capability is unavailable */};ref.current=data;setEntries(data);setScope("local")}
    setLoaded(true);
  }catch(e){setError((e as Error).message);setLoaded(false)}},[enabled,mode]);
  useEffect(()=>{const timer=setTimeout(()=>void reload(),0);return()=>clearTimeout(timer)},[reload]);
  useEffect(()=>{if(mode!=="local")return;const handler=(ev:StorageEvent)=>{if(ev.key===storage)void reload()};window.addEventListener("storage",handler);return()=>window.removeEventListener("storage",handler)},[mode,reload]);
  useEffect(()=>{if(mode!=="cloud"||!enabled)return;const id=setInterval(()=>{if(document.visibilityState==="visible"&&!pending.current)void reload()},30000);return()=>clearInterval(id)},[mode,enabled,reload]);
  async function save(data:TimeData,existing?:TimeEntry):Promise<TimeEntry|null>{
    if(!loaded||pending.current)return null;pending.current=true;setBusy(true);setError("");try{
      const id=existing?.id??crypto.randomUUID();
      const entry:TimeEntry=mode==="cloud"?await daymarkApi<TimeEntry>(existing?"time/"+id:"time",existing?"PUT":"POST",existing?{version:existing.version,data}:{id,data}):{id,data,version:(existing?.version??0)+1,updated_at:new Date().toISOString()};
      publish(existing?ref.current.map(x=>x.id===id?entry:x):[...ref.current,entry]);return entry;
    }catch(e){setError((e as Error).message);return null}finally{pending.current=false;setBusy(false)}
  }
  async function remove(entry:TimeEntry){if(!loaded||pending.current)return false;pending.current=true;setBusy(true);setError("");try{if(mode==="cloud")await daymarkApi("time/"+entry.id,"DELETE");publish(ref.current.filter(x=>x.id!==entry.id));return true}catch(e){setError((e as Error).message);return false}finally{pending.current=false;setBusy(false)}}
  const settingsEntry=entries.find(x=>x.data.kind==="settings") as TimeEntry<TimeSettings>|undefined;
  const blocks=entries.filter(x=>x.data.kind==="block") as BlockEntry[],logs=entries.filter(x=>x.data.kind==="log") as LogEntry[];
  return {entries,blocks,logs,settings:{...defaultSettings,...settingsEntry?.data},settingsEntry,loaded,error,busy,scope,save,remove,reload};
}
export type TimeStore=ReturnType<typeof useTimeWorkspace>;
