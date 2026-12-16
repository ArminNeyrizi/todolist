"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Pause, RotateCcw, Timer } from "lucide-react";
import type { Copy } from "./copy";
import type { ExtraCopy } from "./extra-copy";
import type { Task, FocusSession } from "./types";

type TimerState={duration:number;remaining:number;deadline:number|null;sessionId:string|null;taskId:string|null;title:string;isBreak:boolean};
const initial:TimerState={duration:25,remaining:1500,deadline:null,sessionId:null,taskId:null,title:"",isBreak:false};
export function FocusTimer({ t,e,task,tasks,onSelect,onSession,mode,enabled=true }: {t:Copy;e:ExtraCopy;task?:Task;tasks:Task[];onSelect:(id:string)=>void;onSession:(s:FocusSession)=>void;mode:"local"|"cloud";enabled?:boolean}) {
  const [state,setState]=useState<TimerState>(initial),[loaded,setLoaded]=useState(false),[custom,setCustom]=useState(25);
  const stateRef=useRef(state),callback=useRef(onSession);
  useEffect(()=>{callback.current=onSession},[onSession]);
  const storageKey="daymark-focus-v2-"+mode;
  function write(next:TimerState){stateRef.current=next;setState(next);try{if(mode==="local")localStorage.setItem(storageKey,JSON.stringify(next))}catch{/* Timer still operates */}}
  useEffect(()=>{
    const id=window.setTimeout(()=>{try{const raw=mode==="local"?JSON.parse(localStorage.getItem(storageKey)||"null"):null;if(raw&&Number.isInteger(raw.duration)&&raw.duration>=1&&raw.duration<=120&&typeof raw.remaining==="number"&&raw.remaining>=0&&raw.remaining<=raw.duration*60&&(raw.deadline===null||typeof raw.deadline==="number")&&(raw.sessionId===null||typeof raw.sessionId==="string")){stateRef.current={...initial,...raw};setState(stateRef.current)}}catch{/* ignore malformed timer */}setLoaded(true)},0);return()=>window.clearTimeout(id)
  },[storageKey,mode]);
  useEffect(()=>{
    if(!loaded||!enabled||state.deadline===null)return;
    const tick=()=>{const current=stateRef.current;if(current.deadline===null)return;const remaining=Math.max(0,Math.ceil((current.deadline-Date.now())/1000));if(!remaining){
      if(current.sessionId&&!current.isBreak)callback.current({id:current.sessionId,task_id:current.taskId,title:current.title,minutes:current.duration,finished:new Date(current.deadline).toISOString()});
      const next={...current,deadline:null,remaining:0,sessionId:null};stateRef.current=next;setState(next);try{if(mode==="local")localStorage.setItem(storageKey,JSON.stringify(next))}catch{/* no persistence */}
    }else if(remaining!==current.remaining){const next={...current,remaining};stateRef.current=next;setState(next)}};
    const timer=window.setInterval(tick,250);return()=>window.clearInterval(timer)
  },[loaded,enabled,state.deadline,storageKey,mode]);
  const changeDuration=(mins:number,isBreak=false)=>write({...initial,duration:mins,remaining:mins*60,isBreak});
  const toggle=()=>{
    const current=stateRef.current;
    if(current.deadline!==null){write({...current,remaining:Math.max(0,Math.ceil((current.deadline-Date.now())/1000)),deadline:null});return}
    const seconds=current.remaining||current.duration*60;
    const started=current.sessionId?current:{...current,sessionId:crypto.randomUUID(),taskId:task?.id??null,title:task?.title??""};
    write({...started,remaining:seconds,deadline:Date.now()+seconds*1000})
  };
  const progress=360*state.remaining/(state.duration*60),time=`${Math.floor(state.remaining/60).toString().padStart(2,"0")}:${(state.remaining%60).toString().padStart(2,"0")}`;
  return <section className="dm-focus">
    <div className="dm-panel-heading"><span className="dm-focus-icon"><Timer size={17}/></span><h2>{t.focus}</h2></div>
    <div className="dm-focus-modes">{[25,50,5].map(mins=><button key={mins} onClick={()=>changeDuration(mins,mins===5)} className={state.duration===mins?"is-active":""}>{mins} {t.minutes}</button>)}</div>
    <div className="dm-timer-ring" style={{"--timer-angle":`${progress}deg`} as React.CSSProperties}><div className="dm-timer-inner"><strong dir="ltr">{time}</strong><span>{state.remaining===0?t.finished:t.focusHint}</span></div></div>
    <div className="dm-timer-controls"><button className="dm-timer-start" onClick={toggle} disabled={!loaded||!enabled}>{state.deadline!==null?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}{state.deadline!==null?t.pause:state.remaining<state.duration*60&&state.remaining>0?t.resume:t.start}</button><button className="dm-timer-reset" onClick={()=>changeDuration(state.duration,state.isBreak)} title={t.reset} aria-label={t.reset}><RotateCcw size={17}/></button></div>
    <label className="dm-focus-task"><span><small>{t.focusFor}</small><select aria-label={t.focusFor} disabled={!!state.sessionId} value={state.sessionId?state.taskId??"":task?.id||""} onChange={ev=>onSelect(ev.target.value)}><option value="" disabled>{t.noFocus}</option>{tasks.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></span></label>
    <form className="dm-custom-timer" onSubmit={ev=>{ev.preventDefault();if(custom>=1&&custom<=120)changeDuration(custom)}}><input aria-label={e.focusCustom} type="number" min={1} max={120} value={custom} onChange={ev=>setCustom(Number(ev.target.value))}/><button type="submit">{e.focusCustom}</button></form>
  </section>;
}
