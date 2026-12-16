import "@testing-library/jest-dom";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {autoPlan,defaultSettings,type TimeLog} from "../components/daymark/time-data";
import {auditTotals} from "../components/daymark/time-audit";
import {TeamOperations} from "../components/daymark/team-operations";
import {blankDetails,dateKey,type Task} from "../components/daymark/types";
import type {TeamState} from "../components/daymark/team-data";

test("auto planning respects daily effort limit, breaks and custom workdays",()=>{
  const make=(id:string):Task=>({id,title:id,priority:1,due_date:"2026-12-14",completed:false,completed_at:null,project_id:null,description:"",details:{...blankDetails(),estimate:30}});
  const settings={...defaultSettings,workStart:540,workEnd:720,bufferMinutes:15,dailyPlanLimit:60};
  expect(autoPlan([make("a"),make("b"),make("c")],[],"2026-12-14",settings).map(x=>x.start)).toEqual([540,585]);
  expect(autoPlan([make("a")],[],"2026-12-20",settings)).toEqual([]);
});
test("audit distinguishes focus, billable time, distractions and legacy pomodoros",()=>{
  const base:TimeLog={kind:"log",title:"work",started:"2026-12-16T08:00:00Z",minutes:25,method:"pomodoro",task_id:null,project_id:null,notes:""};
  expect(auditTotals([base,{...base,method:"manual",category:"meeting",minutes:45,billable:true,distractions:3}])).toEqual({minutes:70,focus:25,billable:45,distractions:3});
});
test("team timesheet creates a draft and submits it for review",async()=>{
  const state:TeamState={team:{id:"t",name:"Team",description:"",role:"owner",created_at:"",archived:false},user_id:"u",members:[{user_id:"u",role:"owner",email:"owner@example.com",joined_at:""}],groups:[],projects:[],tasks:[],activity:[]};
  const rows:Record<string,unknown>[]=[];
  const old=global.fetch;
  global.fetch=jest.fn(async(path:string,options?:RequestInit)=>{
    if(path.endsWith("/work")&&options?.method==="POST"){const body=JSON.parse(String(options.body));rows.push({...body,id:"entry",user_id:"u",seconds:body.minutes*60,status:"draft",version:1,running_since:null,review_note:""});}
    if(path.endsWith("/action")){rows[0].status="submitted";rows[0].version=2;}
    return {ok:true,status:200,json:async()=>({logs:[...rows],capacity:{}})};
  }) as unknown as typeof fetch;
  try {
    render(<TeamOperations state={state} lang="en" view="timesheet"/>);
    fireEvent.click(await screen.findByRole("button",{name:"Manual entry"}));
    fireEvent.change(screen.getByLabelText("Title"),{target:{value:"Project work"}});
    fireEvent.change(screen.getByLabelText("Work date"),{target:{value:dateKey()}});
    fireEvent.click(screen.getByRole("button",{name:"Save draft"}));
    expect(await screen.findByText("Project work")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Submit"}));
    await waitFor(()=>expect(rows[0].status).toBe("submitted"));
    expect(global.fetch).toHaveBeenCalledWith("/api/daymark/teams/t/work/entry/action",expect.objectContaining({method:"POST"}));
  } finally {global.fetch=old}
});
