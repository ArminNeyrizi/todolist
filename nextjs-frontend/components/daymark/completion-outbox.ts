import { taskDetails, type Workspace } from "./types";

export type CompletionEntry = {
  owner_id: string;
  taskId: string;
  base_version: string | null;
  mutation_id: string;
  completed: boolean;
  on: string;
  conflict?: boolean;
};

const prefix = (owner: string) => "daymark-completion-v1:" + owner + ":";
const key = (entry: CompletionEntry) => prefix(entry.owner_id) + entry.mutation_id;

export function readCompletions(storage: Storage, owner: string): CompletionEntry[] {
  return Object.keys(storage).filter(k => k.startsWith(prefix(owner))).map(k => {
    try { return JSON.parse(storage.getItem(k) || "null") as CompletionEntry | null }
    catch { return null }
  }).filter((entry): entry is CompletionEntry => entry !== null && entry.owner_id === owner &&
    typeof entry.taskId === "string" && typeof entry.mutation_id === "string" &&
    typeof entry.completed === "boolean" && typeof entry.on === "string")
    .sort((a,b) => a.on.localeCompare(b.on));
}

export function storeCompletion(storage: Storage, entry: CompletionEntry) {
  storage.setItem(key(entry), JSON.stringify(entry));
}

export function removeCompletion(storage: Storage, entry: CompletionEntry) {
  storage.removeItem(key(entry));
}

export function overlayCompletions(state: Workspace, entries: CompletionEntry[]): Workspace {
  if (!state.owner_id || !entries.length) return state;
  return {...state,tasks:state.tasks.map(task => {
    const chain=entries.filter(entry => entry.owner_id===state.owner_id && entry.taskId===task.id);
    if (!chain.length || chain.some(entry=>entry.conflict)) return task;
    // The ordering is by predecessor, even if a fast toggle shares a timestamp.
    let latest=task, changed=false;
    for(let i=0;i<chain.length;i++){
      const n=chain.find(entry=>entry.base_version===(latest.details?.completion_version??null));
      if(!n)break;
      latest={...latest,completed:n.completed,completed_at:n.completed?n.on:null,
        details:{...taskDetails(latest),completion_version:n.mutation_id}};
      changed=true;
    }
    return changed?latest:task;
  })};
}
