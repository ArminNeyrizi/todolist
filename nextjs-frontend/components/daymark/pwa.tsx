"use client";
import { useEffect, useState } from "react";
import { Download, WifiOff } from "lucide-react";
type InstallEvent=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:"accepted"|"dismissed"}>};
export function PwaControls({lang,mode}:{lang:"en"|"fa";mode:"local"|"cloud"}){
 const [prompt,setPrompt]=useState<InstallEvent|null>(null),[offline,setOffline]=useState(false);
 useEffect(()=>{
  if(mode!=="local")return;
  const online=()=>setOffline(!navigator.onLine),install=(event:Event)=>{event.preventDefault();setPrompt(event as InstallEvent)},installed=()=>setPrompt(null);
  window.addEventListener("online",online);window.addEventListener("offline",online);window.addEventListener("beforeinstallprompt",install);window.addEventListener("appinstalled",installed);
  const tick=window.setTimeout(online,0);
  if(process.env.NODE_ENV==="production"&&"serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(()=>{/* install support is optional */});
  return()=>{window.clearTimeout(tick);window.removeEventListener("online",online);window.removeEventListener("offline",online);window.removeEventListener("beforeinstallprompt",install);window.removeEventListener("appinstalled",installed)}
 },[mode]);
 if(mode!=="local")return null;
 return <>{offline&&<div className="dm-storage dm-offline"><WifiOff size={15}/>{lang==="fa"?"آفلاین · ذخیره محلی":"Offline · local storage"}</div>}{prompt&&<button className="dm-account dm-install" onClick={async()=>{try{await prompt.prompt();await prompt.userChoice;}finally{setPrompt(null)}}}>{lang==="fa"?"نصب اپلیکیشن":"Install Daymark"}<Download size={16}/></button>}</>;
}
