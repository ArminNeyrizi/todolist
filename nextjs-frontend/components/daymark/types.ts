export const colors = ["blue", "violet", "orange", "green", "pink"] as const;
export type ProjectColor = (typeof colors)[number];
export type Priority = 1 | 2 | 3 | 4;
export type Stage = "todo" | "doing";
export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly";
export type Subtask = { id: string; title: string; done: boolean };
export type GitHubIssueRef={id:string;repository:string;number:number;url:string};
export type CatalogTag={id:string;name:string;color:ProjectColor};
export type TaskDetails = {
  completion_version?: string | null;
  github_issue?:GitHubIssueRef|null;
  tags: string[]; checklist: Subtask[]; time: string; estimate: number; repeat: Repeat;
  stage: Stage; starred: boolean; section: string; reminder: boolean; reminder_minutes?: number; trashed_at: string | null;
  created_at: string; source_task_id: string | null;
};
export type ProjectDetails = { tags?:string[]; description: string; sections: string[]; starred: boolean };
export type Project = { id: string; name: string; color: ProjectColor; details?: ProjectDetails };
export type Task = {
  id: string; title: string; description: string; due_date: string | null; priority: Priority;
  project_id: string | null; completed: boolean; completed_at: string | null; details?: TaskDetails;
};
export type Habit = {tags?:string[];id: string; title: string; color: ProjectColor; days: string[]; archived: boolean};
export type Goal = {tags?:string[];id: string; title: string; description: string; target: number; progress: number; due: string; project_id: string | null};
export type Note = {tags?:string[];id: string; title: string; body: string; updated: string; pinned: boolean};
export type FocusSession = {tags?:string[];id:string; task_id:string|null; title:string; minutes:number; finished:string};
export type SavedFilter = {id:string; name:string; priority:number; tag:string; project_id:string; status:string; due:string};
export type Organizer = {tag_catalog?:CatalogTag[];habits:Habit[]; goals:Goal[]; notes:Note[]; sessions:FocusSession[]; filters:SavedFilter[]; dailyGoal:number; dismissedReminders:string[]};
export type Workspace = { owner_id?: string; task_revisions?: Record<string,string>; tasks: Task[]; projects: Project[]; organizer?: Organizer };
export type TaskInput = Omit<Task, "id" | "completed_at">;
export type View = "today" | "inbox" | "upcoming" | "completed" | "all" | "starred" | "trash" | "board" | "planner" | "matrix" | "habits" | "goals" | "notes" | "insights" | "settings" | "time" | "integrations" | "github" | "tags" | "teams" | `project:${string}` | `date:${string}` | `tag:${string}` | `filter:${string}`;
export const STORAGE_KEY = "daymark-workspace-v1";
export const blankDetails = ():TaskDetails => ({tags:[],checklist:[],time:"",estimate:0,repeat:"none",stage:"todo",starred:false,section:"",reminder:false,reminder_minutes:0,trashed_at:null,created_at:"",source_task_id:null});
export const taskDetails = (task?:Task):TaskDetails => ({...blankDetails(),...task?.details});
export const projectDetails = (project?:Project):ProjectDetails => ({tags:[],description:"",sections:[],starred:false,...project?.details});
export const blankOrganizer = ():Organizer => ({tag_catalog:[],habits:[],goals:[],notes:[],sessions:[],filters:[],dailyGoal:5,dismissedReminders:[]});
export const getOrganizer = (ws:Workspace):Organizer => ({...blankOrganizer(),...ws.organizer});
export const isTrash = (task:Task) => Boolean(task.details?.trashed_at);
export const parseTags=(value:string):string[]=>Array.from(new Set(value.split(/[,،]/).map(s=>s.trim().replace(/^#+/,"").trim().normalize("NFC").slice(0,40)).filter(Boolean))).slice(0,12);
export function taskAlarmAt(task:Task):number|null{
  const d=taskDetails(task);
  if(task.completed||isTrash(task)||!d.reminder||!task.due_date||!d.time)return null;
  const stamp=new Date(task.due_date+"T"+d.time).getTime()-(d.reminder_minutes??0)*60000;
  return Number.isFinite(stamp)?stamp:null;
}
export function taskAlarmKey(task:Task):string{
  const d=taskDetails(task),lead=d.reminder_minutes??0;
  return task.id+":"+task.due_date+":"+d.time+(lead?":"+lead:"");
}
export function dateKey(date: Date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function dateFromKey(key: string) { return new Date(`${key}T12:00:00`); }
export function addDays(date: Date, days: number) { const next = new Date(date); next.setDate(next.getDate() + days); return next; }
export function matchesView(task: Task, view: View, today: string): boolean {
  if (view === "trash") return isTrash(task);
  if (isTrash(task)) return false;
  if (view === "completed") return task.completed;
  if (view === "starred") return !!task.details?.starred;
  if (view === "today") return task.due_date === today || (!task.completed && !!task.due_date && task.due_date < today);
  if (view === "inbox") return task.project_id === null;
  if (view === "upcoming") return !!task.due_date && task.due_date > today;
  if (view.startsWith("project:")) return task.project_id === view.slice(8);
  if (view.startsWith("date:")) return task.due_date === view.slice(5);
  if (view.startsWith("tag:")) return (task.details?.tags??[]).includes(view.slice(4));
  return true;
}
export function nextOccurrence(key:string|null, repeat:Repeat, now:Date):string|null {
  if (repeat==="none") return null;
  const base=key?dateFromKey(key):now; let next:Date;
  if(repeat==="monthly"){
    const day=base.getDate();next=new Date(base.getFullYear(),base.getMonth()+1,1,12);
    next.setDate(Math.min(day,new Date(next.getFullYear(),next.getMonth()+1,0).getDate()));
  }else {next=addDays(base,repeat==="weekly"?7:1);if(repeat==="weekdays")while(next.getDay()===0||next.getDay()===6)next=addDays(next,1);}
  return dateKey(next);
}
export function capture(text:string,now:Date,projects:Project[],defaults:Pick<TaskInput,"due_date"|"project_id">):TaskInput {
  let title=text.trim();const details=blankDetails();let due=defaults.due_date,project=defaults.project_id,priority:Priority=4;
  title=title.replace(/(?:^|\s)#([^\s#]+)/gu,(_,tag:string)=>{if(details.tags.length<12&&!details.tags.includes(tag.slice(0,40)))details.tags.push(tag.slice(0,40));return " ";});
  title=title.replace(/(?:^|\s)!p([1-4])\b/gi,(_,p:string)=>{priority=Number(p) as Priority;return " ";});
  title=title.replace(/(?:^|\s)(tomorrow|today|next week|فردا|امروز)(?=\s|$)/gi,(_,d:string)=>{due=dateKey(addDays(now,/tomorrow|فردا/i.test(d)?1:/next week/i.test(d)?7:0));return " ";});
  title=title.replace(/(?:^|\s)@(\d{2}:\d{2})(?=\s|$)/g,(_,v:string)=>{if(/^([01]\d|2[0-3]):[0-5]\d$/.test(v))details.time=v;return " ";});
  title=title.replace(/(?:^|\s)!alarm(\d{1,4})?(?=\s|$)/gi,(_,v:string)=>{details.reminder=true;details.reminder_minutes=Math.min(1440,Number(v)||0);return " ";});
  if(details.time&&!due)due=dateKey(now);
  if(!details.time)details.reminder=false;
  title=title.replace(/(?:^|\s)~(\d{1,3})m(?=\s|$)/gi,(_,v:string)=>{details.estimate=Math.min(720,Number(v));return " ";});
  title=title.replace(/(?:^|\s)@([^\s@]+)/gu,(match,p:string)=>{const found=projects.find(item=>item.name.toLowerCase()===p.toLowerCase().replaceAll("_"," "));if(found){project=found.id;return " ";}return match;});
  return {title:title.trim().replace(/\s+/g," ").slice(0,240),description:"",due_date:due,project_id:project,priority,completed:false,details};
}
export function habitStreak(habit:Habit,now:Date):number {const days=new Set(habit.days);let count=0;let day=days.has(dateKey(now))?now:addDays(now,-1);while(days.has(dateKey(day))){count++;day=addDays(day,-1);}return count;}
export function filterMatch(task:Task,filter:SavedFilter,today:string):boolean{
  return !isTrash(task)&&(!filter.priority||task.priority===filter.priority)&&(!filter.tag||taskDetails(task).tags.includes(filter.tag))&&(!filter.project_id||task.project_id===filter.project_id)&&
    (filter.status==="any"||filter.status==="open"&&!task.completed||filter.status==="done"&&task.completed||filter.status==="doing"&&!task.completed&&taskDetails(task).stage==="doing")&&
    (filter.due==="any"||filter.due==="today"&&task.due_date===today||filter.due==="overdue"&&!!task.due_date&&task.due_date<today&&!task.completed||filter.due==="undated"&&!task.due_date);
}
export function seedWorkspace(now: Date): Workspace {
  const today=dateKey(now), future=dateKey(addDays(now,1));
  const projects:Project[]=[{id:"sample-studio",name:"Studio",color:"blue",details:{description:"Creative work, projects and delivery.",sections:["Planning","Execution"],starred:true}},{id:"sample-personal",name:"Personal",color:"green"},{id:"sample-learning",name:"Learning",color:"violet"}];
  const make=(id:string,title:string,description:string,priority:Priority,project_id:string|null,due_date:string|null,completed=false,details:Partial<TaskDetails>={}):Task=>({id,title,description,priority,project_id,due_date,completed,completed_at:completed?now.toISOString():null,details:{...blankDetails(),...details}});
  return {projects,tasks:[
    make("sample-1","Review the weekly priorities","Choose the three outcomes that matter most.",1,"sample-studio",today,true,{tags:["planning"],estimate:15}),
    make("sample-2","Draft the project roadmap","Outline the milestones and next steps.",2,"sample-studio",today,false,{starred:true,stage:"doing",section:"Planning",tags:["deep-work"],time:"10:00",estimate:45,checklist:[{id:"sample-sub1",title:"Outline milestones",done:true},{id:"sample-sub2",title:"Identify next actions",done:false}]}),
    make("sample-3","Read a chapter","Make a few notes as you go.",3,"sample-learning",today,false,{tags:["learning"],estimate:30,repeat:"daily"}),
    make("sample-4","Take a walk outside","",4,"sample-personal",today,false,{time:"17:30",estimate:20}),
    make("sample-5","Clear the inbox","",4,null,today,true),
    make("sample-6","Plan the morning","",4,null,today,true),
    make("sample-7","Prepare for tomorrow","",2,"sample-personal",future,false,{estimate:15}),
    make("sample-8","Collect new project ideas","",4,null,null),
  ],organizer:{...blankOrganizer(),habits:[{id:"sample-habit1",title:"Read for 20 minutes",color:"violet",days:[dateKey(addDays(now,-1)),dateKey(addDays(now,-2))],archived:false},{id:"sample-habit2",title:"Daily planning",color:"blue",days:[today,dateKey(addDays(now,-1))],archived:false}],goals:[{id:"sample-goal",title:"Finish the project roadmap",description:"Break the plan into clear milestones.",target:5,progress:2,due:dateKey(addDays(now,7)),project_id:"sample-studio"}],notes:[{id:"sample-note",title:"Weekly reset",body:"What worked?\nWhat could be simpler?\nWhat matters next week?",updated:now.toISOString(),pinned:true}]}};
}
const str=(v:unknown,max=4000):v is string=>typeof v==="string"&&v.length<=max;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const list=(v:unknown,max:number,check:(v:unknown)=>boolean):boolean=>Array.isArray(v)&&v.length<=max&&v.every(check);
const validDate=(d:unknown)=>str(d,10)&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(dateFromKey(d).getTime())&&dateKey(dateFromKey(d))===d;
const num=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
const validTags=(d:unknown)=>d===undefined||list(d,12,v=>str(v,40));
function validDetails(d:unknown):boolean{
  return obj(d)&&list(d.tags,12,v=>str(v,40))&&list(d.checklist,60,v=>obj(v)&&str(v.id,100)&&str(v.title,240)&&typeof v.done==="boolean")&&str(d.time,5)&&(!d.time||/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))&&num(d.estimate,0,720)&&["none","daily","weekdays","weekly","monthly"].includes(String(d.repeat))&&["todo","doing"].includes(String(d.stage))&&typeof d.starred==="boolean"&&str(d.section,80)&&typeof d.reminder==="boolean"&&(d.reminder_minutes===undefined||num(d.reminder_minutes,0,1440))&&(d.trashed_at===null||str(d.trashed_at,60))&&str(d.created_at,60)&&(d.source_task_id===null||str(d.source_task_id,100));
}
function validOrganizer(o:unknown):boolean{
  return obj(o)&&(o.tag_catalog===undefined||list(o.tag_catalog,300,t=>obj(t)&&str(t.id,100)&&str(t.name,40)&&colors.includes(t.color as ProjectColor)))&&list(o.habits,100,h=>obj(h)&&validTags(h.tags)&&str(h.id,100)&&str(h.title,240)&&colors.includes(h.color as ProjectColor)&&list(h.days,5000,validDate)&&typeof h.archived==="boolean")&&
    list(o.goals,100,g=>obj(g)&&validTags(g.tags)&&str(g.id,100)&&str(g.title,240)&&str(g.description)&&num(g.target,1,100000)&&num(g.progress,0,100000)&&Number(g.progress)<=Number(g.target)&&str(g.due,10)&&(!g.due||validDate(g.due))&&(g.project_id===null||str(g.project_id,100)))&&
    list(o.notes,300,n=>obj(n)&&validTags(n.tags)&&str(n.id,100)&&str(n.title,240)&&str(n.body,20000)&&str(n.updated,60)&&typeof n.pinned==="boolean")&&
    list(o.sessions,3000,s=>obj(s)&&validTags(s.tags)&&str(s.id,100)&&(s.task_id===null||str(s.task_id,100))&&str(s.title,240)&&num(s.minutes,1,720)&&str(s.finished,60)&&!Number.isNaN(Date.parse(s.finished)))&&
    list(o.filters,50,f=>obj(f)&&str(f.id,100)&&str(f.name,80)&&num(f.priority,0,4)&&str(f.tag,40)&&str(f.project_id,100)&&["any","open","done","doing"].includes(String(f.status))&&["any","today","overdue","undated"].includes(String(f.due)))&&num(o.dailyGoal,1,100)&&list(o.dismissedReminders,2000,x=>str(x,300));
}
export function isWorkspace(value: unknown): value is Workspace {
  if (!obj(value)) return false;const ws=value as unknown as Workspace;
  return list(ws.tasks,10000, t=>obj(t)&&str(t.id,100)&&str(t.title,240)&&str(t.description)&&typeof t.completed==="boolean"&&num(t.priority,1,4)&&(t.due_date===null||validDate(t.due_date))&&(t.project_id===null||str(t.project_id,100))&&(t.completed_at===null||str(t.completed_at,60))&&(t.details===undefined||validDetails(t.details)))&&
    list(ws.projects,1000,p=>obj(p)&&str(p.id,100)&&str(p.name,80)&&colors.includes(p.color as ProjectColor)&&(p.details===undefined||obj(p.details)&&validTags(p.details.tags)&&str(p.details.description)&&list(p.details.sections,30,s=>str(s,80))&&typeof p.details.starred==="boolean"))&&
    (ws.organizer===undefined||validOrganizer(ws.organizer))&&new Set(ws.tasks.map(x=>x.id)).size===ws.tasks.length&&new Set(ws.projects.map(x=>x.id)).size===ws.projects.length;
}
