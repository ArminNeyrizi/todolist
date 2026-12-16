"use client";
import {useEffect,useRef,useState} from "react";
import {Maximize2,Minimize2,Play,Pause,RotateCcw,SkipForward,Timer,CheckCircle2} from "lucide-react";
import type {Copy} from "./copy";
import type {ExtraCopy} from "./extra-copy";
import type {Task,FocusSession} from "./types";
import {defaultSettings,type TimeSettings} from "./time-data";

type Phase="focus"|"short"|"long";
type TimerState={duration:number;remaining:number;deadline:number|null;sessionId:string|null;taskId:string|null;title:string;phase:Phase;cycles:number};
const initial=(duration=25,cycles=0,phase:Phase="focus"):TimerState=>({duration,remaining:duration*60,deadline:null,sessionId:null,taskId:null,title:"",phase,cycles});
function chime(){try {const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=740;gain.gain.setValueAtTime(.09,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.5);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.5);osc.onended=()=>void ctx.close()}catch{/* optional device or network capability is unavailable */}}
export function FocusTimer({t,e,task,tasks,onSelect,onSession,mode,enabled=true,settings=defaultSettings,scope="",lang="en"}:{t:Copy;e:ExtraCopy;task?:Task;tasks:Task[];onSelect:(id:string)=>void;onSession:(s:FocusSession)=>void;mode:"local"|"cloud";enabled?:boolean;settings?:TimeSettings;scope?:string;lang?:"fa"|"en"}){
  const [state,setState]=useState<TimerState>(()=>initial()),[loaded,setLoaded]=useState(false),[custom,setCustom]=useState(25),[zen,setZen]=useState(false);
  const stateRef=useRef(state), callback=useRef(onSession),settingsRef=useRef(settings),taskRef=useRef(task);
  const tr=(en:string,fa:string)=>lang==="fa"?fa:en;
  useEffect(()=>{callback.current=onSession;settingsRef.current=settings;taskRef.current=task},[onSession,settings,task]);
  const storageKey="daymark-focus-v3-"+(mode==="local"?"local":scope);
  function persist(next:TimerState){try{if(mode==="local")localStorage.setItem(storageKey,JSON.stringify(next));else if(scope)sessionStorage.setItem(storageKey,JSON.stringify(next))}catch{/* optional device or network capability is unavailable */}}
  function write(next:TimerState){stateRef.current=next;setState(next);persist(next)}
  useEffect(()=>{if(mode==="cloud"&&!scope)return;const id=setTimeout(()=>{let next=initial(settingsRef.current.workMinutes);try{
    const raw=JSON.parse((mode==="local"?localStorage.getItem(storageKey)??localStorage.getItem("daymark-focus-v2-local"):sessionStorage.getItem(storageKey))||"null");
    if(raw&&Number.isInteger(raw.duration)&&raw.duration>=1&&raw.duration<=120&&typeof raw.remaining==="number"&&raw.remaining>=0&&raw.remaining<=raw.duration*60&&(raw.deadline===null||typeof raw.deadline==="number")&&(raw.sessionId===null||typeof raw.sessionId==="string"))next={...next,...raw,phase:raw.phase??(raw.isBreak?"short":"focus"),cycles:raw.cycles??0};
  }catch{/* optional device or network capability is unavailable */}stateRef.current=next;setState(next);setCustom(next.duration);setLoaded(true)},0);return()=>clearTimeout(id)},[storageKey,mode,scope]);
  useEffect(()=>{if(!loaded||!enabled||state.deadline===null)return;
    const tick=()=>{const current=stateRef.current;if(current.deadline===null)return;const remain=Math.max(0,Math.ceil((current.deadline-Date.now())/1000));if(remain===0){
      const p=settingsRef.current;const isFocus=current.phase==="focus";const cycles=current.cycles+(isFocus?1:0);if(current.sessionId&&isFocus)callback.current({id:current.sessionId,task_id:current.taskId,title:current.title,minutes:current.duration,finished:new Date(current.deadline).toISOString()});
      if(p.sound)chime();const phase:Phase=isFocus?(cycles%p.cycles===0?"long":"short"):"focus";const minutes=phase==="focus"?p.workMinutes:phase==="long"?p.longBreak:p.shortBreak;
      const auto=isFocus?p.autoBreak:p.autoFocus;const next=initial(minutes,cycles,phase);
      if(auto&&Date.now()-current.deadline<120000){next.deadline=Date.now()+minutes*60000;next.sessionId=crypto.randomUUID();next.taskId=taskRef.current?.id??null;next.title=taskRef.current?.title??""}
      write(next);
    }else if(remain!==current.remaining){const next={...current,remaining:remain};stateRef.current=next;setState(next)}};
    const interval=setInterval(tick,250);return()=>clearInterval(interval)
  },[loaded,enabled,state.deadline,storageKey,mode,scope]);
  const changeDuration=(mins:number,phase:Phase="focus")=>{if(stateRef.current.sessionId&&!window.confirm(tr("Replace the current session?","جایگزینی جلسه جاری؟")))return;write(initial(mins,stateRef.current.cycles,phase))};
  const toggle=()=>{const current=stateRef.current;if(current.deadline!==null){write({...current,remaining:Math.max(0,Math.ceil((current.deadline-Date.now())/1000)),deadline:null});return}const seconds=current.remaining||current.duration*60;const started=current.sessionId?current:{...current,sessionId:crypto.randomUUID(),taskId:task?.id??null,title:task?.title??""};write({...started,remaining:seconds,deadline:Date.now()+seconds*1000})};
  function nextPhase(save=false){const current=stateRef.current,p=settings;const remaining=current.deadline?Math.max(0,Math.ceil((current.deadline-Date.now())/1000)):current.remaining;
    const elapsed=Math.floor((current.duration*60-remaining)/60);
    if(save&&current.phase==="focus"&&current.sessionId&&elapsed>0)callback.current({id:current.sessionId,task_id:current.taskId,title:current.title,minutes:elapsed,finished:new Date().toISOString()});
    const cycles=current.cycles+(save&&current.phase==="focus"&&elapsed>0?1:0);
    const phase:Phase=current.phase==="focus"?(cycles>0&&cycles%p.cycles===0?"long":"short"):"focus";write(initial(phase==="focus"?p.workMinutes:phase==="long"?p.longBreak:p.shortBreak,cycles,phase));
  }
  useEffect(()=>{if(!zen)return;const f=(ev:KeyboardEvent)=>{if(ev.key==="Escape")setZen(false)};window.addEventListener("keydown",f);return()=>window.removeEventListener("keydown",f)},[zen]);
  const progress=360*state.remaining/(state.duration*60),time=`${Math.floor(state.remaining/60).toString().padStart(2,"0")}:${(state.remaining%60).toString().padStart(2,"0")}`;
  return <section className={"dm-focus d3-focus "+(zen?"d3-zen":"")}>
    <div className="dm-panel-heading"><span className="dm-focus-icon"><Timer size={17}/></span><h2>{t.focus}</h2><button className="d3-zen-toggle" aria-label={zen?tr("Exit focus mode","خروج از حالت تمرکز"):tr("Focus mode","حالت تمرکز")} onClick={()=>setZen(v=>!v)}>{zen?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button></div>
    <div className="d3-phase">{state.phase==="focus"?tr("Focus","تمرکز"):state.phase==="short"?tr("Short break","استراحت کوتاه"):tr("Long break","استراحت بلند")}</div>
    <div className="dm-focus-modes">{[{mins:settings.workMinutes,phase:"focus" as const},{mins:50,phase:"focus" as const},{mins:settings.shortBreak,phase:"short" as const}].map((x,i)=><button key={i} onClick={()=>changeDuration(x.mins,x.phase)} className={state.duration===x.mins&&state.phase===x.phase?"is-active":""}>{x.mins} {t.minutes}</button>)}</div>
    <div className="dm-timer-ring" style={{"--timer-angle":`${progress}deg`} as React.CSSProperties}><div className="dm-timer-inner"><strong dir="ltr">{time}</strong><span>{state.phase!=="focus"?tr("Take a breath","نفس تازه کن"):t.focusHint}</span></div></div>
    <div className="d3-cycle-dots">{Array.from({length:settings.cycles},(_,i)=><span key={i} className={i<state.cycles%settings.cycles||state.cycles>0&&state.cycles%settings.cycles===0&&state.phase==="long"?"filled":""}/>)}<small>{state.cycles} {tr("sessions","جلسه")}</small></div>
    <div className="dm-timer-controls"><button className="dm-timer-start" onClick={toggle} disabled={!loaded||!enabled}>{state.deadline!==null?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}{state.deadline!==null?t.pause:state.remaining<state.duration*60&&state.remaining>0?t.resume:t.start}</button><button className="dm-timer-reset" onClick={()=>{if(!state.sessionId||window.confirm(tr("Reset this session?","بازنشانی جلسه؟")))write(initial(state.duration,state.cycles,state.phase))}} title={t.reset} aria-label={t.reset}><RotateCcw size={17}/></button><button className="dm-timer-reset" onClick={()=>nextPhase()} title={tr("Skip phase","رد مرحله")} aria-label={tr("Skip phase","رد مرحله")}><SkipForward size={15}/></button></div>
    {state.sessionId&&state.phase==="focus"&&<button className="d3-stop-focus" onClick={()=>nextPhase(true)}><CheckCircle2 size={15}/>{tr("Finish and log elapsed time","اتمام و ثبت زمان سپری‌شده")}</button>}
    <label className="dm-focus-task"><span><small>{t.focusFor}</small><select aria-label={t.focusFor} disabled={!!state.sessionId} value={state.sessionId?state.taskId??"":task?.id||""} onChange={ev=>onSelect(ev.target.value)}><option value="" disabled>{t.noFocus}</option>{tasks.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></span></label>
    <form className="dm-custom-timer" onSubmit={ev=>{ev.preventDefault();if(custom>=1&&custom<=120)changeDuration(custom)}}><input aria-label={e.focusCustom} type="number" min={1} max={120} value={custom} onChange={ev=>setCustom(Number(ev.target.value))}/><button type="submit">{e.focusCustom}</button></form>
    <button className="d3-long-break" onClick={()=>changeDuration(settings.longBreak,"long")}>{tr("Long break","استراحت بلند")} · {settings.longBreak} {t.minutes}</button>
  </section>;
}
