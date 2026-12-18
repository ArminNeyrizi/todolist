import { taskDetails, type CatalogTag, type Task, type Workspace } from "./types";

export const DEVICE_VAULT_OWNER = "daymark-offline-owner-v1";
const vaultKey=(owner:string)=>"daymark-offline-vault-v1:"+owner;
const useBytes=(s:string)=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
// Infer the ArrayBuffer-backed bytes from the salt decoder on both older and newer TypeScript.
export type VaultSalt = ReturnType<typeof useBytes>;
const useBase64=(a:Uint8Array)=>Array.from(a,x=>String.fromCharCode(x)).join("");
const namespace=(owner:string)=>new TextEncoder().encode("daymark-personal-offline:v1:"+owner);
type RecordV1={owner:string;salt:string;iv:string;ciphertext:string;version:1};

export async function deriveVaultKey(passphrase:string,salt:VaultSalt){
  const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export type OfflineSnapshot = Workspace & {
  tagCatalog?: CatalogTag[];
  fieldEditing?: { datesRequired: string[]; projectsLocked: string[] };
};
export type EditableTaskFields = Pick<Task, "title" | "description" | "due_date" | "priority" | "project_id">;

export function personalSnapshot(state:Workspace):OfflineSnapshot{
  const tasks=state.tasks.filter(x=>!taskDetails(x).trashed_at);
  return {owner_id:state.owner_id,task_revisions:state.task_revisions,
    tagCatalog:state.organizer?.tag_catalog?.map(({id,name,color})=>({id,name,color})),
    fieldEditing:{
      datesRequired:tasks.filter(t=>taskDetails(t).reminder).map(t=>t.id),
      projectsLocked:tasks.filter(t=>!!taskDetails(t).section).map(t=>t.id),
    },
    projects:state.projects.map(({id,name,color})=>({id,name,color})),tasks:tasks.map(x=>{
    const d=taskDetails(x);
    return {id:x.id,title:x.title,completed:x.completed,completed_at:x.completed_at,priority:x.priority,
      due_date:x.due_date,description:x.description,project_id:x.project_id,details:{...taskDetails(),tags:d.tags,repeat:d.repeat,completion_version:d.completion_version??null}};
  })};
}
export function readVault(owner:string):RecordV1|null{
  const v=JSON.parse(localStorage.getItem(vaultKey(owner))||"null");
  return v?.version===1&&v.owner===owner&&typeof v.salt==="string"&&typeof v.iv==="string"&&typeof v.ciphertext==="string"?v:null;
}
export async function saveVault(owner:string,state:Workspace,key:CryptoKey,salt:VaultSalt){
  if(owner!==state.owner_id)throw Error("Account mismatch");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encoded=new TextEncoder().encode(JSON.stringify(personalSnapshot(state)));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:namespace(owner)},key,encoded);
  const record={owner,version:1,salt:btoa(useBase64(salt)),iv:btoa(useBase64(iv)),ciphertext:btoa(useBase64(new Uint8Array(cipher)))};
  localStorage.setItem(vaultKey(owner),JSON.stringify(record));
}
export async function openVault(owner:string,passphrase:string){
  const v=readVault(owner);
  if(!v)throw Error("No offline copy");
  const salt=useBytes(v.salt),key=await deriveVaultKey(passphrase,salt);
  const buffer=await crypto.subtle.decrypt({name:"AES-GCM",iv:useBytes(v.iv),additionalData:namespace(owner)},key,useBytes(v.ciphertext));
  const state=JSON.parse(new TextDecoder().decode(buffer)) as OfflineSnapshot;
  if(state.owner_id!==owner||!Array.isArray(state.tasks))throw Error("Account mismatch");
  return {state,key,salt};
}
export function lockOfflineDevice(){
  localStorage.removeItem(DEVICE_VAULT_OWNER);
}

type DraftID = {operation_id:string;task_id:string};
export type OfflineTaskDraft=DraftID & (
  {action:"create";title:string} |
  {action:"rename";title:string;expected_title:string} |
  {action:"trash";base_revision:string} |
  {action:"edit";changes:Partial<EditableTaskFields>;expected:Partial<EditableTaskFields>} |
  {action:"tag";tag_id:string;tagged:boolean;expected_tagged:boolean}
);
const draftsKey=(owner:string)=>"daymark-offline-drafts-v1:"+owner;

