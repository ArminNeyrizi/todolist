"use client";
import {useEffect,useState} from "react";
import {daymarkApi} from "@/components/daymark/time-data";
export function Consent({ticket}:{ticket:string}){
 const [request,setRequest]=useState<{name:string;scopes:string[]}|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{daymarkApi<{name:string;scopes:string[]}>("integrations/oauth/request/"+ticket).then(setRequest).catch(e=>setError(e.message))},[ticket]);
 async function decide(approve:boolean){setBusy(true);try{const result=await daymarkApi<{redirect:string}>("integrations/oauth/approve","POST",{ticket,approve});location.assign(result.redirect)}catch(e){setError((e as Error).message);setBusy(false)}}
 return <>{error&&<p role="alert" className="text-red-600 mb-4">{error}</p>}{request?<><p><strong>{request.name}</strong> requests permission to:</p><ul className="list-disc ps-5 my-4">{request.scopes.map(s=><li key={s}>{s==="write"?"Create and complete tasks; record and plan time":"Read personal tasks and time records"}</li>)}</ul><p className="text-sm text-slate-600 mb-6">No team data is shared. Revoke access at any time in Integrations.</p><div className="flex gap-3"><button className="border rounded-xl p-3 flex-1" disabled={busy} onClick={()=>void decide(false)}>Deny</button><button className="bg-slate-900 rounded-xl text-white p-3 flex-1" disabled={busy} onClick={()=>void decide(true)}>Allow</button></div></>:<p>{error?"Sign in again if your session expired.":"Loading request…"}</p>}</>
}
