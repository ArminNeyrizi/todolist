import "@testing-library/jest-dom";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import DaymarkWorkspace from "../components/daymark/workspace";
import {Teams} from "../components/daymark/teams";
import {autoPlan,defaultSettings,freeSlot,initialBlock,occurs,overlap,type BlockEntry} from "../components/daymark/time-data";
import {blankDetails,blankOrganizer,dateKey,STORAGE_KEY,type Task} from "../components/daymark/types";
import {type TeamState} from "../components/daymark/team-data";
jest.mock("../components/actions/logout-action",()=>({logout:jest.fn()}));
let seq=0;
beforeEach(()=>{
  localStorage.clear();sessionStorage.clear();seq=0;
  Object.defineProperty(window.crypto,"randomUUID",{configurable:true,value:()=>`12345678-1234-4234-8234-${String(++seq).padStart(12,"0")}`});
  Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value(){this.setAttribute("open","")}});
  Object.defineProperty(HTMLDialogElement.prototype,"close",{configurable:true,value(){this.removeAttribute("open")}});
  window.confirm=jest.fn(()=>true);
  localStorage.setItem(STORAGE_KEY,JSON.stringify({tasks:[],projects:[],organizer:blankOrganizer()}));
});
test("time-block scheduling handles overlaps, recurrence, exclusions and priority",()=>{
  const block={...initialBlock("2026-12-14",540,60),repeat:"weekly" as const,title:"Study"};
  expect(occurs(block,"2026-12-21")).toBe(true);
  expect(occurs({...block,skipped:["2026-12-21"]},"2026-12-21")).toBe(false);
  expect(occurs(block,"2026-12-22")).toBe(false);
  expect(overlap(block,{start:570,duration:20})).toBe(true);
  expect(overlap(block,{start:600,duration:20})).toBe(false);
  expect(freeSlot([block],30,540,720)).toBe(600);
  const mk=(id:string,p:Task["priority"]):Task=>({id,title:id,priority:p,due_date:"2026-12-14",completed:false,completed_at:null,project_id:null,description:"",details:{...blankDetails(),estimate:30}});
  const existing:BlockEntry={id:"block",data:block,version:1,updated_at:""};
  const result=autoPlan([mk("low",4),mk("high",1)],[existing],"2026-12-14",{...defaultSettings,workStart:540,workEnd:660});
  expect(result.map(x=>[x.title,x.start])).toEqual([["high",600],["low",630]]);
});
test("guest time planner creates and persists a repeating block and manual log",async()=>{
  const {unmount}=render(<DaymarkWorkspace/>);
  await waitFor(()=>expect(screen.getAllByRole("button",{name:"New task"})[0]).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Time planner"}));
  await screen.findByText("Make room for what matters.");
  fireEvent.click(screen.getByRole("button",{name:"Time block"}));
  let dialog=screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Title"),{target:{value:"Study time"}});
  fireEvent.change(within(dialog).getByLabelText("Repeat"),{target:{value:"daily"}});
  fireEvent.click(within(dialog).getByRole("button",{name:"Save block"}));
  await waitFor(()=>expect(JSON.parse(localStorage.getItem("daymark-time-v3")!)[0].data.title).toBe("Study time"));
  fireEvent.click(screen.getByRole("button",{name:"Complete Study time"}));
  await waitFor(()=>expect(JSON.parse(localStorage.getItem("daymark-time-v3")!)[0].data.completed).toContain(dateKey()));
  fireEvent.click(screen.getByRole("button",{name:"Time reports"}));
  fireEvent.click(screen.getByRole("button",{name:"Log time"}));
  dialog=screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Title"),{target:{value:"Manual study"}});
  fireEvent.change(within(dialog).getByLabelText("Minutes"),{target:{value:"45"}});
  fireEvent.click(within(dialog).getByRole("button",{name:"Save time"}));
  expect(await screen.findByText("Manual study")).toBeInTheDocument();
  unmount();render(<DaymarkWorkspace/>);
  fireEvent.click(await screen.findByRole("button",{name:"Time planner"}));
  expect(await screen.findByText("Study time")).toBeInTheDocument();
});
test("guest collaboration is explicit about sign-in",()=>{
  render(<Teams mode="local" cloudAvailable lang="en" announce={jest.fn()} onPlan={jest.fn()}/>);
  expect(screen.getByRole("link",{name:/sign in to collaborate/i})).toHaveAttribute("href","/login");
});
test("team board calls authenticated create-task endpoint and renders shared record",async()=>{
  const team={id:"team-1",name:"Design team",description:"Shared project",created_at:"2026-12-16",archived:false,role:"owner" as const};
  const state:TeamState={team,user_id:"u1",members:[{user_id:"u1",role:"owner",joined_at:"2026-12-16",email:"owner@example.com"}],groups:[],projects:[],tasks:[],activity:[]};
  const mock=jest.fn(async(path:string,options?:RequestInit)=>{
    if(path==="/api/daymark/teams")return {ok:true,status:200,json:async()=>({teams:[team]})};
    if(path==="/api/daymark/teams/team-1/tasks"&&options?.method==="POST"){const body=JSON.parse(String(options.body));state.tasks.push({...body,id:"task-1",version:1,created_by:"u1",created_at:"",updated_at:"",completed_at:null});return {ok:true,status:201,json:async()=>state.tasks[0]}}
    if(path==="/api/daymark/teams/team-1")return {ok:true,status:200,json:async()=>({...state,tasks:[...state.tasks]})};
    return {ok:false,status:404,json:async()=>({detail:"Not found"})};
  });
  const original=global.fetch;global.fetch=mock as unknown as typeof fetch;
  try{
    render(<Teams mode="cloud" cloudAvailable lang="en" announce={jest.fn()} onPlan={jest.fn()}/>);
    await screen.findByRole("heading",{name:"Design team"});
    fireEvent.click(screen.getByRole("button",{name:"Team task"}));
    const dialog=screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title"),{target:{value:"Launch website"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Save task"}));
    expect(await screen.findByText("Launch website")).toBeInTheDocument();
    expect(mock).toHaveBeenCalledWith("/api/daymark/teams/team-1/tasks",expect.objectContaining({method:"POST"}));
  }finally{global.fetch=original}
});
