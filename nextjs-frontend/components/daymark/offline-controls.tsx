"use client";
import {useEffect,useRef,useState} from "react";
import {deriveVaultKey,DEVICE_VAULT_OWNER,openVault,pullPlanner,readVault,savePlanner,saveVault,type VaultSalt} from "./offline-vault";
import type {Workspace} from "./types";

export function OfflineControls({state,lang}:{state:Workspace;lang:"en"|"fa"}){
 const owner=state.owner_id;
 const fa=lang==="fa";
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[pass,setPass]=useState(""),[status,setStatus]=useState("");
 const vault=useRef<{owner:string;key:CryptoKey;salt:VaultSalt}|null>(null);
 const writes=useRef(Promise.resolve());
 useEffect(()=>{
  if(!owner)return;
  try{
   if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)localStorage.removeItem(DEVICE_VAULT_OWNER);
  }catch{/* no local storage */}
 },[owner]);
 useEffect(()=>{
  const v=vault.current;
  if(!v||v.owner!==state.owner_id)return;
  writes.current=writes.current.then(()=>saveVault(v.owner,state,v.key,v.salt)).catch(()=>setStatus(fa?"نسخهٔ محلی به‌روز نشد":"Offline copy was not updated"));
 },[state,fa]);
 async function activate(){
  if(!owner||pass.length<10||busy)return;
  setBusy(true);setStatus("");
  try{
   if(!("serviceWorker" in navigator))throw Error("Offline shell unsupported");
   const sw=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
   await navigator.serviceWorker.ready;
   if(!sw.active)throw Error("Offline shell not ready");
   const ok=await new Promise<boolean>((resolve)=>{
    const channel=new MessageChannel(),timeout=setTimeout(()=>resolve(false),10000);
    channel.port1.onmessage=(event)=>{clearTimeout(timeout);resolve(event.data?.ok===true);channel.port1.close()};
    sw.active!.postMessage("prepare-offline-dashboard",[channel.port2]);
   });
   if(!ok)throw Error("Offline shell not ready");
   const prior=readVault(owner);
   const v=prior?await openVault(owner,pass):null;
   const salt=v?.salt??crypto.getRandomValues(new Uint8Array(16));
   const key=v?.key??await deriveVaultKey(pass,salt);
   await saveVault(owner,state,key,salt);
   // Task-only activation remains available if a staged Planner API is not yet available.
   const planner=await pullPlanner(owner).catch(()=>null);
   if(planner)await savePlanner(owner,planner,key,true);
   localStorage.setItem(DEVICE_VAULT_OWNER,owner);
   vault.current={owner,key,salt};
   setStatus(fa?"نسخهٔ آفلاین روی این دستگاه آماده شد":"Offline copy ready on this device");
   setPass("");setOpen(false);
  }catch{setStatus(fa?"فعال نشد؛ اتصال و رمز آفلاین را بررسی کن":"Not enabled; check the connection and offline passphrase")}
  finally{setBusy(false)}
 }
 if(!owner)return null;
 return <div className="dm-offline-setup">
  <button type="button" className="dm-account" onClick={()=>setOpen(!open)}>{fa?"آفلاین روی این دستگاه":"Offline on this device"}</button>
  {open&&<form onSubmit={e=>{e.preventDefault();void activate()}}>
   <p>{fa?"عنوان، توضیحات، تاریخ، اولویت و نام پروژه‌های شخصی، برچسب‌های تسک و بازه‌های پلنر به شکل رمزگذاری‌شده روی این دستگاه ذخیره می‌شوند. فقط روی دستگاه شخصی فعال کن.":"Personal task titles, descriptions, dates, priorities, project names, task tags and Planner blocks are stored encrypted on this device. Enable only on a trusted device."}</p>
   <label>{fa?"رمز جداگانهٔ آفلاین (حداقل ۱۰ نویسه)":"Separate offline passphrase (at least 10 characters)"}
   <input type="password" autoComplete="new-password" value={pass} onChange={e=>setPass(e.target.value)} minLength={10} required/></label>
   <button className="dm-secondary" type="submit" disabled={busy}>{fa?"آماده‌سازی نسخهٔ محلی":"Prepare offline copy"}</button>
  </form>}
  {status&&<p role="status">{status}</p>}
  {vault.current&&<a href="/offline">{fa?"بازکردن نسخهٔ آفلاین":"Open offline workspace"}</a>}
 </div>
}
