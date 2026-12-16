"use client";
import {useEffect,useRef,useState} from "react";
import {Bell,BellRing,Volume2,VolumeX,X} from "lucide-react";
import {clock,occurs,daymarkApi,type TimeStore} from "./time-data";
import {dateKey,taskAlarmAt,taskAlarmKey,addDays,type Task} from "./types";
type TeamReminder={id:string;team_id:string;team_name:string;title:string;due_date:string;due_time:string;alarm_minutes:number};
const emptyTeamReminders:TeamReminder[]=[];
type Alarm={id:string;title:string;at:number};
type State={dismissed:string[];snoozes:Record<string,number>;sound:boolean};
const empty:State={dismissed:[],snoozes:{},sound:false};
export function Alarms({tasks,store,now,lang,ready,cloud=false}:{tasks:Task[];store:TimeStore;now:Date;lang:"en"|"fa";ready:boolean;cloud?:boolean}){
 const tr=(en:string,fa:string)=>lang==="fa"?fa:en;
 const key="daymark-alarms-v5-"+store.scope;
 const [prefs,setPrefs]=useState<State>(empty),[loaded,setLoaded]=useState(""),[active,setActive]=useState<Alarm[]>([]),[settings,setSettings]=useState(false),[permission,setPermission]=useState("");
 const [teamData,setTeamData]=useState<{scope:string;reminders:TeamReminder[]}>({scope:"",reminders:[]});
 const teamReminders=teamData.scope===store.scope?teamData.reminders:emptyTeamReminders;
 useEffect(()=>{if(!cloud||!ready)return;let active=true;const refresh=()=>{if(document.visibilityState==="visible")daymarkApi<{reminders:TeamReminder[]}>("teams/my-reminders").then(r=>{if(active)setTeamData({scope:store.scope,reminders:r.reminders})}).catch(()=>{})};const first=setTimeout(refresh,0),timer=setInterval(refresh,30000);return()=>{active=false;clearTimeout(first);clearInterval(timer)}},[cloud,ready,store.scope]);
 const audio=useRef<AudioContext|null>(null),played=useRef(new Set<string>());
 useEffect(()=>{if(!store.scope)return;const id=setTimeout(()=>{let value=empty;try{const raw=JSON.parse(localStorage.getItem(key)||"null");if(raw&&Array.isArray(raw.dismissed)&&raw.snoozes)value=raw}catch{};setPrefs(value);setLoaded(key);setActive([]);played.current.clear();setPermission(typeof Notification!=="undefined"?Notification.permission:"unsupported")},0);return()=>clearTimeout(id)},[store.scope,key]);
 function change(next:State){setPrefs(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{}}
 function chime(){const ctx=audio.current;if(!ctx||ctx.state!=="running")return;for(const [i,f] of [440,660,880].entries()){const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.14;o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.12,t+.035);g.gain.exponentialRampToValueAtTime(.0001,t+.22);o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.24)}}
 async function enableSound(){try{if(!audio.current)audio.current=new AudioContext();await audio.current.resume();change({...prefs,sound:true});chime()}catch{}}
 useEffect(()=>{if(!ready||loaded!==key||!store.loaded)return;
  const stamp=now.getTime(),all:Alarm[]=[];
  for(const t of tasks){const at=taskAlarmAt(t);if(at!==null&&at<=stamp&&at>=stamp-24*3600000)all.push({id:taskAlarmKey(t),title:t.title,at})}
  for(const day of [-1,0,1].map(n=>dateKey(addDays(now,n))))for(const b of store.blocks){const d=b.data;if(d.remind&&occurs(d,day)&&!d.completed.includes(day)){const at=new Date(day+"T"+clock(d.start)).getTime()-(d.alarm_minutes??store.settings.reminderMinutes)*60000;if(at<=stamp&&at+3600000>=stamp)all.push({id:"block:"+b.id+":"+day+":"+d.start,title:d.title,at})}}
  if(cloud)for(const t of teamReminders){const at=new Date(t.due_date+"T"+t.due_time).getTime()-t.alarm_minutes*60000;if(at<=stamp&&at>=stamp-24*3600000)all.push({id:"team:"+t.id+":"+t.due_date+":"+t.due_time+":"+t.alarm_minutes,title:t.title+" · "+t.team_name,at})}
  const due=all.filter(a=>!prefs.dismissed.includes(a.id)&&(prefs.snoozes[a.id]??a.at)<=stamp);
  const timer=setTimeout(()=>{setActive(due);for(const alarm of due){const playKey=alarm.id+":"+(prefs.snoozes[alarm.id]??alarm.at);if(played.current.has(playKey))continue;played.current.add(playKey);if(prefs.sound)chime();try{if(typeof Notification!=="undefined"&&Notification.permission==="granted")new Notification("Daymark",{body:alarm.title,tag:alarm.id})}catch{}}},0);
  return()=>clearTimeout(timer)
 },[tasks,teamReminders,cloud,store.blocks,store.settings.reminderMinutes,store.loaded,now,ready,key,loaded,prefs]);
 function dismiss(a:Alarm){change({...prefs,dismissed:[...prefs.dismissed,a.id].slice(-1000)});setActive(xs=>xs.filter(x=>x.id!==a.id))}
 function snooze(a:Alarm,minutes:number){change({...prefs,snoozes:{...prefs.snoozes,[a.id]:Date.now()+minutes*60000}});setActive(xs=>xs.filter(x=>x.id!==a.id))}
 if(!ready)return null;
 return <div className="dm-alarm-center"><button className="dm-alarm-fab dm-secondary" aria-label={tr("Alarm settings","تنظیمات آلارم")} onClick={()=>setSettings(v=>!v)}><Bell size={17}/>{active.length>0&&<b>{active.length}</b>}</button>{settings&&<section className="dm-panel dm-alarm-popover"><div className="d3-panel-head"><h3>{tr("Alarm settings","تنظیمات آلارم")}</h3><button className="dm-icon" aria-label={tr("Close","بستن")} onClick={()=>setSettings(false)}><X size={18}/></button></div><p>{tr("Alarms work while Daymark is open. Browser notifications and sound need permission.","آلارم‌ها هنگام باز بودن Daymark کار می‌کنند. صدا و اعلان مرورگر به مجوز نیاز دارند.")}</p><button className="dm-secondary" onClick={()=>prefs.sound?change({...prefs,sound:false}):void enableSound()}>{prefs.sound?<Volume2 size={16}/>:<VolumeX size={16}/>} {prefs.sound?tr("Mute alarms","بی‌صدا کردن"):tr("Enable sound","فعال کردن صدا")}</button><button className="dm-secondary" disabled={permission==="granted"||permission==="unsupported"||permission==="denied"} onClick={async()=>{if(typeof Notification!=="undefined")setPermission(await Notification.requestPermission())}}>{tr("Browser notifications","اعلان مرورگر")} · {permission}</button></section>}{active.map(a=><section className="dm-panel dm-alarm-popover ringing" role="alert" key={a.id}><div className="d3-panel-head"><BellRing size={24}/><strong>{a.title}</strong><button className="dm-icon" aria-label={tr("Dismiss","رد کردن")} onClick={()=>dismiss(a)}><X size={18}/></button></div><p>{tr("Scheduled reminder","یادآوری برنامه‌ریزی‌شده")}</p><div className="dm-alarm-actions"><button className="dm-secondary" onClick={()=>snooze(a,5)}>{tr("Snooze 5m","۵ دقیقه بعد")}</button><button className="dm-secondary" onClick={()=>snooze(a,10)}>{tr("10m","۱۰ دقیقه")}</button><button className="dm-primary" onClick={()=>dismiss(a)}>{tr("Dismiss","رد کردن")}</button></div></section>)}</div>
}
