import { overlayCompletions, readCompletions, removeCompletion, storeCompletion } from "./completion-outbox";
import type { CompletionEntry } from "./completion-outbox";
import type { Workspace } from "./types";

const state:Workspace={owner_id:"test-a",projects:[],tasks:[
  {id:"test-task",title:"تمرین زبان",description:"",due_date:null,priority:3,project_id:null,completed:false,completed_at:null}
]};
const done:CompletionEntry={owner_id:"test-a",taskId:"test-task",base_version:null,mutation_id:"first",completed:true,on:"2026-12-16T12:00:00Z"};

beforeEach(()=>localStorage.clear());
test("stores the change across reads, applies it immediately, then permits undo",()=>{
  storeCompletion(localStorage,done);
  const local=overlayCompletions(state,readCompletions(localStorage,"test-a"));
  expect(local.tasks[0]).toMatchObject({title:"تمرین زبان",completed:true,completed_at:done.on});
  storeCompletion(localStorage,{...done,mutation_id:"second",base_version:"first",completed:false});
  expect(overlayCompletions(state,readCompletions(localStorage,"test-a")).tasks[0].completed).toBe(false);
  removeCompletion(localStorage,done);
  expect(readCompletions(localStorage,"test-a")).toHaveLength(1);
});
test("does not expose another account or overlay a conflicted operation",()=>{
  storeCompletion(localStorage,{...done,conflict:true});
  expect(readCompletions(localStorage,"test-b")).toEqual([]);
  expect(overlayCompletions({...state,owner_id:"test-b"},[done]).tasks[0].completed).toBe(false);
  expect(overlayCompletions(state,readCompletions(localStorage,"test-a")).tasks[0].completed).toBe(false);
});