export type PlannerSchedule = {title:string;day:string;start:number;end:number};
export type OfflineBlock = PlannerSchedule & {id:string;version:number;task_id:string|null};
export type OfflinePlanner = {owner_id:string;blocks:OfflineBlock[]};
type BlockDraftID = {operation_id:string;entry_id:string;depends_on?:string|null};
export type OfflineBlockDraft = BlockDraftID & (
  {action:"block_create";schedule:PlannerSchedule;task_id:string|null} |
  {action:"block_edit";schedule:PlannerSchedule;version:number} |
  {action:"block_remove";version:number}
);
export type OfflineDraft = OfflineTaskDraft | OfflineBlockDraft;
export const isTaskDraft = (draft:OfflineDraft):draft is OfflineTaskDraft => !("entry_id" in draft);
export const isBlockDraft = (draft:OfflineDraft):draft is OfflineBlockDraft => "entry_id" in draft;
const blocksKey=(owner:string)=>"daymark-offline-blocks-v1:"+owner;

export async function pullPlanner(owner:string):Promise<OfflinePlanner>{
  const response=await fetch("/api/daymark/time/offline-blocks",{cache:"no-store",signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error("Offline Planner copy unavailable");
  const data=await response.json() as OfflinePlanner;
  if(data.owner_id!==owner||!Array.isArray(data.blocks))throw Error("Planner account mismatch");
  return data;
}

export async function readPlanner(owner:string,key:CryptoKey):Promise<OfflinePlanner|null>{
  const raw=localStorage.getItem(blocksKey(owner));
  if(!raw)return null;
  const {iv,ciphertext}=JSON.parse(raw);
  const buffer=await crypto.subtle.decrypt({name:"AES-GCM",iv:useBytes(iv),additionalData:namespace(owner+":planner")},key,useBytes(ciphertext));
  const result=JSON.parse(new TextDecoder().decode(buffer)) as OfflinePlanner;
  if(result.owner_id!==owner||!Array.isArray(result.blocks))throw Error("Invalid Planner snapshot");
  return result;
}

export async function savePlanner(owner:string,state:OfflinePlanner,key:CryptoKey,activation=false){
  if(owner!==state.owner_id)throw Error("Planner account mismatch");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new TextEncoder().encode(JSON.stringify(state));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:namespace(owner+":planner")},key,bytes);
  const current=localStorage.getItem(DEVICE_VAULT_OWNER);
  if(current!==owner&&!(activation&&current===null))throw Error("Account changed");
  localStorage.setItem(blocksKey(owner),JSON.stringify({iv:btoa(useBase64(iv)),ciphertext:btoa(useBase64(new Uint8Array(encrypted)))}));
}

export function projectPlanner(state:OfflinePlanner, drafts:OfflineBlockDraft[]):OfflineBlock[]{
  const blocks=new Map(state.blocks.map(block=>[block.id,block]));
  for(const draft of drafts){
    const block=blocks.get(draft.entry_id);
    if(draft.action==="block_create"){
      if(!block)blocks.set(draft.entry_id,{...draft.schedule,id:draft.entry_id,version:1,task_id:draft.task_id});
    }else if(draft.action==="block_edit"){
      if(block)blocks.set(draft.entry_id,{...block,...draft.schedule,version:draft.version+1});
    }else blocks.delete(draft.entry_id);
  }
  return [...blocks.values()].sort((a,b)=>a.day.localeCompare(b.day)||a.start-b.start);
}

export async function readDrafts(owner:string,key:CryptoKey):Promise<OfflineDraft[]>{
  const raw=localStorage.getItem(draftsKey(owner));
  if(!raw)return [];
  const {iv,ciphertext}=JSON.parse(raw);
  const buffer=await crypto.subtle.decrypt({name:"AES-GCM",iv:useBytes(iv),additionalData:namespace(owner+":drafts")},key,useBytes(ciphertext));
  const result=JSON.parse(new TextDecoder().decode(buffer));
  if(!Array.isArray(result))throw Error("Invalid local drafts");
  return result;
}
export async function writeDrafts(owner:string,key:CryptoKey,drafts:OfflineDraft[]){
  if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
  if(!drafts.length){localStorage.removeItem(draftsKey(owner));return;}
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new TextEncoder().encode(JSON.stringify(drafts));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:namespace(owner+":drafts")},key,bytes);
  if(localStorage.getItem(DEVICE_VAULT_OWNER)!==owner)throw Error("Account changed");
  localStorage.setItem(draftsKey(owner),JSON.stringify({iv:btoa(useBase64(iv)),ciphertext:btoa(useBase64(new Uint8Array(encrypted)))}));
}

export async function withDraftLock<T>(owner:string,callback:()=>Promise<T>):Promise<T>{
  if(!navigator.locks)throw Error("Safe multi-tab draft storage unavailable");
  return navigator.locks.request("daymark-offline-drafts:"+owner,callback);
}
