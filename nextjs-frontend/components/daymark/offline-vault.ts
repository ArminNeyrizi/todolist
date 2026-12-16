import { taskDetails, type Task, type Workspace } from "./types";

export const DEVICE_VAULT_OWNER = "daymark-offline-owner-v1";
const vaultKey=(owner:string)=>"daymark-offline-vault-v1:"+owner;
const useBytes=(s:string)=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const useBase64=(a:Uint8Array)=>Array.from(a,x=>String.fromCharCode(x)).join("");
const namespace=(owner:string)=>new TextEncoder().encode("daymark-personal-offline:v1:"+owner);
type RecordV1={owner:string;salt:string;iv:string;ciphertext:string;version:1};

export async function deriveVaultKey(passphrase:string,salt:Uint8Array<ArrayBuffer>){
  const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(passphrase),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export type OfflineSnapshot = Workspace & {
  fieldEditing?: { datesRequired: string[]; projectsLocked: string[] };
};
export type EditableTaskFields = Pick<Task, "title" | "description" | "due_date" | "priority" | "project_id">;

export function personalSnapshot(state:Workspace):OfflineSnapshot{
  const tasks=state.tasks.filter(x=>!taskDetails(x).trashed_at);
  return {owner_id:state.owner_id,task_revisions:state.task_revisions,
    fieldEditing:{
      datesRequired:tasks.filter(t=>taskDetails(t).reminder).map(t=>t.id),
      projectsLocked:tasks.filter(t=>!!taskDetails(t).section).map(t=>t.id),
    },
    projects:state.projects.map(({id,name,color})=>({id,name,color})),tasks:tasks.map(x=>{
    const d=taskDetails(x);
    return {id:x.id,title:x.title,completed:x.completed,completed_at:x.completed_at,priority:x.priority,
      due_date:x.due_date,description:x.description,project_id:x.project_id,details:{...taskDetails(),repeat:d.repeat,completion_version:d.completion_version??null}};
  })};
}
export function readVault(owner:string):RecordV1|null{
  const v=JSON.parse(localStorage.getItem(vaultKey(owner))||"null");
  return v?.version===1&&v.owner===owner&&typeof v.salt==="string"&&typeof v.iv==="string"&&typeof v.ciphertext==="string"?v:null;
}
export async function saveVault(owner:string,state:Workspace,key:CryptoKey,salt:Uint8Array<ArrayBuffer>){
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
  {action:"edit";changes:Partial<EditableTaskFields>;expected:Partial<EditableTaskFields>}
);
const draftsKey=(owner:string)=>"daymark-offline-drafts-v1:"+owner;

export async function readDrafts(owner:string,key:CryptoKey):Promise<OfflineTaskDraft[]>{
  const raw=localStorage.getItem(draftsKey(owner));
  if(!raw)return [];
  const {iv,ciphertext}=JSON.parse(raw);
  const buffer=await crypto.subtle.decrypt({name:"AES-GCM",iv:useBytes(iv),additionalData:namespace(owner+":drafts")},key,useBytes(ciphertext));
  const result=JSON.parse(new TextDecoder().decode(buffer));
  if(!Array.isArray(result))throw Error("Invalid local drafts");
  return result;
}
export async function writeDrafts(owner:string,key:CryptoKey,drafts:OfflineTaskDraft[]){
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
