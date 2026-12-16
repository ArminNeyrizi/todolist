"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownWideNarrow, ArrowRight, ArrowUpRight, CalendarDays, CalendarClock,
  Check, CheckCheck, ChevronLeft, ChevronRight, CircleCheck, Command, Flag, Folder,
  Inbox, LayoutGrid, ListTodo, Menu, Moon, Pencil, Plus, Search, Sun,
  Target, Trash2, X, LogOut, Cloud, HardDrive, MoreHorizontal, Sparkles
} from "lucide-react";
import { copy, type Copy, type Language } from "./copy";
import {
  addDays, colors, dateFromKey, dateKey, isWorkspace, matchesView, seedWorkspace,
  STORAGE_KEY, type Project, type ProjectColor, type Priority, type Task, type TaskInput, type View, type Workspace
} from "./types";
import { FocusTimer } from "./focus";
import { logout } from "@/components/actions/logout-action";
import "./workspace.css";

type Mode = "local" | "cloud";
type Dialog = { type: "task"; task?: Task } | { type: "project"; project?: Project } | null;
type Sort = "priority" | "date" | "title";
const EMPTY: Workspace = { tasks: [], projects: [] };
const safeStorage = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* unavailable storage */ } },
};

function taskInput(task: Task): TaskInput {
  const { title, description, project_id, due_date, priority, completed } = task;
  return { title, description, project_id, due_date, priority, completed };
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/todo/${path}`, {
    method, headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store",
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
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

function TaskForm({ task, projects, defaults, t, busy, onSubmit, onCancel, onDelete }: {
  task?: Task; projects: Project[]; defaults: Pick<TaskInput, "due_date" | "project_id">; t: Copy; busy: boolean;
  onSubmit: (input: TaskInput) => Promise<void>; onCancel: () => void; onDelete?: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [due, setDue] = useState(task ? task.due_date : defaults.due_date);
  const [project, setProject] = useState(task ? task.project_id : defaults.project_id);
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 4);
  return <form className="dm-form" onSubmit={e => { e.preventDefault(); if (title.trim()) void onSubmit({title:title.trim(),description:description.trim(),due_date:due||null,project_id:project||null,priority,completed:task?.completed??false}); }}>
    <label>{t.title}<input autoFocus required maxLength={240} placeholder={t.title} value={title} onChange={e=>setTitle(e.target.value)} /></label>
    <label>{t.description}<textarea rows={3} maxLength={4000} placeholder={t.description} value={description} onChange={e=>setDescription(e.target.value)} /></label>
    <div className="dm-form-columns">
      <label>{t.date}<input type="date" value={due??""} onChange={e=>setDue(e.target.value||null)} /></label>
      <label>{t.project}<select value={project??""} onChange={e=>setProject(e.target.value||null)}><option value="">{t.noProject}</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </div>
    <label>{t.priority}<div className="dm-priority-options">{([1,2,3,4] as Priority[]).map(p=><button type="button" key={p} className={`dm-pick-priority p${p} ${p===priority?"is-active":""}`} aria-pressed={p===priority} onClick={()=>setPriority(p)}><Flag size={14}/>{t[`p${p}`]}</button>)}</div></label>
    <div className="dm-form-actions">{onDelete&&<button type="button" className="dm-danger" onClick={onDelete} disabled={busy}><Trash2 size={15}/>{t.delete}</button>}<span className="dm-spacer"/><button type="button" className="dm-secondary" onClick={onCancel}>{t.cancel}</button><button type="submit" disabled={busy||!title.trim()} className="dm-primary">{t.save}</button></div>
  </form>;
}

function ProjectForm({ project, t, busy, onSubmit, onCancel, onDelete }: { project?:Project; t:Copy; busy:boolean; onSubmit:(name:string,color:ProjectColor)=>void; onCancel:()=>void; onDelete?:()=>void }) {
  const [name,setName] = useState(project?.name??"");
  const [color,setColor] = useState<ProjectColor>(project?.color??"blue");
  return <form className="dm-form" onSubmit={e=>{e.preventDefault();if(name.trim())onSubmit(name.trim(),color);}}>
    <label>{t.projectName}<input autoFocus required maxLength={80} placeholder={t.projectName} value={name} onChange={e=>setName(e.target.value)}/></label>
    <label>{t.color}<div className="dm-color-picks">{colors.map(c=><button type="button" key={c} aria-label={c} aria-pressed={c===color} className={`dm-color dm-color-${c} ${c===color?"selected":""}`} onClick={()=>setColor(c)}>{c===color&&<Check size={16}/>}</button>)}</div></label>
    <div className="dm-form-actions">{onDelete&&<button type="button" className="dm-danger" disabled={busy} onClick={onDelete}><Trash2 size={15}/>{t.deleteProject}</button>}<span className="dm-spacer"/><button type="button" className="dm-secondary" onClick={onCancel}>{t.cancel}</button><button type="submit" className="dm-primary" disabled={busy||!name.trim()}>{project?t.save:t.create}</button></div>
  </form>;
}

export default function DaymarkWorkspace({ mode = "local" }: { mode?: Mode }) {
  const [ws, setWs] = useState<Workspace>(EMPTY);
  const [now, setNow] = useState(() => new Date(2026, 0, 1, 12)); // replaced with device date after hydration
  const [ready, setReady] = useState(false);
  const [loadError,setLoadError] = useState(false);
  const [busy,setBusy] = useState(false);
  const [view,setView] = useState<View>("today");
  const [lang,setLang] = useState<Language>("en");
  const [dark,setDark] = useState(false);
  const [query,setQuery] = useState("");
  const [sort,setSort] = useState<Sort>("priority");
  const [showDone,setShowDone] = useState(true);
  const [dialog,setDialog] = useState<Dialog>(null);
  const [navOpen,setNavOpen] = useState(false);
  const [focusId,setFocusId] = useState<string | null>(null);
  const [toast,setToast] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = copy[lang], today = dateKey(now);
  const announce = (message:string) => {
    setToast(message);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(()=>setToast(""),4000);
  };
  const load = useCallback(async () => {
    setReady(false); setLoadError(false);
    const deviceNow = new Date();
    setNow(deviceNow);
    const storedLang = safeStorage.get("daymark-language");
    setLang(storedLang === "fa" ? "fa" : "en");
    setDark(safeStorage.get("daymark-theme") === "dark");
    try {
      let state: Workspace;
      if (mode === "cloud") {
        state = await api<Workspace>("workspace");
        if (!isWorkspace(state)) throw new Error("Invalid workspace");
      } else {
        let saved: unknown;
        try { saved = JSON.parse(safeStorage.get(STORAGE_KEY) || "null"); } catch { saved = null; }
        state = isWorkspace(saved) ? saved : seedWorkspace(deviceNow);
        safeStorage.set(STORAGE_KEY, JSON.stringify(state));
      }
      setWs(state); setReady(true);
    } catch { setLoadError(true); }
  },[mode]);
  useEffect(() => { const id=window.setTimeout(()=>void load(),0); return ()=>window.clearTimeout(id); },[load]);
  useEffect(() => {
    const interval = window.setInterval(()=>setNow(new Date()),60000);
    return ()=> { clearInterval(interval); if(toastTimeout.current)clearTimeout(toastTimeout.current); };
  },[]);
  useEffect(()=>{
    const keyboard=(e:KeyboardEvent)=>{
      const editing = e.target instanceof HTMLElement && (["INPUT","TEXTAREA","SELECT"].includes(e.target.tagName)||e.target.isContentEditable);
      if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"&&!dialog) { e.preventDefault(); inputRef.current?.focus(); }
      if (!editing&&!dialog&&ready&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key.toLowerCase()==="a") { e.preventDefault();setDialog({type:"task"}); }
      if(e.key==="Escape")setNavOpen(false);
    };
    window.addEventListener("keydown",keyboard);return()=>window.removeEventListener("keydown",keyboard);
  },[dialog,ready]);
  function updateWorkspace(fn:(state:Workspace)=>Workspace) {
    setWs(state=>{
      const next=fn(state);
      if(mode==="local")safeStorage.set(STORAGE_KEY,JSON.stringify(next));
      return next;
    });
  }
  const go=(next:View)=>{setView(next);setQuery("");setNavOpen(false);};
  const newTask=()=>setDialog({type:"task"});
  const activeProject = view.startsWith("project:") ? ws.projects.find(p=>p.id===view.slice(8)) : undefined;
  const searchActive = !!query.trim();
  const title = searchActive?t.search:activeProject?.name??(view.startsWith("date:")?formatDate(view.slice(5),lang,{weekday:"long"}):t[view as keyof typeof t] as string);
  const todayTasks = ws.tasks.filter(task=>task.due_date===today);
  const todayDone = todayTasks.filter(task=>task.completed).length;
  const percent = todayTasks.length ? Math.round(todayDone/todayTasks.length*100) : 0;
  const todos = useMemo(()=>{
    const text=query.trim().toLocaleLowerCase();
    return ws.tasks.filter(task=>text ? `${task.title} ${task.description} ${ws.projects.find(p=>p.id===task.project_id)?.name??""}`.toLocaleLowerCase().includes(text) : matchesView(task,view,today)).sort((a,b)=>{
      if(sort==="title")return a.title.localeCompare(b.title,lang);
      if(sort==="date")return (a.due_date??"9999").localeCompare(b.due_date??"9999")||a.priority-b.priority;
      return a.priority-b.priority|| (a.due_date??"9999").localeCompare(b.due_date??"9999");
    });
  },[ws,query,view,today,sort,lang]);
  const openTasks = todos.filter(task=>!task.completed), closedTasks=todos.filter(task=>task.completed);
  const overdue = openTasks.filter(task=>!!task.due_date&&task.due_date<today);
  const current = openTasks.filter(task=>!overdue.includes(task));
  const focusTask = ws.tasks.find(task=>task.id===focusId&&!task.completed) ?? openTasks[0];
  const sampleExists = mode==="local"&&(ws.tasks.some(task=>task.id.startsWith("sample-"))||ws.projects.some(project=>project.id.startsWith("sample-")));
  const defaults={due_date: view==="today"?today:view.startsWith("date:")?view.slice(5):view==="upcoming"?dateKey(addDays(now,1)):null,project_id:activeProject?.id??null};

  async function saveTask(input:TaskInput, existing?:Task, closeDialog=true) {
    if(busy)return;setBusy(true);
    try {
      const saved: Task=mode==="cloud" ? await api<Task>(existing?`tasks/${existing.id}`:"tasks",existing?"PUT":"POST",input) : {
        ...input,id:existing?.id??crypto.randomUUID(),completed_at:input.completed?(existing?.completed_at??new Date().toISOString()):null
      };
      updateWorkspace(state=>({...state,tasks:existing?state.tasks.map(task=>task.id===saved.id?saved:task):[...state.tasks,saved]}));
      if(closeDialog)setDialog(null);
      announce(t.taskSaved);
    }catch{announce(t.saveError);}finally{setBusy(false);}
  }
  async function removeTask(task:Task) {
    if(busy)return;setBusy(true);
    try {
      if(mode==="cloud")await api(`tasks/${task.id}`,"DELETE");
      updateWorkspace(state=>({...state,tasks:state.tasks.filter(item=>item.id!==task.id)}));
      setDialog(null);announce(t.taskDeleted);
    }catch{announce(t.saveError);}finally{setBusy(false);}
  }
  async function saveProject(name:string,color:ProjectColor,existing?:Project) {
    if(busy)return;setBusy(true);
    try {
      const saved:Project=mode==="cloud"?await api<Project>(existing?`projects/${existing.id}`:"projects",existing?"PUT":"POST",{name,color}):{id:existing?.id??crypto.randomUUID(),name,color};
      updateWorkspace(state=>({...state,projects:existing?state.projects.map(p=>p.id===saved.id?saved:p):[...state.projects,saved]}));
      setDialog(null);go(`project:${saved.id}`);
    }catch{announce(t.saveError);}finally{setBusy(false);}
  }
  async function removeProject(project:Project) {
    if(busy||!window.confirm(t.projectDeleteConfirm))return;
    setBusy(true);
    try {
      if(mode==="cloud")await api(`projects/${project.id}`,"DELETE");
      updateWorkspace(state=>({projects:state.projects.filter(p=>p.id!==project.id),tasks:state.tasks.map(task=>task.project_id===project.id?{...task,project_id:null}:task)}));
      setDialog(null);go("inbox");
    }catch{announce(t.saveError);}finally{setBusy(false);}
  }
  const nav = [
    {key:"today", label:t.today, Icon:CalendarDays}, {key:"inbox", label:t.inbox, Icon:Inbox},
    {key:"upcoming", label:t.upcoming, Icon:CalendarClock}, {key:"all",label:t.all,Icon:LayoutGrid},
    {key:"completed",label:t.completed,Icon:CheckCheck}
  ] as const;
  function row(task:Task) {
    const project=ws.projects.find(p=>p.id===task.project_id);
    return <li className={`dm-task ${task.completed?"is-complete":""}`} key={task.id}>
      <button className={`dm-check p${task.priority}`} disabled={busy} title={task.completed?t.undo:t.markDone} aria-label={`${task.completed?t.undo:t.markDone}: ${task.title}`} aria-pressed={task.completed}
        onClick={()=>void saveTask({...taskInput(task),completed:!task.completed},task,false)}><Check size={15} strokeWidth={3}/></button>
      <button className="dm-task-main" onClick={()=>setDialog({type:"task",task})}><strong>{task.title}</strong>{task.description&&<span>{task.description}</span>}</button>
      <div className="dm-task-meta">
        {project&&<span className={`dm-project-tag dm-color-text-${project.color}`}><span className="dm-dot"/>{project.name}</span>}
        {task.due_date&&(view!=="today"||task.due_date<today||searchActive)&&<span className={`dm-due ${!task.completed&&task.due_date<today?"late":""}`}><CalendarDays size={12}/>{formatDate(task.due_date,lang)}</span>}
      </div>
      <div className="dm-task-actions">
        {!task.completed&&<button className="dm-icon dm-task-action" title={t.focusTask} aria-label={`${t.focusTask}: ${task.title}`} onClick={()=>{setFocusId(task.id);announce(`${t.focusFor}: ${task.title}`);}}><Target size={16}/></button>}
        <button className="dm-icon dm-task-action" title={t.edit} aria-label={`${t.edit}: ${task.title}`} onClick={()=>setDialog({type:"task",task})}><MoreHorizontal size={19}/></button>
      </div>
    </li>;
  }

  return <div className={`dm-shell ${dark?"dm-dark":""}`} dir={lang==="fa"?"rtl":"ltr"} lang={lang}>
    {navOpen&&<button className="dm-mobile-backdrop" aria-label={t.close} onClick={()=>setNavOpen(false)}/>}
    <aside className={`dm-sidebar ${navOpen?"open":""}`}>
      <div className="dm-sidebar-top"><button className="dm-brand-button" onClick={()=>go("today")}><Brand/></button><button className="dm-icon dm-sidebar-close" aria-label={t.close} onClick={()=>setNavOpen(false)}><X size={20}/></button></div>
      <div className="dm-workspace-label"><span className="dm-avatar">A</span><span><strong>{t.workspace}</strong><small>{mode==="cloud"?t.cloud:t.local}</small></span></div>
      <button className="dm-add-primary" disabled={!ready} onClick={newTask}><span><Plus size={21} strokeWidth={2.5}/>{t.addTask}</span><kbd>A</kbd></button>
      <nav className="dm-nav" aria-label={t.workspace}>
        {nav.map(({key,label,Icon})=>{
          const count=ws.tasks.filter(task=>matchesView(task,key,today)&&(key==="completed"?task.completed:!task.completed)).length;
          return <button key={key} className={view===key&&!searchActive?"active":""} onClick={()=>go(key)}><Icon size={19} strokeWidth={1.8}/><span>{label}</span>{count>0&&<small>{count}</small>}</button>;
        })}
      </nav>
      <div className="dm-sidebar-section"><div><h2>{t.projects}</h2><button title={t.newProject} aria-label={t.newProject} className="dm-icon" disabled={!ready} onClick={()=>setDialog({type:"project"})}><Plus size={18}/></button></div>
        {ws.projects.map(project=><button className={`dm-project-nav ${view===`project:${project.id}`&&!searchActive?"active":""}`} key={project.id} onClick={()=>go(`project:${project.id}`)}><span className={`dm-project-glyph dm-color-bg-${project.color}`}><Folder size={15}/></span><span>{project.name}</span><small>{ws.tasks.filter(task=>task.project_id===project.id&&!task.completed).length}</small></button>)}
        {!ws.projects.length&&ready&&<button className="dm-project-nav dm-add-project" onClick={()=>setDialog({type:"project"})}><Plus size={16}/>{t.newProject}</button>}
      </div>
      <div className="dm-sidebar-bottom">
        {sampleExists&&<button className="dm-clear-demo" onClick={()=>{if(window.confirm(t.clearConfirm)){updateWorkspace(state=>({tasks:state.tasks.filter(task=>!task.id.startsWith("sample-")).map(task=>task.project_id?.startsWith("sample-")?{...task,project_id:null}:task),projects:state.projects.filter(p=>!p.id.startsWith("sample-"))}));go("today");}}}><Trash2 size={14}/>{t.clearDemo}</button>}
        <div className="dm-storage"><span className="dm-status-dot"/>{mode==="cloud"?<Cloud size={14}/>:<HardDrive size={14}/>}<span>{mode==="cloud"?t.cloud:t.local}</span></div>
        {mode==="local"?<Link className="dm-account" href="/login">{t.signIn}<ArrowUpRight size={16}/></Link>:<form action={async()=>{await logout();}}><button className="dm-account" type="submit">{t.signOut}<LogOut size={16}/></button></form>}
      </div>
    </aside>
    <div className="dm-content">
      <header className="dm-topbar"><div className="dm-header-left"><button className="dm-icon dm-menu" aria-label={t.menu} onClick={()=>setNavOpen(true)}><Menu size={23}/></button><span className="dm-top-title">{t.workspace}</span><span className="dm-slash">/</span><strong>{title}</strong></div>
        <div className="dm-header-right"><div className="dm-search"><Search size={17}/><input ref={inputRef} aria-label={t.search} placeholder={t.search} value={query} onChange={e=>setQuery(e.target.value)}/>{query?<button className="dm-icon" title={t.clearSearch} aria-label={t.clearSearch} onClick={()=>setQuery("")}><X size={15}/></button>:<kbd><Command size={11}/> K</kbd>}</div><button className="dm-language" onClick={()=>{const next=lang==="en"?"fa":"en";setLang(next);safeStorage.set("daymark-language",next);}}>{t.language}</button><button className="dm-icon dm-theme" title={t.theme} aria-label={t.theme} onClick={()=>{setDark(!dark);safeStorage.set("daymark-theme",dark?"light":"dark");}}>{dark?<Sun size={19}/>:<Moon size={19}/>}</button></div>
      </header>
      <main className="dm-main">
        <div className="dm-center">
          <div className="dm-page-intro">
            <div><p className="dm-date-line"><span className="dm-live-dot"/>{formatDate(today,lang,{weekday:"long",month:"long",year:"numeric"})}</p><h1>{title}</h1></div>
            <div className="dm-intro-actions">{activeProject&&<button className="dm-icon dm-border-button" title={t.editProject} aria-label={t.editProject} onClick={()=>setDialog({type:"project",project:activeProject})}><Pencil size={17}/></button>}<button className="dm-secondary dm-intro-add" disabled={!ready} onClick={newTask}><Plus size={18}/>{t.addTask}</button></div>
          </div>
          {view==="today"&&!searchActive&&<section className="dm-progress">
            <div className="dm-progress-copy"><div className="dm-progress-label"><Sparkles size={16}/>{t.progress}</div><h2>{t.hello}</h2><div className="dm-progress-count"><strong>{todayDone}</strong><span>/ {todayTasks.length} {t.done}</span></div></div>
            <div className="dm-progress-art" aria-label={`${percent}% ${t.complete}`}><div className="dm-orbital orbit-one"/><div className="dm-orbital orbit-two"/><div className="dm-progress-disc" style={{"--completion":`${percent}%`} as React.CSSProperties}><div><strong>{percent}%</strong><span>{t.complete}</span></div></div><span className="dm-orbit-point"/></div>
            <div className="dm-progress-footer"><span><span className="dm-progress-mini"><i style={{width:`${percent}%`}}/></span><span>{todayTasks.length-todayDone} {t.remaining}</span></span><button onClick={()=>go("completed")}>{t.completed}<ArrowRight size={15}/></button></div>
          </section>}
          <section className="dm-list-panel">
            <div className="dm-list-header"><div><h2>{view==="today"&&!searchActive?t.plan:title}</h2><span className="dm-count">{openTasks.length} {t.remaining}</span></div><label className="dm-sort"><ArrowDownWideNarrow size={16}/><span className="dm-sr">{t.sort}</span><select aria-label={t.sort} value={sort} onChange={e=>setSort(e.target.value as Sort)}><option value="priority">{t.byPriority}</option><option value="date">{t.byDate}</option><option value="title">{t.byTitle}</option></select></label></div>
            {loadError?<div className="dm-empty"><Inbox size={30}/><strong>{t.loadError}</strong><button className="dm-secondary" onClick={()=>void load()}>{t.retry}</button></div>:!ready?<div className="dm-empty"><span className="dm-spinner"/><strong>{t.loading}</strong></div>:<>
              {overdue.length>0&&<div className="dm-group"><h3 className="dm-group-late">{t.overdue}<span>{overdue.length}</span></h3><ul>{overdue.map(row)}</ul></div>}
              {current.length>0&&<div className="dm-group"><h3>{view==="today"&&!searchActive?t.due:t.other}<span>{current.length}</span></h3><ul>{current.map(row)}</ul></div>}
              {openTasks.length===0&&closedTasks.length===0&&<div className="dm-empty"><span className="dm-empty-icon"><ListTodo size={32}/></span><strong>{t.noTasks}</strong><span>{t.noTasksSub}</span><button className="dm-primary" onClick={newTask}><Plus size={17}/>{t.addFirst}</button></div>}
              {openTasks.length>0&&<button className="dm-inline-add" onClick={newTask}><span><Plus size={17}/></span>{t.addFirst}</button>}
              {closedTasks.length>0&&<div className="dm-group dm-closed"><button className="dm-completed-toggle" aria-expanded={showDone} onClick={()=>setShowDone(!showDone)}><CircleCheck size={17}/><strong>{t.completed}</strong><span>{closedTasks.length}</span><ChevronRight className={showDone?"expanded":""} size={16}/></button>{showDone&&<ul>{closedTasks.map(row)}</ul>}</div>}
              {openTasks.length===0&&closedTasks.length>0&&<button className="dm-inline-add" onClick={newTask}><span><Plus size={17}/></span>{t.addFirst}</button>}
            </>}
          </section>
          {sampleExists&&<div className="dm-sample-note"><span className="dm-dot"/>{t.demo}</div>}
        </div>
        <aside className="dm-right">
          <FocusTimer t={t} task={focusTask} tasks={ws.tasks.filter(task=>!task.completed)} onSelect={setFocusId}/>
          <Calendar now={now} currentView={view} t={t} lang={lang} tasks={ws.tasks} onSelect={key=>go(key===today?"today":`date:${key}`)}/>
          <Weekly tasks={ws.tasks} now={now} t={t}/>
        </aside>
      </main>
    </div>
    {dialog?.type==="task"&&<Modal heading={dialog.task?t.edit:t.addTask} t={t} onClose={()=>setDialog(null)}><TaskForm key={dialog.task?.id??"new-task"} task={dialog.task} projects={ws.projects} defaults={defaults} t={t} busy={busy} onSubmit={input=>saveTask(input,dialog.task)} onCancel={()=>setDialog(null)} onDelete={dialog.task?()=>void removeTask(dialog.task!):undefined}/></Modal>}
    {dialog?.type==="project"&&<Modal heading={dialog.project?t.editProject:t.newProject} t={t} onClose={()=>setDialog(null)}><ProjectForm key={dialog.project?.id??"new-project"} project={dialog.project} t={t} busy={busy} onSubmit={(name,color)=>void saveProject(name,color,dialog.project)} onCancel={()=>setDialog(null)} onDelete={dialog.project?()=>void removeProject(dialog.project!):undefined}/></Modal>}
    {toast&&<div className="dm-toast" role="status"><CircleCheck size={18}/><span>{toast}</span><button className="dm-icon" aria-label={t.close} onClick={()=>setToast("")}><X size={16}/></button></div>}
  </div>;
}
