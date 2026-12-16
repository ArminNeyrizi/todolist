"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownWideNarrow, ArrowRight, ArrowUpRight, CalendarDays, CalendarClock,
  Check, CheckCheck, ChevronLeft, ChevronRight, CircleCheck, Command, Flag, Folder,
  Inbox, LayoutGrid, ListTodo, Menu, Moon, Pencil, Plus, Search, Sun,
  Target, Trash2, X, LogOut, Cloud, HardDrive, MoreHorizontal, Sparkles, Star, Columns3, CalendarRange, Grid2X2, Flame, NotebookPen, ChartNoAxesCombined, Settings as SettingsIcon, Tag, SlidersHorizontal, Bell, List, Clock3, Repeat as RepeatIcon, ListChecks, Copy as CopyIcon, RotateCcw, ChevronDown, Filter, CheckSquare, Archive, Zap, Users, Timer, Plug, Github
} from "lucide-react";
import { copy, type Copy, type Language } from "./copy";
import { extraCopy, type ExtraCopy } from "./extra-copy";
import { Board, Planner, Matrix, Habits, Goals, Notes, Insights, Settings, FilterFields } from "./views";
import {
  addDays, colors, dateFromKey, dateKey, isWorkspace, matchesView, seedWorkspace,
  STORAGE_KEY, blankDetails, taskDetails, projectDetails, getOrganizer, capture, isTrash, parseTags, taskAlarmAt, taskAlarmKey, nextOccurrence, filterMatch, type Organizer, type CatalogTag, type FocusSession, type SavedFilter, type ProjectDetails, type TaskDetails, type Repeat, type Project, type ProjectColor, type Priority, type Task, type TaskInput, type View, type Workspace
} from "./types";
import { FocusTimer } from "./focus";
import { TimeCenter } from "./time-center";
import { Integrations } from "./integrations";
import { GitHubIssues } from "./github";
import { TagCenter, TagField, TagBadges, collectTags } from "./tags";
import { Alarms } from "./alarms";
import { Teams } from "./teams";
import { useTimeWorkspace } from "./time-data";
import type { TeamTask } from "./team-data";
import { PwaControls } from "./pwa";
import { overlayCompletions, readCompletions, removeCompletion, storeCompletion, type CompletionEntry } from "./completion-outbox";
import { OfflineControls } from "./offline-controls";
import { DEVICE_VAULT_OWNER, lockOfflineDevice } from "./offline-vault";
import { logout } from "@/components/actions/logout-action";
import "./workspace.css";
import "./v3.css";
import "./v5.css";
import "./v6.css";

type Mode = "local" | "cloud";
type Dialog = { type: "task"; task?: Task; draft?: Partial<TaskInput> } | { type: "project"; project?: Project } | {type:"filter"} | {type:"commands"} | {type:"reminders"} | null;
type Sort = "priority" | "date" | "title" | "created" | "estimate";
const emptyFilter=():SavedFilter=>({id:"",name:"",priority:0,tag:"",project_id:"",status:"any",due:"any"});
const TOOL_VIEWS:View[]=["time","integrations","github","tags","teams","board","planner","matrix","habits","goals","notes","insights","settings"];
const EMPTY: Workspace = { tasks: [], projects: [] };
const safeStorage = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* unavailable storage */ } },
};

