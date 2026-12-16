"use client";
import {useEffect,useState} from "react";
import {Github} from "lucide-react";

const errors:Record<string,string>={unconfigured:"GitHub OAuth is not configured yet.",denied:"GitHub authorization was declined.",state:"This sign-in attempt expired. Please try again.",link_required:"An account already exists or this GitHub identity is linked elsewhere. Sign in with email and link GitHub from GitHub Issues.",failed:"GitHub sign-in failed. Please try again."};
export function GitHubLogin({returnTo=""}:{returnTo?:string}){
 const [configured,setConfigured]=useState<boolean|null>(null),[error,setError]=useState("");
 useEffect(()=>{setError(errors[new URLSearchParams(location.search).get("github_error")||""]||"");let active=true;Promise.resolve().then(()=>fetch("/api/auth/github/status")).then(r=>r.json()).then(r=>{if(active)setConfigured(r.configured===true)}).catch(()=>{if(active)setConfigured(false)});return()=>{active=false}},[]);
 const href=(access:string)=>"/api/auth/github/start?"+new URLSearchParams({access,return_to:returnTo});
 return <div className="grid gap-2 border-t pt-4">
  {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
  {configured===false?<><button type="button" disabled className="flex items-center justify-center gap-2 rounded-lg bg-gray-200 px-4 py-3 text-sm text-gray-500"><Github size={18}/> Continue with GitHub</button><p className="text-xs text-gray-500">GitHub sign-in needs server configuration.</p></>:configured===true?<><a className="flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-4 py-3 text-sm font-semibold text-white dark:bg-white dark:text-gray-900" href={href("repositories")}><Github size={18}/> Continue with GitHub</a><p className="text-xs text-gray-500">Connect public and private repositories with GitHub consent. Daymark can read and write issues and repositories within the granted scope.</p><a className="text-center text-xs text-blue-600 hover:underline" href={href("identity")}>Sign in only, without repository access</a></>:<p className="text-xs text-gray-500">Checking GitHub sign-in…</p>}
 </div>
}