function taskInput(task: Task): TaskInput {
  const { title, description, project_id, due_date, priority, completed } = task;
  return { title, description, project_id, due_date, priority, completed,details:taskDetails(task) };
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/todo/${path}`, {
    method, headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw Object.assign(new Error(`Request failed (${response.status})`), {status:response.status});
  return response.status === 204 ? undefined as T : await response.json();
}

function formatDate(key: string, lang: Language, options: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat(lang === "fa" ? "fa-IR" : "en-US", {
    calendar: "gregory", month: "short", day: "numeric", ...options,
  }).format(dateFromKey(key));
}

function Brand() {
  return <span className="dm-brand"><span className="dm-logo"><span/><span/><span/></span><span>daymark<span className="dm-brand-dot">.</span></span></span>;
}

function Calendar({ now, currentView, t, lang, tasks, onSelect }: {
  now: Date; currentView: View; t: Copy; lang: Language; tasks: Task[]; onSelect: (key: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const first = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const dateCells = Array.from({ length: Math.ceil((first + count) / 7) * 7 }, (_, i) => addDays(month, i - first));
  const today = dateKey(now);
  const scheduled = new Set(tasks.filter(task => !task.completed && task.due_date).map(task => task.due_date));
  return <section className="dm-calendar dm-panel">
    <div className="dm-panel-heading"><CalendarDays size={18}/><h2>{t.calendar}</h2>
      <div className="dm-calendar-arrows"><button className="dm-icon" title={t.previous} aria-label={t.previous} onClick={() => setOffset(o => o - 1)}><ChevronLeft size={16}/></button><button className="dm-icon" title={t.next} aria-label={t.next} onClick={() => setOffset(o => o + 1)}><ChevronRight size={16}/></button></div>
    </div>
    <div className="dm-month-name">{new Intl.DateTimeFormat(lang === "fa" ? "fa-IR" : "en-US", {calendar:"gregory",month:"long",year:"numeric"}).format(month)}</div>
    <div className="dm-calendar-grid">{t.weekDays.map((d,i) => <span className="dm-weekday" key={i}>{d}</span>)}
      {dateCells.map(d => {
        const key = dateKey(d), isToday = key === today, selected = currentView === `date:${key}` || (currentView === "today" && isToday);
        return <button key={key} type="button" aria-label={formatDate(key,lang,{weekday:"long",year:"numeric"})} aria-pressed={selected} onClick={() => onSelect(key)}
          className={`dm-date ${d.getMonth() !== month.getMonth() ? "outside" : ""} ${isToday ? "is-today" : ""} ${selected ? "selected" : ""}`}>
          {d.getDate()}{scheduled.has(key) && <span className="dm-date-dot"/>}
        </button>;
      })}
    </div>
  </section>;
}

function Weekly({ tasks, now, t }: { tasks: Task[]; now: Date; t: Copy }) {
  const monday = addDays(now, -(now.getDay() + 6) % 7);
  const values = Array.from({ length: 7 }, (_, i) => {
    const day = dateKey(addDays(monday, i));
    return tasks.filter(task => task.completed && task.completed_at && dateKey(new Date(task.completed_at)) === day).length;
  });
  const max = Math.max(1, ...values), total = values.reduce((a, b) => a + b, 0);
  return <section className="dm-week dm-panel">
    <div className="dm-panel-heading"><CircleCheck size={18}/><h2>{t.week}</h2></div>
    <div className="dm-week-stat"><strong>{total}</strong><span>{t.weekComplete}</span></div>
    <div className="dm-week-chart">{values.map((v, i) => <div key={i} title={`${t.weekDays[i]}: ${v}`}><span className="dm-bar-track"><span className={v ? "filled" : ""} style={{height: `${v ? Math.max(18, v / max * 100) : 7}%`}}/></span><small>{t.weekDays[i]}</small></div>)}</div>
  </section>;
}

function Modal({ heading, children, onClose, t }: { heading: string; children: React.ReactNode; onClose: () => void; t: Copy }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} className="dm-dialog" aria-label={heading} onCancel={e => {e.preventDefault(); onClose();}} onClick={e => {if (e.target === e.currentTarget) onClose();}}>
    <div className="dm-dialog-heading"><h2>{heading}</h2><button className="dm-icon" aria-label={t.close} title={t.close} onClick={onClose}><X size={20}/></button></div>
    {children}
  </dialog>;
}

function TaskForm({ task, draft, projects, defaults, t, e, lang, suggestions, busy, onSubmit, onCancel, onDelete, onDuplicate }: {
  task?: Task; draft?:Partial<TaskInput>; projects: Project[]; defaults: Pick<TaskInput, "due_date" | "project_id">; t: Copy; e:ExtraCopy; lang:Language; suggestions:string[]; busy: boolean;
  onSubmit: (input: TaskInput) => Promise<void>; onCancel: () => void; onDelete?: () => void; onDuplicate?:()=>void;
}) {
  const tr=(en:string,fa:string)=>lang==="fa"?fa:en;
  const [title, setTitle] = useState(task?.title ?? draft?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? draft?.description ?? "");
  const [due, setDue] = useState(task ? task.due_date : draft?.due_date??defaults.due_date);
  const [project, setProject] = useState(task ? task.project_id : draft?.project_id??defaults.project_id);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? draft?.priority ?? 4);
  const [details,setDetails]=useState<TaskDetails>(()=>task?taskDetails(task):{...blankDetails(),...draft?.details});
  const [tags,setTags]=useState(details.tags.join(", "));
  const [step,setStep]=useState("");
  const [expanded,setExpanded]=useState(!!task?.details&&(!!task.details.checklist.length||!!task.details.estimate||task.details.repeat!=="none"));
  const p=projects.find(p=>p.id===project);
  const set=(patch:Partial<TaskDetails>)=>setDetails(prev=>({...prev,...patch}));
  const addStep=()=>{if(!step.trim()||details.checklist.length>=60)return;set({checklist:[...details.checklist,{id:crypto.randomUUID(),title:step.trim().slice(0,240),done:false}]});setStep("")};
  return <form className="dm-form" onSubmit={ev => { ev.preventDefault(); if (title.trim()) void onSubmit({title:title.trim(),description:description.trim(),due_date:due||null,project_id:project||null,priority,completed:task?.completed??draft?.completed??false,details:{...details,tags:parseTags(tags),section:projectDetails(p).sections.includes(details.section)?details.section:"",reminder:details.reminder&&!!due&&!!details.time}}); }}>
    {task?.details?.github_issue&&/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/\d+$/.test(task.details.github_issue.url)&&<a className="dm-github-source" href={task.details.github_issue.url} target="_blank" rel="noopener noreferrer"><Github size={16}/>{task.details.github_issue.repository} #{task.details.github_issue.number}<ArrowUpRight size={14}/></a>}
    <label>{t.title}<input autoFocus required maxLength={240} placeholder={t.title} value={title} onChange={ev=>setTitle(ev.target.value)} /></label>
    <label>{t.description}<textarea rows={3} maxLength={4000} placeholder={t.description} value={description} onChange={ev=>setDescription(ev.target.value)} /></label>
    <div className="dm-form-columns">
      <label>{t.date}<input type="date" value={due??""} onChange={ev=>{setDue(ev.target.value||null);if(!ev.target.value)set({time:"",reminder:false})}} /></label>
      <label>{t.project}<select value={project??""} onChange={ev=>{setProject(ev.target.value||null);set({section:""})}}><option value="">{t.noProject}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </div>
    <section className="dm-schedule-card"><div className="dm-schedule-heading"><Clock3 size={18}/><strong>{tr("Schedule & alarm","ساعت و آلارم")}</strong></div><div className="dm-form-columns"><label>{tr("Time (optional)","ساعت (اختیاری)")}<input type="time" aria-label={tr("Task time","ساعت تسک")} value={details.time} onChange={ev=>{const time=ev.target.value;if(time&&!due)setDue(dateKey());set({time,...(!time?{reminder:false}:{})})}}/></label><label>{tr("Alarm","آلارم")}<select aria-label={tr("Task alarm","آلارم تسک")} value={details.reminder?String(details.reminder_minutes??0):"off"} onChange={ev=>{const value=ev.target.value;if(value==="off"){set({reminder:false});return;}if(!due)setDue(dateKey());set({reminder:true,reminder_minutes:Number(value),time:details.time||"09:00"})}}><option value="off">{tr("None","بدون آلارم")}</option>{[0,5,10,15,30,60,120,1440].map(m=><option key={m} value={m}>{m===0?tr("At task time","در زمان تسک"):m===1440?tr("1 day before","۱ روز قبل"):tr(m+" min before",m+" دقیقه قبل")}</option>)}</select></label></div>{details.reminder&&due&&details.time&&<small className="dm-alarm-preview"><Bell size={14}/>{tr("Alarm: ","آلارم: ")}{new Date(new Date(due+"T"+details.time).getTime()-(details.reminder_minutes??0)*60000).toLocaleString(lang==="fa"?"fa-IR":"en-US")}</small>}<small>{tr("Alarms play while Daymark is open.","آلارم هنگام باز بودن برنامه به صدا درمی‌آید.")}</small></section>
    <TagField label={e.tags} value={tags} onChange={setTags} suggestions={suggestions}/>
    <label>{t.priority}<div className="dm-priority-options">{([1,2,3,4] as Priority[]).map(p=><button type="button" key={p} className={`dm-pick-priority p${p} ${p===priority?"is-active":""}`} aria-pressed={p===priority} onClick={()=>setPriority(p)}><Flag size={14}/>{t[`p${p}`]}</button>)}</div></label>
    <div className="dm-form-quick"><button type="button" className={`dm-secondary ${details.starred?"is-pinned":""}`} onClick={()=>set({starred:!details.starred})}><Star size={16} fill={details.starred?"currentColor":"none"}/>{e.favorite}</button><label><span className="dm-sr">{e.status}</span><select aria-label={e.status} value={details.stage} onChange={ev=>set({stage:ev.target.value as TaskDetails["stage"]})}><option value="todo">{e.todo}</option><option value="doing">{e.doing}</option></select></label><button type="button" className="dm-secondary" onClick={()=>setExpanded(v=>!v)}><SlidersHorizontal size={15}/>{e.advanced}<ChevronDown size={15}/></button></div>
    {expanded&&<div className="dm-advanced-form">
      <div className="dm-form-columns"><label>{e.estimate}<input type="number" min={0} max={720} value={details.estimate} onChange={ev=>set({estimate:Math.min(720,Math.max(0,Number(ev.target.value)))})}/></label><label>{e.repeat}<select value={details.repeat} onChange={ev=>set({repeat:ev.target.value as Repeat})}>{(["none","daily","weekdays","weekly","monthly"] as Repeat[]).map(r=><option key={r} value={r}>{e[r]}</option>)}</select></label><label>{e.section}<select value={details.section} onChange={ev=>set({section:ev.target.value})}><option value="">{e.noSection}</option>{projectDetails(p).sections.map(s=><option key={s}>{s}</option>)}</select></label></div>

      <div className="dm-checklist-editor"><div><strong>{e.subtasks}</strong><small>{details.checklist.filter(x=>x.done).length}/{details.checklist.length}</small></div>{details.checklist.map(item=><div className="dm-checklist-row" key={item.id}><input type="checkbox" aria-label={item.title} checked={item.done} onChange={ev=>set({checklist:details.checklist.map(x=>x.id===item.id?{...x,done:ev.target.checked}:x)})}/><input aria-label={e.subtask} value={item.title} maxLength={240} onChange={ev=>set({checklist:details.checklist.map(x=>x.id===item.id?{...x,title:ev.target.value}:x)})}/><button type="button" className="dm-icon" title={e.remove} onClick={()=>set({checklist:details.checklist.filter(x=>x.id!==item.id)})}><X size={16}/></button></div>)}<div className="dm-checklist-row"><input value={step} onChange={ev=>setStep(ev.target.value)} placeholder={e.subtask} maxLength={240} onKeyDown={ev=>{if(ev.key==="Enter"){ev.preventDefault();addStep()}}}/><button type="button" className="dm-secondary" onClick={addStep} disabled={!step.trim()}><Plus size={15}/>{e.addStep}</button></div></div>
    </div>}
    <div className="dm-form-actions">{onDelete&&<button type="button" className="dm-danger" onClick={onDelete} disabled={busy}><Trash2 size={15}/>{isTrash(task!)?e.permanentDelete:e.moveTrash}</button>}{onDuplicate&&<button type="button" className="dm-icon" title={e.duplicate} onClick={onDuplicate}><CopyIcon size={17}/></button>}<span className="dm-spacer"/><button type="button" className="dm-secondary" onClick={onCancel}>{t.cancel}</button><button type="submit" disabled={busy||!title.trim()||details.checklist.some(x=>!x.title.trim())} className="dm-primary">{t.save}</button></div>
  </form>;
}

function ProjectForm({ project, t,e, suggestions, busy, onSubmit, onCancel, onDelete }: { project?:Project; t:Copy;e:ExtraCopy; suggestions:string[]; busy:boolean; onSubmit:(name:string,color:ProjectColor,details:ProjectDetails)=>void; onCancel:()=>void; onDelete?:()=>void }) {
  const [name,setName] = useState(project?.name??"");
  const [color,setColor] = useState<ProjectColor>(project?.color??"blue");
  const [description,setDescription]=useState(projectDetails(project).description);
  const [sections,setSections]=useState(projectDetails(project).sections.join(", "));
  const [starred,setStarred]=useState(projectDetails(project).starred);
  const [projectTags,setProjectTags]=useState((projectDetails(project).tags??[]).join(", "));
  return <form className="dm-form" onSubmit={ev=>{ev.preventDefault();if(name.trim())onSubmit(name.trim(),color,{tags:parseTags(projectTags),description:description.trim(),sections:Array.from(new Set(sections.split(/[,،]/).map(x=>x.trim().slice(0,80)).filter(Boolean))).slice(0,30),starred});}}>
    <label>{t.projectName}<input autoFocus required maxLength={80} placeholder={t.projectName} value={name} onChange={ev=>setName(ev.target.value)}/></label>
    <label>{e.description}<textarea maxLength={4000} rows={3} value={description} onChange={ev=>setDescription(ev.target.value)}/></label>
    <TagField label={e.tags} value={projectTags} onChange={setProjectTags} suggestions={suggestions}/>
    <label>{e.sections}<input maxLength={1000} value={sections} onChange={ev=>setSections(ev.target.value)} placeholder="Planning, Execution"/></label>
    <label>{t.color}<div className="dm-color-picks">{colors.map(c=><button type="button" key={c} aria-label={c} aria-pressed={c===color} className={`dm-color dm-color-${c} ${c===color?"selected":""}`} onClick={()=>setColor(c)}>{c===color&&<Check size={16}/>}</button>)}</div></label>
    <label className="dm-checkbox-label"><input type="checkbox" checked={starred} onChange={ev=>setStarred(ev.target.checked)}/>{e.pinProject}</label>
    <div className="dm-form-actions">{onDelete&&<button type="button" className="dm-danger" disabled={busy} onClick={onDelete}><Trash2 size={15}/>{t.deleteProject}</button>}<span className="dm-spacer"/><button type="button" className="dm-secondary" onClick={onCancel}>{t.cancel}</button><button type="submit" className="dm-primary" disabled={busy||!name.trim()}>{project?e.save:t.create}</button></div>
  </form>;
}

export default function DaymarkWorkspace({ mode = "local", cloudAvailable=false }: { mode?: Mode;cloudAvailable?:boolean }) {
  const [ws,setWs]=useState<Workspace>(EMPTY), wsRef=useRef<Workspace>(EMPTY);
  const [pendingCompletion,setPendingCompletion]=useState({count:0,conflicts:0});
  const syncingCompletion=useRef(false);
  const renderWorkspace=useCallback((state:Workspace)=>{
    wsRef.current=state;
    let pending:CompletionEntry[]=[];
    try{if(state.owner_id)pending=readCompletions(localStorage,state.owner_id)}catch{/* storage can be disabled */}
    setPendingCompletion({count:pending.filter(x=>!x.conflict).length,conflicts:pending.filter(x=>x.conflict).length});
    setWs(overlayCompletions(state,pending));
  },[]);
  const flushCompletions=useCallback(async()=>{
    const owner=wsRef.current.owner_id;
    if(!owner||syncingCompletion.current||!navigator.onLine)return;
    syncingCompletion.current=true;
    try{
      const pending=readCompletions(localStorage,owner);
      const blocked=new Set(pending.filter(x=>x.conflict).map(x=>x.taskId));
      // Iterate serially so a second toggle can depend on the first token.
      for(const entry of pending){
        if(blocked.has(entry.taskId)||wsRef.current.owner_id!==owner)continue;
        try{
          const saved=await api<Task>(`tasks/${entry.taskId}/completion`,"PATCH",{
            owner_id:owner,base_version:entry.base_version,mutation_id:entry.mutation_id,completed:entry.completed});
          if(wsRef.current.owner_id!==owner)return;
          removeCompletion(localStorage,entry);
          const next=wsRef.current;
          renderWorkspace({...next,tasks:next.tasks.map(x=>x.id===saved.id?saved:x)});
        }catch(error){
          const status=(error as {status?:number})?.status;
          if(status===404||status===409||status===422){
            storeCompletion(localStorage,{...entry,conflict:true});
            blocked.add(entry.taskId);
            renderWorkspace(wsRef.current);
          }else break;
        }
      }
    }catch{/* Preserve the queue; storage or network can be unavailable. */}
    finally{syncingCompletion.current=false}
  },[renderWorkspace]);
  const [incomingTime,setIncomingTime]=useState<TeamTask|null>(null);
  const [now,setNow]=useState(()=>new Date(2026,0,1,12));
  const [ready,setReady]=useState(false),[loadError,setLoadError]=useState(false),[busy,setBusy]=useState(false);
  const timeStore=useTimeWorkspace(mode,ready);
  const [view,setView]=useState<View>("today"),[lang,setLang]=useState<Language>("en"),[dark,setDark]=useState(false);
  const [query,setQuery]=useState(""),[sort,setSort]=useState<Sort>("priority"),[showDone,setShowDone]=useState(true);
  const [dialog,setDialog]=useState<Dialog>(null),[navOpen,setNavOpen]=useState(false),[focusId,setFocusId]=useState<string|null>(null);
  const [toast,setToast]=useState(""),[quick,setQuick]=useState(""),[filter,setFilter]=useState<SavedFilter>(emptyFilter);
  const [filterOpen,setFilterOpen]=useState(false),[filterName,setFilterName]=useState(""),[display,setDisplay]=useState<"list"|"board">("list");
  const [selecting,setSelecting]=useState(false),[selected,setSelected]=useState<Set<string>>(new Set()),[command,setCommand]=useState("");
  const inputRef=useRef<HTMLInputElement>(null),toastTimeout=useRef<ReturnType<typeof setTimeout>|null>(null);
  const inflight=useRef(false), organizerQueue=useRef(Promise.resolve());
  const t=copy[lang],e=extraCopy[lang],today=dateKey(now),organizer=getOrganizer(ws),liveTasks=ws.tasks.filter(task=>!isTrash(task));
  const tags=collectTags(ws,organizer,timeStore);
  const activeProject=view.startsWith("project:")?ws.projects.find(p=>p.id===view.slice(8)):undefined;
  const savedFilter=view.startsWith("filter:")?organizer.filters.find(f=>f.id===view.slice(7)):undefined;
  const searchActive=!!query.trim(),isTool=(TOOL_VIEWS.includes(view)||view.startsWith("tag:"))&&!searchActive;
  const title=searchActive?t.search:view==="time"?(lang==="fa"?"مدیریت زمان":"Time planner"):view==="teams"?(lang==="fa"?"تیم‌ها":"Teams"):view==="github"?"GitHub Issues":view==="integrations"?(lang==="fa"?"اتصال‌ها و هوش مصنوعی":"Integrations & AI"):view==="tags"?(lang==="fa"?"مرکز تگ‌ها":"Tags"):activeProject?.name??savedFilter?.name??(view.startsWith("date:")?formatDate(view.slice(5),lang,{weekday:"long"}):view.startsWith("tag:")?"#"+view.slice(4):e[view as keyof ExtraCopy]??t[view as keyof Copy] as string??t.all);
  const defaults={due_date:view==="today"?today:view.startsWith("date:")?view.slice(5):view==="upcoming"?dateKey(addDays(now,1)):null,project_id:activeProject?.id??null};
  const announce=useCallback((message:string)=>{setToast(message);if(toastTimeout.current)clearTimeout(toastTimeout.current);toastTimeout.current=setTimeout(()=>setToast(""),4000)},[]);
  function setWorkspace(next:Workspace){
    if(mode==="local"){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next))}catch{announce(t.saveError);return false}}
    renderWorkspace(next);return true;
  }
  const load=useCallback(async()=>{
    setReady(false);setLoadError(false);const deviceNow=new Date();setNow(deviceNow);
    setLang(safeStorage.get("daymark-language")==="fa"?"fa":"en");setDark(safeStorage.get("daymark-theme")==="dark");
    try{
      let state:Workspace;
      if(mode==="cloud"){state=await api<Workspace>("workspace");if(!isWorkspace(state))throw new Error("Invalid workspace")}
      else {let old:unknown;const raw=safeStorage.get(STORAGE_KEY);try{old=JSON.parse(raw||"null")}catch{old=null}
        if(raw&&!isWorkspace(old))throw new Error("Invalid storage");state=isWorkspace(old)?old:seedWorkspace(deviceNow);
        safeStorage.set(STORAGE_KEY,JSON.stringify(state));}
      renderWorkspace(state);setReady(true);const integration=new URLSearchParams(location.search).get("integration");if(integration)setView(integration.startsWith("github")?"github":"integrations");
    }catch(error){
      const status=(error as {status?:number})?.status;
      const offline=error instanceof TypeError||error instanceof DOMException||status===502||status===503||status===504;
      if(mode==="cloud"&&offline&&safeStorage.get(DEVICE_VAULT_OWNER)){location.replace("/offline");return;}
      setLoadError(true);
    }
  },[mode,renderWorkspace]);
  useEffect(()=>{const id=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(id)},[load]);
  useEffect(()=>{if(mode!=="cloud"||!ready||dialog||busy)return;let alive=true;const refresh=async()=>{if(inflight.current||document.visibilityState!=="visible")return;const before=wsRef.current;try{const state=await api<Workspace>("workspace");if(alive&&!inflight.current&&before===wsRef.current&&isWorkspace(state)){const next={...before,tasks:state.tasks,projects:state.projects,organizer:{...getOrganizer(before),tag_catalog:state.organizer?.tag_catalog??[]}};renderWorkspace(next)}}catch{}};const id=setInterval(()=>void refresh(),30000);return()=>{alive=false;clearInterval(id)}},[mode,ready,dialog,busy,renderWorkspace]);
  useEffect(()=>{const id=window.setInterval(()=>setNow(new Date()),15000);return()=>{clearInterval(id);if(toastTimeout.current)clearTimeout(toastTimeout.current)}},[]);
  useEffect(()=>{
    if(mode!=="local")return;
    const sync=(event:StorageEvent)=>{if(event.key!==STORAGE_KEY||!event.newValue)return;try{const state=JSON.parse(event.newValue);if(isWorkspace(state)){wsRef.current=state;setWs(state)}}catch{/* invalid foreign storage */}};
    window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync);
  },[mode]);
  useEffect(()=>{
    if(mode!=="cloud"||!ready)return;
    const sync=()=>void flushCompletions();
    const storage=()=>renderWorkspace(wsRef.current);
    const id=window.setInterval(sync,3500);
    window.addEventListener("online",sync);
    window.addEventListener("storage",storage);
    sync();
    return()=>{clearInterval(id);window.removeEventListener("online",sync);window.removeEventListener("storage",storage)};
  },[mode,ready,flushCompletions,renderWorkspace]);
  function go(next:View){setView(next);setQuery("");setNavOpen(false);setFilter(emptyFilter());setFilterOpen(false);setDisplay("list");setSelecting(false);setSelected(new Set());setDialog(null)}
  const newTask=(draft?:Partial<TaskInput>)=>setDialog({type:"task",draft});
  const changeLanguage=()=>{const next=lang==="en"?"fa":"en";setLang(next);safeStorage.set("daymark-language",next)};
  const changeTheme=()=>{setDark(v=>{safeStorage.set("daymark-theme",v?"light":"dark");return !v})};
  useEffect(()=>{
    const keyboard=(ev:KeyboardEvent)=>{
      const editing=ev.target instanceof HTMLElement&&(["INPUT","TEXTAREA","SELECT"].includes(ev.target.tagName)||ev.target.isContentEditable);
      if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==="k"&&!dialog){ev.preventDefault();inputRef.current?.focus()}
      if((ev.metaKey||ev.ctrlKey)&&ev.key.toLowerCase()==="j"&&!dialog){ev.preventDefault();setCommand("");setDialog({type:"commands"})}
      if(!editing&&!dialog&&ready&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey){if(ev.key.toLowerCase()==="a"){ev.preventDefault();setDialog({type:"task"})}if(ev.key.toLowerCase()==="t"){ev.preventDefault();setView("today");setQuery("");setDisplay("list");setFilter(emptyFilter());setSelected(new Set());setSelecting(false)}}
      if(ev.key==="Escape")setNavOpen(false);
    };
    window.addEventListener("keydown",keyboard);return()=>window.removeEventListener("keydown",keyboard)
  },[dialog,ready]);
  const reminderKey=taskAlarmKey;
  const reminders=liveTasks.filter(task=>{const at=taskAlarmAt(task);return at!==null&&at<=now.getTime()&&!organizer.dismissedReminders.includes(reminderKey(task))});
  function changeOrganizer(next:Organizer){
    if(!setWorkspace({...wsRef.current,organizer:next}))return;
    if(mode==="cloud")organizerQueue.current=organizerQueue.current.then(async()=>{await api("organizer","PUT",next)}).catch(()=>{announce(t.saveError)});
  }
  async function mutateCatalog(action:"create"|"update"|"delete",name:string,color:ProjectColor,tag?:CatalogTag){
    const current=getOrganizer(wsRef.current).tag_catalog??[];
    if(action==="create"&&current.some(t=>t.name===name))throw Error(lang==="fa"?"تگ تکراری است.":"Tag already exists");
    if(action==="create"&&current.length>=300)throw Error(lang==="fa"?"ظرفیت کتابخانه پر است.":"Tag library limit reached");
    let result:CatalogTag|undefined;
    if(mode==="cloud"){
      if(action==="delete")await api("tags/"+tag!.id,"DELETE");
      else result=await api<CatalogTag>(action==="create"?"tags":"tags/"+tag!.id,action==="create"?"POST":"PUT",{name,color});
    }else if(action!=="delete")result={id:tag?.id??crypto.randomUUID(),name,color};
    const latest=getOrganizer(wsRef.current),catalog=latest.tag_catalog??[];
    const next=action==="create"?[...catalog,result!]:action==="delete"?catalog.filter(t=>t.id!==tag!.id):catalog.map(t=>t.id===tag!.id?result!:t);
    if(!setWorkspace({...wsRef.current,organizer:{...latest,tag_catalog:next}}))throw Error(t.saveError);
    announce(lang==="fa"?"کتابخانه تگ به‌روز شد.":"Tag library updated");
  }
  function addSession(session:FocusSession){const orig=getOrganizer(wsRef.current);if(orig.sessions.some(s=>s.id===session.id))return;changeOrganizer({...orig,sessions:[...orig.sessions,{...session,tags:taskDetails(wsRef.current.tasks.find(t=>t.id===session.task_id)).tags}].slice(-3000)});announce(e.sessionRecorded)}
  async function persistTask(input:TaskInput, existing?:Task):Promise<Task>{
    let d={...blankDetails(),...input.details,created_at:input.details?.created_at||existing?.details?.created_at||new Date().toISOString()};
    if(d.checklist.some(x=>!x.title.trim()))d={...d,checklist:d.checklist.filter(x=>x.title.trim())};
    const prepared={...input,details:d};
    const recurring=!!existing&&!existing.completed&&input.completed&&d.repeat!=="none"&&!d.trashed_at;
    if(mode==="cloud"){
      const saved=await api<Task>(existing?`tasks/${existing.id}`:"tasks",existing?"PUT":"POST",prepared);
      if(recurring){const state=await api<Workspace>("workspace");if(!isWorkspace(state))throw new Error("Invalid workspace");setWorkspace({...state,organizer:wsRef.current.organizer??state.organizer})}
      else setWorkspace({...wsRef.current,tasks:existing?wsRef.current.tasks.map(x=>x.id===saved.id?saved:x):[...wsRef.current.tasks,saved]});
      return saved;
    }
    const saved:Task={...prepared,id:existing?.id??crypto.randomUUID(),completed_at:input.completed?(existing?.completed_at??new Date().toISOString()):null};
    const tasks=existing?wsRef.current.tasks.map(x=>x.id===saved.id?saved:x):[...wsRef.current.tasks,saved];
    if(recurring&&!tasks.some(task=>taskDetails(task).source_task_id===saved.id)){
      const due=nextOccurrence(saved.due_date,d.repeat,new Date());if(due)tasks.push({...saved,id:crypto.randomUUID(),due_date:due,completed:false,completed_at:null,details:{...d,stage:"todo",source_task_id:saved.id,github_issue:null,created_at:new Date().toISOString(),checklist:d.checklist.map(x=>({...x,done:false}))}});
    }
    if(!setWorkspace({...wsRef.current,tasks}))throw new Error("Storage unavailable");
    return saved;
  }
  async function saveTask(input:TaskInput,existing?:Task,close=true){
    if(inflight.current)return;inflight.current=true;setBusy(true);
    try{await persistTask(input,existing);if(close)setDialog(null);announce(t.taskSaved)}catch{announce(t.saveError)}finally{inflight.current=false;setBusy(false)}
  }
  const patchTask=(task:Task,patch:Partial<TaskInput>,details?:Partial<TaskDetails>)=>saveTask({...taskInput(task),...patch,details:{...taskDetails(task),...details}},task,false);
  function toggleTask(task:Task){
    const owner=wsRef.current.owner_id;
    // Recurring completion stays on the existing online path in this slice.
    if(mode!=="cloud"||!owner||taskDetails(task).repeat!=="none"){void patchTask(task,{completed:!task.completed});return}
    try{
      const state=wsRef.current;
      const outbox=readCompletions(localStorage,owner);
      if(outbox.some(x=>x.taskId===task.id&&x.conflict)){
        announce(lang==="fa"?"ابتدا تعارض همگام‌سازی را حل کن":"Resolve the sync conflict first");return;
      }
      const current=overlayCompletions(state,outbox).tasks.find(x=>x.id===task.id);
      if(!current||isTrash(current))return;
      storeCompletion(localStorage,{owner_id:owner,taskId:task.id,base_version:current.details?.completion_version??null,
        mutation_id:crypto.randomUUID(),completed:!current.completed,on:new Date().toISOString()});
      renderWorkspace(state);
      void flushCompletions();
    }catch{announce(t.saveError)}
  }
  async function discardCompletionConflicts(){
    const owner=wsRef.current.owner_id;
    if(!owner||!window.confirm(lang==="fa"?"تغییرهای متعارض محلی کنار گذاشته شوند؟":"Discard the conflicting local changes?"))return;
    try{
      const state=await api<Workspace>("workspace");
      if(!isWorkspace(state)||state.owner_id!==owner||wsRef.current.owner_id!==owner)return;
      const pending=readCompletions(localStorage,owner);
      const blocked=new Set(pending.filter(x=>x.conflict).map(x=>x.taskId));
      pending.filter(x=>blocked.has(x.taskId)).forEach(x=>removeCompletion(localStorage,x));
      renderWorkspace(state);
    }catch{announce(t.saveError)}
  }
  const stageTask=(task:Task,stage:"todo"|"doing"|"done")=>void patchTask(task,{completed:stage==="done"},{stage:stage==="doing"?"doing":"todo"});
  async function deletePermanently(task:Task){
    if(mode==="cloud")await api(`tasks/${task.id}`,"DELETE");
    if(!setWorkspace({...wsRef.current,tasks:wsRef.current.tasks.filter(x=>x.id!==task.id)}))throw new Error("Storage unavailable");
  }
  async function removeTask(task:Task){
    if(inflight.current)return;
    if(!isTrash(task)){await saveTask({...taskInput(task),details:{...taskDetails(task),trashed_at:new Date().toISOString()}},task);return}
    if(!window.confirm(e.deleteConfirm))return;
    inflight.current=true;setBusy(true);try{await deletePermanently(task);setDialog(null);announce(t.taskDeleted)}catch{announce(t.saveError)}finally{inflight.current=false;setBusy(false)}
  }
  function duplicateTask(task:Task){const input=taskInput(task);void saveTask({...input,title:(task.title+" ("+e.duplicate+")").slice(0,240),completed:false,details:{...taskDetails(task),trashed_at:null,source_task_id:null,created_at:"",stage:"todo",checklist:taskDetails(task).checklist.map(x=>({...x,id:crypto.randomUUID(),done:false}))}})}
  async function saveProject(name:string,color:ProjectColor,details:ProjectDetails,existing?:Project,stay=false){
    if(inflight.current)return;inflight.current=true;setBusy(true);
    try{const saved:Project=mode==="cloud"?await api<Project>(existing?`projects/${existing.id}`:"projects",existing?"PUT":"POST",{name,color,details}):{id:existing?.id??crypto.randomUUID(),name,color,details};
      if(!setWorkspace({...wsRef.current,projects:existing?wsRef.current.projects.map(p=>p.id===saved.id?saved:p):[...wsRef.current.projects,saved]}))throw new Error("Storage");if(!stay)go(`project:${saved.id}`);announce(e.saved)
    }catch{announce(t.saveError)}finally{inflight.current=false;setBusy(false)}
  }
  async function removeProject(project:Project){
    if(inflight.current||!window.confirm(t.projectDeleteConfirm))return;inflight.current=true;setBusy(true);
    try{if(mode==="cloud")await api(`projects/${project.id}`,"DELETE");
      const state=wsRef.current;if(!setWorkspace({...state,projects:state.projects.filter(p=>p.id!==project.id),tasks:state.tasks.map(task=>task.project_id===project.id?{...task,project_id:null,details:{...taskDetails(task),section:""}}:task)}))throw new Error("Storage");setDialog(null);go("inbox")
    }catch{announce(t.saveError)}finally{inflight.current=false;setBusy(false)}
  }
  async function bulk(action:"done"|"tomorrow"|"trash"|"restore"|"delete",ids=selected){
    if(inflight.current||!ids.size)return;if(action==="delete"&&!window.confirm(e.trashConfirm))return;
    inflight.current=true;setBusy(true);try{for(const id of ids){const task=wsRef.current.tasks.find(x=>x.id===id);if(!task)continue;
      if(action==="delete"){await deletePermanently(task);continue}
      const input=taskInput(task),d=taskDetails(task);
      if(action==="done")input.completed=true;if(action==="tomorrow")input.due_date=dateKey(addDays(now,1));if(action==="trash")d.trashed_at=new Date().toISOString();if(action==="restore")d.trashed_at=null;
      await persistTask({...input,details:d},task)}
      setSelected(new Set());setSelecting(false);announce(e.saved)
    }catch{announce(t.saveError)}finally{inflight.current=false;setBusy(false)}
  }
  function quickAdd(ev:React.FormEvent){ev.preventDefault();const input=capture(quick,now,ws.projects,defaults);if(!input.title)return;void saveTask(input,undefined,false);setQuick("")}
  const todayTasks=liveTasks.filter(task=>task.due_date===today),todayDone=todayTasks.filter(task=>task.completed).length,percent=todayTasks.length?Math.round(todayDone/todayTasks.length*100):0;
  const completedToday=liveTasks.filter(task=>task.completed&&task.completed_at&&dateKey(new Date(task.completed_at))===today).length;
  const todos=useMemo(()=>{
    const text=query.trim().toLocaleLowerCase();
    return ws.tasks.filter(task=>{
      if(text)return !isTrash(task)&&`${task.title} ${task.description} ${taskDetails(task).tags.join(" ")} ${ws.projects.find(p=>p.id===task.project_id)?.name??""} ${taskDetails(task).checklist.map(x=>x.title).join(" ")}`.toLocaleLowerCase().includes(text)&&filterMatch(task,filter,today);
      return matchesView(task,view,today)&&(view==="trash"||filterMatch(task,savedFilter??filter,today));
    }).sort((a,b)=>{
      if(sort==="title")return a.title.localeCompare(b.title,lang);
      if(sort==="date")return (a.due_date??"9999").localeCompare(b.due_date??"9999")||taskDetails(a).time.localeCompare(taskDetails(b).time)||a.priority-b.priority;
      if(sort==="created")return taskDetails(b).created_at.localeCompare(taskDetails(a).created_at);
      if(sort==="estimate")return taskDetails(b).estimate-taskDetails(a).estimate;
      return Number(taskDetails(b).starred)-Number(taskDetails(a).starred)||a.priority-b.priority||(a.due_date??"9999").localeCompare(b.due_date??"9999");
    })
  },[ws,query,view,today,sort,lang,filter,savedFilter]);
  const openTasks=todos.filter(task=>!task.completed),closedTasks=todos.filter(task=>task.completed);
  const overdue=openTasks.filter(task=>!!task.due_date&&task.due_date<today),current=openTasks.filter(task=>!overdue.includes(task));
  const focusTask=liveTasks.find(task=>task.id===focusId&&!task.completed)??liveTasks.find(task=>!task.completed&&task.due_date===today)??liveTasks.find(task=>!task.completed);
  const sampleExists=mode==="local"&&(ws.tasks.some(t=>t.id.startsWith("sample-"))||ws.projects.some(p=>p.id.startsWith("sample-"))||organizer.habits.some(h=>h.id.startsWith("sample-"))||organizer.goals.some(g=>g.id.startsWith("sample-"))||organizer.notes.some(n=>n.id.startsWith("sample-")));
  function clearSamples(){if(!window.confirm(t.clearConfirm))return;const state=wsRef.current,org=getOrganizer(state),keep=(x:{id:string})=>!x.id.startsWith("sample-");setWorkspace({...state,tasks:state.tasks.filter(keep).map(task=>task.project_id?.startsWith("sample-")?{...task,project_id:null}:task),projects:state.projects.filter(keep),organizer:{...org,habits:org.habits.filter(keep),goals:org.goals.filter(keep).map(g=>g.project_id?.startsWith("sample-")?{...g,project_id:null}:g),notes:org.notes.filter(keep)}});go("today")}
  const nav=[{key:"today",label:t.today,Icon:CalendarDays},{key:"inbox",label:t.inbox,Icon:Inbox},{key:"upcoming",label:t.upcoming,Icon:CalendarClock},{key:"all",label:t.all,Icon:LayoutGrid},{key:"starred",label:e.starred,Icon:Star},{key:"completed",label:t.completed,Icon:CheckCheck},{key:"trash",label:e.trash,Icon:Trash2}] as const;
  const toolsNav=[{key:"time",label:lang==="fa"?"مدیریت زمان":"Time planner",Icon:Timer},{key:"teams",label:lang==="fa"?"تیم‌ها":"Teams",Icon:Users},{key:"integrations",label:lang==="fa"?"اتصال‌ها و AI":"Integrations & AI",Icon:Plug},{key:"github",label:"GitHub Issues",Icon:Github},{key:"tags",label:lang==="fa"?"تگ‌ها":"Tags",Icon:Tag},{key:"board",label:e.board,Icon:Columns3},{key:"planner",label:e.planner,Icon:CalendarRange},{key:"matrix",label:e.matrix,Icon:Grid2X2},{key:"habits",label:e.habits,Icon:Flame},{key:"goals",label:e.goals,Icon:Target},{key:"notes",label:e.notes,Icon:NotebookPen},{key:"insights",label:e.insights,Icon:ChartNoAxesCombined},{key:"settings",label:e.settings,Icon:SettingsIcon}] as const;
  const toggleSelected=(id:string)=>setSelected(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next});
  function row(task:Task){
    const project=ws.projects.find(p=>p.id===task.project_id),d=taskDetails(task),trashed=isTrash(task);
    return <li className={`dm-task ${task.completed?"is-complete":""} ${selected.has(task.id)?"dm-selected":""}`} key={task.id}>
      {selecting&&<input aria-label={e.select+" "+task.title} type="checkbox" checked={selected.has(task.id)} onChange={()=>toggleSelected(task.id)}/>}
      {!trashed&&<button className={`dm-check p${task.priority}`} disabled={busy} title={task.completed?t.undo:t.markDone} aria-label={`${task.completed?t.undo:t.markDone}: ${task.title}`} aria-pressed={task.completed} onClick={()=>toggleTask(task)}><Check size={15} strokeWidth={3}/></button>}
      <button className="dm-task-main" onClick={()=>setDialog({type:"task",task})}><strong>{task.title}</strong>{task.description&&<span>{task.description}</span>}{!!d.tags.length&&<span className="dm-row-tags">{d.tags.map(tag=>"#"+tag).join(" · ")}</span>}</button>
      <div className="dm-task-meta dm-rich-meta">
        {d.checklist.length>0&&<span className="dm-task-chip" title={e.subtasks}><ListChecks size={13}/>{d.checklist.filter(x=>x.done).length}/{d.checklist.length}</span>}
        {d.repeat!=="none"&&<span className="dm-task-chip" title={e[d.repeat]}><RepeatIcon size={13}/></span>}
        {(d.time||d.estimate>0)&&<span className="dm-task-chip"><Clock3 size={13}/>{d.time||`${d.estimate}m`}</span>}
        {d.stage==="doing"&&!task.completed&&<span className="dm-doing-dot" title={e.doing}/>}
        {project&&<span className={`dm-project-tag dm-color-text-${project.color}`}><span className="dm-dot"/>{project.name}</span>}
        {task.due_date&&(view!=="today"||task.due_date<today||searchActive)&&<span className={`dm-due ${!task.completed&&task.due_date<today?"late":""}`}><CalendarDays size={12}/>{formatDate(task.due_date,lang)}</span>}
      </div>
      <div className="dm-task-actions">
        {trashed?<><button className="dm-icon" title={e.restore} aria-label={e.restore} onClick={()=>void patchTask(task,{}, {trashed_at:null})}><RotateCcw size={16}/></button><button className="dm-icon" title={e.permanentDelete} onClick={()=>void removeTask(task)}><Trash2 size={16}/></button></>:<>
        <button className={`dm-icon dm-task-action dm-star ${d.starred?"is-pinned":""}`} title={d.starred?e.unfavorite:e.favorite} aria-label={(d.starred?e.unfavorite:e.favorite)+": "+task.title} onClick={()=>void patchTask(task,{}, {starred:!d.starred})}><Star size={16} fill={d.starred?"currentColor":"none"}/></button>
        {!task.completed&&<button className="dm-icon dm-task-action dm-focus-action" title={t.focusTask} aria-label={`${t.focusTask}: ${task.title}`} onClick={()=>{setFocusId(task.id);announce(`${t.focusFor}: ${task.title}`)}}><Target size={16}/></button>}
        <button className="dm-icon dm-task-action" title={t.edit} aria-label={`${t.edit}: ${task.title}`} onClick={()=>setDialog({type:"task",task})}><MoreHorizontal size={19}/></button></>}
      </div>
    </li>;
  }
  const taskViewProps={projects:ws.projects,e,onEdit:(task:Task)=>setDialog({type:"task",task}),onToggle:toggleTask};
  const commands=[
    {name:t.addTask,Icon:Plus,run:()=>newTask(),key:"A"},
    ...[...nav,...toolsNav].map(n=>({name:n.label,Icon:n.Icon,run:()=>go(n.key),key:n.key==="today"?"T":""})),
    ...ws.projects.map(p=>({name:p.name,Icon:Folder,run:()=>go(`project:${p.id}`),key:""}))
  ].filter(c=>c.name.toLowerCase().includes(command.toLowerCase()));
  const canShowTools=ready&&!loadError&&isTool;
  return <div className={`dm-shell dm-v2 ${dark?"dm-dark":""}`} dir={lang==="fa"?"rtl":"ltr"} lang={lang}>
    {navOpen&&<button className="dm-mobile-backdrop" aria-label={t.close} onClick={()=>setNavOpen(false)}/>}
    <aside className={`dm-sidebar ${navOpen?"open":""}`}>
      <div className="dm-sidebar-top"><button className="dm-brand-button" onClick={()=>go("today")}><Brand/></button><button className="dm-icon dm-sidebar-close" aria-label={t.close} onClick={()=>setNavOpen(false)}><X size={20}/></button></div>
      <div className="dm-workspace-label"><span className="dm-avatar">A</span><span><strong>{t.workspace}</strong><small>{mode==="cloud"?t.cloud:t.local}</small></span><button className="dm-icon dm-quick-command" title={e.quickCommand} onClick={()=>{setCommand("");setDialog({type:"commands"})}}><Command size={16}/></button></div>
      <button className="dm-add-primary" disabled={!ready} onClick={()=>newTask()}><span><Plus size={21} strokeWidth={2.5}/>{t.addTask}</span><kbd>A</kbd></button>
      <nav className="dm-nav" aria-label={t.workspace}>{nav.map(({key,label,Icon})=>{const count=ws.tasks.filter(task=>matchesView(task,key,today)&&(key==="trash"||key==="completed"?true:!task.completed)).length;return <button key={key} className={view===key&&!searchActive?"active":""} onClick={()=>go(key)}><Icon size={18} strokeWidth={1.8}/><span>{label}</span>{count>0&&<small>{count}</small>}</button>})}</nav>
      <div className="dm-sidebar-section"><div><h2>{t.projects}</h2><button title={t.newProject} aria-label={t.newProject} className="dm-icon" disabled={!ready} onClick={()=>setDialog({type:"project"})}><Plus size={18}/></button></div>
        {[...ws.projects].sort((a,b)=>Number(projectDetails(b).starred)-Number(projectDetails(a).starred)).map(project=><button className={`dm-project-nav ${view===`project:${project.id}`&&!searchActive?"active":""}`} key={project.id} onClick={()=>go(`project:${project.id}`)}><span className={`dm-project-glyph dm-color-bg-${project.color}`}><Folder size={15}/></span><span>{project.name}</span>{projectDetails(project).starred&&<Star size={11} className="is-pinned"/>}<small>{liveTasks.filter(task=>task.project_id===project.id&&!task.completed).length}</small></button>)}
        {!ws.projects.length&&ready&&<button className="dm-project-nav dm-add-project" onClick={()=>setDialog({type:"project"})}><Plus size={16}/>{t.newProject}</button>}
      </div>
      <div className="dm-sidebar-section dm-tools-nav"><div><h2>{e.tools}</h2></div><nav className="dm-nav">{toolsNav.map(({key,label,Icon})=><button key={key} className={view===key&&!searchActive?"active":""} onClick={()=>go(key)}><Icon size={18} strokeWidth={1.7}/><span>{label}</span></button>)}</nav></div>
      {!!tags.length&&<div className="dm-sidebar-section"><div><h2>{e.labels}</h2></div><nav className="dm-nav dm-label-nav">{tags.map(tag=><button key={tag} className={view===`tag:${tag}`?"active":""} onClick={()=>go(`tag:${tag}`)}><Tag size={15}/><span>{tag}</span></button>)}</nav></div>}
      <div className="dm-sidebar-section"><div><h2>{e.filters}</h2><button className="dm-icon" title={e.newFilter} onClick={()=>{setFilterName("");setDialog({type:"filter"})}}><Plus size={17}/></button></div><nav className="dm-nav">{organizer.filters.map(f=><button key={f.id} className={view===`filter:${f.id}`?"active":""} onClick={()=>go(`filter:${f.id}`)}><Filter size={15}/><span>{f.name}</span><small>{liveTasks.filter(t=>filterMatch(t,f,today)).length}</small></button>)}</nav></div>
      <div className="dm-sidebar-bottom">{sampleExists&&<button className="dm-clear-demo" onClick={clearSamples}><Trash2 size={14}/>{t.clearDemo}</button>}<div className="dm-storage"><span className="dm-status-dot"/>{mode==="cloud"?<Cloud size={14}/>:<HardDrive size={14}/>}<span>{mode==="cloud"?t.cloud:t.local}</span></div>
      <PwaControls lang={lang} mode={mode}/>{mode==="cloud"&&ready&&<OfflineControls state={wsRef.current} lang={lang}/>}{mode==="local"?(cloudAvailable?<Link className="dm-account" href="/login">{t.signIn}<ArrowUpRight size={16}/></Link>:<div className="dm-cloud-status"><Cloud size={14}/><span>{e.cloudUnavailable}</span></div>):<form action={async()=>{try{lockOfflineDevice()}catch{/* local storage unavailable */}await logout()}}><button className="dm-account" type="submit">{t.signOut}<LogOut size={16}/></button></form>}</div>
    </aside>
    <div className="dm-content">
      <header className="dm-topbar"><div className="dm-header-left"><button className="dm-icon dm-menu" aria-label={t.menu} onClick={()=>setNavOpen(true)}><Menu size={23}/></button><span className="dm-top-title">{t.workspace}</span><span className="dm-slash">/</span><strong>{title}</strong></div>
        <div className="dm-header-right"><div className="dm-search"><Search size={17}/><input ref={inputRef} aria-label={t.search} placeholder={t.search} value={query} onChange={ev=>setQuery(ev.target.value)}/>{query?<button className="dm-icon" title={t.clearSearch} aria-label={t.clearSearch} onClick={()=>setQuery("")}><X size={15}/></button>:<kbd><Command size={11}/> K</kbd>}</div><button className="dm-icon dm-bell" title={e.notification} aria-label={e.notification} onClick={()=>setDialog({type:"reminders"})}><Bell size={19}/>{reminders.length>0&&<i>{reminders.length}</i>}</button><button className="dm-language" onClick={changeLanguage}>{t.language}</button><button className="dm-icon dm-theme" title={t.theme} aria-label={t.theme} onClick={changeTheme}>{dark?<Sun size={19}/>:<Moon size={19}/>}</button></div>
      </header>
      {mode==="cloud"&&(pendingCompletion.count>0||pendingCompletion.conflicts>0)&&<div className="dm-main" role="status">
        {pendingCompletion.count>0&&<span>{lang==="fa"?"تغییرهای محلی در انتظار همگام‌سازی":"Local changes pending sync"} ({pendingCompletion.count})</span>}
        {pendingCompletion.conflicts>0&&<button type="button" className="dm-secondary" onClick={()=>void discardCompletionConflicts()}>{lang==="fa"?"تعارض؛ دریافت نسخهٔ سرور و کنار گذاشتن تغییر محلی":"Conflict: reload server version and discard local change"}</button>}
      </div>}
      <main className={`dm-main ${isTool&&view!=="time"?"dm-main-wide":""} ${isTool&&view==="time"?"dm-main-time":""}`}>
       <div className="dm-center">
        <div className="dm-page-intro"><div><p className="dm-date-line"><span className="dm-live-dot"/>{formatDate(today,lang,{weekday:"long",month:"long",year:"numeric"})}</p><h1>{title}</h1></div><div className="dm-intro-actions">{activeProject&&<button className="dm-icon dm-border-button" title={t.editProject} aria-label={t.editProject} onClick={()=>setDialog({type:"project",project:activeProject})}><Pencil size={17}/></button>}{savedFilter&&<button className="dm-icon dm-border-button" title={e.deleteFilter} onClick={()=>{changeOrganizer({...organizer,filters:organizer.filters.filter(f=>f.id!==savedFilter.id)});go("all")}}><Trash2 size={17}/></button>}{!isTool&&view!=="trash"&&<button className="dm-secondary dm-intro-add" disabled={!ready} onClick={()=>newTask()}><Plus size={18}/>{t.addTask}</button>}</div></div>
        {loadError?<div className="dm-panel dm-empty"><Inbox size={30}/><strong>{t.loadError}</strong><button className="dm-secondary" onClick={()=>void load()}>{t.retry}</button></div>:!ready?<div className="dm-panel dm-empty"><span className="dm-spinner"/><strong>{t.loading}</strong></div>:canShowTools?<>
          {view==="time"&&<TimeCenter store={timeStore} tasks={liveTasks} projects={ws.projects} sessions={organizer.sessions} lang={lang} now={now} announce={announce} onFocus={setFocusId} incoming={incomingTime} onIncomingConsumed={()=>setIncomingTime(null)} onTask={draft=>setDialog({type:"task",draft})}/>}
          {(view==="tags"||view.startsWith("tag:"))&&<TagCenter ws={ws} organizer={organizer} store={timeStore} lang={lang} selected={view.startsWith("tag:")?view.slice(4):""} onSelect={tag=>go(tag?`tag:${tag}`:"tags")} onTask={task=>setDialog({type:"task",task})} onProject={project=>setDialog({type:"project",project})} onGo={go} onTaskTags={(task,tags)=>void patchTask(task,{}, {tags})} onProjectTags={(project,tags)=>void saveProject(project.name,project.color,{...projectDetails(project),tags},project,true)} onOrganizer={changeOrganizer} onCatalogCreate={(name,color)=>mutateCatalog("create",name,color)} onCatalogUpdate={(tag,color)=>mutateCatalog("update",tag.name,color,tag)} onCatalogDelete={tag=>mutateCatalog("delete",tag.name,tag.color,tag)}/>}
          {view==="integrations"&&<Integrations cloud={mode==="cloud"} store={timeStore} lang={lang} onGitHub={()=>go("github")}/>}
          {view==="github"&&<GitHubIssues cloud={mode==="cloud"} lang={lang} projects={ws.projects} tasks={ws.tasks} onImported={task=>{setWorkspace({...wsRef.current,tasks:wsRef.current.tasks.some(t=>t.id===task.id)?wsRef.current.tasks.map(t=>t.id===task.id?task:t):[...wsRef.current.tasks,task]});announce(lang==="fa"?"Issue به تسک تبدیل شد.":"Issue imported")}} onTask={task=>setDialog({type:"task",task})}/>}{view==="teams"&&<Teams mode={mode} cloudAvailable={cloudAvailable} lang={lang} announce={announce} onPlan={task=>{setIncomingTime(task);go("time")}}/>}
          {view==="board"&&<Board {...taskViewProps} tasks={liveTasks} onStage={stageTask} onAdd={stage=>newTask({completed:stage==="done",details:{...blankDetails(),stage:stage==="doing"?"doing":"todo"}})}/>}
          {view==="planner"&&<Planner {...taskViewProps} tasks={liveTasks} now={now} lang={lang} onSchedule={(task,date)=>void patchTask(task,{due_date:date})} onAdd={date=>newTask({due_date:date})}/>}
          {view==="matrix"&&<Matrix {...taskViewProps} tasks={liveTasks} now={now}/>}
          {view==="habits"&&<Habits {...{organizer,now,lang,e}} onChange={changeOrganizer}/>}
          {view==="goals"&&<Goals organizer={organizer} projects={ws.projects} e={e} onChange={changeOrganizer}/>}
          {view==="notes"&&<Notes organizer={organizer} e={e} onChange={changeOrganizer}/>}
          {view==="insights"&&<Insights tasks={liveTasks} projects={ws.projects} {...{organizer,now,e,lang}}/>}
          {view==="settings"&&<Settings {...{ws,organizer,e,mode,dark,lang,announce}} onLanguage={changeLanguage} onTheme={changeTheme} onChange={changeOrganizer} onImport={data=>{if(!isWorkspace(data)){announce(e.importInvalid);return}if(window.confirm(e.importConfirm)&&setWorkspace(data)){announce(e.imported);go("today")}}}/>}
        </>:<>
        {view==="today"&&!searchActive&&<><section className="dm-progress">
          <div className="dm-progress-copy"><div className="dm-progress-label"><Sparkles size={16}/>{t.progress}</div><h2>{t.hello}</h2><div className="dm-progress-count"><strong>{todayDone}</strong><span>/ {todayTasks.length} {t.done}</span></div></div>
          <div className="dm-progress-art" aria-label={`${percent}% ${t.complete}`}><div className="dm-orbital orbit-one"/><div className="dm-orbital orbit-two"/><div className="dm-progress-disc" style={{"--completion":`${percent}%`} as React.CSSProperties}><div><strong>{percent}%</strong><span>{t.complete}</span></div></div><span className="dm-orbit-point"/></div>
          <div className="dm-progress-footer"><span><span className="dm-progress-mini"><i style={{width:`${percent}%`}}/></span><span>{todayTasks.length-todayDone} {t.remaining}</span></span><button onClick={()=>go("completed")}>{t.completed}<ArrowRight size={15}/></button></div>
        </section><div className="dm-today-strip"><button onClick={()=>go("insights")}><span className="dm-strip-icon"><Target size={18}/></span><span><strong>{completedToday}/{organizer.dailyGoal}</strong><small>{e.dailyTarget}</small></span></button><button onClick={()=>go("time")}><span className="dm-strip-icon violet"><Clock3 size={18}/></span><span><strong>{todayTasks.filter(t=>!t.completed).reduce((n,t)=>n+taskDetails(t).estimate,0)} {e.minutes}</strong><small>{e.plannedTime}</small></span></button><button onClick={()=>go("habits")}><span className="dm-strip-icon green"><Flame size={18}/></span><span><strong>{organizer.habits.filter(h=>!h.archived&&h.days.includes(today)).length}/{organizer.habits.filter(h=>!h.archived).length}</strong><small>{e.habitToday}</small></span></button></div></>}
        {activeProject&&!searchActive&&<section className="dm-panel dm-project-summary"><div><span className={`dm-project-glyph dm-color-bg-${activeProject.color}`}><Folder size={21}/></span><div><h2>{e.projectProgress}</h2>{projectDetails(activeProject).description&&<p>{projectDetails(activeProject).description}</p>}<TagBadges tags={projectDetails(activeProject).tags}/></div><strong>{closedTasks.length}/{todos.length}</strong></div><div className="dm-progress-track"><i style={{width:`${todos.length?closedTasks.length/todos.length*100:0}%`}}/></div></section>}
        {view!=="trash"&&view!=="completed"&&<form className="dm-quick-capture" onSubmit={quickAdd}><span><Zap size={18}/></span><div><input value={quick} onChange={ev=>setQuick(ev.target.value)} placeholder={e.quickPlaceholder} aria-label={e.quickCapture} maxLength={500}/><small>{e.quickHelp} · !alarm15</small></div><button className="dm-primary" type="submit" disabled={!quick.trim()||busy}><Plus size={16}/>{e.add}</button></form>}
        <section className="dm-list-panel">
          <div className="dm-list-header"><div><h2>{view==="today"&&!searchActive?t.plan:title}</h2><span className="dm-count">{view==="trash"?todos.length:openTasks.length} {view==="trash"?"":t.remaining}</span></div><div className="dm-list-actions">
          {view!=="trash"&&<><div className="dm-segment dm-display-toggle"><button title={e.list} className={display==="list"?"active":""} onClick={()=>setDisplay("list")}><List size={16}/></button><button title={e.viewBoard} className={display==="board"?"active":""} onClick={()=>{setDisplay("board");setSelecting(false)}}><Columns3 size={16}/></button></div><button className={`dm-icon dm-filter-toggle ${filterOpen?"active":""}`} title={e.filter} aria-label={e.filter} onClick={()=>setFilterOpen(v=>!v)}><SlidersHorizontal size={16}/></button></>}
          <button className={`dm-icon dm-filter-toggle ${selecting?"active":""}`} title={e.select} aria-label={e.select} onClick={()=>{setSelecting(v=>!v);setSelected(new Set());setDisplay("list")}}><CheckSquare size={16}/></button>
          <label className="dm-sort"><ArrowDownWideNarrow size={16}/><span className="dm-sr">{t.sort}</span><select aria-label={t.sort} value={sort} onChange={ev=>setSort(ev.target.value as Sort)}><option value="priority">{t.byPriority}</option><option value="date">{t.byDate}</option><option value="title">{t.byTitle}</option><option value="created">{e.created}</option><option value="estimate">{e.estimateSort}</option></select></label>
          </div></div>
          {filterOpen&&view!=="trash"&&<div className="dm-filter-panel"><FilterFields {...{filter,e,tags}} projects={ws.projects} onChange={setFilter}/><div><button className="dm-secondary" onClick={()=>setFilter(emptyFilter())}>{e.clear}</button><button className="dm-secondary" onClick={()=>{setFilterName("");setDialog({type:"filter"})}}>{e.saveFilter}</button></div></div>}
          {selecting&&<div className="dm-bulk-bar"><button onClick={()=>setSelected(new Set(todos.map(t=>t.id)))}>{e.selectAll}</button><span>{selected.size} {e.selected}</span>{view==="trash"?<><button disabled={!selected.size||busy} onClick={()=>void bulk("restore")}>{e.restore}</button><button disabled={!selected.size||busy} onClick={()=>void bulk("delete")}>{e.permanentDelete}</button></>:<><button disabled={!selected.size||busy} onClick={()=>void bulk("done")}>{e.bulkDone}</button><button disabled={!selected.size||busy} onClick={()=>void bulk("tomorrow")}>{e.scheduleTomorrow}</button><button disabled={!selected.size||busy} onClick={()=>void bulk("trash")}>{e.moveTrash}</button></>}<button className="dm-icon" title={t.close} onClick={()=>{setSelecting(false);setSelected(new Set())}}><X size={15}/></button></div>}
          {view==="trash"?<>{todos.length>0&&<><button className="dm-danger" disabled={busy} onClick={()=>void bulk("delete",new Set(todos.map(t=>t.id)))}><Trash2 size={15}/>{e.emptyTrash}</button><ul className="dm-trash-list">{todos.map(row)}</ul></>}{!todos.length&&<div className="dm-empty"><Archive size={30}/><strong>{t.noTasks}</strong></div>}</>:display==="board"?<Board {...taskViewProps} tasks={todos} onStage={stageTask} onAdd={stage=>newTask({completed:stage==="done",details:{...blankDetails(),stage:stage==="doing"?"doing":"todo"}})}/>:<>
            {overdue.length>0&&<div className="dm-group"><h3 className="dm-group-late">{t.overdue}<span>{overdue.length}</span></h3><ul>{overdue.map(row)}</ul></div>}
            {current.length>0&&(activeProject&&projectDetails(activeProject).sections.length?["",...projectDetails(activeProject).sections].map(section=>{const group=current.filter(task=>section?taskDetails(task).section===section:!projectDetails(activeProject).sections.includes(taskDetails(task).section));return group.length>0?<div key={section} className="dm-group"><h3>{section||e.noSection}<span>{group.length}</span></h3><ul>{group.map(row)}</ul></div>:null}):<div className="dm-group"><h3>{view==="today"&&!searchActive?t.due:t.other}<span>{current.length}</span></h3><ul>{current.map(row)}</ul></div>)}
            {openTasks.length===0&&closedTasks.length===0&&<div className="dm-empty"><span className="dm-empty-icon"><ListTodo size={32}/></span><strong>{t.noTasks}</strong><span>{t.noTasksSub}</span><button className="dm-primary" onClick={()=>newTask()}><Plus size={17}/>{t.addFirst}</button></div>}
            {openTasks.length>0&&<button className="dm-inline-add" onClick={()=>newTask()}><span><Plus size={17}/></span>{t.addFirst}</button>}
            {closedTasks.length>0&&<div className="dm-group dm-closed"><button className="dm-completed-toggle" aria-expanded={showDone} onClick={()=>setShowDone(!showDone)}><CircleCheck size={17}/><strong>{t.completed}</strong><span>{closedTasks.length}</span><ChevronRight className={showDone?"expanded":""} size={16}/></button>{showDone&&<ul>{closedTasks.map(row)}</ul>}</div>}
            {openTasks.length===0&&closedTasks.length>0&&<button className="dm-inline-add" onClick={()=>newTask()}><span><Plus size={17}/></span>{t.addFirst}</button>}
          </>}
        </section>{sampleExists&&<div className="dm-sample-note"><span className="dm-dot"/>{t.demo}</div>}
        </>}
       </div>
       <aside className={`dm-right ${isTool&&view!=="time"?"dm-right-hidden":""}`} aria-hidden={isTool&&view!=="time"||undefined}>
          <FocusTimer t={t} e={e} task={focusTask} tasks={liveTasks.filter(task=>!task.completed)} onSelect={setFocusId} onSession={addSession} mode={mode} enabled={ready} settings={timeStore.settings} scope={timeStore.scope} lang={lang}/>
          {view!=="time"&&<Calendar now={now} currentView={view} t={t} lang={lang} tasks={liveTasks} onSelect={key=>go(key===today?"today":`date:${key}`)}/>}
          {view!=="time"&&<Weekly tasks={liveTasks} now={now} t={t}/>}
       </aside>
      </main>
    </div>
    {dialog?.type==="task"&&<Modal heading={dialog.task?t.edit:t.addTask} t={t} onClose={()=>setDialog(null)}><TaskForm key={dialog.task?.id??"new-task"} task={dialog.task} draft={dialog.draft} projects={ws.projects} defaults={defaults} t={t} e={e} lang={lang} suggestions={tags} busy={busy} onSubmit={input=>saveTask(input,dialog.task)} onCancel={()=>setDialog(null)} onDelete={dialog.task?()=>void removeTask(dialog.task!):undefined} onDuplicate={dialog.task&&!isTrash(dialog.task)?()=>duplicateTask(dialog.task!):undefined}/>{dialog.task&&!dialog.task.completed&&!isTrash(dialog.task)&&<button className="dm-secondary dm-postpone" onClick={()=>{void patchTask(dialog.task!,{due_date:dateKey(addDays(now,1))});setDialog(null)}}><CalendarDays size={15}/>{e.snooze}</button>}</Modal>}
    {dialog?.type==="project"&&<Modal heading={dialog.project?t.editProject:t.newProject} t={t} onClose={()=>setDialog(null)}><ProjectForm key={dialog.project?.id??"new-project"} project={dialog.project} t={t} e={e} suggestions={tags} busy={busy} onSubmit={(name,color,details)=>void saveProject(name,color,details,dialog.project)} onCancel={()=>setDialog(null)} onDelete={dialog.project?()=>void removeProject(dialog.project!):undefined}/></Modal>}
    {dialog?.type==="filter"&&<Modal heading={e.newFilter} t={t} onClose={()=>setDialog(null)}><form className="dm-form" onSubmit={ev=>{ev.preventDefault();if(!filterName.trim()||organizer.filters.length>=50)return;const saved={...filter,id:crypto.randomUUID(),name:filterName.trim()};changeOrganizer({...organizer,filters:[...organizer.filters,saved]});go(`filter:${saved.id}`)}}><label>{e.filterName}<input required maxLength={80} value={filterName} onChange={ev=>setFilterName(ev.target.value)}/></label><FilterFields {...{filter,e,tags}} projects={ws.projects} onChange={setFilter}/><button className="dm-primary" type="submit">{e.saveFilter}</button></form></Modal>}
    {dialog?.type==="commands"&&<Modal heading={e.quickCommand} t={t} onClose={()=>setDialog(null)}><div className="dm-command"><input autoFocus placeholder={t.search} value={command} onChange={ev=>setCommand(ev.target.value)} onKeyDown={ev=>{if(ev.key==="Enter"&&commands[0])commands[0].run()}}/><div>{commands.map(({name,Icon,run,key},i)=><button key={i} onClick={run}><Icon size={17}/><span>{name}</span>{key&&<kbd>{key}</kbd>}</button>)}</div></div></Modal>}
    {dialog?.type==="reminders"&&<Modal heading={e.notification} t={t} onClose={()=>setDialog(null)}><div className="dm-reminders">{reminders.length?reminders.map(task=><div key={task.id}><button onClick={()=>setDialog({type:"task",task})}><Bell size={17}/><span><strong>{task.title}</strong><small>{task.due_date} {taskDetails(task).time}</small></span></button><button className="dm-icon" title={t.close} onClick={()=>changeOrganizer({...organizer,dismissedReminders:[...organizer.dismissedReminders,reminderKey(task)].slice(-2000)})}><X size={17}/></button></div>):<div className="dm-empty"><Bell size={28}/><strong>{e.notifyEmpty}</strong></div>}</div></Modal>}
    <nav className="dm-mobile-nav" aria-label={lang==="fa"?"ناوبری اصلی":"Main navigation"}>{([{key:"today",label:t.today,Icon:CalendarDays},{key:"time",label:lang==="fa"?"زمان":"Time",Icon:Timer},{key:"add",label:lang==="fa"?"جدید":"Add",Icon:Plus},{key:"teams",label:lang==="fa"?"تیم":"Teams",Icon:Users},{key:"more",label:lang==="fa"?"بیشتر":"More",Icon:Menu}] as const).map(({key,label,Icon})=><button key={key} aria-label={(lang==="fa"?"ناوبری: ":"Navigate: ")+label} className={view===key?"active":key==="add"?"dm-mobile-add":""} onClick={()=>key==="add"?setDialog({type:"task"}):key==="more"?setNavOpen(true):go(key)}><Icon size={22}/><small>{label}</small></button>)}</nav>
    <Alarms tasks={liveTasks.filter(task=>!organizer.dismissedReminders.includes(reminderKey(task)))} store={timeStore} now={now} lang={lang} ready={ready} cloud={mode==="cloud"}/>
    {toast&&<div className="dm-toast" role="status"><CircleCheck size={18}/><span>{toast}</span><button className="dm-icon" aria-label={t.close} onClick={()=>setToast("")}><X size={16}/></button></div>}
  </div>;
}
